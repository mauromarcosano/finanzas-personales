/* Service Worker for Web Push Notifications (no fetch interception) */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (_) {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'Mi Billetera Virtual';
  const options = {
    body: payload.body || 'Tenés un nuevo movimiento para revisar.',
    icon: payload.icon || '/apple-touch-icon.png',
    badge: payload.badge || '/apple-touch-icon.png',
    tag: payload.tag || 'billetera-alerta',
    renotify: true,
    data: {
      url: payload.url || '/?review_pending=1',
      gastoId: payload.gastoId || null
    }
  };

  const tasks = [self.registration.showNotification(title, options)];

  if (
    typeof self.registration.setAppBadge === 'function' &&
    typeof payload.pendingCount === 'number' &&
    payload.pendingCount > 0
  ) {
    tasks.push(self.registration.setAppBadge(payload.pendingCount).catch(() => {}));
  }

  event.waitUntil(Promise.all(tasks));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/?review_pending=1';
  const gastoId = data.gastoId || null;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.postMessage({
            type: 'OPEN_PENDING_REVIEW',
            gastoId,
            url: targetUrl
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return null;
    })
  );
});
