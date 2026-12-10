/** Background content refresh: the service worker registration is shared so the UI can trigger a check. */
let registration: ServiceWorkerRegistration | undefined;

export const CHECK_INTERVAL_S = 300;

export function setRegistration(reg: ServiceWorkerRegistration | undefined) {
  registration = reg;
}

/** Ask the browser for a new service worker (autoUpdate reloads the page when one arrives). */
export async function checkForUpdate(): Promise<void> {
  try { await registration?.update(); } catch { /* offline: try again next round */ }
}
