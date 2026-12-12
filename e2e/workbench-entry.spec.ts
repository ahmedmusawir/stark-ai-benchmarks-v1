import { test, expect } from '@playwright/test';
import fs from 'node:fs';
test('normal startup and old project URLs lead to the canonical V3 auth boundary', async ({ page, request }) => {
  await page.goto('/'); await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  for (const id of ['79f8a4db-527b-4e3e-bcd4-8d2976fbe3a9', 'unknown-project']) {
    const response = await request.get(`/projects/${id}`, { maxRedirects: 0 });
    expect(response.status()).toBe(307); expect(response.headers().location).toBe(`/chat/${id}`);
    await page.goto(`/chat/${id}`); await expect(page).toHaveURL(/\/auth$/);
  }
  fs.mkdirSync('/tmp/stark-v3-canonical-evidence', { recursive: true });
  await page.screenshot({ path: '/tmp/stark-v3-canonical-evidence/canonical-sign-in-production.png', fullPage: true });
});

import { liveHarness } from './support/liveHarness';
test('controlled identity: canonical library reopens the existing project and draft', async ({ page }) => {
  await liveHarness(page);
  const original = page.url();
  await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Alpha draft');
  await page.getByRole('link', { name: 'All projects' }).click();
  await expect(page).toHaveURL('http://localhost:3101/chat');
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toHaveCount(2);
  await page.screenshot({ path: '/tmp/stark-v3-canonical-evidence/canonical-library-controlled.png', fullPage: true });
  await page.locator('article').filter({ hasText: 'qa-account-a Alpha' }).getByRole('link', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(original);
  await expect(page.getByRole('textbox', { name: 'Message Web Architect', exact: true })).toHaveValue('Alpha draft');
  await page.screenshot({ path: '/tmp/stark-v3-canonical-evidence/canonical-workspace-controlled.png', fullPage: true });
});
