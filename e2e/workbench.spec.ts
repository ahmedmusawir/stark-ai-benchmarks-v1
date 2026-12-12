import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
const base = '/demo/workbench';
const key = 'stark-workbench-v1:demo:offline-demo';
const architect = 'web_architect_agent';
async function create(page: Page, name: string) {
  await page.getByRole('button', { name: 'New project', exact: true }).first().click();
  await page.getByLabel('Project name', { exact: true }).fill(name);
  await page.getByLabel('Short description', { exact: true }).fill(`${name} project description`);
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByLabel('Switch project')).toHaveValue(/[a-f0-9-]{36}/);
}
async function snapshot(page: Page) { return page.evaluate(k => JSON.parse(localStorage.getItem(k)!), key); }
function panel(page: Page) { return page.locator('.wb-project-information:visible'); }
async function openPanel(page: Page) { if (!await page.locator('.wb-right-rail').isVisible()) await page.getByRole('button', { name: 'Open project panel', exact: true }).click(); }

test('revised journey: workforce, direct conversation, records, settings, persistence and no live traffic', async ({ page }) => {
  const api: string[] = []; const errors: string[] = [];
  page.on('request', r => { if (/\/api\/agent|supabase|\/auth\//.test(r.url())) api.push(r.url()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base); await expect(page.getByText('Your next website starts here.')).toBeVisible(); await create(page, 'Northline'); const urlA = page.url();
  await expect(page.locator('.wb-agent-strip')).toHaveCount(0);
  await expect(page.locator('.wb-left-rail').getByRole('button', { name: 'Overview' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Help me plan the next step' }).click(); await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Simulated turn finished. No work was executed.')).toBeVisible(); const idA = (await snapshot(page)).projects[0].threads[architect].id;
  const stages = { Build: ['Architect', 'Engineer'], Verify: ['Architect', 'QA', 'Engineer'], Deploy: ['Architect', 'DevOps', 'QA'], Prepare: ['Architect', 'Designer'] };
  for (const [stage, agents] of Object.entries(stages)) {
    await page.getByRole('navigation', { name: 'Workflow stages' }).getByRole('button', { name: stage }).click();
    await expect(page.getByRole('navigation', { name: 'Stage workforce' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Stage workforce' }).getByRole('button')).toHaveText(agents);
    await expect(page.getByRole('navigation', { name: 'Stage workforce' }).getByRole('button', { name: 'Architect', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  expect((await snapshot(page)).projects[0].threads[architect].id).toBe(idA);
  for (const name of ['Web Architect', 'Web Designer', 'Web Developer', 'Web QA Lead', 'Web DevOps', 'Designer Contest']) {
    await page.getByRole('button', { name: 'All agents', exact: true }).click(); await page.getByRole('dialog').getByRole('button', { name: new RegExp(name) }).click();
    await expect(page.getByRole('textbox', { name: `Message ${name}`, exact: true })).toBeVisible();
  }
  await page.getByRole('navigation', { name: 'Stage workforce' }).getByRole('button', { name: 'Architect', exact: true }).click();
  await panel(page).getByLabel('Project shared instructions', { exact: true }).fill('A shared instructions');
  await panel(page).getByLabel('Project shared context', { exact: true }).fill('A shared context');
  await page.getByRole('button', { name: 'Agent settings', exact: true }).click();
  await page.getByLabel('Agent instructions', { exact: true }).fill('A architect instructions'); await page.keyboard.press('Escape');
  await panel(page).getByRole('button', { name: 'Edit project', exact: true }).click(); await page.getByLabel('Project name', { exact: true }).fill('Northline revised'); await page.getByRole('button', { name: 'Save details' }).click();
  await panel(page).getByRole('button', { name: 'Add record', exact: true }).click(); await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill('Design reference'); await page.getByRole('dialog').getByLabel('Description or text').fill('A-only reference'); await page.getByRole('dialog').getByRole('button', { name: 'Save record' }).click();
  await panel(page).getByRole('button', { name: 'Edit Design reference' }).click(); await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill('Edited reference'); await page.getByRole('dialog').getByRole('button', { name: 'Save record' }).click();
  await panel(page).getByRole('button', { name: 'Project settings', exact: true }).click(); await page.getByLabel('Infrastructure notes', { exact: true }).fill('Existing notes preserved'); await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: 'Message Web Architect', exact: true }).fill('A unsent draft'); await page.reload();
  await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('A unsent draft'); await expect(panel(page).getByText('A-only reference')).toBeVisible();
  await expect(page.getByText('Simulated turn finished. No work was executed.')).toBeVisible();
  await page.getByRole('link', { name: 'All projects', exact: true }).click(); await create(page, 'Fieldnotes');
  await expect(panel(page).getByLabel('Project shared instructions', { exact: true })).toHaveValue(''); await expect(page.locator('.wb-message')).toHaveCount(0);
  await page.getByRole('link', { name: 'All projects', exact: true }).click(); await page.getByLabel('Search projects').fill('Northline revised'); await expect(page.locator('.wb-project-card')).toHaveCount(1); await page.getByRole('link', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(urlA); await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('A unsent draft');
  expect(api).toEqual([]); expect(errors).toEqual([]);
});

test('late A response cannot contaminate B after header project switch', async ({ page }) => {
  await page.goto(base); await create(page, 'A'); const aURL = page.url(); await page.getByRole('link', { name: 'All projects', exact: true }).click(); await create(page, 'B'); const bId = (await snapshot(page)).projects.find((p: { name: string }) => p.name === 'B').id;
  await page.goto(aURL); await page.getByRole('textbox', { name: 'Message Web Architect', exact: true }).fill('A delayed prompt'); await page.getByRole('button', { name: 'Send', exact: true }).click(); await page.getByLabel('Switch project').selectOption(bId);
  await expect.poll(async () => (await snapshot(page)).projects.find((p: {name: string}) => p.name === 'A').threads[architect].status).toBe('completed');
  await expect(page.locator('.wb-message')).toHaveCount(0); await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('');
});

test('unknown ID and unreadable saved state remain safe', async ({ page }) => {
  await page.goto(`${base}/not-a-project`); await expect(page.getByText('This project isn’t on this device.')).toBeVisible(); await page.evaluate(k => localStorage.setItem(k, '{broken'), key); await page.reload();
  await expect(page.locator('.wb-state[role="alert"]')).toContainText('has not been overwritten'); expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe('{broken');
});
for (const width of [375, 900, 1440]) test(`revised drawers, keyboard and layout at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 }); await page.goto(base); await create(page, `Viewport ${width}`);
  if (width < 1024) {
    const trigger = page.getByRole('button', { name: 'Open agent navigation' }); await trigger.click(); await page.getByRole('dialog').getByRole('button', { name: 'Designer', exact: true }).click(); await expect(trigger).toBeFocused();
    await trigger.click(); await page.getByRole('dialog').getByRole('button', { name: 'All agents' }).click(); await page.getByRole('dialog', { name: 'All agents', exact: true }).getByRole('button', { name: /Designer Contest/ }).click(); await expect(trigger).toBeFocused();
    await trigger.click(); await page.getByRole('dialog').getByRole('button', { name: 'Architect', exact: true }).click(); await trigger.click(); await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  } else {
    await page.getByRole('button', { name: 'Collapse agent navigation' }).click(); await expect(page.locator('.wb-left-rail')).toHaveCount(0); await page.getByRole('button', { name: 'Expand agent navigation' }).click();
  }
  if (width < 1200) {
    const trigger = page.getByRole('button', { name: 'Open project panel' }); await trigger.click();
    for (let i = 0; i < 25; i++) await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
    await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  } else {
    await page.getByRole('button', { name: 'Collapse project panel' }).click(); await expect(page.locator('.wb-right-rail')).toHaveCount(0); await page.getByRole('button', { name: 'Expand project panel' }).click();
  }
  await expect(page.getByRole('link', { name: 'All projects', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.evaluate(() => document.documentElement.classList.add('dark')); await expect(page.locator('.wb-chat-empty h2')).toHaveCSS('color', 'rgb(24, 46, 64)');
  fs.mkdirSync('/tmp/stark-v3-revision-screenshots', { recursive: true }); await page.screenshot({ path: `/tmp/stark-v3-revision-screenshots/workspace-${width}.png`, fullPage: true });
  await openPanel(page); await panel(page).getByRole('button', { name: 'Project settings', exact: true }).click(); await page.getByLabel('Selected environment').selectOption('Staging'); await page.getByLabel('Database name', { exact: true }).fill('viewport-db'); await page.getByRole('button', { name: 'Save environment details' }).click();
  await page.getByRole('dialog', { name: 'Project settings', exact: true }).evaluate(el => { el.scrollTop = 0; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); await page.screenshot({ path: `/tmp/stark-v3-revision-screenshots/settings-${width}.png`, fullPage: true });
  await page.keyboard.press('Escape'); await expect(panel(page).getByRole('button', { name: 'Project settings', exact: true })).toBeFocused();
  await panel(page).locator('summary').filter({ hasText: /^Overview$/ }).click(); await panel(page).locator('summary').filter({ hasText: /^Context$/ }).click();
  await panel(page).getByLabel('Select project files').setInputFiles({ name: 'project-brief.txt', mimeType: 'text/plain', buffer: Buffer.from('Locally collected project brief; not delivered to an agent.') });
  await expect(panel(page).getByRole('button', { name: 'Download project-brief.txt', exact: true })).toBeVisible();
  await page.screenshot({ path: `/tmp/stark-v3-revision-screenshots/project-panel-${width}.png`, fullPage: true });
});

test('old saved view and uncertain run reload enter conversation without resend or data loss', async ({ page }) => {
  await page.goto(base); await create(page, 'Recovery'); await page.getByRole('textbox', { name: 'Message Web Architect', exact: true }).fill('Unsent recovery draft');
  await page.evaluate(({ key, architect }) => { const data = JSON.parse(localStorage.getItem(key)!); const p = data.projects[0]; p.threads[architect].status = 'pending'; p.view = 'Infrastructure'; p.infrastructure = 'Old infrastructure'; delete p.environments; localStorage.setItem(key, JSON.stringify(data)); }, { key, architect });
  await page.reload(); await expect(page.getByText('Review before continuing', { exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled(); await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Unsent recovery draft');
  await panel(page).getByRole('button', { name: 'Project settings', exact: true }).click(); await expect(page.getByLabel('Infrastructure notes', { exact: true })).toHaveValue('Old infrastructure'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'I checked outputs; allow a new message' }).click(); expect((await snapshot(page)).projects[0].threads[architect].messages).toEqual([]);
});

test('safe records, removal and explicit demo example opt-in', async ({ page }) => {
  await page.goto(base); await expect(page.locator('.wb-project-card')).toHaveCount(0); await page.getByRole('button', { name: 'Load demo examples' }).click(); await expect(page.locator('.wb-project-card')).toHaveCount(2); await page.getByRole('link', { name: 'Northline Studio · demo', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Add record', exact: true }).click(); await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill('Temporary reference'); await page.getByRole('dialog').getByLabel('Reference URL (optional)').fill('javascript:alert(1)'); await page.getByRole('dialog').getByRole('button', { name: 'Save record' }).click(); expect((await snapshot(page)).projects[0].records).toEqual([]);
  await page.getByRole('dialog').getByLabel('Reference URL (optional)').fill('https://example.com/reference'); await page.getByRole('dialog').getByRole('button', { name: 'Save record' }).click(); await expect(panel(page).getByRole('link', { name: 'https://example.com/reference' })).toHaveAttribute('rel', 'noopener noreferrer'); await panel(page).getByRole('button', { name: 'Remove Temporary reference' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Remove record', exact: true }).click(); await expect(panel(page).getByText('No reference records yet. Add a brief or a useful link.')).toBeVisible();
});
