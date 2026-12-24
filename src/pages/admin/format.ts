// Pure helpers for the admin dashboard: formatting, ranges, rates, summary text and CSV. No DOM, no I/O.

export type KV = { k: string; users: number; events?: number };
export type Overview = {
  users: number; new_users: number; sessions: number; events: number; price_views: number;
  dau: number; wau: number; mau: number; avg_session_min: number; events_per_session: number;
  /** Opens / price views at the Minimum level (no id); absent until migration 4 is applied. */
  min_opens?: number; full_opens?: number; min_price_views?: number;
};
export type Day = { day: string; users: number; sessions: number; price_views: number; new_users: number };
export type Content = { id: string; label: string | null; address?: string | null; views: number; users: number; picks: number };
export type HourCell = { dow: number; hour: number; events: number; users: number };
export type Cohort = { week: string; size: number; e1: number; r1: number; e7: number; r7: number; e30: number; r30: number };
export type Step = { step: string; users: number };
export type Geo = { countries: KV[]; regions: KV[]; cities: KV[] };
export type Devices = { device: KV[]; os: KV[]; browser: KV[]; fuel: KV[]; mode: KV[] };
export type Features = { events: KV[]; clicks: KV[] };

export type DashData = Partial<{
  overview: Overview; daily: Day[]; content: Content[]; geo: Geo; devices: Devices;
  features: Features; hours: HourCell[]; retention: Cohort[]; funnel: Step[];
}>;

const de = (d: number) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: d, minimumFractionDigits: 0 });
export const fmtInt = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '–' : de(0).format(Math.round(n)));
export const fmtNum = (n: number | null | undefined, d = 1) => (n == null || !Number.isFinite(n) ? '–' : de(d).format(n));
export const fmtPct = (n: number | null | undefined, d = 0) => (n == null || !Number.isFinite(n) ? '–' : `${de(d).format(n * 100)}%`);

/** Half-open [from, to) ending at the next UTC midnight, covering `days` days. */
export function rangeFor(days: number, now: number): { from: string; to: string } {
  const end = new Date(now); end.setUTCHours(24, 0, 0, 0);
  const start = new Date(end.getTime() - days * 86_400_000);
  return { from: start.toISOString(), to: end.toISOString() };
}

/** Range choices in hours: 4 h, 1 day, 3 days, 7, 30 and 90 days. */
export const RANGES = [4, 24, 72, 168, 720, 2160];
export const rangeLabel = (h: number) => (h < 24 ? `${h} hours` : h === 24 ? '1 day' : `${h / 24} days`);
/** Up to 1 day: the rolling window ending now (a day-aligned one would be nearly empty in the morning). Longer: whole UTC days (rangeFor). */
export function rangeForHours(hours: number, now: number): { from: string; to: string } {
  if (hours > 24) return rangeFor(hours / 24, now);
  const to = new Date(Math.ceil((now + 1) / 60_000) * 60_000);
  return { from: new Date(to.getTime() - hours * 3_600_000).toISOString(), to: to.toISOString() };
}

export const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
export const stickiness = (o: Pick<Overview, 'dau' | 'mau'>) => ratio(o.dau, o.mau);

export function retentionRates(c: Cohort) {
  return { d1: ratio(c.r1, c.e1), d7: ratio(c.r7, c.e7), d30: ratio(c.r30, c.e30) };
}

/** Each funnel step as share of the first step and of the previous step. */
export function funnelRates(steps: Step[]) {
  const first = steps[0]?.users ?? 0;
  return steps.map((s, i) => ({ ...s, ofFirst: ratio(s.users, first), ofPrev: i ? ratio(s.users, steps[i - 1].users) : null }));
}

/** 7 x 24 grid (rows Monday..Sunday) of event counts. */
export function heatGrid(cells: HourCell[]): number[][] {
  const g = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const c of cells) if (c.dow >= 0 && c.dow < 7 && c.hour >= 0 && c.hour < 24) g[c.dow][c.hour] += c.events;
  return g;
}

