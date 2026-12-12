import { z } from 'zod';
import { environmentsSchema, emptyEnvironments } from './workbenchEnvironment';
import { KNOWN_AGENTS } from '@/config/manifest';

export const STAGES = ['Prepare', 'Build', 'Verify', 'Deploy'] as const;
export type Stage = typeof STAGES[number];
export type Mode = 'live' | 'demo';
export const VIEWS = ['Overview', 'Workspace', 'Files & Context', 'Infrastructure', 'Settings'] as const;
export const ARCHITECT = 'web_architect_agent';
export const STAGE_AGENTS: Record<Stage, string[]> = {
  Prepare: [ARCHITECT, 'web_designer_agent'],
  Build: [ARCHITECT, 'web_developer_agent'],
  Verify: [ARCHITECT, 'web_qa_agent', 'web_developer_agent'],
  Deploy: [ARCHITECT, 'web_devops_agent', 'web_qa_agent'],
};
export const DELIVERABLES: Record<Stage, string[]> = {
  Prepare: ['Source bundle', 'Brief', 'Design kit', 'WBM + QA instructions'],
  Build: ['Implementation notes', 'Preview link', 'Engineer handoff'],
  Verify: ['QA plan', 'Findings', 'Repair / retest references', 'Verdict'],
  Deploy: ['Target', 'Release reference', 'Live URL', 'Checks', 'Receipt'],
};
export const LOCAL_DRAFT_NOTICE = 'Saved locally; not applied to agent runtime.';
export function safeWebUrl(value: string): boolean {
  try { const u = new URL(value); return ['http:', 'https:'].includes(u.protocol) && !!u.hostname && !u.username && !u.password; }
  catch { return false; }
}
const text = z.string().max(50000);
const webUrl = z.string().trim().max(2048).refine(v => !v || safeWebUrl(v), 'Use an http:// or https:// URL without credentials.');
export const detailsSchema = z.object({
  name: z.string().trim().min(1, 'Enter a project name.').max(100),
  description: z.string().trim().min(1, 'Enter a short description.').max(1000),
  startingPoint: z.enum(['Convert WordPress', 'New website', 'Continue existing']),
  sourceUrl: webUrl,
  repository: z.string().trim().max(2048).refine(v => !/^[a-z]+:/i.test(v) || safeWebUrl(v) || /^[a-z]:[\\/]/i.test(v), 'Use a repository path or an http(s) URL.'),
});
export type ProjectDetails = z.infer<typeof detailsSchema>;
const settingsSchema = z.object({ instructions: text, context: text, model: z.string().max(200) });
export type AgentSettings = z.infer<typeof settingsSchema>;
export const emptySettings = (): AgentSettings => ({ instructions: '', context: '', model: '' });
const agent = z.string().refine(v => KNOWN_AGENTS.includes(v), 'Unknown agent');
const sessionId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
export const threadSchema = z.object({
  hermesSubmission: z.string().uuid().optional(), recoverable: z.boolean().optional(),
  id: sessionId, draft: text, submitted: z.boolean().default(false),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })),
  status: z.enum(['idle', 'pending', 'completed', 'input_required', 'failed', 'timed_out', 'uncertain']),
  error: z.string(), historyLoaded: z.boolean(), historyLoading: z.boolean(),
});
export type Thread = z.infer<typeof threadSchema>;
export const recordSchema = z.object({
  id: z.string().uuid(), title: z.string().trim().min(1, 'Enter a title.').max(160),
  text, url: webUrl, scope: z.union([z.literal('project'), agent]),
  stage: z.union([z.literal(''), z.enum(STAGES)]),
  deliverable: z.string().max(160), kind: z.enum(['context', 'deliverable', 'infrastructure']),
});
export type ContextRecord = z.infer<typeof recordSchema>;
export const projectSchema = detailsSchema.extend({
  id: z.string().uuid(), stage: z.enum(STAGES), selectedAgent: agent,
  view: z.enum(VIEWS), updatedAt: z.string().datetime(), createdAt: z.string().datetime(),
  instructions: text, context: text, infrastructure: text,
  environments: environmentsSchema.default(emptyEnvironments),
  agentSettings: z.record(agent, settingsSchema),
  records: z.array(recordSchema), threads: z.record(agent, threadSchema),
  activity: z.array(z.object({ at: z.string().datetime(), text: z.string() })).max(30),
});
export type Project = z.infer<typeof projectSchema>;
export const snapshotSchema = z.object({
  version: z.literal(1), userId: z.string().min(1), mode: z.enum(['live', 'demo']),
  projects: z.array(projectSchema),
}).superRefine((s, ctx) => {
  const ids = new Set<string>(); const sessions = new Set<string>();
  for (const p of s.projects) {
    if (ids.has(p.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate project ownership' });
    ids.add(p.id);
    for (const t of Object.values(p.threads)) {
      if (sessions.has(t.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate conversation ownership' });
      sessions.add(t.id);
    }
  }
});
