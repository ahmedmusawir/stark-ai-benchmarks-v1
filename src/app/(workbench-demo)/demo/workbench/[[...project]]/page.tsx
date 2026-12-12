import { ProjectLibrary } from '@/components/workbench/ProjectLibrary';
import { ProjectWorkspace } from '@/components/workbench/ProjectWorkspace';
export default async function DemoWorkbenchPage({ params }: { params: Promise<{ project?: string[] }> }) {
  const { project } = await params;
  return project?.length ? <ProjectWorkspace projectId={project.length === 1 ? project[0] : 'not-found'} /> : <ProjectLibrary />;
}
