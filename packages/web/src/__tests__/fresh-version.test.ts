import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canReloadUnnoticed,
  keepFresh,
  programOf,
} from '../utils/fresh-version.js';

const html = (name: string) =>
  `<script src="/start.js"></script><script type="module" crossorigin src="/assets/${name}.js"></script>`;

function page({
  visibilityState = 'hidden',
  isOccupied = false,
  paused = true,
  text = '',
}: {
  visibilityState?: DocumentVisibilityState;
  isOccupied?: boolean;
  paused?: boolean;
  text?: string;
} = {}) {
  return {
    visibilityState,
    querySelector: () => (isOccupied ? {} : null),
    querySelectorAll: (selector: string) =>
      selector.includes('audio') ? [{ paused }] : [{ value: text }],
  } as unknown as Document;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Neue Fassung', () => {
  it('erkennt das Programm am Dateinamen', () => {
    expect(programOf(html('index-a1'))).toBe('/assets/index-a1.js');
    expect(programOf('<h1>502</h1>')).toBeNull();
  });

  it('lädt nur neu, wenn es niemand merkt', () => {
    expect(canReloadUnnoticed(page(), '#/overview')).toBe(true);
    expect(canReloadUnnoticed(page({ visibilityState: 'visible' }), '')).toBe(
      false,
    );
    expect(canReloadUnnoticed(page({ paused: false }), '')).toBe(false);
    expect(canReloadUnnoticed(page({ isOccupied: true }), '')).toBe(false);
    expect(canReloadUnnoticed(page({ text: 'ruhig' }), '')).toBe(false);
    for (const draft of ['neu-mix', 'neu-regeln', 'regeln-12']) {
      expect(canReloadUnnoticed(page(), `#/playlists/${draft}`)).toBe(false);
    }
    expect(canReloadUnnoticed(page(), '#/playlists/fest-weihnachten')).toBe(
      true,
    );
  });

  function start(served: () => Promise<Response>, isBusy = () => false) {
    vi.useFakeTimers();
    const listeners: Array<() => void> = [];
    const state = {
      ...page(),
      visibilityState: 'visible' as DocumentVisibilityState,
      querySelector: (selector: string) =>
        selector.startsWith('script')
          ? { getAttribute: () => '/assets/index-a1.js' }
          : null,
      addEventListener: (_: string, listener: () => void) => {
        listeners.push(listener);
      },
    };
    const reload = vi.fn();
    const fetch = vi.fn(served);
    vi.stubGlobal('document', state);
    vi.stubGlobal('window', { location: { hash: '', reload } });
    vi.stubGlobal('fetch', fetch);
    keepFresh(isBusy);
    const turn = async (visibilityState: DocumentVisibilityState) => {
      state.visibilityState = visibilityState;
      listeners.forEach((listener) => {
        listener();
      });
      await vi.advanceTimersByTimeAsync(0);
    };
    return { reload, fetch, turn };
  }

  it('fragt beim Zurückkommen und lädt beim nächsten Verlassen', async () => {
    const { reload, fetch, turn } = start(() =>
      Promise.resolve(new Response(html('index-b2'))),
    );
    await turn('hidden');
    await turn('visible');
    expect(fetch).not.toHaveBeenCalled();
    await turn('hidden');
    vi.advanceTimersByTime(61_000);
    await turn('visible');
    expect(fetch).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
    await turn('hidden');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('lässt alles, wie es ist, wenn nichts neu ist oder der Server fehlt', async () => {
    for (const answer of [
      () => Promise.resolve(new Response(html('index-a1'))),
      () => Promise.resolve(new Response('Fehler', { status: 502 })),
      () => Promise.resolve(new Response('<h1>Wartung</h1>')),
      () => Promise.reject(new TypeError('offline')),
    ]) {
      const { reload, turn } = start(answer);
      vi.advanceTimersByTime(61_000);
      await turn('visible');
      await turn('hidden');
      expect(reload).not.toHaveBeenCalled();
    }
  });

  it('wartet, solange noch etwas gespeichert wird', async () => {
    let isBusy = true;
    const { reload, turn } = start(
      () => Promise.resolve(new Response(html('index-b2'))),
      () => isBusy,
    );
    vi.advanceTimersByTime(61_000);
    await turn('visible');
    await turn('hidden');
    expect(reload).not.toHaveBeenCalled();
    isBusy = false;
    await turn('visible');
    await turn('hidden');
    expect(reload).toHaveBeenCalledOnce();
  });
});
