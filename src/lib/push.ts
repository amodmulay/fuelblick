// Price-drop notifications (Web Push). The server (api/push-check.ts) checks the preferred station's price and pushes
// when it falls, up to the daily limit the user picks in Settings. This file only manages the browser subscription and the on/off flag.
import type { Prefs } from './api';

const ON = 'tanken.push', TEST = 'tanken.pushTest', PER_DAY = 'tanken.pushPerDay';

/** Choices for "notifications per day" in Settings (must match PER_DAY in api/push.ts). */
export const PER_DAY_OPTIONS = [1, 3, 5, 10];
export const loadPerDay = () => { const n = Number(localStorage.getItem(PER_DAY)); return PER_DAY_OPTIONS.includes(n) ? n : 3; };
export const savePerDay = (n: number) => localStorage.setItem(PER_DAY, String(n));

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushOn = () => localStorage.getItem(ON) === '1' && pushSupported() && Notification.permission === 'granted';

// Test mode (remove later): open the app once with ?pushtest=<PUSH_TEST_TOKEN> to get a push on every price change,
// ?pushtest=off to stop. The server ignores the flag unless the token matches its env var.
export function readTestToken() {
  const t = new URLSearchParams(location.search).get('pushtest');
  if (t === null) return;
  if (t === 'off') localStorage.removeItem(TEST); else localStorage.setItem(TEST, t);
}
const testToken = () => localStorage.getItem(TEST) || undefined;

const b64 = (s: string) => {
  const raw = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const post = (body: unknown) =>
  fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); });

async function send(sub: PushSubscription, p: Prefs, name: string) {
  await post({ action: 'subscribe', sub: sub.toJSON(), stationId: p.stationId, fuel: p.fuel, name, perDay: loadPerDay(), test: testToken() });
}

/** Asks for permission, subscribes and registers the preferred station. Throws a user-readable message on failure. */
export async function enablePush(p: Prefs, name: string) {
  if (!pushSupported()) throw new Error('Not supported here. On iPhone, add Tanken to the Home Screen first.');
  if (!p.stationId) throw new Error('Pick a preferred station first.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked in your browser settings.');
  const reg = await navigator.serviceWorker.ready;
  const { key } = await fetch('/api/push').then((r) => (r.ok ? r.json() : Promise.reject()))
    .catch(() => { throw new Error('Notifications are not available right now.'); });
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  await send(sub, p, name).catch(() => { throw new Error('Could not turn on notifications. Try again later.'); });
  localStorage.setItem(ON, '1');
}

export async function disablePush() {
  localStorage.removeItem(ON);
  const sub = pushSupported() ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
  if (!sub) return;
  await post({ action: 'unsubscribe', sub: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** Re-sends the subscription (station/fuel changes, keeps it from expiring). Silent; no-op when off. */
export async function syncPush(p: Prefs, name: string) {
  if (!pushOn() || !p.stationId) return;
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub) await send(sub, p, name).catch(() => {});
}
