import { webcrypto } from 'node:crypto';
import config from '../../../config/model-preferences.json';
import { availableModelPreferences, modelPreferenceLabel, MODEL_PREFERENCES } from '@/config/modelPreferences';
import { createProjectStore } from '@/services/workbench/projectStore';
import { ARCHITECT, emptySettings } from '@/types/workbench';
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
it('loads display-only entries from the one JSON config; none are provider identifiers', () => {
  expect(MODEL_PREFERENCES).toEqual(config.models);
  expect(availableModelPreferences(ARCHITECT).map(m => m.label)).toEqual(['Astra 6', 'Sol 6.2', 'Fable 5.2', 'GLM 5.3']);
  expect(modelPreferenceLabel('', ARCHITECT)).toBe('Runtime default');
});
it('filters disabled/restricted entries and preserves unavailable saved values in the label', () => {
  const models = [{ id: 'pref-disabled', label: 'Disabled', enabled: false }, { id: 'pref-restricted', label: 'Restricted', enabled: true, agents: [ARCHITECT] }];
  expect(availableModelPreferences('web_designer_agent', models)).toEqual([]);
  expect(availableModelPreferences(ARCHITECT, models).map(m => m.id)).toEqual(['pref-restricted']);
  expect(modelPreferenceLabel('pref-disabled', ARCHITECT, models)).toBe('Unavailable preference: Disabled');
  expect(modelPreferenceLabel('old-free-text', ARCHITECT, models)).toBe('Unavailable preference: old-free-text');
  expect(modelPreferenceLabel('pref-restricted', 'web_designer_agent', models)).toContain('Unavailable');
});
it('keeps the existing model field isolated by user/mode/project/agent across stages and reload', () => {
  const values = new Map<string, string>(); const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); } };
  const store = createProjectStore('user-A', 'live', storage); store.hydrate();
  const details = { name: 'A', description: 'Project', sourceUrl: '', repository: '', startingPoint: 'New website' as const };
  const a = store.create(details)!; const b = store.create({ ...details, name: 'B' })!;
  store.update(a, p => ({ ...p, stage: 'Deploy', agentSettings: { [ARCHITECT]: { ...emptySettings(), model: 'pref-astra-6' }, web_designer_agent: { ...emptySettings(), model: 'legacy preference' } } }));
  const reload = createProjectStore('user-A', 'live', storage); reload.hydrate();
  const projects = reload.state.getState().projects;
  expect(projects.find(p => p.id === a)!.agentSettings[ARCHITECT].model).toBe('pref-astra-6');
  expect(projects.find(p => p.id === a)!.agentSettings.web_designer_agent.model).toBe('legacy preference');
  expect(projects.find(p => p.id === b)!.agentSettings).toEqual({});
  for (const [userId, mode] of [['user-B', 'live'], ['user-A', 'demo']] as const) { const separate = createProjectStore(userId, mode, storage); separate.hydrate(); expect(separate.state.getState().projects).toEqual([]); }
});
