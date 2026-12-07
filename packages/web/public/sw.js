/* global self, caches, fetch, URL, navigator, Response, Headers */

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

async function buildRangeResponse(cachedResponse, rangeHeader) {
  const buf = await cachedResponse.arrayBuffer();
  const total = buf.byteLength;
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match || trimmed.includes(',')) {
    return cachedResponse;
  }

  const rawStart = match[1] ?? '';
  const rawEnd = match[2] ?? '';
  let start;
  let end;

  if (rawStart === '' && rawEnd !== '') {
    const suffixLen = Number.parseInt(rawEnd, 10);
    if (Number.isNaN(suffixLen) || suffixLen <= 0) {
      return new Response(null, {
        status: 416,
        statusText: 'Range Not Satisfiable',
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  } else if (rawStart !== '' && rawEnd === '') {
    start = Number.parseInt(rawStart, 10);
    end = total - 1;
  } else if (rawStart !== '' && rawEnd !== '') {
    start = Number.parseInt(rawStart, 10);
    end = Math.min(total - 1, Number.parseInt(rawEnd, 10));
  } else {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  if (
    total === 0 ||
    Number.isNaN(start) ||
    Number.isNaN(end) ||
    start < 0 ||
    start >= total ||
    start > end
  ) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  const chunk = buf.slice(start, end + 1);
  const headers = new Headers(cachedResponse.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(chunk.byteLength));
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}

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
    const rangeHeader = request.headers.get('range');
    event.respondWith(
      (async () => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          const cache = await caches.open(OFFLINE_AUDIO_CACHE);
          const cached =
            (await cache.match(request)) ??
            (await cache.match(url.pathname, { ignoreSearch: true }));
          if (cached) {
            return rangeHeader ? buildRangeResponse(cached, rangeHeader) : cached;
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
            return rangeHeader ? buildRangeResponse(cached, rangeHeader) : cached;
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
