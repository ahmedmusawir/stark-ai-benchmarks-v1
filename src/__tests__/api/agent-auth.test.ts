/**
 * Caller identity on /api/agent/* (A2.7, 2026-11-01).
 * Intent: the browser cannot choose who it is. No valid Supabase session →
 * 401 with zero upstream calls; a role outside the page's allow-list → 403;
 * a body user_id that is not the verified user → 403 with zero upstream
 * calls; every upstream ADK call is made under the verified id, so another
 * user's session id can never be read or continued.
 */

import { POST as historyPOST } from '@/app/api/agent/history/route';
import { GET as instructionsGET, PUT as instructionsPUT } from '@/app/api/agent/instructions/route';
import { POST as runPOST } from '@/app/api/agent/run/route';

import { happyPathEvents, historySession } from './fixtures/adk-events';
import { authState, signInAs } from './fixtures/mockSupabaseAuth';

jest.mock('@/utils/supabase/server', () => ({
  createClient: () => jest.requireActual('./fixtures/mockSupabaseAuth').fakeCreateClient(),
}));
jest.mock('@/utils/get-user-role', () => ({
  getUserRole: (id: string) => jest.requireActual('./fixtures/mockSupabaseAuth').fakeGetUserRole(id),
}));
const storageCtor = jest.fn();
jest.mock('@google-cloud/storage', () => ({
  Storage: jest.fn().mockImplementation(() => storageCtor()),
}));

const BUNDLE = 'https://bundle.example.test';
const TONY = 'ca62b315-1db0-4921-b47d-a7a31eacfc15';
const OTHER = '11111111-2222-3333-4444-555555555555';
const fetchMock = jest.fn();

const post = (path: string, body: Record<string, unknown>) =>
  new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const okRun = () => new Response(JSON.stringify(happyPathEvents), { status: 200 });
const okCreate = () => new Response('{}', { status: 200 });

describe('/api/agent/* caller identity', () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    fetchMock.mockReset();
    storageCtor.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.ADK_BUNDLE_URL_V1 = BUNDLE;
    process.env.GCS_BUCKET = 'bucket';
    process.env.GCS_BASE_FOLDER = 'folder';
    signInAs(TONY, 'superadmin');
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  describe('POST /api/agent/run', () => {
    const body = (extra: Record<string, unknown> = {}) => ({
      agent_name: 'web_developer_agent',
      message: 'hello',
      session_id: 'session-42',
      ...extra,
    });

    it('401 with no Supabase session — no upstream call', async () => {
      signInAs(null);
      const res = await runPOST(post('/api/agent/run', body({ user_id: TONY })));
      expect(res.status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('401 when Supabase rejects the token (forged/expired cookie)', async () => {
      authState.getUserError = true;
      const res = await runPOST(post('/api/agent/run', body({ user_id: TONY })));
      expect(res.status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('403 for a signed-in account with no allowed role', async () => {
      signInAs(OTHER, null);
      const res = await runPOST(post('/api/agent/run', body()));
      expect(res.status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('403 when the body claims another user_id — impersonation refused, no upstream call', async () => {
      signInAs(OTHER, 'member');
      const res = await runPOST(post('/api/agent/run', body({ user_id: TONY })));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'user_id does not match the signed-in user' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('omitted user_id → upstream run uses the verified id', async () => {
      fetchMock.mockResolvedValueOnce(okRun());
      const res = await runPOST(post('/api/agent/run', body()));
      expect(res.status).toBe(200);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).user_id).toBe(TONY);
    });

    it("another user's session id is only ever addressed under the caller's own id", async () => {
      // OTHER tries to continue TONY's session id: ADK scopes by user, so the
      // session is "not found" for OTHER; the flow creates a fresh, empty
      // session under OTHER — TONY's events are never read or appended to.
      signInAs(OTHER, 'member');
      fetchMock
        .mockResolvedValueOnce(new Response('{"detail":"Session not found"}', { status: 404 }))
        .mockResolvedValueOnce(okCreate())
        .mockResolvedValueOnce(okRun());
      const res = await runPOST(post('/api/agent/run', body({ session_id: 'session-1793098981734' })));
      expect(res.status).toBe(200);
      for (const [url, init] of fetchMock.mock.calls) {
        expect(String(url)).not.toContain(TONY);
        if (init?.body && init.body !== '{}') expect(JSON.parse(init.body).user_id).toBe(OTHER);
      }
      expect(fetchMock.mock.calls[1][0]).toBe(
        `${BUNDLE}/apps/web_developer_agent/users/${OTHER}/sessions/session-1793098981734`,
      );
    });

    it('400 for a malformed session_id', async () => {
      const res = await runPOST(post('/api/agent/run', body({ session_id: '../users/x' })));
      expect(res.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/agent/history', () => {
    it('401 with no Supabase session — no upstream call', async () => {
      signInAs(null);
      const res = await historyPOST(
        post('/api/agent/history', { agent_name: 'web_developer_agent', user_id: TONY, session_id: 'session-42' }),
      );
      expect(res.status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('403 when the body claims another user_id', async () => {
      signInAs(OTHER, 'member');
      const res = await historyPOST(
        post('/api/agent/history', { agent_name: 'web_developer_agent', user_id: TONY, session_id: 'session-42' }),
      );
      expect(res.status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("another user's session id is looked up under the caller's id → not found, no data", async () => {
      signInAs(OTHER, 'member');
      fetchMock.mockResolvedValueOnce(new Response('{"detail":"Session not found"}', { status: 404 }));
      const res = await historyPOST(
        post('/api/agent/history', { agent_name: 'web_developer_agent', session_id: 'session-1793098981734' }),
      );
      expect(fetchMock.mock.calls[0][0]).toBe(
        `${BUNDLE}/apps/web_developer_agent/users/${OTHER}/sessions/session-1793098981734`,
      );
      expect(res.status).toBe(502);
      expect(JSON.stringify(await res.json())).not.toContain('history":[{');
    });

    it('own session: upstream GET under the verified id, history returned', async () => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(historySession), { status: 200 }));
      const res = await historyPOST(
        post('/api/agent/history', { agent_name: 'web_developer_agent', user_id: TONY, session_id: 'session-42' }),
      );
      expect(res.status).toBe(200);
      expect(fetchMock.mock.calls[0][0]).toBe(
        `${BUNDLE}/apps/web_developer_agent/users/${TONY}/sessions/session-42`,
      );
    });

    it('400 for a missing or malformed session_id', async () => {
      const res = await historyPOST(post('/api/agent/history', { agent_name: 'web_developer_agent', session_id: '' }));
      expect(res.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('/api/agent/instructions (Mission Control)', () => {
    it('GET 401 with no session — GCS never touched', async () => {
      signInAs(null);
      const res = await instructionsGET(new Request('http://localhost/api/agent/instructions?agent=web_developer_agent'));
      expect(res.status).toBe(401);
      expect(storageCtor).not.toHaveBeenCalled();
    });

    it('PUT 403 for a member (page is admin+) — GCS never touched', async () => {
      signInAs(OTHER, 'member');
      const res = await instructionsPUT(
        new Request('http://localhost/api/agent/instructions', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agent_name: 'web_developer_agent', content: 'x' }),
        }),
      );
      expect(res.status).toBe(403);
      expect(storageCtor).not.toHaveBeenCalled();
    });
  });
});
