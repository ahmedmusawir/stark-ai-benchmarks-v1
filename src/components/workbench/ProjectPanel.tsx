'use client';
import { useState } from 'react';
import { FileText } from 'lucide-react';
import { DELIVERABLES, type Project } from '@/types/workbench';
import { useWorkbench } from './WorkbenchProvider';
import { ExternalLink, Field } from './Primitives';
import { ProjectForm } from './ProjectForm';
import { RecordCards, RecordForm } from './Records';
import { ProjectFiles } from './ProjectFiles';
import { ProjectSettingsDialog } from './EnvironmentSettings';

export function ProjectPanel({ project }: { project: Project }) {
  const { store } = useWorkbench(); const [allDeliverables, setAllDeliverables] = useState(false);
  const deliverables = project.records.filter(r => r.kind === 'deliverable' && (allDeliverables || ((!r.stage || r.stage === project.stage) && (r.scope === 'project' || r.scope === project.selectedAgent))));
  return <div className="wb-context-content wb-project-information">
    <h2 className="wb-panel-title">Project information</h2>
    <div className="wb-panel-settings"><ProjectSettingsDialog key={project.id} project={project} /></div>
    <details className="wb-panel-fold" open><summary>Overview</summary><div className="wb-panel-body">
      <p>{project.description}</p><dl><dt>Starting point</dt><dd>{project.startingPoint}</dd><dt>Source</dt><dd>{project.sourceUrl ? <ExternalLink url={project.sourceUrl} /> : 'Not recorded'}</dd><dt>Repository</dt><dd>{project.repository || 'Not recorded'}</dd></dl>
      <ProjectForm project={project} />
      <p className="wb-note">Current stage: {project.stage} · manually selected, not certified.</p>
      <details><summary className="wb-note">Recent local activity</summary><ol className="wb-activity">{project.activity.map((a, i) => <li key={`${a.at}/${i}`}><span>{a.text}</span><time dateTime={a.at}>{new Date(a.at).toLocaleString()}</time></li>)}</ol></details>
    </div></details>
    <details className="wb-panel-fold" open><summary>Context</summary><div className="wb-panel-body">
      <p className="wb-note">Shared project drafts. Saved locally; not applied to agent runtime.</p>
      <Field label="Project shared instructions"><textarea rows={3} maxLength={50000} value={project.instructions} onChange={e => store.update(project.id, p => ({ ...p, instructions: e.target.value }))} /></Field>
      <Field label="Project shared context"><textarea rows={3} maxLength={50000} value={project.context} onChange={e => store.update(project.id, p => ({ ...p, context: e.target.value }))} /></Field>
      <RecordCards project={project} records={project.records.filter(r => r.kind === 'context')} />
      {!project.records.some(r => r.kind === 'context') && <p className="wb-note">No reference records yet. Add a brief or a useful link.</p>}
      <RecordForm project={project} />
    </div></details>
    <details className="wb-panel-fold" open><summary>Files</summary><div className="wb-panel-body"><ProjectFiles key={`${store.userId}/${store.mode}/${project.id}`} projectId={project.id} /></div></details>
    <details className="wb-panel-fold" open><summary>Stage deliverables</summary><div className="wb-panel-body">
      <p className="wb-note">{project.stage} · user-recorded references, not automated QA.</p>
      <ul className="wb-deliverables">{DELIVERABLES[project.stage].map(d => <li key={d}><FileText size={15} /><span>{d}</span><small>{deliverables.some(r => r.stage === project.stage && r.deliverable === d) ? 'Recorded' : 'Not recorded'}</small></li>)}</ul>
      <RecordForm project={project} defaultKind="deliverable" defaultTitle={DELIVERABLES[project.stage][0]} />
      <label className="wb-check"><input type="checkbox" checked={allDeliverables} onChange={e => setAllDeliverables(e.target.checked)} />Show all stages and agents</label>
      <RecordCards project={project} records={deliverables} />
    </div></details>
  </div>;
}
