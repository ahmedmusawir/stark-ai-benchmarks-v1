'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';
export function WorkbenchSignOut() {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  return <div><button className="wb-text-action" disabled={busy} onClick={async () => {
    setBusy(true); setError('');
    try { await useAuthStore.getState().logout(); router.replace('/auth'); router.refresh(); }
    catch { setError('Sign out failed. Please try again.'); setBusy(false); }
  }}>{busy ? 'Signing out…' : 'Sign out'}</button>{error && <p role="alert" className="wb-error">{error}</p>}</div>;
}
