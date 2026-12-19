import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_TEN_BAND_EQ_PRESETS,
  DEFAULT_APP_NAME,
  MAX_JAM_QUEUE_ITEMS,
  TEN_BAND_EQ_FREQUENCIES,
  type Track,
  type TrackAudioFeatures,
  ValidationError,
} from '@sonora/core';
import { parseHealthPayload } from '../api.js';
import { encodeQrMatrix } from '../design-system/qrcode.js';
import {
  clampSliderValue,
  COLOR_TOKENS_SPEC,
  formatDurationAccessible,
  formatDurationSeconds,
  resolveArtworkTintFromString,
  stepSliderValue,
} from '../design-system/theme.js';
import {
  advanceQueueTrack,
  createEmptyQueueState,
  cycleRepeatMode,
  enqueueTrack,
  getCurrentQueueItem,
  moveQueueItem,
  peekNextQueueItem,
  playNextInQueue,
  removeQueueItem,
  setQueueTracks,
} from '../player/queue.js';
import {
  evaluatePasswordStrength,
  shouldShowOnboardingWizard,
} from '../views/AuthSetupView.js';

function makeFixtureTrack(id: string, title: string): Track {
  return {
    id,
    libraryId: 'lib-1',
    albumId: 'alb-1',
    primaryArtistId: 'art-1',
    title,
    trackNumber: 1,
    discNumber: 1,
    durationMs: 180_000,
    filePath: `/music/${id}.wav`,
    fileSizeBytes: 64_000,
    fileMtimeMs: 1_700_000_000_000,
    fileHashSha256: '0'.repeat(64),
    codec: 'wav',
    container: 'WAV',
    bitrateKbps: 256,
    sampleRateHz: 16_000,
    channels: 1,
    bitsPerSample: 16,
    mbid: null,
    mbReleaseTrackId: null,
    replaygainTrackGain: -4.2,
    replaygainTrackPeak: 0.91,
    replaygainAlbumGain: null,
    replaygainAlbumPeak: null,
    rawTags: {},
    coverArtPath: null,
    deletedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  };
}

