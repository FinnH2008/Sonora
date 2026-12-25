import { describe, expect, it } from 'vitest';
import type { ScanProgressDto } from '../client.js';
import {
  dayLabel,
  describeLogEntry,
  describeMachine,
  parseSettingValue,
  percentOf,
  QUALITY_CHOICES,
  rootName,
} from '../features/admin/admin-model.js';

const libraries = [{ id: 'l1', name: 'Keller' }];
const enrichment = {
  running: false,
  discoveredCount: 0,
  enrichedCount: 10,
  failedCount: 0,
  totalActiveTracks: 10,
  currentTrackId: null,
  currentTrackTitle: null,
};
const scan = {
  libraryId: 'l1',
  status: 'running',
  filesScanned: 120,
  totalFilesDiscovered: 400,
} as ScanProgressDto;

describe('Bandmaschine', () => {
  const describeWith = (
    input: Partial<Parameters<typeof describeMachine>[0]>,
  ) =>
    describeMachine({
      libraries,
      progress: {},
      enrichment,
      analysis: undefined,
      ...input,
    });

  it('shows what the server is doing, reading first', () => {
    expect(describeWith({ libraries: [] }).job).toBe('empty');
    expect(describeWith({}).headline).toBe('Alles eingelesen');
    const working = describeWith({
      progress: { l1: scan },
      enrichment: { ...enrichment, running: true, discoveredCount: 4 },
    });
    expect(working).toEqual({
      job: 'scan',
      headline: 'Liest „Keller“',
      detail: '120 von 400 Dateien',
      progress: 0.3,
      percent: 30,
      key: 'scan',
    });
  });

  it('confirms a key press even when small collections finish at once', () => {
    expect(describeWith({ isLooking: true }).job).toBe('scan');
    expect(describeWith({ lastLook: 'gerade eben' }).detail).toBe(
      'Zuletzt nachgesehen gerade eben',
    );
  });

  it('nennt beim Abgleich mit MusicBrainz das Album', () => {
    const state = describeWith({
      enrichment: {
        ...enrichment,
        currentTrackTitle: 'Lichter der Stadt',
        progress: { kind: 'albums', done: 12, total: 48, elapsedMs: 60_000 },
      },
    });
    expect(state).toMatchObject({
      headline: 'Vergleicht Alben mit MusicBrainz',
      percent: 25,
      key: 'tags',
    });
    expect(state.detail).toContain('12 von 48 Alben');
  });

  it('zählt nur die Arbeit dieses Durchgangs und nennt die Restzeit', () => {
    const covers = describeWith({
      enrichment: {
        ...enrichment,
        running: true,
        discoveredCount: 60,
        enrichedCount: 9000,
        currentTrackTitle: 'Atlas',
        progress: { kind: 'covers', done: 40, total: 100, elapsedMs: 120_000 },
      },
    });
    expect(covers).toMatchObject({
      headline: 'Sucht fehlende Cover',
      detail: '40 von 100 Titeln, noch etwa 3 Minuten',
      percent: 40,
      key: 'covers',
    });
    const analysis = describeWith({
      enrichment: {
        ...enrichment,
        progress: { kind: 'portraits', done: 1, total: 9, elapsedMs: 900 },
      },
      analysis: {
        enabled: true,
        running: true,
        paused: false,
        throttleMs: 50,
        analyzerBackend: 'x',
        totalTracks: 500,
        analyzedTracks: 490,
        pendingTracks: 10,
        failedTracks: 0,
        progress: { kind: 'analysis', done: 2, total: 10, elapsedMs: 900 },
      },
    });
    expect(analysis).toMatchObject({ percent: 20, key: 'analysis' });
  });

  it('zeigt 100 % erst, wenn alles fertig ist', () => {
    expect(percentOf(999, 1000)).toBe(99);
    expect(percentOf(1000, 1000)).toBe(99);
    expect(percentOf(0, 0)).toBeNull();
    const counting = describeWith({
      progress: { l1: { ...scan, totalFilesExpected: null } },
    });
    expect(counting.percent).toBeNull();
    expect(counting.detail).toBe('120 Dateien gefunden, zählt noch');
  });

  it('names storage places after their folder', () => {
    expect(rootName({ path: '/music', source: 'media_root' })).toBe('Musik');
    expect(rootName({ path: '/mnt/nas/', source: 'system_mount' })).toBe('nas');
  });

  it('never divides by zero while files are still being counted', () => {
    const state = describeWith({
      progress: { l1: { ...scan, filesScanned: 0, totalFilesDiscovered: 0 } },
    });
    expect(state.progress).toBe(0);
    expect(state.detail).toBe('Zählt die Dateien');
  });
});

describe('Protokoll', () => {
  const names = new Map([
    ['u1', 'Anna'],
    ['u2', 'Ben'],
  ]);
  const sentence = (
    action: string,
    metadata: Record<string, unknown> = {},
    targetId: string | null = null,
  ) =>
    describeLogEntry({ action, actorUserId: 'u1', targetId, metadata }, names);

  it('turns entries into plain sentences', () => {
    expect(sentence('admin.scan_triggered', { libraryName: 'Keller' })).toEqual(
      { topic: 'music', text: 'Anna hat „Keller“ einlesen lassen' },
    );
    expect(
      sentence('admin.user_updated', { username: 'Ben', isActive: false }).text,
    ).toBe('Anna hat „Ben“ gesperrt');
    expect(sentence('admin.setting_updated', {}, 'ai.model').text).toBe(
      'Anna hat das KI-Modell geändert',
    );
    expect(sentence('admin.user_password_reset', { username: 'Ben' })).toEqual({
      topic: 'access',
      text: 'Anna hat „Ben“ ein neues Passwort gegeben',
    });
    expect(sentence('admin.backup_restored')).toEqual({
      topic: 'settings',
      text: 'Sonora wurde auf einen früheren Stand gebracht',
    });
    expect(sentence('admin.library_deleted').text).toBe(
      'Anna hat eine Mediathek entfernt',
    );
    expect(sentence('admin.library_deleted', { name: 'Keller' }).text).toBe(
      'Anna hat die Mediathek „Keller“ entfernt',
    );
  });

  it('keeps unknown actions visible instead of hiding them', () => {
    expect(sentence('something.new').text).toBe('Anna: something.new');
  });

  it('groups by calendar day', () => {
    const now = new Date(2026, 4, 10, 0, 30);
    expect(dayLabel(new Date(2026, 4, 10, 0, 5).toISOString(), now)).toBe(
      'Heute',
    );
    expect(dayLabel(new Date(2026, 4, 9, 23, 55).toISOString(), now)).toBe(
      'Gestern',
    );
    expect(dayLabel(new Date(2026, 4, 1).toISOString(), now)).toBe(
      'Freitag, 1. Mai',
    );
  });
});

describe('Einstellungen', () => {
  it('only offers format and bitrate pairs that belong together', () => {
    for (const choice of QUALITY_CHOICES) {
      expect(choice.format === 'raw').toBe(choice.kbps >= 1411);
      expect(choice.id).toBe(`${choice.format}-${String(choice.kbps)}`);
    }
  });

  it('recognises booleans and numbers in raw values', () => {
    expect(parseSettingValue(' true ')).toBe(true);
    expect(parseSettingValue('60')).toBe(60);
    expect(parseSettingValue('')).toBe('');
    expect(parseSettingValue('llama3.2')).toBe('llama3.2');
  });
});
