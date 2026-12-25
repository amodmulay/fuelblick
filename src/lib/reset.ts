// "Clear saved data": forget everything this device stored (place, station, settings, stats ID, saved prices) and start from scratch.
import { disablePush, pushOn } from './push';

export async function clearAllData() {
  try { if (pushOn()) await disablePush(); } catch { /* the server drops dead subscriptions on its own */ }
  try { Object.keys(localStorage).filter((k) => k.startsWith('tanken')).forEach((k) => localStorage.removeItem(k)); } catch { /* storage blocked */ }
  window.location.replace('/');
}

/** Asks first; used by Settings and by the first setup screen. */
export function confirmClear() {
  if (window.confirm('Delete everything Tanken saved on this device (location, station, settings, usage-stats choice) and start again?')) void clearAllData();
}
