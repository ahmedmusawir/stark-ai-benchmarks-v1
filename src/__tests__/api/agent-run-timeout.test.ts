/**
 * POST /api/agent/run — timeout contract (Web Architect 502 repair, 2026-10-28).
 * Intent: a connector-side timeout (AbortSignal.timeout → TimeoutError) must
 * surface as 504 with the connector's explanatory `error`, never as the
 * generic 502 "TimeoutError: ..." string, and must NOT trigger a retry.
 *
 * Uses an agent that exists in config/agents.manifest.json (the older route
 * suites still target `jarvis_agent`, which the manifest no longer lists).
 * Fetch is mocked; no real HTTP and no multi-minute waits.
 */

import { POST } from '@/app/api/agent/run/route';

// Caller identity is server-verified (A2.7): signed in as u-1 / member unless a test says otherwise.
jest.mock('@/utils/supabase/server', () => ({
  createClient: () => jest.requireActual('./fixtures/mockSupabaseAuth').fakeCreateClient(),
}));
jest.mock('@/utils/get-user-role', () => ({
  getUserRole: (id: string) => jest.requireActual('./fixtures/mockSupabaseAuth').fakeGetUserRole(id),
}));

const BUNDLE = 'https://bundle.example.test';
const fetchMock = jest.fn();

function makeRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/agent/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const RUN_BODY = {
  agent_name: 'web_architect_agent',
  message: 'hello',
  user_id: 'u-1',
  session_id: 'session-42',
};

const timeoutError = () =>
  new DOMException('The operation was aborted due to timeout', 'TimeoutError');

describe('POST /api/agent/run — timeout handling', () => {
  const originalFetch = global.fetch;
  const originalEnv = process.env.ADK_BUNDLE_URL_V1;

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.ADK_BUNDLE_URL_V1 = BUNDLE;
  });

  afterAll(() => {
    global.fetch = originalFetch;
    if (originalEnv === undefined) delete process.env.ADK_BUNDLE_URL_V1;
    else process.env.ADK_BUNDLE_URL_V1 = originalEnv;
  });

  it('run timeout → 504 with the connector explanation forwarded verbatim', async () => {
    fetchMock.mockRejectedValueOnce(timeoutError());

    const res = await POST(makeRequest(RUN_BODY));

    expect(res.status).toBe(504);
    const json = await res.json();
    expect(json.error).toMatch(/^Agent run exceeded its allotted 3630s and was abandoned\./);
    expect(json.error).toContain('may still finish its work in the background');
    expect(json.error).toContain('No automatic retry was made.');
    expect(json.error).not.toMatch(/^TimeoutError/);
  });

  it('run timeout → exactly ONE upstream call (no automatic retry)', async () => {
    fetchMock.mockRejectedValueOnce(timeoutError());

    await POST(makeRequest(RUN_BODY));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BUNDLE}/run`);
  });

  it('non-timeout network rejection still → 502 (unchanged contract)', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const res = await POST(makeRequest(RUN_BODY));

    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: 'Error: ECONNREFUSED' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
