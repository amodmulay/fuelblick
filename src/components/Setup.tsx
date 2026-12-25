import Kiesel from './Kiesel';
import { useEffect, useState } from 'react';
import { track } from '../lib/analytics';
import { confirmClear } from '../lib/reset';
import { saveEvPref, saveMode } from '../lib/ev';
import { FUELS, Price, address, dist, stationLabel, fetchStations, geocode, priceOf, suggest, type Fuel, type Prefs, type Station } from '../lib/api';

type Loc = { lat: number; lng: number; label: string };

/** Onboarding and settings: location -> fuel -> preferred station. */
export default function Setup({ initial, locationOnly, onPrivacy, onDone, onCancel }: { initial: Prefs | null; locationOnly?: boolean; onPrivacy?: () => void; onDone: (p: Prefs) => void; onCancel?: () => void }) {
  const [step, setStep] = useState(1);
  const [loc, setLoc] = useState<Loc | null>(initial);
  const [fuel, setFuel] = useState<Fuel>(initial?.fuel ?? 'e10');
  const [ev, setEv] = useState(false); // chose electricity on the fuel step
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [stations, setStations] = useState<Station[] | null>(null);

  const [sugg, setSugg] = useState<Loc[]>([]);
  const [by, setBy] = useState<'locationiq' | 'photon'>('locationiq');
  const [suggErr, setSuggErr] = useState(false);

  useEffect(() => { track('setup_start', { edit: !!initial }); }, [initial]);
  // Suggestions while typing: after a short pause, from 3 characters; a newer keystroke cancels the older request.
  useEffect(() => {
    const t = q.trim();
    if (t.length < 3) { setSugg([]); setSuggErr(false); return; }
    const ac = new AbortController();
    const id = setTimeout(() => { suggest(t, ac.signal).then((r) => { setSugg(r.items); setBy(r.by); setSuggErr(false); }).catch((e) => { if (!ac.signal.aborted) { setSugg([]); setSuggErr(true); } void e; }); }, 300);
    return () => { clearTimeout(id); ac.abort(); };
  }, [q]);
  const fail = (m: string) => { setErr(m); setBusy(false); };
  const useGps = () => {
    if (!navigator.geolocation) return fail('Location is not available on this device.');
    setBusy(true); setErr('');
    navigator.geolocation.getCurrentPosition(
      (p) => { track('setup_location', { method: 'gps', ok: true }); const r = { lat: p.coords.latitude, lng: p.coords.longitude, label: 'My location' }; setLoc(r); setBusy(false); next(r); },
      () => fail('Could not get your location. Type an address instead.'),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  };
  // Electricity mode only changes where you are: no fuel or station steps.
  const next = (r: Loc) => { if (locationOnly && initial) onDone({ ...initial, ...r }); else setStep(2); };
  const pick = (r: Loc) => { setLoc(r); setSugg([]); setBusy(false); next(r); };
  const search = async () => {
    if (!q.trim()) return;
    setBusy(true); setErr('');
    try {
      // Enter takes the best suggestion; with none, the exact Nominatim search.
      const r = sugg[0] ?? await geocode(q.trim());
      // Never the text itself: only its length and whether anything was found.
      track('setup_location', { method: 'search', q_len: q.trim().length, results: r ? 1 : 0 });
      if (!r) return fail('Nothing found. Check the spelling, or try a postcode or city in Germany.');
      pick(r);
    } catch { fail('Search failed. Check your connection.'); }
  };
  const toStations = async () => {
    if (!loc) return;
    if (ev) {
      // Electricity needs no station: remember the place, switch the app to electricity and finish.
      track('setup_fuel', { fuel: 'ev' }); track('setup_done', { edit: !!initial });
      saveMode('ev'); saveEvPref(null);
      onDone(initial ? { ...initial, ...loc } : { ...loc, fuel, stationId: '' });
      return;
    }
    track('setup_fuel', { fuel });
    setStep(3); setStations(null); setErr('');
    try { setStations((await fetchStations({ ...loc, stationId: '' })).data.stations); }
    catch { setErr('Could not load stations. Check your connection.'); }
  };

  return (
    <main className="screen"><div className="measure">
      <h1 className="brand"><Kiesel className="brand-kiesel" />Tanken</h1>
      <div className="label">Step {step} of 3{onCancel && <> · <button className="linkbtn" onClick={onCancel}>cancel</button></>}</div>

      {step === 1 && (<>
        <h2 className="sec">Where do you usually fill up?</h2>
        <p className="muted small">Type the address of your usual station or its area. It can be somewhere else than where you are now. Nearby prices will still follow your current location.</p>
        <button className="btn solid" disabled={busy} onClick={useGps}>Use my current location</button>
        <p className="muted small">or</p>
        <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="row-form">
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Street and town, postcode or city" aria-label="Address, postcode or city" autoComplete="off" />
          <button className="btn" type="submit" disabled={busy}>Search</button>
        </form>
        {sugg.length > 0 && (
          <ul className="list" aria-label="Suggestions">
            {sugg.map((s) => (
              <li key={s.label}><button className="srow" onClick={() => {
                track('setup_location', { method: 'search', q_len: q.trim().length, results: sugg.length });
                pick(s);
              }}><span className="srow-main"><b>{s.label}</b></span></button></li>
            ))}
          </ul>
        )}
        {sugg.length > 0 && by === 'locationiq' && <p className="muted small"><a href="https://locationiq.com/?ref=link-back" target="_blank" rel="noopener noreferrer">Search by LocationIQ.com</a></p>}
        {suggErr && !sugg.length && <p className="muted small">Suggestions are unavailable right now. Type the full address and press Search.</p>}
        {!initial && (<p className="muted small">
          {onPrivacy && <><button className="linkbtn" onClick={onPrivacy}>Back to privacy choice</button> · </>}
          <button className="linkbtn" onClick={confirmClear}>Start over (clear saved data)</button></p>)}
        {initial && loc && <p className="muted small">Current: {loc.label} · <button className="linkbtn" onClick={() => setStep(2)}>keep</button></p>}
      </>)}

      {step === 2 && (<>
        <h2 className="sec">Which fuel?</h2>
        <p className="muted small">{loc?.label}</p>
        <div className="seg big" role="group" aria-label="Fuel type">
          {FUELS.map((f) => <button key={f.id} aria-pressed={!ev && fuel === f.id} onClick={() => { setEv(false); setFuel(f.id); }}>{f.label}</button>)}
          <button aria-pressed={ev} onClick={() => setEv(true)}>Electricity *</button>
        </div>
        <div className="actions"><button className="btn" onClick={() => setStep(1)}>Back</button><button className="btn solid" onClick={() => void toStations()}>{ev ? 'Done' : 'Next'}</button></div>
        <p className="muted small">* Electricity is currently experimental due to patchy information available from providers.</p>
      </>)}

      {step === 3 && (<>
        <h2 className="sec">Pick your preferred station</h2>
        {!stations && !err && <p className="muted">Loading…</p>}
        <ul className="list">
          {stations?.map((s) => (
            <li key={s.id}><button className="srow" onClick={() => {
              if (!loc) return;
              track('setup_station', { fuel, label: stationLabel(s) }, s.id);
              track('setup_done', { edit: !!initial });
              onDone({ ...loc, fuel, stationId: s.id });
            }}>
              <span className="srow-main"><b>{s.brand || s.name}</b><span className="muted small">{s.brand && s.name !== s.brand ? s.name + ' · ' : ''}{address(s)}</span></span>
              <span className="srow-side"><Price v={priceOf(s, fuel)} /><span className="muted small">{dist(s.dist)}</span></span>
            </button></li>
          ))}
        </ul>
        <div className="actions"><button className="btn" onClick={() => setStep(2)}>Back</button></div>
      </>)}
      {err && <p className="notice static err">{err}</p>}
    </div></main>
  );
}
