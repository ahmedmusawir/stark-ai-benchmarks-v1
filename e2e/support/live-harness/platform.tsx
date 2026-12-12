// Test-only Next navigation/auth shell. No application route imports this file.
import type { AnchorHTMLAttributes } from 'react';
const listeners = new Set<(_event: string, session: { user: { id: string } } | null) => void>();
const router = { push(path: string) { history.pushState(null, '', path); dispatchEvent(new Event('popstate')); }, replace(path: string) { history.replaceState(null, '', path); dispatchEvent(new Event('popstate')); }, refresh() {} };
export const useRouter = () => router;
export function createClient() { return { auth: { onAuthStateChange(callback: (event: string, session: { user: { id: string } } | null) => void) {
  listeners.add(callback); return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } };
} } }; }
export function emitAccount(id: string | null) { for (const listener of listeners) listener('TEST_ACCOUNT_CHANGE', id ? { user: { id } } : null); }
export default function Link(props: AnchorHTMLAttributes<HTMLAnchorElement>) { return <a {...props} onClick={e => { e.preventDefault(); router.push(String(props.href)); }} />; }
