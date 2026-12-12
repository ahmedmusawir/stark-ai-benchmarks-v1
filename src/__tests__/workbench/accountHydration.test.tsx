/** @jest-environment jsdom */
import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, act, cleanup } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { WorkbenchProvider, useProjects } from '@/components/workbench/WorkbenchProvider';
import { createProjectStore } from '@/services/workbench/projectStore';
import { stopSpeaking } from '@/utils/speech';
jest.mock('@/utils/speech', () => ({ stopSpeaking: jest.fn() }));
import type { Mode } from '@/types/workbench';
jest.mock('@/components/workbench/workbench.css', () => ({}));
const refresh = jest.fn();
const mockRouter = { refresh };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
let authListener: (_event: string, session: { user: { id: string } } | null) => void;
const unsubscribe = jest.fn();
jest.mock('@/utils/supabase/client', () => ({ createClient: () => ({ auth: { onAuthStateChange: (callback: typeof authListener) => { authListener = callback; return { data: { subscription: { unsubscribe } } }; } } }) }));
function Names() { return <div data-testid="projects">{useProjects().map(p => p.name).join(',')}</div>; }
function seed(user: string, mode: Mode, name: string) { const store = createProjectStore(user, mode, localStorage); store.hydrate(); store.create({ name, description: 'Scope fixture', startingPoint: 'New website', sourceUrl: '', repository: '' }); }
beforeEach(() => { Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }); localStorage.clear(); jest.clearAllMocks(); });
afterEach(cleanup);
it('changing the authenticated account replaces visibility and hydration namespace', () => {
  seed('A', 'live', 'Only account A'); seed('B', 'live', 'Only account B');
  const { rerender } = render(<WorkbenchProvider userId="A" mode="live"><Names /></WorkbenchProvider>);
  expect(screen.getByTestId('projects')).toHaveTextContent('Only account A');
  rerender(<WorkbenchProvider userId="B" mode="live"><Names /></WorkbenchProvider>);
  expect(stopSpeaking).toHaveBeenCalled(); expect(screen.queryByText('Only account A')).not.toBeInTheDocument(); expect(screen.getByTestId('projects')).toHaveTextContent('Only account B');
});
it('a sign-out event immediately hides the previous account and requests server refresh', () => {
  seed('A', 'live', 'Private A'); render(<WorkbenchProvider userId="A" mode="live"><Names /></WorkbenchProvider>);
  act(() => authListener('SIGNED_OUT', null));
  expect(stopSpeaking).toHaveBeenCalled(); expect(screen.queryByTestId('projects')).not.toBeInTheDocument(); expect(screen.getByText('Account changed')).toBeVisible(); expect(refresh).toHaveBeenCalled();
});
it('demo/live transitions and StrictMode effect replay do not leak or strand hydration', () => {
  seed('A', 'live', 'Live only'); seed('offline-demo', 'demo', 'Demo only');
  const { rerender } = render(<React.StrictMode><WorkbenchProvider userId="A" mode="live"><Names /></WorkbenchProvider></React.StrictMode>);
  expect(screen.getByTestId('projects')).toHaveTextContent('Live only');
  jest.mocked(stopSpeaking).mockClear();
  rerender(<React.StrictMode><WorkbenchProvider userId="offline-demo" mode="demo"><Names /></WorkbenchProvider></React.StrictMode>);
  expect(stopSpeaking).toHaveBeenCalled(); expect(screen.queryByText('Live only')).not.toBeInTheDocument(); expect(screen.getByTestId('projects')).toHaveTextContent('Demo only');
});

it('pagehide retires the scope before navigation-aborted requests can publish late data', () => {
  seed('A', 'live', 'Leaving account');
  render(<WorkbenchProvider userId="A" mode="live"><Names /></WorkbenchProvider>);
  expect(screen.getByTestId('projects')).toHaveTextContent('Leaving account');
  act(() => window.dispatchEvent(new Event('pagehide')));
  expect(screen.queryByText('Leaving account')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Opening your workspace');
  expect(stopSpeaking).toHaveBeenCalled();
});
