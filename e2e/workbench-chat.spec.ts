import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import config from '../config/model-preferences.json';
const base = '/demo/workbench'; const key = 'stark-workbench-v1:demo:offline-demo'; const architect = 'web_architect_agent';
const code = 'const greeting = "Hello, Tony";\nconsole.log(greeting);';
const longCode = 'const reference = "' + 'long-code-reference/'.repeat(35) + '";';
const response = `## Illustrative component\n\n**Simulated sample** — no code was executed. Use \`greeting\` below.\n\n- Review the brief.\n- Record the next step.\n\n| Item | State |\n| --- | --- |\n| Example | Local only |\n\n[Reference](https://example.com)\n\n\`\`\`typescript\n${code}\n\`\`\`\n\n\`\`\`\n${longCode}\n\`\`\`\n\nThe sample is ready to review.`;
async function create(page: Page, name: string) {
  await page.getByRole('button', { name: 'New project', exact: true }).first().click(); await page.getByLabel('Project name', { exact: true }).fill(name); await page.getByLabel('Short description', { exact: true }).fill(`${name} description`); await page.getByRole('button', { name: 'Create project', exact: true }).click(); await expect(page.getByLabel('Switch project')).toHaveValue(/[a-f0-9-]{36}/);
}
async function seed(page: Page) {
  await page.goto(base); await create(page, 'Chat A'); const urlA = page.url(); await page.getByRole('link', { name: 'All projects', exact: true }).click(); await create(page, 'Chat B');
  const ids = await page.evaluate(({ key, architect, response }) => {
    const data = JSON.parse(localStorage.getItem(key)!); const a = data.projects.find((p: { name: string }) => p.name === 'Chat A'); const b = data.projects.find((p: { name: string }) => p.name === 'Chat B');
    a.threads[architect] = { id: crypto.randomUUID(), submitted: true, draft: 'Keep A draft', messages: [{ role: 'user', content: 'Show an illustrative component.' }, { role: 'assistant', content: response }], status: 'completed', error: '', historyLoaded: true, historyLoading: false };
    b.threads[architect] = { id: crypto.randomUUID(), submitted: false, draft: 'Keep B draft', messages: [], status: 'idle', error: '', historyLoaded: true, historyLoading: false };
    localStorage.setItem(key, JSON.stringify(data)); return { a: a.id, b: b.id };
  }, { key, architect, response });
  await page.goto(urlA); return { ...ids, urlA };
}
const assistant = (page: Page) => page.locator('.wb-message-assistant').first();
async function workforce(page: Page) {
  if (!await page.locator('.wb-left-rail').isVisible()) { await page.getByRole('button', { name: 'Open agent navigation' }).click(); return page.getByRole('dialog', { name: 'Workspace agents', exact: true }); }
  return page.locator('.wb-left-rail');
}

test('shared Markdown renderer: exact code/response copies, headings/lists/tables/links and honest clipboard failure', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); await seed(page);
  await expect(assistant(page).getByRole('heading', { name: 'Illustrative component' })).toBeVisible(); await expect(assistant(page).getByRole('table')).toBeVisible(); await expect(assistant(page).locator('ul li')).toHaveCount(2);
  await expect(assistant(page).getByRole('link', { name: 'Reference' })).toHaveAttribute('rel', 'noopener noreferrer');
  await assistant(page).locator('.chat-code-block').nth(0).getByRole('button', { name: 'Copy code', exact: true }).click(); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await assistant(page).locator('.chat-code-block').nth(1).getByRole('button', { name: 'Copy code', exact: true }).click(); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(longCode);
  await assistant(page).getByRole('button', { name: 'Copy response', exact: true }).click(); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(response);
  await page.locator('.wb-message-user').getByRole('button', { name: 'Copy message', exact: true }).click(); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Show an illustrative component.');
  await page.reload(); await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
  await assistant(page).getByRole('button', { name: 'Copy response', exact: true }).click(); await expect(assistant(page).getByLabel('Copy response selectable text')).toHaveValue(response); await expect(assistant(page).getByRole('status')).toContainText('Copy unavailable');
});

