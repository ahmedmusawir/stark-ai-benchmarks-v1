import { test, expect, chromium, type Page } from '@playwright/test';
import fs from 'node:fs';

const key = 'stark-workbench-v1:demo:offline-demo';
const agent = 'web_architect_agent';
const evidence = '/tmp/stark-v3-workflow-screenshots';
const blocks = [
  { language: 'typescript', label: 'typescript', code: 'type Brief = { title: string };\nconst brief: Brief = { title: "<Studio> & \\"team\\"" };\nfunction preview() {\n\treturn `Draft: ${brief.title}`;  \n}\nconst reference = "' + 'long-reference/'.repeat(40) + '";' },
  { language: 'bash', label: 'bash', code: '# Illustrative shell only; do not execute.\nprintf \'%s\\n\' "<preview> & \'review\'"\n  echo "literal `backticks`"  ' },
  { language: '', label: 'Plain text', code: '\n  Indented plain text < > & "quotes" `backticks`  \n\tA tab remains a tab.\n\n' },
  { language: 'stark-unknown-language', label: 'stark-unknown-language', code: '<script>window.__codeExecuted = true;</script>\n<img src=x onerror="window.__codeExecuted = true">\n  Unknown syntax stays plain text & safe.' },
];
const response = '## Workflow and code review\n\n**Simulated test response — no code or commands executed.** Review the inline value `brief.title`, then inspect each example.\n\n' + blocks.map(b => '```' + b.language + '\n' + b.code + '\n```').join('\n\n') + '\n\nThese are local test examples, not an agent run.';

async function seed(page: Page) {
  await page.goto('/demo/workbench');
  const id = await page.evaluate(({ key, agent, response }) => {
    const id = crypto.randomUUID(), at = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify({ version: 1, userId: 'offline-demo', mode: 'demo', projects: [{ id, name: 'Workflow review', description: 'Deterministic simulated code presentation; no tools executed.', startingPoint: 'New website', sourceUrl: '', repository: '', stage: 'Prepare', view: 'Workspace', selectedAgent: agent, createdAt: at, updatedAt: at, instructions: '', context: '', infrastructure: '', agentSettings: {}, records: [], activity: [], threads: { [agent]: { id: crypto.randomUUID(), submitted: true, draft: 'Keep this unsent draft.', messages: [{ role: 'user', content: 'Show illustrative code for review.' }, { role: 'assistant', content: response }], status: 'completed', error: '', historyLoaded: true, historyLoading: false } } }] })); return id;
  }, { key, agent, response });
  await page.goto(`/demo/workbench/${id}`);
  await expect(page.locator('.chat-code-block')).toHaveCount(4);
  fs.mkdirSync(evidence, { recursive: true });
}
async function noOverflow(page: Page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
async function thread(page: Page) { return page.evaluate(({ key, agent }) => JSON.parse(localStorage.getItem(key)!).projects[0].threads[agent], { key, agent }); }

test('four independent code copies preserve whitespace and literals; safe fallbacks and honest errors', async ({ page, context }) => {
  const live: string[] = []; page.on('request', r => { if (/\/api\/agent|supabase/.test(r.url())) live.push(r.url()); });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); await seed(page);
  for (const [index, fixture] of blocks.entries()) {
    const block = page.locator('.chat-code-block').nth(index);
    await expect(block.locator('.chat-code-header>span')).toHaveText(fixture.label);
    expect(await block.locator('code').textContent()).toBe(fixture.code);
    await block.getByRole('button', { name: 'Copy code', exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(fixture.code);
    await expect(block.getByRole('status')).toHaveText('Copied');
  }
  await expect(page.locator('.chat-code-block').nth(0).locator('.token.keyword').first()).toBeAttached();
  expect(await page.locator('.chat-code-block').nth(1).locator('.token').count()).toBeGreaterThan(0);
  await expect(page.locator('.chat-code-block').nth(2).locator('.token')).toHaveCount(0);
  await expect(page.locator('.chat-code-block').nth(3).locator('.token')).toHaveCount(0);
  await expect(page.locator('.chat-code-block script, .chat-code-block img')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__codeExecuted)).toBeUndefined();
  const inline = page.locator('.wb-markdown p code').filter({ hasText: 'brief.title' });
  await expect(inline).toHaveCount(1); expect(await inline.evaluate(el => !!el.closest('.chat-code-block'))).toBe(false);
  await page.getByRole('button', { name: 'Copy response', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(response);
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('Controlled denied clipboard')) }));
  const last = page.locator('.chat-code-block').last();
  await expect(last.getByRole('button', { name: 'Copy code', exact: true })).toBeAttached();
  await last.getByRole('button', { name: 'Copy code', exact: true }).click();
  await expect(last.getByRole('status')).toContainText('Copy unavailable');
  await expect(last.getByLabel('Copy code selectable text')).toHaveValue(blocks[3].code);
  await noOverflow(page); expect(live).toEqual([]);
});

