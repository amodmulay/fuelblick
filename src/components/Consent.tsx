import { useState } from 'react';
import { analyticsEnabled, isStandalone, track, tracker } from '../lib/analytics';

/** Saves the chosen level and counts the open that brought the user here. */
export function chooseLevel(level: 'full' | 'min') {
  tracker.setConsent(level);
  track('consent_set', { level });
  track('app_open', { mode: isStandalone() ? 'standalone' : 'browser' });
}

/** True until the user has picked a stats level (only when analytics is configured). */
export function needsConsent() {
  return analyticsEnabled() && tracker.consent() === null;
}

/** Full screen, shown once before the app can be used. There is no "off": the free service depends on these stats. */
export default function ConsentGate({ onDone }: { onDone: () => void }) {
  const [level, setLevel] = useState<'full' | 'min'>('full');
  return (
    <main className="screen"><div className="measure">
      <h1 className="brand">Tanken</h1>
      <h2 className="sec">Anonymous usage stats</h2>
      <p>Tanken is free. It relies on anonymous usage statistics to improve the app, build new features and fund itself
        through advertising. Without them this service cannot be kept free, so please choose one of the two levels.</p>
      <div className="seg big" role="radiogroup" aria-label="Usage stats level">
        <button role="radio" aria-checked={level === 'full'} aria-pressed={level === 'full'} onClick={() => setLevel('full')}>Maximum</button>
        <button role="radio" aria-checked={level === 'min'} aria-pressed={level === 'min'} onClick={() => setLevel('min')}>Minimum</button>
      </div>
      {level === 'full'
        ? <p className="muted small">Helps us most. A random ID (not linked to you) lets us count returning users and how the app is used:
            screens, setup steps, fuel type, stations viewed, settings changed. Plus country, region and city as estimated by our host,
            and device type, system and browser.</p>
        : <p className="muted small">The bare minimum. Nothing is stored on your device and no ID is created. We only count app opens
            and which station prices are shown, with country, region and city as estimated by our host, and device type, system and browser.</p>}
      <p className="muted small">Never: your IP address, your coordinates, or anything you type. Change it any time in settings. <a href="/privacy">Privacy</a></p>
      <div className="actions"><button className="btn solid" onClick={() => { chooseLevel(level); onDone(); }}>Continue</button></div>
    </div></main>
  );
}
