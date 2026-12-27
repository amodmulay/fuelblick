import { useEffect, useState } from 'react';
import Kiesel from './Kiesel';
import Loading from './Loading';
import MapLink from './MapLink';
import { Price, dist, km } from '../lib/api';
import { track } from '../lib/analytics';
import { eur } from '../lib/fill';
import { extraText, fetchEv, kwhText, rank, type EvData, type Site } from '../lib/ev';

type Row = Site & { dist: number };
type Res = { near: EvData; pref: Site | null; stale: boolean };

const techText = (s: Site) => `${s.dc ? 'DC' : 'AC'} ${s.kw} kW`;

/** Same layout as the fuel screen: the preferred charging site first, then the sites nearby, cheapest highlighted. */
export default function Electric({ lat, lng, place, pref, onPick, kwh }: { lat: number; lng: number; place: string; pref: Site | null; onPick: (s: Site | null) => void; kwh: number }) {
  const [res, setRes] = useState<Res | 'err' | null>(null);
  const [n, setN] = useState(0); // Refresh button: skips the on-device 15 min copy (the server's shared cache still applies)
  useEffect(() => {
    let live = true;
    setRes(null);
    // The preferred site may be somewhere else than the user is now, so its own area is loaded too (same cell: one request).
    Promise.all([fetchEv(lat, lng, n > 0), pref ? fetchEv(pref.lat, pref.lng, n > 0) : null]).then(([a, b]) => {
      if (!live) return;
      const fresh = (b ?? a).data.sites.find((s) => s.id === pref?.id) ?? a.data.sites.find((s) => s.id === pref?.id) ?? null;
      setRes({ near: a.data, pref: fresh, stale: a.stale || !!b?.stale });
      // Value unit of the electricity mode: one view per loaded list (counts only, never a place).
      track('ev_view', { sites: a.data.sites.length, priced: a.data.sites.filter((s) => s.cost?.kwh != null).length });
    }).catch(() => live && setRes('err'));
    return () => { live = false; };
  }, [lat, lng, pref?.id, pref?.lat, pref?.lng, n]); // eslint-disable-line react-hooks/exhaustive-deps

  if (res === null) return <Loading />;
  if (res === 'err') return <p className="notice static">Charging prices unavailable right now. Try again in a few minutes.</p>;

  const all: Row[] = rank(res.near.sites, lat, lng).filter((s) => s.id !== pref?.id);
  const priced = all.filter((s) => s.cost?.kwh != null);
  const list = priced.slice(0, 30);
  const unpriced = all.length - priced.length;
  const hero: Row | null = pref ? { ...(res.pref ?? pref), dist: km(lat, lng, (res.pref ?? pref).lat, (res.pref ?? pref).lng) } : null;
  const at = new Date(res.near.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

  return (<>
    {res.stale && <p className="notice static">Offline — showing saved charging prices</p>}
    {hero && <Hero s={hero} kwh={kwh} />}
    {!pref && <p className="muted">Choose your preferred charging site from the list. You can change it later in settings.</p>}

    <section className="block">
      <div className="label">{pref ? 'Nearby' : 'Charging sites'} · {place} <span className="tag">Experimental</span></div>
      {!list.length && <p className="muted">No charging prices published within 5 km.</p>}
      <ul className="list">
        {list.map((s, i) => <Near key={s.id} s={s} kwh={kwh} best={i === 0} onPick={() => onPick(s)} />)}
      </ul>
      <p className="muted small">Experimental: coverage and prices may be incomplete. Ad-hoc prices as published by the operators, incl. VAT; a charging card or app can differ.
        {unpriced > 0 ? ` ${unpriced} more nearby without a published price.` : ''}</p>
    </section>

    <div className="foot-row">
      <span className="mono muted">Updated {at}</span>
      <button className="btn box" onClick={() => { track('manual_refresh'); setN((v) => v + 1); }}>Refresh</button>
    </div>
  </>);
}

/** What charging `kwh` costs here: energy price plus a per-session fee (time fees depend on the duration, so they are left out). */
const total = (s: Site, kwh: number) => s.cost?.kwh == null ? null : s.cost.kwh * kwh + (s.cost.session ?? 0);

function Hero({ s, kwh }: { s: Row; kwh: number }) {
  return (
    <section className="hero">
      <div className="hero-price">{s.cost?.kwh != null ? <Price v={s.cost.kwh} /> : <span className="muted">–</span>}<span className="hero-eur">€/kWh</span></div>
      <h2 className="hero-name">{s.name}</h2>
      {total(s, kwh) != null && <div className="mono small fill">{kwh} kWh = {eur(total(s, kwh)!)}</div>}
      <div className="meta mono">
        <span><span className="muted">{techText(s)}</span></span>
        <span><span className="muted">Free</span> {s.free}/{s.n}</span>
        <span><span className="muted">Dist</span> {dist(s.dist)}</span>
      </div>
      <div className="muted small hero-addr"><MapLink lat={s.lat} lng={s.lng}>{s.addr}</MapLink></div>
      {s.cost && (s.cost.kwhMax != null || extraText(s.cost)) && (
        <div className="muted small">{s.cost.kwhMax != null ? `Up to ${kwhText({ kwh: s.cost.kwhMax })} €/kWh depending on plug or time. ` : ''}{extraText(s.cost)}</div>
      )}
      {s.cost?.kwh == null && <div className="muted small">No price published for this site.</div>}
    </section>
  );
}

/** Nearby row. Tap to open it and make it the preferred site. */
function Near({ s, kwh, best, onPick }: { s: Row; kwh: number; best: boolean; onPick: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={'near' + (best ? ' best' : '')}>
      <div className="near-btn" onClick={() => setOpen((o) => !o)}>
        <span className="srow-main"><button className="near-name" aria-expanded={open}>{s.name}</button>
          <MapLink lat={s.lat} lng={s.lng}>{s.addr}</MapLink>
          <span className="small mono">{techText(s)} · {s.free}/{s.n} free</span>
          {s.cost && extraText(s.cost) && <span className="muted small">{extraText(s.cost)}</span>}</span>
        <span className="srow-side"><span className="near-price">{best && <Kiesel mood="happy" className="best-kiesel" label="Cheapest nearby" />}<Price v={s.cost?.kwh ?? null} /></span>
          {total(s, kwh) != null && <span className="small mono fill">{kwh} kWh = {eur(total(s, kwh)!)}</span>}
          <span className="muted small">€/kWh · {dist(s.dist)}</span></span>
      </div>
      {open && <div className="near-hours"><button className="btn" onClick={onPick}>Make this my preferred site</button></div>}
    </li>
  );
}
