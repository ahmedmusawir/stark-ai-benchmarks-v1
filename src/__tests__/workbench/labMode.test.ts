import { hermesPath, workbenchAccess } from '@/config/workbenchAccess';


const original = process.env;
const local = new Headers({ host: 'localhost:3000', origin: 'http://localhost:3000' });
beforeEach(() => {
  process.env = {
    ...original, NODE_ENV: 'development', STARK_LAB_MODE: 'true',
    PORT: '3000', __NEXT_PRIVATE_ORIGIN: 'http://127.0.0.1:3000',
  };
});
afterEach(() => { process.env = original; });

test('lab operator is stable across workspace pages, aliases and the Hermes API', () => {
  const identity = workbenchAccess('/chat', local);
  expect(identity).toEqual({ mode: 'lab', userId: expect.stringMatching(/^[a-f\d-]{36}$/) });
  for (const path of ['/', '/chat/a', '/projects/a', hermesPath]) {
    expect(workbenchAccess(path, local)).toEqual(identity);
  }
  const alternate = new Headers({ host: '127.0.0.1:3000', 'x-user-id': 'other' });
  expect(workbenchAccess(hermesPath, alternate)).toEqual(identity);
});

test('administration, instructions, ADK, auth actions and unlisted routes receive no operator', () => {
  for (const path of ['/api/auth/login', '/admin-portal', '/superadmin-portal', '/mission-control',
    '/api/agent/instructions', '/api/agent/run', '/api/agent/history', '/api/agent/hermes/extra', '/chatty']) {
    expect(workbenchAccess(path, local)).toEqual({ mode: 'denied' });
  }
});

test('foreign host, port, origin and cross-site API requests are denied', () => {
  for (const [name, value] of [['host', 'example.org:3000'], ['host', 'localhost:3001'],
    ['origin', 'https://example.org'], ['origin', 'null'], ['sec-fetch-site', 'cross-site']]) {
    const headers = new Headers(local);
    headers.set(name, value);
    expect(workbenchAccess(hermesPath, headers)).toEqual({ mode: 'denied' });
  }
});

test('an absent or disabled switch always selects normal authentication', () => {
  delete process.env.STARK_LAB_MODE;
  expect(workbenchAccess('/chat', local)).toEqual({ mode: 'normal' });
  process.env.STARK_LAB_MODE = 'false';
  expect(workbenchAccess(hermesPath, local)).toEqual({ mode: 'normal' });
});

test('production and unverified binds cannot provide a lab identity', () => {
  for (const origin of ['', 'http://localhost:3000', 'http://0.0.0.0:3000', 'http://192.168.0.9:3000']) {
    process.env.__NEXT_PRIVATE_ORIGIN = origin;
    expect(() => workbenchAccess(hermesPath, local)).toThrow(/loopback/);
  }
  process.env = { ...process.env, NODE_ENV: 'production', __NEXT_PRIVATE_ORIGIN: 'http://127.0.0.1:3000' };
  expect(() => workbenchAccess('/chat', local)).toThrow(/development/);
});
