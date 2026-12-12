import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { liveHarness, type HeldRequest } from './support/liveHarness';
const agent = 'web_architect_agent'; const key = 'stark-workbench-v1:live:qa-account-a';
let held: { run: HeldRequest[]; history: HeldRequest[] } | undefined;
test.beforeEach(() => { held = undefined; });
test.afterEach(async () => { for (const request of [...(held?.run ?? []), ...(held?.history ?? [])]) await request.reply({ error: 'Test cleanup' }, 503); });
async function projects(page: Page) { return page.evaluate(k => JSON.parse(localStorage.getItem(k)!).projects, key); }
async function ready(page: Page) { await expect(page.getByLabel('Switch project')).toHaveValue(/[a-f0-9-]{36}/); }
const composer = (page: Page) => page.getByRole('textbox', { name: 'Message Web Architect', exact: true });

test('rendered live controller: delayed A send stays owned while B is active', async ({ page }) => {
  test.setTimeout(90_000); held = await liveHarness(page); await ready(page); const [a, b] = await projects(page);
  await page.getByLabel('Project shared instructions', { exact: true }).fill('Do not transmit local instructions');
  await page.getByLabel('Model preference').selectOption('pref-astra-6');
  await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect.poll(() => held!.run.length).toBe(1);
  expect(held.run[0].body).toEqual({ agent_name: agent, user_id: 'qa-account-a', session_id: a.threads[agent].id, message: 'Alpha draft' });
  expect((await projects(page))[0].threads[agent]).toMatchObject({ id: a.threads[agent].id, status: 'pending', messages: [] });
  await page.getByLabel('Switch project').selectOption(b.id); await expect(composer(page)).toHaveValue('Beta draft');
  await expect(page.getByLabel('Model preference')).toHaveValue(''); await expect(page.getByLabel('Project shared instructions', { exact: true })).toHaveValue('');
  await held.run[0].reply({ session_id: a.threads[agent].id, response: 'Controlled A response' });
  await expect.poll(async () => (await projects(page))[0].threads[agent].status).toBe('completed');
  await expect(page.locator('.wb-message')).toHaveCount(0); await expect(composer(page)).toHaveValue('Beta draft');
  await page.getByLabel('Switch project').selectOption(a.id); await expect(page.locator('.wb-message-assistant')).toHaveText(/Controlled A response/);
  await expect(page.getByLabel('Model preference')).toHaveValue('pref-astra-6'); expect(held.run.length).toBe(1);
});

test('rendered delayed history cannot replace B or a newer A exchange', async ({ page }) => {
  held = await liveHarness(page, { history: true }); await ready(page); const [a, b] = await projects(page);
  await expect.poll(() => held!.history.length).toBe(1); expect(held.history[0].body.session_id).toBe(a.threads[agent].id);
  await page.getByLabel('Switch project').selectOption(b.id); await expect.poll(() => held!.history.length).toBe(2);
  await held.history[1].reply({ history: [{ role: 'assistant', content: 'B owned history' }] }); await expect(page.locator('.wb-message-assistant')).toContainText('B owned history');
  await held.history[0].reply({ history: [{ role: 'assistant', content: 'A owned history' }] });
  await expect(page.locator('.wb-message-assistant')).toContainText('B owned history'); await expect(composer(page)).toHaveValue('Beta draft');
  await page.getByLabel('Switch project').selectOption(a.id); await expect(page.locator('.wb-message-assistant')).toContainText('A owned history');
  await page.getByRole('button', { name: 'Refresh history', exact: true }).click(); await expect.poll(() => held!.history.length).toBe(3);
  await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect.poll(() => held!.run.length).toBe(1);
  await held.run[0].reply({ session_id: a.threads[agent].id, response: 'Newer A response' }); await expect(page.locator('.wb-message-assistant').last()).toContainText('Newer A response');
  await held.history[2].reply({ history: [{ role: 'assistant', content: 'STALE history must not render' }] });
  await expect(page.getByText('STALE history must not render')).toHaveCount(0); await expect(page.locator('.wb-message-assistant').last()).toContainText('Newer A response');
  fs.mkdirSync('/tmp/stark-v3-final-screenshots', { recursive: true }); await page.screenshot({ path: '/tmp/stark-v3-final-screenshots/controlled-history-race.png', fullPage: true });
});

