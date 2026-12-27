// Private analytics dashboard at /admin. Lazy-loaded; the only place that loads supabase-js.
// Data comes only from security-definer RPCs that check is_admin() first.
import { createClient, type Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import '../styles/admin.css';
import { Bars, Heatmap, LineChart } from './admin/charts';
import {
  DOW, fmtInt, fmtNum, fmtPct, funnelRates, heatGrid, isMissingFn, RANGES, rangeForHours, rangeLabel, ratio, retentionRates, stickiness, summaryText, toCsv,
  type Content, type Cohort, type DashData, type Day, type Devices, type Features, type Geo, type HourCell, type KV, type Overview, type Step,
} from './admin/format';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const sb = URL_ && KEY ? createClient(URL_, KEY) : null;

type R<T> = { status: 'loading' | 'ok' | 'error' | 'missing'; data?: T; error?: string };
const RPCS = {
  overview: 'admin_overview', daily: 'admin_daily', content: 'admin_top_content', geo: 'admin_geo', devices: 'admin_devices',
  features: 'admin_features', hours: 'admin_hours', retention: 'admin_retention', funnel: 'admin_funnel',
} as const;
type Key = keyof typeof RPCS;
const RANGE_KEY = 'tanken-admin-range-h';

export default function Admin() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    if (!sb) return;
    void sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!sb) return <Shell><p className="notice static">Analytics is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY and redeploy.</p></Shell>;
  if (session === undefined) return <Shell><p className="muted">Loading…</p></Shell>;
  if (!session) return <Shell><SignIn /></Shell>;
  return <Gate session={session} />;
}

function Shell({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <main className="screen admin"><div className="admin-measure">
      <div className="brand-row"><h1 className="brand">Tanken · Admin</h1>{right}</div>
      {children}
    </div></main>
  );
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const send = async () => {
    setState('sending');
    const { error } = await sb!.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: `${location.origin}/admin`, shouldCreateUser: true } });
    setState(error ? 'error' : 'sent');
  };
  return (<>
    <h2 className="sec">Sign in</h2>
    {state === 'sent' ? <p>Check your email for the sign-in link.</p> : (
      <form className="row-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Email" autoComplete="email" />
        <button className="btn solid" disabled={state === 'sending'}>Send link</button>
      </form>
    )}
    {state === 'error' && <p className="notice static err">Could not send the link. Try again.</p>}
  </>);
}

function Gate({ session }: { session: Session }) {
  const [admin, setAdmin] = useState<R<boolean>>({ status: 'loading' });
  useEffect(() => {
    void sb!.rpc('is_admin').then(({ data, error }) =>
      setAdmin(error ? { status: isMissingFn(error) ? 'missing' : 'error', error: error.message } : { status: 'ok', data: data === true }));
  }, [session.user.id]);
  const out = <button className="btn" onClick={() => void sb!.auth.signOut()}>Sign out</button>;
  if (admin.status === 'loading') return <Shell right={out}><p className="muted">Checking access…</p></Shell>;
  if (admin.status === 'missing') return <Shell right={out}><p className="notice static err">Apply migration 1 (supabase/migrations/0001_events.sql).</p></Shell>;
  if (admin.status === 'error') return <Shell right={out}><p className="notice static err">Could not check access: {admin.error}</p></Shell>;
  if (!admin.data) return <Shell right={out}><h2 className="sec">Not authorised</h2><p className="muted small">Signed in as {session.user.email}. This account is not an admin.</p></Shell>;
  return <Shell right={out}><Dashboard /></Shell>;
}