for (const width of [375, 900, 1440]) test(`prominent workflow, continuity and code scrolling at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1100 }); await seed(page);
  const nav = page.getByRole('navigation', { name: 'Workflow stages' }); const initial = await thread(page);
  const buttons = nav.getByRole('button');
  for (const button of await buttons.all()) {
    await expect(button).toHaveCSS('font-size', '18px'); expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(56);
    await expect(button.locator('span')).toHaveCSS('width', '30px'); await expect(button).toBeInViewport();
  }
  const contrast = await nav.locator('button, button>span').evaluateAll(els => {
    const luminance = (rgb: string) => (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map(n => { const v = Number(n) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
    return els.map(el => { const css = getComputedStyle(el), a = luminance(css.color), b = luminance(css.backgroundColor); return { text: el.textContent, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) }; });
  });
  expect(contrast.every(sample => sample.ratio >= 4.5)).toBe(true);
  fs.writeFileSync(`${evidence}/workflow-contrast-${width}.json`, JSON.stringify(contrast, null, 2));
  const positions = await buttons.evaluateAll(els => els.map(el => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y })));
  expect(positions[0].y === positions[2].y).toBe(width !== 375);
  await buttons.first().focus(); await page.keyboard.press('Tab'); await expect(buttons.nth(1)).toBeFocused(); await expect(buttons.nth(1)).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter'); await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
  for (const stage of ['Verify', 'Deploy', 'Prepare']) { await nav.getByRole('button', { name: stage }).click(); await expect(nav.getByRole('button', { name: stage })).toHaveAttribute('aria-pressed', 'true'); }
  expect(await thread(page)).toEqual(initial);
  const stripBefore = await nav.boundingBox();
  await page.locator('.wb-messages').evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect((await nav.boundingBox())!.y).toBe(stripBefore!.y); await expect(buttons.first()).toBeInViewport();
  await page.reload(); expect(await thread(page)).toEqual(initial);
  const code = page.locator('.chat-code-scroll').first(); await code.scrollIntoViewIfNeeded();
  await expect(code.locator('code')).toHaveCSS('font-size', '14.5px');
  expect(await code.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await code.focus(); await page.keyboard.press('ArrowRight'); await expect.poll(() => code.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await code.evaluate(el => { el.scrollLeft = 0; }); await noOverflow(page);
  await page.screenshot({ path: `${evidence}/workflow-code-${width}.png`, fullPage: true });
});

test('native 200% zoom keeps workflow visible and code copy reachable', async ({ baseURL }) => {
  const dir = fs.mkdtempSync('/tmp/stark-workflow-zoom-');
  const context = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, viewport: null, baseURL, args: ['--window-size=1440,1100'] });
  try {
    const page = await context.newPage(); await page.goto('chrome://settings/appearance'); await page.locator('#zoomLevel').selectOption({ label: '200%' }); await seed(page);
    const metrics = await page.evaluate(() => ({ dpr: devicePixelRatio, width: innerWidth, outer: outerWidth, scale: visualViewport?.scale }));
    expect(metrics).toEqual({ dpr: 2, width: 720, outer: 1440, scale: 1 });
    const nav = page.getByRole('navigation', { name: 'Workflow stages' });
    await page.locator('.chat-code-block').first().getByRole('button', { name: 'Copy code', exact: true }).scrollIntoViewIfNeeded();
    for (const b of await nav.getByRole('button').all()) await expect(b).toBeInViewport();
    const before = await nav.boundingBox(); await page.locator('.wb-messages').evaluate(el => { el.scrollTop += 150; });
    expect((await nav.boundingBox())!.y).toBe(before!.y);
    await page.locator('.chat-code-block').first().getByRole('button', { name: 'Copy code', exact: true }).click();
    await expect(page.locator('.chat-code-block').first().getByRole('status')).toHaveText('Copied');
    await noOverflow(page);
    const cdp = await context.newCDPSession(page); const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(`${evidence}/workflow-code-zoom-200.png`, Buffer.from(screenshot.data, 'base64')); fs.writeFileSync(`${evidence}/native-zoom.json`, JSON.stringify(metrics, null, 2));
    await cdp.detach();
  } finally { await context.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

for (const width of [375, 1440]) test(`workflow collapse is keyboard-accessible and survives reload at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await seed(page);
  const nav = page.getByRole('navigation', { name: 'Workflow stages' });
  await nav.getByRole('button', { name: /Verify/ }).click();
  const bar = page.locator('.wb-stage-strip');
  const height = (await bar.boundingBox())!.height;
  const collapse = page.getByRole('button', { name: 'Collapse workflow stages' });
  const expand = page.getByRole('button', { name: 'Expand workflow stages' });
  await collapse.focus();
  await page.keyboard.press('Enter');
  await expect(expand).toBeFocused();
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(nav).toBeHidden();
  await expect(bar).toContainText('Verify');
  expect((await bar.boundingBox())!.height).toBeLessThan(height - 35);
  await page.reload();
  await expect(expand).toBeVisible();
  await expand.focus();
  await page.keyboard.press('Space');
  await expect(collapse).toBeFocused();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('button', { name: /Verify/ })).toHaveAttribute('aria-pressed', 'true');
  await noOverflow(page);
});
