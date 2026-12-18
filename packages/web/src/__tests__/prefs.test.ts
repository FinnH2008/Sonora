import { describe, expect, it } from 'vitest';
import {
  addRecentSearch,
  clearRecentSearches,
  CROSSFADE_PREFS_KEY,
  DEFAULT_CATALOG_SORT_PREFS,
  DEFAULT_PLAYER_PREFS,
  DEFAULT_UI_PREFS,
  loadCatalogSortPrefs,
  loadCrossfadeSeconds,
  loadPlayerPrefs,
  loadRecentSearches,
  loadUiPrefs,
  PLAYER_PREFS_KEY,
  removeRecentSearch,
  saveCatalogSortPrefs,
  saveCrossfadeSeconds,
  savePlayerPrefs,
  saveUiPrefs,
  type StorageLike,
} from '../prefs.js';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: StorageLike = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  return storage;
}

describe('player preferences', () => {
  it('returns defaults for empty, missing or corrupt storage', () => {
    expect(loadPlayerPrefs(createMemoryStorage())).toEqual(
      DEFAULT_PLAYER_PREFS,
    );
    expect(loadPlayerPrefs(null)).toEqual(DEFAULT_PLAYER_PREFS);
    expect(
      loadPlayerPrefs(createMemoryStorage({ [PLAYER_PREFS_KEY]: '{oops' })),
    ).toEqual(DEFAULT_PLAYER_PREFS);
  });

  it('round-trips valid values and merges partial updates', () => {
    const storage = createMemoryStorage();
    savePlayerPrefs({ volumePercent: 40, streamFormat: 'opus' }, storage);
    savePlayerPrefs({ isMuted: true }, storage);
    expect(loadPlayerPrefs(storage)).toEqual({
      volumePercent: 40,
      isMuted: true,
      streamFormat: 'opus',
      replayGainEnabled: false,
    });
  });

  it('clamps and sanitizes untrusted values', () => {
    const storage = createMemoryStorage({
      [PLAYER_PREFS_KEY]: JSON.stringify({
        volumePercent: 900,
        isMuted: 'yes',
        streamFormat: 'wav',
        replayGainEnabled: false,
      }),
    });
    expect(loadPlayerPrefs(storage)).toEqual({
      volumePercent: 100,
      isMuted: false,
      streamFormat: 'raw',
      replayGainEnabled: false,
    });
  });
});

describe('crossfade preferences', () => {
  it('defaults to 0s and ignores corrupt storage without altering PlayerPrefs keys', () => {
    expect(loadCrossfadeSeconds(null)).toBe(0);
    expect(loadCrossfadeSeconds(createMemoryStorage())).toBe(0);
    expect(
      loadCrossfadeSeconds(
        createMemoryStorage({ [CROSSFADE_PREFS_KEY]: 'not-json' }),
      ),
    ).toBe(0);
  });

  it('clamps crossfade seconds strictly into 0..8 and persists safely', () => {
    const storage = createMemoryStorage();
    saveCrossfadeSeconds(4, storage);
    expect(loadCrossfadeSeconds(storage)).toBe(4);
    expect(loadPlayerPrefs(storage)).toEqual(DEFAULT_PLAYER_PREFS);

    saveCrossfadeSeconds(25, storage);
    expect(loadCrossfadeSeconds(storage)).toBe(8);

    saveCrossfadeSeconds(-3, storage);
    expect(loadCrossfadeSeconds(storage)).toBe(0);
  });
});

describe('ui preferences', () => {
  it('defaults to dark theme, expanded sidebar, opt-in adaptiveDeviceUi=false, and default swipe actions', () => {
    expect(loadUiPrefs(createMemoryStorage())).toEqual(DEFAULT_UI_PREFS);
  });

  it('persists theme, sidebar, adaptiveDeviceUi, deviceTheme, accent, and custom swipe shortcuts independently', () => {
    const storage = createMemoryStorage();
    saveUiPrefs({ theme: 'light' }, storage);
    saveUiPrefs({ accentColor: 'amber', logoVariant: 'pegel' }, storage);
    saveUiPrefs({ isSidebarCollapsed: true }, storage);
    saveUiPrefs({ adaptiveDeviceUi: true }, storage);
    saveUiPrefs({ deviceTheme: 'kugel' }, storage);
    saveUiPrefs(
      { swipeRightAction: 'queue_end', swipeLeftAction: 'playlist' },
      storage,
    );
    expect(loadUiPrefs(storage)).toEqual({
      theme: 'light',
      accentColor: 'amber',
      logoVariant: 'pegel',
      isSidebarCollapsed: true,
      adaptiveDeviceUi: true,
      deviceTheme: 'kugel',
      swipeRightAction: 'queue_end',
      swipeLeftAction: 'playlist',
    });
  });

  it('falls back safely when untrusted swipe actions, accent, or deviceTheme are stored', () => {
    const storage = createMemoryStorage({
      'sonora.ui.prefs.v1': JSON.stringify({
        accentColor: 'neon_pink',
        logoVariant: 'comic_sans',
        adaptiveDeviceUi: 'yes',
        deviceTheme: 'unknown_brand',
        swipeRightAction: 'invalid_action',
        swipeLeftAction: 'off',
      }),
    });
    expect(loadUiPrefs(storage)).toEqual({
      ...DEFAULT_UI_PREFS,
      swipeLeftAction: 'off',
    });
  });
});

describe('catalog sort & recent search preferences', () => {
  it('persists catalog sort choices independently with safe defaults', () => {
    const storage = createMemoryStorage();
    expect(loadCatalogSortPrefs(storage)).toEqual(DEFAULT_CATALOG_SORT_PREFS);
    saveCatalogSortPrefs(
      { tracksSort: 'quality', albumsSort: 'year' },
      storage,
    );
    expect(loadCatalogSortPrefs(storage)).toEqual({
      tracksSort: 'quality',
      albumsSort: 'year',
      artistsSort: 'alphabetical',
    });
  });

  it('deduplicates, caps, removes, and clears recent searches', () => {
    const storage = createMemoryStorage();
    addRecentSearch('Daft Punk', storage);
    addRecentSearch('Pink Floyd', storage);
    addRecentSearch('daft punk', storage);
    expect(loadRecentSearches(storage)).toEqual(['daft punk', 'Pink Floyd']);

    removeRecentSearch('Pink Floyd', storage);
    expect(loadRecentSearches(storage)).toEqual(['daft punk']);

    clearRecentSearches(storage);
    expect(loadRecentSearches(storage)).toEqual([]);
  });

  it('migrates legacy manufacturer-named device styles to neutral style ids', () => {
    for (const [legacy, neutral] of [
      ['devialet', 'kugel'],
      ['yamaha', 'receiver'],
      ['teufel', 'tischradio'],
    ] as const) {
      const storage = createMemoryStorage({
        'sonora.ui.prefs.v1': JSON.stringify({ deviceTheme: legacy }),
      });
      expect(loadUiPrefs(storage).deviceTheme).toBe(neutral);
    }
  });
});
