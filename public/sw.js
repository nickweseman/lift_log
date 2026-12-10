// Service worker: lets the app open offline.
// Network first; on success the response is cached, and when offline the cached copy is served.
// /api/ requests (cloud sync) are never cached.
// Bump CACHE whenever PRECACHE changes so old caches are deleted on activate.
const CACHE = 'pf-lift-log-v13-static';
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.png',
  './icon-512.png',
  './css/app.css',
  './js/config.js',
  './js/exercise-rules.js',
  './js/plates.js',
  './js/store.js',
  './js/progress.js',
  './js/ui-today.js',
  './js/ui-exercise-form.js',
  './js/ui-session-editor.js',
  './js/ui-celebration.js',
  './js/ui-chart.js',
  './js/ui-logger.js',
  './js/ui-history-settings.js',
  './js/main.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          let c = r.clone();
          caches.open(CACHE).then((cache) => cache.put(e.request, c));
        }
        return r;
      })
      .catch(() => caches.match(e.request)),
  );
});
