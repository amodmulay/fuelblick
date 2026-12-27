import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import Chart from './components/Chart';
import InstallPrompt from './components/InstallPrompt';
import Kiesel from './components/Kiesel';
import Loading from './components/Loading';
import MapLink from './components/MapLink';
import Setup from './components/Setup';
import ConsentGate, { needsConsent } from './components/Consent';
import { analyticsEnabled, track, tracker } from './lib/analytics';
import { CACHE_TTL_MS } from './lib/config';
import { fetchAmenities, tagsFor, type Anchor, type Tag } from './lib/amenities';
import { AmenityTags } from './components/AmenityTags';
import Electric from './components/Electric';
import Parking from './components/Parking';
import { eur, KWHS, LITRES, loadFill, saveFill, type Fill } from './lib/fill';
import { confirmClear } from './lib/reset';
import { loadEvPref, loadMode, saveEvPref, saveMode, type Mode, type Site as EvSite } from './lib/ev';
import { isNetworkError, reportError } from './lib/errlog';
import { applyTheme, loadTheme, saveTheme, THEMES, type Theme } from './lib/theme';
import { disablePush, enablePush, loadPerDay, PER_DAY_OPTIONS, pushOn, savePerDay, syncPush } from './lib/push';
import {
  ago, address, HoursBody, keyOf, stationLabel, useHours, dist, fetchHistory, fetchStations, fuelLabel, RateLimited, ServiceDown, loadCache, loadPrefs, Price, priceOf, savePrefs,
  FUELS, type Fuel, type HistoryPoint, type Prefs, type Station,
} from './lib/api';

export default function App() {
  const [prefs, setPrefs] = useState<Prefs | null>(loadPrefs);
  const [editing, setEditing] = useState<false | 'fuel' | 'ev'>(false);
  const [gate, setGate] = useState(needsConsent);
  const [again, setAgain] = useState(false); // privacy choice reopened from the first setup screen
  if (gate) return <ConsentGate repeat={again} onDone={() => setGate(false)} />;
  if (!prefs || editing) {
    return <Setup initial={prefs} onPrivacy={!prefs && analyticsEnabled() ? () => { setAgain(true); setGate(true); } : undefined} locationOnly={editing === 'ev'} onCancel={prefs ? () => setEditing(false) : undefined}
      onDone={(p) => { savePrefs(p); setPrefs(p); if (editing === 'ev') saveEvPref(null); setEditing(false); }} />;
  }
  return <Home prefs={prefs} onChange={(p) => { savePrefs(p); setPrefs(p); }} onSetup={(k) => setEditing(k ?? 'fuel')} />;
}