function Dashboard() {
  const [hours, setHours] = useState<number>(() => RANGES.includes(Number(localStorage.getItem(RANGE_KEY))) ? Number(localStorage.getItem(RANGE_KEY)) : 720);
  const [inc, setInc] = useState(false);
  const [utc, setUtc] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [res, setRes] = useState<Partial<Record<Key, R<unknown>>>>({});
  const tz = utc ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone;

  const load = useCallback(() => {
    const { from, to } = rangeForHours(hours, Date.now());
    const base = { p_from: from, p_to: to, p_include_admins: inc };
    setRes({});
    (Object.keys(RPCS) as Key[]).forEach((k) => {
      const args = k === 'hours' ? { ...base, p_tz: tz } : base;
      void sb!.rpc(RPCS[k], args).then(({ data, error }) => setRes((r) => ({
        ...r, [k]: error ? { status: isMissingFn(error) ? 'missing' : 'error', error: error.message } : { status: 'ok', data },
      })));
    });
  }, [hours, inc, tz]);
  useEffect(load, [load, nonce]);

  const get = <T,>(k: Key) => (res[k] ?? { status: 'loading' }) as R<T>;
  const data: DashData = useMemo(() => Object.fromEntries(
    (Object.keys(res) as Key[]).filter((k) => res[k]?.status === 'ok').map((k) => [k, res[k]!.data])) as DashData, [res]);

  return (<>
    <div className="controls">
      <div className="seg" role="group" aria-label="Range">
        {RANGES.map((h) => <button key={h} aria-pressed={hours === h} onClick={() => { localStorage.setItem(RANGE_KEY, String(h)); setHours(h); }}>{h < 24 ? `${h} h` : h === 24 ? '1 day' : `${h / 24} days`}</button>)}
      </div>
      <label className="check"><input type="checkbox" checked={inc} onChange={(e) => setInc(e.target.checked)} /> Include my own events</label>
      <button className="btn" onClick={() => setNonce((n) => n + 1)}>Refresh</button>
    </div>

    <Section n={1} title="Audience" accent={1}>
      <Load r={get<Overview>('overview')} m={2}>{(o) => (<>
        <div className="tiles">
          <Tile label="DAU (avg)" v={fmtNum(o.dau)} /><Tile label="WAU" v={fmtInt(o.wau)} /><Tile label="MAU" v={fmtInt(o.mau)} />
          <Tile label="Stickiness" v={fmtPct(stickiness(o))} hint="DAU / MAU" /><Tile label="Users" v={fmtInt(o.users)} /><Tile label="New users" v={fmtInt(o.new_users)} />
          {o.min_opens != null && o.full_opens != null && (<>
            <Tile label="App opens" v={fmtInt(o.min_opens + o.full_opens)} hint="minimum + maximum" />
            <Tile label="Maximum share" v={fmtPct(ratio(o.full_opens, o.min_opens + o.full_opens))} hint="of app opens" />
          </>)}
        </div>
        <p className="muted small">Users, sessions and retention count only people who chose maximum stats; views and opens count everyone.</p>
        <Load r={get<Day[]>('daily')} m={2} empty={(d) => !d.some((x) => x.users)}>{(d) =>
          <LineChart title="Daily users and new users" labels={d.map((x) => x.day)}
            series={[{ name: 'users', values: d.map((x) => x.users) }, { name: 'new', values: d.map((x) => x.new_users), dashed: true }]} />}
        </Load>
      </>)}</Load>
    </Section>

    <Section n={2} title="Engagement" accent={2}>
      <Load r={get<Overview>('overview')} m={2}>{(o) => (
        <div className="tiles">
          <Tile label="Sessions" v={fmtInt(o.sessions)} /><Tile label="Avg session" v={`${fmtNum(o.avg_session_min)} min`} />
          <Tile label="Events / session" v={fmtNum(o.events_per_session)} /><Tile label="Price views" v={fmtInt(o.price_views)} />
          <Tile label="Price views / user" v={fmtNum(o.users ? o.price_views / o.users : null)} />
        </div>
      )}</Load>
      <Load r={get<Day[]>('daily')} m={2} empty={(d) => !d.some((x) => x.price_views)}>{(d) =>
        <LineChart title="Daily price views and sessions" labels={d.map((x) => x.day)}
          series={[{ name: 'price views', values: d.map((x) => x.price_views) }, { name: 'sessions', values: d.map((x) => x.sessions), dashed: true }]} />}
      </Load>
    </Section>

    <Section n={3} title="Stations" accent={3}>
      <Load r={get<Content[]>('content')} m={2} empty={(c) => !c.length}>{(c) => (<>
        <Bars title="Price views by station" items={c.slice(0, 10).map((x) => ({ label: x.label ?? x.id.slice(0, 8), value: x.views }))} />
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>Station</th><th>Address</th><th>Views</th><th>Users</th><th>Picked</th></tr></thead>
          <tbody>{c.map((x) => <tr key={x.id}><td>{x.label ?? x.id}</td><td>{x.address ?? '–'}</td><td>{fmtInt(x.views)}</td><td>{fmtInt(x.users)}</td><td>{fmtInt(x.picks)}</td></tr>)}</tbody>
        </table></div>
      </>)}</Load>
    </Section>

    <Section n={4} title="When" accent={4}>
      <div className="seg small-seg" role="group" aria-label="Time zone">
        <button aria-pressed={!utc} onClick={() => setUtc(false)}>Local time</button><button aria-pressed={utc} onClick={() => setUtc(true)}>UTC</button>
      </div>
      <Load r={get<HourCell[]>('hours')} m={2} empty={(h) => !h.length}>{(h) =>
        <Heatmap title={`Events by weekday and hour (${tz})`} grid={heatGrid(h)} rows={DOW} cols={Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))} />}
      </Load>
    </Section>

    <Section n={5} title="Where and what" accent={5}>
      <Load r={get<Geo>('geo')} m={2} empty={(g) => !g.countries.length}>{(g) => (
        <div className="grid2">
          <Group t="Countries" l={g.countries} /><Group t="Regions" l={g.regions} /><Group t="Cities" l={g.cities} />
        </div>
      )}</Load>
      <Load r={get<Devices>('devices')} m={2} empty={(d) => !d.device.length}>{(d) => (
        <div className="grid2">
          <Group t="Device" l={d.device} /><Group t="OS" l={d.os} /><Group t="Browser" l={d.browser} />
          <Group t="Fuel type" l={d.fuel} /><Group t="Installed vs browser" l={d.mode} />
        </div>
      )}</Load>
    </Section>

    <Section n={6} title="Features used" accent={6}>
      <Load r={get<Features>('features')} m={2} empty={(f) => !f.events.length && !f.clicks.length}>{(f) => (
        <>
        <div className="tiles">
          <Tile label="Installed" v={fmtInt(f.events.find((x) => x.k === 'installed')?.events ?? 0)} />
          <Tile label="Install: not now" v={fmtInt(f.events.find((x) => x.k === 'install_later')?.events ?? 0)} />
        </div>
        <div className="tiles">
          <Tile label="Electricity views" v={fmtInt(f.events.find((x) => x.k === 'ev_view')?.events ?? 0)} hint="loaded charging lists in the selected range" />
          <Tile label="Electricity users" v={fmtInt(f.events.find((x) => x.k === 'ev_view')?.users ?? 0)} hint="people with at least one charging list; maximum-stats users only" />
          <Tile label="Switched to electricity" v={fmtInt(f.events.find((x) => x.k === 'mode_change')?.events ?? 0)} hint="mode changes (to electricity or back to fuel)" />
          <Tile label="Parking views" v={fmtInt(f.events.find((x) => x.k === 'parking_view')?.events ?? 0)} hint="loaded parking lists in the selected range" />
        </div>
        <p className="muted small">Install prompt, plain counts: no person, no place. Installed counts the browser's install event (also from the menu); iOS gives none.</p>
        <div className="grid2">
          <div><h3 className="sub">Events (users)</h3><Bars title="Events by users" items={f.events.map((x) => ({ label: x.k, value: x.users }))} /></div>
          <div><h3 className="sub">Taps (data-track)</h3><Bars title="Taps by count" items={f.clicks.map((x) => ({ label: x.k, value: x.events ?? 0 }))} /></div>
        </div>
        </>
      )}</Load>
    </Section>

    <Section n={7} title="Retention and funnel" accent={7}>
      <h3 className="sub">Weekly cohorts (new users)</h3>
      <Load r={get<Cohort[]>('retention')} m={2} empty={(c) => !c.length}>{(c) => (
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>Week of</th><th>Users</th><th>D1</th><th>D7</th><th>D30</th></tr></thead>
          <tbody>{c.map((x) => { const r = retentionRates(x); return <tr key={x.week}><td>{x.week}</td><td>{fmtInt(x.size)}</td><td>{fmtPct(r.d1)}</td><td>{fmtPct(r.d7)}</td><td>{fmtPct(r.d30)}</td></tr>; })}</tbody>
        </table></div>
      )}</Load>
      <p className="muted small">D1 = back the next day, D7 = back on days 7 to 13, D30 = back on days 30 to 59. A dash means the cohort is too young.</p>
      <h3 className="sub">Funnel (new users in range)</h3>
      <Load r={get<Step[]>('funnel')} m={2} empty={(s) => !s[0]?.users}>{(s) => (<>
        <Bars title="Funnel" items={s.map((x) => ({ label: x.step, value: x.users }))} />
        <p className="muted small">{funnelRates(s).slice(1).map((x) => `${x.step}: ${fmtPct(x.ofFirst)} of all, ${fmtPct(x.ofPrev)} of previous`).join(' · ')}</p>
      </>)}</Load>
    </Section>

    <Section n={8} title="Tankerkönig API calls" accent={9}>
      <Upstream nonce={nonce} />
    </Section>

    <Section n={9} title="Errors" accent={5}>
      <Errors nonce={nonce} />
    </Section>

    <Section n={10} title="Summary" accent={8}>
      <Summary data={data} hours={hours} inc={inc} />
    </Section>
  </>);
}

