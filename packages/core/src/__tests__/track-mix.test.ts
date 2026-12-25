import { describe, expect, it } from 'vitest';
import {
  shuffleBySeed,
  spreadOut,
  takeTurns,
  uniqueSongs,
} from '../track-mix.js';

interface Song {
  id: string;
  title: string;
  artistId: string | null;
  album: string;
}
const album = (artistId: string, name: string, count: number): Song[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `${artistId}/${name}/${String(index + 1)}`,
    title: `${name} ${String(index + 1)}`,
    artistId,
    album: `${artistId}/${name}`,
  }));
const artistOf = (song: Song) => song.artistId;
const albumOf = (song: Song) => song.album;
const repeats = (songs: Song[], keyOf: (song: Song) => string | null) =>
  songs.filter(
    (song, index) =>
      index > 0 && keyOf(song) === keyOf(songs[index - 1] ?? song),
  ).length;

describe('Titel durchmischen', () => {
  it('trennt Künstler und Alben, die am Stück ankommen', () => {
    const list = [
      ...album('miw', 'Reincarnate', 6),
      ...album('starset', 'Vessels', 10),
      ...album('miw', 'Disguise', 5),
    ];
    const mixed = spreadOut(list, artistOf, albumOf);
    expect([...mixed].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...list].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(repeats(mixed, artistOf)).toBeLessThanOrEqual(1);
    const miw = mixed.filter((song) => song.artistId === 'miw');
    expect(repeats(miw, albumOf)).toBeLessThanOrEqual(1);
  });

  it('mischt auch die Alben eines einzigen Künstlers', () => {
    const mixed = spreadOut(
      [
        ...album('miw', 'A', 8),
        ...album('miw', 'B', 8),
        ...album('miw', 'C', 8),
      ],
      artistOf,
      albumOf,
    );
    expect(mixed).toHaveLength(24);
    expect(repeats(mixed, albumOf)).toBe(0);
  });

  it('verteilt auch, was erst ganz am Ende steht', () => {
    const others = Array.from({ length: 13 }, (_, index) =>
      album(`band-${String(index)}`, 'x', 1),
    ).flat();
    const mixed = spreadOut(
      [...others, ...album('miw', 'A', 4), ...album('miw', 'B', 3)],
      artistOf,
      albumOf,
    );
    expect(repeats(mixed, artistOf)).toBe(0);
    expect(new Set(mixed.map(({ id }) => id)).size).toBe(20);
    // In jedem Viertel kommt der genannte Künstler vor, nicht nur hinten.
    for (let from = 0; from < 20; from += 5) {
      const part = mixed.slice(from, from + 5);
      expect(part.some((song) => song.artistId === 'miw')).toBe(true);
    }
    expect(mixed.filter((song) => song.artistId !== 'miw')).toEqual(others);
  });

  it('lässt eine schon bunte Reihenfolge in Ruhe', () => {
    const list = ['a', 'b', 'c', 'd', 'e'].flatMap((id) => album(id, 'x', 1));
    expect(spreadOut(list, artistOf, albumOf)).toEqual(list);
    const unknown = list.map((song) => ({ ...song, artistId: null }));
    expect(spreadOut(unknown, artistOf)).toEqual(unknown);
  });

  it('nimmt reihum von jedem Künstler und jedem Album', () => {
    const picked = takeTurns(
      [...album('miw', 'A', 9), ...album('miw', 'B', 9), ...album('x', 'C', 9)],
      6,
      artistOf,
      albumOf,
    );
    expect(picked.map(({ id }) => id)).toEqual([
      'miw/A/1',
      'x/C/1',
      'miw/B/1',
      'x/C/2',
      'miw/A/2',
      'x/C/3',
    ]);
  });

  it('erkennt dasselbe Lied in mehreren Fassungen', () => {
    const titles = [
      'Voices',
      'Voices (Acoustic)',
      'Voices - Live in Berlin',
      'Voices of Fire',
      '(Untitled)',
      '(Intro)',
    ];
    const songs = titles.map((title) => ({ title, artistId: 'miw' }));
    expect(
      uniqueSongs(songs, (song) => song).map(({ title }) => title),
    ).toEqual(['Voices', 'Voices of Fire', '(Untitled)', '(Intro)']);
  });

  it('würfelt mit demselben Schlüssel gleich', () => {
    const list = album('miw', 'A', 20);
    expect(shuffleBySeed(list, 'x')).toEqual(shuffleBySeed(list, 'x'));
    expect(shuffleBySeed(list, 'x')).not.toEqual(shuffleBySeed(list, 'y'));
  });
});
