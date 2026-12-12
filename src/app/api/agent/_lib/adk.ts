/**
 * Native ADK connector — the wrapper's brains, ported home (BIM-002).
 *
 * Talks directly to the ADK bundle's `api_server` API. Ports the wrapper's
 * three jewels: session creation, the not-found→create→retry-once loop, and
 * event-array response parsing. Pure parsing/normalizing functions are
 * fixture-testable without HTTP.
 *
 * Model-authored predicate (Architect FLAG-1 ruling): an event is a model
 * response iff `content.role === "model"` with a text part — real ADK events
 * carry `author: "<agent_name>"`, so author is never used for detection.
 *
 * @see agent_docs/CURRENT_APP/BIM002/DATA_CONTRACT_AMENDMENT_A2.md
 */


// ADK calls go through node:http — global fetch has a hidden 300s headers
// timeout that would cut any run longer than five minutes (see longWaitFetch).
import type { AgentTurnState, Message, RunAgentRequest, RunAgentResponse } from '@/types';

import { longWaitFetch } from './longWaitFetch';

// Run path shares one deadline across create + run + retry (A2.3 §5). Shared
// by EVERY agent this connector serves. Revised 2026-10-28 twice: 75s→240s
// after the Web Architect 502, then to a ~15-minute waiting window; raised
// 2026-10-30 to ~30 minutes, 2026-10-31 to ~45 minutes (a Designer turn
// finished 20s after the 1800s Hermes limit), then 2026-10-31 evening to ~60
// minutes after a run broke the 2700s limit. Per-call caps keep a hung
// create from eating the whole budget.
// Ordering (each outer limit exceeds the next inner one, so the innermost
// fails first and its message survives):
//   browser 3690s > route maxDuration 3660s > flow total 3645s > run call 3630s
//   > Hermes A2A_REPLY_TIMEOUT 3600s (profile .env) ; create 10s.
const RUN_TOTAL_MS = 3_645_000;
const RUN_CALL_CAP_MS = 3_630_000;
const CREATE_CALL_CAP_MS = 10_000;

/** Exported for tests and docs; the connector reads the constants above. */
export const AGENT_RUN_BUDGET_MS = Object.freeze({
  total: RUN_TOTAL_MS,
  runCall: RUN_CALL_CAP_MS,
  createCall: CREATE_CALL_CAP_MS,
});

interface AdkFunctionCall {
  name?: unknown;
  args?: unknown;
}

interface AdkPart {
  text?: unknown;
  /** ADK's HTTP API dumps pydantic models by alias (camelCase); its sqlite
   * session store keeps snake_case. Accept both. */
  functionCall?: AdkFunctionCall;
  function_call?: AdkFunctionCall;
}

/**
 * ADK's RemoteA2aAgent turns an A2A task in state `input-required` (Hermes:
 * the agent began its reply with [INPUT_REQUIRED]) into a *function_call*
 * part with this name, carrying the agent's text in `args.input_required`
 * instead of a text part. Verified 2026-10-31 (Web Developer, 21s "No model
 * response in events"). The connector reads that text as the reply.
 */
export const INPUT_REQUIRED_FUNCTION = 'mock_function_call_for_required_user_input';

export interface ExtractedResponse {
  text: string;
  agentState: AgentTurnState;
}

interface AdkContent {
  role?: unknown;
  parts?: unknown;
}

interface AdkEvent {
  author?: unknown;
  content?: AdkContent;
}

interface AdkSession {
  events?: unknown;
}

/** Upstream/config fault carrying the HTTP status the route should return. */
export class ConnectorError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** R4: preserve the wrapper's session-id convention this module. */
export const newSessionId = (): string => `session-${Date.now()}`;

/** The wrapper's session-not-found signature: 404 or the detail text. */
export function isSessionNotFound(status: number, bodyText: string): boolean {
  return status === 404 || /session not found/i.test(bodyText);
}

/**
 * Reversed scan of a run's event array for the LAST model-authored text part
 * (wrapper-equivalent response selection). Returns null when no event
 * qualifies — callers surface that as a 502, never a crash.
 */
