import 'server-only';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { z } from 'zod';

import { WORKFORCE, type WorkforceRole } from '@/config/workforce';

export type HermesProfile = WorkforceRole;
const files: Record<HermesProfile, string> = {
  web_architect_agent: 'HERMES_ARCHITECT_ENV_FILE',
  web_designer_agent: 'HERMES_DESIGNER_ENV_FILE',
  web_developer_agent: 'HERMES_DEVELOPER_ENV_FILE',
  web_qa_agent: 'HERMES_QA_ENV_FILE',
  web_devops_agent: 'HERMES_DEVOPS_ENV_FILE',
};
function credential(profile: HermesProfile) {
  const path = process.env[files[profile]];
  if (!path) return;
  try { return parseEnv(readFileSync(path, 'utf8')).API_SERVER_KEY?.trim(); }
  catch { return; }
}

// null keeps the original ADK surface. A missing credential in workforce
// mode disables only that role, with no implicit fallback to another backend.
export function configuredWorkforce() {
  if (process.env.HERMES_WORKFORCE_ENABLED !== 'true') return null;
  return WORKFORCE.filter(role => !!credential(role));
}
export function enabledProfile(profile: HermesProfile) {
  if (process.env.NEXT_PUBLIC_CHAT_MODE !== 'live') return false;
  const enabled = process.env.HERMES_WORKFORCE_ENABLED === 'true' ||
    (profile === 'web_architect_agent' && process.env.NEXT_PUBLIC_HERMES_ARCHITECT === 'true');
  return enabled && !!credential(profile);
}
const runId = z.string().regex(/^run_[a-zA-Z0-9_-]+$/);
const admission = z.object({ run_id: runId });
const progress = admission.extend({
  session_id: z.string(), status: z.string(), output: z.string().nullish(),
});
const page = z.object({
  session_id: z.string(), data: z.array(z.object({
    id: z.number(), role: z.string(), content: z.unknown(), tool_calls: z.unknown(),
  })), pagination: z.object({ order: z.literal('oldest'), limit: z.number().positive() }),
});

export class GatewayError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null) { super('Gateway request failed'); }
}

// Upstream identifiers and credentials never come from a client request.
export function hermes(profile: HermesProfile) {
  const key = credential(profile);
  if (!key) throw new Error('Profile unavailable');
  const base = 'http://127.0.0.1:18642/p/' + profile;
  async function request(path: string, send?: { body: string; key: string }) {
    const response = await fetch(base + path, {
      method: send ? 'POST' : 'GET', body: send?.body, redirect: 'error',
      cache: 'no-store', signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + key,
        ...(send && { 'Content-Type': 'application/json', 'Idempotency-Key': send.key }),
      },
    });
    if (!response.ok) throw new GatewayError(response.status, response.headers.get('retry-after'));
    return response.json();
  }
  return {
    async submit(session: string, input: string, idempotency: string) {
      const body = JSON.stringify({ session_id: session, input });
      return admission.parse(await request('/v1/runs', { body, key: idempotency })).run_id;
    },
    async poll(session: string, run: string) {
      const result = progress.parse(await request('/v1/runs/' + runId.parse(run)));
      if (result.session_id !== session || result.run_id !== run) throw new Error('Unexpected run');
      // No passthrough of runtime, reasoning, tools, diagnostics or provider errors.
      const output = result.output?.replaceAll(key, '[redacted]');
      if (output && /<\/?(?:think|reasoning|tool_call|tool_response)\b/i.test(output))
        throw new Error('Unsafe response format');
      return { status: result.status, output };
    },
    async history(session: string) {
      const messages: { role: 'user' | 'assistant'; content: string }[] = [];
      const seen = new Set<number>();
      let offset = 0;
      for (;;) {
        const data = page.parse(await request('/api/sessions/' + encodeURIComponent(session) +
          '/messages?limit=100&offset=' + offset));
        if (data.session_id !== session) throw new Error('Unexpected session');
        for (const { id, role, content, tool_calls } of data.data) {
          if (seen.has(id)) continue;
          seen.add(id);
          if ((role === 'user' || role === 'assistant') && typeof content === 'string' &&
              content.trim() && (!tool_calls || (Array.isArray(tool_calls) && !tool_calls.length))) {
            messages.push({ role, content });
          }
        }
        if (data.data.length < data.pagination.limit) return messages;
        offset += data.data.length;
      }
    },
  };
}