export const peak = (g: number[][]) => {
  let best = { dow: -1, hour: -1, n: 0 };
  g.forEach((row, d) => row.forEach((n, h) => { if (n > best.n) best = { dow: d, hour: h, n }; }));
  return best;
};
export const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function summaryText(d: DashData, range: string, includeAdmins: boolean): string {
  const o = d.overview;
  const lines = [`Tanken analytics, last ${range}${includeAdmins ? ' (including my own events)' : ''}`];
  if (o) {
    lines.push(
      `Users ${fmtInt(o.users)}, new ${fmtInt(o.new_users)}, sessions ${fmtInt(o.sessions)}, price views ${fmtInt(o.price_views)}.`,
      `DAU ${fmtNum(o.dau)}, WAU ${fmtInt(o.wau)}, MAU ${fmtInt(o.mau)}, stickiness ${fmtPct(stickiness(o))}.`,
      `Avg session ${fmtNum(o.avg_session_min)} min, ${fmtNum(o.events_per_session)} events per session.`,
    );
    if (o.min_opens != null && o.full_opens != null) {
      lines.push(`App opens ${fmtInt(o.min_opens + o.full_opens)} (${fmtPct(ratio(o.full_opens, o.min_opens + o.full_opens))} with full stats).`);
    }
  }
  const top = d.content?.slice(0, 3).map((c) => `${c.label ?? c.id} (${fmtInt(c.views)})`);
  if (top?.length) lines.push(`Top stations: ${top.join(', ')}.`);
  if (d.hours?.length) { const p = peak(heatGrid(d.hours)); if (p.n) lines.push(`Busiest hour: ${DOW[p.dow]} ${String(p.hour).padStart(2, '0')}:00.`); }
  const c = d.geo?.countries?.[0];
  if (c) lines.push(`Top country: ${c.k} (${fmtInt(c.users)} users).`);
  if (d.funnel?.length) lines.push('Funnel: ' + funnelRates(d.funnel).map((s) => `${s.step} ${fmtInt(s.users)}`).join(' → ') + '.');
  return lines.join('\n');
}

export const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One long table: section, key, metric, value. */
export function toCsv(d: DashData): string {
  const rows: unknown[][] = [['section', 'key', 'metric', 'value']];
  const add = (s: string, k: string, m: string, v: unknown) => rows.push([s, k, m, v]);
  if (d.overview) for (const [m, v] of Object.entries(d.overview)) add('overview', '', m, v);
  for (const x of d.daily ?? []) for (const m of ['users', 'sessions', 'price_views', 'new_users'] as const) add('daily', x.day, m, x[m]);
  for (const x of d.content ?? []) { add('stations', x.id, 'label', x.label); add('stations', x.id, 'address', x.address ?? ''); add('stations', x.id, 'views', x.views); add('stations', x.id, 'users', x.users); add('stations', x.id, 'picks', x.picks); }
  for (const [g, list] of Object.entries(d.geo ?? {})) for (const x of list as KV[]) add(`geo_${g}`, x.k, 'users', x.users);
  for (const [g, list] of Object.entries(d.devices ?? {})) for (const x of list as KV[]) add(`devices_${g}`, x.k, 'users', x.users);
  for (const [g, list] of Object.entries(d.features ?? {})) for (const x of list as KV[]) { add(`features_${g}`, x.k, 'events', x.events); add(`features_${g}`, x.k, 'users', x.users); }
  for (const x of d.hours ?? []) add('hours', `${DOW[x.dow]} ${x.hour}`, 'events', x.events);
  for (const x of d.retention ?? []) { const r = retentionRates(x); add('retention', x.week, 'size', x.size); add('retention', x.week, 'd1', r.d1); add('retention', x.week, 'd7', r.d7); add('retention', x.week, 'd30', r.d30); }
  for (const x of d.funnel ?? []) add('funnel', x.step, 'users', x.users);
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

/** Postgres / PostgREST error that means the function does not exist yet. */
export const isMissingFn = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist/i.test(e.message ?? ''));
