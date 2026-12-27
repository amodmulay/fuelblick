import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../parking';
import { livePlace, mergePlaces, openSources, type ApiSite, type Place } from './parking';

const now = Date.now();
const site = (o: Partial<ApiSite> = {}): ApiSite => ({ id: 5, source_id: 2, name: 'Tiefgarage', type: 'UNDERGROUND', lat: 48.15, lon: 11.55, capacity: 266, max_height: 200, realtime_free_capacity: 104, realtime_data_updated_at: new Date(now - 60_000).toISOString(), ...o });

describe('parking helpers', () => {
  it('shows occupancy only while it is recent', () => {
    expect(livePlace(site(), now)).toMatchObject({ id: 'm5', free: 104, cap: 266, height: 200 });
    for (const t of ['2022-12-09T13:18:00Z', '1970-01-01T00:00:00Z', null]) expect(livePlace(site({ realtime_data_updated_at: t }), now)).not.toHaveProperty('free');
    expect(livePlace(site({ type: 'ON_STREET' }), now)).toBeNull();
  });
  it('uses only sources with an open licence', () => {
    const l = (id: number, attribution_license: string | null) => ({ id, uid: `s${id}`, name: `S${id}`, attribution_license });
    expect([...openSources([l(1, 'CC BY 4.0'), l(2, 'dl-de/by-2-0'), l(3, null), l(4, ''), l(5, 'Nutzungsbedingungen der Toll Collect GmbH')]).keys()]).toEqual([1, 2]);
  });
  it('replaces the nearest OSM entry of the same sort and keeps its details', () => {
    const o = (id: string, lat: number, kind: Place['kind']): Place => ({ id, lat, lng: 11.55, name: id, kind, fee: true });
    const r = mergePlaces([o('w1', 48.1502, 'garage'), o('w2', 48.1501, 'surface'), o('w3', 48.16, 'garage')], [livePlace(site(), now)!]);
    expect(r.map((p) => p.id)).toEqual(['m5', 'w2', 'w3']);
    expect(r[0]).toMatchObject({ fee: true, free: 104 });
  });
});

describe('/api/parking', () => {
  const ROW = { osm_id: 'w9', lat: 48.16, lng: 11.56, name: '', kind: 'surface', pr: false, cap: 40, fee: null, height: null };
  let fail: string[] = [];
  beforeEach(() => {
    fail = [];
    vi.stubEnv('SUPABASE_URL', 'https://sb.test'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 's');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      if (fail.some((f) => u.includes(f))) return new Response('{}', { status: 500 });
      if (u.includes('parking_near')) return Response.json([ROW]);
      if (u.includes('/sources')) return Response.json({ items: [{ id: 2, uid: 'freiburg', attribution_license: 'dl-de/by-2-0', attribution_contributor: 'Stadt Freiburg' }] });
      if (u.includes('/parking-sites')) return Response.json({ items: [site(), site({ id: 6, source_id: 7 })] });
      return Response.json(0);
    }));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const ask = (q = 'lat=48.15&lng=11.55') => GET(new Request(`https://x/api/parking?${q}`));

  it('joins both halves and drops sites without an open licence', async () => {
    const r = await ask(), b = await r.json();
    expect(b.places.map((p: Place) => p.id)).toEqual(['m5', 'w9']);
    expect(b.by).toEqual(['Stadt Freiburg']);
    expect(r.headers.get('CDN-Cache-Control')).toContain('s-maxage=300');
  });
  it('serves the other half for a minute when one fails, and 502 uncached when both do', async () => {
    fail = ['/parking-sites'];
    const r = await ask();
    expect((await r.json()).places.map((p: Place) => p.id)).toEqual(['w9']);
    expect(r.headers.get('CDN-Cache-Control')).toContain('s-maxage=60');
    fail = ['/parking-sites', 'parking_near'];
    const e = await ask();
    expect([e.status, e.headers.get('CDN-Cache-Control')]).toEqual([502, 'no-store']);
  });
  it('rejects off-grid and extra parameters', async () => {
    for (const x of ['lat=48.13&lng=11.55', 'lat=48.15&lng=11.55&x=1']) expect((await ask(x)).status).toBe(400);
  });
});
