// Tankerkönig proxy. The key lives only in the Vercel env var TANKERKOENIG_API_KEY (never sent to clients).
// Rate rules are respected by Vercel's CDN cache: each response is cached for 5 minutes (s-maxage=300),
// and the client may only ask for grid-snapped areas (0.05°, ~5 km cells) or single station ids, so every
// user in a cell shares one cached response and upstream sees at most one call per cell/station per 5 minutes.
const API = 'https://creativecommons.tankerkoenig.de/json';
const CELL = 0.05, RAD = 7;

const json = (body: unknown, status = 200, cache = true) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      // CDN-only caching; browsers handle their own 60 s cache in the app.
      'CDN-Cache-Control': cache && status === 200 ? 'public, s-maxage=300, stale-while-revalidate=60' : 'no-store',
    },
  });
// Counts each real upstream call in Supabase (for the /admin dashboard). Best effort: never blocks or fails a response.
async function logCall(kind: 'list' | 'detail', ok: boolean) {
  const url = process.env.SUPABASE_URL, sk = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !sk) return;
  await fetch(`${url}/rest/v1/upstream_calls`, {
    method: 'POST',
    headers: { apikey: sk, Authorization: `Bearer ${sk}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ kind, ok }),
    signal: AbortSignal.timeout(1500),
  }).catch(() => {});
}
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const onGrid = (v: number) => Math.abs(v / CELL - Math.round(v / CELL)) < 1e-6;

/* eslint-disable @typescript-eslint/no-explicit-any */
const station = (s: any, now: string) => ({
  id: s.id, name: s.name, brand: s.brand, street: s.street, house_number: s.houseNumber ?? '',
  post_code: String(s.postCode ?? ''), place: s.place, lat: s.lat, lng: s.lng,
  e5: num(s.e5), e10: num(s.e10), diesel: num(s.diesel), is_open: !!s.isOpen, price_at: now, dist: s.dist ?? 0,
  // Opening hours only come from detail.php (single station), never from the area list.
  ...(Array.isArray(s.openingTimes) ? {
    hours: {
      wholeDay: !!s.wholeDay,
      times: s.openingTimes.map((t: any) => ({ text: String(t.text ?? ''), start: String(t.start ?? ''), end: String(t.end ?? '') })),
      overrides: Array.isArray(s.overrides) ? s.overrides.map(String) : [],
    },
  } : {}),
});

export async function GET(req: Request) {
  const key = process.env.TANKERKOENIG_API_KEY;
  if (!key) return json({ error: 'not configured' }, 500, false);
  const u = new URL(req.url);
  const now = new Date().toISOString();

  const id = u.searchParams.get('id');
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad id' }, 400, false);
    const j: any = await fetch(`${API}/detail.php?id=${id}&apikey=${key}`).then((r) => r.json()).catch(() => null);
    await logCall('detail', !!j?.ok);
    if (!j?.ok) return json({ error: 'upstream' }, 502, false);
    return json({ station: station(j.station, now) });
  }

  const lat = Number(u.searchParams.get('lat')), lng = Number(u.searchParams.get('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !onGrid(lat) || !onGrid(lng)) {
    return json({ error: 'lat/lng must be snapped to 0.05' }, 400, false);
  }
  const j: any = await fetch(`${API}/list.php?lat=${lat}&lng=${lng}&rad=${RAD}&sort=dist&type=all&apikey=${key}`)
    .then((r) => r.json()).catch(() => null);
  await logCall('list', !!j?.ok);
  if (!j?.ok) return json({ error: 'upstream' }, 502, false);
  return json({ stations: j.stations.map((s: any) => station(s, now)), servedAt: now });
}
