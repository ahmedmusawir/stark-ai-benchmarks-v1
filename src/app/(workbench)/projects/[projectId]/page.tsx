import { redirect } from 'next/navigation';
export default async function ProjectAlias({ params }: { params: Promise<{ projectId: string }> }) {
  redirect(`/chat/${encodeURIComponent((await params).projectId)}`);
}
