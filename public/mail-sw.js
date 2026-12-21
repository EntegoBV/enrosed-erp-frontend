/*
 * Service worker of the mail app (/mail), registered with scope /mail beside the ERP's own (push-sw.js, scope /).
 * A registration of its own gives the mail app its own push subscription, so its notifications (new mail, a task
 * whose hour has come) go to the phones that asked for them in the mail app, and the ERP's news stays in the ERP.
 *
 * Every user-visible push gets a system banner immediately, even when a window is open. WebKit revokes
 * permission after silent pushes. The app refreshes its lists and only toasts as a fallback on failure.
 * It keeps no caches and handles no fetch; a new version takes over at once (see push-sw.js for why).
 */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

const inMail = (client) => {
  try { return new URL(client.url).pathname.startsWith('/mail'); } catch { return false; }
};

const mailTarget = (value) => typeof value === 'string' && /^\/mail(?:\/\d+|\/opvolgen(?:\?taak=\d+)?)?$/.test(value) ? value : '/mail';

self.addEventListener('push', (event) => {
  let data;
  try { data = event.data?.json(); } catch { /* malformed data still needs a visible notification */ }
  const title = data?.title || 'Enrosed Mail';
  const body = data?.body || '';
  const kind = data?.kind || 'mail';
  const url = mailTarget(data?.url);
  const tag = typeof data?.tag === 'string' && data.tag ? data.tag : kind;
  event.waitUntil((async () => {
    let banner = false;
    try {
      await self.registration.showNotification(title, {
        body, tag, renotify: true, icon: '/icons/mail-192.png', badge: '/icons/mail-192.png', data: { url },
      });
      banner = true;
    } catch { /* an open app can still display a toast */ }
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const pages = clients.filter(inMail);
    const inView = pages.some(client => client.visibilityState === 'visible');
    for (const client of pages) client.postMessage({ source: 'enrosed-mail-push', kind, title, body, url, tag, inView, banner });
    if (!inView && kind !== 'mail-test' && typeof self.navigator?.setAppBadge === 'function') {
      try { await self.navigator.setAppBadge(); } catch { /* no badge on this platform */ }
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = mailTarget(event.notification.data?.url);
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
