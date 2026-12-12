'use client';
import { useEffect, useState } from 'react';
import { agentsForUi } from '@/config/manifest';
import { availableModelPreferences, modelPreferenceLabel } from '@/config/modelPreferences';
import { emptySettings, type Project } from '@/types/workbench';
import { Field } from './Primitives';
import { useWorkbench } from './WorkbenchProvider';
import { AgentSettingsDialog } from './EnvironmentSettings';
export function SelectedAgentControls({ project }: { project: Project }) {
  const { store } = useWorkbench(); const [saved, setSaved] = useState(0);
  useEffect(() => { if (!saved) return; const timer = setTimeout(() => setSaved(0), 2000); return () => clearTimeout(timer); }, [saved]);
  const agent = project.selectedAgent; const value = project.agentSettings[agent]?.model ?? '';
  const options = availableModelPreferences(agent); const unavailable = value && !options.some(m => m.id === value);
  return <section className="wb-selected-agent" aria-label="Selected agent controls"><h3>Selected agent</h3><p className="wb-current-agent-name">{agentsForUi().find(a => a.name === agent)?.label ?? agent}</p>
    <Field label="Model" hint="Preference only · runtime switching not connected."><select aria-label="Model preference" title={modelPreferenceLabel(value, agent)} value={value} onChange={e => {
      const model = e.target.value;
      if (model && !availableModelPreferences(agent).some(m => m.id === model)) return;
      if (store.update(project.id, p => ({ ...p, agentSettings: { ...p.agentSettings, [agent]: { ...(p.agentSettings[agent] ?? emptySettings()), model } } }))) setSaved(n => n + 1);
    }}><option value="">Runtime default</option>{unavailable && <option value={value} disabled>{modelPreferenceLabel(value, agent)}</option>}{options.map(m => <option key={m.id} value={m.id} title={m.description}>{m.label}</option>)}</select></Field>
    {unavailable && <p className="wb-note">Your saved value is retained. Choose an available replacement explicitly.</p>}
    <p role="status" aria-live="polite" className="wb-save-status">{saved ? 'Saved' : ''}</p>
    <AgentSettingsDialog project={project} />
  </section>;
}
