/**
 * POST /api/agent/run — native ADK connector (BIM-002; upstream is now the
 * ADK bundle's api_server directly — the Python wrapper is retired).
 *
 * External contract FROZEN and identical to A1: accepts RunAgentRequest →
 * `{ response, session_id }`; 500 config fault, 502 upstream/parse fault,
 * 504 upstream timeout (the run exceeded the connector's budget; no retry);
 * optional Authorization passed through (reserved slot, R2). Internals port
 * the wrapper's session bootstrap, not-found→create→retry-once loop, and
 * reversed-event-scan response selection.
 *
 * Caller identity (2026-11-01, A2.7): 401 without a valid Supabase session,
 * 403 for a role outside CHAT_ROLES or a body `user_id` that is not the
 * caller's; the upstream ADK user is always the server-verified id.
 *
 * @see agent_docs/CURRENT_APP/BIM002/DATA_CONTRACT_AMENDMENT_A2.md
 */

import { NextResponse } from 'next/server';

import { resolveBundleEnvVar } from '@/config/manifest';
import type { RunAgentRequest } from '@/types';

import { ConnectorError, runAgentFlow } from '../_lib/adk';
import {
  CHAT_ROLES,
  isValidSessionId,
  rejectForeignUserId,
  requireCaller,
} from '../_lib/auth';

// Create + run + retry share a 3645s budget (A2.3 §5, revised 2026-10-31 evening);
// maxDuration sits just above it so a future serverless host never cuts the
// request before the connector's own 504 fires. Inert under `next dev`.
// Must stay a literal: Next statically analyses this export.
export const maxDuration = 3660;

export async function POST(req: Request) {
  const auth = req.headers.get('authorization'); // reserved auth slot (R2)

  const caller = await requireCaller(CHAT_ROLES);
  if (!caller.ok) return caller.response;

  try {
    const body = (await req.json()) as RunAgentRequest;

    const foreign = rejectForeignUserId(body.user_id, caller.userId);
    if (foreign) return foreign;
    if (body.session_id && !isValidSessionId(body.session_id)) {
      return NextResponse.json({ error: 'Invalid session_id' }, { status: 400 });
    }

    // BIM-003 (M3): the manifest decides which bundle serves this agent.
    const urlEnv = resolveBundleEnvVar(body.agent_name);
    if (!urlEnv) {
      return NextResponse.json(
        { error: `Unknown agent: ${body.agent_name}` },
        { status: 400 },
      );
    }
    const baseUrl = process.env[urlEnv];
    if (!baseUrl) {
      return NextResponse.json(
        { error: `${urlEnv} is not configured` },
        { status: 500 },
      );
    }

    const result = await runAgentFlow(
      { baseUrl, auth },
      { ...body, user_id: caller.userId },
    );
    return NextResponse.json(result, { status: 200 });
  } catch (e) {
    if (e instanceof ConnectorError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
