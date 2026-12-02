// Keeps the app shell on the phone so it opens fast and works offline.
// Searches always go to the network; they are never cached.
const CACHE = 'ws-shell-v3';
const SHELL = ['/', '/index.html', '/css/app.css', '/js/app.js', '/js/core.js', '/js/icons.js', '/js/chat.js', '/js/names.js', '/js/results.js', '/js/teach.js', '/js/settings.js', '/js/voice.js', '/js/library.js', '/js/preview.js', '/js/xlsx.js', '/js/refine.js', '/js/bulk.js', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // network first, so a new version shows at once; the cache is only for when you are offline
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('/')))
  );
});
