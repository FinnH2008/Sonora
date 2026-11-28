/* global self, caches, fetch, URL, navigator */

const BUILD_STAMP = '__BUILD_ID__';
const CACHE_NAME = BUILD_STAMP.includes('BUILD_ID')
  ? 'sonora-shell-v3'
  : `sonora-shell-${BUILD_STAMP}`;
const OFFLINE_AUDIO_CACHE = 'sonora-offline-audio-v1';
const SHELL_ASSETS = [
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
      (async () => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          const cache = await caches.open(OFFLINE_AUDIO_CACHE);
          const cached =
            (await cache.match(request)) ??
            (await cache.match(url.pathname, { ignoreSearch: true }));
          if (cached) {
            return cached;
          }
        }
        try {
          return await fetch(request);
        } catch (err) {
          const cache = await caches.open(OFFLINE_AUDIO_CACHE);
          const cached =
            (await cache.match(request)) ??
            (await cache.match(url.pathname, { ignoreSearch: true }));
          if (cached) {
            return cached;
          }
          throw err;
        }
      })(),
    );
    return;
  }

  if (request.headers.has('range')) {
    return;
  }

  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/rest/') ||
    url.pathname.startsWith('/dlna/') ||
    url.pathname === '/healthz' ||
    url.pathname === '/metrics'
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => {
          if (
            response.ok &&
            (response.headers.get('content-type') ?? '').includes('text/html')
          ) {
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
        if (
          cached &&
          url.pathname.startsWith('/assets/') &&
          (cached.headers.get('content-type') ?? '').includes('text/html')
        ) {
          void caches.open(CACHE_NAME).then((c) => c.delete(request));
          return fetch(request, { cache: 'reload' });
        }
        const networkPromise = fetch(request)
          .then((response) => {
            const ct = response.headers.get('content-type') ?? '';
            const isPoisonedHtmlForAsset =
              url.pathname.startsWith('/assets/') && ct.includes('text/html');
            if (response.ok && !isPoisonedHtmlForAsset) {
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
