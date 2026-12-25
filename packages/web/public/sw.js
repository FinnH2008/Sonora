/* global self, caches, fetch, URL, navigator, Response, Headers, setTimeout */

const BUILD_STAMP = '__BUILD_ID__';
const CACHE_NAME = BUILD_STAMP.includes('BUILD_ID')
  ? 'sonora-shell-v3'
  : `sonora-shell-${BUILD_STAMP}`;
const OFFLINE_AUDIO_CACHE = 'sonora-offline-audio-v1';
/** Alle Programmteile dieser Fassung, beim Bauen eingetragen. */
const BUILD_ASSETS = [/* __BUILD_ASSETS__ */];
/** So lange darf der Server beim Öffnen brauchen, bevor die Kopie einspringt. */
const NAVIGATION_TIMEOUT_MS = 350;
const SHELL_ASSETS = [
  '/start.js',
  '/fonts/inter-variable-latin.woff2',
  '/fonts/inter-tight-variable-latin.woff2',
  '/manifest.webmanifest',
  '/favicon.png',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          ['/', ...SHELL_ASSETS, ...BUILD_ASSETS].map((path) =>
            cache.add(path),
          ),
        ),
      )
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        // Die vorige Fassung bleibt liegen: Eine noch offene Seite holt sich
        // von dort ihre alten Programmteile, die der Server nicht mehr hat.
        const previous = keys
          .filter(
            (key) => key.startsWith('sonora-shell-') && key !== CACHE_NAME,
          )
          .sort();
        return Promise.all(
          previous.slice(0, -1).map((key) => caches.delete(key)),
        );
      })
      .then(() => self.clients.claim()),
  );
});

/**
 * Öffnet die App: Antwortet der Server zügig, gilt seine Fassung, sonst sofort
 * die gespeicherte. Die Antwort des Servers wird in beiden Fällen gemerkt.
 */
async function openShell(request) {
  const cache = await caches.open(CACHE_NAME);
  const fromNetwork = fetch(request, { cache: 'no-store' }).then((response) => {
    if (
      response.ok &&
      (response.headers.get('content-type') ?? '').includes('text/html')
    ) {
      void cache.put('/', response.clone());
    }
    return response;
  });
  const cached = await cache.match('/');
  if (!cached) return fromNetwork;
  return Promise.race([
    fromNetwork.catch(() => cached),
    new Promise((resolve) => {
      setTimeout(() => resolve(cached), NAVIGATION_TIMEOUT_MS);
    }),
  ]);
}

/** Programmteile tragen ihre Fassung im Namen und ändern sich nie. */
async function loadAsset(request) {
  const cached = await caches.match(request);
  const isHtml = (response) =>
    (response.headers.get('content-type') ?? '').includes('text/html');
  if (cached && !isHtml(cached)) return cached;
  const response = await fetch(request, cached ? { cache: 'reload' } : {});
  if (response.ok && !isHtml(response)) {
    const copy = response.clone();
    void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
  return response;
}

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

  const wantsOfflineCopy =
    url.searchParams.has('offline') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);

  // Musik geht online direkt zum Browser: Über den Umweg bleiben auf dem Handy
  // sonst Verbindungen übersprungener Titel offen.
  if (url.pathname.startsWith('/api/stream/') && !wantsOfflineCopy) {
    return;
  }

  if (
    url.pathname.startsWith('/api/stream/') ||
    url.pathname.startsWith('/api/v1/cover/')
  ) {
    const rangeHeader = request.headers.get('range');
    event.respondWith(
      (async () => {
        if (wantsOfflineCopy) {
          const cache = await caches.open(OFFLINE_AUDIO_CACHE);
          const cached =
            (await cache.match(request)) ??
            (await cache.match(url.pathname, { ignoreSearch: true }));
          if (cached) {
            return rangeHeader
              ? buildRangeResponse(cached, rangeHeader)
              : cached;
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
            return rangeHeader
              ? buildRangeResponse(cached, rangeHeader)
              : cached;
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
    event.respondWith(openShell(request));
    return;
  }

  if (
    url.pathname.startsWith('/assets/') ||
    SHELL_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(loadAsset(request));
  }
});
