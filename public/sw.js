/* global self, caches */
// Voxel Sandbox service worker.
//
// Strategy:
//   navigations      network-first, cached shell as offline fallback
//   /assets/, /icons/ cache-first (hashed/immutable build output)
//   other same-origin stale-while-revalidate
// Only successful (200) same-origin GET responses are cached - never
// non-GET, never cross-origin, never 401s from the Basic-auth demo host.
// Bump VERSION to invalidate every cache on the next activation.
const VERSION = 'v2'; // logo/icons + M6
const SHELL_CACHE = `voxel-shell-${VERSION}`;
const RUNTIME_CACHE = `voxel-runtime-${VERSION}`;
const KNOWN_CACHES = new Set([SHELL_CACHE, RUNTIME_CACHE]);

// Relative to the SW scope so the portable `base: './'` dist keeps working
// from any mount path.
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/logo-512.png',
  './icons/favicon-64.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => !KNOWN_CACHES.has(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') void self.skipWaiting();
});

function cachePut(cacheName, request, response) {
  if (response.ok && response.status === 200) {
    const copy = response.clone();
    void caches.open(cacheName).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => cachePut(SHELL_CACHE, './index.html', response))
        .catch(() => caches.match('./index.html', { ignoreSearch: true })),
    );
    return;
  }

  if (url.pathname.includes('/assets/') || url.pathname.includes('/icons/')) {
    event.respondWith(
      caches
        .match(request)
        .then((hit) => hit ?? fetch(request).then((response) => cachePut(RUNTIME_CACHE, request, response))),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((response) => cachePut(RUNTIME_CACHE, request, response))
        .catch(() => hit);
      return hit ?? network;
    }),
  );
});
