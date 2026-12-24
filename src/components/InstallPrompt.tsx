import { useEffect, useState } from 'react';
import { track } from '../lib/analytics';

// Chrome, Edge and Android offer a real install prompt; iOS Safari has none, so it gets steps instead.
type BIP = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: BIP | null = null;
let installed = false;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());

if (typeof window !== 'undefined') {
  // Captured at module load so an early event is not missed.
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIP; notify(); });
  // A bare count (no ID, no place: the server drops both for this event). Also fires when installed from the browser menu.
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; track('installed'); notify(); });
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Gentle card at the bottom offering to install the app. Shown on every open until the app is installed. */
export default function InstallPrompt() {
  const [, bump] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    const f = () => bump((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);

  if (hidden || installed || isStandalone()) return null;
  const ios = isIOS();
  if (!deferred && !ios) return null;

  const install = async () => {
    if (ios) { setSteps(true); return; }
    const p = deferred;
    if (!p) return;
    await p.prompt();
    const { outcome } = await p.userChoice;
    deferred = null;
    if (outcome === 'accepted') installed = true; // the 'installed' count comes from the appinstalled event
    else track('install_later');
    setHidden(true);
  };

  return (
    <div className="install-pop" role="dialog" aria-label="Install Tanken">
      <p className="install-title">Keep Tanken on your home screen</p>
      <p className="install-text muted">
        {ios && steps
          ? <>In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>.</>
          : 'One tap to today’s prices, and it works offline too.'}
      </p>
      <div className="install-actions">
        {!(ios && steps) && <button type="button" className="btn solid" onClick={install}>{ios ? 'Show me how' : 'Install'}</button>}
        <button type="button" className="btn" onClick={() => { track('install_later'); setHidden(true); }}>Not now</button>
      </div>
    </div>
  );
}
