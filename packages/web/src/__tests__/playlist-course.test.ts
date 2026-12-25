import type { Track, TrackAudioFeatures } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  buildCourse,
  buildSkyline,
  clockTicks,
  describeTempo,
  emberColor,
  type FeatureMap,
  findTransitions,
  groupArtists,
  groupDecades,
  keySpot,
  linePath,
  pickRoofs,
  stopAt,
  tempoLines,
  trendOf,
} from '../features/playlists/course/course-model.js';

const track = (id: string, durationMs = 180_000, artist = 'a'): Track =>
  ({
    id,
    title: id,
    durationMs,
    albumId: `album-${id}`,
    coverArtPath: 'cover.jpg',
    primaryArtistId: artist,
    artistName: `Band ${artist}`,
  }) as Track;
const features = (
  id: string,
  bpm: number,
  extra: Partial<TrackAudioFeatures> = {},
): TrackAudioFeatures =>
  ({
    trackId: id,
    status: 'completed',
    bpm,
    energy: 0.5,
    valence: 0.5,
    musicalKey: 'A',
    musicalScale: 'minor',
    ...extra,
  }) as TrackAudioFeatures;
const courseOf = (bpms: (number | null)[]) => {
  const tracks = bpms.map((_, index) => track(String(index)));
  const map: Record<string, TrackAudioFeatures> = {};
  bpms.forEach((bpm, index) => {
    if (bpm !== null) map[String(index)] = features(String(index), bpm);
  });
  return buildCourse(tracks, map);
};

describe('Verlauf einer Playlist', () => {
  it('reiht die Titel nach ihrer Dauer auf und schätzt fehlende Längen', () => {
    const course = buildCourse(
      [track('a', 100_000), track('b', 0), track('c', 300_000)],
      {
        a: features('a', 120.4),
        b: { ...features('b', 90), status: 'failed' },
      },
    );
    expect(course.stops.map((stop) => stop.startMs)).toEqual([
      0, 100_000, 310_000,
    ]);
    expect(course.totalMs).toBe(610_000);
    expect(course.analyzedCount).toBe(1);
    expect(course.stops[0]).toMatchObject({ bpm: 120, keyName: 'A-Moll' });
    expect(course.stops[1]?.bpm).toBeNull();
    expect(stopAt(course, 0)).toBe(0);
    expect(stopAt(course, 0.3)).toBe(1);
    expect(stopAt(course, 1)).toBe(2);
  });

  it('zeigt schnellere Titel höher, ohne kleine Unterschiede aufzublasen', () => {
    const wide = buildSkyline(courseOf([80, 120, 160]).stops, 'tempo');
    expect(wide?.heights).toEqual([0, 0.5, 1]);
    const flat = buildSkyline(courseOf([120, 124, null]).stops, 'tempo');
    const [first, second, missing] = flat?.heights ?? [];
    expect((second ?? 0) - (first ?? 0)).toBeCloseTo(0.08);
    expect(missing).toBeNull();
    expect(buildSkyline(courseOf([120, null]).stops, 'tempo')).toBeNull();
  });

  it('glättet lange Listen und überbrückt Lücken', () => {
    expect(trendOf([0.2, null, 0.8])).toEqual([0.2, 0.2, 0.8]);
    const zigzag = Array.from({ length: 100 }, (_, i) => i % 2);
    const trend = trendOf(zigzag).slice(10, 90);
    expect(Math.max(...trend) - Math.min(...trend)).toBeLessThan(0.1);
  });

  it('zeichnet eine Linie mit gleich vielen Punkten wie Titel', () => {
    const line = linePath([
      { x: 0, y: 10 },
      { x: 50, y: 20 },
      { x: 100, y: 5 },
    ]);
    expect(line.startsWith('M0.00 10.00 C25.00 10.00')).toBe(true);
    expect(line.match(/C/g)).toHaveLength(2);
    expect(linePath([])).toBe('');
  });

  it('wählt glatte Hilfslinien und Uhrzeiten', () => {
    expect(tempoLines({ heights: [], low: 76, high: 157 })).toEqual([80, 120]);
    const start = new Date(2026, 11, 31, 20, 10);
    const ticks = clockTicks(start, 4 * 3_600_000);
    expect(ticks.map(({ label }) => label)).toEqual([
      '21:00',
      '22:00',
      '23:00',
    ]);
    expect(clockTicks(start, 60_000 * 9).length).toBeLessThan(3);
  });

  it('färbt mit steigender Höhe heller', () => {
    expect(emberColor(0)).toBe('rgb(92 52 104)');
    expect(emberColor(1)).toBe('rgb(255 205 122)');
    expect(emberColor(7)).toBe(emberColor(1));
  });

  it('beschreibt, wohin die Playlist führt', () => {
    const say = (bpms: number[]) => describeTempo(courseOf(bpms).stops);
    expect(say([120, 124, 122, 121, 123, 125])).toContain('gleichmäßig');
    expect(say([80, 85, 90, 110, 115, 120, 140, 150, 155])).toContain(
      'schneller',
    );
    expect(say([155, 150, 140, 120, 115, 110, 90, 85, 80])).toContain('Ruhe');
    expect(say([90, 92, 95, 140, 150, 145, 95, 90, 92])).toContain('Mitte');
    expect(say([90, 150, 95, 148, 92, 151, 94, 149, 91])).toContain('Wechselt');
    expect(say([90])).toBe('');
  });

  it('stellt Cover mit Abstand auf die höchsten Dächer', () => {
    const course = courseOf([90, 160, 95, 100, 150, 92, 98, 140, 91]);
    const heights = buildSkyline(course.stops, 'tempo')?.heights ?? [];
    expect(pickRoofs(course, heights, 3)).toEqual([1, 4, 7]);
  });
});

describe('Einblicke in eine Playlist', () => {
  it('erkennt Übergänge, die wie gemischt klingen', () => {
    const tracks = ['a', 'b', 'c', 'd'].map((id) => track(id));
    const map: FeatureMap = {
      a: features('a', 120),
      b: features('b', 122, { musicalKey: 'E' }),
      c: features('c', 170, { musicalKey: 'D#' }),
    };
    expect(findTransitions(tracks, map)).toEqual([
      { from: 0, to: 1, isSmooth: true },
      { from: 1, to: 2, isSmooth: false },
    ]);
  });

  it('legt Dur außen und Moll innen auf den Quintenzirkel', () => {
    const radius = (scale: 'major' | 'minor') => {
      const spot = keySpot(features('a', 120, { musicalScale: scale }));
      return Math.hypot(spot?.x ?? 0, spot?.y ?? 0);
    };
    expect(radius('major')).toBeGreaterThan(radius('minor'));
    expect(keySpot(undefined)).toBeNull();
  });

  it('sortiert nach Jahrzehnten und nach Häufigkeit der Künstler', () => {
    const tracks = [
      track('a', 1, 'x'),
      track('b', 1, 'y'),
      track('c', 1, 'y'),
      track('d', 1, 'z'),
    ];
    const decades = groupDecades(tracks, { a: 2004, b: 1987, c: 1981 });
    expect(
      decades.map((g) => [g.label, g.shortLabel, g.tracks.length]),
    ).toEqual([
      ['80er', '80er', 2],
      ['2000er', '00er', 1],
    ]);
    const artists = groupArtists(tracks);
    expect(artists[0]).toMatchObject({ key: 'y', label: 'Band y' });
    expect(artists).toHaveLength(3);
  });
});
