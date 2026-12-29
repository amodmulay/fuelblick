// Station shape shared by api/fuel.ts and api/hours-backfill.ts (rows of tanken_fuel_cache keys s_<id>).
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Opening hours rarely change, so they are re-read from Tankerkönig (detail.php) only once a month per station. */
export const HOURS_MAX_S = 30 * 86400;

export const num = (v: unknown) => (typeof v === 'number' ? v : null);

export const station = (s: any, at: string) => ({
  id: s.id, name: s.name, brand: s.brand, street: s.street, house_number: s.houseNumber ?? '',
  post_code: String(s.postCode ?? ''), place: s.place, lat: s.lat, lng: s.lng,
  e5: num(s.e5), e10: num(s.e10), diesel: num(s.diesel), is_open: !!s.isOpen, price_at: at, dist: s.dist ?? 0,
  // Opening hours only come from detail.php (single station), never from the area list.
  ...(Array.isArray(s.openingTimes) ? {
    hours: {
      wholeDay: !!s.wholeDay,
      times: s.openingTimes.map((t: any) => ({ text: String(t.text ?? ''), start: String(t.start ?? ''), end: String(t.end ?? '') })),
      overrides: Array.isArray(s.overrides) ? s.overrides.map(String) : [],
    },
  } : {}),
});


/** True when a stored station has no hours yet (never fetched with detail.php) or they are older than HOURS_MAX_S. */
export const hoursStale = (metaAt: string | null | undefined, now: number) =>
  !metaAt || !Number.isFinite(Date.parse(metaAt)) || (now - Date.parse(metaAt)) / 1000 >= HOURS_MAX_S;