type Up = {
  today: number; d7: number; d30: number; failed30: number; list30: number; detail30: number; daily: { day: string; calls: number }[];
  // Migration 0012 (absent until it is applied):
  reserve30?: number; m1?: number; m7?: number; m20?: number; h1?: number; peakMin24?: number; peakHour24?: number; hourly?: { hour: string; calls: number }[];
};
/** Real upstream calls logged by api/fuel.ts (CDN cache hits are not calls). Independent of the range picker. */
function Upstream({ nonce }: { nonce: number }) {
  const [r, setR] = useState<R<Up>>({ status: 'loading' });
  useEffect(() => {
    setR({ status: 'loading' });
    void sb!.rpc('admin_upstream').then(({ data, error }) =>
      setR(error ? { status: isMissingFn(error) ? 'missing' : 'error', error: error.message } : { status: 'ok', data: data as Up }));
  }, [nonce]);
  return (
    <Load r={r} m={5}>{(u) => (<>
      {u.h1 !== undefined && (
        <div className="tiles">
          <Tile label="Last minute" v={fmtInt(u.m1 ?? 0)} /><Tile label="Last 7 min" v={fmtInt(u.m7 ?? 0)} /><Tile label="Last 20 min" v={fmtInt(u.m20 ?? 0)} />
          <Tile label="Last hour" v={fmtInt(u.h1)} /><Tile label="Busiest minute (24 h)" v={fmtInt(u.peakMin24 ?? 0)} /><Tile label="Busiest hour (24 h)" v={fmtInt(u.peakHour24 ?? 0)} />
        </div>
      )}
      <div className="tiles">
        <Tile label="Today" v={fmtInt(u.today)} /><Tile label="Last 7 days" v={fmtInt(u.d7)} /><Tile label="Last 30 days" v={fmtInt(u.d30)} />
        <Tile label="Failed (30 d)" v={fmtInt(u.failed30)} />
      </div>
      {u.hourly && u.hourly.some((x) => x.calls > 0) && <LineChart title="Tankerkönig calls per hour, last 24 hours" labels={u.hourly.map((x) => x.hour)} series={[{ name: 'calls', values: u.hourly.map((x) => x.calls) }]} />}
      {u.d30 > 0 && <LineChart title="Tankerkönig calls per day, last 30 days" labels={u.daily.map((x) => x.day)} series={[{ name: 'calls', values: u.daily.map((x) => x.calls) }]} />}
      <p className="muted small">Area lists {fmtInt(u.list30)} · single stations {fmtInt(u.detail30)}{u.reserve30 !== undefined && <> · first-load reserve {fmtInt(u.reserve30)}</>} (30 days). The budget is one call a minute: a busiest minute above 1 means the reserve or a race let two calls through. Days in German time. CDN cache hits are not counted, because they never reach Tankerkönig.</p>
    </>)}</Load>
  );
}

