/**
 * chatService — mode-flagged (BIM-001).
 *
 * `NEXT_PUBLIC_CHAT_MODE=live` routes chat through the internal /api/agent/*
 * handlers to the ADK bundle (native, BIM-002). Any other value (or unset) keeps the
 * Phase-3 mock path — the app must never accidentally ship live-wired.
 * Method signatures unchanged from the FFM contract.
 *
 * @see _project/DATA_CONTRACT.md §2.2
 * @see agent_docs/CURRENT_APP/BIM001/DATA_CONTRACT_AMENDMENT.md §A1.3–§A1.4
 */

import { mockMessagesBySession } from '@/mocks/data/messages';
import { generateMockResponse } from '@/mocks/responses';
import type {
  GetHistoryRequest,
  GetHistoryResponse,
  Message,
  RunAgentRequest,
  RunAgentResponse,
} from '@/types';

const SEND_DELAY_MS = 1000; // visibility for "Agent is thinking..." in Phase 5
const HISTORY_DELAY_MS = 200;

// Browser cap sits above the route's 3660s maxDuration / 3645s flow budget so
// the server's own timeout message (504) reaches the user first.
export const SEND_TIMEOUT_MS = 3_690_000;
const HISTORY_TIMEOUT_MS = 30_000;

const CHECK_OUTPUTS_ADVICE = "Check the agent's outputs before resubmitting.";

// Every timeout sentinel starts with this (also what legacySendOutcome keys on).
const TIMEOUT_PREFIX = 'Error: Timed out waiting for the agent';
// Failure sentinels this service itself produces (legacySendOutcome only).
const UNREACHABLE_PREFIX = 'Error: Could not reach Agent Service.';
const NO_CONTENT_TEXT = 'Error: No response content.';
const WORKER_FAILURE_PREFIX = 'Error: The agent worker reported a failure';

/**
 * Hermes A2A's failure text when its own reply window (A2A_REPLY_TIMEOUT)
 * expires. ADK passes it through as the model's text, so the route returns it
 * as an ordinary 200 reply — it is NOT an agent answer.
 */
export const HERMES_REPLY_TIMEOUT_TEXT = '[agent did not reply in time]';

/**
 * Every fixed reply text the Hermes A2A adapter emits for a failed or
 * timed-out task (plugins/platforms/a2a/adapter.py, protocol.py). Matched
 * exactly (after trim) — a reply that merely mentions one is real content.
 */
export const HERMES_FAILURE_MARKERS: ReadonlyMap<string, 'timed_out' | 'failed'> = new Map([
  [HERMES_REPLY_TIMEOUT_TEXT, 'timed_out'],
  ['[profile did not reply in time]', 'timed_out'],
  ['[agent processing failed]', 'failed'],
  ['[client disconnected]', 'failed'],
  ['[agent shutting down]', 'failed'],
  ['[task orphaned — no reply produced]', 'failed'],
]);

/** HTTP 504 from the route: the wait timed out, the agent may still be working. */
function gatewayTimeoutMessage(detail: string | undefined): string {
  const body =
    detail && detail.length > 0
      ? detail
      : 'The agent may still be working in the background. No automatic retry was made.';
  return `${TIMEOUT_PREFIX} (HTTP 504). ${body} ${CHECK_OUTPUTS_ADVICE}`;
}

/** The browser's own AbortSignal fired before the route answered. */
function browserTimeoutMessage(): string {
  return (
    `${TIMEOUT_PREFIX} after ${SEND_TIMEOUT_MS / 1000}s (browser limit). ` +
    'The agent may still be working in the background. This message was not retried. ' +
    CHECK_OUTPUTS_ADVICE
  );
}

/** Hermes gave up waiting on its agent (the reply is exactly its marker). */
function hermesTimeoutMessage(marker: string): string {
  return (
    `${TIMEOUT_PREFIX} (agent worker reply limit). The worker stopped waiting and returned ` +
    `"${marker}" instead of an answer. The agent may still be working in the ` +
    'background and may still write its outputs. No automatic retry was made. ' +
    CHECK_OUTPUTS_ADVICE
  );
}

