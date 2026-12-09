/*
 * Service worker of the mail app (/mail), registered with scope /mail beside the ERP's own (push-sw.js, scope /).
 * A registration of its own gives the mail app its own push subscription, so its notifications (new mail, a task
 * whose hour has come) go to the phones that asked for them in the mail app, and the ERP's news stays in the ERP.
 *
 * The backend sends {kind, title, body, url, tag}. With the mail app in view the page says it itself (a toast, the
 * list reads again): a system banner on top would say it twice. Otherwise the banner shows, replaces an older one
 * about the same conversation (tag), and a dot comes on the app's icon; the page sets the real count when it opens.
 * It keeps no caches and handles no fetch; a new version takes over at once (see push-sw.js for why).
 */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

const inMail = (client) => {
  try { return new URL(client.url).pathname.startsWith('/mail'); } catch { return false; }
};

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* plain text */ }
  const title = data.title || 'Enrosed Mail';
  const body = data.body || '';
  const kind = data.kind || 'mail';
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/mail';
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : kind;

  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mailClients = clients.filter(inMail);
    const inView = mailClients.some((client) => client.visibilityState === 'visible');
    for (const client of mailClients) client.postMessage({ source: 'enrosed-mail-push', kind, title, body, url, tag, inView });
    /* The test banner always shows: it is asked for with the app in view, to see that this phone can show one. */
    if (inView && kind !== 'mail-test') return;
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      try { await self.navigator.setAppBadge(); } catch { /* no badge on this platform */ }
    }
    await self.registration.showNotification(title, {
      body, tag, renotify: true, icon: '/icons/mail-192.png', badge: '/icons/mail-192.png', data: { url },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/mail';
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    /* The open mail app goes there; without one a new window opens (the installed app, when there is one). */
    const client = clients.find(inMail);
    if (client && 'focus' in client) {
      await client.focus();
      client.postMessage({ source: 'enrosed-mail-push', kind: 'open', url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
