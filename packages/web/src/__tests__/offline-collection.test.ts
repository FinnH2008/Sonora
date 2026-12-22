import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cacheCollectionOffline,
  listOfflineTrackIds,
} from '../player/offline-cache.js';

function fakeCaches() {
  const entries = new Map<string, Response>();
  const cache = {
    put: (url: string, response: Response) => {
      entries.set(url, response);
      return Promise.resolve();
    },
    keys: () => Promise.resolve([...entries.keys()].map((url) => ({ url }))),
  };
  return { open: () => Promise.resolve(cache) };
}

describe('Sammlungen offline sichern', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('zählt nur die Titel, die wirklich gespeichert sind', async () => {
    vi.stubGlobal('caches', fakeCaches());
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        new Response('ton', { status: url.includes('kaputt') ? 500 : 200 }),
      ),
    );

    const saved = await cacheCollectionOffline(
      { kind: 'playlist', id: 'p1' },
      ['a', 'kaputt', 'b'].map((trackId) => ({
        trackId,
        streamUrl: `/api/stream/${trackId}?format=raw`,
      })),
    );

    expect(saved).toBe(2);
    expect(await listOfflineTrackIds()).toEqual(new Set(['a', 'b']));
  });
});
