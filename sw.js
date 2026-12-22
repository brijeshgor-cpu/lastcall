// Service worker: caches the app shell for fast start and offline display.
// Transport API responses are never served from this cache: a stale timetable must not look live.
// Offline journeys come from localStorage and are always labelled "Cached".
const VERSION = 'lastcall-v1.15.3'; // keep in step with js/version.js
const SHELL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon.png',
  'js/app.js', 'js/version.js', 'js/status.js', 'js/go.js', 'js/push.js', 'js/config.js', 'js/time.js', 'js/tfl.js', 'js/journey-model.js', 'js/planner.js', 'js/deadline.js',
  'js/location.js', 'js/countdown.js', 'js/monitor.js', 'js/notify.js', 'js/prefs.js', 'js/share.js', 'js/ui.js', 'js/lines.js', 'js/setup.js', 'js/native.js', 'js/plus.js',
  'icons/icon-192.png', 'icons/icon-512.png'];

const APP = VERSION.replace('lastcall-v', '');

// Install: download every file fresh. GitHub Pages' CDN can serve the previous release of a file for
// about 10 minutes after a deploy, so each request carries ?v=<version> (a URL the CDN has never
// cached) and skips the HTTP cache. Then check the files really are this release before taking over:
// a half-old, half-new app is worse than staying on the old one for a few more minutes.
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(SHELL.map(async (u) => {
      const res = await fetch(new Request(`${u}${u.includes('?') ? '&' : '?'}v=${APP}`, { cache: 'reload' }));
      if (!res.ok) throw new Error(`${u}: ${res.status}`);
      await c.put(u, res);
    }));
    const v = await (await c.match('js/version.js')).text();
    if (!v.includes(`'${APP}'`)) { await caches.delete(VERSION); throw new Error(`version.js is not ${APP} yet`); }
    await self.skipWaiting();
  })());
});
// Every BG Studios app shares the brijeshgor-cpu.github.io origin and so one Cache Storage: delete only
// LastCall's own older caches, never another app's.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('lastcall-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// App files come only from this release's cache, so every file always matches. Nothing is written
// back while the app runs; new files arrive only through a new release's install above.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // TfL / worker: network only
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? await c.match('./') : null);
    return hit || fetch(e.request);
  }));
});
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'LastCall', { body: d.body || '', tag: d.tag || 'lastcall', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', renotify: true }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))));
});
