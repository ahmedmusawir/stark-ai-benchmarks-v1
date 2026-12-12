'use client';
import { useState } from 'react';
import { Settings2 } from 'lucide-react';
import { ENVIRONMENTS, PROVIDERS, environmentsSchema, environmentSummary, type Environments, type EnvironmentName, type Provider } from '@/types/workbenchEnvironment';
import { type Project, emptySettings, LOCAL_DRAFT_NOTICE } from '@/types/workbench';
import { agentsForUi } from '@/config/manifest';
import { useWorkbench } from './WorkbenchProvider';
import { Field, Modal } from './Primitives';
import { ProjectForm } from './ProjectForm';
import { RecordCards, RecordForm } from './Records';

export function CopyDetails({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState('');
  return <div className="wb-copy-details"><button type="button" className="wb-button wb-secondary" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setResult('Copied. Nothing was sent to an agent.'); }
    catch { setResult('Clipboard unavailable. Select and copy the text below.'); }
  }}>{label}</button>{result && <p role="status" className="wb-note">{result}</p>}
    {result.startsWith('Clipboard unavailable') && <textarea aria-label={`${label} selectable text`} readOnly rows={8} value={text} onFocus={e => e.target.select()} />}
  </div>;
}
export function ProjectSettingsDialog({ project }: { project: Project }) {
  const { store } = useWorkbench(); const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Environments>(project.environments); const [error, setError] = useState(''); const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(project.environments);
  function save() {
    const parsed = environmentsSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    if (store.update(project.id, p => ({ ...p, environments: parsed.data }), 'Environment references saved locally')) { setDraft(parsed.data); setError(''); setSaved(true); }
  }
  function change(group: Provider, field: string, value: string) {
    setSaved(false); setDraft(d => ({ ...d, values: { ...d.values, [d.selected]: { ...d.values[d.selected], [group]: { ...d.values[d.selected][group], [field]: value } } } }));
  }
  return <Modal title="Project settings" description="Local references only. No provisioning, connection tests or secret access." open={open} onOpenChange={v => { setOpen(v); if (v) { setDraft(project.environments); setError(''); setSaved(false); } }} trigger={<button className="wb-button wb-secondary">Project settings</button>}>
    <section className="wb-settings-section"><h3>Project details</h3><p>{project.name}</p><p className="wb-note">{project.description}</p><ProjectForm project={project} /></section>
    <section className="wb-settings-section"><h3>Environments</h3><Field label="Selected environment"><select value={draft.selected} onChange={e => { setSaved(false); setDraft(d => ({ ...d, selected: e.target.value as EnvironmentName })); }} >{ENVIRONMENTS.map(env => <option key={env}>{env}</option>)}</select></Field>
      <p className="wb-note">Save edits before copying. Copy uses saved values for the selected environment. Secret references are VARIABLE NAMES only; never paste credentials.</p>
      {!dirty && <CopyDetails key={`${project.id}/${draft.selected}/summary`} label="Copy environment summary" text={environmentSummary(project.name, project.environments)} />}
    </section>
    <form className="wb-form" onSubmit={e => { e.preventDefault(); save(); }}>
      {(Object.keys(PROVIDERS) as Provider[]).map(group => <section className="wb-settings-section" key={group}><h3>{PROVIDERS[group].label}</h3>
        {Object.entries(PROVIDERS[group].fields).map(([field, label]) => <Field key={field} label={label}><input maxLength={2048} value={(draft.values[draft.selected][group] as Record<string, string>)[field]} onChange={e => change(group, field, e.target.value)} autoComplete="off" spellCheck={false} /></Field>)}
        {!dirty && <CopyDetails key={`${project.id}/${draft.selected}/${group}`} label={`Copy ${PROVIDERS[group].label} details`} text={environmentSummary(project.name, project.environments, group)} />}
      </section>)}
      {dirty && <p className="wb-note">Unsaved environment edits. Save to enable copying these configured values.</p>}
      {error && <p className="wb-error" role="alert">{error}</p>}{saved && <p className="wb-note" role="status">Environment references saved on this device. No connection was made.</p>}
      <button className="wb-button" type="submit">Save environment details</button>
    </form>
    <section className="wb-settings-section"><h3>Existing infrastructure notes & references</h3><Field label="Infrastructure notes" hint="Preserved project-wide notes. Keep secrets out."><textarea rows={4} value={project.infrastructure} maxLength={50000} onChange={e => store.update(project.id, p => ({ ...p, infrastructure: e.target.value }))} /></Field>
      <RecordCards project={project} records={project.records.filter(r => r.kind === 'infrastructure')} /><RecordForm project={project} defaultKind="infrastructure" />
    </section>
  </Modal>;
}
export function AgentSettingsDialog({ project }: { project: Project }) {
  const [open, setOpen] = useState(false); const { store } = useWorkbench();
  const agent = project.selectedAgent; const settings = project.agentSettings[agent] ?? emptySettings();
  const label = agentsForUi().find(a => a.name === agent)?.label ?? agent;
  return <Modal title={`${label} settings`} description={LOCAL_DRAFT_NOTICE} open={open} onOpenChange={setOpen} trigger={<button className="wb-button wb-secondary wb-agent-settings-button"><Settings2 size={18} aria-hidden="true" />Agent settings</button>}>
    <p className="wb-note">Selected agent only. These drafts are separate from shared project context. Runtime model is not reported.</p>
    <div className="wb-form">{(['instructions', 'context'] as const).map(field => <Field key={field} label={`Agent ${field}`}>
      <textarea rows={5} maxLength={50000} value={settings[field]} onChange={e => store.update(project.id, p => ({ ...p, agentSettings: { ...p.agentSettings, [agent]: { ...(p.agentSettings[agent] ?? emptySettings()), [field]: e.target.value } } }))} />
    </Field>)}</div>
  </Modal>;
}
