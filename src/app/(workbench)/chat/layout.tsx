import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { workbenchAccess } from '@/config/workbenchAccess';
import { protectPage } from '@/utils/supabase/actions';
import { AppRole } from '@/utils/app-role';
import { configuredWorkforce } from '@/app/api/agent/_lib/hermes';
import { WorkbenchProvider } from '@/components/workbench/WorkbenchProvider';
export const metadata = { title: 'Projects · Stark Workbench V3' };
export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const access = workbenchAccess('/chat', await headers());
  if (access.mode === 'denied') notFound();
  const user = access.mode === 'lab'
    ? { id: access.userId }
    : await protectPage([AppRole.MEMBER, AppRole.ADMIN, AppRole.SUPERADMIN]);
  return <WorkbenchProvider key={user.id} userId={user.id} mode="live" workforce={configuredWorkforce()} lab={access.mode === 'lab'}>{children}</WorkbenchProvider>;
}
