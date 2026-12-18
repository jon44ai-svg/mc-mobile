/* global self, caches */
// Voxel Sandbox service worker.
//
// The precache manifest + version below are placeholders in source:
// the Vite build (precacheServiceWorker in vite.config.ts) rewrites
// dist/sw.js with every emitted asset — shell JS/CSS, the lazy game
// chunk, the mesher worker, icons, manifest — and a content hash of
// them all. That is what makes offline-after-first-visit work even if
// the player never opened a world while online: the lazy chunk is
// precached at install, not runtime-cached on first Play.
//
// Strategy:
//   navigations       cache-first precached shell (version-consistent
//                     with the precached hashed assets), network only
//                     before the first install completes
//   /assets/, /icons/ cache-first (hashed/immutable build output)
//   other same-origin stale-while-revalidate
// Only successful (200) same-origin GET responses are cached - never
// non-GET, never cross-origin, never 401s from the Basic-auth demo host.
//
// Safe updates: install deliberately does NOT skipWaiting. A new SW
// waits until every client of the old version has closed, so an open
// session is never stranded with its hashed chunks deleted from cache
// (or 404ing on the server) mid-game; the update applies on the next
// full launch. SKIP_WAITING remains available for an explicit future
// "update available" prompt.
const VERSION = '__SW_VERSION__';
// Cache Storage is per-origin, and github.io origins are shared by every
// project of the same user: only ever touch caches with our own prefix.
const CACHE_PREFIX = 'voxel-';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${VERSION}`;
const KNOWN_CACHES = new Set([SHELL_CACHE, RUNTIME_CACHE]);
const SKIP_WAITING_MESSAGE = 'SKIP_WAITING';

// Relative to the SW scope so the portable `base: './'` dist keeps working
// from any mount path. Replaced at build time; the fallback keeps a
// hand-served public/ copy minimally functional.
const PRECACHE = /*__PRECACHE_MANIFEST__*/ [];
const EFFECTIVE_PRECACHE =
  PRECACHE.length > 0
    ? PRECACHE
    : ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (event) => {
  // cache.addAll is all-or-nothing: a failed precache fails the install
  // and the previous SW keeps serving its consistent version.
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(EFFECTIVE_PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((n) => n.startsWith(CACHE_PREFIX) && !KNOWN_CACHES.has(n)).map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === SKIP_WAITING_MESSAGE) void self.skipWaiting();
});

// caches.match() searches every cache on the origin, including other
// apps'; match only inside our own caches.
async function matchOwn(request, options) {
  const hits = await Promise.all(
    [...KNOWN_CACHES].map(async (name) => (await caches.open(name)).match(request, options)),
  );
  return hits.find((hit) => hit !== undefined);
}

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
      matchOwn('./index.html', { ignoreSearch: true, ignoreVary: true }).then(
        (hit) => hit ?? fetch(request).then((response) => cachePut(SHELL_CACHE, './index.html', response)),
      ),
    );
    return;
  }

  if (url.pathname.includes('/assets/') || url.pathname.includes('/icons/')) {
    event.respondWith(
      // ignoreVary: precache fetches carry no Origin header while page
      // module requests do; with `Vary: Origin` on the asset response a
      // plain match misses and offline boot fails on the shell chunk.
      matchOwn(request, { ignoreVary: true }).then(
        (hit) => hit ?? fetch(request).then((response) => cachePut(RUNTIME_CACHE, request, response)),
      ),
    );
    return;
  }

  event.respondWith(
    matchOwn(request, { ignoreVary: true }).then((hit) => {
      const network = fetch(request)
        .then((response) => cachePut(RUNTIME_CACHE, request, response))
        .catch(() => hit);
      return hit ?? network;
    }),
  );
});