type ErrRow = {
  source: 'client' | 'server'; area: string; message: string; stack: string | null; count: number; first_seen: string; last_seen: string;
  last_path: string | null; last_build: string | null; last_device: string | null; last_os: string | null; last_browser: string | null;
};
type Errs = { distinct: number; day: number; client: number; server: number; total: number; rows: ErrRow[] };
const fmtWhen = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** Errors from the app (/api/log-error) and from the API functions, one entry per distinct error. Independent of the range picker. */
function Errors({ nonce }: { nonce: number }) {
  const [r, setR] = useState<R<Errs>>({ status: 'loading' });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    setR({ status: 'loading' });
    void sb!.rpc('admin_errors').then(({ data, error }) =>
      setR(error ? { status: isMissingFn(error) ? 'missing' : 'error', error: error.message } : { status: 'ok', data: data as Errs }));
  }, [nonce, again]);
  const clear = async () => {
    if (!window.confirm('Delete all logged errors?')) return;
    const { error } = await sb!.rpc('admin_clear_errors');
    if (error) setR({ status: 'error', error: error.message }); else setAgain((n) => n + 1);
  };
  return (
    <Load r={r} m={9}>{(e) => (<>
      <div className="tiles">
        <Tile label="Distinct errors" v={fmtInt(e.distinct)} /><Tile label="Seen last 24 h" v={fmtInt(e.day)} hint="distinct errors with an occurrence in the last 24 hours" />
        <Tile label="From the app" v={fmtInt(e.client)} /><Tile label="From the server" v={fmtInt(e.server)} />
      </div>
      {e.rows.length === 0 ? <p className="muted small">No errors logged.</p> : (<>
        <div>
          {e.rows.map((x) => (
            <details key={`${x.source}|${x.area}|${x.message}`} className="err">
              <summary>
                <span className="mono small">{fmtWhen(x.last_seen)}</span> · {x.source === 'client' ? 'app' : 'server'} · {x.area} · ×{fmtInt(x.count)}
                <br />{x.message}
              </summary>
              <pre className="summary">{[
                `First seen ${fmtWhen(x.first_seen)}, last ${fmtWhen(x.last_seen)}, ${fmtInt(x.count)}×`,
                [x.last_path && `page ${x.last_path}`, x.last_build && `build ${x.last_build}`,
                  [x.last_device, x.last_os, x.last_browser].filter(Boolean).join(' / ')].filter(Boolean).join(' · '),
                x.stack ?? '(no stack)',
              ].filter(Boolean).join('\n')}</pre>
            </details>
          ))}
        </div>
        <p className="muted small">Latest 100 distinct errors. Counts are approximate: the same error is written at most every 30 s per server instance.
          Kept 90 days, no IP, no user ID. <button className="btn" onClick={() => void clear()}>Clear all</button></p>
      </>)}
    </>)}</Load>
  );
}

