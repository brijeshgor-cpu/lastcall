// Service worker: caches the app shell for fast start and offline display.
// Transport API responses are never served from this cache: a stale timetable must not look live.
// Offline journeys come from localStorage and are always labelled "Cached".
const VERSION = 'lastcall-v1.7'; // keep in step with js/version.js
const SHELL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon.png',
  'js/app.js', 'js/version.js', 'js/status.js', 'js/go.js', 'js/push.js', 'js/config.js', 'js/time.js', 'js/tfl.js', 'js/journey-model.js', 'js/planner.js', 'js/deadline.js',
  'js/location.js', 'js/countdown.js', 'js/monitor.js', 'js/notify.js', 'js/prefs.js', 'js/share.js', 'js/ui.js', 'js/lines.js',
  'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the HTTP cache so a new version never precaches old files.
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // TfL / worker: network only
  // App files: answer from the cache at once (instant start with weak or no signal) and refresh the
  // copy in the background. New versions arrive through a new VERSION, which precaches everything.
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((res) => { if (res.ok) c.put(e.request, res.clone()); return res; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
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
