// Address suggestions while typing, from LocationIQ (autocomplete). The key lives only in the Vercel env var LOCATIONIQ_API_KEY
// (Sensitive); the browser asks us, never LocationIQ. No Tankerkönig token involved.
// Limits: free plan = 2 req/s, 60/min, 5000/day, so: a per-client limit, app-wide limits under 60/min and 2/s, and a 1 h CDN cache
// per query (LocationIQ allows caching responses for up to 48 h). The typed text is never logged or stored; errors carry no query.
import { logServerError } from './_lib/errlog.js';
import { clientWait, globalWait } from './_lib/ratelimit.js';

const CLIENT_MAX = 60, CLIENT_WINDOW_S = 300, GLOBAL_MAX = 50, GLOBAL_WINDOW_S = 60;
const SLOT_TRIES = 3, SLOT_PAUSE_MS = 500;

/** One call per clock second app-wide, so any 1 s span holds at most two (LocationIQ's limit). Waits briefly for a free second. */
async function takeSecond(): Promise<number> {
  for (let i = 1; ; i++) {
    const wait = await globalWait('suggest-sec', 1, 1);
    if (!wait || i === SLOT_TRIES) return wait;
    await new Promise((r) => setTimeout(r, SLOT_PAUSE_MS));
  }
}

const json = (body: unknown, status = 200, cdnS = 0, retry?: number) => {
  const r = new Response(JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'CDN-Cache-Control': status === 200 && cdnS > 0 ? `public, s-maxage=${cdnS}` : 'no-store',
  } });
  if (retry) r.headers.set('Retry-After', String(retry));
  return r;
};

type Hit = { lat: string; lon: string; display_name?: string; display_place?: string; address?: Record<string, string> };
/** "Lochhausener Straße 229, 81249 München" from a LocationIQ result. */
export function label(h: Hit): string {
  const a = h.address ?? {}, street = a.road ? `${a.road}${a.house_number ? ' ' + a.house_number : ''}` : a.name || h.display_place || '';
  const town = [a.postcode, a.city || a.town || a.village || a.hamlet].filter(Boolean).join(' ');
  return [street, town].filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).join(', ') || h.display_name?.split(',').slice(0, 2).join(',').trim() || '';
}

export async function GET(req: Request) {
  const key = process.env.LOCATIONIQ_API_KEY;
  if (!key) return json({ error: 'not configured' }, 503);
  const u = new URL(req.url);
  if ([...u.searchParams.keys()].join(',') !== 'q') return json({ error: 'use ?q= only' }, 400);
  const q = u.searchParams.get('q')!.replace(/\s+/g, ' ').trim();
  if (q.length < 3 || q.length > 80 || q !== q.toLowerCase()) return json({ error: 'q: 3-80 characters, lower case' }, 400);

  const wait = (await clientWait(req, 'suggest', CLIENT_MAX, CLIENT_WINDOW_S)) || (await globalWait('suggest-all', GLOBAL_MAX, GLOBAL_WINDOW_S)) || (await takeSecond());
  if (wait) return json({ error: 'busy', retryAfter: wait }, 429, 0, wait);

  try {
    const r = await fetch(`https://api.locationiq.com/v1/autocomplete?key=${key}&q=${encodeURIComponent(q)}&limit=6&countrycodes=de&accept-language=de&normalizecity=1`,
      { signal: AbortSignal.timeout(4000) });
    if (r.status === 404) return json({ items: [] }, 200, 600); // "unable to geocode": nothing matches yet
    if (!r.ok) {
      // Status and, for a 429, which limit was hit. Nothing else: the URL (key, text) never goes into a log.
      const which = r.status === 429 ? /Rate Limited (Second|Minute|Day)/i.exec(await r.text().catch(() => ''))?.[0] : undefined;
      throw new Error(`LocationIQ HTTP ${r.status}${which ? ` (${which})` : ''}`);
    }
    const items = ((await r.json()) as Hit[]).map((h) => ({ lat: +h.lat, lng: +h.lon, label: label(h) })).filter((x) => x.label && Number.isFinite(x.lat));
    return json({ items }, 200, 3600);
  } catch (e) {
    await logServerError('api/suggest', e instanceof Error && e.message.startsWith('LocationIQ HTTP') ? e : new Error('LocationIQ unreachable'));
    return json({ error: 'upstream' }, 502);
  }
}
