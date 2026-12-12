import { ProjectWorkspace } from '@/components/workbench/ProjectWorkspace';
export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  return <ProjectWorkspace projectId={(await params).projectId} />;
}