export function extractResponseText(events: unknown): string | null {
  return extractResponse(events)?.text ?? null;
}

/**
 * Same reversed scan, but also accepts ADK's input-required encoding (see
 * INPUT_REQUIRED_FUNCTION) and reports which of the two it found.
 */
export function extractResponse(events: unknown): ExtractedResponse | null {
  if (!Array.isArray(events)) return null;
  for (let i = events.length - 1; i >= 0; i--) {
    const found = modelReplyPart(events[i] as AdkEvent);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Session events → the contract's `Message[]` (A2.3 §4): role "model" →
 * assistant, "user" → user; text parts only; everything else skipped.
 * Order preserved oldest→newest. Malformed input degrades to [].
 */
export function normalizeHistory(session: unknown): Message[] {
  const events = (session as AdkSession | null)?.events;
  if (!Array.isArray(events)) return [];
  const history: Message[] = [];
  for (const raw of events) {
    const event = raw as AdkEvent;
    const role = event?.content?.role;
    if (role !== 'user' && role !== 'model') continue;
    const text = role === 'model' ? (modelReplyPart(event)?.text ?? null) : firstTextPart(event, role);
    if (text === null) continue;
    history.push({
      role: role === 'model' ? 'assistant' : 'user',
      content: text,
    });
  }
  return history;
}

/** A model turn's reply: a plain text part, or ADK's input-required encoding. */
function modelReplyPart(event: AdkEvent): ExtractedResponse | null {
  const text = firstTextPart(event, 'model');
  if (text !== null) return { text, agentState: 'completed' };
  const question = inputRequiredText(event);
  if (question !== null) return { text: question, agentState: 'input_required' };
  return null;
}

function inputRequiredText(event: AdkEvent): string | null {
  if (event?.content?.role !== 'model') return null;
  const parts = event.content.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    const p = part as AdkPart | null | undefined;
    const call = p?.functionCall ?? p?.function_call;
    if (call?.name !== INPUT_REQUIRED_FUNCTION) continue;
    const text = (call.args as { input_required?: unknown } | undefined)?.input_required;
    if (typeof text === 'string' && text.length > 0) return text;
  }
  return null;
}

function firstTextPart(event: AdkEvent, role: 'user' | 'model'): string | null {
  if (event?.content?.role !== role) return null;
  const parts = event.content.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    const text = (part as AdkPart)?.text;
    if (typeof text === 'string' && text.length > 0) return text;
  }
  return null;
}

export interface ConnectorContext {
  baseUrl: string;
  /** R2: reserved auth slot — forwarded verbatim on every native call. */
  auth: string | null;
}

function callHeaders(auth: string | null): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(auth ? { Authorization: auth } : {}),
  };
}

const remainingMs = (deadline: number, cap: number): number =>
  Math.max(1, Math.min(cap, deadline - Date.now()));

/** `AbortSignal.timeout` rejects fetch with a DOMException named TimeoutError. */
const isTimeoutError = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'TimeoutError';

/** Human-readable seconds: whole seconds from 10s up, one decimal below. */
const fmtSeconds = (ms: number): string => {
  const s = ms / 1000;
  return s >= 10 ? `${Math.round(s)}s` : `${s.toFixed(1)}s`;
};

/**
 * Run a fetch under the budget; a local timeout becomes a ConnectorError 504
 * with an honest message instead of leaking "TimeoutError: ..." as a 502.
 * The message states the time ACTUALLY allotted to this call (`allottedMs`),
 * which is shorter than the per-call cap when earlier calls in the same flow
 * (e.g. session create) already consumed part of RUN_TOTAL_MS.
 * No retry: the upstream agent keeps running and its reply is simply lost.
 */
