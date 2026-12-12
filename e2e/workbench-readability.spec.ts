import { test, expect, type Page, chromium } from '@playwright/test';
import fs from 'node:fs';
const key = 'stark-workbench-v1:demo:offline-demo';
const agent = 'web_architect_agent';
async function representative(page: Page) {
  await page.goto('/demo/workbench');
  const id = await page.evaluate(({ key, agent }) => {
    const id = crypto.randomUUID(); const at = new Date().toISOString();
    const content = '## A clear starting point\n\nThis simulated response illustrates a readable conversation. Keep the brief close, discuss one decision at a time, and record useful references for the next stage.\n\n- Confirm the audience and purpose.\n- Review the page structure before building.\n\n```typescript\nconst project = { name: "Northline Studio", stage: "Prepare" };\nconsole.log(project);\n```\n\nThe example has not been executed. Review it with your team.';
    localStorage.setItem(key, JSON.stringify({ version: 1, userId: 'offline-demo', mode: 'demo', projects: [{ id, name: 'Northline Studio', description: 'A considered portfolio for an independent architecture studio.', startingPoint: 'New website', sourceUrl: 'https://example.com', repository: '', stage: 'Prepare', view: 'Workspace', selectedAgent: agent, createdAt: at, updatedAt: at, instructions: '', context: '', infrastructure: '', agentSettings: { [agent]: { instructions: '', context: '', model: 'pref-sol-6-2' } }, records: [], activity: [], threads: { [agent]: { id: crypto.randomUUID(), submitted: true, draft: 'Let’s review the proposed page structure.', messages: [{ role: 'user', content: 'Help me frame the first step.' }, { role: 'assistant', content }], status: 'completed', error: '', historyLoaded: true, historyLoading: false } } }] })); return id;
  }, { key, agent });
  await page.goto(`/demo/workbench/${id}`); await expect(page.locator('.wb-message-assistant')).toBeVisible();
  await page.locator('.wb-messages').evaluate(el => { el.scrollTop = 0; });
}
test('readability comparison and computed type scale', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 }); await representative(page);
  fs.mkdirSync('/tmp/stark-v3-polish-screenshots', { recursive: true });
  if (process.env.WORKBENCH_VISUAL_BASELINE === '1') { await page.screenshot({ path: '/tmp/stark-v3-polish-screenshots/desktop-before.png', fullPage: true }); return; }
  await expect(page.locator('.wb-message-assistant .wb-markdown')).toHaveCSS('font-size', '17px');
  await expect(page.locator('.wb-composer textarea')).toHaveCSS('font-size', '16px');
  await expect(page.locator('.wb-left-rail nav button').first()).toHaveCSS('font-size', '16px');
  await expect(page.locator('.wb-left-rail').getByRole('heading', { name: 'Workforce', exact: true })).toHaveCSS('font-size', '18px');
  await expect(page.locator('.wb-left-rail select')).toHaveCSS('font-size', '16px');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/stark-v3-polish-screenshots/desktop-after.png', fullPage: true });
  await page.locator('.wb-messages').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.screenshot({ path: '/tmp/stark-v3-polish-screenshots/desktop-response.png', fullPage: true });
  const contrasts = await page.evaluate(() => {
    const luminance = (rgb: number[]) => rgb.map(n => { const v = n / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
    const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    return Array.from(document.querySelectorAll('.wb-workforce-title, .wb-selected-agent h3, .wb-current-agent-name, .wb-field label, .wb-field small, .wb-save-status, .wb-panel-title, .wb-panel-fold>summary, .wb-note, .wb-stage-strip button, .wb-mode, .wb-message-actions button, .chat-code-scroll span')).filter(el => el.getClientRects().length && el.textContent?.trim()).map(el => {
      const style = getComputedStyle(el); let parent: Element | null = el; let background = 'rgb(255, 255, 255)';
      while (parent) { const color = getComputedStyle(parent).backgroundColor; const values = parse(color); if (values.length === 3 || values[3] === 1) { background = color; break; } parent = parent.parentElement; }
      const a = luminance(parse(style.color)), b = luminance(parse(background)); return { text: el.textContent?.slice(0, 60), color: style.color, background, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
    });
  });
  fs.writeFileSync('/tmp/stark-v3-polish-screenshots/contrast-samples.json', JSON.stringify(contrasts, null, 2));
  expect(contrasts.length).toBeGreaterThan(20); expect(contrasts.filter(c => c.ratio < 4.5)).toEqual([]);
});

async function noOverflow(page: Page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
async function inspectDrawers(page: Page, screenshot?: string) {
  const trigger = page.getByRole('button', { name: 'Open agent navigation', exact: true });
  await trigger.click(); const drawer = page.getByRole('dialog', { name: 'Workspace agents', exact: true });
  await expect(drawer.getByRole('button', { name: 'Architect', exact: true })).toHaveCSS('border-left-width', '3px');
  const settings = drawer.getByRole('button', { name: 'Agent settings', exact: true });
  await settings.scrollIntoViewIfNeeded(); await expect(settings).toBeInViewport();
  if (screenshot) await page.screenshot({ path: `/tmp/stark-v3-polish-screenshots/${screenshot}-workforce.png`, fullPage: true });
  await drawer.getByLabel('Model preference').focus(); await page.keyboard.press('Tab'); await expect(settings).toBeFocused(); await expect(settings).toHaveCSS('outline-style', 'solid');
  await settings.click(); await expect(page.getByLabel('Agent instructions', { exact: true })).toHaveCSS('font-size', '16px');
  await page.keyboard.press('Escape'); await expect(settings).toBeFocused();
  await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  const rightTrigger = page.getByRole('button', { name: 'Open project panel', exact: true });
  await rightTrigger.click(); const right = page.getByRole('dialog', { name: 'Project information', exact: true });
  await right.getByRole('button', { name: 'Add files', exact: true }).scrollIntoViewIfNeeded();
  await expect(right.getByRole('button', { name: 'Add files', exact: true })).toBeInViewport();
  for (let i = 0; i < 15; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  await page.keyboard.press('Escape'); await expect(rightTrigger).toBeFocused(); await noOverflow(page);
}
for (const width of [375, 900]) test(`readable conversation and scrolling drawers at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 }); await representative(page);
  await expect(page.locator('.wb-left-rail')).toBeHidden();
  await expect(page.locator('.wb-markdown')).toHaveCSS('font-size', '17px');
  await page.locator('.wb-messages').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(page.getByRole('button', { name: 'Copy response', exact: true })).toBeInViewport();
  await expect(page.locator('.chat-code-scroll code')).toHaveCSS('font-size', '14.5px');
  await noOverflow(page);
  await page.screenshot({ path: `/tmp/stark-v3-polish-screenshots/workspace-${width}.png`, fullPage: true });
  await inspectDrawers(page, width === 375 ? 'mobile' : undefined);
});
test('stable Saved feedback, readable unavailable names and stage selection', async ({ page }) => {
  await representative(page); const controls = page.locator('.wb-left-rail .wb-selected-agent');
  const before = await controls.boundingBox(); await controls.getByLabel('Model preference').selectOption('pref-astra-6');
  await expect(controls.getByRole('status')).toHaveText('Saved');
  expect((await controls.boundingBox())?.height).toBe(before?.height);
  await expect(controls.getByRole('status')).toHaveText(''); expect((await controls.boundingBox())?.height).toBe(before?.height);
  for (const stage of ['Build', 'Verify', 'Deploy', 'Prepare']) {
    await page.getByRole('navigation', { name: 'Workflow stages' }).getByRole('button', { name: stage }).click();
    const selected = page.locator('.wb-left-rail nav button[aria-pressed="true"]');
    await expect(selected).toHaveText('Architect'); await expect(selected).toHaveCSS('font-weight', '600');
    await expect(selected).toHaveCSS('background-color', 'rgb(49, 84, 93)'); await expect(selected).toHaveCSS('border-left-width', '3px');
  }
  await expect(controls.getByLabel('Model preference')).toHaveValue('pref-astra-6');
  await page.getByRole('button', { name: 'All agents', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Designer Contest/ }).click();
  await expect(controls.locator('.wb-current-agent-name')).toHaveText('Designer Contest');
  const longName = 'Unavailable preference with a deliberately long descriptive name';
  await page.evaluate(({ key, longName }) => { const d = JSON.parse(localStorage.getItem(key)!); const p = d.projects[0]; p.agentSettings[p.selectedAgent] = { instructions: '', context: '', model: longName }; localStorage.setItem(key, JSON.stringify(d)); }, { key, longName });
  await page.reload(); await expect(controls.getByLabel('Model preference')).toHaveValue(longName);
  await expect(controls.getByLabel('Model preference')).toHaveAttribute('title', new RegExp(longName)); await noOverflow(page);
  await expect(controls.getByLabel('Model preference').locator('option').first()).toHaveCSS('font-size', '16px');
});
test('native Chrome 200 percent zoom keeps conversation and drawer controls reachable', async ({ baseURL }) => {
  const dir = fs.mkdtempSync('/tmp/stark-v3-native-zoom-');
  const context = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, viewport: null, baseURL, args: ['--window-size=1440,1100'] });
  try {
    const page = await context.newPage(); await page.goto('chrome://settings/appearance');
    await page.locator('#zoomLevel').selectOption({ label: '200%' }); await representative(page);
    const metrics = await page.evaluate(() => ({ dpr: devicePixelRatio, width: innerWidth, outer: outerWidth, scale: visualViewport?.scale }));
    expect(metrics).toEqual({ dpr: 2, width: 720, outer: 1440, scale: 1 });
    for (const stage of ['Prepare', 'Build', 'Verify', 'Deploy']) await expect(page.getByRole('navigation', { name: 'Workflow stages' }).getByRole('button', { name: stage })).toBeInViewport();
    fs.writeFileSync('/tmp/stark-v3-polish-screenshots/native-zoom-metrics.json', JSON.stringify(metrics, null, 2));
    await page.getByRole('button', { name: 'Send', exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeInViewport();
    await noOverflow(page);
    // Capture Chrome's physical viewport directly: Playwright's CSS clip would crop native zoom.
    const cdp = await context.newCDPSession(page);
    const capture = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync('/tmp/stark-v3-polish-screenshots/zoom-200.png', Buffer.from(capture.data, 'base64'));
    await cdp.detach();
    await page.evaluate(() => scrollTo(0, 0)); await inspectDrawers(page);
  } finally { await context.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
