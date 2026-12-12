import 'server-only';
import { labMode } from '../../config/stark-lab';

// Keep this ID stable. Changing it selects a different browser and SQL owner.
// Never grant this identity an application role or accept it from a header.
const operator = '921fe78f-abbe-4920-b22c-03301bc107a8';
export const hermesPath = '/api/agent/hermes';

type Access = { mode: 'normal' } | { mode: 'denied' } | { mode: 'lab'; userId: string };

export function workbenchAccess(path: string, headers: Pick<Headers, 'get'>): Access {
  if (!labMode()) return { mode: 'normal' };
  const host = headers.get('host');
  const port = process.env.PORT;
  const origin = headers.get('origin');
  if (!port || (host !== 'localhost:' + port && host !== '127.0.0.1:' + port) ||
      (origin && origin !== 'http://' + host) ||
      (headers.get('sec-fetch-site') === 'cross-site' && path === hermesPath)) {
    return { mode: 'denied' };
  }
  // Only these pages and this API consume an operator identity. All other
  // surfaces are closed in Lab Mode, including admin, ADK and instructions.
  if (/^\/(?:chat|projects)(?:\/[^/]+)?\/?$/.test(path) ||
      path === '/' || path === '/auth' || path === hermesPath) {
    return { mode: 'lab', userId: operator };
  }
  return { mode: 'denied' };
}
