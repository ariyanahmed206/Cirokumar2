/* Chirokumar Sangha Bangladesh — Web Push & Notification Click Handler */
/* Loaded by Workbox (/sw.js) via importScripts in production and standalone on website browsers */

self.addEventListener('push', (event) => {
  let payload = {
    title: 'চিরকুমার সংঘ বাংলাদেশ',
    body: 'নতুন একটি বিজ্ঞপ্তি প্রকাশিত হয়েছে।',
    url: '/notifications',
    tag: 'cksb-general',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: parsed.url || payload.url,
        tag: parsed.tag || payload.tag,
      };
    } catch {
      try {
        const text = event.data.text();
        if (text) payload.body = text;
      } catch {
        // fallback to defaults
      }
    }
  }

  const options = {
    body: payload.body,
    icon: '/pwa-192x192.png?v=2',
    badge: '/pwa-192x192.png?v=2',
    tag: payload.tag,
    renotify: true,
    data: { url: payload.url || '/notifications' },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, options),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            try {
              client.postMessage({
                type: 'CKSB_SYNC_NOW',
                url: payload.url || '/notifications',
                tag: payload.tag,
              });
            } catch {
              // ignore closed client
            }
          }
        })
        .catch(() => undefined),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/notifications';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url && 'focus' in client) {
            try {
              client.postMessage({
                type: 'CKSB_SYNC_NOW',
                url: targetUrl,
              });
            } catch {
              // ignore closed client
            }
            if ('navigate' in client) {
              client.navigate(targetUrl).catch(() => undefined);
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});
