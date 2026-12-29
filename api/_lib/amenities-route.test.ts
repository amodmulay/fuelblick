import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../amenities';

const HOST = 'https://sb.test';
const ROWS = [
  { lat: 48.2, lng: 11.6, brand: 'Shell', items: ['cafe', 'toilets', 'bogus'], shop: null },
  { lat: 48.15027, lng: 11.55, brand: 'Aral', items: ['shop'], shop: 'REWE To Go' },
];
const META = [{ imported_at: '2026-12-01T03:00:00.000Z' }];
const req = (q: string) => new Request(`https://x/api/amenities?${q}`);

// Answers by table name: rows, meta, or the error log (called when the handler fails).
function stub(answers: { rows?: unknown; meta?: unknown; status?: number }) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    calls.push(String(u));
    if (answers.status) return new Response('{}', { status: answers.status });
    if (String(u).includes('tanken_station_amenities')) return new Response(JSON.stringify(answers.rows ?? ROWS));
    if (String(u).includes('tanken_amenities_meta')) return new Response(JSON.stringify(answers.meta ?? META));
    return new Response('null', { status: 200 });
  }));
  return calls;
}

describe('/api/amenities', () => {
  let calls: string[] = [];
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', HOST);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 's');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    calls = stub({});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('maps stored rows nearest first, with the import time as at and a CDN header', async () => {
    const r = await GET(req('lat=48.15&lng=11.55'));
    expect(r.status).toBe(200);
    expect(r.headers.get('CDN-Cache-Control')).toContain('s-maxage=86400');
    const body = await r.json();
    expect(body.at).toBe(META[0].imported_at);
    expect(body.anchors).toEqual([
      { lat: 48.15027, lng: 11.55, brand: 'Aral', items: ['shop'], shop: 'REWE To Go' },
      { lat: 48.2, lng: 11.6, brand: 'Shell', items: ['cafe', 'toilets'] },
    ]);
    expect(body.anchors[1]).not.toHaveProperty('shop');
  });

  it('reads the 0.05° cells around the point', async () => {
    await GET(req('lat=48.15&lng=11.55'));
    const q = calls[0];
    for (const part of ['cell_lat=gte.961', 'cell_lat=lte.964', 'cell_lng=gte.228', 'cell_lng=lte.233']) expect(q).toContain(part);
  });

  it.each(['lat=48.1&lng=11.55', 'lat=48.15&lng=11.55&x=1', 'lat=46.00&lng=11.55', 'lat=48.15&lng=16.00', 'lat=48.17&lng=11.55'])(
    'rejects %s with 400 and calls nothing',
    async (q) => {
      const r = await GET(req(q));
      expect(r.status).toBe(400);
      expect(calls).toHaveLength(0);
    },
  );

  it('returns an uncached empty list when no import has run yet', async () => {
    calls = stub({ meta: [] });
    const r = await GET(req('lat=48.15&lng=11.55'));
    expect(await r.json()).toEqual({ anchors: [] });
    expect(r.headers.get('CDN-Cache-Control')).toBe('no-store');
  });

  it('gives 200 with an uncached empty list when Supabase fails', async () => {
    calls = stub({ status: 500 });
    const r = await GET(req('lat=48.15&lng=11.55'));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ anchors: [] });
    expect(r.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(console.error).toHaveBeenCalled();
  });

  it('gives 200 with an empty list when Supabase is not configured', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    calls = stub({});
    const r = await GET(req('lat=48.15&lng=11.55'));
    expect(await r.json()).toEqual({ anchors: [] });
    expect(r.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(calls.some((u) => u.includes('tanken_station_amenities'))).toBe(false);
  });

  it('only ever calls the configured Supabase host', async () => {
    await GET(req('lat=48.15&lng=11.55'));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((u) => u.startsWith(`${HOST}/`))).toBe(true);
  });
});