test('copy completion and explicit regenerate stay with originating project; edit is a new draft', async ({ page }) => {
  const ids = await seed(page);
  await page.evaluate(() => { (window as any).__copied = ''; navigator.clipboard.writeText = text => { (window as any).__copied = text; return new Promise<void>(resolve => { (window as any).__finishCopy = resolve; }); }; });
  await assistant(page).getByRole('button', { name: 'Copy response', exact: true }).click(); await page.getByLabel('Switch project').selectOption(ids.b); await page.evaluate(() => (window as any).__finishCopy());
  await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Keep B draft'); await expect(page.getByRole('button', { name: 'Copied', exact: true })).toHaveCount(0); expect(await page.evaluate(() => (window as any).__copied)).toBe(response);
  await page.getByLabel('Switch project').selectOption(ids.a); await assistant(page).getByRole('button', { name: 'Regenerate response' }).click(); await expect(page.getByRole('dialog')).toContainText('Previous replies are kept');
  await page.keyboard.press('Escape'); await expect(assistant(page).getByRole('button', { name: 'Regenerate response' })).toBeFocused(); await expect(page.locator('.wb-message')).toHaveCount(2);
  await assistant(page).getByRole('button', { name: 'Regenerate response' }).click(); await page.getByRole('button', { name: 'Send prompt again' }).click(); await page.getByLabel('Switch project').selectOption(ids.b);
  await expect.poll(() => page.evaluate(({ key, a, architect }) => JSON.parse(localStorage.getItem(key)!).projects.find((p: { id: string }) => p.id === a).threads[architect].messages.length, { key, a: ids.a, architect })).toBe(4);
  await expect(page.locator('.wb-message')).toHaveCount(0); await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Keep B draft');
  await page.getByLabel('Switch project').selectOption(ids.a); await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Keep A draft');
  await page.locator('.wb-message-user').first().getByRole('button', { name: 'Edit as new message' }).click(); await page.getByLabel('Edited message draft').fill('Edited original prompt'); await page.getByRole('button', { name: 'Use edited draft' }).click();
  await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toBeFocused(); await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Edited original prompt'); await expect(page.locator('.wb-message')).toHaveCount(4);
});

test('timed-out run exposes recovery instead of regeneration or automatic resend', async ({ page }) => {
  await seed(page); await page.evaluate(({ key, architect }) => { const data = JSON.parse(localStorage.getItem(key)!); data.projects[0].threads[architect].status = 'timed_out'; localStorage.setItem(key, JSON.stringify(data)); }, { key, architect }); await page.reload();
  await expect(page.getByRole('button', { name: 'Regenerate response' })).toHaveCount(0); await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled(); await expect(page.getByText('Review before continuing', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'I checked outputs; allow a new message' }).click(); await expect(page.locator('.wb-message')).toHaveCount(2); await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
});

test('composer files use the same IndexedDB collection and synchronize both directions without agent traffic', async ({ page }) => {
  const calls: string[] = []; page.on('request', r => { if (/\/api\/agent|supabase/.test(r.url())) calls.push(r.url()); }); const ids = await seed(page);
  await page.getByRole('button', { name: 'Add or manage local files' }).click(); const dialog = page.getByRole('dialog', { name: 'Project-local files', exact: true }); await expect(dialog).toContainText('Saved locally; not sent to agent.');
  await dialog.getByLabel('Select project files').setInputFiles({ name: 'composer-note.txt', mimeType: 'text/plain', buffer: Buffer.from('Local, not attached') }); await expect(dialog.getByRole('button', { name: 'Download composer-note.txt' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: 'Add or manage local files' })).toBeFocused(); const right = page.locator('.wb-right-rail'); await expect(right.getByRole('button', { name: 'Download composer-note.txt' })).toBeVisible();
  await right.getByRole('button', { name: 'Remove file composer-note.txt' }).click(); await expect(right.getByRole('button', { name: 'Download composer-note.txt' })).toHaveCount(0); await page.getByRole('button', { name: 'Add or manage local files' }).click(); await expect(dialog.getByRole('button', { name: 'Download composer-note.txt' })).toHaveCount(0); await page.keyboard.press('Escape');
  await page.getByLabel('Switch project').selectOption(ids.b); await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Keep B draft'); await page.getByRole('button', { name: 'Add or manage local files' }).click(); await expect(dialog.getByText(/No files yet/)).toBeVisible(); expect(calls).toEqual([]);
});

test('model catalog, per-agent/project reload and unavailable legacy preference handling', async ({ page }) => {
  const ids = await seed(page); const left = await workforce(page); const select = left.getByLabel('Model preference', { exact: true });
  await expect(select.locator('option')).toHaveText(['Runtime default', ...config.models.filter(m => m.enabled).map(m => m.label)]);
  await select.selectOption('pref-astra-6'); await left.getByRole('navigation', { name: 'Stage workforce' }).getByRole('button', { name: 'Designer', exact: true }).click(); await expect(select).toHaveValue(''); await select.selectOption('pref-fable-5-2');
  await page.getByRole('navigation', { name: 'Workflow stages' }).getByRole('button', { name: 'Build' }).click(); await expect(select).toHaveValue('pref-astra-6'); await page.reload(); await expect(select).toHaveValue('pref-astra-6');
  await page.getByLabel('Switch project').selectOption(ids.b); await expect(select).toHaveValue(''); await page.getByLabel('Switch project').selectOption(ids.a); await expect(select).toHaveValue('pref-astra-6');
  await page.evaluate(({ key, architect }) => { const data = JSON.parse(localStorage.getItem(key)!); data.projects[0].agentSettings[architect].model = 'old-unavailable-model'; localStorage.setItem(key, JSON.stringify(data)); }, { key, architect }); await page.reload(); await expect(select).toHaveValue('old-unavailable-model'); await expect(select.locator('option:checked')).toHaveText('Unavailable preference: old-unavailable-model');
  expect(await page.evaluate(({ key, architect }) => JSON.parse(localStorage.getItem(key)!).projects[0].agentSettings[architect].model, { key, architect })).toBe('old-unavailable-model'); await select.selectOption(''); await page.reload(); await expect(select).toHaveValue('');
});

