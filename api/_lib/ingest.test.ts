import { describe, expect, it, vi } from 'vitest';
import { handleTrack, MIN_KEY, rateLimiter, type IngestDeps, type Row } from './ingest';
import { isBot, parseUA } from './ua';

const NOW = Date.parse('2026-06-01T12:00:00Z');
const CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const ev = (o: Record<string, unknown> = {}) => ({ name: 'app_open', ts: new Date(NOW).toISOString(), session_id: 'sess-0001', path: '/', props: {}, ...o });

function deps(over: Partial<IngestDeps> = {}) {
  const rows: Row[] = [];
  const d: IngestDeps = { insert: vi.fn(async (r: Row[]) => void rows.push(...r)), verifyUser: vi.fn(async () => null), now: () => NOW, allow: () => true, ...over };
  return { d, rows };
}
const req = (body: unknown, headers: Record<string, string> = {}) => new Request('https://x/api/track', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'user-agent': CHROME, 'x-forwarded-for': '1.2.3.4', 'x-vercel-ip-country': 'DE', 'x-vercel-ip-country-region': 'BY', 'x-vercel-ip-city': 'M%C3%BCnchen', ...headers },
});

describe('handleTrack', () => {
  it('stores valid events with geo and UA, never the IP', async () => {
    const { d, rows } = deps();
    const r = await handleTrack(req({ anon_id: 'anon-0001', events: [ev(), ev({ name: 'price_view', content_id: 'abc-123' })] }), d);
    expect(r.status).toBe(200);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ anon_id: 'anon-0001', country: 'DE', region: 'BY', city: 'München', device: 'mobile', os: 'Android', browser: 'Chrome', user_id: null });
    expect(JSON.stringify(rows)).not.toContain('1.2.3.4');
  });
  it('drops unknown names, oversized props and stale timestamps', async () => {
    const { d, rows } = deps();
    const r = await handleTrack(req({ anon_id: 'anon-0001', events: [
      ev({ name: 'evil' }), ev({ props: { x: 'a'.repeat(3000) } }), ev({ ts: new Date(NOW - 30 * 86_400_000).toISOString() }), ev(),
    ] }), d);
    expect(await r.json()).toEqual({ accepted: 1, dropped: 3 });
    expect(rows).toHaveLength(1);
  });
  it('rejects more than 50 events, bad ids and bad json', async () => {
    const { d } = deps();
    expect((await handleTrack(req({ anon_id: 'anon-0001', events: Array.from({ length: 51 }, () => ev()) }), d)).status).toBe(400);
    expect((await handleTrack(req({ anon_id: '<x>', events: [ev()] }), d)).status).toBe(400);
    expect((await handleTrack(req('{nope'), d)).status).toBe(400);
  });
  it('ignores bots without storing', async () => {
    const { d } = deps();
    const r = await handleTrack(req({ anon_id: 'anon-0001', events: [ev()] }, { 'user-agent': 'Googlebot/2.1' }), d);
    expect(r.status).toBe(204);
    expect(d.insert).not.toHaveBeenCalled();
  });
  it('rate limits', async () => {
    const { d } = deps({ allow: () => false });
    expect((await handleTrack(req({ anon_id: 'anon-0001', events: [ev()] }), d)).status).toBe(429);
  });
  it('keeps user_id only when the token verifies', async () => {
    const ok = deps({ verifyUser: async (t) => (t === 'good' ? 'user-1' : null) });
    await handleTrack(req({ anon_id: 'anon-0001', token: 'good', events: [ev()] }), ok.d);
    await handleTrack(req({ anon_id: 'anon-0001', token: 'forged', events: [ev()] }), ok.d);
    expect(ok.rows.map((r) => r.user_id)).toEqual(['user-1', null]);
  });
  it('returns 502 when the store fails so the client retries', async () => {
    const { d } = deps({ insert: async () => { throw new Error('down'); } });
    expect((await handleTrack(req({ anon_id: 'anon-0001', events: [ev()] }), d)).status).toBe(502);
  });
});

describe('helpers', () => {
  it('parses UAs', () => {
    expect(parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'))
      .toEqual({ device: 'mobile', os: 'iOS', browser: 'Safari' });
    expect(parseUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0'))
      .toEqual({ device: 'desktop', os: 'Windows', browser: 'Edge' });
    expect(isBot('')).toBe(true);
    expect(isBot(CHROME)).toBe(false);
  });
  it('rate limiter resets per window', () => {
    let t = 0;
    const allow = rateLimiter(2, 1000, () => t);
    expect([allow('a'), allow('a'), allow('a'), allow('b')]).toEqual([true, true, false, true]);
    t = 1000;
    expect(allow('a')).toBe(true);
  });
});

describe('minimum level (no anon_id)', () => {
  it('stores only minimum events, with no ids, under the shared rate-limit key', async () => {
    const keys: string[] = [];
    const { d, rows } = deps({ allow: (k: string) => { keys.push(k); return true; } });
    const { session_id: _s, ...noSession } = ev({ name: 'price_view' });
    void _s;
    const r = await handleTrack(req({ token: 'good', events: [noSession, ev({ name: 'fuel_change' })] }), d);
    expect(await r.json()).toEqual({ accepted: 1, dropped: 1 });
    expect(rows[0]).toMatchObject({ name: 'price_view', anon_id: null, session_id: null, user_id: null });
    expect(keys).toEqual([MIN_KEY]);
    expect(d.verifyUser).not.toHaveBeenCalled();
  });
});

describe('electricity events', () => {
  it('parking_view counts at the minimum level', async () => {
    const { session_id: _s, ...e } = ev({ name: 'parking_view', props: { sites: 5, live: 1 } }); void _s;
    const min = deps();
    await handleTrack(req({ events: [e] }), min.d);
    expect(min.rows.map((r) => r.name)).toEqual(['parking_view']);
  });
  it('ev_view counts at the minimum level, mode_change only with an id', async () => {
    const mk = (name: string) => { const { session_id: _s, ...e } = ev({ name, props: { sites: 5, priced: 3 } }); void _s; return e; };
    const min = deps();
    await handleTrack(req({ events: [mk('ev_view'), mk('mode_change')] }), min.d);
    expect(min.rows.map((r) => r.name)).toEqual(['ev_view']);
    const full = deps();
    await handleTrack(req({ anon_id: 'anon-0001', events: [ev({ name: 'ev_view' }), ev({ name: 'mode_change' })] }), full.d);
    expect(full.rows.map((r) => r.name)).toEqual(['ev_view', 'mode_change']);
  });
});

describe('install prompt counters', () => {
  it('stores installed / install_later without any id or place, at both consent levels', async () => {
    const mk = (name: string) => { const { session_id: _s, ...e } = ev({ name, content_id: 'abc-123', props: {} }); void _s; return e; };
    const geo = { 'x-vercel-ip-country': 'DE', 'x-vercel-ip-city': 'Berlin' };
    const full = deps();
    await handleTrack(req({ anon_id: 'anon-0001', token: 'good', events: [ev({ name: 'installed' }), ev({ name: 'install_later' })] }, geo), full.d);
    expect(full.rows).toHaveLength(2);
    for (const r of full.rows) expect(r).toMatchObject({ anon_id: null, session_id: null, user_id: null, content_id: null, country: null, region: null, city: null });
    const min = deps();
    await handleTrack(req({ events: [mk('installed'), mk('install_later')] }, geo), min.d);
    expect(min.rows.map((r) => r.name)).toEqual(['installed', 'install_later']);
    expect(min.rows[0]).toMatchObject({ country: null, city: null, anon_id: null });
  });
});
