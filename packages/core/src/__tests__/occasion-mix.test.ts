import { describe, expect, it } from 'vitest';
import {
  countOccasion,
  mixOccasion,
  OCCASION_TRACKS,
  type OccasionCandidate,
} from '../occasion-mix.js';
import {
  getOccasion,
  type OccasionId,
  rankOccasionFiller,
} from '../occasions.js';

const rows = (
  prefix: string,
  count: number,
  artists: number,
  fit?: number,
): OccasionCandidate[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${String(index)}`,
    title: `${prefix} ${String(index)}`,
    artistId: `${prefix}-künstler-${String(index % artists)}`,
    ...(fit === undefined ? {} : { fit }),
  }));
const occasionOf = (id: OccasionId) => {
  const occasion = getOccasion(id);
  if (!occasion) throw new Error(`Fest fehlt: ${id}`);
  return occasion;
};
const christmas = occasionOf('weihnachten');
const party = occasionOf('silvester');
const today = { day: '2026-12-24', mix: 0 };

describe('Mischung für ein Fest', () => {
  it('nimmt alles Passende und füllt bis zu einem Abend auf', () => {
    const { tracks, matchCount } = mixOccasion(
      christmas,
      rows('lied', 50, 10),
      rows('ruhig', 500, 80),
      today,
    );
    expect(tracks).toHaveLength(OCCASION_TRACKS);
    expect(matchCount).toBe(50);
    expect(tracks[0]?.id).toMatch(/^lied/);
    expect(tracks.filter(({ id }) => id.startsWith('lied'))).toHaveLength(50);
    expect(new Set(tracks.map(({ id }) => id)).size).toBe(OCCASION_TRACKS);
  });

  it('bleibt beim Thema, wenn es nur wenige Lieder gibt', () => {
    const fillers = rows('ruhig', 500, 80);
    expect(countOccasion(christmas, rows('lied', 4, 4), fillers)).toEqual({
      trackCount: 24,
      matchCount: 4,
    });
    expect(countOccasion(christmas, [], fillers).trackCount).toBe(0);
    // Eine Party braucht keine Liedtitel über Partys.
    expect(countOccasion(party, [], fillers).trackCount).toBe(OCCASION_TRACKS);
  });

  it('spielt bei jedem Neumischen zuerst, was noch fehlte', () => {
    const matches = rows('lied', 300, 60);
    const mixes = [0, 1, 2].map((mix) =>
      mixOccasion(christmas, matches, [], { ...today, mix }).tracks.map(
        ({ id }) => id,
      ),
    );
    expect(mixes[1]).not.toEqual(mixes[0]);
    const twice = mixes[1]?.filter((id) => mixes[0]?.includes(id)) ?? [];
    expect(twice.length).toBeLessThan(12);
    // Nach drei Mischungen war fast jedes der 300 Lieder dabei.
    expect(new Set(mixes.flat()).size).toBeGreaterThan(285);
  });

  it('streut Künstler und nimmt Notlösungen erst zuletzt', () => {
    const { tracks } = mixOccasion(
      party,
      [],
      [...rows('gut', 100, 20, 3), ...rows('naja', 200, 100, 1)],
      today,
    );
    const neighbours = tracks.filter(
      (track, index) => track.artistId === tracks[index + 1]?.artistId,
    );
    expect(neighbours.length).toBeLessThan(4);
    expect(tracks.some(({ id }) => id.startsWith('gut'))).toBe(true);
  });

  it('beurteilt den Klang wie der Server', () => {
    const rank = (
      genres: string[],
      sound: { energy: number; danceability: number } | null,
    ) => rankOccasionFiller(party, { genres, sound });
    expect(rank(['House'], { energy: 0.8, danceability: 0.8 })).toBe(3);
    expect(rank([], { energy: 0.8, danceability: 0.8 })).toBe(2);
    expect(rank([], { energy: 0.55, danceability: 0.5 })).toBe(1);
    expect(rank(['House'], { energy: 0.2, danceability: 0.8 })).toBe(0);
    expect(rank(['House'], null)).toBe(2);
    expect(rank(['Comedy'], { energy: 0.8, danceability: 0.8 })).toBe(0);
  });
});
