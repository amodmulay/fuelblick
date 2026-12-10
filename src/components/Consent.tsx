import { useState } from 'react';
import { analyticsEnabled, isStandalone, track, tracker } from '../lib/analytics';

/** Called after the user says yes, so the open that brought them here is counted too. */
export function grantConsent() {
  tracker.setConsent(true);
  track('consent_set', { value: true });
  track('app_open', { mode: isStandalone() ? 'standalone' : 'browser' });
}

/** Bottom banner, shown until the user answers. Analytics stays off unless they tap Allow. */
export default function ConsentBanner() {
  const [answered, setAnswered] = useState(() => tracker.consent() !== null);
  if (!analyticsEnabled() || answered) return null;
  return (
    <div className="consent" role="dialog" aria-label="Usage statistics">
      <div className="consent-inner">
        <p>May Tanken count anonymous usage (which screens and stations are viewed)? No location coordinates, no typed text, no IP address. <a href="/privacy">Privacy</a></p>
        <div className="actions">
          <button className="btn solid" onClick={() => { grantConsent(); setAnswered(true); }}>Allow</button>
          <button className="btn" onClick={() => { tracker.setConsent(false); setAnswered(true); }}>No thanks</button>
        </div>
      </div>
    </div>
  );
}
