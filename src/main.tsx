import { lazy, StrictMode, Suspense, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/literata/latin-400.css';
import '@fontsource/literata/latin-500.css';
import '@fontsource/literata/latin-ext-400.css';
import '@fontsource/literata/latin-ext-500.css';
import { registerSW } from 'virtual:pwa-register';
import './styles/theme.css';
import App from './App';
import { Mascot } from './components/Loading';
import Splash from './components/Splash';
import { setRegistration } from './lib/updater';
import ErrorBoundary from './components/ErrorBoundary';
import { installErrorHandlers } from './lib/errlog';
import { applyTheme, loadTheme } from './lib/theme';
import { isStandalone, startAnalytics, track } from './lib/analytics';

applyTheme(loadTheme());

// autoUpdate: a new service worker activates and reloads the page. Ask for one on every open (load and
// return to foreground) and once an hour while the app stays open.
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    setRegistration(reg);
    void reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => {});
    });
    setInterval(() => { if (navigator.onLine) void reg.update().catch(() => {}); }, 60 * 60 * 1000);
  },
});

// No router: extra pages by path, all lazy-loaded so the main bundle stays small.
const Admin = lazy(() => import('./pages/Admin'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Impressum = lazy(() => import('./pages/Impressum'));
const About = lazy(() => import('./pages/About'));
const path = location.pathname.replace(/\/+$/, '') || '/';
const PAGES: Record<string, () => ReactElement> = {
  '/admin': () => <Admin />, '/privacy': () => <Privacy />, '/impressum': () => <Impressum />, '/about': () => <About />,
};
const app = <App />;
const page = PAGES[path]?.() ?? (path === '/' ? <Splash>{app}</Splash> : app);

if (path === '/') {
  startAnalytics(); // does nothing without consent or without VITE_SUPABASE_URL
  track('app_open', { mode: isStandalone() ? 'standalone' : 'browser' });
}

installErrorHandlers();
createRoot(document.getElementById('root')!).render(
  <StrictMode><ErrorBoundary><Suspense fallback={<main className="screen splash"><Mascot className="mascot-bounce" /></main>}>{page}</Suspense></ErrorBoundary></StrictMode>,
);
