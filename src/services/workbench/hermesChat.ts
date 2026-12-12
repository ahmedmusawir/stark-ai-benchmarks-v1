import { z } from 'zod';
import type { ProjectStore } from './projectStore';

const snapshot = z.object({
  session_id: z.string(), submission_id: z.string(),
  status: z.enum(['pending', 'completed', 'failed', 'interrupted', 'cancelled', 'uncertain', 'expired', 'unconfirmed']),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })).optional(),
  cached: z.boolean().optional(),
});
type Action = { action: 'submit'; message: string; previous_id: string | null } | { action: 'history' | 'recover' };

// One controller per immutable turn. Polling can later be replaced by a
// same-origin event feed without changing either ownership or the composer.
export async function syncHermes(store: ProjectStore, project: string, agent: string, action: Action, current: () => boolean) {
  const thread = store.getThread(project, agent)!;
  const submission = thread.hermesSubmission!;
  const scope = { project_id: project, user_id: store.userId, agent_name: agent,
    session_id: thread.id, submission_id: submission };
  const active = () => current() && store.getThread(project, agent)?.hermesSubmission === submission;
  const pause = (error: string, recoverable = false) => {
    if (active()) store.thread(project, agent, t => ({
      ...t, status: 'uncertain', error, recoverable, historyLoaded: true, historyLoading: false,
    }));
  };
  const started = Date.now();
  let operation: Action | { action: 'poll' } = action;
  try {
    while (active()) {
      const response = await fetch('/api/agent/hermes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...scope, ...operation }), cache: 'no-store',
        signal: AbortSignal.timeout(30000),
      });
      if (!active()) return;
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) return pause('Access denied. Check your account and sign in again.');
        if (response.status === 404 || response.status === 409) return pause('Conversation unavailable or changed. Reload to check this project before continuing.');
        const retry = response.headers.get('Retry-After');
        return pause(retry ? `Service busy. Refresh history after ${retry} seconds.` : 'Connection unavailable. Refresh history to check this turn.');
      }
      const result = snapshot.parse(await response.json());
      if (!active()) return;
      if (result.session_id !== thread.id || result.submission_id !== submission)
        return pause('Unexpected conversation or turn. Refresh history to check the result.');
      const status = result.status;
      if (status === 'unconfirmed') return pause('Admission is unconfirmed. Check history first. Recovery can start the original request if Hermes never received it.', true);
      if (status === 'expired') return pause('Safe recovery window expired. Ask the operator to check the original run.');
      if (status === 'uncertain') return pause('The agent may require intervention. Check Hermes and refresh history. No action was approved.');
      if (status === 'completed' && result.messages?.at(-1)?.role !== 'assistant') throw new Error('Missing reply');
      const failed = status !== 'pending' && status !== 'completed';
      if ((operation.action !== 'poll' || status !== 'pending') && !store.thread(project, agent, t => ({
        ...t, messages: result.messages ?? t.messages, historyLoaded: true, historyLoading: false, recoverable: false,
        status: failed ? 'failed' : status,
        error: failed ? `Agent turn ${status}. Check outputs before sending again.` :
          result.cached ? 'Showing saved replies. Gateway history could not be confirmed.' : '',
      }), status === 'completed' && operation.action !== 'history' ? 'Agent reply received' : undefined)) return;
      if (status !== 'pending') return;
      if (Date.now() - started > 180000) return pause('Still waiting after three minutes. Refresh history to resume checking this run.');
      await new Promise(resolve => setTimeout(resolve, 1800));
      operation = { action: 'poll' };
    }
  } catch {
    pause('No confirmed reply. Refresh history to reconnect without resending.');
  }
}
