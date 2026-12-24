import { describe, expect, it } from 'vitest';
import { hoursStale } from './_lib/station';
import { nextStale } from './hours-backfill';

const now = Date.parse('2026-12-24T12:00:00Z');
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();

describe('hoursStale', () => {
  it('is stale when never fetched, unreadable, or 30+ days old', () => {
    expect(hoursStale(null, now)).toBe(true);
    expect(hoursStale('garbage', now)).toBe(true);
    expect(hoursStale(ago(31), now)).toBe(true);
    expect(hoursStale(ago(29), now)).toBe(false);
  });
});

describe('nextStale', () => {
  it('returns the first station in list order that needs its hours', () => {
    const have = new Map<string, string | null>([['a', ago(2)], ['b', ago(40)], ['c', null]]);
    expect(nextStale(['a', 'b', 'c'], have, now)).toBe('b');
    expect(nextStale(['a', 'x'], have, now)).toBe('x'); // no stored row at all
    expect(nextStale(['a'], have, now)).toBeNull();
  });
});
