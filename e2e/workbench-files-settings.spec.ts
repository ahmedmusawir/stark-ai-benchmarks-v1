import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import ts from 'typescript';
const key = 'stark-workbench-v1:demo:offline-demo';
const base = '/demo/workbench';
async function create(page: Page, name: string) {
  await page.getByRole('button', { name: 'New project', exact: true }).first().click(); await page.getByLabel('Project name', { exact: true }).fill(name); await page.getByLabel('Short description', { exact: true }).fill(`${name} description`); await page.getByRole('button', { name: 'Create project', exact: true }).click(); await expect(page.getByLabel('Switch project')).toHaveValue(/[a-f0-9-]{36}/);
}
function panel(page: Page) { return page.locator('.wb-project-information:visible'); }
const fileService = ts.transpileModule(fs.readFileSync('src/services/workbench/projectFiles.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

test('real IndexedDB files persist, isolate projects, download inertly, enforce limits and remove', async ({ page }) => {
  const calls: string[] = []; page.on('request', r => { if (/\/api\/agent|supabase/.test(r.url())) calls.push(r.url()); });
  await page.goto(base); await create(page, 'Files A'); const aURL = page.url();
  await panel(page).getByLabel('Select project files').setInputFiles([
    { name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('Project A brief') },
    { name: 'unsafe.html', mimeType: 'text/html', buffer: Buffer.from('<script>window.FILE_EXECUTED = true</script>') },
  ]);
  await expect(panel(page).getByText('2 files saved on this device.')).toBeVisible();
  await page.reload(); await expect(panel(page).getByRole('button', { name: 'Download brief.txt', exact: true })).toBeVisible();
  const downloadEvent = page.waitForEvent('download'); await panel(page).getByRole('button', { name: 'Download unsafe.html', exact: true }).click(); const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('unsafe.html'); expect(await page.evaluate(() => (window as unknown as { FILE_EXECUTED?: boolean }).FILE_EXECUTED)).toBeUndefined(); expect(page.url()).toBe(aURL);
  await panel(page).getByLabel('Select project files').setInputFiles({ name: 'too-large.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
  await expect(panel(page).getByRole('alert')).toContainText('10 MiB'); await expect(panel(page).getByRole('button', { name: 'Download too-large.bin' })).toHaveCount(0);
  await page.getByRole('link', { name: 'All projects', exact: true }).click(); await create(page, 'Files B'); await expect(panel(page).getByText(/No files yet/)).toBeVisible(); await expect(panel(page).getByRole('button', { name: 'Download brief.txt' })).toHaveCount(0);
  await page.goto(aURL); await panel(page).getByRole('button', { name: 'Remove file brief.txt', exact: true }).click(); await expect(panel(page).getByText('File removed from this device.')).toBeVisible(); await page.reload(); await expect(panel(page).getByRole('button', { name: 'Download brief.txt' })).toHaveCount(0); await expect(panel(page).getByRole('button', { name: 'Download unsafe.html', exact: true })).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).not.toContain('unsafe.html'); expect(calls).toEqual([]);
});

test('real file storage isolates users/modes and atomically rejects quota and failed writes/removals', async ({ page }) => {
  await page.goto(base);
  const result = await page.evaluate(async source => {
    const service = new Function('const exports = {}; ' + source + '; return exports;')();
    const scope = { userId: 'account-A', mode: 'demo', projectId: 'project-A' };
    const foreignUser = { ...scope, userId: 'account-B' }; const live = { ...scope, mode: 'live' };
    await service.addProjectFiles(scope, [new File(['private'], 'private.txt', { type: 'text/plain' })]);
    const own = await service.listProjectFiles(scope);
    const isolated = [(await service.listProjectFiles(foreignUser)).length, (await service.listProjectFiles(live)).length];
    let foreignRead = ''; try { await service.readProjectFile(foreignUser, own[0].id); } catch (e) { foreignRead = (e as Error).message; }
    await service.removeProjectFile(foreignUser, own[0].id); const afterForeignRemoval = (await service.listProjectFiles(scope)).length;
    const add = IDBObjectStore.prototype.add; let writes = 0; let failedWrite = '';
    IDBObjectStore.prototype.add = function(...args) { if (++writes === 2) throw new DOMException('Injected quota failure', 'QuotaExceededError'); return add.apply(this, args); };
    try { await service.addProjectFiles(scope, [new File(['x'], 'first.txt'), new File(['y'], 'second.txt')]); } catch (e) { failedWrite = (e as Error).message; } finally { IDBObjectStore.prototype.add = add; }
    const afterFailedWrite = (await service.listProjectFiles(scope)).map((f: { name: string }) => f.name);
    const remove = IDBObjectStore.prototype.delete; let failedRemove = '';
    IDBObjectStore.prototype.delete = function() { throw new DOMException('Storage denied', 'UnknownError'); };
    try { await service.removeProjectFile(scope, own[0].id); } catch (e) { failedRemove = (e as Error).message; } finally { IDBObjectStore.prototype.delete = remove; }
    const afterFailedRemove = (await service.listProjectFiles(scope)).length;
    const quotaScope = { ...scope, projectId: 'quota-project' }; const bytes = new Uint8Array(10 * 1024 * 1024);
    await service.addProjectFiles(quotaScope, Array.from({ length: 5 }, (_, i) => new File([bytes], `${i}.bin`)));
    let quota = ''; try { await service.addProjectFiles(quotaScope, [new File(['x'], 'overflow.txt')]); } catch (e) { quota = (e as Error).message; }
    const quotaCount = (await service.listProjectFiles(quotaScope)).length;
    let blobType = ''; let revoked = false; const create = URL.createObjectURL; const revoke = URL.revokeObjectURL; const click = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = blob => { blobType = (blob as Blob).type; return 'blob:test'; }; URL.revokeObjectURL = () => { revoked = true; }; HTMLAnchorElement.prototype.click = function() {};
    try { const cleanup = service.downloadProjectFile(await service.readProjectFile(scope, own[0].id)); cleanup(); } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; HTMLAnchorElement.prototype.click = click; }
    return { isolated, foreignRead, afterForeignRemoval, failedWrite, afterFailedWrite, failedRemove, afterFailedRemove, quota, quotaCount, blobType, revoked };
  }, fileService);
  expect(result.isolated).toEqual([0, 0]); expect(result.foreignRead).toContain('no longer available'); expect(result.afterForeignRemoval).toBe(1);
  expect(result.failedWrite).toContain('No files were added'); expect(result.afterFailedWrite).toEqual(['private.txt']); expect(result.failedRemove).toContain('failed'); expect(result.afterFailedRemove).toBe(1);
  expect(result.quota).toContain('50 MiB'); expect(result.quotaCount).toBe(5); expect(result.blobType).toBe('application/octet-stream'); expect(result.revoked).toBe(true);
});

test('file storage unavailable has an honest error and no false saved state', async ({ page }) => {
  await page.addInitScript(() => { indexedDB.open = () => { throw new DOMException('Local file storage denied', 'SecurityError'); }; });
  await page.goto(base); await create(page, 'Storage failure'); await expect(panel(page).getByRole('alert')).toContainText('storage denied');
  await panel(page).getByLabel('Select project files').setInputFiles({ name: 'not-saved.txt', mimeType: 'text/plain', buffer: Buffer.from('not saved') });
  await expect(panel(page).getByRole('alert')).toContainText('storage denied'); await expect(panel(page).getByRole('button', { name: 'Download not-saved.txt' })).toHaveCount(0); await expect(panel(page).getByText('1 file saved on this device.')).toHaveCount(0);
});

test('environment details copy saved selected-project/environment only; survive refresh; fallback is selectable', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const calls: string[] = []; page.on('request', r => { if (/\/api\/agent|supabase/.test(r.url())) calls.push(r.url()); });
  await page.goto(base); await create(page, 'Environment A'); const aURL = page.url();
  await panel(page).getByRole('button', { name: 'Project settings', exact: true }).click();
  await page.getByLabel('Database name', { exact: true }).fill('local-db'); await page.getByRole('button', { name: 'Save environment details' }).click();
  await page.getByLabel('Selected environment').selectOption('Staging'); await page.getByLabel('Database name', { exact: true }).fill('staging-db'); await page.getByLabel('Database URL or SQLite path').fill('libsql://staging.example.com'); await page.getByLabel('Database token-reference variable').fill('TURSO_AUTH_TOKEN'); await page.getByLabel('Bucket name', { exact: true }).fill('staging-bucket'); await page.getByLabel('CMS public URL').fill('https://cms.example.com'); await page.getByLabel('Deployment target', { exact: true }).fill('Staging host'); await page.getByRole('button', { name: 'Save environment details' }).click();
  await page.getByRole('button', { name: 'Copy Turso / SQLite details', exact: true }).click(); const database = await page.evaluate(() => navigator.clipboard.readText()); expect(database).toContain('Project: Environment A'); expect(database).toContain('Environment: Staging'); expect(database).toContain('staging-db'); expect(database).toContain('TURSO_AUTH_TOKEN'); expect(database).not.toContain('local-db'); expect(database).not.toContain('staging-bucket');
  await page.getByRole('button', { name: 'Copy environment summary', exact: true }).click(); expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('staging-bucket');
  await page.keyboard.press('Escape'); await page.reload(); await panel(page).getByRole('button', { name: 'Project settings', exact: true }).click(); await expect(page.getByLabel('Selected environment')).toHaveValue('Staging'); await expect(page.getByLabel('Database name', { exact: true })).toHaveValue('staging-db'); await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'All projects', exact: true }).click(); await create(page, 'Environment B'); await panel(page).getByRole('button', { name: 'Project settings', exact: true }).click(); await expect(page.getByLabel('Selected environment')).toHaveValue('Local'); await expect(page.getByLabel('Database name', { exact: true })).toHaveValue(''); await page.getByRole('button', { name: 'Copy environment summary' }).click(); expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain('staging-db');
  await page.goto(aURL); await panel(page).getByRole('button', { name: 'Project settings', exact: true }).click(); await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; }); await page.getByRole('button', { name: 'Copy environment summary' }).click(); await expect(page.getByLabel('Copy environment summary selectable text')).toHaveValue(/Environment: Staging/); await expect(page.getByLabel('Copy environment summary selectable text')).toHaveValue(/staging-db/); expect(calls).toEqual([]);
});
