// Appearance: 'auto' follows the system; light/dark override it via html[data-theme] (see theme.css).
export type Theme = 'auto' | 'light' | 'dark';
export const THEMES: { id: Theme; label: string }[] = [
  { id: 'auto', label: 'Auto' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' },
];
const KEY = 'tanken-theme'; // also read by the inline script in index.html (avoids a flash on load)
const BG = { light: '#EDEBE6', dark: '#1E1E1C' };

export function loadTheme(): Theme {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'auto'; } catch { return 'auto'; }
}
export function saveTheme(t: Theme) {
  try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* ignore */ }
}
export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
  // Status-bar colour: pin both theme-color metas to the chosen theme, or restore their media defaults.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const sys = m.media.includes('dark') ? BG.dark : BG.light;
    m.content = t === 'auto' ? sys : BG[t];
  });
}
