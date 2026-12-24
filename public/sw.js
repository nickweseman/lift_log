// Service worker: lets the app open offline.
// Network first; on success the response is cached, and when offline the cached copy is served.
// /api/ requests (cloud sync) are never cached.
// CACHE is a hash of every precached file (scripts/sw-stamp.mjs): after changing ANY file in public/, run
// `npm run sw:stamp`. A new name makes the browser install a fresh copy of every file and delete the old
// caches on activate. tests/site.test.mjs fails when it is out of date.
const CACHE = 'pf-lift-log-b232630ad7b2';
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.ico',
  './favicon.svg',
  './icon.png',
  './icon-512.png',
  './css/app.css',
  './js/config.js',
  './js/icons.js',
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
  './js/ui-notes.js',
  './js/main.js',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new CACHE is filled with the new files.
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))),
  );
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

// Network first, so a deploy shows up on the next open, but never wait on a weak gym connection for more
// than NETWORK_WAIT: then the cached copy is used. A late network answer still refreshes the cache.
const NETWORK_WAIT = 2500;

self.addEventListener('fetch', (e) => {
  const p = new URL(e.request.url).pathname;
  if (
    e.request.method !== 'GET' ||
    p.startsWith('/api/') ||
    p === '/mcp' ||
    p.startsWith('/oauth/') ||
    p.startsWith('/.well-known/') ||
    p.startsWith('/cdn-cgi/')
  )
    return;
  const network = fetch(e.request).then((r) => {
    if (r.ok) {
      const copy = r.clone();
      caches.open(CACHE).then((cache) => cache.put(e.request, copy));
    }
    return r;
  });
  e.respondWith(
    new Promise((resolve) => {
      let done = false;
      const finish = (r) => {
        if (!done && r) {
          done = true;
          resolve(r);
        }
      };
      // Slow network: use the cached copy if there is one (else keep waiting for the network).
      const timer = setTimeout(() => caches.match(e.request).then(finish), NETWORK_WAIT);
      network.then(
        (r) => {
          clearTimeout(timer);
          finish(r);
        },
        // Offline: the cached copy, or the browser's own error if nothing is cached.
        () => {
          clearTimeout(timer);
          caches.match(e.request).then((r) => finish(r || Response.error()));
        },
      );
    }),
  );
});