test('uncertain live reload refreshes only owned history, without resending', async ({ page }) => {
  held = await liveHarness(page); await ready(page); const [a] = await projects(page);
  await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect.poll(() => held!.run.length).toBe(1);
  await composer(page).fill('Preserve next draft'); await page.reload(); await ready(page);
  await expect.poll(() => held!.history.length).toBe(1); expect(held.history[0].body.session_id).toBe(a.threads[agent].id);
  await held.history[0].reply({ history: [{ role: 'user', content: 'Alpha draft' }] });
  await expect(page.getByText('Review before continuing', { exact: true })).toBeVisible(); await expect(composer(page)).toHaveValue('Preserve next draft');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Refresh history', exact: true })).toBeEnabled(); expect(held.run.length).toBe(1);
  expect((await projects(page))[0].threads[agent]).toMatchObject({ id: a.threads[agent].id, status: 'uncertain', messages: [] });
});

for (const scenario of ['timeout', 'failure', 'input-required', 'foreign-id'] as const) test(`rendered live ${scenario} is honest and never retries or falls back to demo`, async ({ page }) => {
  held = await liveHarness(page); await ready(page); const [a] = await projects(page);
  await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect.poll(() => held!.run.length).toBe(1);
  if (scenario === 'timeout') await held.run[0].reply({ error: 'Controlled upstream wait expired' }, 504);
  else if (scenario === 'failure') await held.run[0].reply({ error: 'Controlled unavailable backend' }, 503);
  else await held.run[0].reply({ session_id: scenario === 'foreign-id' ? 'unmapped-server-id' : a.threads[agent].id, response: 'Choose the next requirement.', agent_state: 'input_required' });
  const status = scenario === 'timeout' ? 'timed_out' : scenario === 'failure' ? 'failed' : scenario === 'foreign-id' ? 'uncertain' : 'input_required';
  await expect.poll(async () => (await projects(page))[0].threads[agent].status).toBe(status);
  if (scenario === 'input-required') await expect(page.getByText('The agent needs your input. Answer its question to continue.')).toBeVisible();
  if (scenario === 'foreign-id') { await expect(page.getByText(/unexpected conversation ID/)).toBeVisible(); await expect(page.locator('.wb-message-assistant')).toHaveCount(0); }
  if (scenario === 'timeout') await expect(page.getByText(/Timed out waiting — completion is unverified/)).toBeVisible();
  if (scenario === 'failure') await expect(page.getByText(/The live request failed/)).toBeVisible();
  expect((await projects(page))[0].threads[agent].id).toBe(a.threads[agent].id);
  await expect(page.getByText('Simulated turn finished. No work was executed.')).toHaveCount(0); expect(held.run.length).toBe(1);
});

test('rendered account/mode changes hide previous data and discard its late response', async ({ page }) => {
  held = await liveHarness(page); await ready(page); const [a] = await projects(page);
  await page.getByLabel('Model preference').selectOption('pref-sol-6-2');
  await page.getByLabel('Project shared context', { exact: true }).fill('Account A context');
  await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect.poll(() => held!.run.length).toBe(1);
  await page.evaluate(() => (window as any).__qa.emitAccount('qa-account-b')); await expect(page.getByText('Your previous workspace has been hidden.')).toBeVisible(); await expect(page.getByLabel('Switch project')).toHaveCount(0);
  await page.evaluate(() => (window as any).__qa.switchScope('qa-account-b', 'live')); await ready(page);
  await expect(page.getByLabel('Switch project').locator('option:checked')).toHaveText('qa-account-b Alpha'); await expect(page.getByLabel('Model preference')).toHaveValue('');
  await expect(page.getByLabel('Project shared context', { exact: true })).toHaveValue('');
  await held.run[0].reply({ session_id: a.threads[agent].id, response: 'LATE ACCOUNT A RESPONSE' }); await expect(page.locator('.wb-message')).toHaveCount(0);
  await page.evaluate(() => (window as any).__qa.switchScope('offline-demo', 'demo')); await ready(page);
  await expect(page.getByText('Offline demo · simulated', { exact: true })).toBeVisible(); await expect(page.getByLabel('Model preference')).toHaveValue('');
  await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect(page.getByText('Simulated turn finished. No work was executed.')).toBeVisible(); expect(held.run.length).toBe(1);
  expect((await projects(page))[0].threads[agent].status).toBe('pending'); // Disposed scope cannot adopt its late result.
  await page.evaluate(() => (window as any).__qa.switchScope('qa-account-a', 'live')); await ready(page);
  await expect(page.getByLabel('Model preference')).toHaveValue('pref-sol-6-2');
  await expect(page.getByLabel('Project shared context', { exact: true })).toHaveValue('Account A context');
  await expect.poll(() => held!.history.length).toBe(1); await held.history[0].reply({ history: [] });
  await expect(page.getByText('Review before continuing', { exact: true })).toBeVisible(); expect(held.run.length).toBe(1);
});
