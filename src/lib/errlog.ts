// Error reporting: sends unexpected errors to /api/log-error (api/log-error.ts, migration 0009), shown in /admin.
// Works at both consent levels and stores nothing on the device: no ID, no queue. The server never stores the IP, and it
// strips query strings from URLs in the text. Never put user-typed text or coordinates into an error message.
// Does nothing in dev and while offline. At most MAX_REPORTS distinct reports per page load, so a loop can't flood the server.

/** Keep in sync with AREAS in api/log-error.ts. */
export type ErrorArea = 'window.onerror' | 'unhandledrejection' | 'react' | 'api:area' | 'api:station' | 'api:push' | 'api:ev' | 'api:parking' | 'refresh';

const MAX_REPORTS = 10;
const sent = new Set<string>();

export function reportError(area: ErrorArea, err: unknown) {
  try {
    if (typeof window === 'undefined' || !import.meta.env.PROD || !navigator.onLine) return;
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Non-error value thrown');
    const message = e.message;
    // "Script error." (cross-origin, no details) and ResizeObserver loop notices are browser noise, not bugs.
    if (!message || message === 'Script error.' || message.startsWith('ResizeObserver loop')) return;
    const key = `${area}|${message}`;
    if (sent.has(key) || sent.size >= MAX_REPORTS) return;
    sent.add(key);
    const body = JSON.stringify({ area, message, stack: e.stack, path: location.pathname, build: __BUILD_SHA__ });
    if (navigator.sendBeacon?.('/api/log-error', new Blob([body], { type: 'application/json' }))) return;
    void fetch('/api/log-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* reporting must never break the app */ }
}

/** A dropped connection (fetch rejects with a TypeError). Not a bug, so callers skip reporting it. */
export const isNetworkError = (e: unknown) => e instanceof TypeError && /fetch|network|load failed|abort/i.test(e.message);

/** Reports errors nobody caught. Call once at start. */
export function installErrorHandlers() {
  addEventListener('error', (ev) => reportError('window.onerror', ev.error ?? ev.message));
  addEventListener('unhandledrejection', (ev) => reportError('unhandledrejection', ev.reason));
}