describe('@sonora/web api client, design system & playback engine', () => {
  it('parses valid /healthz payload', () => {
    const parsed = parseHealthPayload({
      status: 'ok',
      appName: DEFAULT_APP_NAME,
    });
    expect(parsed).toEqual({
      status: 'ok',
      appName: DEFAULT_APP_NAME,
    });
  });

  it('throws ValidationError on malformed /healthz payload', () => {
    expect(() => parseHealthPayload({ status: 'invalid' })).toThrow(
      ValidationError,
    );
  });

  it('formats tabular and accessible durations accurately', () => {
    expect(formatDurationSeconds(0)).toBe('00:00');
    expect(formatDurationSeconds(102)).toBe('01:42');
    expect(formatDurationSeconds(3725)).toBe('1:02:05');
    expect(formatDurationSeconds(-5)).toBe('00:00');

    expect(formatDurationAccessible(0)).toBe('0 Sekunden');
    expect(formatDurationAccessible(45)).toBe('45 Sekunden');
    expect(formatDurationAccessible(102)).toBe('1 Minute 42 Sekunden');
  });

  it('clamps and steps slider values within bounds', () => {
    expect(clampSliderValue(50, 0, 100)).toBe(50);
    expect(clampSliderValue(-10, 0, 100)).toBe(0);
    expect(clampSliderValue(150, 0, 100)).toBe(100);
    expect(stepSliderValue(95, 15, 0, 100)).toBe(100);
    expect(stepSliderValue(10, -15, 0, 100)).toBe(0);
  });

  it('enforces WCAG AA >= 4.5:1 contrast floor for all text tokens in dark and light themes', () => {
    const textTokens = COLOR_TOKENS_SPEC.filter((tok) =>
      tok.variable.startsWith('--sn-text-'),
    );
    expect(textTokens.length).toBeGreaterThanOrEqual(3);
    for (const token of textTokens) {
      expect(token.darkContrastRatio).toBeGreaterThanOrEqual(4.5);
      expect(token.lightContrastRatio).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('deterministically derives a valid artwork tint preset from album metadata', () => {
    const first = resolveArtworkTintFromString('Abbey Road');
    const second = resolveArtworkTintFromString('Abbey Road');
    expect(first).toBe(second);
    expect(['amber', 'cobalt', 'emerald', 'rose', 'slate']).toContain(first);
  });

  it('manages playback queue enqueue, playNext, reorder, removal, and gapless next-track preloading', () => {
    const t1 = makeFixtureTrack('t1', 'Opening');
    const t2 = makeFixtureTrack('t2', 'Middle');
    const t3 = makeFixtureTrack('t3', 'Finale');

    let q = createEmptyQueueState();
    expect(getCurrentQueueItem(q)).toBeNull();

    q = setQueueTracks(q, [t1, t3], 0);
    expect(getCurrentQueueItem(q)?.track.id).toBe('t1');
    expect(peekNextQueueItem(q)?.track.id).toBe('t3');

    // Insert t2 to play next right after t1
    q = playNextInQueue(q, t2);
    expect(q.items.map((i) => i.track.id)).toEqual(['t1', 't2', 't3']);
    expect(peekNextQueueItem(q)?.track.id).toBe('t2');

    // Move t3 before t2 while keeping t1 as current
    q = moveQueueItem(q, 2, 1);
    expect(q.items.map((i) => i.track.id)).toEqual(['t1', 't3', 't2']);
    expect(getCurrentQueueItem(q)?.track.id).toBe('t1');

    // Remove middle item (t3)
    const middleId = q.items[1]?.queueItemId ?? '';
    q = removeQueueItem(q, middleId);
    expect(q.items.map((i) => i.track.id)).toEqual(['t1', 't2']);

    // Enqueue another track at the end
    q = enqueueTrack(q, t3);
    expect(q.items.map((i) => i.track.id)).toEqual(['t1', 't2', 't3']);
  });

  it('handles queue advancement across repeat off, repeat all, repeat one, and shuffle', () => {
    const t1 = makeFixtureTrack('t1', 'One');
    const t2 = makeFixtureTrack('t2', 'Two');
    const q = setQueueTracks(createEmptyQueueState(), [t1, t2], 0);

    // Advance from index 0 -> 1
    const step1 = advanceQueueTrack(q, 'next');
    expect(step1.wrappedOrStopped).toBe(false);
    expect(step1.state.currentIndex).toBe(1);

    // Advance at end with repeat 'off' -> stops
    const stepEndOff = advanceQueueTrack(step1.state, 'next');
    expect(stepEndOff.wrappedOrStopped).toBe(true);
    expect(stepEndOff.state.currentIndex).toBe(1);

    // Repeat 'all' wraps to 0
    const qAll = { ...step1.state, repeat: cycleRepeatMode(q.repeat) };
    expect(qAll.repeat).toBe('all');
    const stepEndAll = advanceQueueTrack(qAll, 'next');
    expect(stepEndAll.wrappedOrStopped).toBe(false);
    expect(stepEndAll.state.currentIndex).toBe(0);

    // Repeat 'one' keeps same index on autoEnded
    const qOne = { ...qAll, repeat: cycleRepeatMode(qAll.repeat) };
    expect(qOne.repeat).toBe('one');
    const stepOne = advanceQueueTrack(qOne, 'next', { autoEnded: true });
    expect(stepOne.wrappedOrStopped).toBe(false);
    expect(stepOne.state.currentIndex).toBe(1);

    // Shuffle picks a different track when length > 1
    const qShuffle = { ...q, shuffle: true };
    const stepShuffle = advanceQueueTrack(qShuffle, 'next', {
      randomFloat: 0.2,
    });
    expect(stepShuffle.state.currentIndex).toBe(1);
  });

  it('evaluates first-run admin password strength accurately', () => {
    expect(evaluatePasswordStrength('short').score).toBe(1);
    expect(
      evaluatePasswordStrength('longenoughpass').score,
    ).toBeGreaterThanOrEqual(3);
    expect(
      evaluatePasswordStrength('StudioMaster!2026').score,
    ).toBeGreaterThanOrEqual(5);
  });

  it('generates valid square ISO/IEC 18004 QR code matrices with finder patterns for Party URLs', () => {
    const matrix = encodeQrMatrix('https://sonora.local/?party=AB12CD34');
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect(matrix[0]?.length).toBe(matrix.length);
    // Top-left 7x7 finder pattern outer corners are dark (true)
    expect(matrix[0]?.[0]).toBe(true);
    expect(matrix[0]?.[6]).toBe(true);
    expect(matrix[6]?.[0]).toBe(true);
    expect(matrix[6]?.[6]).toBe(true);
    expect(matrix[3]?.[3]).toBe(true);
  });

  it('accurately detects Hi-Res and Lossless track quality and formats badges', async () => {
    const { isTrackHiRes, formatTrackHiResBadge } =
      await import('../design-system/components.js');
    expect(isTrackHiRes({ codec: 'flac', sampleRateHz: 96000 })).toBe(true);
    expect(isTrackHiRes({ codec: 'wav', sampleRateHz: 48000 })).toBe(true);
    expect(isTrackHiRes({ codec: 'mp3', bitrateKbps: 320 })).toBe(false);
    expect(formatTrackHiResBadge({ codec: 'flac', sampleRateHz: 96000 })).toBe(
      'HI-RES · 96 kHz',
    );
    expect(formatTrackHiResBadge({ codec: 'mp3', bitrateKbps: 320 })).toBe(
      'MP3',
    );
  });

  it('resolves contextual breadcrumbs and manages navigation history stack', async () => {
    const { resolveStudioBreadcrumb, pushStudioHistoryEntry } =
      await import('../App.js');
    expect(resolveStudioBreadcrumb('overview')).toEqual({
      category: 'Entdecken',
      sectionLabel: 'Start',
      detailLabel: null,
    });
    expect(
      resolveStudioBreadcrumb('albums', {
        selectedAlbumTitle: 'Nachtflug in 96kHz',
      }),
    ).toEqual({
      category: 'Mediathek',
      sectionLabel: 'Alben',
      detailLabel: 'Nachtflug in 96kHz',
    });
    expect(resolveStudioBreadcrumb('folders')).toEqual({
      category: 'Mediathek',
      sectionLabel: 'Ordner',
      detailLabel: null,
    });
    expect(resolveStudioBreadcrumb('jam')).toEqual({
      category: 'Mehr',
      sectionLabel: 'Party',
      detailLabel: null,
    });
    expect(resolveStudioBreadcrumb('remote')).toEqual({
      category: 'Mehr',
      sectionLabel: 'Party',
      detailLabel: null,
    });
    expect(resolveStudioBreadcrumb('radio')).toEqual({
      category: 'Entdecken',
      sectionLabel: 'Radio',
      detailLabel: null,
    });

    const initial = [
      {
        section: 'overview' as const,
        selectedAlbumId: null,
        selectedArtistId: null,
      },
    ];
    const step1 = pushStudioHistoryEntry(initial, 0, {
      section: 'albums',
      selectedAlbumId: null,
      selectedArtistId: null,
    });
    expect(step1.index).toBe(1);
    expect(step1.history.map((e) => e.section)).toEqual(['overview', 'albums']);
    // Navigating to the same entry does not duplicate the tail entry
    const stepSame = pushStudioHistoryEntry(step1.history, step1.index, {
      section: 'albums',
      selectedAlbumId: null,
      selectedArtistId: null,
    });
    expect(stepSame.index).toBe(1);
    expect(stepSame.history).toHaveLength(2);
    // Navigating after going back truncates forward history
    const stepBranch = pushStudioHistoryEntry(step1.history, 0, {
      section: 'artists',
      selectedAlbumId: null,
      selectedArtistId: null,
    });
    expect(stepBranch.index).toBe(1);
    expect(stepBranch.history.map((e) => e.section)).toEqual([
      'overview',
      'artists',
    ]);
  });

  it('shows onboarding wizard only when setup is required or in progress', () => {
    expect(shouldShowOnboardingWizard(false, false)).toBe(false);
    expect(shouldShowOnboardingWizard(true, false)).toBe(true);
    expect(shouldShowOnboardingWizard(false, true)).toBe(true);
  });

  it('resolves Apple Music split-stage fullscreen player layout across tabs', async () => {
    const { resolveFullscreenStageLayout } =
      await import('../player/PlayerContext.js');
    expect(resolveFullscreenStageLayout('now-playing')).toEqual({
      hasSidePanel: false,
      activePanel: null,
    });
    expect(resolveFullscreenStageLayout('lyrics')).toEqual({
      hasSidePanel: true,
      activePanel: 'lyrics',
    });
    expect(resolveFullscreenStageLayout('queue')).toEqual({
      hasSidePanel: true,
      activePanel: 'queue',
    });
    expect(resolveFullscreenStageLayout('effects')).toEqual({
      hasSidePanel: true,
      activePanel: 'effects',
    });
  });

  it('copies text using navigator.clipboard and falls back to execCommand on plain HTTP LANs', async () => {
    const { copyTextToClipboard } = await import('../utils/clipboard.js');

    let copiedViaModern = '';
    const modernOk = await copyTextToClipboard('snr_key_modern', {
      navigator: {
        clipboard: {
          writeText: async (text) => {
            copiedViaModern = text;
          },
        },
      },
    });
    expect(modernOk).toBe(true);
    expect(copiedViaModern).toBe('snr_key_modern');

    // Plain HTTP LAN context: navigator.clipboard missing -> textarea + execCommand('copy') fallback
    const appended: unknown[] = [];
    const removed: unknown[] = [];
    let selectedValue = '';
    const fakeField = {
      value: '',
      readOnly: false,
      style: { position: '', top: '', left: '', opacity: '' },
      select: () => {
        selectedValue = fakeField.value;
      },
    };
    const fallbackOk = await copyTextToClipboard('http://192.168.1.10:3000', {
      document: {
        body: {
          appendChild: (node) => {
            appended.push(node);
            return node;
          },
          removeChild: (node) => {
            removed.push(node);
            return node;
          },
        },
        createElement: () => fakeField,
        execCommand: (cmd) =>
          cmd === 'copy' && selectedValue === 'http://192.168.1.10:3000',
      },
    });
    expect(fallbackOk).toBe(true);
    expect(appended).toHaveLength(1);
    expect(removed).toHaveLength(1);

    // Rejected navigator.clipboard also triggers fallback, and empty string returns false
    expect(await copyTextToClipboard('')).toBe(false);
    const denyFallbackOk = await copyTextToClipboard('fallback-after-reject', {
      navigator: {
        clipboard: {
          writeText: async () => {
            throw new Error('Insecure context');
          },
        },
      },
      document: {
        body: {
          appendChild: (n) => n,
          removeChild: (n) => n,
        },
        createElement: () => fakeField,
        execCommand: () => true,
      },
    });
    expect(denyFallbackOk).toBe(true);
  });

  it('fetches all cursor-paginated pages and guards against duplicate cursors or maxPages runaway', async () => {
    const { fetchAllPaginated } = await import('../utils/pagination.js');

    const pages: Record<
      string,
      { items: string[]; nextCursor: string | null }
    > = {
      __first__: { items: ['a', 'b'], nextCursor: 'c2' },
      c2: { items: ['c', 'd'], nextCursor: 'c3' },
      c3: { items: ['e'], nextCursor: null },
    };

    const full = await fetchAllPaginated(async (cursor) => {
      return pages[cursor ?? '__first__'] ?? { items: [], nextCursor: null };
    });
    expect(full).toEqual({
      items: ['a', 'b', 'c', 'd', 'e'],
      nextCursor: null,
    });

    // Duplicate cursor terminates cleanly without infinite loop
    const loopGuard = await fetchAllPaginated(async (cursor) => ({
      items: [cursor ?? 'first'],
      nextCursor: 'same-cursor',
    }));
    expect(loopGuard).toEqual({
      items: ['first', 'same-cursor'],
      nextCursor: null,
    });

    // maxPages cap stops cleanly and returns remaining nextCursor
    const capped = await fetchAllPaginated(
      async (cursor) => ({
        items: [cursor ?? 'p1'],
        nextCursor: cursor ? `${cursor}-next` : 'p2',
      }),
      { maxPages: 2 },
    );
    expect(capped).toEqual({
      items: ['p1', 'p2'],
      nextCursor: 'p2-next',
    });
  });

  it('hydrates persisted SQLite admin settings into typed form defaults', async () => {
    const { extractAdminSettingsDefaults, DEFAULT_ADMIN_SETTINGS_FORM } =
      await import('../utils/adminSettings.js');

    expect(extractAdminSettingsDefaults([])).toEqual(
      DEFAULT_ADMIN_SETTINGS_FORM,
    );

    const hydrated = extractAdminSettingsDefaults([
      {
        key: 'transcode.default_format',
        value: 'opus',
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        key: 'transcode.default_bitrate_kbps',
        value: 512,
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        key: 'metadata.lookup_enabled',
        value: true,
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        key: 'metadata.prefer_embedded_art',
        value: false,
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        key: 'ai.enabled',
        value: true,
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        key: 'ai.base_url',
        value: 'http://192.168.1.50:11434/v1',
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        key: 'ai.model',
        value: 'qwen2.5:7b',
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        key: 'ai.timeout_ms',
        value: 200_000,
        updatedByUserId: 'u1',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    expect(hydrated).toEqual({
      transcodeFormat: 'opus',
      transcodeBitrate: 512,
      metadataLookup: true,
      preferEmbeddedArt: false,
      aiEnabled: true,
      aiBaseUrl: 'http://192.168.1.50:11434/v1',
      aiModel: 'qwen2.5:7b',
      aiTimeoutMs: 120_000,
      scanWatcherEnabled: true,
      scanScheduleIntervalMinutes: 0,
    });
  });

  it('hides global library switcher when only 0 or 1 library exists', async () => {
    const { shouldShowLibrarySwitcherBar } = await import('../App.js');
    expect(shouldShowLibrarySwitcherBar(0, 'overview')).toBe(false);
    expect(shouldShowLibrarySwitcherBar(1, 'overview')).toBe(false);
    expect(shouldShowLibrarySwitcherBar(1, 'albums')).toBe(false);
    expect(shouldShowLibrarySwitcherBar(2, 'overview')).toBe(true);
    expect(shouldShowLibrarySwitcherBar(2, 'playlists')).toBe(true);
    expect(shouldShowLibrarySwitcherBar(2, 'radio')).toBe(false);
    expect(shouldShowLibrarySwitcherBar(2, 'admin')).toBe(false);
  });

  it('localizes audio presets, parameters, scan/invite statuses, and musical keys into German', async () => {
    const {
      getLocalizedAudioPresetMeta,
      getLocalizedPresetParameterLabel,
      formatPresetParameterValue,
      translateScanStatus,
      translateInviteStatus,
      translateScrobbleStatus,
      translateUserRole,
      translateMusicalKeyDe,
    } = await import('../utils/i18n.js');

    expect(getLocalizedAudioPresetMeta('off').name).toBe('Original');
    expect(getLocalizedAudioPresetMeta('lofi').name).toBe('Lo-Fi Kassette');
    expect(
      getLocalizedPresetParameterLabel('playbackRate', 'Playback Speed'),
    ).toBe('Wiedergabetempo');
    expect(formatPresetParameterValue('x', 1.15, 'playbackRate')).toBe('1.15×');
    expect(formatPresetParameterValue('%', 0.42, 'wetMix')).toBe('42 %');
    expect(formatPresetParameterValue('', 1, 'lockPitchToSpeed')).toBe(
      'Gekoppelt (Band)',
    );
    expect(translateScanStatus('running')).toBe('Läuft');
    expect(translateScanStatus('completed')).toBe('Abgeschlossen');
    expect(translateInviteStatus('pending')).toBe('Offen');
    expect(translateScrobbleStatus('sent')).toBe('Übertragen');
    expect(translateUserRole('admin')).toBe('Administrator');
    expect(translateMusicalKeyDe('A', 'minor')).toBe('A-Moll');
    expect(translateMusicalKeyDe('C', 'major')).toBe('C-Dur');
    expect(translateMusicalKeyDe(null, 'major')).toBeNull();
  });

  it('computes bounded audio analysis progress percentages and keeps setup quality profiles consistent', async () => {
    const { computeAnalysisProgressPct } =
      await import('../features/admin/AudioAnalysisSection.js');
    const { AUDIO_QUALITY_PROFILES } =
      await import('../features/setup/QualityProfileStep.js');

    expect(computeAnalysisProgressPct(undefined)).toBe(0);
    expect(
      computeAnalysisProgressPct({ analyzedTracks: 0, totalTracks: 0 }),
    ).toBe(0);
    expect(
      computeAnalysisProgressPct({ analyzedTracks: 5, totalTracks: 10 }),
    ).toBe(50);
    expect(
      computeAnalysisProgressPct({ analyzedTracks: 15, totalTracks: 10 }),
    ).toBe(100);

    expect(AUDIO_QUALITY_PROFILES.map((p) => p.id)).toEqual([
      'raw',
      'opus',
      'mp3',
    ]);
    expect(
      AUDIO_QUALITY_PROFILES.every(
        (p) => p.defaultKbps > 0 && p.title.length > 0,
      ),
    ).toBe(true);
  });

  it('sorts newest albums descending by createdAt for the home shelf carousel', async () => {
    const { sortAlbumsByCreatedAtDesc } =
      await import('../views/CatalogViews.js');

    const sorted = sortAlbumsByCreatedAtDesc([
      {
        id: 'alb-old',
        title: 'Frühes Werk',
        normalizedTitle: 'fruehes werk',
        sortTitle: null,
        albumArtistId: null,
        releaseYear: 2020,
        isCompilation: false,
        mbid: null,
        mbReleaseGroupId: null,
        coverArtPath: null,
        replaygainAlbumGain: null,
        replaygainAlbumPeak: null,
        createdAt: '2025-01-10T10:00:00.000Z',
        updatedAt: '2025-01-10T10:00:00.000Z',
      },
      {
        id: 'alb-newest',
        title: 'Studio Session',
        normalizedTitle: 'studio session',
        sortTitle: null,
        albumArtistId: null,
        releaseYear: 2026,
        isCompilation: false,
        mbid: null,
        mbReleaseGroupId: null,
        coverArtPath: null,
        replaygainAlbumGain: null,
        replaygainAlbumPeak: null,
        createdAt: '2026-03-01T14:30:00.000Z',
        updatedAt: '2026-03-01T14:30:00.000Z',
      },
      {
        id: 'alb-mid',
        title: 'Nachtflug',
        normalizedTitle: 'nachtflug',
        sortTitle: null,
        albumArtistId: null,
        releaseYear: 2025,
        isCompilation: false,
        mbid: null,
        mbReleaseGroupId: null,
        coverArtPath: null,
        replaygainAlbumGain: null,
        replaygainAlbumPeak: null,
        createdAt: '2025-11-20T09:15:00.000Z',
        updatedAt: '2025-11-20T09:15:00.000Z',
      },
    ]);

    expect(sorted.map((album) => album.id)).toEqual([
      'alb-newest',
      'alb-mid',
      'alb-old',
    ]);
  });

  it('translates KI-Playlist server errors into German hints', async () => {
    const { describeAiPlaylistErrorDe } =
      await import('../features/playlists/smart-rule-utils.js');
    expect(
      describeAiPlaylistErrorDe(
        'Local LLM model "qwen2.5:1.5b" was not found at the endpoint; pull it first (e.g. "ollama pull qwen2.5:1.5b") or check ai.base_url',
      ),
    ).toBe(
      'Das KI-Modell ist noch nicht installiert. Auf dem Ollama-Host „ollama pull qwen2.5:1.5b“ ausführen.',
    );
    expect(
      describeAiPlaylistErrorDe(
        'Local LLM timed out after 15000 ms (model "qwen2.5:1.5b")',
      ),
    ).toContain('zu lange');
    expect(
      describeAiPlaylistErrorDe(
        'Failed to reach local LLM endpoint (http://127.0.0.1:11434/v1): fetch failed',
      ),
    ).toContain('nicht erreichbar');
    expect(
      describeAiPlaylistErrorDe(
        'Local LLM playlist generation is disabled. Enable ai.enabled in Server Settings to use natural-language playlists.',
      ),
    ).toContain('ausgeschaltet');
    expect(describeAiPlaylistErrorDe('')).toBe(
      'KI-Playlist konnte nicht erstellt werden. Bitte später erneut versuchen.',
    );
  });

  it('clamps smart-playlist numeric values and resolves valid "between" ranges for 0..1 audio features', async () => {
    const {
      clampConditionValue,
      resolveBetweenValueTo,
      summarizeSmartConditionDe,
      summarizeAiStrategyDe,
    } = await import('../features/playlists/smart-rule-utils.js');

    expect(clampConditionValue('energy', 1.4)).toBe(1);
    expect(clampConditionValue('valence', -0.2)).toBe(0);
    expect(clampConditionValue('bpm', 500)).toBe(300);

    // 0..1 ratio fields must never exceed 1.0 when switching to "between"
    expect(resolveBetweenValueTo('energy', 0.9)).toEqual({
      value: 0.9,
      valueTo: 1,
    });
    expect(resolveBetweenValueTo('valence', 0.4, 0.2)).toEqual({
      value: 0.4,
      valueTo: 0.4,
    });
    expect(resolveBetweenValueTo('danceability', 0.5)).toEqual({
      value: 0.5,
      valueTo: 0.75,
    });
    expect(resolveBetweenValueTo('bpm', 120)).toEqual({
      value: 120,
      valueTo: 140,
    });
    expect(resolveBetweenValueTo('year', 2020)).toEqual({
      value: 2020,
      valueTo: 2025,
    });

    expect(
      summarizeSmartConditionDe({
        field: 'energy',
        operator: 'between',
        value: 0.5,
        valueTo: 0.8,
      }),
    ).toBe('Energie 50 % – 80 %');

    expect(
      summarizeAiStrategyDe({
        kind: 'ranked_query',
        query: {
          genres: ['House'],
          artistNames: [],
          searchTerms: ['Club'],
          yearFrom: 2020,
          yearTo: 2025,
          minRating: 4,
          onlyFavorites: true,
          targetBpm: 124,
          targetEnergy: 0.8,
          targetDanceability: 0.75,
          targetValence: null,
          targetAcousticness: null,
          musicalKey: 'A',
          musicalScale: 'minor',
          sortBy: 'energy_desc',
          limit: 25,
        },
      }),
    ).toContain('Tonart: A-Moll');
  });

  it('converts UTC hourly listening distribution to local time while preserving total play counts', async () => {
    const {
      convertUtcHourlyDistributionToLocal,
      resolveAvailableReviewYears,
      formatYearMonthShortDe,
    } = await import('../features/playlists/stats-helpers.js');

    const utcInput = [
      { hour: 23, playCount: 4 },
      { hour: 2, playCount: 7 },
    ];
    // UTC+1 (timezoneOffset = -60 -> +1h)
    const plusOne = convertUtcHourlyDistributionToLocal(utcInput, -60);
    expect(plusOne).toHaveLength(24);
    expect(plusOne[0]?.playCount).toBe(4);
    expect(plusOne[3]?.playCount).toBe(7);
    expect(plusOne.reduce((sum, b) => sum + b.playCount, 0)).toBe(11);

    // UTC-5 (timezoneOffset = +300 -> -5h)
    const minusFive = convertUtcHourlyDistributionToLocal(utcInput, 300);
    expect(minusFive[18]?.playCount).toBe(4);
    expect(minusFive[21]?.playCount).toBe(7);
    expect(minusFive.reduce((sum, b) => sum + b.playCount, 0)).toBe(11);

    expect(resolveAvailableReviewYears([2024, 2026, 2024], 2025)).toEqual([
      2026, 2024,
    ]);
    expect(resolveAvailableReviewYears([], 2026)).toEqual([2026]);
    expect(formatYearMonthShortDe('2026-03')).toBe('Mär 26');
  });

  it('guards QR party guest exit button visibility and filters guest-owned suggestions accurately', async () => {
    const { shouldShowGuestExitButton } = await import('../App.js');
    const { filterGuestSubmittedSuggestions } =
      await import('../views/jam/PartyGuestMobileView.js');

    expect(shouldShowGuestExitButton(null)).toBe(false);
    expect(shouldShowGuestExitButton(undefined)).toBe(false);
    expect(
      shouldShowGuestExitButton({
        id: 'u1',
        username: 'admin',
        roleName: 'admin',
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toBe(true);

    const track = makeFixtureTrack('t-wish', 'Nachtlicht');
    const suggestions = [
      {
        id: 'sug-1',
        sessionId: 'jam-1',
        userId: 'guest-host',
        username: 'Party-Gast',
        trackId: track.id,
        track,
        note: '[Party-Gast Max] Bitte spielen!',
        status: 'pending' as const,
        createdAt: '2026-01-01T00:00:00.000Z',
        resolvedAt: null,
      },
      {
        id: 'sug-2',
        sessionId: 'jam-1',
        userId: 'guest-host',
        username: 'Party-Gast',
        trackId: track.id,
        track,
        note: 'Vorgeschlagen von Party-Gast max',
        status: 'accepted' as const,
        createdAt: '2026-01-01T00:01:00.000Z',
        resolvedAt: '2026-01-01T00:02:00.000Z',
      },
      {
        id: 'sug-3',
        sessionId: 'jam-1',
        userId: 'guest-host',
        username: 'Party-Gast',
        trackId: track.id,
        track,
        note: '[Party-Gast Maxi] Anderer Gast',
        status: 'pending' as const,
        createdAt: '2026-01-01T00:03:00.000Z',
        resolvedAt: null,
      },
    ];

    const filtered = filterGuestSubmittedSuggestions(suggestions, 'Max');
    expect(filtered.map((s) => s.id)).toEqual(['sug-1', 'sug-2']);
  });

  it('extracts vibrant cover palettes with hue-separated secondary mesh and bounded LRU caching', async () => {
    const {
      BoundedCoverPaletteCache,
      extractDominantPaletteFromPixels,
      mapHueToArtworkTint,
    } = await import('../features/player/cover-colors.js');

    expect(mapHueToArtworkTint(35, 0.8)).toBe('amber');
    expect(mapHueToArtworkTint(140, 0.7)).toBe('emerald');
    expect(mapHueToArtworkTint(220, 0.75)).toBe('cobalt');
    expect(mapHueToArtworkTint(350, 0.85)).toBe('rose');
    expect(mapHueToArtworkTint(220, 0.05)).toBe('slate');

    // Vibrant orange/amber dominant pixels mixed with deep cobalt secondary pixels (>= 60° apart)
    const rgba = new Uint8ClampedArray([
      235, 145, 25, 255, 235, 145, 25, 255, 235, 145, 25, 255, 45, 110, 235,
      255, 45, 110, 235, 255,
    ]);
    const vibrant = extractDominantPaletteFromPixels(rgba, 'Sunset Mix');
    expect(vibrant.fromCanvas).toBe(true);
    expect(vibrant.tintPreset).toBe('amber');
    expect(vibrant.mesh1Hex).not.toBe(vibrant.mesh2Hex);

    // Grayscale neutral pixels should resolve to 'slate' fromCanvas=true
    const monochrome = new Uint8ClampedArray([
      128, 128, 128, 255, 140, 140, 140, 255,
    ]);
    const monoPalette = extractDominantPaletteFromPixels(monochrome, 'Mono');
    expect(monoPalette.fromCanvas).toBe(true);
    expect(monoPalette.tintPreset).toBe('slate');

    // Fully transparent buffer falls back deterministically with fromCanvas=false
    const transparent = new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 0]);
    const fallback = extractDominantPaletteFromPixels(transparent, 'Empty');
    expect(fallback.fromCanvas).toBe(false);

    // BoundedCoverPaletteCache refreshes recency on get() and evicts oldest entry when full
    const cache = new BoundedCoverPaletteCache(2);
    cache.set('k1', vibrant);
    cache.set('k2', monoPalette);
    expect(cache.get('k1')).toEqual(vibrant);
    cache.set('k3', fallback);
    expect(cache.size).toBe(2);
    expect(cache.get('k2')).toBeUndefined();
    expect(cache.get('k1')).toEqual(vibrant);
    expect(cache.get('k3')).toEqual(fallback);
  });

  it('orders playlists harmonically via Camelot wheel, BPM & energy while appending unanalyzed tracks', async () => {
    const {
      buildPlaylistFlowProfile,
      computeHarmonicTransitionCost,
      sortPlaylistEntriesHarmonically,
      toCamelotPosition,
    } = await import('../features/playlists/harmonic-sort.js');

    expect(toCamelotPosition('A', 'minor')).toEqual({
      hour: 8,
      letter: 'A',
      code: '8A',
    });
    expect(toCamelotPosition('C', 'major')).toEqual({
      hour: 8,
      letter: 'B',
      code: '8B',
    });
    expect(toCamelotPosition(null, 'minor')).toBeNull();

    const makeFeat = (
      trackId: string,
      bpm: number,
      musicalKey: TrackAudioFeatures['musicalKey'],
      musicalScale: TrackAudioFeatures['musicalScale'],
      energy: number,
    ): TrackAudioFeatures => ({
      trackId,
      fileHashSha256: 'a'.repeat(64),
      status: 'completed',
      analyzerBackend: 'essentia-test',
      bpm,
      musicalKey,
      musicalScale,
      keyStrength: 0.9,
      loudnessLufs: -12,
      dynamicRangeDb: 8,
      danceability: 0.7,
      energy,
      valence: 0.6,
      acousticness: 0.1,
      spectralCentroidHz: 1800,
      embedding: [],
      mix: null,
      errorMessage: null,
      analyzedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const fCalm = makeFeat('t-calm', 96, 'A', 'minor', 0.3); // 8A
    const fRelative = makeFeat('t-rel', 100, 'C', 'major', 0.55); // 8B (relative major)
    const fStepUp = makeFeat('t-step', 104, 'G', 'major', 0.8); // 9B (neighbor of 8B)
    const fJump = makeFeat('t-jump', 128, 'F#', 'minor', 0.9); // 11A

    expect(computeHarmonicTransitionCost(fCalm, fRelative)).toBeLessThan(
      computeHarmonicTransitionCost(fCalm, fJump),
    );

    const entries = [
      { entryId: 'e1', trackId: 't-jump' },
      { entryId: 'e2', trackId: 't-un1' },
      { entryId: 'e3', trackId: 't-step' },
      { entryId: 'e4', trackId: 't-calm' },
      { entryId: 'e5', trackId: 't-rel' },
      { entryId: 'e6', trackId: 't-un2' },
    ];
    const featuresMap: Record<string, TrackAudioFeatures | undefined> = {
      't-jump': fJump,
      't-step': fStepUp,
      't-calm': fCalm,
      't-rel': fRelative,
    };

    const sorted = sortPlaylistEntriesHarmonically(entries, featuresMap);
    expect(sorted.map((e) => e.entryId)).toEqual([
      'e4', // starts calmest (96 BPM, 8A)
      'e5', // 8B relative major
      'e3', // 9B step up
      'e1', // 11A finale
      'e2', // unanalyzed preserved in original relative order
      'e6',
    ]);

    const profile = buildPlaylistFlowProfile(
      sorted.map((e) => e.trackId),
      featuresMap,
    );
    expect(profile.analyzedCount).toBe(4);
    expect(profile.minBpm).toBe(96);
    expect(profile.maxBpm).toBe(128);
    expect(profile.distinctKeys).toBe(4);
    expect(profile.points).toHaveLength(6);
  });

  it('parses Party invite codes and ranks CommandPalette items accurately', async () => {
    const { filterCommandPaletteItems, parsePartyCodeCandidate } =
      await import('../features/command/CommandPalette.js');

    expect(parsePartyCodeCandidate('https://sonora.local/?party=ab12cd')).toBe(
      'AB12CD',
    );
    expect(parsePartyCodeCandidate('?party=XYZ987&foo=1')).toBe('XYZ987');
    expect(parsePartyCodeCandidate('party:k7m9p2x4')).toBe('K7M9P2X4');
    expect(parsePartyCodeCandidate('K7M9P2')).toBe('K7M9P2');
    expect(parsePartyCodeCandidate('room24')).toBe('ROOM24');
    expect(parsePartyCodeCandidate('ambient')).toBeNull();
    expect(parsePartyCodeCandidate('Coldplay')).toBeNull();
    expect(parsePartyCodeCandidate('   ')).toBeNull();

    const sampleItems = [
      {
        id: '1',
        label: 'Klang: Konzertsaal',
        subtitle: 'Offener Raumhall',
        keywords: 'eq dsp reverb',
      },
      {
        id: '2',
        label: 'Lo-Fi Warmth Studio',
        subtitle: 'Analoges Bandrauschen',
        keywords: 'lofi tape',
      },
      {
        id: '3',
        label: 'Ordnerbrowser',
        subtitle: 'Dateisystem durchsuchen',
        keywords: 'folders volume',
      },
    ];

    expect(filterCommandPaletteItems(sampleItems, '').map((i) => i.id)).toEqual(
      ['1', '2', '3'],
    );
    expect(
      filterCommandPaletteItems(sampleItems, 'lo-fi').map((i) => i.id),
    ).toEqual(['2']);
    expect(
      filterCommandPaletteItems(sampleItems, 'reverb').map((i) => i.id),
    ).toEqual(['1']);
    expect(
      filterCommandPaletteItems(sampleItems, 'datei volume').map((i) => i.id),
    ).toEqual(['3']);
  });

  it('builds initial Jam queues honoring seedWithCatalog toggle and MAX_JAM_QUEUE_ITEMS windowing', async () => {
    const { buildInitialJamQueue } = await import('../views/JamView.js');

    const trackIds = Array.from(
      { length: MAX_JAM_QUEUE_ITEMS + 50 },
      (_, idx) => `trk-${String(idx + 1)}`,
    );

    // 1. Unchecking seedWithCatalog yields an empty queue even if player has items
    expect(
      buildInitialJamQueue({
        seedWithCatalog: false,
        playerQueueIds: trackIds.slice(0, 10),
        currentIndex: 2,
        currentTrackId: 'trk-3',
        isPlaying: true,
        positionMs: 42_000,
        catalogTrackIds: trackIds.slice(0, 20),
      }),
    ).toEqual({
      initialTrackIds: [],
      currentTrackId: null,
      isPlaying: false,
      positionMs: 0,
      wasTruncated: false,
    });

    // 2. Player queue between 201 and MAX_JAM_QUEUE_ITEMS passes untruncated
    const mediumQueue = trackIds.slice(0, 320);
    const mediumSeed = buildInitialJamQueue({
      seedWithCatalog: true,
      playerQueueIds: mediumQueue,
      currentIndex: 15,
      currentTrackId: 'trk-16',
      isPlaying: true,
      positionMs: 12_345,
      catalogTrackIds: mediumQueue,
    });
    expect(mediumSeed.wasTruncated).toBe(false);
    expect(mediumSeed.initialTrackIds).toHaveLength(320);
    expect(mediumSeed.currentTrackId).toBe('trk-16');
    expect(mediumSeed.isPlaying).toBe(true);
    expect(mediumSeed.positionMs).toBe(12_345);

    // 3a. Player queue slightly exceeding MAX_JAM_QUEUE_ITEMS keeps a full contiguous window anchored near currentIndex
    const largeSeed = buildInitialJamQueue({
      seedWithCatalog: true,
      playerQueueIds: trackIds,
      currentIndex: 120,
      currentTrackId: 'trk-121',
      isPlaying: true,
      positionMs: 9_000,
      catalogTrackIds: trackIds,
    });
    expect(largeSeed.wasTruncated).toBe(true);
    expect(largeSeed.initialTrackIds).toHaveLength(MAX_JAM_QUEUE_ITEMS);
    expect(largeSeed.initialTrackIds[0]).toBe('trk-51');
    expect(largeSeed.initialTrackIds).toContain('trk-121');
    expect(largeSeed.currentTrackId).toBe('trk-121');

    // 3b. With ample trailing tracks beyond currentIndex, the window starts directly at currentIndex
    const widerTrackIds = Array.from(
      { length: MAX_JAM_QUEUE_ITEMS + 200 },
      (_, idx) => `trk-${String(idx + 1)}`,
    );
    const forwardSeed = buildInitialJamQueue({
      seedWithCatalog: true,
      playerQueueIds: widerTrackIds,
      currentIndex: 100,
      currentTrackId: 'trk-101',
      isPlaying: true,
      positionMs: 9_000,
      catalogTrackIds: widerTrackIds,
    });
    expect(forwardSeed.wasTruncated).toBe(true);
    expect(forwardSeed.initialTrackIds).toHaveLength(MAX_JAM_QUEUE_ITEMS);
    expect(forwardSeed.initialTrackIds[0]).toBe('trk-101');
    expect(forwardSeed.currentTrackId).toBe('trk-101');
    expect(forwardSeed.initialTrackIds[MAX_JAM_QUEUE_ITEMS - 1]).toBe(
      `trk-${String(MAX_JAM_QUEUE_ITEMS + 100)}`,
    );

    // 4. Empty player queue with seedWithCatalog falls back to first 8 catalog items
    const catalogFallback = buildInitialJamQueue({
      seedWithCatalog: true,
      playerQueueIds: [],
      currentIndex: 0,
      currentTrackId: null,
      isPlaying: false,
      positionMs: 0,
      catalogTrackIds: trackIds.slice(0, 20),
    });
    expect(catalogFallback).toEqual({
      initialTrackIds: trackIds.slice(0, 8),
      currentTrackId: 'trk-1',
      isPlaying: false,
      positionMs: 0,
      wasTruncated: false,
    });
  });

  it('exposes 10-band studio equalizer frequencies and built-in presets consistently', () => {
    expect(TEN_BAND_EQ_FREQUENCIES).toHaveLength(10);
    expect(TEN_BAND_EQ_FREQUENCIES[0]).toBe(32);
    expect(TEN_BAND_EQ_FREQUENCIES[9]).toBe(16000);
    expect(BUILT_IN_TEN_BAND_EQ_PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const preset of BUILT_IN_TEN_BAND_EQ_PRESETS) {
      expect(preset.bands).toHaveLength(10);
    }
  });

  it('keeps mobile TrackRow, MiniPlayer, and StudioTopbar admin navigation accessible and uncluttered', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { TrackRow } = await import('../design-system/components.js');
    const { MiniPlayer } = await import('../features/player/MiniPlayer.js');
    const { StudioTopbar } =
      await import('../features/shell/StudioShellChrome.js');

    // TrackRow with menu hides index and secondary action buttons on <sm
    const withMenuHtml = renderToStaticMarkup(
      createElement(TrackRow, {
        index: 1,
        title: 'Extremely Long Audiophile Recording Title',
        artist: 'Orchestra',
        durationSeconds: 215,
        onPlay: () => {},
        onToggleFavorite: () => {},
        onAddToQueue: () => {},
        onOpenMenu: () => {},
      }),
    );
    expect(withMenuHtml).toContain('hidden sm:inline-block');
    expect(withMenuHtml).toContain('hidden sm:inline-flex');
    expect(withMenuHtml).toContain(
      'Optionen für Extremely Long Audiophile Recording Title',
    );

    // TrackRow without menu keeps inline favorite/queue accessible on mobile
    const withoutMenuHtml = renderToStaticMarkup(
      createElement(TrackRow, {
        index: 2,
        title: 'Queue Only Track',
        artist: 'Artist',
        durationSeconds: 180,
        onPlay: () => {},
        onToggleFavorite: () => {},
        onAddToQueue: () => {},
      }),
    );
    expect(withoutMenuHtml).not.toContain('hidden sm:inline-flex');

    // MiniPlayer uses compact 3.875rem mobile height
    const miniHtml = renderToStaticMarkup(
      createElement(MiniPlayer, {
        currentItem: null,
        queue: createEmptyQueueState(),
        isPlaying: false,
        positionSec: 0,
        durationSec: 0,
        volumePercent: 100,
        isMuted: false,
        streamFormat: 'raw',
        isCurrentStarred: false,
        activePresetId: 'off',
        activeCustomPresetName: null,
        isEffectBypassed: false,
        sleepTimerMode: 'off',
        sleepTimerRemainingSec: null,
        onOpenFullscreen: () => {},
        onOpenSignalPath: () => {},
        onToggleFavoriteTrack: () => {},
        onTogglePlayPause: () => {},
        onNextTrack: () => {},
        onPrevTrack: () => {},
        onToggleShuffle: () => {},
        onCycleRepeat: () => {},
        onSeekToSeconds: () => {},
        onSetVolumePercent: () => {},
        onToggleMute: () => {},
      }),
    );
    expect(miniHtml).toContain('sn-mini-player');
    expect(miniHtml).toContain('hidden lg:grid');

    // StudioTopbar exposes Verwaltung inside the mobile profile menu (lg:hidden) for admins
    const topbarAdminHtml = renderToStaticMarkup(
      createElement(StudioTopbar, {
        brandName: 'Sonora',
        user: {
          id: 'u1',
          username: 'admin',
          roleName: 'admin',
          libraryAccessMode: 'all',
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        isAdmin: true,
        breadcrumb: {
          category: 'Entdecken',
          sectionLabel: 'Start',
          detailLabel: null,
        },
        historyIdx: 0,
        historyLength: 1,
        onHistoryBack: () => {},
        onHistoryForward: () => {},
        onNavigate: () => {},
        onClearDetailSelection: () => {},
        onOpenShortcutsHelp: () => {},
        theme: 'dark',
        onToggleTheme: () => {},
        profileMenuRef: { current: null },
        profileMenuOpen: true,
        onToggleProfileMenu: () => {},
        onCloseProfileMenu: () => {},
        isSyncingLibrary: false,
        onQuickSync: () => {},
        onLogout: () => {},
      }),
    );
    expect(topbarAdminHtml).toContain('Verwaltung');

    const { ScanRunsSection } =
      await import('../features/admin/ScanRunsSection.js');
    const { ServerSettingsSection } =
      await import('../features/admin/ServerSettingsSection.js');
    const scansHtml = renderToStaticMarkup(
      createElement(ScanRunsSection, {
        scanRuns: [],
        syncStatus: null,
        enrichmentStatus: {
          running: false,
          discoveredCount: 0,
          enrichedCount: 10,
          failedCount: 0,
          totalActiveTracks: 10,
          currentTrackId: null,
          currentTrackTitle: null,
        },
        scanWatcherEnabled: true,
        scanScheduleIntervalMinutes: 0,
        isSavingSyncSettings: false,
        isRunningEnrichment: false,
        isLoading: false,
        isError: false,
        onRetry: () => {},
        onChangeWatcherEnabled: () => {},
        onChangeScheduleInterval: () => {},
        onSaveSyncSettings: async () => {},
        onRunMissingCoverEnrichment: async () => {},
      }),
    );
    expect(scansHtml).toContain(
      'Fehlende Cover &amp; Künstlerbilder nachladen',
    );

    const settingsHtml = renderToStaticMarkup(
      createElement(ServerSettingsSection, {
        settings: [],
        isLoading: false,
        isError: false,
        onRetry: () => {},
        transcodeFormat: 'raw',
        transcodeBitrate: 9216,
        metadataLookup: true,
        preferEmbeddedArt: true,
        onChangeTranscodeFormat: () => {},
        onChangeTranscodeBitrate: () => {},
        onChangePreferEmbeddedArt: () => {},
        onChangeMetadataLookup: () => {},
        onSaveCoreSettings: async () => {},
        aiEnabled: false,
        aiBaseUrl: 'http://127.0.0.1:11434/v1',
        aiModel: 'llama3.2',
        aiTimeoutMs: 15000,
        onChangeAiEnabled: () => {},
        onChangeAiBaseUrl: () => {},
        onChangeAiModel: () => {},
        onChangeAiTimeoutMs: () => {},
        onSaveAiSettings: async () => {},
        isRunningEnrichment: false,
        onRunMissingCoverEnrichment: async () => {},
        onSaveCustomSetting: async () => {},
      }),
    );
    expect(settingsHtml).toContain(
      'Fehlende Cover &amp; Künstlerbilder jetzt nachladen',
    );
  });

  it('renders the brand-neutral device remote styles (Kugel, Tischradio, Receiver, Streamer, Graphit, Stein)', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { renderHardwareRemoteForProfile } =
      await import('../features/remote/UpnpRemoteView.js');
    const baseDevice = {
      id: 'dev-1',
      udn: 'uuid:dev-1',
      friendlyName: 'Wohnzimmer',
      manufacturer: 'Beispielgerät',
      modelName: 'Kugel 98 dB',
      modelDescription: null,
      modelNumber: null,
      ipAddress: '192.168.178.42',
      profile: 'devialet-phantom' as const,
      profileLabel: 'Kugel',
      supportsVolume: true,
      supportsMute: true,
      supportsSeek: true,
      iconUrl: null,
      lastSeenAt: '2026-11-27T00:00:00.000Z',
    };
    const baseProps = {
      device: baseDevice,
      status: {
        rendererId: 'dev-1',
        transportState: 'PLAYING' as const,
        volume: 60,
        muted: false,
        positionSec: 42,
        durationSec: 240,
        currentTitle: 'Test Track',
        currentArtist: 'Test Artist',
        currentAlbum: null,
        currentArtUrl: null,
        currentUri: null,
        queueIndex: null,
        queueLength: 0,
        updatedAt: '2026-11-27T00:00:00.000Z',
      },
      isBusy: false,
      isPreviewMode: false,
      radioStations: [],
      activeSonoraMedia: null,
      onCommand: () => {},
      onCastTrack: () => {},
      onCastRadio: () => {},
    };

    const phantomHtml = renderToStaticMarkup(
      renderHardwareRemoteForProfile('devialet-phantom', baseProps),
    );
    expect(phantomHtml).toContain('data-remote-profile="devialet-phantom"');
    expect(phantomHtml).toContain('Sonora · Kugel');
    expect(phantomHtml).toContain('aria-label="Lautstärkering"');

    const teufelHtml = renderToStaticMarkup(
      renderHardwareRemoteForProfile('teufel-radio', {
        ...baseProps,
        device: {
          ...baseDevice,
          profile: 'teufel-radio',
          modelName: 'Tischradio',
        },
      }),
    );
    expect(teufelHtml).toContain('data-remote-profile="teufel-radio"');
    expect(teufelHtml).toContain('Sonora · Tischradio');
    expect(teufelHtml).toContain('Stationstasten 1 – 5');

    const yamahaHtml = renderToStaticMarkup(
      renderHardwareRemoteForProfile('yamaha-avr', {
        ...baseProps,
        device: {
          ...baseDevice,
          profile: 'yamaha-avr',
          modelName: 'AV-Receiver',
        },
      }),
    );
    expect(yamahaHtml).toContain('data-remote-profile="yamaha-avr"');
    expect(yamahaHtml).toContain('SONORA');
    expect(yamahaHtml).toContain('PURE DIRECT');
    expect(yamahaHtml).toContain('MASTER VOLUME');

    const wiimHtml = renderToStaticMarkup(
      renderHardwareRemoteForProfile('wiim-streamer', {
        ...baseProps,
        device: {
          ...baseDevice,
          profile: 'wiim-streamer',
          modelName: 'Netzwerk-Streamer',
        },
      }),
    );
    expect(wiimHtml).toContain('remote-skin-wiim-streamer');
    expect(wiimHtml).toContain('HI-RES 24-BIT / 192 kHz');

    const denonHtml = renderToStaticMarkup(
      renderHardwareRemoteForProfile('denon-heos', {
        ...baseProps,
        device: {
          ...baseDevice,
          profile: 'denon-heos',
          modelName: 'AVR-X3800H',
        },
      }),
    );
    expect(denonHtml).toContain('remote-skin-denon-heos');
    expect(denonHtml).toContain('Sonora · Graphit');

    const sonosHtml = renderToStaticMarkup(
      renderHardwareRemoteForProfile('sonos-speaker', {
        ...baseProps,
        device: {
          ...baseDevice,
          profile: 'sonos-speaker',
          modelName: 'WLAN-Lautsprecher',
        },
      }),
    );
    expect(sonosHtml).toContain('remote-skin-sonos-speaker');
    expect(sonosHtml).toContain('Sonora · Stein');

    // No manufacturer names or wordmarks in any rendered style.
    for (const html of [
      phantomHtml,
      teufelHtml,
      yamahaHtml,
      wiimHtml,
      denonHtml,
      sonosHtml,
    ]) {
      const visible = html.replace(/data-[a-z-]+="[^"]*"/g, '');
      expect(visible).not.toMatch(
        /devialet|phantom|teufel|yamaha|musiccast|wiim|denon|marantz|heos|sonos/i,
      );
    }

    const genericHtml = renderToStaticMarkup(
      renderHardwareRemoteForProfile('generic-hifi', {
        ...baseProps,
        device: {
          ...baseDevice,
          profile: 'generic-hifi',
          modelName: 'Generic Renderer',
        },
      }),
    );
    expect(genericHtml).toContain('data-remote-profile="generic-hifi"');
  });

  it('appends auth tokens to direct device download URLs and maps generic-hifi remote theme to valid --sn-* tokens', async () => {
    const { getHardwareRemoteTheme } =
      await import('../features/remote/remoteThemes.js');
    const theme = getHardwareRemoteTheme('generic-hifi');
    expect(theme.accent).toBe('var(--sn-accent)');
    expect(theme.surfaceBg).toBe('var(--sn-bg-elevated)');
    expect(theme.borderColor).toBe('var(--sn-border-strong)');
    expect(theme.textPrimary).toBe('var(--sn-text-primary)');

    const { createSonoraApiClient } = await import('../client.js');
    const client = createSonoraApiClient({
      baseUrl: 'https://sonora.example.ts.net',
      apiKey: 'son_key_abc',
    });
    expect(client.getDownloadUrl('trk-1')).toBe(
      'https://sonora.example.ts.net/api/v1/tracks/trk-1/download?apiKey=son_key_abc',
    );
    expect(client.getAlbumDownloadUrl('alb-2')).toBe(
      'https://sonora.example.ts.net/api/v1/albums/alb-2/download?apiKey=son_key_abc',
    );
    expect(client.getPlaylistDownloadUrl('pl-3')).toBe(
      'https://sonora.example.ts.net/api/v1/playlists/pl-3/download?apiKey=son_key_abc',
    );
  });

  it('renders a flat desktop StudioSidebar with search trigger, grouped navigation and a calm topbar', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { StudioSidebar, StudioTopbar } =
      await import('../features/shell/StudioShellChrome.js');
    const mockUser = {
      id: 'u-desktop',
      username: 'finn',
      roleName: 'admin' as const,
      libraryAccessMode: 'all' as const,
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const sidebarHtml = renderToStaticMarkup(
      createElement(StudioSidebar, {
        brandName: 'Sonora',
        isCollapsed: false,
        onToggleCollapse: () => {},
        activeNav: 'overview',
        onNavigate: () => {},
        onOpenCommandPalette: () => {},
        discoverNavItems: [
          {
            id: 'overview',
            label: 'Start',
            icon: () => createElement('span', null, 'icon'),
          },
        ],
        libraryNavItems: [
          {
            id: 'albums',
            label: 'Alben',
            badge: '12',
            icon: () => createElement('span', null, 'icon'),
          },
        ],
        studioLiveNavItems: [],
      }),
    );

    expect(sidebarHtml).toContain('sn-sidebar');
    expect(sidebarHtml).toContain('aria-current="page"');
    expect(sidebarHtml).toContain('⌘K');
    expect(sidebarHtml).toContain('Mediathek');
    expect(sidebarHtml).not.toContain('Audio Studio');
    expect(sidebarHtml).not.toContain('rounded-[26px]');
    expect(sidebarHtml).not.toContain('backdrop-blur');

    const topbarHtml = renderToStaticMarkup(
      createElement(StudioTopbar, {
        brandName: 'Sonora',
        user: mockUser,
        isAdmin: true,
        breadcrumb: {
          category: 'Entdecken',
          sectionLabel: 'Start',
          detailLabel: null,
        },
        historyIdx: 0,
        historyLength: 1,
        onHistoryBack: () => {},
        onHistoryForward: () => {},
        onNavigate: () => {},
        onClearDetailSelection: () => {},
        onOpenShortcutsHelp: () => {},
        theme: 'dark',
        onToggleTheme: () => {},
        profileMenuRef: { current: null },
        profileMenuOpen: false,
        onToggleProfileMenu: () => {},
        onCloseProfileMenu: () => {},
        isSyncingLibrary: false,
        onQuickSync: () => {},
        onLogout: () => {},
      }),
    );
    expect(topbarHtml).toContain('sn-topbar');
    expect(topbarHtml).toContain('finn');
    expect(topbarHtml).toContain('Mediathek abgleichen');
  });

  it('supports manual Studio-Design theme override without UPnP and renders LyricsPanel sync offset controls', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { resolveAdaptiveDeviceTheme } =
      await import('../features/remote/remoteThemes.js');
    const { LyricsPanel } = await import('../features/player/LyricsPanel.js');

    // Manual selection overrides even when no UPnP renderer is active or adaptiveDeviceUi is false
    expect(resolveAdaptiveDeviceTheme(null, false, 'kugel')).toBe('kugel');
    expect(resolveAdaptiveDeviceTheme('yamaha-avr', true, 'sonora')).toBe(
      'sonora',
    );
    expect(resolveAdaptiveDeviceTheme('devialet-phantom', true, 'auto')).toBe(
      'kugel',
    );
    expect(resolveAdaptiveDeviceTheme('devialet-phantom', false, 'auto')).toBe(
      'sonora',
    );

    const syncedHtml = renderToStaticMarkup(
      createElement(LyricsPanel, {
        trackId: 't-1',
        trackTitle: 'Test Track',
        trackLyrics: {
          trackId: 't-1',
          source: 'lrclib',
          isSynced: true,
          instrumental: false,
          rawLyrics: '[00:01.00] Erste Zeile',
          lines: [{ timeMs: 1000, text: 'Erste Zeile' }],
          fetchedAt: '2026-01-01T00:00:00.000Z',
        },
        isLoadingLyrics: false,
        activeLyricIndex: 0,
        activeLyricLineRef: { current: null },
        lyricsOffsetMs: 500,
        onAdjustLyricsOffset: () => {},
        onRefreshLyrics: () => {},
        onSeekToSeconds: () => {},
      }),
    );
    expect(syncedHtml).toContain('Live-Sync');
    expect(syncedHtml).toContain('−0,5s');
    expect(syncedHtml).toContain('+0,5s');
    expect(syncedHtml).toContain('+0,5s');

    const plainHtml = renderToStaticMarkup(
      createElement(LyricsPanel, {
        trackId: 't-2',
        trackTitle: 'Plain Track',
        trackLyrics: {
          trackId: 't-2',
          source: 'embedded',
          isSynced: false,
          instrumental: false,
          rawLyrics: 'Zeile ohne Zeitstempel',
          lines: [],
          fetchedAt: '2026-01-01T00:00:00.000Z',
        },
        isLoadingLyrics: false,
        activeLyricIndex: -1,
        activeLyricLineRef: { current: null },
        onRefreshLyrics: () => {},
        onSeekToSeconds: () => {},
      }),
    );
    expect(plainHtml).toContain('Nur Text (ohne Zeitstempel)');
  });

  it('resolves mobile swipe axes, edge-swipe back/forward zones, elastic offsets, and flick thresholds safely', async () => {
    const {
      resolveSwipeAxis,
      resolveEdgeSwipeDirection,
      clampElasticOffset,
      shouldTriggerSwipe,
    } = await import('../utils/gestures.js');

    // Axis locking prevents diagonal scrolls from hijacking vertical scrolling
    expect(resolveSwipeAxis(4, 3, 10)).toBeNull();
    expect(resolveSwipeAxis(8, 18, 10)).toBe('vertical');
    expect(resolveSwipeAxis(24, 6, 10)).toBe('horizontal');
    expect(resolveSwipeAxis(14, 12, 10)).toBeNull();

    // Edge-swipe detection on 390px iPhone viewport
    expect(resolveEdgeSwipeDirection(12, 390, 28)).toBe('back');
    expect(resolveEdgeSwipeDirection(375, 390, 28)).toBe('forward');
    expect(resolveEdgeSwipeDirection(195, 390, 28)).toBeNull();

    // Elastic clamping bounds rubber-band drag
    expect(clampElasticOffset(200, 96, 0.85)).toBe(96);
    expect(clampElasticOffset(-200, 96, 0.85)).toBe(-96);
    expect(clampElasticOffset(40, 96, 0.5)).toBe(20);

    // Distance OR fast flick triggers swipe
    expect(shouldTriggerSwipe(60, 400, 56)).toBe(true);
    expect(shouldTriggerSwipe(30, 50, 56, 0.45)).toBe(true);
    expect(shouldTriggerSwipe(18, 30, 56, 0.45)).toBe(false);
    expect(shouldTriggerSwipe(30, 400, 56, 0.45)).toBe(false);
  });

  it('computes offset-adjusted lyric seek positions, guards application shortcuts, and marks TrackRow elements', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { computeLyricLineSeekSeconds } =
      await import('../features/player/LyricsPanel.js');
    const { isInteractiveShortcutTarget } = await import('../shortcuts.js');
    const { TrackRow } = await import('../design-system/components.js');

    expect(computeLyricLineSeekSeconds(12000, 0)).toBeCloseTo(12.05, 3);
    expect(computeLyricLineSeekSeconds(12000, 1000)).toBeCloseTo(11.05, 3);
    expect(computeLyricLineSeekSeconds(100, 500)).toBe(0);

    expect(
      isInteractiveShortcutTarget({
        tagName: 'svg',
        getAttribute: (name: string) =>
          name === 'role' ? 'application' : null,
      }),
    ).toBe(true);
    expect(
      isInteractiveShortcutTarget({
        tagName: 'path',
        getAttribute: () => null,
        closest: (selector: string) =>
          selector === '[role="application"]' ? {} : null,
      }),
    ).toBe(true);

    const rowHtml = renderToStaticMarkup(
      createElement(TrackRow, {
        index: 1,
        title: 'Swipe Row Test',
        artist: 'Artist',
        durationSeconds: 200,
        onPlay: () => {},
        onAddToQueue: () => {},
        onPlayNext: () => {},
      }),
    );
    expect(rowHtml).toContain('data-track-row="true"');
  });

  it('scopes hardware player stages with dark chassis attributes and keeps secondary sections behind the mobile Mehr tab', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { DeviceStylePlayerStage } =
      await import('../features/player/DeviceStylePlayerStage.js');
    const { StudioMobileBottomTabs } =
      await import('../features/shell/StudioShellChrome.js');

    const devialetStageHtml = renderToStaticMarkup(
      createElement(DeviceStylePlayerStage, {
        brand: 'kugel',
        title: 'Kugel Stream',
        subtitle: 'Artist — Album',
        coverFallbackText: 'Artist',
        isPlaying: true,
        isFavorite: false,
        qualityLabel: 'Lossless',
        onOpenSignalPath: () => {},
        currentTimeSec: 12,
        durationSec: 180,
        onSeekSeconds: () => {},
        volumePercent: 50,
        isMuted: false,
        onSetVolumePercent: () => {},
        onToggleMute: () => {},
        onTogglePlay: () => {},
        onPrevious: () => {},
        onNext: () => {},
        onStop: () => {},
      }),
    );
    expect(devialetStageHtml).toContain('data-theme="dark"');
    expect(devialetStageHtml).toContain('sn-hardware-chassis');
    expect(devialetStageHtml).toContain('lg:grid-cols-2');

    const mobileTabsHtml = renderToStaticMarkup(
      createElement(StudioMobileBottomTabs, {
        activeNav: 'upnp-remote',
        onNavigate: () => {},
        moreNavItems: [
          {
            id: 'upnp-remote',
            label: 'Fernbedienung',
            icon: () => createElement('span', null, 'icon'),
          },
        ],
      }),
    );
    // Five fixed tabs; secondary sections live behind "Mehr", which is
    // highlighted while one of them is open.
    for (const label of ['Start', 'Suche', 'Mediathek', 'Radio', 'Mehr']) {
      expect(mobileTabsHtml).toContain(`<span>${label}</span>`);
    }
    expect(mobileTabsHtml).toContain('aria-expanded="false"');
    expect(mobileTabsHtml).not.toContain('Fernbedienung');
  });

  it('encodes and parses Studio URL hashes safely and bumps cover URL cache versions', async () => {
    const { encodeStudioHash, parseStudioHash } = await import('../App.js');
    const {
      bumpCoverCacheVersion,
      getCoverCacheVersion,
      createSonoraApiClient,
    } = await import('../client.js');

    expect(
      encodeStudioHash({
        section: 'albums',
        selectedAlbumId: 'alb-42/test',
        selectedArtistId: null,
      }),
    ).toBe('#/albums/alb-42%2Ftest');
    expect(parseStudioHash('#/artists/art%2099')).toEqual({
      section: 'artists',
      selectedAlbumId: null,
      selectedArtistId: 'art 99',
    });
    expect(parseStudioHash('#/remote')).toEqual({
      section: 'jam',
      selectedAlbumId: null,
      selectedArtistId: null,
    });
    expect(parseStudioHash('#/nonexistent-section')).toBeNull();
    expect(parseStudioHash('#/albums/%E0%A4%A')).toBeNull();

    const api = createSonoraApiClient({ baseUrl: '' });
    const entityId = 'album-cache-test';
    expect(getCoverCacheVersion(entityId)).toBeUndefined();
    const beforeUrl = api.getCoverUrl(entityId, '256');
    expect(beforeUrl).not.toContain('v=');

    const ver = bumpCoverCacheVersion(entityId);
    expect(getCoverCacheVersion(entityId)).toBe(ver);
    const afterUrl = api.getCoverUrl(entityId, '256');
    expect(afterUrl).toContain(`v=${String(ver)}`);
  });

  it('enforces UI-Phase 1 CSS theme contracts and renders new design-system primitives reliably', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');

    expect(css).toContain("[data-theme='dark']");
    expect(css).toContain("[data-theme='light'] ::-webkit-scrollbar-thumb");
    // Accent aliases must be re-declared per theme scope, otherwise the light
    // shell would inherit the dark accent through --color-brand.
    expect(css).toContain(':root,\n[data-theme] {');
    expect(css).toContain('--color-brand: var(--sn-accent)');
    expect(css).toContain('select.sn-input');
    expect(css).toContain('appearance: none');
    expect(css).toContain('min-height: 2.75rem');
    expect(css).toContain('transform: none !important');
    expect(css).toContain('--sn-z-toast');
    expect(css).toContain('.sn-dialog-surface');
    expect(css).toContain('.sn-settings-group');

    // Token spec and stylesheet stay in sync.
    for (const token of COLOR_TOKENS_SPEC) {
      expect(css).toContain(token.darkValue);
      expect(css).toContain(token.lightValue);
    }
    expect(COLOR_TOKENS_SPEC[0]?.darkValue).toBe('#0e0e0d');

    // Flat surfaces: no frosted glass, glow orbs or scroll-driven effects.
    expect(css).not.toContain('backdrop-filter');
    expect(css).not.toContain('.sn-orb');
    expect(css).not.toContain('animation-timeline');

    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const {
      CoverCardSkeleton,
      FormAlert,
      HeroSkeleton,
      SegmentedControl,
      Select,
      SettingsGroup,
      SettingsRow,
      StatusBadge,
      Switch,
      TrackListHeader,
      TrackRow,
    } = await import('../design-system/components.js');

    const switchHtml = renderToStaticMarkup(
      createElement(Switch, {
        checked: true,
        onChange: () => {},
        label: 'Auto-Sync',
      }),
    );
    expect(switchHtml).toContain('role="switch"');
    expect(switchHtml).toContain('aria-checked="true"');
    expect(switchHtml).toContain('Auto-Sync');

    const selectHtml = renderToStaticMarkup(
      createElement(Select, {
        label: 'Veröffentlichungstyp',
        value: 'album',
        onChange: () => {},
        options: [
          { value: 'album', label: 'Album' },
          { value: 'ep', label: 'EP' },
        ],
      }),
    );
    expect(selectHtml).toContain('<select');
    expect(selectHtml).toContain('sn-input');
    expect(selectHtml).toContain('Album');

    const segHtml = renderToStaticMarkup(
      createElement(SegmentedControl<'flac' | 'mp3'>, {
        ariaLabel: 'Format',
        value: 'flac',
        onChange: () => {},
        options: [
          { value: 'flac', label: 'FLAC' },
          { value: 'mp3', label: 'MP3' },
        ],
      }),
    );
    expect(segHtml).toContain('role="radiogroup"');
    expect(segHtml).toContain('role="radio"');
    expect(segHtml).toContain('aria-checked="true"');

    const badgeHtml = renderToStaticMarkup(
      createElement(StatusBadge, {
        tone: 'success',
        dot: true,
        children: 'Verbunden',
      }),
    );
    expect(badgeHtml).toContain('sn-badge-success');
    expect(badgeHtml).toContain('Verbunden');

    const settingsHtml = renderToStaticMarkup(
      createElement(SettingsGroup, {
        title: 'Wiedergabe',
        children: createElement(SettingsRow, {
          label: 'Als Nächstes abspielen',
          onClick: () => {},
        }),
      }),
    );
    expect(settingsHtml).toContain('sn-settings-group');
    expect(settingsHtml).toContain('sn-settings-row');
    expect(settingsHtml).toContain('Als Nächstes abspielen');

    const alertHtml = renderToStaticMarkup(
      createElement(FormAlert, {
        tone: 'danger',
        message: 'Verbindung fehlgeschlagen',
      }),
    );
    expect(alertHtml).toContain('role="alert"');
    expect(alertHtml).toContain('sn-badge-danger');

    const listHeaderHtml = renderToStaticMarkup(
      createElement(TrackListHeader, { showAlbumColumn: true }),
    );
    expect(listHeaderHtml).toContain('Titel');
    expect(listHeaderHtml).toContain('Dauer');

    const skeletonHtml = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(CoverCardSkeleton, { count: 2 }),
        createElement(HeroSkeleton, null),
      ),
    );
    expect(skeletonHtml).toContain('sn-skeleton');

    const albumRowHtml = renderToStaticMarkup(
      createElement(TrackRow, {
        index: 3,
        title: 'Album Track',
        artist: 'Artist',
        durationSeconds: 245,
        variant: 'album',
        onPlay: () => {},
      }),
    );
    expect(albumRowHtml).toContain('>3<');
    expect(albumRowHtml).toContain('inline-block');
    expect(albumRowHtml).not.toContain('—');
    expect(albumRowHtml).toContain('aria-label="Album Track abspielen"');
  });

  it('renders UI-Phase 2 player surfaces with accessible controls', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { createElement } = await import('react');
    const { WaveformSeekbar } =
      await import('../features/player/WaveformSeekbar.js');
    const { DeviceStylePlayerStage } =
      await import('../features/player/DeviceStylePlayerStage.js');

    const seekHtml = renderToStaticMarkup(
      createElement(WaveformSeekbar, {
        positionSec: 10,
        durationSec: 100,
        onSeekToSeconds: () => {},
      }),
    );
    expect(seekHtml).toContain('has-[:focus-visible]:ring-2');

    const stageProps = {
      title: 'Titel',
      subtitle: 'Künstler',
      coverFallbackText: 'T',
      isPlaying: true,
      isFavorite: false,
      qualityLabel: 'FLAC',
      onOpenSignalPath: () => {},
      currentTimeSec: 5,
      durationSec: 100,
      onSeekSeconds: () => {},
      volumePercent: 50,
      isMuted: false,
      onSetVolumePercent: () => {},
      onToggleMute: () => {},
      onTogglePlay: () => {},
      onPrevious: () => {},
      onNext: () => {},
      onStop: () => {},
    };
    const devialetHtml = renderToStaticMarkup(
      createElement(DeviceStylePlayerStage, {
        ...stageProps,
        brand: 'kugel',
      }),
    );
    expect(devialetHtml).toContain('aria-label="Lautstärkering"');
    expect(devialetHtml).not.toMatch(/devialet|phantom/i);
    const teufelHtml = renderToStaticMarkup(
      createElement(DeviceStylePlayerStage, {
        ...stageProps,
        brand: 'tischradio',
      }),
    );
    expect(teufelHtml).toContain('aria-label="Lautstärkesäule"');
    expect(teufelHtml).not.toMatch(/teufel|3sixty/i);
  });

  it('ships a reduced-motion-safe motion system', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const reduce = css.slice(
      css.indexOf('@media (prefers-reduced-motion: reduce)'),
    );
    expect(reduce).toContain('animation-duration: 0.01ms !important');
    expect(reduce).toContain('transform: none !important');
    const motion = css.slice(css.indexOf('6. Bewegung'));
    expect(motion).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(motion).toContain('@keyframes eq-play');
    expect(motion).toContain('@keyframes sn-fade-in');
    // Decorative motion of the previous design is gone.
    for (const removed of [
      'sn-rise',
      'sn-lens-blob',
      'sn-tilt',
      'sn-stagger',
    ]) {
      expect(css).not.toContain(removed);
    }
  });

  it('resolves fixed accent presets with accessible contrast in both themes', async () => {
    const { readFileSync } = await import('node:fs');
    const { parseUiPrefs } = await import('../prefs.js');
    const {
      ACCENT_PRESETS,
      ensureAccentContrast,
      relativeLuminance,
      resolveAccentVariables,
    } = await import('../design-system/accent.js');

    const defaults = parseUiPrefs({});
    expect(defaults.accentColor).toBe('ember');
    expect(defaults.logoVariant).toBe('rille');
    expect(parseUiPrefs({ accentColor: 'cobalt' }).accentColor).toBe('cobalt');
    expect(parseUiPrefs({ accentColor: 'unknown' }).accentColor).toBe('ember');
    expect(parseUiPrefs({ logoVariant: 'welle' }).logoVariant).toBe('welle');
    expect(parseUiPrefs({ logoVariant: 'unknown' }).logoVariant).toBe('rille');

    const hexToRgb = (hex: string): [number, number, number] => [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ];
    const ratio = (a: string, b: string) => {
      const la = relativeLuminance(hexToRgb(a));
      const lb = relativeLuminance(hexToRgb(b));
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };

    const darkSafe = ensureAccentContrast('#111111', 'dark');
    expect(ratio(darkSafe, '#000000')).toBeGreaterThanOrEqual(4.5);
    const lightSafe = ensureAccentContrast('#ffffcc', 'light');
    expect(ratio(lightSafe, '#ffffff')).toBeGreaterThanOrEqual(4.5);

    for (const preset of ACCENT_PRESETS) {
      for (const theme of ['dark', 'light'] as const) {
        const vars = resolveAccentVariables({ colorId: preset.id, theme });
        expect(vars).not.toBeNull();
        const accent = vars?.['--sn-user-accent'] ?? '';
        const onAccent = vars?.['--sn-user-accent-contrast'] ?? '';
        // Text on an accent-filled button stays readable (large/bold text).
        expect(ratio(accent, onAccent)).toBeGreaterThanOrEqual(3);
      }
    }
    expect(
      resolveAccentVariables({ colorId: 'amber', theme: 'dark' })?.[
        '--sn-user-accent'
      ],
    ).toBe('#e2a336');

    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    expect(css).toContain('var(--sn-user-accent, #f26b3a)');
    expect(css).toContain('var(--sn-user-accent, #c2410c)');
    expect(css).not.toContain('@property --color-brand');
  });

  it('renders calm initials covers and a plain play/pause icon', async () => {
    const { readFileSync } = await import('node:fs');
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const {
      Cover,
      computeCoverInitials,
      computeTitleHash,
      FALLBACK_COVER_COLORS,
    } = await import('../design-system/components.js');
    const { PlayPauseIcon } = await import('../components/MotionPrimitives.js');

    expect(computeCoverInitials('Low Orbit II')).toBe('LO');
    expect(computeCoverInitials('mitternacht')).toBe('M');
    expect(computeCoverInitials('— Live —')).toBe('L');
    expect(computeTitleHash('Mitternacht')).toBe(
      computeTitleHash('Mitternacht'),
    );

    const coverHtml = renderToStaticMarkup(
      createElement(Cover, {
        title: 'Mitternacht',
        subtitle: 'Nova Reyes',
        size: 'fill',
      }),
    );
    expect(coverHtml).toContain('sn-cover-fallback');
    expect(coverHtml).toContain('>M<');
    expect(coverHtml).not.toContain('<radialGradient');
    expect(
      FALLBACK_COVER_COLORS.some((color) => coverHtml.includes(color)),
    ).toBe(true);

    const playHtml = renderToStaticMarkup(
      createElement(PlayPauseIcon, { isPlaying: false }),
    );
    const pauseHtml = renderToStaticMarkup(
      createElement(PlayPauseIcon, { isPlaying: true }),
    );
    expect(playHtml).toContain('<svg');
    expect(pauseHtml).toContain('<svg');
    expect(playHtml).not.toEqual(pauseHtml);

    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    expect(css).toContain('.sn-heart-burst');
    expect(css).toContain('.sn-mini-enter');
    expect(css).toContain('.eq-bar-4');
  });

  it('renders the three switchable logo variants as self-contained SVG', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { BrandLogo, LOGO_VARIANTS, logoDataUrl, renderLogoSvgMarkup } =
      await import('../components/BrandLogo.js');

    expect(LOGO_VARIANTS.map((v) => v.id)).toEqual(['rille', 'welle', 'pegel']);
    const markups = LOGO_VARIANTS.map((v) => renderLogoSvgMarkup(v.id));
    expect(new Set(markups).size).toBe(3);
    for (const markup of markups) {
      expect(markup.startsWith('<svg')).toBe(true);
      expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
      // No external references (CDN, fonts, images).
      expect(markup).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
      expect(markup).not.toContain('<script');
    }
    expect(logoDataUrl('welle').startsWith('data:image/svg+xml')).toBe(true);

    const html = renderToStaticMarkup(
      createElement(BrandLogo, { variant: 'pegel', className: 'w-7 h-7' }),
    );
    expect(html).toContain('<img');
    expect(html).toContain('data:image/svg+xml');
  });

  it('wires TabPanelTransition, flat tabs/filter pills and theme-safe RadioView badges', async () => {
    const { readFileSync } = await import('node:fs');
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { TabPanelTransition } =
      await import('../components/MotionPrimitives.js');

    const panelHtml = renderToStaticMarkup(
      createElement(TabPanelTransition, {
        activeKey: 'stats',
        className: 'test-panel',
        children: createElement('section', null, 'Inhalt'),
      }),
    );
    expect(panelHtml).toContain('test-panel');
    expect(panelHtml).toContain('Inhalt');

    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    expect(css).toContain(".sn-tab[aria-selected='true']");
    expect(css).toContain('@keyframes sn-bar-rise');
    expect(css).toContain('.sn-card-lift');
    expect(css).not.toContain('sn-tab-lens');

    const radioSource = readFileSync(
      new URL('../features/radio/RadioView.tsx', import.meta.url),
      'utf8',
    );
    expect(radioSource).toContain('sn-badge-warning');
    expect(radioSource).not.toContain('text-amber-200');
    expect(css).toContain(
      "[data-theme='light'] .sn-filter-pill.sn-filter-pill--active",
    );
  });

  it('enforces Etappe 2 catalog view contracts and renders FavoritesView embedded without H1', async () => {
    const { readFileSync } = await import('node:fs');
    const folderSrc = readFileSync(
      new URL('../features/catalog/FolderBrowserView.tsx', import.meta.url),
      'utf8',
    );
    const albumsSrc = readFileSync(
      new URL('../features/catalog/AlbumsView.tsx', import.meta.url),
      'utf8',
    );
    const artistsSrc = readFileSync(
      new URL('../features/catalog/ArtistsView.tsx', import.meta.url),
      'utf8',
    );
    const collectionsSrc = readFileSync(
      new URL('../features/catalog/CollectionsView.tsx', import.meta.url),
      'utf8',
    );
    const searchSrc = readFileSync(
      new URL('../features/catalog/SearchCatalogView.tsx', import.meta.url),
      'utf8',
    );
    const titlesSrc = readFileSync(
      new URL('../views/TitlesView.tsx', import.meta.url),
      'utf8',
    );

    expect(folderSrc).not.toContain('hover:text-white');
    expect(folderSrc).toContain('ShuffleIcon');
    expect(folderSrc).toContain('TabPanelTransition');

    expect(albumsSrc).not.toContain('bg-white/[0.04] text-studio-light');
    expect(albumsSrc).toContain('TabPanelTransition');
    expect(albumsSrc).toContain('AnimatePresence');
    expect(albumsSrc).toContain('sn-filter-pill--active');

    for (const src of [artistsSrc, collectionsSrc]) {
      expect(src).not.toContain('TiltCoverCard');
      expect(src).toContain('TabPanelTransition');
      expect(src).not.toContain('Math.random() - 0.5');
    }
    expect(albumsSrc).not.toContain('Math.random() - 0.5');

    expect(searchSrc).toContain('TabPanelTransition');
    expect(searchSrc).toContain('sn-filter-pill--active');
    expect(titlesSrc).toContain('TabPanelTransition');
    expect(titlesSrc).toContain('sn-filter-pill--active');
    expect(titlesSrc).toContain('embedded');

    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { QueryClient, QueryClientProvider } =
      await import('@tanstack/react-query');
    const { ToastProvider } = await import('../design-system/components.js');
    const { PlayerProvider } = await import('../player/PlayerContext.js');
    const { FavoritesView } =
      await import('../features/playlists/FavoritesView.js');

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const renderFavorites = (embedded: boolean) =>
      renderToStaticMarkup(
        createElement(QueryClientProvider, {
          client: queryClient,
          children: createElement(ToastProvider, {
            children: createElement(PlayerProvider, {
              favoriteTrackIds: new Set<string>(['tr-fav-1']),
              onToggleFavoriteTrack: () => {},
              children: createElement(FavoritesView, {
                embedded,
                tracks: [makeFixtureTrack('tr-fav-1', 'Mitternacht')],
                albums: [],
                artists: [],
                playlists: [],
                onToggleFavorite: () => {},
                onSelectAlbum: () => {},
                onSelectArtist: () => {},
              }),
            }),
          }),
        }),
      );

    const embeddedHtml = renderFavorites(true);
    expect(embeddedHtml).not.toContain('<h1');
    expect(embeddedHtml).toContain('Synchronisiert mit OpenSubsonic');

    const standaloneHtml = renderFavorites(false);
    expect(standaloneHtml).toContain('<h1');
    expect(standaloneHtml).toContain('Gespeicherte Favoriten</h1>');
  });

  it('verifies Etappe 3 theme parity, motion wrappers, hover token fixes, and AuthSetupView SSR render', async () => {
    const { readFileSync } = await import('node:fs');
    const guestSrc = readFileSync(
      new URL('../views/jam/PartyGuestMobileView.tsx', import.meta.url),
      'utf8',
    );
    const cockpitSrc = readFileSync(
      new URL('../features/jam/HostSessionCockpit.tsx', import.meta.url),
      'utf8',
    );
    const lobbySrc = readFileSync(
      new URL('../views/jam/JamLobby.tsx', import.meta.url),
      'utf8',
    );
    const pickerSrc = readFileSync(
      new URL('../features/jam/TrackPickerCard.tsx', import.meta.url),
      'utf8',
    );
    const jamSrc = readFileSync(
      new URL('../views/JamView.tsx', import.meta.url),
      'utf8',
    );
    const upnpSrc = readFileSync(
      new URL('../features/remote/UpnpRemoteView.tsx', import.meta.url),
      'utf8',
    );
    const accountAdminSrc = readFileSync(
      new URL('../views/AccountAndAdminView.tsx', import.meta.url),
      'utf8',
    );
    const authSrc = readFileSync(
      new URL('../views/AuthSetupView.tsx', import.meta.url),
      'utf8',
    );

    expect(guestSrc).not.toContain('bg-[#08080c]');
    expect(guestSrc).not.toContain('hover:text-white');
    expect(guestSrc).not.toContain('border-white/10');
    expect(guestSrc).toContain('TabPanelTransition');
    expect(guestSrc).toContain('PlayPauseIcon');
    expect(guestSrc).not.toContain('MorphPlayPauseIcon');
    expect(guestSrc).not.toContain('sn-liquid-glass');

    for (const src of [cockpitSrc, lobbySrc, authSrc]) {
      expect(src).not.toContain('hover:sn-text-primary');
    }

    expect(pickerSrc).toContain('[&::-webkit-search-cancel-button]:hidden');

    for (const src of [jamSrc, upnpSrc, accountAdminSrc]) {
      expect(src).toContain('TabPanelTransition');
    }
    expect(accountAdminSrc).not.toContain('bg-white/[0.06]');

    expect(authSrc).toContain('useReducedMotion');
    expect(authSrc).toContain('FormAlert');

    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { ToastProvider } = await import('../design-system/components.js');
    const { AuthSetupView } = await import('../views/AuthSetupView.js');

    const loginHtml = renderToStaticMarkup(
      createElement(ToastProvider, {
        children: createElement(AuthSetupView, {
          brandName: DEFAULT_APP_NAME,
          setupRequired: false,
          setupTokenRequired: false,
          theme: 'dark',
          onToggleTheme: () => {},
          onAuthenticated: () => {},
        }),
      }),
    );

    expect(loginHtml).toContain('Willkommen bei Sonora');
    expect(loginHtml).toContain('Anmelden');
    expect(loginHtml).toContain('Party-Code');
    expect(loginHtml).toContain('Einladung');
  });
  it('keeps views free of decorative orbs, blur and brand marketing copy', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = new URL('..', import.meta.url).pathname;
    const sources: { file: string; src: string }[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (name === '__tests__') continue;
        if (statSync(full).isDirectory()) walk(full);
        else if (full.endsWith('.tsx'))
          sources.push({ file: full, src: readFileSync(full, 'utf8') });
      }
    };
    walk(root);
    expect(sources.length).toBeGreaterThan(20);
    for (const { file, src } of sources) {
      const where = file.slice(root.length);
      expect(src, where).not.toMatch(/sn-ambient-orb|sn-orb-float|sn-beat-orb/);
      expect(src, where).not.toMatch(/sn-liquid-glass|sn-apple-glass/);
      expect(src, where).not.toContain('backdrop-blur');
      expect(src, where).not.toContain('Admin Studio');
      expect(src, where).not.toContain('Apple Music');
      expect(src, where).not.toContain('data-art-tint');
    }

    const albumsSrc = readFileSync(
      new URL('../features/catalog/AlbumsView.tsx', import.meta.url),
      'utf8',
    );
    // Album detail: Play, Shuffle, Favorite and one "more" menu.
    expect(albumsSrc).toContain('label="Weitere Aktionen"');
    expect(albumsSrc).toContain('Als ZIP herunterladen');
    expect(albumsSrc).not.toContain('<span>ZIP laden</span>');

    const authSrc = readFileSync(
      new URL('../views/AuthSetupView.tsx', import.meta.url),
      'utf8',
    );
    expect(authSrc).toContain('BrandLogo');
    expect(authSrc).not.toContain('/sonora-logo.png');
  });
});
