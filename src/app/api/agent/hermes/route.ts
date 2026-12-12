import { z } from 'zod';
import { workbenchAccess } from '@/config/workbenchAccess';
import { CHAT_ROLES, rejectForeignUserId, requireCaller } from '../_lib/auth';
import { WORKFORCE } from '@/config/workforce';
import { enabledProfile, GatewayError, hermes } from '../_lib/hermes';
import { OwnershipError, transact } from '../_lib/hermesStore';

export const runtime = 'nodejs';

const uuid = z.string().uuid();
const scope = z.object({
  agent_name: z.enum(WORKFORCE), user_id: uuid,
  project_id: uuid, session_id: uuid, submission_id: uuid,
});
const body = z.union([
  scope.extend({ action: z.literal('submit'), previous_id: uuid.nullable(), message: z.string().trim().min(1).max(50000) }).strict(),
  scope.extend({ action: z.enum(['poll', 'history', 'recover']) }).strict(),
]);
const reply = (data: object, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } });

export async function POST(request: Request) {
  try {
    const access = workbenchAccess(new URL(request.url).pathname, request.headers);
    if (access.mode === 'denied') return reply({ error: 'forbidden' }, 403);
    const caller = access.mode === 'lab' ? { ok: true as const, userId: access.userId } : await requireCaller(CHAT_ROLES);
    if (!caller.ok) return caller.response;
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply({ error: 'json_required' }, 415);
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'invalid_request' }, 400);
    const input = parsed.data;
    const foreign = rejectForeignUserId(input.user_id, caller.userId);
    if (foreign) return foreign;
    if (!enabledProfile(input.agent_name)) return reply({ error: 'disabled' }, 503);

    const owned = { ...input, owner: caller.userId };
    const id = input.submission_id;
    const handle = { session_id: input.session_id, submission_id: id };
    let record = transact(owned, id, input.action === 'submit'
      ? { type: 'reserve', input: input.message, previous: input.previous_id } : { type: 'read' });
    const api = hermes(input.agent_name);
    if (!record.last.run) {
      // Only the winner of the first reservation submits. A lost admission
      // requires explicit operator recovery with the original body and key.
      const age = Date.now() - record.last.created;
      if (!record.fresh && (age < 0 || age >= 23 * 3600000))
        return reply({ ...handle, status: 'expired' });
      if (!record.fresh && input.action !== 'recover')
        return reply({ ...handle, status: 'unconfirmed' });
      const run = await api.submit(record.session, record.last.input, record.last.idem);
      record = transact(owned, id, { type: 'admit', run });
      return reply({ ...handle, status: 'pending' }, 202);
    }

    if (record.last.state === 'pending') {
      const run = record.last.run;
      const { status, output } = await api.poll(record.session, run);
      if (status === 'completed' && output?.trim()) {
        record = transact(owned, id, { type: 'finish', state: status, output, run });
      } else if (status === 'failed' || status === 'cancelled' || status === 'interrupted') {
        record = transact(owned, id, { type: 'finish', state: status, output: null, run });
      } else if (!['queued', 'running', 'started'].includes(status)) {
        return reply({ ...handle, status: 'uncertain' });
      }
    }

    // Only owned inputs and confirmed final poll outputs may be rendered.
    // Keep the durable transcript available even if upstream history is offline.
    if (record.last.state === 'pending' && input.action !== 'history')
      return reply({ ...handle, status: 'pending' }, 202);
    const messages = record.turns.flatMap(turn => [
      { role: 'user', content: turn.input },
      ...(turn.output ? [{ role: 'assistant', content: turn.output }] : []),
    ]);
    let cached = false;
    if (input.action === 'history' && record.last.state === 'completed') {
      try {
        const remote = await api.history(record.session);
        let cursor = 0;
        for (const message of messages) {
          while (cursor < remote.length && (remote[cursor].role !== message.role || remote[cursor].content !== message.content)) cursor++;
          if (cursor === remote.length) { cached = true; break; }
          cursor++;
        }
      } catch { cached = true; }
      transact(owned, id);
    }
    return reply({ ...handle, status: record.last.state, messages, cached });
  } catch (error) {
    if (error instanceof OwnershipError) return reply({ error: 'conversation_unavailable' }, error.status);
    if (error instanceof GatewayError && error.retryAfter && /^\d+$/.test(error.retryAfter))
      return reply({ error: 'busy' }, 503, { 'Retry-After': error.retryAfter });
    return reply({ error: 'unavailable' }, 503);
  }
}