async function fetchWithinBudget(
  what: 'Session create' | 'Agent run',
  allottedMs: number,
  fullCapMs: number,
  doFetch: () => Promise<Response>,
): Promise<Response> {
  try {
    return await doFetch();
  } catch (e) {
    if (isTimeoutError(e)) {
      const shortened = allottedMs < fullCapMs;
      throw new ConnectorError(
        504,
        `${what} exceeded its allotted ${fmtSeconds(allottedMs)}` +
          (shortened
            ? ` (the remainder of the ${fmtSeconds(RUN_TOTAL_MS)} flow budget; ` +
              `the standalone cap is ${fmtSeconds(fullCapMs)})`
            : '') +
          ' and was abandoned. The agent may still finish its work in the background, ' +
          'but this reply will not be shown. No automatic retry was made.',
      );
    }
    throw e;
  }
}

export function sessionUrl(
  baseUrl: string,
  agentName: string,
  userId: string,
  sessionId: string,
): string {
  return `${baseUrl}/apps/${encodeURIComponent(agentName)}/users/${encodeURIComponent(
    userId,
  )}/sessions/${encodeURIComponent(sessionId)}`;
}

async function createSession(
  ctx: ConnectorContext,
  agentName: string,
  userId: string,
  sessionId: string,
  deadline: number,
): Promise<void> {
  const capMs = remainingMs(deadline, CREATE_CALL_CAP_MS);
  const res = await fetchWithinBudget('Session create', capMs, CREATE_CALL_CAP_MS, () =>
    longWaitFetch(sessionUrl(ctx.baseUrl, agentName, userId, sessionId), {
      method: 'POST',
      headers: callHeaders(ctx.auth),
      body: '{}',
      signal: AbortSignal.timeout(capMs),
    }),
  );
  if (!res.ok) {
    throw new ConnectorError(
      502,
      `Create session failed: ${res.status} ${await res.text()}`,
    );
  }
}

async function runOnce(
  ctx: ConnectorContext,
  input: { agentName: string; userId: string; sessionId: string; message: string },
  deadline: number,
): Promise<Response> {
  const capMs = remainingMs(deadline, RUN_CALL_CAP_MS);
  return fetchWithinBudget('Agent run', capMs, RUN_CALL_CAP_MS, () =>
    longWaitFetch(`${ctx.baseUrl}/run`, {
      method: 'POST',
      headers: callHeaders(ctx.auth),
      body: JSON.stringify({
        app_name: input.agentName,
        user_id: input.userId,
        session_id: input.sessionId,
        new_message: { role: 'user', parts: [{ text: input.message }] },
      }),
      signal: AbortSignal.timeout(capMs),
    }),
  );
}

/**
 * The full run flow (A2.3 §1–3): bootstrap session when the request carries
 * none; run; on the session-not-found signature create + retry EXACTLY once;
 * reversed-scan the events for the response text. Throws ConnectorError for
 * upstream faults; network-level rejections propagate for the route's catch.
 */
export async function runAgentFlow(
  ctx: ConnectorContext,
  request: RunAgentRequest,
): Promise<RunAgentResponse> {
  const deadline = Date.now() + RUN_TOTAL_MS;
  const { agent_name: agentName, user_id: userId, message } = request;

  let sessionId = request.session_id;
  if (!sessionId) {
    sessionId = newSessionId();
    await createSession(ctx, agentName, userId, sessionId, deadline);
  }

  const runInput = { agentName, userId, sessionId, message };
  let res = await runOnce(ctx, runInput, deadline);

  if (!res.ok) {
    const bodyText = await res.text();
    if (!isSessionNotFound(res.status, bodyText)) {
      throw new ConnectorError(502, `Run failed: ${res.status} ${bodyText}`);
    }
    // The ported retry-once loop: create, retry, never loop again.
    await createSession(ctx, agentName, userId, sessionId, deadline);
    res = await runOnce(ctx, runInput, deadline);
    if (!res.ok) {
      throw new ConnectorError(
        502,
        `Run failed after session create: ${res.status} ${await res.text()}`,
      );
    }
  }

  const events: unknown = await res.json();
  const reply = extractResponse(events);
  if (reply === null) {
    throw new ConnectorError(502, 'No model response in events');
  }
  return { response: reply.text, session_id: sessionId, agent_state: reply.agentState };
}
