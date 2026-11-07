import { describe, expect, it } from 'vitest';
import type { PlayHistoryItem, Track } from '@sonora/core';
import { buildResumeEntries, computeStoredProgressPct } from '../resume.js';

function track(id: string, durationMs = 200_000): Track {
  return { id, title: id, durationMs } as Track;
}

function item(
  trackId: string,
  playedAt: string,
  positionMs: number,
  completed = false,
  durationMs = 200_000,
): PlayHistoryItem {
  return {
    entry: {
      id: `${trackId}-${playedAt}`,
      userId: 'u1',
      trackId,
      playedAt,
      completed,
      positionMs,
      clientName: null,
    },
    track: track(trackId, durationMs),
  };
}

describe('computeStoredProgressPct', () => {
  it('returns 100 for completed plays and clamps partial progress', () => {
    expect(computeStoredProgressPct(item('a', '2026-01-01', 0, true))).toBe(
      100,
    );
    expect(computeStoredProgressPct(item('a', '2026-01-01', 50_000))).toBe(25);
    expect(computeStoredProgressPct(item('a', '2026-01-01', 900_000))).toBe(
      100,
    );
    expect(
      computeStoredProgressPct(item('a', '2026-01-01', 10, false, 0)),
    ).toBeNull();
  });
});

describe('buildResumeEntries', () => {
  it('dedupes by track, orders by most recent and respects the limit', () => {
    const history = [
      item('a', '2026-01-01T10:00:00Z', 20_000),
      item('b', '2026-01-03T10:00:00Z', 100_000),
      item('a', '2026-01-02T10:00:00Z', 40_000),
      item('c', '2026-01-04T10:00:00Z', 0, true),
    ];
    const { entries, fromHistory } = buildResumeEntries(history, [], 3);
    expect(fromHistory).toBe(true);
    expect(entries.map((e) => e.track.id)).toEqual(['c', 'b', 'a']);
    expect(entries.map((e) => e.storedProgressPct)).toEqual([100, 50, 20]);
  });

  it('falls back to catalog tracks without fake progress when history is empty', () => {
    const { entries, fromHistory } = buildResumeEntries(
      [],
      [track('x'), track('y'), track('z')],
      2,
    );
    expect(fromHistory).toBe(false);
    expect(entries.map((e) => e.track.id)).toEqual(['x', 'y']);
    expect(entries.every((e) => e.storedProgressPct === null)).toBe(true);
  });
});
