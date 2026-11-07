import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYER_PREFS,
  DEFAULT_UI_PREFS,
  loadPlayerPrefs,
  loadUiPrefs,
  PLAYER_PREFS_KEY,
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
      replayGainEnabled: true,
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

describe('ui preferences', () => {
  it('defaults to dark theme and expanded sidebar', () => {
    expect(loadUiPrefs(createMemoryStorage())).toEqual(DEFAULT_UI_PREFS);
  });

  it('persists theme and sidebar state independently', () => {
    const storage = createMemoryStorage();
    saveUiPrefs({ theme: 'light' }, storage);
    saveUiPrefs({ isSidebarCollapsed: true }, storage);
    expect(loadUiPrefs(storage)).toEqual({
      theme: 'light',
      isSidebarCollapsed: true,
    });
  });
});
