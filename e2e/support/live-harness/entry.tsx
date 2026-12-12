// Controlled browser fixture: actual V3 provider, UI, store, controller and
// protected chatService. Only Next navigation/auth shell and HTTP peers are mocked.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { WorkbenchProvider } from '@/components/workbench/WorkbenchProvider';
import { ProjectWorkspace } from '@/components/workbench/ProjectWorkspace';
import { ProjectLibrary } from '@/components/workbench/ProjectLibrary';
import { createProjectStore } from '@/services/workbench/projectStore';
import { ARCHITECT, type Mode } from '@/types/workbench';
import { emitAccount } from './platform';
const initialScope = { userId: sessionStorage.getItem('qa-user') ?? 'qa-account-a', mode: (sessionStorage.getItem('qa-mode') ?? 'live') as Mode };
function seed(userId: string, mode: Mode) {
  const store = createProjectStore(userId, mode, localStorage); store.hydrate();
  if (!store.state.getState().projects.length && !store.state.getState().storageError) {
    for (const name of ['Alpha', 'Beta']) {
      const id = store.create({ name: `${userId} ${name}`, description: 'Controlled browser test fixture. No live services connected.', startingPoint: 'New website', sourceUrl: '', repository: '' })!;
      store.thread(id, ARCHITECT, t => ({ ...t, draft: `${name} draft`, submitted: !!(window as any).__seedHistory }));
    }
  }
  const projects = store.state.getState().projects; store.dispose(); return projects;
}
function App() {
  const [scope, setScope] = useState(initialScope); const [path, setPath] = useState(location.pathname);
  useEffect(() => { const listener = () => setPath(location.pathname); addEventListener('popstate', listener); return () => removeEventListener('popstate', listener); }, []);
  useEffect(() => {
    (window as any).__qa = { emitAccount, switchScope(userId: string, mode: Mode) {
      sessionStorage.setItem('qa-user', userId); sessionStorage.setItem('qa-mode', mode);
      const projects = seed(userId, mode); history.replaceState(null, '', `/chat/${projects[0].id}`); setPath(location.pathname); setScope({ userId, mode });
    } };
  }, []);
  const id = path.split('/')[2];
  return <><div style={{ padding: 8, background: '#fff4ce', color: '#292b28' }}>CONTROLLED QA FIXTURE — mocked identity and HTTP responses, no live backend</div><WorkbenchProvider key={`${scope.userId}/${scope.mode}`} {...scope}>{id ? <ProjectWorkspace projectId={id} /> : <ProjectLibrary />}</WorkbenchProvider></>;
}
const projects = seed(initialScope.userId, initialScope.mode);
if (!location.pathname.startsWith('/chat/')) history.replaceState(null, '', `/chat/${projects[0].id}`);
createRoot(document.getElementById('root')!).render(<App />);
