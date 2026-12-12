import { webcrypto } from 'node:crypto';
import { createProjectStore, storageKey, type LocalStorageLike } from '@/services/workbench/projectStore';
import { createProjectChat, type ProjectTransport } from '@/services/workbench/projectChat';
import { ARCHITECT, detailsSchema, emptySettings, recordSchema, safeWebUrl, snapshotSchema, type Mode } from '@/types/workbench';
import type { SendResult } from '@/services/chatService';
import type { Message } from '@/types';
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
class MemoryStorage implements LocalStorageLike {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}
function deferred<T>() { let resolve!: (v: T) => void; let reject!: (v: Error) => void; const promise = new Promise<T>((a,b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
const details = (name = 'Project A') => ({ name, description: 'A real project brief', startingPoint: 'New website' as const, sourceUrl: '', repository: '' });
function setup(mode: Mode = 'live', userId = 'user-a', storage = new MemoryStorage()) {
  const store = createProjectStore(userId, mode, storage); store.hydrate();
  const a = store.create(details())!; const b = store.create(details('Project B'))!;
  const transport: jest.Mocked<ProjectTransport> = { sendMessage: jest.fn(), getHistory: jest.fn() };
  const chat = createProjectChat(store, transport, true);
  const draft = (id: string, text = 'Hello') => store.thread(id, ARCHITECT, t => ({ ...t, draft: text }));
  return { store, storage, a, b, transport, chat, draft };
}
const answer = (session_id: string, outcome: SendResult['outcome'] = 'completed'): SendResult => ({ session_id, response: 'Actual response', outcome });

describe('V3 project ownership and recovery', () => {
  it('persists a unique UUID and pending status before sending only the explicit message', async () => {
    const x = setup(); x.draft(x.a); x.store.update(x.a, p => ({ ...p, instructions: 'NEVER INJECT', context: 'PRIVATE CONTEXT', agentSettings: { [ARCHITECT]: { ...emptySettings(), model: 'DRAFT MODEL' } } }));
    x.transport.sendMessage.mockImplementation(async request => {
      const saved = snapshotSchema.parse(JSON.parse(x.storage.getItem(x.store.key)!));
      const t = saved.projects.find(p => p.id === x.a)!.threads[ARCHITECT];
      expect(t.id).toMatch(/^[a-f0-9-]{36}$/); expect(t.status).toBe('pending'); expect(t.messages).toEqual([]);
      expect(request).toEqual({ agent_name: ARCHITECT, user_id: 'user-a', message: 'Hello', session_id: t.id });
      return answer(t.id);
    });
    await x.chat.send(x.a, ARCHITECT); expect(x.transport.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('A delayed send cannot contaminate B messages, drafts, settings or ownership', async () => {
    const x = setup(); x.draft(x.a, 'A prompt'); x.draft(x.b, 'B draft');
    const idA = x.store.getThread(x.a, ARCHITECT)!.id; const idB = x.store.getThread(x.b, ARCHITECT)!.id;
    const pending = deferred<SendResult>(); x.transport.sendMessage.mockReturnValue(pending.promise);
    const job = x.chat.send(x.a, ARCHITECT);
    x.store.update(x.b, p => ({ ...p, instructions: 'B rules', context: 'B context' }));
    pending.resolve(answer(idA)); await job;
    expect(x.store.getThread(x.a, ARCHITECT)!.messages).toHaveLength(2);
    expect(x.store.getThread(x.b, ARCHITECT)).toMatchObject({ id: idB, draft: 'B draft', messages: [], status: 'idle' });
    expect(x.store.state.getState().projects.find(p => p.id === x.b)).toMatchObject({ instructions: 'B rules', context: 'B context' });
  });
  it('unrelated threads can send concurrently, but a pending thread cannot double-send', async () => {
    const x = setup(); x.draft(x.a); x.draft(x.b); const a = deferred<SendResult>(); const b = deferred<SendResult>();
    x.transport.sendMessage.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const first = x.chat.send(x.a, ARCHITECT); x.draft(x.a, 'new draft'); await x.chat.send(x.a, ARCHITECT); const second = x.chat.send(x.b, ARCHITECT);
    expect(x.transport.sendMessage).toHaveBeenCalledTimes(2);
    a.resolve(answer(x.store.getThread(x.a, ARCHITECT)!.id)); b.resolve(answer(x.store.getThread(x.b, ARCHITECT)!.id)); await Promise.all([first, second]);
    expect(x.store.getThread(x.a, ARCHITECT)!.draft).toBe('new draft');
  });
  it('concurrent history is deduplicated; a later refresh can replace the older result', async () => {
    const x = setup(); x.draft(x.a); x.draft(x.b); x.store.thread(x.a, ARCHITECT, t => ({ ...t, submitted: true })); const old = deferred<Message[]>(); const fresh = deferred<Message[]>();
    x.transport.getHistory.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    const one = x.chat.history(x.a, ARCHITECT); const two = x.chat.history(x.a, ARCHITECT);
    await two; expect(x.transport.getHistory).toHaveBeenCalledTimes(1); old.resolve([{ role: 'assistant', content: 'older' }]); await one;
    const refresh = x.chat.history(x.a, ARCHITECT); fresh.resolve([{ role: 'assistant', content: 'newest' }]); await refresh;
    expect(x.store.getThread(x.a, ARCHITECT)!.messages[0].content).toBe('newest'); expect(x.store.getThread(x.b, ARCHITECT)!.messages).toEqual([]);
  });
  it('history started before a send cannot erase that exchange', async () => {
    const x = setup(); x.draft(x.a); x.store.thread(x.a, ARCHITECT, t => ({ ...t, submitted: true })); const old = deferred<Message[]>(); x.transport.getHistory.mockReturnValue(old.promise);
    const history = x.chat.history(x.a, ARCHITECT); x.transport.sendMessage.mockResolvedValue(answer(x.store.getThread(x.a, ARCHITECT)!.id)); await x.chat.send(x.a, ARCHITECT);
    old.resolve([{ role: 'assistant', content: 'old' }]); await history;
    expect(x.store.getThread(x.a, ARCHITECT)!.messages.map(m => m.content)).toEqual(['Hello', 'Actual response']);
  });
  it('reload turns pending into uncertain, preserves UUID/draft, omits live transcripts and never resends', async () => {
    const x = setup(); x.draft(x.a); const pending = deferred<SendResult>(); x.transport.sendMessage.mockReturnValue(pending.promise); const job = x.chat.send(x.a, ARCHITECT);
    x.draft(x.a, 'next draft'); const id = x.store.getThread(x.a, ARCHITECT)!.id; x.store.dispose();
    const reload = createProjectStore('user-a', 'live', x.storage); reload.hydrate();
    expect(reload.getThread(x.a, ARCHITECT)).toMatchObject({ id, draft: 'next draft', status: 'uncertain', messages: [] });
    const controller = createProjectChat(reload, x.transport, true); await controller.send(x.a, ARCHITECT);
    expect(x.transport.sendMessage).toHaveBeenCalledTimes(1);
    pending.resolve(answer(id)); await job; expect(x.store.state.getState().projects).toEqual([]); expect(reload.getThread(x.a, ARCHITECT)!.status).toBe('uncertain');
  });
  it('foreign returned session is rejected without adopting its response or mapping', async () => {
    const x = setup(); x.draft(x.a); x.draft(x.b); const old = x.store.getThread(x.a, ARCHITECT)!.id;
    x.transport.sendMessage.mockResolvedValue(answer(x.store.getThread(x.b, ARCHITECT)!.id)); await x.chat.send(x.a, ARCHITECT);
    expect(x.store.getThread(x.a, ARCHITECT)).toMatchObject({ id: old, status: 'uncertain' }); expect(x.store.getThread(x.a, ARCHITECT)!.messages).toHaveLength(1);
  });
  it.each(['server-session-123', '', 'invalid session'])('rejects an unmapped returned ID (%s), retaining the original owned UUID', async returned => {
    const x = setup(); x.draft(x.a); const id = x.store.getThread(x.a, ARCHITECT)!.id;
    x.transport.sendMessage.mockResolvedValue(answer(returned)); await x.chat.send(x.a, ARCHITECT);
    expect(x.store.getThread(x.a, ARCHITECT)).toMatchObject({ id, status: 'uncertain', messages: [{ role: 'user', content: 'Hello' }] });
    expect(x.store.getThread(x.b, ARCHITECT)).toBeUndefined();
  });
  it.each(['failed', 'timed_out', 'input_required'] as const)('keeps %s honest, never retries or falls back to demo', async outcome => {
    const x = setup(); x.draft(x.a); x.transport.sendMessage.mockResolvedValue(answer(x.store.getThread(x.a, ARCHITECT)!.id, outcome)); await x.chat.send(x.a, ARCHITECT);
    expect(x.store.getThread(x.a, ARCHITECT)!.status).toBe(outcome); expect(x.transport.sendMessage).toHaveBeenCalledTimes(1); expect(x.store.getThread(x.a, ARCHITECT)!.messages[1].content).toBe('Actual response');
  });
  it('rejected live request is uncertain and preserves its ownership', async () => {
    const x = setup(); x.draft(x.a); const id = x.store.getThread(x.a, ARCHITECT)!.id; x.transport.sendMessage.mockRejectedValue(new Error('offline')); await x.chat.send(x.a, ARCHITECT);
    expect(x.store.getThread(x.a, ARCHITECT)).toMatchObject({ id, status: 'uncertain' }); expect(x.transport.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('empty/unavailable history does not erase existing messages or certify completion', async () => {
    const x = setup(); x.draft(x.a); x.store.thread(x.a, ARCHITECT, t => ({ ...t, submitted: true, status: 'uncertain', messages: [{ role: 'user', content: 'evidence' }] })); x.transport.getHistory.mockResolvedValue([]);
    await x.chat.history(x.a, ARCHITECT); expect(x.store.getThread(x.a, ARCHITECT)).toMatchObject({ status: 'uncertain', messages: [{ role: 'user', content: 'evidence' }] });
  });
  it('demo never calls live transport and restores its transcript locally', async () => {
    jest.useFakeTimers(); const x = setup('demo', 'offline-demo'); x.draft(x.a); const send = x.chat.send(x.a, ARCHITECT); await jest.runAllTimersAsync(); await send; jest.useRealTimers();
    expect(x.transport.sendMessage).not.toHaveBeenCalled(); await x.chat.history(x.a, ARCHITECT); expect(x.transport.getHistory).not.toHaveBeenCalled();
    const reload = createProjectStore('offline-demo', 'demo', x.storage); reload.hydrate(); expect(reload.getThread(x.a, ARCHITECT)!.messages[1].content).toContain('Simulated');
  });
  it('different users/modes cannot hydrate each other, and account disposal hides everything', () => {
    const x = setup(); x.draft(x.a); x.store.update(x.a, p => ({ ...p, instructions: 'A secret-free draft' }));
    for (const [user, mode] of [['user-b', 'live'], ['user-a', 'demo']] as const) { const other = createProjectStore(user, mode, x.storage); expect(other.state.getState().projects).toEqual([]); other.hydrate(); expect(other.state.getState().projects).toEqual([]); }
    x.store.dispose(); expect(x.store.state.getState().projects).toEqual([]);
    expect(storageKey('user-a', 'demo')).not.toEqual(storageKey('user-a', 'live'));
  });
  it('rejects another user snapshot even if copied into this namespace', () => {
    const x = setup(); x.storage.setItem(storageKey('user-b', 'live'), x.storage.getItem(x.store.key)!);
    const b = createProjectStore('user-b', 'live', x.storage); b.hydrate(); expect(b.state.getState().storageError).toBeTruthy(); expect(b.state.getState().projects).toEqual([]);
  });
  it('preserves unreadable persisted data and blocks overwriting it', () => {
    const storage = new MemoryStorage(); const key = storageKey('u', 'demo'); storage.setItem(key, '{broken');
    const store = createProjectStore('u', 'demo', storage); store.hydrate(); expect(store.create(details())).toBeNull(); expect(storage.getItem(key)).toBe('{broken'); expect(store.state.getState().storageError).toBeTruthy();
  });
  it('rejects duplicate session ownership in persisted data', () => {
    const x = setup(); x.draft(x.a); x.draft(x.b); const raw = JSON.parse(x.storage.getItem(x.store.key)!); raw.projects[1].threads[ARCHITECT].id = raw.projects[0].threads[ARCHITECT].id;
    x.storage.setItem(x.store.key, JSON.stringify(raw)); const store = createProjectStore('user-a', 'live', x.storage); store.hydrate(); expect(store.state.getState().storageError).toBeTruthy();
  });
  it('a storage write failure prevents sending rather than losing conversation ownership', async () => {
    const x = setup(); x.draft(x.a); jest.spyOn(x.storage, 'setItem').mockImplementation(() => { throw new Error('quota'); }); await x.chat.send(x.a, ARCHITECT);
    expect(x.transport.sendMessage).not.toHaveBeenCalled(); expect(x.store.state.getState().storageError).toBeTruthy();
  });
  it('detects another tab changed storage instead of overwriting it', () => {
    const x = setup(); const raw = x.storage.getItem(x.store.key)! + ' '; x.storage.setItem(x.store.key, raw); x.draft(x.a);
    expect(x.storage.getItem(x.store.key)).toBe(raw); expect(x.store.state.getState().storageError).toContain('another tab');
  });
  it('an unsent live draft reloads without querying a nonexistent ADK conversation', async () => {
    const x = setup(); x.draft(x.a, 'Not submitted');
    const reload = createProjectStore('user-a', 'live', x.storage); reload.hydrate();
    expect(reload.getThread(x.a, ARCHITECT)).toMatchObject({ draft: 'Not submitted', submitted: false, historyLoaded: true });
    await createProjectChat(reload, x.transport, true).history(x.a, ARCHITECT);
    expect(x.transport.getHistory).not.toHaveBeenCalled();
  });
  it('disabled live configuration never calls a mocked live service or demo', async () => {
    const x = setup(); x.draft(x.a); const chat = createProjectChat(x.store, x.transport, false); await chat.send(x.a, ARCHITECT);
    expect(x.transport.sendMessage).not.toHaveBeenCalled(); expect(x.store.getThread(x.a, ARCHITECT)).toMatchObject({ draft: 'Hello', status: 'failed', messages: [] });
  });
  it('validates required trimmed details and rejects dangerous reference schemes', () => {
    expect(detailsSchema.parse(details('  Title  ')).name).toBe('Title'); expect(detailsSchema.safeParse(details('   ')).success).toBe(false);
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///tmp/x', 'https://user:password@example.com']) { expect(safeWebUrl(url)).toBe(false); expect(detailsSchema.safeParse({ ...details(), sourceUrl: url }).success).toBe(false); expect(recordSchema.safeParse({ id: crypto.randomUUID(), title: 'x', text: '', url, scope: 'project', stage: '', deliverable: '', kind: 'context' }).success).toBe(false); }
  });
});

describe('scoped explicit message actions', () => {
  async function completed() {
    const x = setup(); x.draft(x.a, 'Original prompt');
    x.transport.sendMessage.mockResolvedValue(answer(x.store.getThread(x.a, ARCHITECT)!.id)); await x.chat.send(x.a, ARCHITECT);
    const thread = x.store.getThread(x.a, ARCHITECT)!;
    return { ...x, thread, response: thread.messages[1], userMessage: thread.messages[0] };
  }
  it('explicit regeneration repeats only the original prompt in the owned session and retains evidence/draft', async () => {
    const x = await completed(); x.draft(x.a, 'Keep unsent draft');
    const wait = deferred<SendResult>(); x.transport.sendMessage.mockReturnValue(wait.promise);
    const operation = x.chat.regenerate(x.a, ARCHITECT, x.thread.id, 1, x.response);
    expect(x.transport.sendMessage).toHaveBeenLastCalledWith({ agent_name: ARCHITECT, user_id: 'user-a', session_id: x.thread.id, message: 'Original prompt' });
    x.draft(x.b, 'B draft'); x.store.update(x.b, p => ({ ...p, selectedAgent: 'web_designer_agent' }));
    wait.resolve(answer(x.thread.id)); expect(await operation).toBe(true);
    expect(x.store.getThread(x.a, ARCHITECT)!.messages).toHaveLength(4); expect(x.store.getThread(x.a, ARCHITECT)!.draft).toBe('Keep unsent draft');
    expect(x.store.getThread(x.b, ARCHITECT)!.draft).toBe('B draft'); expect(x.store.getThread(x.b, ARCHITECT)!.messages).toEqual([]);
  });
  it.each(['uncertain', 'timed_out', 'pending', 'failed', 'input_required'] as const)('does not regenerate a %s run', async status => {
    const x = await completed(); x.store.thread(x.a, ARCHITECT, t => ({ ...t, status }));
    expect(await x.chat.regenerate(x.a, ARCHITECT, x.thread.id, 1, x.response)).toBe(false);
    expect(x.transport.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('rejects stale message objects after history refresh and foreign session/project/agent targets', async () => {
    const x = await completed();
    expect(await x.chat.regenerate(x.b, ARCHITECT, x.thread.id, 1, x.response)).toBe(false);
    expect(await x.chat.regenerate(x.a, 'web_designer_agent', x.thread.id, 1, x.response)).toBe(false);
    expect(await x.chat.regenerate(x.a, ARCHITECT, 'foreign', 1, x.response)).toBe(false);
    x.store.thread(x.a, ARCHITECT, t => ({ ...t, messages: t.messages.map(m => ({ ...m })) }));
    expect(await x.chat.regenerate(x.a, ARCHITECT, x.thread.id, 1, x.response)).toBe(false);
    expect(x.chat.editDraft(x.a, ARCHITECT, x.thread.id, 0, x.userMessage, 'Edited')).toBe(false);
    expect(x.transport.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('edit prepares only the original scope draft and never rewrites history or sends', async () => {
    const x = await completed();
    expect(x.chat.editDraft(x.a, ARCHITECT, x.thread.id, 0, x.userMessage, 'Edited draft')).toBe(true);
    expect(x.store.getThread(x.a, ARCHITECT)!.messages).toEqual(x.thread.messages);
    expect(x.store.getThread(x.a, ARCHITECT)!.draft).toBe('Edited draft'); expect(x.store.getThread(x.b, ARCHITECT)).toBeUndefined();
    expect(x.transport.sendMessage).toHaveBeenCalledTimes(1);
    x.store.dispose(); expect(x.chat.editDraft(x.a, ARCHITECT, x.thread.id, 0, x.userMessage, 'Late edit')).toBe(false);
  });
  it('account disposal during regeneration prevents late result adoption', async () => {
    const x = await completed(); const wait = deferred<SendResult>(); x.transport.sendMessage.mockReturnValue(wait.promise);
    const operation = x.chat.regenerate(x.a, ARCHITECT, x.thread.id, 1, x.response); x.store.dispose(); wait.resolve(answer(x.thread.id)); await operation;
    expect(x.store.state.getState().projects).toEqual([]);
  });
});
