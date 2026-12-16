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
