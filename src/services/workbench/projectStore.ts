import { emptyEnvironments } from '@/types/workbenchEnvironment';
import { createStore } from 'zustand/vanilla';
import { ARCHITECT, detailsSchema, snapshotSchema, type Mode, type Project, type ProjectDetails, type Thread } from '@/types/workbench';

export interface ProjectState { projects: Project[]; ready: boolean; storageError: string | null; }
export interface LocalStorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void; }
export const storageKey = (userId: string, mode: Mode) => `stark-workbench-v1:${mode}:${encodeURIComponent(userId)}`;
export function createProjectStore(userId: string, mode: Mode, storage: LocalStorageLike) {
  const state = createStore<ProjectState>(() => ({ projects: [], ready: false, storageError: null }));
  const key = storageKey(userId, mode);
  let disposed = false;
  let lastRaw: string | null = null;
  const now = () => new Date().toISOString();
  const fail = (message: string) => { state.setState({ storageError: message }); return false; };
  const persist = (projects: Project[]) => {
    if (disposed || !state.getState().ready || state.getState().storageError) return false;
    try {
      if (storage.getItem(key) !== lastRaw) return fail('Workspace changed in another tab. Reload to read it safely; this tab has not overwritten it.');
      const saved = projects.map(p => ({ ...p, threads: Object.fromEntries(Object.entries(p.threads).map(([a, t]) => [a, {
        ...t, messages: mode === 'demo' ? t.messages : [], historyLoading: false,
        historyLoaded: mode === 'demo' || !t.submitted,
      }])) }));
      const snapshot = { version: 1, userId, mode, projects: saved };
      snapshotSchema.parse(snapshot);
      const raw = JSON.stringify(snapshot);
      storage.setItem(key, raw); lastRaw = raw;
      state.setState({ projects }); return true;
    } catch { return fail('Could not safely save this workspace. Existing data is preserved. Check browser storage, then reload.'); }
  };
  const hydrate = () => {
    if (disposed) return;
    try {
      lastRaw = storage.getItem(key);
      const data = lastRaw === null ? { version: 1 as const, userId, mode, projects: [] } : snapshotSchema.parse(JSON.parse(lastRaw));
      if (data.userId !== userId || data.mode !== mode) throw new Error('Foreign namespace');
      const projects = data.projects.map(p => ({ ...p, threads: Object.fromEntries(Object.entries(p.threads).map(([a, t]) => [a, {
        ...t, messages: mode === 'live' ? [] : t.messages, historyLoaded: mode === 'demo' || !t.submitted, historyLoading: false,
        status: t.status === 'pending' ? 'uncertain' as const : t.status,
        error: t.status === 'pending' ? 'This page closed while waiting. Completion is uncertain. Nothing was resent. Refresh history and check outputs before sending again.' : t.error,
      }])) }));
      state.setState({ projects, ready: true, storageError: null });
    } catch { state.setState({ projects: [], ready: true, storageError: 'Saved workspace is unreadable or belongs to a different scope. It has not been overwritten. Restore a valid browser-storage copy and reload.' }); }
  };
  const update = (id: string, change: (p: Project) => Project, activity?: string) => {
    const s = state.getState();
    if (!s.projects.some(p => p.id === id)) return false;
    return persist(s.projects.map(p => {
      if (p.id !== id) return p;
      const next = change(p);
      return { ...next, ...(activity ? { updatedAt: now(), activity: [{ at: now(), text: activity }, ...p.activity].slice(0, 30) } : {}) };
    }));
  };
  const getThread = (id: string, agent: string) => state.getState().projects.find(p => p.id === id)?.threads[agent];
  const thread = (id: string, agent: string, change: (t: Thread) => Thread, activity?: string) => update(id, p => {
    const current = p.threads[agent] ?? { id: crypto.randomUUID(), draft: '', submitted: false, messages: [], status: 'idle', error: '', historyLoaded: true, historyLoading: false };
    return { ...p, threads: { ...p.threads, [agent]: change(current) } };
  }, activity);
  return {
    state, key, userId, mode, hydrate, update, thread, getThread,
    active: () => !disposed && !state.getState().storageError,
    create: (details: ProjectDetails) => {
      const parsed = detailsSchema.parse(details); const id = crypto.randomUUID(); const at = now();
      const project: Project = { ...parsed, id, stage: 'Prepare', view: 'Workspace', selectedAgent: ARCHITECT, createdAt: at, updatedAt: at, instructions: '', context: '', infrastructure: '', environments: emptyEnvironments(), agentSettings: {}, records: [], threads: {}, activity: [{ at, text: 'Project created locally' }] };
      return persist([...state.getState().projects, project]) ? id : null;
    },
    ownsElsewhere: (id: string, projectId: string, agent: string) => state.getState().projects.some(p => Object.entries(p.threads).some(([a, t]) => t.id === id && (p.id !== projectId || a !== agent))),
    dispose: () => { disposed = true; state.setState({ projects: [], ready: false }); },
  };
}
export type ProjectStore = ReturnType<typeof createProjectStore>;
