import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_NAME, type Track, ValidationError } from '@sonora/core';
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

    expect(formatDurationAccessible(0)).toBe('0 seconds');
    expect(formatDurationAccessible(45)).toBe('45 seconds');
    expect(formatDurationAccessible(102)).toBe('1 minute 42 seconds');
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
    const { resolveStudioBreadcrumb, pushNavigationHistory } =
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
    expect(resolveStudioBreadcrumb('jam')).toEqual({
      category: 'Live & Studio',
      sectionLabel: 'Party-Modus',
      detailLabel: null,
    });
    expect(resolveStudioBreadcrumb('remote')).toEqual({
      category: 'Live & Studio',
      sectionLabel: 'Admin Remote',
      detailLabel: null,
    });

    const step1 = pushNavigationHistory(['overview'], 0, 'albums');
    expect(step1).toEqual({
      history: ['overview', 'albums'],
      index: 1,
    });
    // Navigating to the same section does not duplicate the tail entry
    const stepSame = pushNavigationHistory(
      step1.history,
      step1.index,
      'albums',
    );
    expect(stepSame).toEqual({
      history: ['overview', 'albums'],
      index: 1,
    });
    // Navigating after going back truncates forward history
    const stepBranch = pushNavigationHistory(step1.history, 0, 'artists');
    expect(stepBranch).toEqual({
      history: ['overview', 'artists'],
      index: 1,
    });
  });

  it('shows onboarding wizard only when setup is required or in progress and keeps profile menu focused', async () => {
    const { resolveProfileMenuItems } = await import('../App.js');
    expect(shouldShowOnboardingWizard(false, false)).toBe(false);
    expect(shouldShowOnboardingWizard(true, false)).toBe(true);
    expect(shouldShowOnboardingWizard(false, true)).toBe(true);

    expect(resolveProfileMenuItems(false)).toEqual(['account', 'logout']);
    expect(resolveProfileMenuItems(true)).toEqual([
      'account',
      'admin',
      'sync',
      'logout',
    ]);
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
});
