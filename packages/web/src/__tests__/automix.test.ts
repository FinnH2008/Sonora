import { describe, expect, it } from 'vitest';
import {
  AUTOMIX_MAX_FADE_SEC,
  type AutomixTrackInfo,
  computeBeatAlignedStart,
  computeTempoMatch,
  planAutomixTransition,
  shouldKeepAlbumGapless,
} from '../player/automix.js';
import { computeDeckCrossfadeCurves } from '../player/effects-engine.js';
import {
  CROSSFADE_PREFS_KEY,
  loadAutomixEnabled,
  loadCrossfadeSeconds,
  saveAutomixEnabled,
  saveCrossfadeSeconds,
} from '../prefs.js';

function track(overrides: Partial<AutomixTrackInfo> = {}): AutomixTrackInfo {
  return {
    durationSec: 240,
    albumId: 'album-a',
    discNumber: 1,
    trackNumber: 3,
    bpm: 120,
    loudnessLufs: -10,
    mix: {
      introSec: 1.5,
      outroLeadSec: 14,
      endLeadSec: 2,
      firstBeatSec: 1.6,
      tailBeatLeadSec: 3,
    },
    ...overrides,
  };
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe('Automix planner', () => {
  it('keeps consecutive titles of one album gapless', () => {
    const a = track({ trackNumber: 3 });
    expect(shouldKeepAlbumGapless(a, track({ trackNumber: 4 }))).toBe(true);
    expect(shouldKeepAlbumGapless(a, track({ trackNumber: 7 }))).toBe(false);
    expect(
      shouldKeepAlbumGapless(
        track({ trackNumber: 12 }),
        track({ discNumber: 2, trackNumber: 1 }),
      ),
    ).toBe(true);
    expect(
      shouldKeepAlbumGapless(a, track({ albumId: 'album-b', trackNumber: 4 })),
    ).toBe(false);
    expect(planAutomixTransition(a, track({ trackNumber: 4 }))).toBeNull();
  });

  it('matches tempos within 6 %, also across half and double time', () => {
    expect(computeTempoMatch(120, 116)).toEqual({
      rate: 120 / 116,
      matched: true,
    });
    expect(computeTempoMatch(124, 62)).toEqual({ rate: 1, matched: true });
    expect(computeTempoMatch(120, 140)).toEqual({ rate: 1, matched: false });
    expect(computeTempoMatch(null, 120)).toEqual({ rate: 1, matched: false });
  });

  it('starts the transition in the outro, in whole bars, and ends with the music', () => {
    const plan = planAutomixTransition(
      track({ albumId: 'a' }),
      track({ albumId: 'b', bpm: 118, loudnessLufs: -7 }),
    );
    expect(plan).not.toBeNull();
    if (!plan) return;
    // Outro is 12 s long (14 − 2); at 120 BPM a bar lasts 2 s → 6 bars.
    expect(plan.fadeSec).toBeCloseTo(12, 5);
    expect(plan.startAtSec).toBeCloseTo(240 - 2 - 12, 5);
    expect(plan.incomingRate).toBeCloseTo(120 / 118, 5);
    expect(plan.beatAlign).toBe(true);
    expect(plan.bassSwap).toBe(true);
    expect(plan.incomingStartSec).toBe(1.5);
    // The incoming track is 3 dB louder: it is trimmed during the overlap only.
    expect(plan.incomingTrimDb).toBe(-3);
    expect(plan.outgoingTrimDb).toBe(0);
  });

  it('falls back to a plain timed transition without analysis', () => {
    const plan = planAutomixTransition(
      track({ albumId: 'a', mix: null, bpm: null, loudnessLufs: null }),
      track({ albumId: 'b', mix: null, bpm: null, loudnessLufs: null }),
    );
    expect(plan?.fadeSec).toBe(6);
    expect(plan?.startAtSec).toBe(234);
    expect(plan?.beatAlign).toBe(false);
    expect(plan?.incomingRate).toBe(1);
    expect(plan?.incomingStartSec).toBe(0);
  });

  it('caps long fade-outs and skips very short tracks', () => {
    const longFade = planAutomixTransition(
      track({
        albumId: 'a',
        bpm: null,
        mix: {
          introSec: 0,
          outroLeadSec: 35,
          endLeadSec: 1,
          firstBeatSec: null,
          tailBeatLeadSec: null,
        },
      }),
      track({ albumId: 'b' }),
    );
    expect(longFade?.fadeSec).toBe(AUTOMIX_MAX_FADE_SEC);
    expect(longFade?.startAtSec).toBe(240 - 1 - AUTOMIX_MAX_FADE_SEC);

    expect(
      planAutomixTransition(
        track({ albumId: 'a', durationSec: 15 }),
        track({ albumId: 'b' }),
      ),
    ).toBeNull();
  });

  it('starts the incoming track so its first beat lands on the next outgoing beat', () => {
    const outgoing = track({ albumId: 'a' });
    const incoming = track({ albumId: 'b' });
    const plan = planAutomixTransition(outgoing, incoming);
    if (!plan) throw new Error('Plan erwartet');
    // Outgoing beats lie at 240 − 3 − k·0.5 s, i.e. on x.0 / x.5. At 224.2 the
    // next beat is 0.3 s away, so the incoming track starts 0.3 s before 1.6.
    const start = computeBeatAlignedStart(plan, outgoing, incoming, 224.2);
    expect(start).toBeCloseTo(1.3, 3);

    const noAlign = computeBeatAlignedStart(
      { ...plan, beatAlign: false },
      outgoing,
      incoming,
      224.2,
    );
    expect(noAlign).toBe(1.5);
  });
});

describe('Automix gain curves', () => {
  it('keeps equal power without trims and releases the incoming trim by the end', () => {
    const plain = computeDeckCrossfadeCurves(5);
    expect(plain.outCurve[0]).toBeCloseTo(1, 5);
    expect(plain.inCurve[4]).toBeCloseTo(1, 5);
    const mid = (plain.outCurve[2] ?? 0) ** 2 + (plain.inCurve[2] ?? 0) ** 2;
    expect(mid).toBeCloseTo(1, 5);

    const trimmed = computeDeckCrossfadeCurves(5, -6, -6);
    expect(trimmed.outCurve[0]).toBeCloseTo(10 ** (-6 / 20), 5);
    // The incoming deck ends at full level although it started trimmed.
    expect(trimmed.inCurve[4]).toBeCloseTo(1, 5);
    expect(trimmed.inCurve[2] ?? 0).toBeLessThan(plain.inCurve[2] ?? 0);
  });
});

describe('Automix preference', () => {
  it('stores Automix next to the crossfade length without overwriting it', () => {
    const storage = memoryStorage();
    expect(loadAutomixEnabled(storage)).toBe(false);
    saveCrossfadeSeconds(5, storage);
    saveAutomixEnabled(true, storage);
    expect(loadAutomixEnabled(storage)).toBe(true);
    expect(loadCrossfadeSeconds(storage)).toBe(5);
    saveCrossfadeSeconds(3, storage);
    expect(loadAutomixEnabled(storage)).toBe(true);
    expect(JSON.parse(storage.getItem(CROSSFADE_PREFS_KEY) ?? '{}')).toEqual({
      crossfadeSeconds: 3,
      automix: true,
    });
  });
});
