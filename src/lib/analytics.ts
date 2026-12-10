// First-party analytics. Off until the user consents; without consent no ID is created or stored.
// Events queue in memory + localStorage (cap 500) and go to /api/track in batches of up to 50 every 10 s,
// via sendBeacon when the page is hidden. Failed sends stay queued and retry later (and when back online).
// If VITE_SUPABASE_URL is not set at build time, nothing is tracked and no banner is shown.

export type Props = Record<string, string | number | boolean | null>;
export type QueuedEvent = { name: string; ts: string; session_id: string; content_id?: string; path: string; props: Props };
export type Batch = { anon_id: string; token?: string; events: QueuedEvent[] };
export type Consent = 'yes' | 'no' | null;

export type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type TrackerDeps = {
  enabled: boolean;
  storage: KV;
  now: () => number;
  uuid: () => string;
  /** Sends one batch; resolves true when the server accepted it. */
  send: (b: Batch, beacon: boolean) => Promise<boolean>;
  path?: () => string;
  /** Sign-in token, if this device signed in to /admin. Only used so the server can tag the owner's events. */
  token?: () => string | undefined;
};

export const K = { consent: 'tanken-consent', anon: 'tanken-aid', session: 'tanken-sid', queue: 'tanken-q' };
export const QUEUE_CAP = 500, BATCH = 50, IDLE_MS = 30 * 60_000, FLUSH_MS = 10_000;

export function createTracker(d: TrackerDeps) {
  const read = <T,>(k: string): T | null => { try { return JSON.parse(d.storage.getItem(k) || 'null') as T | null; } catch { return null; } };
  let queue: QueuedEvent[] = read<QueuedEvent[]>(K.queue) ?? [];
  let sending = false;
  const persist = () => { try { d.storage.setItem(K.queue, JSON.stringify(queue)); } catch { /* storage full */ } };

  const consent = (): Consent => { const v = d.storage.getItem(K.consent); return v === 'yes' || v === 'no' ? v : null; };
  const active = () => d.enabled && consent() === 'yes';

  function anonId(): string {
    let id = d.storage.getItem(K.anon);
    if (!id) { id = d.uuid(); d.storage.setItem(K.anon, id); }
    return id;
  }
  function sessionId(): string {
    const s = read<{ id: string; last: number }>(K.session);
    const t = d.now();
    const id = s && t - s.last < IDLE_MS ? s.id : d.uuid();
    d.storage.setItem(K.session, JSON.stringify({ id, last: t }));
    return id;
  }

  function track(name: string, props: Props = {}, contentId?: string) {
    if (!active()) return;
    anonId();
    const ev: QueuedEvent = { name, ts: new Date(d.now()).toISOString(), session_id: sessionId(), path: d.path?.() ?? '/', props };
    if (contentId) ev.content_id = contentId;
    queue.push(ev);
    if (queue.length > QUEUE_CAP) queue = queue.slice(-QUEUE_CAP);
    persist();
  }

  async function flush(beacon = false): Promise<void> {
    if (!active() || sending || !queue.length) return;
    sending = true;
    const events = queue.slice(0, BATCH);
    const b: Batch = { anon_id: anonId(), events };
    const tok = d.token?.();
    if (tok) b.token = tok;
    try {
      if (await d.send(b, beacon)) { queue = queue.slice(events.length); persist(); }
    } catch { /* keep queued, retry later */ }
    finally { sending = false; }
  }

  function setConsent(yes: boolean) {
    d.storage.setItem(K.consent, yes ? 'yes' : 'no');
    if (!yes) { queue = []; for (const k of [K.anon, K.session, K.queue]) d.storage.removeItem(k); }
  }

  return { track, flush, setConsent, consent, active, pending: () => queue.length };
}
export type Tracker = ReturnType<typeof createTracker>;

/** Reads the Supabase session token that supabase-js stores after signing in to /admin. */
function supabaseToken(): string | undefined {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith('sb-') && k.endsWith('-auth-token')) return (JSON.parse(localStorage.getItem(k)!) as { access_token?: string }).access_token;
    }
  } catch { /* ignore */ }
  return undefined;
}

const browser = typeof window !== 'undefined';
export const tracker = createTracker({
  enabled: browser && import.meta.env.PROD && !!import.meta.env.VITE_SUPABASE_URL,
  storage: browser ? localStorage : { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  now: Date.now,
  uuid: () => crypto.randomUUID(),
  path: () => location.pathname,
  token: supabaseToken,
  send: async (b, beacon) => {
    const body = JSON.stringify(b);
    if (beacon && navigator.sendBeacon) return navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
    const r = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true });
    return r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429); // 4xx (bad batch) would never succeed: drop it
  },
});
export const track = tracker.track;
export const analyticsEnabled = () => browser && import.meta.env.PROD && !!import.meta.env.VITE_SUPABASE_URL;

let started = false;
/** Starts the timer and listeners. Call once at app start. */
export function startAnalytics() {
  if (started || !analyticsEnabled()) return;
  started = true;
  setInterval(() => void tracker.flush(), FLUSH_MS);
  addEventListener('online', () => void tracker.flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void tracker.flush(true); });
  // Automatic click tracking: <button data-track="name">
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.('[data-track]');
    const t = el?.getAttribute('data-track');
    if (t) track('click', { target: t.slice(0, 40) });
  }, { capture: true });
}

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
