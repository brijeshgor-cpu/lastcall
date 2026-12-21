// Service worker: caches the app shell for fast start and offline display.
// Transport API responses are never served from this cache: a stale timetable must not look live.
// Offline journeys come from localStorage and are always labelled "Cached".
const VERSION = 'lastcall-v1.1.1'; // keep in step with js/version.js
const SHELL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon.png',
  'js/app.js', 'js/version.js', 'js/status.js', 'js/go.js', 'js/push.js', 'js/config.js', 'js/time.js', 'js/tfl.js', 'js/journey-model.js', 'js/planner.js', 'js/deadline.js',
  'js/location.js', 'js/countdown.js', 'js/monitor.js', 'js/notify.js', 'js/prefs.js', 'js/share.js', 'js/ui.js', 'js/lines.js'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // TfL / worker: network only
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'LastCall', { body: d.body || '', tag: d.tag || 'lastcall', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', renotify: true }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))));
});
