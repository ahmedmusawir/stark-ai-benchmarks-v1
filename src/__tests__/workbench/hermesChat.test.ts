import { webcrypto } from 'node:crypto';
import { createProjectStore } from '@/services/workbench/projectStore';
import { createProjectChat } from '@/services/workbench/projectChat';
import { ARCHITECT } from '@/types/workbench';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const original = global.fetch;
const api = jest.fn();
beforeEach(() => { global.fetch = api; });
afterEach(() => { global.fetch = original; });

function setup() {
  let raw: string | null = null;
  const storage = { getItem: () => raw, setItem: (_: string, value: string) => { raw = value; } };
  const transport = { sendMessage: jest.fn(), getHistory: jest.fn() };
  const open = () => {
    const store = createProjectStore('test-user', 'live', storage);
    store.hydrate();
    return { store, chat: createProjectChat(store, transport, true, true) };
  };
  const { store, chat } = open();
  const id = store.create({ name: 'Sample', description: 'A project', startingPoint: 'New website', sourceUrl: '', repository: '' })!;
  store.thread(id, ARCHITECT, t => ({ ...t, draft: 'Original' }));
  return { store, chat, open, id, transport };
}

test('duplicate submit is suppressed, reload reconnects by ID and a late reply cannot touch the new scope', async () => {
  const { store, chat, open, id, transport } = setup();
  let release!: (response: Response) => void;
  api.mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }));
  const pending = chat.send(id, ARCHITECT);
  await chat.send(id, ARCHITECT, 'Duplicate');
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0][0]).toBe('/api/agent/hermes');
  const { session_id, submission_id } = JSON.parse(api.mock.calls[0][1].body);
  store.thread(id, ARCHITECT, t => ({ ...t, draft: 'Next draft' }));
  store.dispose();
  const next = open();
  expect(next.store.getThread(id, ARCHITECT)?.messages).toEqual([]);
  const answer = (content: string) => Response.json({ session_id, submission_id, status: 'completed',
    messages: [{ role: 'user', content: 'Original' }, { role: 'assistant', content }] });
  api.mockResolvedValueOnce(answer('Recovered'));
  await next.chat.history(id, ARCHITECT);
  const request = JSON.parse(api.mock.calls[1][1].body);
  expect(request).toMatchObject({ action: 'history', submission_id, session_id });
  expect(request.message).toBeUndefined();
  release(answer('Stale'));
  await pending;
  const thread = next.store.getThread(id, ARCHITECT);
  expect(thread?.messages.at(-1)?.content).toBe('Recovered');
  expect(thread?.draft).toBe('Next draft');
  expect(transport.sendMessage).not.toHaveBeenCalled();
});

test('unknown outcome blocks sends and requires explicit recovery of the original submission', async () => {
  const { store, chat, id } = setup();
  api.mockRejectedValueOnce(new Error('network'));
  await chat.send(id, ARCHITECT);
  expect(store.getThread(id, ARCHITECT)?.status).toBe('uncertain');
  const { session_id, submission_id } = JSON.parse(api.mock.calls[0][1].body);
  api.mockResolvedValueOnce(Response.json({ session_id, submission_id, status: 'unconfirmed' }));
  await chat.history(id, ARCHITECT);
  await chat.send(id, ARCHITECT, 'Again');
  expect(api).toHaveBeenCalledTimes(2);
  expect(store.getThread(id, ARCHITECT)?.recoverable).toBe(true);
  api.mockResolvedValueOnce(Response.json({ session_id, submission_id, status: 'failed' }));
  await chat.history(id, ARCHITECT, true);
  const body = JSON.parse(api.mock.calls[2][1].body);
  expect(body).toMatchObject({ action: 'recover', submission_id });
  expect(body.message).toBeUndefined();
  expect(store.getThread(id, ARCHITECT)?.status).toBe('failed');
});
