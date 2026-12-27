// Pure ingest logic for /api/track. All I/O (database, token check, clock, rate limit) is injected so it can be tested.
// Never reads or stores the IP address: location comes only from Vercel's geo headers (country/region/city).
import { isBot, parseUA } from './ua.js';

export const EVENT_NAMES = new Set([
  'app_open', 'consent_set', 'setup_start', 'setup_location', 'setup_fuel', 'setup_station', 'setup_done',
  'price_view', 'list_view', 'fuel_change', 'theme_change', 'offline_shown', 'installed', 'click', 'ev_view', 'mode_change', 'install_later', 'parking_view',
]);
/** Events accepted without an anon_id (minimum consent level). Keep in sync with src/lib/analytics.ts. */
export const MIN_EVENTS = new Set(['app_open', 'consent_set', 'price_view', 'list_view', 'ev_view', 'parking_view', 'installed', 'install_later']);
/** Bare counters: stored without any id or place, at either consent level (install prompt: accepted or "Not now"). */
export const COUNT_ONLY = new Set(['installed', 'install_later']);
export const MAX_EVENTS = 50, MAX_PROPS = 2048, MAX_BODY = 128 * 1024;
/** Rate-limit key shared by all minimum-level batches (they carry no id). */
export const MIN_KEY = 'min';
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const DAY = 86_400_000;

export type Row = {
  ts: string; name: string; anon_id: string | null; session_id: string | null; user_id: string | null; content_id: string | null;
  props: Record<string, unknown>; path: string | null; country: string | null; region: string | null; city: string | null;
  device: string; os: string; browser: string;
};
export type IngestDeps = {
  insert: (rows: Row[]) => Promise<void>;
  verifyUser: (token: string) => Promise<string | null>;
  now: () => number;
  allow: (key: string) => boolean;
};

const res = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const str = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
const header = (h: Headers, k: string) => { const v = h.get(k); if (!v) return null; try { return decodeURIComponent(v).slice(0, 80); } catch { return null; } };

/** Validates one event. Returns null when it must be dropped. */
export function cleanEvent(e: unknown, now: number, minimum = false): Omit<Row, 'anon_id' | 'user_id' | 'country' | 'region' | 'city' | 'device' | 'os' | 'browser'> | null {
  if (!e || typeof e !== 'object') return null;
  const o = e as Record<string, unknown>;
  const name = str(o.name, 40);
  if (!name || !(minimum ? MIN_EVENTS : EVENT_NAMES).has(name)) return null;
  const session = minimum ? null : str(o.session_id, 64);
  if (!minimum && (!session || !ID_RE.test(session))) return null;
  const t = Date.parse(String(o.ts));
  if (!Number.isFinite(t) || t > now + DAY || t < now - 7 * DAY) return null;
  const props = o.props ?? {};
  if (typeof props !== 'object' || Array.isArray(props) || JSON.stringify(props).length > MAX_PROPS) return null;
  const content = o.content_id == null ? null : str(o.content_id, 64);
  if (o.content_id != null && !content) return null;
  return { ts: new Date(t).toISOString(), name, session_id: session, content_id: content, props: props as Record<string, unknown>, path: str(o.path, 100) };
}

export async function handleTrack(req: Request, d: IngestDeps): Promise<Response> {
  if (req.method !== 'POST') return res(405);
  const ua = req.headers.get('user-agent') ?? '';
  if (isBot(ua)) return res(204);
  const text = await req.text();
  if (text.length > MAX_BODY) return res(413);
  let body: { anon_id?: unknown; token?: unknown; events?: unknown };
  try { body = JSON.parse(text); } catch { return res(400, { error: 'bad json' }); }
  // No anon_id = minimum consent level: only MIN_EVENTS, no session, no user, shared rate-limit key.
  const minimum = body?.anon_id == null;
  const anon = minimum ? null : str(body.anon_id, 64);
  if (!minimum && (!anon || !ID_RE.test(anon))) return res(400, { error: 'bad anon_id' });
  if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > MAX_EVENTS) return res(400, { error: 'bad events' });
  if (!d.allow(anon ?? MIN_KEY)) return res(429);

  const now = d.now();
  const token = minimum ? null : str(body.token, 4096);
  const userId = token ? await d.verifyUser(token).catch(() => null) : null;
  const { device, os, browser } = parseUA(ua);
  const geo = { country: header(req.headers, 'x-vercel-ip-country'), region: header(req.headers, 'x-vercel-ip-country-region'), city: header(req.headers, 'x-vercel-ip-city') };
  const rows: Row[] = [];
  for (const e of body.events) {
    const c = cleanEvent(e, now, minimum);
    if (!c) continue;
    rows.push(COUNT_ONLY.has(c.name)
      ? { ...c, session_id: null, content_id: null, anon_id: null, user_id: null, country: null, region: null, city: null, device, os, browser }
      : { ...c, anon_id: anon, user_id: userId, ...geo, device, os, browser });
  }
  if (rows.length) {
    try { await d.insert(rows); } catch { return res(502, { error: 'store failed' }); } // client keeps the batch and retries
  }
  return res(200, { accepted: rows.length, dropped: body.events.length - rows.length });
}

/** Fixed-window limiter per key, in memory per function instance. */
export function rateLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, { n: number; start: number }>();
  return (key: string) => {
    const t = now();
    if (hits.size > 10_000) hits.clear();
    const h = hits.get(key);
    if (!h || t - h.start >= windowMs) { hits.set(key, { n: 1, start: t }); return true; }
    return ++h.n <= max;
  };
}
