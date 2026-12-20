import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  // Release stamp shown in the home footer: when this build was made, plus the commit on Git deploys.
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __BUILD_SHA__: JSON.stringify((((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VERCEL_GIT_COMMIT_SHA) ?? '').slice(0, 7)),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'Tanken',
        short_name: 'Tanken',
        description: 'Fuel prices near you',
        display: 'standalone',
        background_color: '#EDEBE6',
        theme_color: '#EDEBE6',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // App shell only. API responses are cached by the app itself (localStorage), never by the service worker.
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
        // Push + notification click handlers (public/push-sw.js). No fetch handling, so /api stays uncached.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  // `npm run dev` has no serverless runtime, so /api goes to production (CDN-cached, key stays on Vercel).
  // Use `npx vercel dev` instead to run api/fuel.ts locally (needs TANKERKOENIG_API_KEY in .env.local).
  server: { proxy: { '/api': { target: 'https://tanken-amods-projects-0e3476d8.vercel.app', changeOrigin: true } } },
});
