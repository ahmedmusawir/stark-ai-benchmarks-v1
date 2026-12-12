/**
 * Unit tests for the native ADK connector lib (BIM-002).
 * Intent (Rule K9): the ported jewels behave byte-equivalently to the wrapper
 * oracle — response selection (reversed scan), history normalization, the
 * not-found→create→retry-ONCE loop, and session-id bootstrap — against
 * realistic fixtures in both author styles (FLAG-1 ruling).
 */

import {
  AGENT_RUN_BUDGET_MS,
  ConnectorError,
  extractResponse,
  extractResponseText,
  INPUT_REQUIRED_FUNCTION,
  isSessionNotFound,
  newSessionId,
  normalizeHistory,
  runAgentFlow,
  sessionUrl,
} from '@/app/api/agent/_lib/adk';
import type { RunAgentRequest } from '@/types';

import {
  authorModelStyleEvents,
  authorModelStyleExpected,
  emptyEvents,
  happyPathEvents,
  happyPathExpected,
  historyEmptySession,
  historySession,
  historySessionExpected,
  malformedEvents,
  multiEventExpected,
  multiEventRun,
  sessionNotFound404,
} from './fixtures/adk-events';

const BUNDLE = 'https://bundle.example.test';

describe('extractResponseText (R5 response selection)', () => {
  it('selects the model text from a happy-path run (canonical author style)', () => {
    expect(extractResponseText(happyPathEvents)).toBe(happyPathExpected);
  });

  it('reversed scan selects the LAST model text in a multi-event run', () => {
    expect(extractResponseText(multiEventRun)).toBe(multiEventExpected);
  });

  it('parses the author:"model" style identically (FLAG-1 dual-style)', () => {
    expect(extractResponseText(authorModelStyleEvents)).toBe(
      authorModelStyleExpected,
    );
  });

  it('returns null for an empty event array', () => {
    expect(extractResponseText(emptyEvents)).toBeNull();
  });

  it('returns null for malformed events without crashing', () => {
    expect(extractResponseText(malformedEvents)).toBeNull();
  });

  it('returns null for non-array input', () => {
    expect(extractResponseText({ detail: 'oops' })).toBeNull();
    expect(extractResponseText(null)).toBeNull();
  });
});

/**
 * Real shape recorded 2026-10-31 (Web Developer, ADK 2.7.1): Hermes marked the
 * reply input-required, ADK encoded it as a function-call part and the text
 * lived only in args.input_required → the old text-only scan returned null and
 * the Workbench showed "HTTP 502: No model response in events" after 21s.
 * On the wire (/run, by_alias) the key is camelCase `functionCall`; the ADK
 * sqlite store writes `function_call`. Both are covered.
 */
const inputRequiredWireEvents = [
  { author: 'user', content: { role: 'user', parts: [{ text: 'colour?' }] } },
  {
    author: 'web_devops_agent',
    content: {
      role: 'model',
      parts: [
        {
          functionCall: {
            id: 'fc-2',
            name: INPUT_REQUIRED_FUNCTION,
            args: { input_required: 'Which colour should the smoke badge be?' },
          },
        },
      ],
    },
  },
];

const inputRequiredEvents = [
  { author: 'user', content: { role: 'user', parts: [{ text: 'implement the site' }] } },
  { author: 'web_developer_agent', custom_metadata: { 'a2a:task_id': 't-1' } },
  {
    author: 'web_developer_agent',
    content: {
      role: 'model',
      parts: [
        {
          function_call: {
            id: 'fc-1',
            name: INPUT_REQUIRED_FUNCTION,
            args: { input_required: 'I verified R-015. Please confirm via the operator channel.' },
          },
        },
      ],
    },
    custom_metadata: { 'a2a:task_id': 't-1' },
  },
];

