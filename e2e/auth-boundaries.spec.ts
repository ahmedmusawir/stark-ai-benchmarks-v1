import { test, expect } from '@playwright/test';
// Opt in only on a server with Supabase client configuration (test placeholders
// are sufficient for signed-out requests). Never supplies a session or credentials.
test('AC9/12 signed-out live routes and APIs stay protected; original demo survives', async ({ request }) => {
  test.skip(process.env.WORKBENCH_AUTH_SMOKE !== '1', 'Requires a locally configured Supabase client; no real account is needed.');
  for (const path of ['/chat', '/chat/not-a-project']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307); expect(response.headers().location).toContain('/auth');
  }
  for (const [path, target] of [['/projects', '/chat'], ['/projects/not-a-project', '/chat/not-a-project']]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307); expect(response.headers().location).toBe(target);
  }
  for (const path of ['/api/agent/run', '/api/agent/history']) {
    const response = await request.post(path, { data: { agent_name: 'web_architect_agent', user_id: 'unverified', session_id: 'session-test', message: 'Must not execute' } });
    expect(response.status()).toBe(401);
  }
  expect((await request.get('/api/agent/instructions?agent=web_architect_agent')).status()).toBe(401);
  expect((await request.put('/api/agent/instructions', { data: { agent_name: 'web_architect_agent', content: 'Must not write' } })).status()).toBe(401);
  expect((await request.get('/demo')).status()).toBe(200);
  expect((await request.get('/demo/workbench')).status()).toBe(200);
});
