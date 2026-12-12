/**
 * chatService live-mode tests (BIM-001). Wrapper mocked at the fetch level —
 * no real HTTP leaves these tests.
 *
 * Intent (Rule K9), mapped to gates:
 *   G3 — flag unset/garbage → mock path, ZERO fetch calls (fail-safe default)
 *   G7 — falsy session_id → [] with ZERO fetch calls
 *   G8 — failure → D1(b) sentinel: error string in `response`, request's
 *        session_id ?? '' echoed; getHistory failure → [] and never throws
 */

import { chatService } from '@/services';
import {
  HERMES_FAILURE_MARKERS,
  HERMES_REPLY_TIMEOUT_TEXT,
  SEND_TIMEOUT_MS,
  legacySendOutcome,
} from '@/services/chatService';
import type { GetHistoryRequest, RunAgentRequest } from '@/types';

const fetchMock = jest.fn();

const RUN_INPUT: RunAgentRequest = {
  agent_name: 'jarvis_agent',
  message: 'hello',
  user_id: 'u-1',
  session_id: 'sess-existing',
};

const HISTORY_INPUT: GetHistoryRequest = {
  agent_name: 'jarvis_agent',
  user_id: 'u-1',
  session_id: 'sess-existing',
};

function okJson(payload: unknown) {
  return { ok: true, status: 200, json: async () => payload };
}