describe('extractResponse (A2.4 input-required encoding)', () => {
  it('reads the agent text out of ADK\'s input-required function_call and flags the state', () => {
    expect(extractResponse(inputRequiredEvents)).toEqual({
      text: 'I verified R-015. Please confirm via the operator channel.',
      agentState: 'input_required',
    });
    expect(extractResponseText(inputRequiredEvents)).toBe(
      'I verified R-015. Please confirm via the operator channel.',
    );
  });

  it('accepts the camelCase `functionCall` key ADK\'s HTTP API actually sends', () => {
    expect(extractResponse(inputRequiredWireEvents)).toEqual({
      text: 'Which colour should the smoke badge be?',
      agentState: 'input_required',
    });
  });

  it('a plain text reply is reported as completed', () => {
    expect(extractResponse(happyPathEvents)).toEqual({
      text: happyPathExpected,
      agentState: 'completed',
    });
  });

  it('ignores other function calls and empty input_required args', () => {
    const events = [
      { content: { role: 'model', parts: [{ function_call: { name: 'other_tool', args: { input_required: 'x' } } }] } },
      { content: { role: 'model', parts: [{ function_call: { name: INPUT_REQUIRED_FUNCTION, args: { input_required: '' } } }] } },
    ];
    expect(extractResponse(events)).toBeNull();
  });

  it('normalizeHistory keeps the input-required reply as an assistant turn', () => {
    expect(normalizeHistory({ events: inputRequiredEvents })).toEqual([
      { role: 'user', content: 'implement the site' },
      { role: 'assistant', content: 'I verified R-015. Please confirm via the operator channel.' },
    ]);
  });
});

describe('normalizeHistory (A2.3 §4)', () => {
  it('maps mixed turns to Message[], skipping non-text events, order preserved', () => {
    expect(normalizeHistory(historySession)).toEqual(historySessionExpected);
  });

  it('normalizes an empty-events session to [] (the N7 shape)', () => {
    expect(normalizeHistory(historyEmptySession)).toEqual([]);
  });

  it('degrades to [] for malformed sessions, never crashes', () => {
    expect(normalizeHistory(null)).toEqual([]);
    expect(normalizeHistory({})).toEqual([]);
    expect(normalizeHistory({ events: 'nope' })).toEqual([]);
    expect(normalizeHistory({ events: malformedEvents })).toEqual([]);
  });
});

describe('isSessionNotFound', () => {
  it('matches 404 status', () => {
    expect(isSessionNotFound(404, '')).toBe(true);
  });

  it('matches the detail text regardless of status', () => {
    expect(
      isSessionNotFound(500, JSON.stringify(sessionNotFound404)),
    ).toBe(true);
  });

  it('does not match other failures', () => {
    expect(isSessionNotFound(500, '{"detail":"boom"}')).toBe(false);
    expect(isSessionNotFound(422, 'validation error')).toBe(false);
  });
});

describe('newSessionId (R4)', () => {
  it("preserves the wrapper's session-${Date.now()} convention", () => {
    expect(newSessionId()).toMatch(/^session-\d+$/);
  });
});

describe('sessionUrl', () => {
  it('builds the native path with encoded segments', () => {
    expect(sessionUrl(BUNDLE, 'jarvis_agent', 'u/1', 'session-1')).toBe(
      `${BUNDLE}/apps/jarvis_agent/users/u%2F1/sessions/session-1`,
    );
  });
});

