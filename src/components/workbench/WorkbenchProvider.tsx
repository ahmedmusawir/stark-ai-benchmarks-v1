'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useStore } from 'zustand';
import { createClient } from '@/utils/supabase/client';
import { stopSpeaking } from '@/utils/speech';
import { chatService } from '@/services/chatService';
import { createProjectStore, type ProjectStore } from '@/services/workbench/projectStore';
import { createProjectChat } from '@/services/workbench/projectChat';
import type { Mode } from '@/types/workbench';
import './workbench.css';

interface Runtime { workforce: readonly string[] | null; lab: boolean; store: ProjectStore; chat: ReturnType<typeof createProjectChat>; base: string; liveEnabled: boolean; }
const Context = createContext<Runtime | null>(null);
export function WorkbenchProvider({ userId, mode, lab = false, workforce = null, children }: { workforce?: readonly string[] | null; lab?: boolean; userId: string; mode: Mode; children: ReactNode }) {
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const [accountChanged, setAccountChanged] = useState(false);
  const router = useRouter();
  useEffect(() => {
    const store = createProjectStore(userId, mode, { getItem: k => window.localStorage.getItem(k), setItem: (k, v) => window.localStorage.setItem(k, v) });
    const liveEnabled = process.env.NEXT_PUBLIC_CHAT_MODE === 'live';
    const next = { workforce, lab, store, chat: createProjectChat(store, chatService, liveEnabled, process.env.NEXT_PUBLIC_HERMES_ARCHITECT === 'true', workforce), base: mode === 'demo' ? '/demo/workbench' : '/chat', liveEnabled };
    setAccountChanged(false); store.hydrate(); setRuntime(next);
    // Navigation can abort fetch before React unmounts. Retire this scope first
    // so a late transport failure cannot turn a persisted pending run into a
    // falsely settled failure. Hydration will recover it as uncertain.
    const leavePage = () => { stopSpeaking(); store.dispose(); };
    const restorePage = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener('pagehide', leavePage);
    window.addEventListener('pageshow', restorePage);
    const subscription = mode === 'live' && !lab ? createClient().auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== userId) {
        stopSpeaking(); store.dispose(); setAccountChanged(true); router.refresh();
      }
    }).data.subscription : null;
    return () => {
      window.removeEventListener('pagehide', leavePage);
      window.removeEventListener('pageshow', restorePage);
      subscription?.unsubscribe(); stopSpeaking(); store.dispose();
    };
  }, [userId, mode, lab, router, workforce]);
  const matching = runtime?.store.userId === userId && runtime.store.mode === mode && runtime.lab === lab;
  return <div className="wb-root">
    {accountChanged ? <div className="wb-state"><h1>Account changed</h1><p>Your previous workspace has been hidden.</p><a href="/chat">Reload your projects</a></div>
      : !matching ? <div className="wb-state" role="status">Opening your workspace…</div>
      : <Context.Provider value={runtime}><StorageBoundary>{children}</StorageBoundary></Context.Provider>}
  </div>;
}
function StorageBoundary({ children }: { children: ReactNode }) {
  const { store } = useWorkbench();
  const { ready, storageError } = useStore(store.state);
  if (!ready) return <div className="wb-state" role="status">Opening your workspace…</div>;
  if (storageError) return <div className="wb-state" role="alert"><p className="wb-eyebrow">Local storage needs attention</p><h1>Your saved data is preserved.</h1><p>{storageError}</p><button className="wb-button" onClick={() => window.location.reload()}>Reload workspace</button></div>;
  return <>{children}</>;
}
export function useWorkbench() { const runtime = useContext(Context); if (!runtime) throw new Error('Workbench provider required'); return runtime; }
export function useProjects() { const { store } = useWorkbench(); return useStore(store.state, s => s.projects); }
