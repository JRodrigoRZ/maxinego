import type { IncomingMessage, ServerResponse } from 'http';

interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[]>;
  cookies?: Record<string, string>;
  body?: any;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (body: any) => VercelResponse;
  send: (body: any) => VercelResponse;
}

export default async function handler(
  _req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (_req.query?.route === 'panel-push') {
    const { default: panelPush } = await import('../src/server/panelPush.js');
    await panelPush(_req, res);
    return;
  }
  const method = _req.method || 'GET';
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, OPTIONS');
    res.status(405).json({ status: 'method_not_allowed' });
    return;
  }

  // Liveness stays cheap and does not touch the database. Only a selected
  // diagnostic requests a minimal public, RLS-protected REST read.
  const checkDatabase = _req.query?.check === 'database';
  let ready = true;
  if (checkDatabase) {
    const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
    ready = false;
    if (supabaseUrl && anonKey) {
      try {
        const endpoint = new URL('/rest/v1/stores', supabaseUrl);
        endpoint.searchParams.set('select', 'id');
        endpoint.searchParams.set('limit', '1');
        const response = await fetch(endpoint, {
          headers: { Accept: 'application/json', apikey: anonKey, Authorization: 'Bearer ' + anonKey },
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(2000),
        });
        ready = response.ok && Array.isArray(await response.json());
      } catch {
        // Do not expose credentials, backend URLs or internal error details.
      }
    }
  }

  const body = {
    status: ready ? 'ok' : 'unavailable',
    check: checkDatabase ? 'database-api' : 'liveness',
    timestamp: new Date().toISOString(),
  };
  res.status(ready ? 200 : 503);
  if (method === 'HEAD') res.end();
  else res.json(body);
}
