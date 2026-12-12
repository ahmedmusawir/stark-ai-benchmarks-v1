import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', timeout: 45_000, expect: { timeout: 10_000 },
  fullyParallel: false, workers: 1, reporter: 'list',
  outputDir: '/tmp/stark-v3-playwright-results',
  use: { baseURL: process.env.WORKBENCH_TEST_URL ?? 'http://localhost:3100', channel: 'chrome', headless: true, trace: 'retain-on-failure', screenshot: 'only-on-failure', viewport: { width: 1440, height: 1000 } },
});