for (const width of [375, 900, 1440]) test(`code actions and model selector keyboard/layout at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 }); await seed(page); const left = await workforce(page); await left.getByLabel('Model preference', { exact: true }).selectOption('pref-sol-6-2');
  const selector = left.getByLabel('Model preference', { exact: true }); await selector.focus(); await page.keyboard.press('ArrowUp'); await expect(selector).toHaveValue('pref-astra-6'); await page.keyboard.press('ArrowDown'); await expect(selector).toHaveValue('pref-sol-6-2');
  fs.mkdirSync('/tmp/stark-v3-chat-screenshots', { recursive: true }); await page.screenshot({ path: `/tmp/stark-v3-chat-screenshots/model-selector-${width}.png`, fullPage: true });
  if (width < 1024) { await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: 'Open agent navigation' })).toBeFocused(); }
  const codeBlock = assistant(page).getByRole('region', { name: 'Plain text code', exact: true }); await codeBlock.scrollIntoViewIfNeeded(); await codeBlock.focus(); await expect(codeBlock).toBeFocused();
  expect(await codeBlock.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `/tmp/stark-v3-chat-screenshots/code-actions-${width}.png`, fullPage: true });
  await assistant(page).getByRole('button', { name: 'Regenerate response' }).focus(); await page.keyboard.press('Enter'); await expect(page.getByRole('dialog', { name: 'Regenerate as a new turn' })).toBeVisible(); await page.keyboard.press('Escape'); await expect(assistant(page).getByRole('button', { name: 'Regenerate response' })).toBeFocused();
});

test('speech cleanup and failure feedback with a controlled browser speech engine', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__speech = { texts: [], cancels: 0, current: null };
    (window as any).SpeechSynthesisUtterance = class { text: string; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(text: string) { this.text = text; } };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak(utterance: any) { (window as any).__speech.texts.push(utterance.text); (window as any).__speech.current = utterance; }, cancel() { (window as any).__speech.cancels++; } } });
  });
  const ids = await seed(page); await assistant(page).getByRole('button', { name: 'Read aloud', exact: true }).click();
  const spoken = await page.evaluate(() => (window as any).__speech.texts[0]); expect(spoken).toContain('Code block skipped.'); expect(spoken).not.toContain('console.log'); expect(spoken).not.toContain('long-code-reference'); expect(spoken).not.toContain('**');
  await assistant(page).getByRole('button', { name: 'Stop reading' }).click(); await expect(assistant(page).getByText('Reading stopped.')).toBeVisible();
  await assistant(page).getByRole('button', { name: 'Read aloud', exact: true }).click(); await page.evaluate(() => (window as any).__speech.current.onerror()); await expect(assistant(page).getByText(/Read aloud failed/)).toBeVisible();
  await assistant(page).getByRole('button', { name: 'Read aloud', exact: true }).click(); let before = await page.evaluate(() => (window as any).__speech.cancels);
  await page.locator('.wb-left-rail').getByRole('button', { name: 'Designer', exact: true }).click(); await expect.poll(() => page.evaluate(() => (window as any).__speech.cancels)).toBeGreaterThan(before);
  await page.locator('.wb-left-rail').getByRole('button', { name: 'Architect', exact: true }).click(); await assistant(page).getByRole('button', { name: 'Read aloud', exact: true }).click(); before = await page.evaluate(() => (window as any).__speech.cancels);
  await page.getByLabel('Switch project').selectOption(ids.b); await expect.poll(() => page.evaluate(() => (window as any).__speech.cancels)).toBeGreaterThan(before); await expect(page.getByRole('button', { name: 'Stop reading' })).toHaveCount(0);
});

test('unsupported speech is explicitly disabled', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: undefined })); await seed(page);
  await expect(assistant(page).getByRole('button', { name: 'Read aloud', exact: true })).toBeDisabled(); await expect(assistant(page).getByText('Read aloud is unavailable in this browser.')).toBeVisible();
});