function Home({ prefs, onChange, onSetup }: { prefs: Prefs; onChange: (p: Prefs) => void; onSetup: (k?: 'ev') => void }) {
  const [cache, setCache] = useState(() => loadCache(prefs));
  const [offline, setOffline] = useState<boolean | 'down'>(false);
  const [limitedUntil, setLimitedUntil] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryPoint[] | null>(null);
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  // Fuel or electricity (EV charging prices). A device setting of its own, so fuel prefs, push and stats are untouched.
  const [mode, setMode] = useState<Mode>(loadMode);
  const pickMode = (m: Mode) => { if (m !== mode) track('mode_change', { to: m }); saveMode(m); setMode(m); };
  const ev = mode === 'ev';
  // Parking replaces the price screen while open. It is a history entry, so the phone's back button closes it.
  const [parking, setParking] = useState(false);
  useEffect(() => { const onPop = () => setParking(false); addEventListener('popstate', onPop); return () => removeEventListener('popstate', onPop); }, []);
  const openParking = () => { window.history.pushState({ parking: true }, ''); setParking(true); scrollTo(0, 0); };
  const [fill, setFill] = useState<Fill>(loadFill);
  const changeFill = (f: Fill) => { saveFill(f); setFill(f); };
  const [evPref, setEvPref] = useState(loadEvPref);
  const pickSite = (s: EvSite | null) => { saveEvPref(s); setEvPref(s); };
  // Where the user is now. The preferred station may be elsewhere (picked by address in setup), so the nearby list
  // follows the device when location permission was already granted, and falls back to the saved place otherwise.
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [, tick] = useState(0);
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  const base = here ?? prefs;

  const locate = useCallback(async () => {
    try {
      const perm = await navigator.permissions?.query({ name: 'geolocation' });
      if (perm?.state !== 'granted') return;
      navigator.geolocation.getCurrentPosition(
        (p) => setHere((h) => (h && h.lat === p.coords.latitude && h.lng === p.coords.longitude ? h : { lat: p.coords.latitude, lng: p.coords.longitude })),
        () => {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    } catch { /* no permissions API: keep the saved place */ }
  }, []);

  const [loading, setLoading] = useState(false);
  // force (manual refresh) skips the 60 s on-device cache; the server's 5-minute shared cache still applies,
  // so tapping it can never cause extra Tankerkönig calls.
  const refresh = useCallback(async (force = false) => {
    const q = { lat: base.lat, lng: base.lng, stationId: prefs.stationId };
    const c = cacheRef.current;
    if (!force && c && c.key === keyOf(q) && Date.now() - c.at < CACHE_TTL_MS) return;
    setLoading(true);
    try { setCache(await fetchStations(q)); setOffline(false); setLimitedUntil(null); }
    catch (e) {
      if (e instanceof RateLimited) setLimitedUntil(e.until);
      else {
        setOffline(e instanceof ServiceDown ? 'down' : true);
        // HTTP errors are reported in getJson and a dropped connection is not a bug; anything else (bad JSON, a code error) is.
        if (!(e instanceof ServiceDown) && !isNetworkError(e) && !/^HTTP \d+$/.test(e instanceof Error ? e.message : '')) reportError('refresh', e);
      }
    }
    finally { setLoading(false); }
  }, [base.lat, base.lng, prefs.stationId]);
  // Keep "x min ago" current while the app stays open.
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(t); }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    void locate();
    const onVis = () => { if (document.visibilityState === 'visible') { tick((n) => n + 1); void locate(); void refresh(); } };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [locate, refresh]);

  // history: once per session per station
  useEffect(() => {
    setHistory(null);
    fetchHistory(prefs.stationId).then(setHistory).catch(() => setHistory([]));
  }, [prefs.stationId, cache]);
  // OSM amenities for the area (once per 0.05° cell per day; [] on any failure).
  const loaded = !!cache;
  useEffect(() => { if (loaded) void fetchAmenities(base.lat, base.lng).then(setAnchors); }, [base.lat, base.lng, loaded]);

  const data = cache?.data;
  const live = !offline && !limitedUntil; // dot: orange + pulsing once fresh prices are showing, black when they're a saved copy
  const pref = data?.preferred ?? null;
  const rest = (data?.stations ?? []).filter((s) => s.id !== prefs.stationId).sort((a, b) => a.dist - b.dist);
  // Order: the 2 cheapest, then the closest station of the preferred brand, then the rest by distance.
  const cheap2 = rest.filter((s) => priceOf(s, prefs.fuel) != null)
    .sort((a, b) => priceOf(a, prefs.fuel)! - priceOf(b, prefs.fuel)! || a.dist - b.dist).slice(0, 2);
  const brandKey = (pref?.brand || '').toLowerCase();
  const sameBrand = brandKey ? rest.find((s) => !cheap2.includes(s) && (s.brand || '').toLowerCase() === brandKey) : undefined;
  const top = sameBrand ? [...cheap2, sameBrand] : cheap2;
  const others = [...top, ...rest.filter((s) => !top.includes(s))];
  const prices = others.map((s) => priceOf(s, prefs.fuel)).filter((v): v is number => v != null);
  const cheapest = prices.length ? Math.min(...prices) : null;

  // Value unit: one price_view per fresh response for the preferred station, one list_view for the nearby list.
  const servedAt = data?.servedAt;
  useEffect(() => {
    if (!servedAt) return;
    if (pref) track('price_view', { role: 'preferred', fuel: prefs.fuel, label: stationLabel(pref) }, pref.id);
    track('list_view', { count: others.length, fuel: prefs.fuel });
  }, [servedAt, prefs.fuel]);
  useEffect(() => { if (offline) track('offline_shown'); }, [offline]);

  const servedTime = cache ? new Date(cache.data.servedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <main className="screen home"><div className="measure">
      <InstallPrompt />
      {!ev && !parking && limitedUntil && <p className="notice err static">Price service busy, showing saved prices.
        Try again after {new Date(limitedUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}.</p>}
      <header className="top">
        <Kiesel className="brand-kiesel" />
        <h1 className="top-place mono">{prefs.label}</h1>
        <SettingsButton prefs={prefs} mode={mode} onMode={pickMode} onPickSite={() => pickSite(null)} fill={fill} onFill={changeFill} stationName={pref ? stationLabel(pref) : ''} onChange={onChange} onSetup={onSetup} />
      </header>
      {parking ? <Parking lat={base.lat} lng={base.lng} place={here ? 'your location' : prefs.label} located={!!here} onClose={() => window.history.back()} /> : (<>
      <button className="park-open" data-track="parking" onClick={openParking}><span className="p-sign" aria-hidden="true">P</span><b>Find parking</b><span className="muted" aria-hidden="true">→</span></button>
      {!ev && data && <p className="loc-status mono">
        <span className={'loc-dot' + (live ? ' live' : '')} aria-hidden="true" />{here ? 'your location' : 'your preferred location'}</p>}
      {ev && <Electric lat={base.lat} lng={base.lng} place={here ? 'your location' : prefs.label} pref={evPref} onPick={pickSite} kwh={fill.kwh} />}
      {!ev && offline && <p className="notice static">{offline === 'down' ? 'Price service unavailable' : 'Offline'} — showing saved prices</p>}
      {!ev && !data && !offline && !limitedUntil && <Loading />}
      {!ev && !data && (offline || !!limitedUntil) && <p className="muted">No saved prices yet.</p>}

      {!ev && data && (pref ? <Hero key={pref.id} s={pref} fuel={prefs.fuel} liters={fill.l} history={history} tags={tagsFor(pref, anchors)} /> : <p className="muted">Preferred station not found. Choose another in settings.</p>)}

      {!ev && data && (<section className="block">
        <div className="label">Nearby · {here ? 'your location' : prefs.label}</div>
        <ul className="list">
          {others.map((s) => <Near key={s.id} s={s} fuel={prefs.fuel} liters={fill.l} best={cheapest != null && priceOf(s, prefs.fuel) === cheapest} tags={tagsFor(s, anchors)} />)}
        </ul>
      </section>)}

      {!ev && <Chart history={history} fuel={prefs.fuel} />}
      </>)}
      <footer className="foot">
        {!ev && !parking && <div className="foot-row">
          <span className="mono muted">{servedTime ? `Updated ${servedTime}` : ''}</span>
          <button className="btn box" disabled={loading} onClick={() => { track('manual_refresh'); void refresh(true); }}>{loading ? 'Refreshing…' : 'Refresh'}</button>
        </div>}
        <nav className="foot-links mono">
          <a href="/about" data-track="about">About</a>
          {' · '}<a href="/impressum" data-track="impressum">Impressum</a>
          {' · '}<a href="/privacy" data-track="privacy">Privacy</a>
        </nav>
        <p className="mono muted foot-version">Version {new Date(__BUILD_TIME__).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{__BUILD_SHA__ ? ` · ${__BUILD_SHA__}` : ''}</p>
      </footer>
    </div></main>
  );
}

/** Stock-style change vs. the previous different price seen on this device: ▲ red = rose, ▼ green = fell. */
function Delta({ now, history, fuel }: { now: number | null; history: HistoryPoint[] | null; fuel: Fuel }) {
  const prev = now == null ? undefined : [...(history ?? [])].reverse().map((h) => h[fuel]).find((v) => v != null && v !== now);
  if (now == null || prev == null) return null;
  const ct = Math.round(Math.abs(now - prev) * 100 * 10) / 10, up = now > prev;
  return <span className={'delta mono ' + (up ? 'up' : 'down')} aria-label={`${up ? 'up' : 'down'} ${ct} cent`}>{up ? '▲' : '▼'} {String(ct).replace('.', ',')} ct</span>;
}

function Hero({ s, fuel, liters, history, tags }: { s: Station; fuel: Fuel; liters: number; history: HistoryPoint[] | null; tags: Tag[] }) {
  // Hours are fetched on first open when the station came from the area list (which has no hours).
  const hours = useHours(s.id, s.hours);
  const onToggle = (e: SyntheticEvent<HTMLDetailsElement>) => { if (e.currentTarget.open) hours.load(); };
  return (
    <section className="hero">
      <div className="hero-price"><Price v={priceOf(s, fuel)} /><span className="hero-eur">€</span><Delta now={priceOf(s, fuel)} history={history} fuel={fuel} /></div>
      <h2 className="hero-name">{s.brand || s.name}</h2>
      {priceOf(s, fuel) != null && <div className="mono small fill">{liters} L = {eur(priceOf(s, fuel)! * liters)}</div>}
      <div className="meta mono">
        <span><span className="muted">{fuelLabel(fuel)}</span></span>
        <span><OpenTag open={s.is_open} /></span>
        <span><span className="muted">Dist</span> {dist(s.dist)}</span>
        <span><span className="muted">Upd</span> {ago(s.price_at)}</span>
      </div>
      <div className="muted small hero-addr">{s.brand && s.name !== s.brand ? `${s.name} · ` : ''}<MapLink lat={s.lat} lng={s.lng}>{address(s)}</MapLink></div>
      <AmenityTags tags={tags} hero />
      <details className="more mono" onToggle={onToggle}><summary>Opening hours</summary><div className="hero-hours"><HoursBody v={hours} /></div></details>
    </section>
  );
}

const OpenTag = ({ open }: { open: boolean }) => <span className={'tag' + (open ? ' open' : '')}>{open ? 'Open' : 'Closed'}</span>;

/** Nearby row. Tap to show opening hours (fetched on demand, so the list itself costs no extra API calls). */
function Near({ s, fuel, liters, best, tags }: { s: Station; fuel: Fuel; liters: number; best: boolean; tags: Tag[] }) {
  const [open, setOpen] = useState(false);
  const hours = useHours(s.id);
  const toggle = () => {
    setOpen((o) => !o);
    if (!open) hours.load();
  };
  return (
    <li className={'near' + (best ? ' best' : '')}>
      <div className="near-btn" onClick={toggle}>
        <span className="srow-main"><button className="near-name" aria-expanded={open}>{s.brand || s.name}</button>
          <MapLink lat={s.lat} lng={s.lng}>{address(s)}</MapLink>
          <AmenityTags tags={tags} />
          <span className="small"><OpenTag open={s.is_open} /><span className="muted">{open ? 'hide hours' : 'opening hours'}</span></span></span>
        <span className="srow-side"><span className="near-price">{best && <Kiesel mood="happy" className="best-kiesel" label="Cheapest nearby" />}<Price v={priceOf(s, fuel)} /></span>{priceOf(s, fuel) != null && <span className="small mono fill">{liters} L = {eur(priceOf(s, fuel)! * liters)}</span>}<span className="muted small">{dist(s.dist)}</span></span>
      </div>
      {open && <div className="near-hours"><HoursBody v={hours} /></div>}
    </li>
  );
}

function SettingsButton({ prefs, mode, onMode, onPickSite, fill, onFill, stationName, onChange, onSetup }: { prefs: Prefs; mode: Mode; onMode: (m: Mode) => void; onPickSite: () => void; fill: Fill; onFill: (f: Fill) => void; stationName: string; onChange: (p: Prefs) => void; onSetup: (k?: 'ev') => void }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const pickTheme = (t: Theme) => { saveTheme(t); applyTheme(t); setTheme(t); track('theme_change', { theme: t }); };
  const [stats, setStats] = useState(() => tracker.consent());
  const [push, setPush] = useState(pushOn);
  const [pushErr, setPushErr] = useState('');
  const [perDay, setPerDay] = useState(loadPerDay);
  const pickPerDay = (n: number) => { savePerDay(n); setPerDay(n); void syncPush(prefs, stationName); };
  const setNotify = async (on: boolean) => {
    if (on === push) return;
    setPushErr('');
    try { if (on) await enablePush(prefs, stationName); else await disablePush(); setPush(on); }
    catch (e) { setPushErr(e instanceof Error ? e.message : 'Could not change notifications.'); }
  };
  // Keep the server's station/fuel in step with the settings (and refresh the subscription on each open).
  useEffect(() => { if (stationName) void syncPush(prefs, stationName); }, [prefs.stationId, prefs.fuel, stationName]); // eslint-disable-line react-hooks/exhaustive-deps
  const setUsage = (l: 'full' | 'min') => { if (l !== stats) { tracker.setConsent(l); track('consent_set', { level: l }); setStats(l); } };
  return (<>
    <button className="btn box" aria-expanded={open} data-track="settings" onClick={() => setOpen(true)}>Settings</button>
    {open && (
      <div className="sheet-bg" onClick={() => setOpen(false)}>
        <div className="sheet" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
          <div className="label">Fuel type</div>
          <div className="seg big" role="group" aria-label="Fuel type">
            {FUELS.map((f) => <button key={f.id} aria-pressed={mode === 'fuel' && prefs.fuel === f.id} onClick={() => { onMode('fuel'); if (f.id !== prefs.fuel) { track('fuel_change', { from: prefs.fuel, to: f.id }); onChange({ ...prefs, fuel: f.id }); } }}>{f.label}</button>)}
            <button aria-pressed={mode === 'ev'} onClick={() => onMode('ev')}>Electricity</button>
          </div>
          <p className="muted small">Electricity (EV charging prices) is experimental.</p>
          <div className="label sheet-gap">{mode === 'ev' ? 'Charge amount for the total (kWh)' : 'Tank size for the total (liters)'}</div>
          <div className="seg big" role="group" aria-label={mode === 'ev' ? 'Charge amount in kWh' : 'Tank size in liters'}>
            {(mode === 'ev' ? KWHS : LITRES).map((n) => <button key={n} aria-pressed={(mode === 'ev' ? fill.kwh : fill.l) === n} onClick={() => onFill(mode === 'ev' ? { ...fill, kwh: n } : { ...fill, l: n })}>{n}</button>)}
          </div>
          <div className="label sheet-gap">Appearance</div>
          <div className="seg big" role="group" aria-label="Appearance">
            {THEMES.map((t) => <button key={t.id} aria-pressed={theme === t.id} onClick={() => pickTheme(t.id)}>{t.label}</button>)}
          </div>
          <div className="label sheet-gap">Price drop notifications</div>
          <div className="seg big" role="group" aria-label="Price drop notifications">
            <button aria-pressed={push} onClick={() => setNotify(true)}>On</button>
            <button aria-pressed={!push} onClick={() => setNotify(false)}>No notifications</button>
          </div>
          {pushErr && <p className="muted small">{pushErr}</p>}
          {push && (<>
            <div className="label sheet-gap">Notifications per day · preferred station</div>
            <div className="seg big" role="group" aria-label="Notifications per day">
              {PER_DAY_OPTIONS.map((n) => <button key={n} aria-pressed={perDay === n} onClick={() => pickPerDay(n)}>{n}</button>)}
            </div>
          </>)}
          {analyticsEnabled() && (<>
            <div className="label sheet-gap">Anonymous usage stats · <a href="/privacy">privacy</a></div>
            <div className="seg big" role="group" aria-label="Anonymous usage stats">
              <button aria-pressed={stats === 'full'} onClick={() => setUsage('full')}>Maximum</button>
              <button aria-pressed={stats === 'min'} onClick={() => setUsage('min')}>Minimum</button>
            </div>
          </>)}
          <div className="label sheet-gap">Saved data</div>
          <p className="muted small">Removes your location, station, settings and usage-stats choice from this device, then starts the app from scratch.</p>
          <div className="actions"><button className="btn" data-track="clear_data" onClick={confirmClear}>Clear saved data</button></div>
          <div className="label sheet-gap">Location</div>
          <p className="muted">{prefs.label}</p>
          <div className="actions">
            {mode === 'ev' ? (<>
              <button className="btn" data-track="change_site" onClick={() => { setOpen(false); onPickSite(); }}>Change preferred charging site</button>
              <button className="btn" data-track="change_location" onClick={() => { setOpen(false); onSetup('ev'); }}>Change location</button>
            </>) : <button className="btn" data-track="change_location" onClick={() => { setOpen(false); onSetup(); }}>Change location or station</button>}
            <button className="btn" onClick={() => setOpen(false)}>Close</button>
          </div>
        </div>
      </div>
    )}
  </>);
}