describe('chatService live mode', () => {
  const originalFetch = global.fetch;
  const originalMode = process.env.NEXT_PUBLIC_CHAT_MODE;

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.NEXT_PUBLIC_CHAT_MODE = 'live';
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (originalMode === undefined) delete process.env.NEXT_PUBLIC_CHAT_MODE;
    else process.env.NEXT_PUBLIC_CHAT_MODE = originalMode;
  });

  describe('mode flag (G3 — fail-safe default)', () => {
    it('unset flag → mock path, zero fetch calls', async () => {
      delete process.env.NEXT_PUBLIC_CHAT_MODE;

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(typeof result.response).toBe('string');
      expect(typeof result.session_id).toBe('string');
    });

    it('unrecognized flag value → mock path, zero fetch calls', async () => {
      process.env.NEXT_PUBLIC_CHAT_MODE = 'banana';

      const result = await chatService.getHistory(HISTORY_INPUT);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(Array.isArray(result)).toBe(true);
    });
  });

  describe('sendMessage', () => {
    it('POSTs the request to /api/agent/run and returns the wrapper response', async () => {
      fetchMock.mockResolvedValue(
        okJson({ response: 'hi from ADK', session_id: 'sess-new' }),
      );

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('/api/agent/run');
      expect(init.method).toBe('POST');
      expect(init.body).toBe(JSON.stringify(RUN_INPUT));
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(result).toEqual({
        response: 'hi from ADK',
        session_id: 'sess-new',
        outcome: 'completed',
      });
    });

    it('agent_state input_required → outcome input_required with the agent text verbatim', async () => {
      fetchMock.mockResolvedValue(
        okJson({ response: 'Which branch?', session_id: 'sess-new', agent_state: 'input_required' }),
      );

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result).toEqual({ response: 'Which branch?', session_id: 'sess-new', outcome: 'input_required' });
    });

    it('agent_state completed (or absent) keeps outcome completed', async () => {
      fetchMock.mockResolvedValue(
        okJson({ response: 'done', session_id: 'sess-new', agent_state: 'completed' }),
      );
      expect((await chatService.sendMessage(RUN_INPUT)).outcome).toBe('completed');
    });

    it('defaults `response` to "Error: No response content." when missing from body', async () => {
      fetchMock.mockResolvedValue(okJson({ session_id: 'sess-new' }));

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toBe('Error: No response content.');
      expect(result.session_id).toBe('sess-new');
    });

    it('G8: fetch rejection → resolves with sentinel echoing the request session_id', async () => {
      fetchMock.mockRejectedValue(new Error('network down'));

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toMatch(
        /^Error: Could not reach Agent Service\. Details: /,
      );
      expect(result.response).toContain('network down');
      expect(result.session_id).toBe('sess-existing');
    });

    it('G8 (D1b): sentinel session_id is "" when the request had session_id null', async () => {
      fetchMock.mockRejectedValue(new Error('network down'));

      const result = await chatService.sendMessage({
        ...RUN_INPUT,
        session_id: null,
      });

      expect(result.session_id).toBe('');
    });

    it('G8: non-ok HTTP status (route 502) → sentinel, not a throw', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => ({ error: 'upstream unreachable' }),
      });

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toContain(
        'Error: Could not reach Agent Service.',
      );
      expect(result.response).toContain('HTTP 502');
      expect(result.session_id).toBe('sess-existing');
    });
  });

  describe('sendMessage timeout messaging (60-minute window, 2026-10-31)', () => {
    const SERVER_EXPLANATION =
      'Agent run exceeded its allotted 3630s and was abandoned. The agent may still finish its work in the background, but this reply will not be shown. No automatic retry was made.';
    const ADVICE = "Check the agent's outputs before resubmitting.";
    const BROWSER_TIMEOUT_TEXT =
      'Error: Timed out waiting for the agent after 3690s (browser limit). The agent may still be working in the background. This message was not retried. ' +
      ADVICE;

    beforeEach(() => fetchMock.mockReset());

    it('browser send budget is 3690s', () => {
      expect(SEND_TIMEOUT_MS).toBe(3_690_000);
    });

    it('route 504 → "Timed out waiting", keeps HTTP status + server explanation + advice, NOT "Could not reach"', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 504,
        json: async () => ({ error: SERVER_EXPLANATION }),
      });

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toBe(
        `Error: Timed out waiting for the agent (HTTP 504). ${SERVER_EXPLANATION} ${ADVICE}`,
      );
      expect(result.response).not.toContain('Could not reach');
      expect(result.session_id).toBe('sess-existing');
    });

    it('route 504 with unreadable body → generic timeout wording, still HTTP 504 + advice', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 504,
        json: async () => {
          throw new Error('not json');
        },
      });

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toBe(
        'Error: Timed out waiting for the agent (HTTP 504). The agent may still be working in the background. No automatic retry was made. ' +
          ADVICE,
      );
    });

    it('route 504 → exactly ONE fetch (no automatic retry)', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 504,
        json: async () => ({ error: SERVER_EXPLANATION }),
      });

      await chatService.sendMessage(RUN_INPUT);

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('non-504 non-ok keeps the "Could not reach" sentinel with the server detail', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => ({ error: 'upstream unreachable' }),
      });

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toBe(
        'Error: Could not reach Agent Service. Details: Error: HTTP 502: upstream unreachable',
      );
    });

    it('non-ok with unreadable body → falls back to bare "HTTP <status>"', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new Error('not json');
        },
      });

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toContain('HTTP 502');
      expect(result.response).not.toContain('HTTP 502:');
    });

    it("browser-side TimeoutError → the browser's OWN wording, no retry", async () => {
      fetchMock.mockRejectedValue(
        new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      );

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.response).toBe(BROWSER_TIMEOUT_TEXT);
      expect(result.session_id).toBe('sess-existing');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    describe('full 3690s boundary under fake timers', () => {
      const realTimeout = AbortSignal.timeout;

      beforeEach(() => {
        jest.useFakeTimers();
        // AbortSignal.timeout uses Node-internal timers that Jest cannot fake;
        // rebuild it on setTimeout so the fake clock drives it.
        AbortSignal.timeout = ((ms: number) => {
          const c = new AbortController();
          setTimeout(
            () => c.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
            ms,
          );
          return c.signal;
        }) as typeof AbortSignal.timeout;
        // A fetch that never answers on its own and rejects like real fetch
        // when its signal aborts.
        fetchMock.mockImplementation(
          (_url: string, init: { signal: AbortSignal }) =>
            new Promise((_resolve, reject) => {
              init.signal.addEventListener('abort', () => reject(init.signal.reason));
            }),
        );
      });

      afterEach(() => {
        AbortSignal.timeout = realTimeout;
        jest.useRealTimers();
      });

      it('still waiting at 3689.999s; at 3690s resolves with the browser timeout text; one fetch only', async () => {
        let settled: { response: string } | null = null;
        const p = chatService.sendMessage(RUN_INPUT).then((r) => (settled = r));

        await jest.advanceTimersByTimeAsync(3_689_999);
        expect(settled).toBeNull();

        await jest.advanceTimersByTimeAsync(1);
        await p;
        expect(settled!.response).toBe(BROWSER_TIMEOUT_TEXT);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // Nothing re-sends later either.
        await jest.advanceTimersByTimeAsync(2_000_000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('getHistory', () => {
    it('G7: falsy session_id → [] with zero HTTP calls', async () => {
      const result = await chatService.getHistory({
        ...HISTORY_INPUT,
        session_id: '',
      });

      expect(result).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('POSTs to /api/agent/history and unwraps .history', async () => {
      const history = [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello there' },
      ];
      fetchMock.mockResolvedValue(okJson({ history }));

      const result = await chatService.getHistory(HISTORY_INPUT);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('/api/agent/history');
      expect(init.body).toBe(JSON.stringify(HISTORY_INPUT));
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(result).toEqual(history);
    });

    it('failure → console.error + [] (history never blocks chat)', async () => {
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      fetchMock.mockRejectedValue(new Error('network down'));

      const result = await chatService.getHistory(HISTORY_INPUT);

      expect(result).toEqual([]);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('non-ok HTTP status → [] rather than a throw', async () => {
      const consoleSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      fetchMock.mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => ({ error: 'upstream unreachable' }),
      });

      const result = await chatService.getHistory(HISTORY_INPUT);

      expect(result).toEqual([]);
      consoleSpy.mockRestore();
    });

    it("stored Hermes timeout marker is shown as the timeout sentinel; real replies untouched", async () => {
      fetchMock.mockResolvedValue(
        okJson({
          history: [
            { role: 'user', content: HERMES_REPLY_TIMEOUT_TEXT },
            { role: 'assistant', content: HERMES_REPLY_TIMEOUT_TEXT },
            { role: 'assistant', content: 'Real answer' },
          ],
        }),
      );

      const result = await chatService.getHistory(HISTORY_INPUT);

      expect(result[0]).toEqual({ role: 'user', content: HERMES_REPLY_TIMEOUT_TEXT });
      expect(result[1].content).toMatch(/^Error: Timed out waiting for the agent \(agent worker reply limit\)/);
      expect(result[2]).toEqual({ role: 'assistant', content: 'Real answer' });
    });
  });

  // Timeout/UI repair (2026-10-29), outcome follow-up: sendMessage returns an
  // explicit outcome. Exact Hermes failure markers are never "completed";
  // agent prose that starts with "Error:" is an answer, kept verbatim.
  describe('explicit send outcome', () => {
    it("exact '[agent did not reply in time]' (200) → unchanged timeout sentinel, timed_out, one fetch", async () => {
      fetchMock.mockResolvedValue(okJson({ response: HERMES_REPLY_TIMEOUT_TEXT, session_id: 'sess-existing' }));

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result).toEqual({
        response:
          'Error: Timed out waiting for the agent (agent worker reply limit). The worker stopped waiting and returned ' +
          '"[agent did not reply in time]" instead of an answer. The agent may still be working in the background ' +
          "and may still write its outputs. No automatic retry was made. Check the agent's outputs before resubmitting.",
        session_id: 'sess-existing',
        outcome: 'timed_out',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("exact '[agent processing failed]' (200) → failed, honest worker-failure text, never completed", async () => {
      fetchMock.mockResolvedValue(okJson({ response: '[agent processing failed]', session_id: 's' }));

      const result = await chatService.sendMessage(RUN_INPUT);

      expect(result.outcome).toBe('failed');
      expect(result.response).toBe(
        'Error: The agent worker reported a failure ("[agent processing failed]") instead of an answer. ' +
          'The agent may have stopped, or may still be working in the background. No automatic retry was made. ' +
          "Check the agent's outputs before resubmitting.",
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([...HERMES_FAILURE_MARKERS.entries()])(
      'every known Hermes marker %s → %s, never completed (also with whitespace)',
      async (marker, expected) => {
        fetchMock.mockResolvedValue(okJson({ response: `  ${marker}\n`, session_id: 's' }));
        const result = await chatService.sendMessage(RUN_INPUT);
        expect(result.outcome).toBe(expected);
        expect(result.outcome).not.toBe('completed');
        expect(result.response).toContain(`"${marker}"`);
      },
    );

    it('real content that merely mentions a marker is preserved verbatim and completed', async () => {
      const real = 'Earlier the worker said [agent processing failed], but the plan is done.';
      fetchMock.mockResolvedValue(okJson({ response: real, session_id: 's' }));
      const result = await chatService.sendMessage(RUN_INPUT);
      expect(result).toEqual({ response: real, session_id: 's', outcome: 'completed' });
    });

    it('agent prose that begins with "Error:" is preserved verbatim and completed (not Failed by prefix)', async () => {
      const prose = 'Error: handling in the form component is missing; I added a fallback and a test.';
      fetchMock.mockResolvedValue(okJson({ response: prose, session_id: 's' }));
      const result = await chatService.sendMessage(RUN_INPUT);
      expect(result).toEqual({ response: prose, session_id: 's', outcome: 'completed' });
    });

    it('route 504 → timed_out; browser timeout → timed_out; unreachable → failed; no content → failed', async () => {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 504, json: async () => ({ error: 'x' }) });
      expect((await chatService.sendMessage(RUN_INPUT)).outcome).toBe('timed_out');

      fetchMock.mockRejectedValueOnce(new DOMException('t', 'TimeoutError'));
      expect((await chatService.sendMessage(RUN_INPUT)).outcome).toBe('timed_out');

      fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
      expect((await chatService.sendMessage(RUN_INPUT)).outcome).toBe('failed');

      fetchMock.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({ error: 'boom' }) });
      expect((await chatService.sendMessage(RUN_INPUT)).outcome).toBe('failed');

      fetchMock.mockResolvedValueOnce(okJson({ session_id: 's' }));
      const none = await chatService.sendMessage(RUN_INPUT);
      expect(none).toMatchObject({ response: 'Error: No response content.', outcome: 'failed' });

      expect(fetchMock).toHaveBeenCalledTimes(5); // one per send, never retried
    });

    it('mock mode reports completed', async () => {
      delete process.env.NEXT_PUBLIC_CHAT_MODE;
      const result = await chatService.sendMessage(RUN_INPUT);
      expect(result.outcome).toBe('completed');
    });
  });

  describe('legacySendOutcome (narrow fallback for results without an outcome)', () => {
    it.each([
      ['Real answer', 'completed'],
      ['Error: handling is missing in the form; fixed.', 'completed'],
      ['Error: something an agent wrote', 'completed'],
      ['Error: Timed out waiting for the agent (HTTP 504). x', 'timed_out'],
      ['Error: Timed out waiting for the agent after 3690s (browser limit). x', 'timed_out'],
      ['Error: Could not reach Agent Service. Details: x', 'failed'],
      ['Error: No response content.', 'failed'],
      ['Error: The agent worker reported a failure ("[agent processing failed]") x', 'failed'],
      ['[agent processing failed]', 'failed'],
      ['[agent did not reply in time]', 'timed_out'],
    ])('%s → %s', (text, outcome) => {
      expect(legacySendOutcome(text)).toBe(outcome);
    });
  });
});