/** Hermes reported a failed task (the reply is exactly its marker). */
function hermesFailureMessage(marker: string): string {
  return (
    `${WORKER_FAILURE_PREFIX} ("${marker}") instead of an answer. The agent may have stopped, ` +
    'or may still be working in the background. No automatic retry was made. ' +
    CHECK_OUTPUTS_ADVICE
  );
}

/** 'input_required': the agent replied with a question and is waiting for the operator (A2.4). */
export type SendOutcome = 'completed' | 'input_required' | 'timed_out' | 'failed';

/** sendMessage's result: the wire response plus the outcome the service determined. */
export interface SendResult extends RunAgentResponse {
  outcome: SendOutcome;
  // Additive client classification: legacy outcomes/sentinels remain unchanged.
  // Set when no usable route result was received; execution is unconfirmed.
  responseUncertain?: true;
}

/**
 * Classify an agent's 200 reply text. Exact Hermes failure markers become an
 * honest error sentinel with a non-completed outcome; anything else — including
 * prose that happens to start with "Error:" — is the agent's answer, verbatim.
 */
function classifyAgentReply(text: string): { response: string; outcome: SendOutcome } {
  const marker = text.trim();
  const kind = HERMES_FAILURE_MARKERS.get(marker);
  if (kind === 'timed_out') return { response: hermesTimeoutMessage(marker), outcome: kind };
  if (kind === 'failed') return { response: hermesFailureMessage(marker), outcome: kind };
  return { response: text, outcome: 'completed' };
}

/** Reply text with any exact Hermes failure marker replaced (used for history too). */
export function normalizeAgentReply(text: string): string {
  return classifyAgentReply(text).response;
}

/**
 * LEGACY FALLBACK — only for a result that carries no explicit `outcome`
 * (e.g. an older caller or a test double). Deliberately narrow: it recognises
 * only this service's own sentinel texts and exact Hermes markers. A bare
 * "Error:" prefix is NOT treated as failure, so agent prose is never mislabeled.
 */
export function legacySendOutcome(response: string): SendOutcome {
  if (response.startsWith(TIMEOUT_PREFIX)) return 'timed_out';
  if (
    response.startsWith(UNREACHABLE_PREFIX) ||
    response.startsWith(WORKER_FAILURE_PREFIX) ||
    response === NO_CONTENT_TEXT
  ) {
    return 'failed';
  }
  return HERMES_FAILURE_MARKERS.get(response.trim()) ?? 'completed';
}

// Read at call time; Next.js inlines NEXT_PUBLIC_* statically in the client
// bundle either way, and Jest can flip the flag per-test.
const isLive = () => process.env.NEXT_PUBLIC_CHAT_MODE === 'live';

