import { useEffect, useState, type ReactNode } from 'react';
import { Mascot } from './Loading';

// Shown once per app open (not on later screens). The app mounts underneath, so it loads during the splash.
// The mascot is a PLACEHOLDER pebble (concept "Kiesel") until the final drawing is in the repo.
export const SPLASH_MS = 2500;

export default function Splash({ children }: { children: ReactNode }) {
  const [done, setDone] = useState(false);
  const [sponsor, setSponsor] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDone(true), SPLASH_MS);
    return () => clearTimeout(t);
  }, []);
  // Tapping "Show sponsor ad" keeps the splash open until "Continue" is tapped.
  const show = !done || sponsor;
  return (
    <>
      {children}
      {show && (
        <div className="splash-overlay" role="dialog" aria-label="Tanken">
          <div className="splash-body">
            <Mascot className="mascot-jump" />
            <p className="mono muted splash-name">Tanken</p>
          </div>
          <div className="splash-foot">
            {sponsor ? (
              <>
                <div className="splash-ad" data-placeholder="sponsor">Sponsor ad placeholder</div>
                <button className="btn box" onClick={() => setSponsor(false)}>Continue</button>
              </>
            ) : (
              <button className="btn" onClick={() => setSponsor(true)}>Show sponsor ad</button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
