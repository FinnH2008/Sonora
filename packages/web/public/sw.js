/* global self, caches, fetch, URL */

const CACHE_NAME = 'sonora-shell-v2';
const OFFLINE_AUDIO_CACHE = 'sonora-offline-audio-v1';
const SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/favicon.png',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith('sonora-shell-') && key !== CACHE_NAME,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (
    url.pathname.startsWith('/api/stream/') ||
    url.pathname.startsWith('/api/v1/cover/')
  ) {
    if (request.headers.has('range')) {
      return;
    }
    event.respondWith(
      caches
        .open(OFFLINE_AUDIO_CACHE)
        .then(async (cache) => {
          const cached =
            (await cache.match(request)) ??
            (await cache.match(url.pathname, { ignoreSearch: true }));
          if (cached) {
            return cached;
          }
          return fetch(request);
        })
        .catch(() => fetch(request)),
    );
    return;
  }

  if (request.headers.has('range')) {
    return;
  }

  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/rest/') ||
    url.pathname === '/healthz' ||
    url.pathname === '/metrics'
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put('/', copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached ?? fetch(request);
        }),
    );
    return;
  }

  if (
    url.pathname.startsWith('/assets/') ||
    SHELL_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then(async (cached) => {
        const networkPromise = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              void caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached ?? (await networkPromise);
      }),
    );
  }
});
