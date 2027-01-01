import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, label } from '../suggest';

const hit = { lat: '48.1', lon: '11.5', address: { road: 'Lochhausener Straße', house_number: '229', postcode: '81249', city: 'München' } };

describe('/api/suggest', () => {
  const urls: string[] = [];
  const mock = (rate = 0, up: () => Response = () => new Response(JSON.stringify([hit]))) => vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    urls.push(String(u));
    if (String(u).includes('rpc/rate_hit')) return new Response(String(rate));
    return up();
  }));
  beforeEach(() => { vi.stubEnv('LOCATIONIQ_API_KEY', 'secret-key'); vi.stubEnv('SUPABASE_URL', 'https://sb.test'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 's'); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); urls.length = 0; });
  const ask = (q: string) => GET(new Request(`https://x/api/suggest?q=${encodeURIComponent(q)}`, { headers: { 'x-forwarded-for': '1.2.3.4' } }));

  it('maps results and never puts the key in the answer', async () => {
    mock();
    const r = await ask('lochhausener');
    const body = await r.text();
    expect(r.status).toBe(200);
    expect(JSON.parse(body).items[0]).toEqual({ lat: 48.1, lng: 11.5, label: 'Lochhausener Straße 229, 81249 München' });
    expect(body).not.toContain('secret-key');
  });
  it('rejects odd input without calling LocationIQ; 503 without a key', async () => {
    mock();
    expect((await ask('ab')).status).toBe(400);
    expect((await ask('Lochhausener')).status).toBe(400); // lower case only, so the CDN key is canonical
    expect(urls.some((u) => u.includes('locationiq'))).toBe(false);
    vi.stubEnv('LOCATIONIQ_API_KEY', '');
    expect((await ask('lochhausener')).status).toBe(503);
  });
  it('429 when the limit is used up, 502 and no text or key logged when LocationIQ fails', async () => {
    mock(30);
    expect((await ask('lochhausener')).status).toBe(429);
    mock(0, () => new Response('x', { status: 500 }));
    expect((await ask('lochhausener')).status).toBe(502);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/secret-key|lochhausener/);
  });
  it('waits for a free second, and gives up without calling LocationIQ when none comes', async () => {
    const seconds = (answers: number[]) => vi.stubGlobal('fetch', vi.fn(async (u: string, o?: RequestInit) => {
      urls.push(String(u));
      if (!String(u).includes('rpc/rate_hit')) return new Response(JSON.stringify([hit]));
      return new Response(String(String(o?.body).includes('suggest-sec') ? answers.shift() ?? 1 : 0));
    }));
    seconds([1, 0]);
    expect((await ask('lochhausener')).status).toBe(200);
    urls.length = 0;
    seconds([1, 1, 1]);
    const r = await ask('lochhausener');
    expect([r.status, r.headers.get('Retry-After')]).toEqual([429, '1']);
    expect(urls.some((u) => u.includes('locationiq'))).toBe(false);
  });
  it('logs which LocationIQ limit was hit', async () => {
    mock(0, () => new Response('{"error":"Rate Limited Second"}', { status: 429 }));
    expect((await ask('lochhausener')).status).toBe(502);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain('LocationIQ HTTP 429 (Rate Limited Second)');
  });
  it('label falls back to the name', () => { expect(label({ lat: '1', lon: '2', display_name: 'Berlin, Deutschland' })).toBe('Berlin, Deutschland'); });
});
