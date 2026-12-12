import { webcrypto } from 'node:crypto';
import { chatService } from '@/services/chatService';
import { createProjectChat } from '@/services/workbench/projectChat';
import { createProjectStore } from '@/services/workbench/projectStore';
import { ARCHITECT } from '@/types/workbench';
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const originalFetch = global.fetch; const originalMode = process.env.NEXT_PUBLIC_CHAT_MODE;
beforeEach(() => { process.env.NEXT_PUBLIC_CHAT_MODE = 'live'; global.fetch = jest.fn(); });
afterEach(() => { global.fetch = originalFetch; if (originalMode === undefined) delete process.env.NEXT_PUBLIC_CHAT_MODE; else process.env.NEXT_PUBLIC_CHAT_MODE = originalMode; });
function setup() {
 const values = new Map<string,string>();
 const store = createProjectStore('boundary-user', 'live', { getItem: k => values.get(k) ?? null, setItem: (k,v) => { values.set(k,v); } }); store.hydrate();
 const make = (name: string) => store.create({ name, description: 'Boundary test', startingPoint: 'New website', sourceUrl: '', repository: '' })!;
 const a = make('A'), b = make('B');
 for (const id of [a,b]) store.thread(id, ARCHITECT, t => ({ ...t, draft: id === a ? 'Benign prompt' : 'B draft' }));
 return { store, a, b, chat: createProjectChat(store, chatService, true), fetch: global.fetch as jest.Mock };
}
it.each(['network', 'parse', 'shape', 'unreadable-502'])('F1 real service boundary preserves uncertainty for %s without resend', async kind => {
 const x = setup(); const id = x.store.getThread(x.a, ARCHITECT)!.id;
 let settle!: () => void;
 x.fetch.mockImplementationOnce(() => new Promise((resolve,reject) => { settle = () => kind === 'network' ? reject(new TypeError('Connection lost after submission')) : resolve(new Response(kind === 'shape' ? '{}' : '<broken', { status: kind === 'unreadable-502' ? 502 : 200 })); }));
 const pending = x.chat.send(x.a, ARCHITECT);
 expect(JSON.parse(x.fetch.mock.calls[0][1].body).session_id).toBe(id);
 settle(); await pending;
 expect(x.store.getThread(x.a, ARCHITECT)).toMatchObject({ id, status: 'uncertain', messages: [{role:'user',content:'Benign prompt'}] });
 x.store.thread(x.a, ARCHITECT,t => ({...t,draft:'Do not resend'})); await x.chat.send(x.a, ARCHITECT); expect(x.fetch).toHaveBeenCalledTimes(1);
 expect(x.store.getThread(x.b, ARCHITECT)).toMatchObject({ draft:'B draft',status:'idle',messages:[] });
 let recover!: (r: Response) => void;
 x.fetch.mockImplementationOnce(() => new Promise(r => { recover=r; }));
 const history = x.chat.history(x.a, ARCHITECT);
 recover(Response.json({history:[{role:'user',content:'Benign prompt'},{role:'assistant',content:'Recovered A'}]})); await history;
 expect(x.store.getThread(x.a, ARCHITECT)).toMatchObject({id,status:'uncertain'});
 expect(x.store.getThread(x.a, ARCHITECT)!.messages[1].content).toBe('Recovered A');
 expect(x.store.getThread(x.b, ARCHITECT)!.messages).toEqual([]); expect(x.fetch).toHaveBeenCalledTimes(2);
});
it.each([['failed',502],['failed',500],['timed_out',504],['input_required',200],['completed',200]] as const)('explicit %s / %s retains its outcome',async (outcome,status) => {
 const x=setup(); const id=x.store.getThread(x.a,ARCHITECT)!.id;
 x.fetch.mockResolvedValueOnce(Response.json(status===200 ? {session_id:id,response:'Reply',agent_state:outcome==='input_required'?'input_required':'completed'} : {error:'Explicit route outcome'}, {status}));
 await x.chat.send(x.a,ARCHITECT); expect(x.store.getThread(x.a,ARCHITECT)!.status).toBe(outcome); expect(x.fetch).toHaveBeenCalledTimes(1);
});
it('F3 concurrent history calls deduplicate and later refresh stays available',async () => {
 const x=setup(); x.store.thread(x.a,ARCHITECT,t=>({...t,submitted:true})); let resolve!: (r:Response)=>void;
 x.fetch.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 const first=x.chat.history(x.a,ARCHITECT); await x.chat.history(x.a,ARCHITECT);
 expect(x.fetch).toHaveBeenCalledTimes(1);
 resolve(Response.json({history:[]})); await first;
 x.fetch.mockResolvedValueOnce(Response.json({history:[{role:'assistant',content:'Later'}]})); await x.chat.history(x.a,ARCHITECT);
 expect(x.fetch).toHaveBeenCalledTimes(2); expect(x.store.getThread(x.a,ARCHITECT)!.historyLoading).toBe(false);
});
