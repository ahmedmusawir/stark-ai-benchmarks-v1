/**
 * Server-side caller identity for the /api/agent/* routes (2026-11-01).
 *
 * The browser no longer decides who it is. Every agent route resolves the
 * caller from the Supabase session cookie with `auth.getUser()` (which
 * validates the JWT against Supabase Auth — never `getSession()`, which only
 * decodes the cookie), checks the caller's role in `user_roles` against the
 * same allow-list as the page that uses the route, and uses that user's id
 * for every upstream ADK call.
 *
 * Session ownership follows from that: ADK keys sessions by
 * (app_name, user_id, session_id), so a caller can only ever address
 * sessions stored under their own verified id. A body `user_id` is accepted
 * only when it equals the verified id (legacy clients send it); any other
 * value is rejected with 403 so impersonation attempts are visible.
 */

import { NextResponse } from 'next/server';

import { AppRole } from '@/utils/app-role';
import { getUserRole } from '@/utils/get-user-role';
import { createClient } from '@/utils/supabase/server';

/** Same roles as `src/app/(cyberize)/layout.tsx` (the chat page). */
export const CHAT_ROLES: readonly AppRole[] = [
  AppRole.MEMBER,
  AppRole.ADMIN,
  AppRole.SUPERADMIN,
];

/** Same roles as `src/app/(cyberize)/mission-control/layout.tsx`. */
export const MISSION_CONTROL_ROLES: readonly AppRole[] = [
  AppRole.ADMIN,
  AppRole.SUPERADMIN,
];

export type CallerResult =
  | { ok: true; userId: string; role: AppRole }
  | { ok: false; response: NextResponse };

const deny = (status: 401 | 403, error: string): CallerResult => ({
  ok: false,
  response: NextResponse.json({ error }, { status }),
});

export async function requireCaller(
  allowed: readonly AppRole[],
): Promise<CallerResult> {
  let userId: string | null = null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    userId = !error && data?.user?.id ? data.user.id : null;
  } catch {
    userId = null;
  }
  if (!userId) return deny(401, 'Not signed in');

  const role = await getUserRole(userId);
  if (!role || !allowed.includes(role)) {
    return deny(403, 'Your account is not allowed to use this endpoint');
  }
  return { ok: true, userId, role };
}

/**
 * A claimed `user_id` from the request body may only repeat the verified id.
 * Absent/empty is fine (the server fills it in); anything else is 403.
 */
export function rejectForeignUserId(
  claimed: unknown,
  verifiedUserId: string,
): NextResponse | null {
  if (claimed === undefined || claimed === null || claimed === '') return null;
  if (claimed === verifiedUserId) return null;
  return NextResponse.json(
    { error: 'user_id does not match the signed-in user' },
    { status: 403 },
  );
}

/** ADK session ids we issue or have seen: `session-<ms>` and UUIDs. */
const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID_RE.test(value);
}
