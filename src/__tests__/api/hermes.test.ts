import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { POST } from '@/app/api/agent/hermes/route';
import { signInAs } from './fixtures/mockSupabaseAuth';

jest.mock('@/utils/supabase/server', () => ({
  createClient: () => jest.requireActual('./fixtures/mockSupabaseAuth').fakeCreateClient(),
}));
jest.mock('@/utils/get-user-role', () => ({
  getUserRole: (id: string) => jest.requireActual('./fixtures/mockSupabaseAuth').fakeGetUserRole(id),
}));

const dir = mkdtempSync(join(tmpdir(), 'wb-ownership-'));
const original = global.fetch;
const gateway = jest.fn();
const send = () => ({
  user_id: randomUUID(), project_id: randomUUID(), agent_name: 'web_architect_agent',
  session_id: randomUUID(), submission_id: randomUUID(), action: 'submit', previous_id: null, message: 'Test input',
});
function post(input: object) {
  return POST(new Request('http://localhost/api/agent/hermes', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  }));
}
function read({ user_id, project_id, agent_name, session_id, submission_id }: ReturnType<typeof send>, action = 'poll') {
  return post({ user_id, project_id, agent_name, session_id, submission_id, action });
}
beforeAll(() => {
  process.env.NEXT_PUBLIC_CHAT_MODE = 'live';
  process.env.NEXT_PUBLIC_HERMES_ARCHITECT = 'true';
  process.env.WORKBENCH_DATA_DIR = dir;
  process.env.HERMES_ARCHITECT_ENV_FILE = join(dir, '.env');
  writeFileSync(process.env.HERMES_ARCHITECT_ENV_FILE, 'API_SERVER_KEY=' + randomUUID());
  global.fetch = gateway;
});
afterAll(() => {
  global.fetch = original;
  rmSync(dir, { recursive: true });
});

test('denies anonymous, disallowed role, forged account, unknown profile and upstream parameters', async () => {
  const data = send();
  signInAs(null);
  expect((await post(data)).status).toBe(401);
  signInAs(data.user_id, null);
  expect((await post(data)).status).toBe(403);
  signInAs(randomUUID());
  expect((await post(data)).status).toBe(403);
  signInAs(data.user_id);
  expect((await post({ ...data, agent_name: 'reviewer_astra' })).status).toBe(400);
  expect((await post({ ...data, run_id: 'foreign' })).status).toBe(400);
  expect(gateway).not.toHaveBeenCalled();
});

test('two accounts cannot share project, thread, history, poll or logical send', async () => {
  const data = send();
  signInAs(data.user_id);
  gateway.mockResolvedValueOnce(Response.json({ run_id: 'run_first' }));
  expect((await post(data)).status).toBe(202);
  const other = send();
  signInAs(other.user_id);
  for (const action of ['poll', 'history', 'recover'])
    expect((await read({ ...data, user_id: other.user_id }, action)).status).toBe(404);
  expect((await post({ ...other, project_id: data.project_id })).status).toBe(404);
  expect((await post({ ...other, session_id: data.session_id })).status).toBe(404);
  expect((await post({ ...other, submission_id: data.submission_id })).status).toBe(409);
  expect(gateway).toHaveBeenCalledTimes(1);
});

