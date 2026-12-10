import { useEffect, useState } from 'react';

// Chrome, Edge and Android offer a real install prompt; iOS Safari has none, so it gets steps instead.
type BIP = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: BIP | null = null;
let installed = false;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());

if (typeof window !== 'undefined') {
  // Captured at module load so an early event is not missed.
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIP; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; notify(); });
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** Top toast offering to install the app. Shown on every open until the app is installed. */
export default function InstallToast() {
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
    if (outcome === 'accepted') installed = true;
    setHidden(true);
  };

  return (
    <div className="install-toast" role="dialog" aria-label="Install Tanken">
      <div className="install-inner">
        <p>
          {ios && steps
            ? <>In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>.</>
            : ios ? 'Install Tanken on your home screen for quick access.'
            : 'Install Tanken for quick access.'}
        </p>
        <div className="install-actions">
          {!(ios && steps) && <button type="button" className="btn solid" onClick={install}>{ios ? 'Show me how' : 'Install'}</button>}
          <button type="button" className="btn" onClick={() => setHidden(true)}>Not now</button>
        </div>
      </div>
    </div>
  );
}
