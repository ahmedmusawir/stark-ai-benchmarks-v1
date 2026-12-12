/**
 * longWaitFetch — the REAL node:http transport (not the jest.setup shim).
 * Intent: the connector's ADK calls must not ride global fetch, whose bundled
 * undici has a hidden 300s headersTimeout (verified live 2026-10-28). These
 * tests use a local server on 127.0.0.1 and short timings; the >300s property
 * itself was verified out-of-band (transport probe) and in the live browser run.
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';

jest.unmock('@/app/api/agent/_lib/longWaitFetch');

import { runAgentFlow } from '@/app/api/agent/_lib/adk';
import { longWaitFetch } from '@/app/api/agent/_lib/longWaitFetch';

import { happyPathEvents, happyPathExpected } from './fixtures/adk-events';

type Handler = (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void;

let server: http.Server;
let base: string;
let handler: Handler;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => handler(req, body, res));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('longWaitFetch (real node:http transport)', () => {
  it('POSTs method, headers and body; returns a standard Response with status, headers, body', async () => {
    let seen: { method?: string; auth?: string; ct?: string; body?: string } = {};
    handler = (req, body, res) => {
      seen = { method: req.method, auth: req.headers.authorization, ct: req.headers['content-type'], body };
      res.writeHead(201, { 'content-type': 'application/json', 'x-probe': 'yes' });
      res.end('{"ok":true}');
    };

    const res = await longWaitFetch(`${base}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
      body: '{"a":1}',
    });

    expect(seen).toEqual({ method: 'POST', auth: 'Bearer t', ct: 'application/json', body: '{"a":1}' });
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(201);
    expect(res.ok).toBe(true);
    expect(res.headers.get('x-probe')).toBe('yes');
    await expect(res.json()).resolves.toEqual({ ok: true });
  });

  it('non-2xx is returned (not thrown), body readable', async () => {
    handler = (_req, _b, res) => {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{"detail":"Session not found"}');
    };
    const res = await longWaitFetch(`${base}/x`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(404);
    expect(res.ok).toBe(false);
    await expect(res.text()).resolves.toContain('Session not found');
  });

  it('abort via AbortSignal.timeout rejects with the TimeoutError reason (what adk.ts maps to 504)', async () => {
    handler = () => {
      /* never answer */
    };
    const p = longWaitFetch(`${base}/slow`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(150) });
    await expect(p).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('already-aborted signal rejects immediately without a request', async () => {
    const c = new AbortController();
    c.abort(new DOMException('gone', 'TimeoutError'));
    await expect(longWaitFetch(`${base}/x`, { signal: c.signal })).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('connection refused rejects with the network error (route maps it to 502)', async () => {
    const dead = http.createServer();
    await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r));
    const port = (dead.address() as AddressInfo).port;
    await new Promise<void>((r) => dead.close(() => r()));
    await expect(longWaitFetch(`http://127.0.0.1:${port}/run`, { method: 'POST' })).rejects.toMatchObject({
      code: 'ECONNREFUSED',
    });
  });

  it('a slow header response (1.5s) is awaited, not cut: no transport-level deadline', async () => {
    handler = (_req, _b, res) =>
      setTimeout(() => {
        res.writeHead(200);
        res.end('late');
      }, 1500);
    const res = await longWaitFetch(`${base}/late`, { method: 'POST', signal: AbortSignal.timeout(5000) });
    await expect(res.text()).resolves.toBe('late');
  });
});

describe('runAgentFlow uses longWaitFetch, NOT global fetch, for ADK calls', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('completes a run against a real local server while global.fetch is booby-trapped', async () => {
    global.fetch = jest.fn(() => {
      throw new Error('global fetch must not be used for ADK calls');
    }) as unknown as typeof fetch;
    handler = (req, _b, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(req.url === '/run' ? JSON.stringify(happyPathEvents) : '{}');
    };

    const result = await runAgentFlow(
      { baseUrl: base, auth: null },
      { agent_name: 'web_architect_agent', message: 'hi', user_id: 'u-1', session_id: null },
    );

    expect(result.response).toBe(happyPathExpected);
    expect(result.session_id).toMatch(/^session-\d+$/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
