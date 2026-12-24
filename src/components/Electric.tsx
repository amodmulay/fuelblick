import { useEffect, useState } from 'react';
import Kiesel from './Kiesel';
import Loading from './Loading';
import { dist } from '../lib/api';
import { track } from '../lib/analytics';
import { extraText, fetchEv, kwhText, rank, type EvData } from '../lib/ev';

/** Electricity mode: charging sites around the user, cheapest ad-hoc price first. */
export default function Electric({ lat, lng, place }: { lat: number; lng: number; place: string }) {
  const [res, setRes] = useState<{ data: EvData; stale: boolean } | 'err' | null>(null);
  useEffect(() => {
    let live = true;
    setRes(null);
    fetchEv(lat, lng).then((r) => {
      if (!live) return;
      setRes(r);
      // Value unit of the electricity mode: one view per loaded list (counts only, never a place).
      track('ev_view', { sites: r.data.sites.length, priced: r.data.sites.filter((s) => s.cost?.kwh != null).length });
    }).catch(() => live && setRes('err'));
    return () => { live = false; };
  }, [lat, lng]);

  if (res === null) return <Loading />;
  if (res === 'err') return <p className="notice static">Charging prices unavailable right now. Try again in a few minutes.</p>;
  const all = rank(res.data.sites, lat, lng);
  const priced = all.filter((s) => s.cost?.kwh != null).slice(0, 30);
  const unpriced = all.length - all.filter((s) => s.cost?.kwh != null).length;
  const at = new Date(res.data.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return (
    <section className="block">
      {res.stale && <p className="notice static">Offline — showing saved charging prices</p>}
      <div className="label">Charging nearby · {place} <span className="tag">Experimental</span></div>
      {!priced.length && <p className="muted">No charging prices published within 5 km.</p>}
      <ul className="list">
        {priced.map((s, i) => (
          <li key={s.id} className={'near' + (i === 0 ? ' best' : '')}>
            <div className="near-btn">
              <span className="srow-main"><b>{s.name}</b>
                <span className="muted small">{s.addr}</span>
                <span className="small mono">{s.dc ? 'DC' : 'AC'} {s.kw} kW · {s.free}/{s.n} free</span>
                {s.cost && extraText(s.cost) && <span className="muted small">{extraText(s.cost)}</span>}</span>
              <span className="srow-side"><span className="near-price">{i === 0 && <Kiesel mood="happy" className="best-kiesel" label="Cheapest nearby" />}<span className="price">{kwhText(s.cost!)}</span></span>
                <span className="muted small">€/kWh · {dist(s.dist)}</span></span>
            </div>
          </li>
        ))}
      </ul>
      <p className="muted small">Experimental: coverage and prices may be incomplete. Ad-hoc prices as published by the operators, incl. VAT; a charging card or app can differ.
        {unpriced > 0 ? ` ${unpriced} more nearby without a published price.` : ''} Updated {at}.</p>
    </section>
  );
}