function Section({ n, title, accent, children }: { n: number; title: string; accent: number; children: ReactNode }) {
  return (
    <section className="asec" style={{ '--accent': `var(--a${accent})` } as CSSProperties} aria-labelledby={`s${n}`}>
      <h2 id={`s${n}`} className="asec-h">{n}. {title}</h2>
      {children}
    </section>
  );
}

function Load<T>({ r, m, empty, children }: { r: R<T>; m: number; empty?: (d: T) => boolean; children: (d: T) => ReactNode }) {
  if (r.status === 'loading') return <p className="muted small">Loading…</p>;
  if (r.status === 'missing') return <p className="notice static err">Apply migration {m} (supabase/migrations/000{m}_*.sql).</p>;
  if (r.status === 'error') return <p className="notice static err">Could not load: {r.error}</p>;
  if (r.data == null || empty?.(r.data)) return <p className="muted small">No data for this range yet.</p>;
  return <>{children(r.data)}</>;
}

const Tile = ({ label, v, hint }: { label: string; v: string; hint?: string }) => (
  <div className="tile" title={hint}><div className="tile-v">{v}</div><div className="label">{label}</div></div>
);
const Group = ({ t, l }: { t: string; l: KV[] }) => (
  <div><h3 className="sub">{t}</h3><Bars title={`${t} by users`} items={l.slice(0, 8).map((x) => ({ label: x.k, value: x.users }))} /></div>
);

function Summary({ data, hours, inc }: { data: DashData; hours: number; inc: boolean }) {
  const [copied, setCopied] = useState(false);
  const text = summaryText(data, rangeLabel(hours), inc);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ } };
  const csv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(data)], { type: 'text/csv' }));
    a.download = `tanken-analytics-${hours}h-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (<>
    <pre className="summary">{text}</pre>
    <div className="actions"><button className="btn" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy summary'}</button><button className="btn" onClick={csv}>Download CSV</button></div>
  </>);
}
