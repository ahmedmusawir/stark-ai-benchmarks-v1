'use client';
import { useState } from 'react';
import { Plus, FileText, Pencil, Trash2, Link as LinkIcon } from 'lucide-react';
import { agentsForUi } from '@/config/manifest';
import { recordSchema, STAGES, DELIVERABLES, type ContextRecord, type Project, type Stage } from '@/types/workbench';
import { useWorkbench } from './WorkbenchProvider';
import { Modal, Field, ExternalLink } from './Primitives';
const agents = agentsForUi();
export function RecordForm({ project, record, defaultKind = 'context', defaultTitle = '' }: { project: Project; record?: ContextRecord; defaultKind?: ContextRecord['kind']; defaultTitle?: string }) {
  const { store } = useWorkbench(); const [open, setOpen] = useState(false); const [error, setError] = useState('');
  const fresh = (): ContextRecord => record ?? { id: crypto.randomUUID(), title: defaultTitle, text: '', url: '', scope: 'project', stage: project.stage, deliverable: defaultKind === 'deliverable' ? defaultTitle : '', kind: defaultKind };
  const [value, setValue] = useState<ContextRecord | null>(null);
  const set = (key: keyof ContextRecord, val: string) => setValue(v => v ? { ...v, [key]: val } : v);
  return <Modal title={record ? 'Edit local record' : 'Add a local record'} description="Manually maintained context and references. Nothing is uploaded or delivered to an agent." open={open} onOpenChange={v => { setOpen(v); if (v) { setValue(fresh()); setError(''); } }} trigger={<button className={record ? 'wb-icon' : 'wb-button wb-secondary'} aria-label={record ? `Edit ${record.title}` : undefined}>{record ? <Pencil size={16} /> : <><Plus size={16} />{defaultKind === 'deliverable' ? 'Add deliverable' : 'Add record'}</>}</button>}>
    {value && <form className="wb-form" onSubmit={e => { e.preventDefault(); const parsed = recordSchema.safeParse(value); if (!parsed.success) { setError(parsed.error.issues[0].message); return; } if (store.update(project.id, p => ({ ...p, records: [...p.records.filter(r => r.id !== value.id), parsed.data] }), record ? 'Local record edited' : 'Local record added')) setOpen(false); }}>
      <Field label="Title"><input required maxLength={160} value={value.title} onChange={e => set('title', e.target.value)} autoFocus /></Field>
      <Field label="Description or text"><textarea rows={4} maxLength={50000} value={value.text} onChange={e => set('text', e.target.value)} /></Field>
      <Field label="Reference URL (optional)"><input type="url" value={value.url} onChange={e => set('url', e.target.value)} placeholder="https://…" /></Field>
      <div className="wb-form-grid"><Field label="Scope"><select value={value.scope} onChange={e => set('scope', e.target.value)}><option value="project">Project shared</option>{agents.map(a => <option key={a.name} value={a.name}>{a.label}</option>)}</select></Field>
        <Field label="Record type"><select value={value.kind} onChange={e => set('kind', e.target.value)}><option value="context">Context</option><option value="deliverable">Deliverable</option><option value="infrastructure">Infrastructure</option></select></Field></div>
      <div className="wb-form-grid"><Field label="Stage association"><select value={value.stage} onChange={e => { set('stage', e.target.value); set('deliverable', ''); }}><option value="">Any stage</option>{STAGES.map(s => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Deliverable association"><select value={value.deliverable} onChange={e => set('deliverable', e.target.value)}><option value="">None</option>{(value.stage ? DELIVERABLES[value.stage as Stage] : Object.values(DELIVERABLES).flat()).map(d => <option key={d}>{d}</option>)}</select></Field></div>
      <p className="wb-note">Local record only. Any verdict or “passed” value is user-recorded, not automated QA. Do not add secrets or file bytes.</p>
      {error && <p className="wb-error" role="alert">{error}</p>}<button className="wb-button" type="submit">Save record</button>
    </form>}
  </Modal>;
}
function RemoveRecord({ project, record }: { project: Project; record: ContextRecord }) {
  const [open, setOpen] = useState(false); const { store } = useWorkbench();
  return <Modal title="Remove local record?" description={`Remove “${record.title}” from this project. External files and services are unaffected.`} open={open} onOpenChange={setOpen} trigger={<button className="wb-icon" aria-label={`Remove ${record.title}`}><Trash2 size={16} /></button>}><button className="wb-button" onClick={() => { store.update(project.id, p => ({ ...p, records: p.records.filter(r => r.id !== record.id) }), 'Local record removed'); setOpen(false); }}>Remove record</button></Modal>;
}
export function RecordCards({ project, records }: { project: Project; records: ContextRecord[] }) {
  return <div className="wb-records">{records.map(r => <article className="wb-record" key={r.id}><div className="wb-record-heading"><FileText size={17} /><h3>{r.title}</h3><RecordForm project={project} record={r} /><RemoveRecord project={project} record={r} /></div><div className="wb-record-meta">User-recorded · {r.scope === 'project' ? 'Project shared' : agents.find(a => a.name === r.scope)?.label}{r.stage && ` · ${r.stage}`}{r.deliverable && ` · ${r.deliverable}`}</div>{r.text && <p className="wb-prewrap">{r.text}</p>}{r.url && <ExternalLink url={r.url}><LinkIcon size={14} />{r.url}</ExternalLink>}</article>)}</div>;
}
