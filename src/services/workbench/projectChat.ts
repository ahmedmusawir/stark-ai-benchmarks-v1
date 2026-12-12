import type { GetHistoryRequest, Message, RunAgentRequest } from '@/types';
import type { SendResult } from '@/services/chatService';
import { ARCHITECT } from '@/types/workbench';
import { syncHermes } from './hermesChat';
import type { ProjectStore } from './projectStore';

export interface ProjectTransport {
  sendMessage(input: RunAgentRequest): Promise<SendResult>;
  getHistory(input: GetHistoryRequest): Promise<Message[]>;
}
// Controller owns immutable scope; selection is never consulted by callbacks.
export function createProjectChat(store: ProjectStore, transport: ProjectTransport, liveEnabled: boolean, hermesEnabled = false, workforce: readonly string[] | null = null) {
  const versions = new Map<string, number>();
  const version = (key: string) => { const v = (versions.get(key) ?? 0) + 1; versions.set(key, v); return v; };
  const isCurrent = (key: string, v: number, p: string, a: string, id: string) => store.active() && versions.get(key) === v && store.getThread(p, a)?.id === id;
  async function send(projectId: string, agent: string, repeatedPrompt?: string) {
      if (!store.active()) return;
      const previous = store.getThread(projectId, agent);
      if (!previous || (previous.hermesSubmission && previous.historyLoading) || !(repeatedPrompt ?? previous.draft).trim() || ['pending', 'uncertain', 'timed_out'].includes(previous.status)) return;
      if (store.mode === 'live' && !liveEnabled) {
        store.thread(projectId, agent, t => ({ ...t, status: 'failed', error: 'Live integration is not configured. Your draft is saved. Use the separate offline demo to explore; no request was sent.' })); return;
      }
      if (store.mode === 'live' && workforce && !workforce.includes(agent)) {
        store.thread(projectId, agent, t => ({ ...t, error: 'This profile is unavailable. Your draft is saved.' }));
        return;
      }
      const native = store.mode === 'live' && (workforce?.includes(agent) || (agent === ARCHITECT && hermesEnabled) || !!previous.hermesSubmission);
      const content = (repeatedPrompt ?? previous.draft).trim();
      const key = `${projectId}/${agent}`; const v = version(key);
      // ID and pending state are persisted before any network request.
      if (!store.thread(projectId, agent, t => ({ ...t,
        ...(native && { hermesSubmission: crypto.randomUUID(), recoverable: false }),
        draft: repeatedPrompt === undefined ? '' : t.draft, submitted: true, messages: [...(native && !previous.hermesSubmission ? [] : t.messages), { role: 'user', content }], status: 'pending', historyLoading: false, error: '' }), store.mode === 'demo' ? 'Sent a simulated message' : 'Submitted a message; awaiting reply')) return;
      const id = store.getThread(projectId, agent)!.id;
      if (native) return syncHermes(store, projectId, agent,
        { action: 'submit', message: content, previous_id: previous.hermesSubmission ?? null },
        () => isCurrent(key, v, projectId, agent, id));
      try {
        const result: SendResult = store.mode === 'demo'
          ? await new Promise(resolve => setTimeout(() => resolve({ session_id: id, outcome: 'completed', response: '**Simulated response · offline demo**\n\nI can help you organize this project. Start by recording the brief, constraints and references in the context panel.\n\n- Define the intended audience and outcome.\n- Record the next deliverable for this stage.\n- Review it with your team before moving on.\n\nNo agent, build, tool, cloud action or QA check was executed. Your instructions and context drafts were not sent anywhere.' }), 650))
          : await transport.sendMessage({ agent_name: agent, user_id: store.userId, session_id: id, message: content });
        if (!isCurrent(key, v, projectId, agent, id)) return;
        // The preserved run route echoes the supplied UUID. A different ID has no
        // proven ownership here, even if another local thread has not claimed it.
        if (result.responseUncertain) {
          store.thread(projectId, agent, t => ({ ...t, status: 'uncertain', error: 'The response was lost or unreadable. The agent may have executed or may still be working. Nothing was retried; refresh history and review outputs before continuing.' })); return;
        }
        const returned = result.session_id;
        if (returned !== id || store.ownsElsewhere(returned, projectId, agent)) {
          store.thread(projectId, agent, t => ({ ...t, status: 'uncertain', error: 'The response returned an unexpected conversation ID. The mapping and response were not adopted. Check the service before continuing.' })); return;
        }
        store.thread(projectId, agent, t => ({ ...t, id: returned, messages: [...t.messages, { role: 'assistant', content: result.response }], status: result.outcome, error: '', historyLoaded: true }), store.mode === 'demo' ? 'Simulated reply received' : `Agent turn: ${result.outcome.replace('_', ' ')}`);
      } catch {
        if (isCurrent(key, v, projectId, agent, id)) store.thread(projectId, agent, t => ({ ...t, status: 'uncertain', error: 'The connection ended without a confirmed result. The agent may still be working. Nothing was retried; refresh history and check outputs.' }));
      }
  }
  function ownsMessage(projectId: string, agent: string, sessionId: string, index: number, message: Message) {
    const thread = store.getThread(projectId, agent);
    return store.active() && thread?.id === sessionId && thread.messages[index] === message;
  }
  return {
    send,
    editDraft(projectId: string, agent: string, sessionId: string, index: number, message: Message, content: string) {
      const thread = store.getThread(projectId, agent);
      if (!ownsMessage(projectId, agent, sessionId, index, message) || message.role !== 'user' || !thread || ['pending', 'uncertain', 'timed_out'].includes(thread.status)) return false;
      return store.thread(projectId, agent, t => ({ ...t, draft: content }));
    },
    async regenerate(projectId: string, agent: string, sessionId: string, index: number, message: Message) {
      const thread = store.getThread(projectId, agent);
      if (!ownsMessage(projectId, agent, sessionId, index, message) || message.role !== 'assistant' || !thread || thread.status !== 'completed' || thread.historyLoading || index !== thread.messages.length - 1) return false;
      const prompt = thread.messages.slice(0, index).reverse().find(m => m.role === 'user')?.content;
      if (!prompt) return false;
      // ADK cannot rewrite history. Explicit regeneration repeats the prompt as
      // a new turn in the same owned session, preserving prior evidence/drafts.
      await send(projectId, agent, prompt);
      return true;
    },
    async history(projectId: string, agent: string, recover = false) {
      const t = store.getThread(projectId, agent);
      if (!store.active() || !t || !t.submitted || store.mode === 'demo' || t.status === 'pending' || t.historyLoading || !liveEnabled) return;
      const key = `${projectId}/${agent}`; const v = version(key); const id = t.id;
      if (!store.thread(projectId, agent, x => ({ ...x, historyLoading: true }))) return;
      if (workforce && !t.hermesSubmission) {
        store.thread(projectId, agent, x => ({ ...x, historyLoaded: true, historyLoading: false }));
        return;
      }
      if (t.hermesSubmission) return syncHermes(store, projectId, agent,
        { action: recover && t.recoverable ? 'recover' : 'history' }, () => isCurrent(key, v, projectId, agent, id));
      try {
        const messages = await transport.getHistory({ agent_name: agent, user_id: store.userId, session_id: id });
        if (!isCurrent(key, v, projectId, agent, id)) return;
        // Existing service maps unavailable history to []. Never erase local evidence
        // or claim success when it cannot distinguish an empty result from failure.
        store.thread(projectId, agent, x => ({ ...x, messages: messages.length ? messages : x.messages, historyLoading: false, historyLoaded: true,
          error: messages.length ? (x.status === 'uncertain' ? 'History refreshed. Review it and check outputs; the last run outcome is still unverified.' : '') : 'No history returned. The service may be unavailable or the conversation empty. Existing messages were kept; completion is unverified.' }));
      } catch {
        if (isCurrent(key, v, projectId, agent, id)) store.thread(projectId, agent, x => ({ ...x, historyLoading: false, historyLoaded: true, error: 'History unavailable. Existing messages were kept. Try refreshing history later.' }));
      }
    },
  };
}
