import type { AlbumToMatch } from '@sonora/db';
import { describe, expect, it } from 'vitest';
import {
  compareAlbum,
  pickRelease,
  type ReleaseDetails,
  toAlbumMatch,
} from '../album-matcher.js';

type Song = [title: string, seconds: number];

const SONGS: Song[] = [
  ['Das Licht', 251],
  ['Herzwerk', 218],
  ['So wie du warst', 233],
  ['Feuerland', 246],
  ['Ein guter Weg', 265],
];

function album(
  songs: Song[],
  extra: Partial<AlbumToMatch> = {},
  first = 1,
): AlbumToMatch {
  return {
    id: 'a',
    title: 'Lichter der Stadt',
    artistName: 'Unheilig',
    isCompilation: false,
    releaseId: null,
    releaseGroupId: null,
    tracks: songs.map(([title, seconds], index) => ({
      id: `t${String(index)}`,
      title,
      artistName: 'Unheilig',
      discNumber: 1,
      trackNumber: index + first,
      durationMs: seconds * 1000,
      recordingId: null,
    })),
    ...extra,
  };
}

function release(
  id: string,
  songs: Song[],
  extra: Partial<ReleaseDetails> = {},
): ReleaseDetails {
  return {
    id,
    title: 'Lichter der Stadt',
    artistName: 'Unheilig',
    isVariousArtists: false,
    releaseGroupId: `rg-${id}`,
    releaseYear: 2012,
    releaseType: 'album',
    isOfficial: true,
    tracks: songs.map(([title, seconds], index) => ({
      recordingId: `${id}-${String(index)}`,
      title,
      discNumber: 1,
      trackNumber: index + 1,
      lengthMs: seconds * 1000,
    })),
    ...extra,
  };
}

const longer = (songs: Song[]): Song[] =>
  songs.map(([title, seconds]) => [title, seconds + 25]);

describe('Abgleich ganzer Alben', () => {
  it('unterscheidet Studio und Konzert an der Länge', () => {
    const studio = release('studio', SONGS);
    const live = release('live', longer(SONGS), {
      title: 'Lichter der Stadt Live',
      releaseType: 'live',
    });
    expect(pickRelease(album(SONGS), [live, studio])?.release.id).toBe(
      'studio',
    );
    const recorded = album(
      longer(SONGS).map(([title, s]): Song => [`${title} (Live)`, s]),
    );
    expect(pickRelease(recorded, [studio, live])?.release.id).toBe('live');
  });

  it('verzeiht Schreibweisen und findet Nummern zu Dateinamen', () => {
    const messy = album([
      ['01 - Das Licht', 251],
      ['02_Herzwerk', 219],
      ['So Wie Du Warst (feat. Gast)', 232],
      ['feuerland', 246],
      ['Ein guter Weg', 266],
    ]);
    for (const track of messy.tracks) track.trackNumber = null;
    const best = pickRelease(messy, [release('studio', SONGS)]);
    expect(best).not.toBeNull();
    if (!best) return;
    const match = toAlbumMatch(messy, best);
    const numbers = new Map(match.tracks.map((t) => [t.id, t.trackNumber]));
    expect(messy.tracks.map((t) => numbers.get(t.id))).toEqual([1, 2, 3, 4, 5]);
    const titles = new Map(match.tracks.map((t) => [t.id, t.title]));
    expect(messy.tracks.map((t) => titles.get(t.id))).toEqual([
      'Das Licht',
      'Herzwerk',
      null,
      null,
      null,
    ]);
  });

  it('lässt Zahlen am Anfang eines Titels stehen', () => {
    const songs: Song[] = [
      ['99 Luftballons', 232],
      ['Nur geträumt', 240],
    ];
    const local = album(songs, { title: 'Nena', artistName: 'Nena' });
    const best = pickRelease(local, [
      release('nena', songs, { title: 'Nena', artistName: 'Nena' }),
    ]);
    expect(
      best && toAlbumMatch(local, best).tracks.map((t) => t.title),
    ).toEqual([null, null]);
  });

  it('nimmt nichts, was nur ähnlich heißt', () => {
    const other: Song[] = [
      ['Neuland', 200],
      ['Vergessen', 180],
      ['Winter', 210],
      ['Glas', 190],
      ['Sand', 230],
    ];
    expect(pickRelease(album(SONGS), [release('x', other)])).toBeNull();
    expect(
      pickRelease(album(SONGS), [
        release('cover', SONGS, { artistName: 'Coverband Nord' }),
      ]),
    ).toBeNull();
    expect(
      pickRelease(album(SONGS), [release('hits', SONGS, { title: 'Best Of' })]),
    ).toBeNull();
    // Ein Remix ist nicht das Original.
    const remixed = album(
      SONGS.map(([title, s]): Song => [`${title} (Club Remix)`, s]),
    );
    expect(pickRelease(remixed, [release('studio', SONGS)])).toBeNull();
  });

  it('entscheidet nicht zwischen zwei gleich guten Alben', () => {
    const twins = [release('a', SONGS), release('b', SONGS)];
    expect(pickRelease(album(SONGS), twins)).toBeNull();
    const pressings = twins.map((item) => ({ ...item, releaseGroupId: 'rg' }));
    expect(pickRelease(album(SONGS), pressings)).not.toBeNull();
  });

  it('erkennt ein halbes Album, aber keinen einzelnen Zufallstreffer', () => {
    const half = album(SONGS.slice(3), {}, 4);
    expect(compareAlbum(half, release('studio', SONGS))).toMatchObject({
      isMatch: true,
      missing: 3,
    });
    const single = (title: string) =>
      pickRelease(album([['Feuerland', 246]], { title }, 4), [
        release('studio', SONGS),
      ]);
    expect(single('Lichter der Stadt')).not.toBeNull();
    expect(single('Lichter')).toBeNull();
  });
});
