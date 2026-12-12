/**
 * longWaitFetch — the ADK connector's HTTP transport (server-side only).
 *
 * Why not global `fetch`: Node's built-in fetch (bundled undici 8.9.0 on Node
 * 26) enforces a hidden 300s `headersTimeout`/`bodyTimeout`. ADK's `/run`
 * sends response headers only when the agent finishes, so any run longer than
 * five minutes failed with `TypeError: fetch failed` (UND_ERR_HEADERS_TIMEOUT)
 * regardless of the AbortSignal budget. Verified 2026-10-28: fetch failed at
 * 300.9s, node:http returned 200 at 310.1s for the same 310s header hold.
 *
 * `node:http(s)` has no default response deadline, so the caller's
 * AbortSignal (AbortSignal.timeout(...) in adk.ts) is the ONE finite limit.
 * On abort the promise rejects with `signal.reason` exactly like fetch, so a
 * TimeoutError still reaches the connector's 504 mapping.
 *
 * Subset of the fetch API the connector uses: method, string headers, string
 * body, signal → a standard `Response`. No retries, no redirects.
 *
 * In Jest this module is replaced (src/__tests__/jest.setup.ts) by a shim that
 * delegates to `global.fetch`, so existing fetch mocks keep working.
 */

import http from 'node:http';
import https from 'node:https';

export interface LongWaitInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

export function longWaitFetch(url: string, init: LongWaitInit = {}): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const { signal } = init;
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }

    const target = new URL(url);
    const transport = target.protocol === 'https:' ? https : http;
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      fn();
    };

    const req = transport.request(
      target,
      { method: init.method ?? 'GET', headers: init.headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('error', (e) => finish(() => reject(signal?.aborted ? signal.reason : e)));
        res.on('end', () =>
          finish(() => {
            const status = res.statusCode ?? 502;
            const headers = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
              else if (v !== undefined) headers.set(k, v);
            }
            resolve(
              new Response(NULL_BODY_STATUSES.has(status) ? null : Buffer.concat(chunks), {
                status,
                statusText: res.statusMessage ?? '',
                headers,
              }),
            );
          }),
        );
      },
    );

    function onAbort() {
      finish(() => reject(signal!.reason));
      req.destroy();
    }

    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('error', (e) => finish(() => reject(signal?.aborted ? signal.reason : e)));
    req.end(init.body);
  });
}
