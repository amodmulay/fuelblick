import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/literata/latin-400.css';
import '@fontsource/literata/latin-500.css';
import '@fontsource/literata/latin-ext-400.css';
import '@fontsource/literata/latin-ext-500.css';
import { registerSW } from 'virtual:pwa-register';
import './styles/theme.css';
import App from './App';
import { setRegistration } from './lib/updater';
import { applyTheme, loadTheme } from './lib/theme';

applyTheme(loadTheme());

// autoUpdate: a new service worker activates and reloads the page. Ask for one on load and on foreground.
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    setRegistration(reg);
    void reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => {});
    });
  },
});

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
