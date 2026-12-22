import { describe, expect, it } from 'vitest';
import { clean, fingerprint, normalize } from './errlog';

describe('clean', () => {
  it('strips query strings and fragments from URLs (search text and coordinates live there)', () => {
    const out = clean('Failed https://nominatim.openstreetmap.org/search?q=Musterstra%C3%9Fe%2012&format=json#x and https://tanken-plum.vercel.app/api/fuel?lat=52.50&lng=13.40', 500);
    expect(out).toBe('Failed https://nominatim.openstreetmap.org/search and https://tanken-plum.vercel.app/api/fuel');
    expect(out).not.toMatch(/Muster|lat=|lng=|q=|#/);
  });
  it('keeps stack positions after the file name', () => {
    expect(clean('at f (https://tanken-plum.vercel.app/assets/index-ab12.js:1:2345)', 500)).toBe('at f (https://tanken-plum.vercel.app/assets/index-ab12.js:1:2345)');
  });
  it('replaces e-mail addresses and control characters', () => {
    expect(clean('mail me at someone@example.com\u0000 now', 500)).toBe('mail me at [email] now');
  });
  it('truncates and tolerates non-strings', () => {
    expect(clean('x'.repeat(1000), 300)).toHaveLength(300);
    expect(clean(undefined, 10)).toBe('');
    expect(clean(42, 10)).toBe('42');
  });
});

describe('fingerprint', () => {
  const base = { source: 'server' as const, area: 'api/push-check', message: 'push send failed: 401' };
  it('is stable and short', () => {
    expect(fingerprint(base)).toBe(fingerprint({ ...base }));
    expect(fingerprint(base)).toMatch(/^[0-9a-f]{24}$/);
  });
  it('groups messages that differ only by ids or long numbers', () => {
    const a = fingerprint({ ...base, message: 'station 4f1f1c2a-0000-4000-8000-000000000001 missing at 1766400000000' });
    const b = fingerprint({ ...base, message: 'station 9a2b3c4d-1111-4111-8111-000000000002 missing at 1766400099999' });
    expect(a).toBe(b);
  });
  it('keeps different status codes, areas and sources apart', () => {
    expect(fingerprint({ ...base, message: 'push send failed: 503' })).not.toBe(fingerprint(base));
    expect(fingerprint({ ...base, area: 'api/push' })).not.toBe(fingerprint(base));
    expect(fingerprint({ ...base, source: 'client' })).not.toBe(fingerprint(base));
  });
  it('normalize only touches ids and long digit runs', () => {
    expect(normalize('HTTP 502 for 12345678')).toBe('http 502 for <n>');
  });
});
