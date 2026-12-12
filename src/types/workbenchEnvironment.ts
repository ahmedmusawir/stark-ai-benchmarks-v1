import { z } from 'zod';

export const ENVIRONMENTS = ['Local', 'Staging', 'Production'] as const;
export type EnvironmentName = typeof ENVIRONMENTS[number];
export const PROVIDERS = {
  cms: { label: 'Payload CMS', fields: { publicUrl: 'CMS public URL', adminUrl: 'CMS admin URL', apiUrl: 'CMS API URL', secretRef: 'CMS secret-reference variable' } },
  database: { label: 'Turso / SQLite', fields: { name: 'Database name', url: 'Database URL or SQLite path', tokenRef: 'Database token-reference variable' } },
  storage: { label: 'Cloudflare R2', fields: { bucket: 'Bucket name', endpoint: 'Bucket endpoint', publicUrl: 'Bucket public URL', accessKeyRef: 'R2 access-key-reference variable', secretKeyRef: 'R2 secret-key-reference variable' } },
  deployment: { label: 'Deployment', fields: { target: 'Deployment target', url: 'Deployment URL', branch: 'Deployment branch', tokenRef: 'Deployment token-reference variable' } },
} as const;
export type Provider = keyof typeof PROVIDERS;
const value = z.string().trim().max(2048);
const ref = value.refine(v => !v || /^[A-Z_][A-Z0-9_]*$/.test(v), 'Use a variable name only, e.g. SERVICE_TOKEN. Never paste its value.');
function address(v: string, database = false) {
  if (!v) return true;
  if (database && /^(\.\.?\/|\/)[^?#]*$/.test(v)) return true;
  try {
    const u = new URL(v);
    return (database ? ['http:', 'https:', 'libsql:', 'file:'] : ['http:', 'https:']).includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash;
  } catch { return false; }
}
const url = value.refine(v => address(v), 'Use an http(s) URL without credentials, query parameters or fragments.');
const databaseUrl = value.refine(v => address(v, true), 'Use an http(s)/libsql/file URL or local path without credentials or query parameters.');
const environmentSchema = z.object({
  cms: z.object({ publicUrl: url, adminUrl: url, apiUrl: url, secretRef: ref }),
  database: z.object({ name: value, url: databaseUrl, tokenRef: ref }),
  storage: z.object({ bucket: value, endpoint: url, publicUrl: url, accessKeyRef: ref, secretKeyRef: ref }),
  deployment: z.object({ target: value, url, branch: value, tokenRef: ref }),
});
export type Environment = z.infer<typeof environmentSchema>;
export const emptyEnvironment = (): Environment => ({
  cms: { publicUrl: '', adminUrl: '', apiUrl: '', secretRef: '' },
  database: { name: '', url: '', tokenRef: '' },
  storage: { bucket: '', endpoint: '', publicUrl: '', accessKeyRef: '', secretKeyRef: '' },
  deployment: { target: '', url: '', branch: '', tokenRef: '' },
});
export const emptyEnvironments = () => ({ selected: 'Local' as EnvironmentName, values: { Local: emptyEnvironment(), Staging: emptyEnvironment(), Production: emptyEnvironment() } });
export const environmentsSchema = z.object({ selected: z.enum(ENVIRONMENTS), values: z.object({ Local: environmentSchema, Staging: environmentSchema, Production: environmentSchema }) });
export type Environments = z.infer<typeof environmentsSchema>;
export function environmentSummary(project: string, config: Environments, provider?: Provider) {
  const groups = provider ? [provider] : Object.keys(PROVIDERS) as Provider[];
  return [`Project: ${project}`, `Environment: ${config.selected}`, 'Locally recorded references; no connections verified.', ...groups.flatMap(group => {
    const fields = config.values[config.selected][group] as Record<string, string>;
    const lines = Object.entries(PROVIDERS[group].fields).filter(([key]) => fields[key]).map(([key, label]) => `${label}: ${fields[key]}`);
    return ['', `${PROVIDERS[group].label}:`, ...(lines.length ? lines : ['Not configured'])];
  })].join('\n');
}
