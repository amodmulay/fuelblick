import { useEffect, useState } from 'react';
import Loading from './Loading';
import { ago, dist, geocode, useSuggestions, type Place } from '../lib/api';
import { track } from '../lib/analytics';
import { facts, fetchParking, isLive, nameOf, navUrl, nearest, type ParkingData, type Spot } from '../lib/parking';

/** Car parks near the user or near a typed destination, nearest first. Tapping one opens driving directions in Google Maps. */
export default function Parking({ lat, lng, place, located, onClose }: { lat: number; lng: number; place: string; located: boolean; onClose: () => void }) {
  const [dest, setDest] = useState<Place | null>(null); // null = where the user is (or the saved place)
  const at = dest ?? { lat, lng, label: place };
  const [res, setRes] = useState<{ data: ParkingData; stale: boolean } | 'err' | null>(null);
  const [n, setN] = useState(0);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const { items: sugg, by, failed } = useSuggestions(q);

  useEffect(() => {
    let live = true;
    setRes(null);
    fetchParking(at.lat, at.lng, n > 0).then((r) => {
      if (!live) return;
      setRes(r);
      const l = nearest(r.data.places, at.lat, at.lng);
      track('parking_view', { sites: l.length, live: l.filter(isLive).length }); // counts only, never a place
    }).catch(() => live && setRes('err'));
    return () => { live = false; };
  }, [at.lat, at.lng, n]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (p: Place | null) => { setDest(p); setQ(''); setMsg(''); };
  const gps = () => navigator.geolocation?.getCurrentPosition(
    (p) => go({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'your location' }),
    () => setMsg('Could not get your location. Type a destination instead.'), { timeout: 15000, maximumAge: 60000 });
  // Parking is about where the user is, not where they fill up: ask once on opening. Until then the saved place is shown.
  useEffect(() => { if (!located) gps(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const search = async () => {
    if (!q.trim()) return;
    try { const r = sugg[0] ?? await geocode(q.trim()); if (r) go(r); else setMsg('Nothing found. Check the spelling, or try a postcode or city in Germany.'); }
    catch { setMsg('Search failed. Check your connection.'); }
  };

  const data = res && res !== 'err' ? res.data : null;
  const list = data ? nearest(data.places, at.lat, at.lng) : [];
  return (<>
    <p><button className="linkbtn" onClick={onClose}>← Back to prices</button></p>
    <section className="block">
      <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="row-form">
        <input className="input" value={q} onChange={(e) => { setQ(e.target.value); setMsg(''); }} placeholder="Where are you going?" aria-label="Destination" autoComplete="off" />
        <button className="btn" type="submit">Search</button>
      </form>
      {sugg.length > 0 && <ul className="list" aria-label="Suggestions">
        {sugg.map((s) => <li key={s.label}><button className="srow" onClick={() => go(s)}><span className="srow-main"><b>{s.label}</b></span></button></li>)}
      </ul>}
      {sugg.length > 0 && by === 'locationiq' && <p className="muted small"><a href="https://locationiq.com/?ref=link-back" target="_blank" rel="noopener noreferrer">Search by LocationIQ.com</a></p>}
      {failed && <p className="muted small">Suggestions are unavailable right now. Type the full address and press Search.</p>}
      {msg && <p className="notice static err">{msg}</p>}
      <p className="small"><button className="linkbtn" onClick={gps}>Use my current location</button></p>
    </section>

    {res === null && <Loading what="parking" />}
    {res === 'err' && <p className="notice static">Parking unavailable right now. Try again in a few minutes.</p>}
    {res && res !== 'err' && res.stale && <p className="notice static">Offline — showing the saved list</p>}
    {data && <section className="block">
      <div className="label">Parking · {at.label}</div>
      {!list.length && <p className="muted">No public car parks found within 5 km.</p>}
      <ul className="list">{list.map((s) => <Row key={s.id} s={s} />)}</ul>
      <p className="muted small">Tap a car park to navigate with Google Maps. Free spaces appear only where the operator publishes them. Without guarantee: check the signs on site.</p>
      <p className="muted small">© OpenStreetMap contributors, Overture Maps Foundation{data.by.length > 0 && ` · ${data.by.join(', ')} via MobiData BW`}</p>
    </section>}
    {data && <div className="foot-row">
      <span className="mono muted">Updated {new Date(data.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>
      <button className="btn box" onClick={() => { track('manual_refresh'); setN((v) => v + 1); }}>Refresh</button>
    </div>}
  </>);
}

function Row({ s }: { s: Spot & { dist: number } }) {
  return (
    <li className="near">
      <a className="near-btn park" href={navUrl(s)} target="_blank" rel="noopener noreferrer" data-track="parking_nav" aria-label={`Navigate to ${nameOf(s)}`}>
        <span className="p-sign" aria-hidden="true">P</span>
        <span className="srow-main"><b>{nameOf(s)}</b>
          {facts(s) && <span className="muted small">{facts(s)}</span>}
          <span className="small park-go">Navigate ↗</span></span>
        <span className="srow-side">
          {isLive(s) && <><span className="park-free"><b>{s.free}</b> free</span><span className="muted small">{ago(s.freeAt!)}</span></>}
          <span className="muted small">{dist(s.dist)}</span></span>
      </a>
    </li>
  );
}
