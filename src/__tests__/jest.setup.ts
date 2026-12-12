process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'publishable-key';
process.env.SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || 'service-role-key';
process.env.NEXT_PUBLIC_SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

// Next.js provides this build-time import marker outside Jest.
jest.mock('server-only', () => ({}), { virtual: true });

jest.mock('next/navigation', () => ({
  redirect: jest.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  useRouter: jest.fn(() => ({
    push: jest.fn(),
    replace: jest.fn(),
    refresh: jest.fn(),
  })),
  usePathname: jest.fn(() => '/'),
}));

jest.mock('next/cache', () => ({
  revalidatePath: jest.fn(),
}));

// jsdom doesn't implement Element.scrollIntoView — polyfill as a no-op for tests.
// Production browsers have this natively.
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function () {};
}

// The ADK connector's transport (node:http, no hidden 300s cap) is swapped for
// a shim that delegates to global.fetch, so route/connector tests keep mocking
// fetch. The real transport is exercised in api/longWaitFetch.test.ts via
// jest.requireActual.
jest.mock('@/app/api/agent/_lib/longWaitFetch', () => ({
  longWaitFetch: (url: string, init?: RequestInit) => global.fetch(url, init),
}));
