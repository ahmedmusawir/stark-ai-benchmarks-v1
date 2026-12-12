import { webcrypto } from 'node:crypto';
import { emptyEnvironments, environmentsSchema, environmentSummary } from '@/types/workbenchEnvironment';
import { createProjectStore } from '@/services/workbench/projectStore';
import { ARCHITECT } from '@/types/workbench';
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
function setup() {
  const entries = new Map<string, string>();
  const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); } };
  const store = createProjectStore('user-a', 'demo', storage); store.hydrate();
  const id = store.create({ name: 'A', description: 'Brief A', sourceUrl: '', repository: '', startingPoint: 'New website' })!;
  return { store, id, entries, storage };
}
it('upgrades an existing project without losing old notes, records, settings or conversation ownership', () => {
  const x = setup(); x.store.thread(x.id, ARCHITECT, t => ({ ...t, draft: 'Existing draft', messages: [{ role: 'assistant', content: 'Existing response' }] }));
  x.store.update(x.id, p => ({ ...p, view: 'Infrastructure', infrastructure: 'Keep existing notes', instructions: 'Keep instructions' }));
  const old = JSON.parse(x.entries.get(x.store.key)!); delete old.projects[0].environments;
  x.entries.set(x.store.key, JSON.stringify(old));
  const reload = createProjectStore('user-a', 'demo', x.storage); reload.hydrate();
  const p = reload.state.getState().projects[0];
  expect(p.infrastructure).toBe('Keep existing notes'); expect(p.instructions).toBe('Keep instructions');
  expect(p.threads[ARCHITECT]).toEqual(x.store.getThread(x.id, ARCHITECT));
  expect(p.environments).toEqual(emptyEnvironments());
  expect(x.entries.get(x.store.key)).toBe(JSON.stringify(old)); // no destructive hydration rewrite
});
it('copies only the chosen environment, labeled with project and group', () => {
  const config = emptyEnvironments(); config.selected = 'Staging';
  config.values.Local.database.name = 'local-only'; config.values.Staging.database.name = 'staging-db'; config.values.Staging.database.tokenRef = 'TURSO_TOKEN';
  config.values.Production.database.name = 'production-only'; config.values.Staging.cms.publicUrl = 'https://cms.example.com';
  const summary = environmentSummary('Project A', config);
  expect(summary).toContain('Project: Project A'); expect(summary).toContain('Environment: Staging'); expect(summary).toContain('Database name: staging-db'); expect(summary).toContain('TURSO_TOKEN');
  expect(summary).not.toContain('local-only'); expect(summary).not.toContain('production-only');
  expect(environmentSummary('Project A', config, 'database')).not.toContain('cms.example.com');
});
it.each(['raw-secret-value', 'Bearer abc123', 'https://token.example.com'])('rejects raw credential input as a reference: %s', input => {
  const config = emptyEnvironments(); config.values.Local.database.tokenRef = input;
  expect(environmentsSchema.safeParse(config).success).toBe(false);
});
it.each(['https://user:pass@example.com', 'https://example.com?token=secret', 'javascript:alert(1)'])('rejects unsafe/credential-bearing provider addresses: %s', input => {
  const config = emptyEnvironments(); config.values.Local.cms.apiUrl = input;
  expect(environmentsSchema.safeParse(config).success).toBe(false);
});
it('persists separate projects/environments without changing local shared or agent settings', () => {
  const x = setup(); const b = x.store.create({ name: 'B', description: 'Brief B', sourceUrl: '', repository: '', startingPoint: 'New website' })!;
  const config = emptyEnvironments(); config.selected = 'Production'; config.values.Production.storage.bucket = 'a-bucket';
  x.store.update(x.id, p => ({ ...p, environments: config }));
  const reload = createProjectStore('user-a', 'demo', x.storage); reload.hydrate();
  expect(reload.state.getState().projects.find(p => p.id === x.id)!.environments).toEqual(config);
  expect(reload.state.getState().projects.find(p => p.id === b)!.environments).toEqual(emptyEnvironments());
});
