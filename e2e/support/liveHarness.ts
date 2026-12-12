import fs from 'node:fs';
import path from 'node:path';
import type { Page, Route } from '@playwright/test';
// Next's already-installed webpack; no additional package or production hook.
const webpack = require('next/dist/compiled/webpack/webpack').webpack;
let bundle: Promise<string> | undefined;
async function build() {
  const root = process.cwd(), output = fs.mkdtempSync('/tmp/stark-v3-live-harness-');
  const platform = path.join(root, 'e2e/support/live-harness/platform.tsx');
  await new Promise<void>((resolve, reject) => {
    const compiler = webpack({ mode: 'development', devtool: false, target: 'web', entry: path.join(root, 'e2e/support/live-harness/entry.tsx'), output: { path: output, filename: 'harness.js' },
      resolve: { extensions: ['.tsx', '.ts', '.js', '.json'], alias: { '@/utils/supabase/client$': platform, 'next/navigation$': platform, 'next/link$': platform, '@': path.join(root, 'src') } },
      module: { rules: [{ test: /\.(tsx?|css)$/, exclude: /node_modules/, use: path.join(root, 'e2e/support/live-harness/loader.cjs') }] },
      plugins: [new webpack.DefinePlugin({ 'process.env.NEXT_PUBLIC_CHAT_MODE': JSON.stringify('live'), 'process.env.NEXT_PUBLIC_HERMES_ARCHITECT': JSON.stringify('false') })],
    });
    compiler.run((error: Error | null, stats: any) => compiler.close(() => error || stats?.hasErrors() ? reject(error ?? new Error(stats.toString({ all: false, errors: true }))) : resolve()));
  });
  const js = fs.readFileSync(path.join(output, 'harness.js'), 'utf8'); fs.rmSync(output, { recursive: true, force: true }); return js;
}
export interface HeldRequest { body: any; reply: (json: unknown, status?: number) => Promise<void>; }
export async function liveHarness(page: Page, options: { history?: boolean } = {}) {
  const js = await (bundle ??= build()); const requests: { run: HeldRequest[]; history: HeldRequest[] } = { run: [], history: [] };
  if (options.history) await page.addInitScript(() => { (window as any).__seedHistory = true; });
  await page.route('http://localhost:3101/**', async (route: Route) => {
    const url = new URL(route.request().url()); const kind = url.pathname === '/api/agent/run' ? 'run' : url.pathname === '/api/agent/history' ? 'history' : null;
    if (kind) {
      await new Promise<void>(resolve => requests[kind].push({ body: route.request().postDataJSON(), reply: async (json, status = 200) => {
        try { await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) }); } catch { /* A reload may cancel the deliberately held request. */ } finally { resolve(); }
      } })); return;
    }
    if (url.pathname === '/harness.js') { await route.fulfill({ contentType: 'application/javascript; charset=utf-8', body: js }); return; }
    if (url.pathname.startsWith('/api/')) { await route.abort(); throw new Error(`Unexpected fixture API: ${url.pathname}`); }
    await route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}button,input,textarea,select{font:inherit}svg{vertical-align:middle}${fs.readFileSync('src/components/workbench/workbench.css', 'utf8')}</style></head><body><div id="root"></div><script src="/harness.js"></script></body></html>` });
  });
  await page.goto('http://localhost:3101/__qa-harness');
  return requests;
}
