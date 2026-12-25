import Kiesel from './Kiesel';
import { analyticsEnabled, isStandalone, track, tracker } from '../lib/analytics';

/** Saves the chosen level and counts the open that brought the user here. */
export function chooseLevel(level: 'full' | 'min', repeat = false) {
  tracker.setConsent(level);
  track('consent_set', { level });
  if (!repeat) track('app_open', { mode: isStandalone() ? 'standalone' : 'browser' });
}

/** True until the user has picked a stats level (only when analytics is configured). */
export function needsConsent() {
  return analyticsEnabled() && tracker.consent() === null;
}

/**
 * Privacy dialog, shown once before the app can be used. Two equal choices, nothing preselected (valid consent needs an
 * active choice). Maximum = consent (Art. 6 (1) (a) GDPR, § 25 (1) TDDDG); Minimum = anonymous counts on legitimate interest.
 */
export default function ConsentGate({ onDone, repeat }: { onDone: () => void; repeat?: boolean }) {
  const pick = (l: 'full' | 'min') => { chooseLevel(l, repeat); onDone(); };
  return (
    <main className="screen"><div className="measure">
      <h1 className="brand"><Kiesel className="brand-kiesel" />Tanken</h1>
      <section role="dialog" aria-modal="true" aria-labelledby="consent-h">
        <h2 className="sec" id="consent-h">Privacy and usage stats</h2>
        <p>Tanken is free. It relies on anonymous usage statistics to improve the app, build new features and fund itself through
          advertising. Without them this service cannot be kept free, so please choose a level.</p>

        <div className="choice">
          <h3>Maximum</h3>
          <p className="muted small">With your consent, a random ID (not linked to your name) is stored on this device so we can count
            returning users and see how the app is used: screens, setup steps, fuel type, stations viewed, settings changed.</p>
          <button className="btn solid" onClick={() => pick('full')}>Allow maximum</button>
        </div>
        <div className="choice">
          <h3>Minimum</h3>
          <p className="muted small">Nothing is stored on this device and no ID is created. We only count app opens and which station
            prices are shown.</p>
          <button className="btn solid" onClick={() => pick('min')}>Use minimum</button>
        </div>

        <p className="muted small">Both levels: country, region and city as estimated by our host, plus device type, system and browser.
          If something breaks, a technical error report (error text and page, no ID) is stored too.
          Never your IP address, coordinates or anything you type. Data is stored in the EU and deleted after 13 months; advertisers only
          see totals. You can switch levels or withdraw consent any time in settings.</p>
        <p className="small"><a href="/privacy">Privacy policy</a> · <a href="/impressum">Impressum</a></p>
      </section>
    </div></main>
  );
}
