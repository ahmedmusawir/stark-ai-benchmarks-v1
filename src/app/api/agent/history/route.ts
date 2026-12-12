/**
 * POST /api/agent/history — native ADK connector (BIM-002; upstream is now
 * the ADK bundle's api_server directly — the Python wrapper is retired).
 *
 * External contract FROZEN and identical to A1: accepts GetHistoryRequest →
 * `{ history: Message[] }` (the service unwraps `.history`, unchanged);
 * 500 config fault, 502 upstream fault; Authorization passed through (R2).
 * Internals GET the native session and normalize its events per A2.3 §4.
 *
 * Caller identity (2026-11-01, A2.7): 401 without a valid Supabase session,
 * 403 for a role outside CHAT_ROLES or a body `user_id` that is not the
 * caller's; the session is always looked up under the server-verified id,
 * so another user's session id resolves to "not found" (502), never data.
 *
 * @see agent_docs/CURRENT_APP/BIM002/DATA_CONTRACT_AMENDMENT_A2.md
 */

import { NextResponse } from 'next/server';

import { resolveBundleEnvVar } from '@/config/manifest';
import type { GetHistoryRequest } from '@/types';

import { normalizeHistory, sessionUrl } from '../_lib/adk';
import {
  CHAT_ROLES,
  isValidSessionId,
  rejectForeignUserId,
  requireCaller,
} from '../_lib/auth';

const HISTORY_TIMEOUT_MS = 30_000;

export async function POST(req: Request) {
  const auth = req.headers.get('authorization'); // reserved auth slot (R2)

  const caller = await requireCaller(CHAT_ROLES);
  if (!caller.ok) return caller.response;

  try {
    const body = (await req.json()) as GetHistoryRequest;

    const foreign = rejectForeignUserId(body.user_id, caller.userId);
    if (foreign) return foreign;
    if (!isValidSessionId(body.session_id)) {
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

    const upstream = await fetch(
      sessionUrl(baseUrl, body.agent_name, caller.userId, body.session_id),
      {
        method: 'GET',
        headers: { ...(auth ? { Authorization: auth } : {}) },
        signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
      },
    );
    if (!upstream.ok) {
      return NextResponse.json(
        { error: `History fetch failed: ${upstream.status}` },
        { status: 502 },
      );
    }
    const session: unknown = await upstream.json();
    return NextResponse.json(
      { history: normalizeHistory(session) },
      { status: 200 },
    );
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