test('reserves once, checks IDs, filters records and continues only from latest submission', async () => {
  const data = send();
  signInAs(data.user_id);
  gateway.mockResolvedValueOnce(Response.json({ run_id: 'run_safe' }));
  await Promise.all([post(data), post(data)]);
  const session_id = JSON.parse(gateway.mock.calls[0][1].body).session_id;
  expect(session_id).not.toBe(data.session_id);
  expect((await post({ ...data, message: 'changed' })).status).toBe(409);
  const next = { ...data, submission_id: randomUUID(), previous_id: data.submission_id, message: 'More' };
  expect((await post(next)).status).toBe(409);
  const reply = { session_id, status: 'completed', output: 'Visible answer', run_id: 'run_safe', reasoning: 'private' };
  gateway.mockResolvedValueOnce(Response.json({ ...reply, session_id: randomUUID() }));
  expect((await read(data)).status).toBe(503);
  gateway.mockResolvedValueOnce(Response.json(reply));
  const messages = [{ role: 'user', content: data.message }, { role: 'assistant', content: reply.output }];
  expect((await (await read(data)).json()).messages).toEqual(messages);
  gateway.mockResolvedValueOnce(Response.json({ session_id, data: [
    { id: 1, ...messages[0] }, { id: 2, role: 'tool', content: 'private' },
    { id: 3, role: 'assistant', content: 'interim' }, { id: 4, ...messages[1], reasoning: 'private' },
  ], pagination: { limit: 100, order: 'oldest' } }));
  expect(await (await read(data, 'history')).json()).toEqual({
    session_id: data.session_id, submission_id: data.submission_id, messages, status: 'completed', cached: false,
  });
  gateway.mockResolvedValueOnce(Response.json({ run_id: 'run_next' }));
  expect((await post(next)).status).toBe(202);
  expect(JSON.parse(gateway.mock.calls.at(-1)[1].body)).toEqual({ session_id, input: 'More' });
  expect((await post(data)).status).toBe(409);
  expect(gateway.mock.calls.filter(([, opts]) => opts.method === 'POST')).toHaveLength(2);
});

test('lost admission never auto-resends and explicit recovery uses the original key and payload', async () => {
  const data = send();
  signInAs(data.user_id);
  gateway.mockRejectedValueOnce(new Error('offline'));
  expect((await post(data)).status).toBe(503);
  expect((await (await read(data, 'history')).json()).status).toBe('unconfirmed');
  expect(gateway).toHaveBeenCalledTimes(1);
  gateway.mockResolvedValueOnce(Response.json({ run_id: 'run_recovered' }));
  expect((await read(data, 'recover')).status).toBe(202);
  const [first, second] = gateway.mock.calls.map(call => call[1]);
  expect(first.body === second.body && first.headers['Idempotency-Key'] === second.headers['Idempotency-Key']).toBe(true);
});

test('workforce uses separate routes, credentials and sessions without reassigning the project', async () => {
  process.env.HERMES_WORKFORCE_ENABLED = 'true';
  process.env.HERMES_DESIGNER_ENV_FILE = join(dir, 'designer.env');
  writeFileSync(process.env.HERMES_DESIGNER_ENV_FILE, 'API_SERVER_KEY=' + randomUUID());
  const architect = send();
  const designer = { ...send(), agent_name: 'web_designer_agent', project_id: architect.project_id, user_id: architect.user_id };
  signInAs(architect.user_id);
  gateway.mockResolvedValueOnce(Response.json({ run_id: 'run_aa' }));
  expect((await post(architect)).status).toBe(202);
  const foreign = { ...designer, user_id: randomUUID() };
  signInAs(foreign.user_id);
  expect((await post(foreign)).status).toBe(404);
  signInAs(architect.user_id);
  gateway.mockResolvedValueOnce(Response.json({ run_id: 'run_dd' }));
  expect((await post(designer)).status).toBe(202);
  const [a, b] = gateway.mock.calls;
  expect(a[0]).toBe('http://127.0.0.1:18642/p/web_architect_agent/v1/runs');
  expect(b[0]).toBe('http://127.0.0.1:18642/p/web_designer_agent/v1/runs');
  expect(a[1].headers.Authorization !== b[1].headers.Authorization).toBe(true);
  expect(JSON.parse(a[1].body).session_id).not.toBe(JSON.parse(b[1].body).session_id);
  expect((await read({ ...architect, agent_name: designer.agent_name }, 'history')).status).toBe(404);
  expect((await post({ ...designer, agent_name: 'web_designer_contest_agent' })).status).toBe(400);
  delete process.env.HERMES_DESIGNER_ENV_FILE;
  expect((await read(designer)).status).toBe(503);
  expect(gateway).toHaveBeenCalledTimes(2);
  delete process.env.HERMES_WORKFORCE_ENABLED;
});
