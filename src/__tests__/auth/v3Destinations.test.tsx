/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAuthStore } from '@/store/useAuthStore';
import { WorkbenchSignOut } from '@/components/workbench/WorkbenchSignOut';
const replace = jest.fn(); const refresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh }) }));
beforeEach(() => { jest.clearAllMocks(); localStorage.clear(); useAuthStore.setState({ user: null, role: null, isAuthenticated: false }); global.fetch = jest.fn(); });
it.each(['member', 'admin', 'superadmin'])('successful %s login returns the canonical V3 destination', async role => {
  jest.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ data: { user: { id: 'fixture-user' }, role } }) } as Response);
  expect(await useAuthStore.getState().login('fixture@example.test', 'fixture-only')).toBe('/chat');
  expect(useAuthStore.getState()).toMatchObject({ role, isAuthenticated: true });
});
it('V3 sign out uses the existing endpoint and returns to the unchanged sign-in URL', async () => {
  useAuthStore.setState({ user: { id: 'fixture-user' }, isAuthenticated: true });
  jest.mocked(fetch).mockResolvedValue({ ok: true } as Response);
  render(<WorkbenchSignOut />); await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(fetch).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
  expect(useAuthStore.getState().isAuthenticated).toBe(false); expect(replace).toHaveBeenCalledWith('/auth'); expect(refresh).toHaveBeenCalled();
});
it('failed sign out retains the session and offers an honest retry', async () => {
  useAuthStore.setState({ user: { id: 'fixture-user' }, isAuthenticated: true });
  jest.mocked(fetch).mockRejectedValue(new Error('Controlled offline request'));
  render(<WorkbenchSignOut />); await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Sign out failed'); expect(replace).not.toHaveBeenCalled();
  expect(useAuthStore.getState().isAuthenticated).toBe(true); expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
});
