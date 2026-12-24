import { describe, expect, it } from 'vitest';
import { csvCell, fmtInt, fmtPct, funnelRates, heatGrid, isMissingFn, peak, rangeFor, rangeForHours, rangeLabel, retentionRates, stickiness, summaryText, toCsv } from './format';

describe('format helpers', () => {
  it('formats numbers', () => {
    expect(fmtInt(12345.6)).toBe('12,346');
    expect(fmtInt(null)).toBe('–');
    expect(fmtPct(0.256)).toBe('26%');
    expect(fmtPct(null)).toBe('–');
  });
  it('builds a half-open range ending at next UTC midnight', () => {
    expect(rangeFor(7, Date.parse('2026-03-10T15:00:00Z'))).toEqual({ from: '2026-03-04T00:00:00.000Z', to: '2026-03-11T00:00:00.000Z' });
  });
  it('computes rates', () => {
    expect(stickiness({ dau: 5, mau: 20 })).toBe(0.25);
    expect(stickiness({ dau: 5, mau: 0 })).toBeNull();
    expect(retentionRates({ week: 'w', size: 10, e1: 10, r1: 4, e7: 0, r7: 0, e30: 0, r30: 0 })).toEqual({ d1: 0.4, d7: null, d30: null });
    const f = funnelRates([{ step: 'a', users: 10 }, { step: 'b', users: 5 }, { step: 'c', users: 1 }]);
    expect(f[2]).toMatchObject({ ofFirst: 0.1, ofPrev: 0.2 });
  });
  it('builds the heat grid and finds the peak', () => {
    const g = heatGrid([{ dow: 2, hour: 8, events: 5, users: 1 }, { dow: 9, hour: 1, events: 1, users: 1 }]);
    expect(g).toHaveLength(7);
    expect(g[2][8]).toBe(5);
    expect(peak(g)).toEqual({ dow: 2, hour: 8, n: 5 });
  });
  it('escapes CSV and writes sections', () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    const csv = toCsv({ content: [{ id: 'x', label: 'Aral, Köln', views: 3, users: 2, picks: 1 }], funnel: [{ step: 'Opened app', users: 4 }] });
    expect(csv.split('\n')[0]).toBe('section,key,metric,value');
    expect(csv).toContain('stations,x,label,"Aral, Köln"');
    expect(csv).toContain('funnel,Opened app,users,4');
  });
  it('writes a summary', () => {
    const s = summaryText({ overview: { users: 10, new_users: 4, sessions: 20, events: 100, price_views: 30, dau: 2, wau: 6, mau: 10, avg_session_min: 1.5, events_per_session: 5 } }, '30 days', false);
    expect(s).toContain('last 30 days');
    expect(s).toContain('stickiness 20%');
  });
  it('detects a missing RPC', () => {
    expect(isMissingFn({ code: 'PGRST202' })).toBe(true);
    expect(isMissingFn({ code: '42501', message: 'not authorised' })).toBe(false);
  });
});

describe('rangeForHours', () => {
  const now = Date.parse('2026-03-10T15:00:30Z');
  it('is a rolling window ending at the next minute for 4 hours and 1 day', () => {
    expect(rangeForHours(4, now)).toEqual({ from: '2026-03-10T11:01:00.000Z', to: '2026-03-10T15:01:00.000Z' });
    expect(rangeForHours(24, now)).toEqual({ from: '2026-03-09T15:01:00.000Z', to: '2026-03-10T15:01:00.000Z' });
  });
  it('uses whole UTC days from 3 days up, like rangeFor', () => {
    expect(rangeForHours(72, now)).toEqual(rangeFor(3, now));
    expect(rangeForHours(168, now)).toEqual(rangeFor(7, now));
  });
  it('labels the ranges', () => {
    expect([4, 24, 72, 720].map(rangeLabel)).toEqual(['4 hours', '1 day', '3 days', '30 days']);
  });
});
