// Imported into the generated service worker (vite.config.ts workbox.importScripts). Shows price-drop pushes from api/push-check.ts.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { /* plain text */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Tanken', {
    body: d.body || 'Price dropped',
    icon: 'icons/icon-192.png',
    tag: 'tanken-price',
    renotify: true,
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
