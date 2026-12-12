'use client';
import { useState } from 'react';
import { Paperclip } from 'lucide-react';
import { Modal } from './Primitives';
import { ProjectFiles } from './ProjectFiles';
import { useWorkbench } from './WorkbenchProvider';
export function ComposerFiles({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false); const { store } = useWorkbench();
  return <Modal title="Project-local files" description="Saved locally; not sent to agent. This is the same collection shown in the project panel." open={open} onOpenChange={setOpen} trigger={<button className="wb-text-action" type="button" aria-label="Add or manage local files" title="Add or manage local files"><Paperclip size={17} /><span>Local files</span></button>}>
    <ProjectFiles key={`${store.userId}/${store.mode}/${projectId}`} projectId={projectId} />
  </Modal>;
}
