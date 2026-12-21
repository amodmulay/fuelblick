import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './fuel';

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
