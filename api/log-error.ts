// Receives error reports from the app (src/lib/errlog.ts) and stores them via api/_lib/errlog.ts (migration 0009).
// Sent at both consent levels: no ID, no IP, no coordinates, no typed text is stored (see the privacy page, section 6).
// Abuse limits: known areas only (so the table can't be filled with arbitrary groups), 8 KB body, a shared per-instance
// limit and a per-client limit (HMAC of the IP, never stored) of 20 reports per 5 minutes. Bots are ignored.
import { createHmac } from 'node:crypto';
import { rateLimiter } from './_lib/ingest.js';
import { recordError } from './_lib/errlog.js';
import { sb, sbConf } from './_lib/sb.js';
import { isBot, parseUA } from './_lib/ua.js';

/** Keep in sync with ErrorArea in src/lib/errlog.ts. */
const AREAS = new Set(['window.onerror', 'unhandledrejection', 'react', 'api:area', 'api:station', 'api:push', 'api:ev', 'api:parking', 'refresh']);
const MAX_BODY = 8 * 1024;
const shared = rateLimiter(120, 60_000);

const res = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

// Same limiter as /api/fuel and /api/push (migration 0006), own key space. Fails open.
async function limited(req: Request) {
  const c = sbConf();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip');
  if (!c || !ip) return false;
  const key = 'err:' + createHmac('sha256', c.sk).update(ip).digest('base64url').slice(0, 22);
  try { return Number(await sb('rpc/rate_hit', { method: 'POST', body: JSON.stringify({ p_key: key, p_limit: 20, p_window_s: 300 }) })) > 0; }
  catch { return false; }
}

export async function POST(req: Request) {
  if (!sbConf()) return res(204);
  const ua = req.headers.get('user-agent') ?? '';
  if (isBot(ua)) return res(204);
  const text = await req.text();
  if (text.length > MAX_BODY) return res(413);
  let b: Record<string, unknown>;
  try { b = JSON.parse(text); } catch { return res(400); }
  if (!b || typeof b !== 'object' || typeof b.area !== 'string' || !AREAS.has(b.area) || typeof b.message !== 'string' || !b.message) return res(400);
  if (!shared('all') || await limited(req)) return res(429);
  const { device, os, browser } = parseUA(ua);
  await recordError({
    source: 'client', area: b.area, message: b.message,
    stack: typeof b.stack === 'string' ? b.stack : null,
    path: typeof b.path === 'string' ? b.path : null,
    build: typeof b.build === 'string' ? b.build : null,
    device, os, browser,
  });
  return res(204);
}
