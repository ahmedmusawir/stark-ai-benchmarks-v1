/**
 * Shared state for the Supabase auth mocks used by the /api/agent/* route
 * suites. Each suite declares its own jest.mock factories (they are hoisted
 * per file) that read from this object, then calls `signInAs` in beforeEach.
 */
export const authState: {
  userId: string | null;
  role: string | null;
  getUserError: boolean;
} = { userId: 'u-1', role: 'member', getUserError: false };

export function signInAs(userId: string | null, role: string | null = 'member') {
  authState.userId = userId;
  authState.role = role;
  authState.getUserError = false;
}

export async function fakeCreateClient() {
  return {
    auth: {
      getUser: async () =>
        authState.getUserError
          ? { data: { user: null }, error: { message: 'invalid JWT' } }
          : authState.userId
            ? { data: { user: { id: authState.userId } }, error: null }
            : { data: { user: null }, error: { message: 'Auth session missing!' } },
    },
  };
}

export async function fakeGetUserRole(userId: string) {
  return userId && userId === authState.userId ? authState.role : null;
}
