// Pop-ups sent by the server, shown even when the app is closed. Every push must
// show something: browsers withdraw the permission of one that stays silent.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* shown with the defaults */ }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Shwari', {
      body: data.body || '',
      tag: data.tag,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { link: data.link || '/' },
    })
  );
});

// A tap on a pop-up shown by the service worker opens the dashboard at its page.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = event.notification.data && event.notification.data.link;
  const url = new URL(link && link.startsWith('/') ? link : '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) =>
      open.length
        ? open[0].focus().then((c) => c.navigate(url)).catch(() => self.clients.openWindow(url))
        : self.clients.openWindow(url)
    )
  );
});