describe('runAgentFlow (session bootstrap + retry-once)', () => {
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;
  const ctx = { baseUrl: BUNDLE, auth: null };

  const REQ: RunAgentRequest = {
    agent_name: 'jarvis_agent',
    message: 'status report',
    user_id: 'u-1',
    session_id: 'session-42',
  };

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  const okRun = () =>
    new Response(JSON.stringify(happyPathEvents), { status: 200 });
  const okCreate = () => new Response('{}', { status: 200 });
  const notFound = () =>
    new Response(JSON.stringify(sessionNotFound404), { status: 404 });

  it('existing session: exactly one /run call, correct native payload', async () => {
    fetchMock.mockResolvedValueOnce(okRun());

    const result = await runAgentFlow(ctx, REQ);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BUNDLE}/run`);
    expect(JSON.parse(init.body)).toEqual({
      app_name: 'jarvis_agent',
      user_id: 'u-1',
      session_id: 'session-42',
      new_message: { role: 'user', parts: [{ text: 'status report' }] },
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(result).toEqual({
      response: happyPathExpected,
      session_id: 'session-42',
      agent_state: 'completed',
    });
  });

  it('null session (N5): generates session-${Date.now()}, creates, then runs', async () => {
    fetchMock.mockResolvedValueOnce(okCreate()).mockResolvedValueOnce(okRun());

    const result = await runAgentFlow(ctx, { ...REQ, session_id: null });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [createUrl, createInit] = fetchMock.mock.calls[0];
    expect(createUrl).toMatch(
      new RegExp(`^${BUNDLE}/apps/jarvis_agent/users/u-1/sessions/session-\\d+$`),
    );
    expect(createInit.method).toBe('POST');
    expect(createInit.body).toBe('{}');
    const [runUrl] = fetchMock.mock.calls[1];
    expect(runUrl).toBe(`${BUNDLE}/run`);
    expect(result.session_id).toMatch(/^session-\d+$/);
    expect(result.response).toBe(happyPathExpected);
  });

  it('session-not-found (N6): exactly one create + one retry, then success', async () => {
    fetchMock
      .mockResolvedValueOnce(notFound()) // run #1 → 404
      .mockResolvedValueOnce(okCreate()) // create
      .mockResolvedValueOnce(okRun()); // run #2 → 200

    const result = await runAgentFlow(ctx, REQ);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BUNDLE}/run`);
    expect(fetchMock.mock.calls[1][0]).toBe(
      `${BUNDLE}/apps/jarvis_agent/users/u-1/sessions/session-42`,
    );
    expect(fetchMock.mock.calls[2][0]).toBe(`${BUNDLE}/run`);
    expect(result).toEqual({
      response: happyPathExpected,
      session_id: 'session-42',
      agent_state: 'completed',
    });
  });

  it('shared budgets: run call 3630s, flow total 3645s, create 10s', () => {
    expect(AGENT_RUN_BUDGET_MS).toEqual({ total: 3_645_000, runCall: 3_630_000, createCall: 10_000 });
  });

  it('run call requests AbortSignal.timeout(3630s) when the full budget remains', async () => {
    const spy = jest.spyOn(AbortSignal, 'timeout');
    try {
      fetchMock.mockResolvedValueOnce(okRun());
      await runAgentFlow(ctx, REQ);
      expect(spy).toHaveBeenCalledWith(3_630_000);
    } finally {
      spy.mockRestore();
    }
  });

  it('run timeout (AbortSignal.timeout) → ConnectorError 504 with an explanatory message, no retry', async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    );

    await expect(runAgentFlow(ctx, REQ)).rejects.toMatchObject({
      status: 504,
      message: expect.stringMatching(
        /^Agent run exceeded its allotted 3630s and was abandoned\..*No automatic retry was made\.$/,
      ),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retry run after session-not-found gets the SHORTER remaining budget, and the message says so (not 3630s)', async () => {
    // Deterministic clock. Run #1 answers session-not-found after 20s, create
    // takes 5s → 3620s of the 3645s flow budget remain for the single retry.
    const t0 = 1_700_000_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(t0);
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');
    try {
      fetchMock
        .mockImplementationOnce(async () => {
          nowSpy.mockReturnValue(t0 + 20_000);
          return notFound();
        })
        .mockImplementationOnce(async () => {
          nowSpy.mockReturnValue(t0 + 25_000);
          return okCreate();
        })
        .mockRejectedValueOnce(
          new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        );

      await expect(runAgentFlow(ctx, REQ)).rejects.toMatchObject({
        status: 504,
        message: expect.stringMatching(
          /^Agent run exceeded its allotted 3620s \(the remainder of the 3645s flow budget; the standalone cap is 3630s\) and was abandoned\./,
        ),
      });
      expect(timeoutSpy.mock.calls.map((c) => c[0])).toEqual([3_630_000, 10_000, 3_620_000]);
      expect(fetchMock).toHaveBeenCalledTimes(3); // run, create, ONE retry — no timeout retry
    } finally {
      nowSpy.mockRestore();
      timeoutSpy.mockRestore();
    }
  });

  it('sub-10s remaining budget is reported with one decimal, not rounded to a misleading whole number', async () => {
    const t0 = 1_700_000_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(t0);
    try {
      fetchMock
        .mockImplementationOnce(async () => {
          nowSpy.mockReturnValue(t0 + 3_637_500); // 7.5s left
          return notFound();
        })
        .mockResolvedValueOnce(okCreate())
        .mockRejectedValueOnce(
          new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        );

      await expect(runAgentFlow(ctx, REQ)).rejects.toMatchObject({
        status: 504,
        message: expect.stringMatching(/^Agent run exceeded its allotted 7\.5s \(the remainder of the 3645s flow budget/),
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  describe('full 3630s run-call boundary under fake timers', () => {
    const realTimeout = AbortSignal.timeout;

    beforeEach(() => {
      jest.useFakeTimers();
      AbortSignal.timeout = ((ms: number) => {
        const c = new AbortController();
        setTimeout(
          () => c.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
          ms,
        );
        return c.signal;
      }) as typeof AbortSignal.timeout;
      fetchMock.mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(init.signal.reason));
          }),
      );
    });

    afterEach(() => {
      AbortSignal.timeout = realTimeout;
      fetchMock.mockReset();
      jest.useRealTimers();
    });

    it('pending at 3629.999s; 504 at 3630s; exactly one upstream call, none later', async () => {
      let outcome: unknown = 'pending';
      const p = runAgentFlow(ctx, REQ).catch((e) => (outcome = e));

      await jest.advanceTimersByTimeAsync(3_629_999);
      expect(outcome).toBe('pending');

      await jest.advanceTimersByTimeAsync(1);
      await p;
      expect(outcome).toBeInstanceOf(ConnectorError);
      expect(outcome).toMatchObject({
        status: 504,
        message: expect.stringMatching(/^Agent run exceeded its allotted 3630s and was abandoned\./),
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(2_000_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it('session create timeout → 504 naming the 10s create cap, run never attempted', async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    );

    await expect(runAgentFlow(ctx, { ...REQ, session_id: null })).rejects.toMatchObject({
      status: 504,
      message: expect.stringMatching(/^Session create exceeded its allotted 10s and was abandoned/),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('non-timeout network rejection still propagates untouched (route maps it to 502)', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(runAgentFlow(ctx, REQ)).rejects.toThrow('ECONNREFUSED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retry failure (N6): second run failure → ConnectorError 502, no third run', async () => {
    fetchMock
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(okCreate())
      .mockResolvedValueOnce(
        new Response('{"detail":"boom"}', { status: 500 }),
      );

    await expect(runAgentFlow(ctx, REQ)).rejects.toMatchObject({
      status: 502,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('non-not-found run failure → 502 with NO retry', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('{"detail":"internal"}', { status: 500 }),
    );

    await expect(runAgentFlow(ctx, REQ)).rejects.toBeInstanceOf(ConnectorError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('input-required reply → 200 with the agent text and agent_state input_required (not a 502)', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(inputRequiredEvents), { status: 200 }),
    );

    await expect(runAgentFlow(ctx, REQ)).resolves.toEqual({
      response: 'I verified R-015. Please confirm via the operator channel.',
      session_id: 'session-42',
      agent_state: 'input_required',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('plain reply carries agent_state completed', async () => {
    fetchMock.mockResolvedValueOnce(okRun());
    await expect(runAgentFlow(ctx, REQ)).resolves.toMatchObject({ agent_state: 'completed' });
  });

  it('run succeeds but no model text in events → 502 "No model response in events"', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(emptyEvents), { status: 200 }),
    );

    await expect(runAgentFlow(ctx, REQ)).rejects.toMatchObject({
      status: 502,
      message: 'No model response in events',
    });
  });

  it('forwards the Authorization header on create AND run (R2)', async () => {
    fetchMock.mockResolvedValueOnce(okCreate()).mockResolvedValueOnce(okRun());

    await runAgentFlow(
      { baseUrl: BUNDLE, auth: 'Bearer tok-123' },
      { ...REQ, session_id: null },
    );

    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers.Authorization).toBe('Bearer tok-123');
    }
  });
});
