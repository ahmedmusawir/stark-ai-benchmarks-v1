import { z } from 'zod';
import config from '../../config/model-preferences.json';
const entry = z.object({
  id: z.string().max(200).regex(/^pref-[a-z0-9-]+$/), label: z.string().min(1),
  description: z.string().optional(), enabled: z.boolean(), agents: z.array(z.string()).optional(),
});
export type ModelPreference = z.infer<typeof entry>;
const catalog = z.object({ models: z.array(entry) }).refine(c => new Set(c.models.map(m => m.id)).size === c.models.length, 'Duplicate model preference IDs');
export const MODEL_PREFERENCES = catalog.parse(config).models;
// Empty string already means no preference in persisted agent settings. Retain it
// as the Runtime default value; old free-text values are never silently rewritten.
export function availableModelPreferences(agent: string, models: ModelPreference[] = MODEL_PREFERENCES) {
  return models.filter(m => m.enabled && (!m.agents || m.agents.includes(agent)));
}
export function modelPreferenceLabel(value: string, agent: string, models: ModelPreference[] = MODEL_PREFERENCES) {
  if (!value) return 'Runtime default';
  const match = models.find(m => m.id === value);
  return availableModelPreferences(agent, models).some(m => m.id === value) ? match!.label : `Unavailable preference: ${match?.label ?? value}`;
}
