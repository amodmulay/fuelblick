import { useEffect, useState, type ReactNode } from 'react';
import { Mascot } from './Loading';

// Shown once per app open (not on later screens). The app mounts underneath, so it loads during the splash.
// The mascot is a PLACEHOLDER pebble (concept "Kiesel") until the final drawing is in the repo.
export const SPLASH_MS = 2500;

export default function Splash({ children }: { children: ReactNode }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDone(true), SPLASH_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      {children}
      {!done && (
        <div className="splash-overlay" role="dialog" aria-label="Tanken">
          <div className="splash-body">
            <Mascot className="mascot-jump" />
            <p className="splash-greeting">Hi, I&apos;m Kiesel. Welcome to Refueling Intelligently.</p>
          </div>
          <p className="splash-name">Tanken</p>
        </div>
      )}
    </>
  );
}
