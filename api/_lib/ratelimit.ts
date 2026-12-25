// Per-client and app-wide fixed-window limits on top of Supabase rate_hit() (migration 0006). The IP is HMAC-hashed with the
// service key and never stored raw; rows expire within an hour. Fails open (0 = allowed) when Supabase can't be asked: callers
// that must fail closed (upstream calls) have their own gate (api/_lib/upstream.ts).
import { createHmac } from 'node:crypto';
import { sb, sbConf } from './sb.js';

const hit = async (key: string, max: number, windowS: number) => {
  try {
    const n = Number(await sb('rpc/rate_hit', { method: 'POST', body: JSON.stringify({ p_key: key, p_limit: max, p_window_s: windowS }) }));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch { return 0; }
};

/** Seconds this client must wait (0 = allowed). `scope` separates the counters of different endpoints ('' = api/fuel's own). */
export async function clientWait(req: Request, scope: string, max: number, windowS: number): Promise<number> {
  const c = sbConf();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip');
  if (!c || !ip) return 0;
  const key = createHmac('sha256', c.sk).update(scope ? `${scope}:${ip}` : ip).digest('base64url').slice(0, 22);
  return hit(key, max, windowS);
}

/** Seconds to wait for an app-wide counter (0 = allowed). */
export const globalWait = (name: string, max: number, windowS: number) => hit(name, max, windowS);
