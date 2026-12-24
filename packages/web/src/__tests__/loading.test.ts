import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import type { PaginatedResponse } from '@sonora/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAllPaginated } from '../utils/pagination.js';
import { nextVisibleCount } from '../utils/useGrowingList.js';

describe('Listen stückweise laden', () => {
  const pages: Record<string, PaginatedResponse<number>> = {
    start: { items: [1, 2], nextCursor: 'b' },
    b: { items: [3], nextCursor: null },
  };
  const fetchPage = (cursor?: string) =>
    Promise.resolve(
      pages[cursor ?? 'start'] ?? { items: [], nextCursor: null },
    );

  it('meldet die erste Seite, sobald noch weitere folgen', async () => {
    const onFirstPage = vi.fn();
    const all = await fetchAllPaginated(fetchPage, { onFirstPage });
    expect(onFirstPage).toHaveBeenCalledExactlyOnceWith(pages.start);
    expect(all).toEqual({ items: [1, 2, 3], nextCursor: null });
  });

  it('meldet nichts, wenn eine Seite alles enthält', async () => {
    const onFirstPage = vi.fn();
    await fetchAllPaginated(() => fetchPage('b'), { onFirstPage });
    expect(onFirstPage).not.toHaveBeenCalled();
  });

  it('zeigt schrittweise mehr, nie über das Ende hinaus', () => {
    expect(nextVisibleCount(60, 3000)).toBe(120);
    expect(nextVisibleCount(60, 75)).toBe(75);
  });
});

describe('Service Worker', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../../public/sw.js', import.meta.url)),
    'utf8',
  );
  const ORIGIN = 'https://sonora.test';

  interface FakeRequest {
    url: string;
    method: string;
    mode: string;
    headers: Headers;
  }

  function startWorker(fetchImpl: (input: unknown) => Promise<Response>) {
    const stores = new Map<string, Map<string, Response>>();
    const pathOf = (input: unknown) =>
      new URL(
        typeof input === 'string' ? input : (input as FakeRequest).url,
        ORIGIN,
      ).pathname;
    const open = (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return Promise.resolve({
        match: (key: unknown) => Promise.resolve(store.get(pathOf(key))),
        put: (key: unknown, value: Response) => {
          store.set(pathOf(key), value);
          return Promise.resolve();
        },
        add: async (key: string) => {
          store.set(pathOf(key), await fetchImpl(key));
        },
      });
    };
    const listeners = new Map<string, (event: unknown) => void>();
    const fetchSpy = vi.fn(fetchImpl);
    vm.runInNewContext(source, {
      URL,
      Headers,
      Response,
      navigator: { onLine: true },
      fetch: fetchSpy,
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      caches: {
        open,
        keys: () => Promise.resolve([...stores.keys()]),
        delete: (name: string) => Promise.resolve(stores.delete(name)),
        match: (key: unknown) => {
          for (const store of stores.values()) {
            const hit = store.get(pathOf(key));
            if (hit) return Promise.resolve(hit);
          }
          return Promise.resolve(undefined);
        },
      },
      self: {
        location: { origin: ORIGIN },
        skipWaiting: () => undefined,
        clients: { claim: () => Promise.resolve() },
        addEventListener: (name: string, run: (event: unknown) => void) => {
          listeners.set(name, run);
        },
      },
    });
    const dispatch = async (name: string, event: object = {}) => {
      let result: Promise<unknown> = Promise.resolve();
      const keep = (promise: Promise<unknown>) => {
        result = promise;
      };
      listeners.get(name)?.({ ...event, waitUntil: keep, respondWith: keep });
      return result;
    };
    const request = (path: string, mode = 'no-cors'): Promise<Response> =>
      dispatch('fetch', {
        request: {
          url: ORIGIN + path,
          method: 'GET',
          mode,
          headers: new Headers(),
        },
      }) as Promise<Response>;
    return { stores, open, dispatch, request, fetchSpy };
  }

  const html = (text: string) =>
    new Response(text, { headers: { 'content-type': 'text/html' } });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('öffnet die gespeicherte App, wenn der Server trödelt', async () => {
    const worker = startWorker(() => new Promise(() => undefined));
    await (await worker.open('sonora-shell-v3')).put('/', html('gespeichert'));
    const opening = worker.request('/', 'navigate');
    await vi.advanceTimersByTimeAsync(400);
    expect(await (await opening).text()).toBe('gespeichert');
  });

  it('nimmt die Fassung des Servers, wenn er zügig antwortet', async () => {
    const worker = startWorker(() => Promise.resolve(html('neu')));
    await (await worker.open('sonora-shell-v3')).put('/', html('alt'));
    expect(await (await worker.request('/', 'navigate')).text()).toBe('neu');
  });

  it('lädt einen gespeicherten Programmteil nicht noch einmal', async () => {
    const worker = startWorker(() => Promise.resolve(new Response('code')));
    await worker.request('/assets/a-1.js');
    await worker.request('/assets/a-1.js');
    expect(worker.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('behält nach einem Update genau die vorige Fassung', async () => {
    const worker = startWorker(() => Promise.resolve(html('')));
    for (const name of [
      'sonora-shell-100',
      'sonora-shell-200',
      'sonora-shell-v3',
      'sonora-offline-audio-v1',
    ]) {
      await worker.open(name);
    }
    await worker.dispatch('activate');
    expect([...worker.stores.keys()]).toEqual([
      'sonora-shell-200',
      'sonora-shell-v3',
      'sonora-offline-audio-v1',
    ]);
  });

  it('lässt Musik online direkt durch und liefert Gesichertes auf Wunsch', async () => {
    const { open, request, fetchSpy } = startWorker(() =>
      Promise.reject(new TypeError('Server nicht erreichbar')),
    );
    const cache = await open('sonora-offline-audio-v1');
    await cache.put('/api/stream/a', new Response('kopie'));

    expect(await request('/api/stream/a?format=raw')).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    const saved = await request('/api/stream/a?offline=1');
    expect(await saved.text()).toBe('kopie');
  });
});