export const chatService = {
  /**
   * Send a chat message to the configured agent.
   * Live: POST /api/agent/run. On failure resolves (never throws) with the
   * D1(b) sentinel — error string in `response`, request's session_id echoed.
   * Mock: deterministic agent-voiced response via generateMockResponse.
   */
  sendMessage: async (input: RunAgentRequest): Promise<SendResult> => {
    if (isLive()) {
      try {
        const res = await fetch('/api/agent/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        if (!res.ok) {
          // Surface the route's own `error` text instead of a bare status code.
          const raw = await res
            .json()
            .then((j: unknown) => (j as { error?: unknown } | null)?.error)
            .catch(() => undefined);
          const detail = typeof raw === 'string' && raw.length > 0 ? raw : undefined;
          // 504 means the WAIT timed out, not that the service was unreachable.
          if (res.status === 504) {
            return {
              response: gatewayTimeoutMessage(detail),
              session_id: input.session_id ?? '',
              outcome: 'timed_out',
            };
          }
          return {
            response: `${UNREACHABLE_PREFIX} Details: ${new Error(detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`)}`,
            session_id: input.session_id ?? '', outcome: 'failed',
            ...(detail ? {} : { responseUncertain: true as const }),
          };
        }
        const data = (await res.json()) as Partial<RunAgentResponse>;
        const session_id = data.session_id ?? input.session_id ?? '';
        if (typeof data.response !== 'string') {
          return { response: NO_CONTENT_TEXT, session_id, outcome: 'failed', responseUncertain: true };
        }
        const classified = classifyAgentReply(data.response);
        // The connector reports the agent's own turn state; a clarification
        // request is a real reply but NOT a finished task, so say so.
        const outcome: SendOutcome =
          classified.outcome === 'completed' && data.agent_state === 'input_required'
            ? 'input_required'
            : classified.outcome;
        return { response: classified.response, session_id, outcome };
      } catch (e) {
        const isTimeout =
          typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'TimeoutError';
        return {
          response: isTimeout
            ? browserTimeoutMessage()
            : `${UNREACHABLE_PREFIX} Details: ${e}`,
          session_id: input.session_id ?? '',
          outcome: isTimeout ? 'timed_out' : 'failed',
          ...(!isTimeout ? { responseUncertain: true as const } : {}),
        };
      }
    }

    await new Promise((r) => setTimeout(r, SEND_DELAY_MS));
    return {
      ...generateMockResponse(input.agent_name, input.message, input.session_id),
      outcome: 'completed',
    };
  },

  /**
   * Fetch conversation history for a given agent + session.
   * Live: guard first — falsy session_id → [] with zero HTTP. Else POST
   * /api/agent/history and unwrap `.history`; any failure → [] (history
   * fetch failure must never block chat).
   * Mock: returns the seeded conversation for known session_ids; [] otherwise.
   */
  getHistory: async (input: GetHistoryRequest): Promise<Message[]> => {
    if (isLive()) {
      if (!input.session_id) return [];
      try {
        const res = await fetch('/api/agent/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Partial<GetHistoryResponse>;
        return (data.history ?? []).map((m) =>
          m.role === 'assistant' ? { ...m, content: normalizeAgentReply(m.content) } : m,
        );
      } catch (e) {
        console.error('chatService.getHistory failed:', e);
        return [];
      }
    }

    await new Promise((r) => setTimeout(r, HISTORY_DELAY_MS));
    return mockMessagesBySession[input.session_id] ?? [];
  },
};

/**
 * BACKEND_SWAP_NOTES (amended by BIM-001 §A1.1; wording refreshed FIX-002c —
 * the wrapper is retired, routes speak native ADK per BIM-002 §A2)
 *
 * The seam: service methods call internal Next.js route handlers, which talk
 * server-side to the ADK bundle's api_server directly. This service and every
 * component above it stay put across backend swaps.
 *
 * Method       | Endpoint                    | Timeout | Notes
 * -------------|-----------------------------|---------|---------------------------------
 * sendMessage  | POST /api/agent/run         | 3690s   | Bare catch → sentinel response with error string in `response` field (non-ok carries the route's `error` text; 504, local timeout and Hermes's bare "[agent did not reply in time]" get "Timed out waiting for the agent" wording, never retried)
 * getHistory   | POST /api/agent/history     | 30s     | Client-side guard: if session_id falsy, no HTTP call, return []
 *
 * Error handling per DATA_CONTRACT §1.5 + D1 ruling (2026-07-16, option b):
 *   On client-side HTTP error, sendMessage resolves with:
 *     { response: "Error: Could not reach Agent Service. Details: <e>",
 *       session_id: <request's session_id ?? ''> }
 *   `response` defaults to "Error: No response content." if missing from response body.
 *   getHistory failure → console.error + [] — never blocks chat. A stored
 *   assistant reply that is exactly a Hermes failure marker is shown as the
 *   same sentinel sendMessage would give it (normalizeAgentReply).
 *
 * Outcome (timeout/UI repair, 2026-10-29): sendMessage also returns an explicit
 * `outcome` ('completed' | 'timed_out' | 'failed') decided at each branch above.
 * The UI uses it for "Completed in …" vs "Timed out/Failed after …";
 * legacySendOutcome is only a narrow fallback for results without it.
 *
 * Wire format: snake_case fields preserved (matches FastAPI/Pydantic convention).
 */
