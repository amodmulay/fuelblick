import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../fuel';

// Supabase answers like a database without migration 0008 (PostgREST 404 for missing tables/functions).
describe('/api/fuel without the gate tables', () => {
  const calls: string[] = [];
  beforeEach(() => {
    vi.stubEnv('TANKERKOENIG_API_KEY', 'k');
    vi.stubEnv('SUPABASE_URL', 'https://sb.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 's');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      calls.push(String(u));
      return new Response('{"code":"PGRST205"}', { status: 404 });
    }));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); calls.length = 0; });

  it('fails closed with a logged 503 and never calls Tankerkönig', async () => {
    for (const q of ['lat=48.15&lng=11.55', 'id=e6d75bd3-6c9d-4883-869e-bba46bb3dc79']) {
      const r = await GET(new Request(`https://x/api/fuel?${q}`));
      expect(r.status).toBe(503);
      expect(r.headers.get('Retry-After')).toBe('60');
    }
    expect(calls.some((u) => u.includes('tankerkoenig'))).toBe(false);
    expect(console.error).toHaveBeenCalled();
  });
});

// First impression: the minute's budget is used and this cell was never fetched.
describe('/api/fuel first load without a free token', () => {
  const upstream: string[] = [];
  const stations = [{ id: 'a', lat: 48.15, lng: 11.56, name: 'N', brand: 'B', street: 'S', house_number: '1', post_code: '80331', place: 'M', e5: 1.8, e10: 1.7, diesel: 1.6, is_open: true }];
  // `cells`: cached area rows; `reserve`: seconds rate_hit answers for the first-load reserve (0 = allowed).
  const mock = (cells: Record<string, unknown[]>, reserve: number) => vi.stubGlobal('fetch', vi.fn(async (u: string, init?: { body?: string }) => {
    const url = String(u), body = init?.body ?? '';
    const ok = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    if (url.includes('tankerkoenig')) { upstream.push(url); return ok({ ok: true, stations }); }
    if (url.includes('rpc/take_upstream')) return ok(30);
    if (url.includes('rpc/rate_hit')) return ok(body.includes('first-load') ? reserve : 0);
    if (url.includes('key=like.a_*')) return ok(Object.keys(cells).map((key) => ({ key })));
    const m = /key=eq\.(a_[\d._]+)/.exec(url);
    if (m) return ok(cells[m[1]] ? [{ key: m[1], body: cells[m[1]], fetched_at: '2026-01-01T00:00:00Z' }] : []);
    return ok([]);
  }));
  beforeEach(() => {
    vi.stubEnv('TANKERKOENIG_API_KEY', 'k'); vi.stubEnv('SUPABASE_URL', 'https://sb.test'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 's');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); upstream.length = 0; });

  it('serves the nearest cached area, no upstream call', async () => {
    mock({ 'a_48.25_11.75': stations }, 0);
    const r = await GET(new Request('https://x/api/fuel?lat=48.15&lng=11.55'));
    expect(r.status).toBe(200);
    expect((await r.json()).stations).toHaveLength(1);
    expect(upstream).toHaveLength(0);
  });
  it('with nothing cached nearby, one reserve call is allowed; when the reserve is spent it is a 429', async () => {
    mock({ 'a_53.50_10.00': stations }, 0);
    expect((await GET(new Request('https://x/api/fuel?lat=48.15&lng=11.55'))).status).toBe(200);
    expect(upstream).toHaveLength(1);
    upstream.length = 0;
    mock({}, 1800);
    expect((await GET(new Request('https://x/api/fuel?lat=48.15&lng=11.55'))).status).toBe(429);
    expect(upstream).toHaveLength(0);
  });
});
