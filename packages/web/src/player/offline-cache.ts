export const CACHE_NAME = 'sonora-offline-audio-v1';

function getCacheStorage(): CacheStorage | null {
  try {
    if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
      return window.caches;
    }
    if (
      typeof globalThis !== 'undefined' &&
      'caches' in globalThis &&
      (globalThis as { caches?: CacheStorage }).caches
    ) {
      return (globalThis as { caches: CacheStorage }).caches;
    }
  } catch {
    // Plain HTTP LAN context or restricted iframe where window.caches throws SecurityError
  }
  return null;
}

function getOriginPrefix(): string {
  try {
    if (
      typeof window !== 'undefined' &&
      window.location &&
      window.location.origin &&
      window.location.origin !== 'null'
    ) {
      return window.location.origin;
    }
  } catch {
    // Fallback for headless test environments
  }
  return 'http://sonora.local';
}

function toAbsoluteUrl(urlOrPath: string): string {
  try {
    return new URL(urlOrPath, getOriginPrefix()).href;
  } catch {
    return urlOrPath;
  }
}

function buildTrackMarkerUrl(trackId: string): string {
  return `${getOriginPrefix()}/__sonora_offline__/track/${encodeURIComponent(trackId)}`;
}

function extractTrackIdFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, getOriginPrefix());
    const markerPrefix = '/__sonora_offline__/track/';
    if (parsed.pathname.startsWith(markerPrefix)) {
      const id = decodeURIComponent(
        parsed.pathname.slice(markerPrefix.length),
      ).trim();
      return id || null;
    }
    const streamPrefix = '/api/stream/';
    if (parsed.pathname.startsWith(streamPrefix)) {
      const id = decodeURIComponent(
        parsed.pathname.slice(streamPrefix.length),
      ).trim();
      return id || null;
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

export function isOfflineCacheSupported(): boolean {
  const storage = getCacheStorage();
  return Boolean(storage && typeof storage.open === 'function');
}

export async function cacheTrackOffline(
  trackId: string,
  streamUrl: string,
  coverUrl?: string,
): Promise<boolean> {
  const storage = getCacheStorage();
  if (!storage || !trackId.trim() || !streamUrl.trim()) {
    return false;
  }
  try {
    const cache = await storage.open(CACHE_NAME);
    const absStreamUrl = toAbsoluteUrl(streamUrl);
    const response = await fetch(absStreamUrl, {
      credentials: 'include',
    });
    if (!response.ok) {
      return false;
    }

    await cache.put(absStreamUrl, response.clone());

    const canonicalStreamUrl = toAbsoluteUrl(
      `/api/stream/${encodeURIComponent(trackId)}`,
    );
    if (canonicalStreamUrl !== absStreamUrl) {
      await cache.put(canonicalStreamUrl, response.clone());
    }

    if (coverUrl && coverUrl.trim().length > 0) {
      try {
        const absCoverUrl = toAbsoluteUrl(coverUrl);
        const coverResponse = await fetch(absCoverUrl, {
          credentials: 'include',
        });
        if (coverResponse.ok) {
          await cache.put(absCoverUrl, coverResponse);
        }
      } catch {
        // Cover caching is best-effort
      }
    }

    const markerUrl = buildTrackMarkerUrl(trackId);
    await cache.put(
      markerUrl,
      new Response(
        JSON.stringify({
          trackId,
          streamUrl: absStreamUrl,
          coverUrl: coverUrl ?? null,
          cachedAt: new Date().toISOString(),
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    return true;
  } catch {
    return false;
  }
}

export async function removeTrackOffline(trackId: string): Promise<void> {
  const storage = getCacheStorage();
  if (!storage || !trackId.trim()) {
    return;
  }
  try {
    const cache = await storage.open(CACHE_NAME);
    const keys = await cache.keys();
    for (const req of keys) {
      const extracted = extractTrackIdFromUrl(req.url);
      if (extracted === trackId) {
        await cache.delete(req);
      }
    }
  } catch {
    // Ignore errors in unsupported/insecure contexts
  }
}

export async function listOfflineTrackIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  const storage = getCacheStorage();
  if (!storage) {
    return ids;
  }
  try {
    const cache = await storage.open(CACHE_NAME);
    const keys = await cache.keys();
    for (const req of keys) {
      const id = extractTrackIdFromUrl(req.url);
      if (id) {
        ids.add(id);
      }
    }
  } catch {
    // Ignore errors in unsupported/insecure contexts
  }
  return ids;
}

export async function getOfflineBlobUrl(
  streamUrl: string,
): Promise<string | null> {
  const storage = getCacheStorage();
  if (
    !storage ||
    !streamUrl.trim() ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return null;
  }
  try {
    const cache = await storage.open(CACHE_NAME);
    const absStreamUrl = toAbsoluteUrl(streamUrl);
    let matched = await cache.match(absStreamUrl);

    if (!matched) {
      const trackId = extractTrackIdFromUrl(absStreamUrl);
      if (trackId) {
        const canonicalStreamUrl = toAbsoluteUrl(
          `/api/stream/${encodeURIComponent(trackId)}`,
        );
        matched = await cache.match(canonicalStreamUrl);
      }
    }

    if (!matched) {
      return null;
    }

    const blob = await matched.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
