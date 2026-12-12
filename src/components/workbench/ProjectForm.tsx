'use client';
import { useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { detailsSchema, type Project, type ProjectDetails } from '@/types/workbench';
import { useWorkbench } from './WorkbenchProvider';
import { Modal, Field } from './Primitives';
const blank: ProjectDetails = { name: '', description: '', sourceUrl: '', repository: '', startingPoint: 'New website' };
export function ProjectForm({ project }: { project?: Project }) {
  const [open, setOpen] = useState(false); const [value, setValue] = useState<ProjectDetails>(project ?? blank); const [error, setError] = useState('');
  const { store, base } = useWorkbench(); const router = useRouter();
  const patch = (key: keyof ProjectDetails, text: string) => setValue(v => ({ ...v, [key]: text }));
  return <Modal title={project ? 'Edit project details' : 'Start a project'} description="A place for your brief, conversations and deliverables. Nothing is cloned, scraped or provisioned." open={open} onOpenChange={v => { setOpen(v); if (v) { setValue(project ?? blank); setError(''); } }} trigger={<button className={project ? 'wb-button wb-secondary' : 'wb-button'}>{project ? <Pencil size={16} /> : <Plus size={18} />}{project ? 'Edit project' : 'New project'}</button>}>
    <form className="wb-form" onSubmit={e => { e.preventDefault(); const parsed = detailsSchema.safeParse(value); if (!parsed.success) { setError(parsed.error.issues[0].message); return; } if (project) { if (store.update(project.id, p => ({ ...p, ...parsed.data }), 'Project details edited')) setOpen(false); } else { const id = store.create(parsed.data); if (id) { setOpen(false); router.push(`${base}/${id}`); } } }}>
      <Field label="Project name"><input required maxLength={100} value={value.name} onChange={e => patch('name', e.target.value)} placeholder="e.g. Northline Studio" autoFocus /></Field>
      <Field label="Short description"><textarea required maxLength={1000} value={value.description} onChange={e => patch('description', e.target.value)} placeholder="What are you building, and for whom?" rows={3} /></Field>
      <Field label="Starting point"><select value={value.startingPoint} onChange={e => patch('startingPoint', e.target.value)}>{['Convert WordPress', 'New website', 'Continue existing'].map(v => <option key={v}>{v}</option>)}</select></Field>
      <Field label="Source URL (optional)"><input type="url" value={value.sourceUrl} onChange={e => patch('sourceUrl', e.target.value)} placeholder="https://example.com" /></Field>
      <Field label="Repository path or URL (optional)" hint="Reference only. We will not clone or connect to it."><input value={value.repository} onChange={e => patch('repository', e.target.value)} placeholder="/projects/site or https://github.com/…" /></Field>
      {error && <p role="alert" className="wb-error">{error}</p>}
      <div className="wb-form-footer"><span>Saved on this device</span><button className="wb-button" type="submit">{project ? 'Save details' : 'Create project'}</button></div>
    </form>
  </Modal>;
}
