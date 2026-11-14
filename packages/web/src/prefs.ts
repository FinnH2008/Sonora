/** Typed, failure-tolerant localStorage persistence for UI and player preferences. */

export const PLAYER_PREFS_KEY = 'sonora.player.prefs.v1';
export const UI_PREFS_KEY = 'sonora.ui.prefs.v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PlayerPrefs {
  volumePercent: number;
  isMuted: boolean;
  streamFormat: 'raw' | 'opus' | 'mp3' | 'aac';
  replayGainEnabled: boolean;
}

export interface UiPrefs {
  theme: 'dark' | 'light';
  isSidebarCollapsed: boolean;
}

export const DEFAULT_PLAYER_PREFS: PlayerPrefs = {
  volumePercent: 85,
  isMuted: false,
  streamFormat: 'raw',
  replayGainEnabled: true,
};

export const DEFAULT_UI_PREFS: UiPrefs = {
  theme: 'dark',
  isSidebarCollapsed: false,
};

function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readJsonRecord(
  storage: StorageLike | null,
  key: string,
): Record<string, unknown> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeJson(storage: StorageLike | null, key: string, value: object) {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota exceeded or storage disabled: preferences simply stay session-only.
  }
}

export function parsePlayerPrefs(record: Record<string, unknown>): PlayerPrefs {
  const { volumePercent, isMuted, streamFormat, replayGainEnabled } = record;
  return {
    volumePercent:
      typeof volumePercent === 'number' && Number.isFinite(volumePercent)
        ? Math.min(100, Math.max(0, Math.round(volumePercent)))
        : DEFAULT_PLAYER_PREFS.volumePercent,
    isMuted:
      typeof isMuted === 'boolean' ? isMuted : DEFAULT_PLAYER_PREFS.isMuted,
    streamFormat:
      streamFormat === 'raw' ||
      streamFormat === 'opus' ||
      streamFormat === 'mp3' ||
      streamFormat === 'aac'
        ? streamFormat
        : DEFAULT_PLAYER_PREFS.streamFormat,
    replayGainEnabled:
      typeof replayGainEnabled === 'boolean'
        ? replayGainEnabled
        : DEFAULT_PLAYER_PREFS.replayGainEnabled,
  };
}

export function parseUiPrefs(record: Record<string, unknown>): UiPrefs {
  const { theme, isSidebarCollapsed } = record;
  return {
    theme:
      theme === 'dark' || theme === 'light' ? theme : DEFAULT_UI_PREFS.theme,
    isSidebarCollapsed:
      typeof isSidebarCollapsed === 'boolean'
        ? isSidebarCollapsed
        : DEFAULT_UI_PREFS.isSidebarCollapsed,
  };
}

export function loadPlayerPrefs(
  storage: StorageLike | null = getBrowserStorage(),
): PlayerPrefs {
  return parsePlayerPrefs(readJsonRecord(storage, PLAYER_PREFS_KEY));
}

/** Merges the given fields into the stored preferences. */
export function savePlayerPrefs(
  prefs: Partial<PlayerPrefs>,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  const current = parsePlayerPrefs(readJsonRecord(storage, PLAYER_PREFS_KEY));
  writeJson(storage, PLAYER_PREFS_KEY, { ...current, ...prefs });
}

export const CROSSFADE_PREFS_KEY = 'sonora.player.crossfade.v1';

export function loadCrossfadeSeconds(
  storage: StorageLike | null = getBrowserStorage(),
): number {
  const rec = readJsonRecord(storage, CROSSFADE_PREFS_KEY);
  const raw = rec['crossfadeSeconds'];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.min(8, Math.max(0, Math.round(raw)));
}

export function saveCrossfadeSeconds(
  crossfadeSeconds: number,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  const clamped = Number.isFinite(crossfadeSeconds)
    ? Math.min(8, Math.max(0, Math.round(crossfadeSeconds)))
    : 0;
  writeJson(storage, CROSSFADE_PREFS_KEY, { crossfadeSeconds: clamped });
}

export function loadUiPrefs(
  storage: StorageLike | null = getBrowserStorage(),
): UiPrefs {
  return parseUiPrefs(readJsonRecord(storage, UI_PREFS_KEY));
}

/** Merges the given fields into the stored preferences. */
export function saveUiPrefs(
  prefs: Partial<UiPrefs>,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  const current = parseUiPrefs(readJsonRecord(storage, UI_PREFS_KEY));
  writeJson(storage, UI_PREFS_KEY, { ...current, ...prefs });
}
