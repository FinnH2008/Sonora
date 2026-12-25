import { fitsOccasion, OCCASIONS } from '@sonora/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '../index.js';

describe('Playlists für Feste', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let libraryId: string;

  beforeEach(() => {
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: '/music',
    }).id;
  });
  afterEach(() => {
    db.close();
  });

  function addTracks(rows: [title: string, artist: string, album: string][]) {
    const { tracks } = repos.catalog.ingestSkeletonTracksBatch(
      rows.map(([title, artistName, albumTitle], index) => ({
        libraryId,
        filePath: `/music/${String(index)}.flac`,
        fileSizeBytes: 10,
        fileMtimeMs: 1,
        fileHashSha256: `hash-${String(index)}`,
        codec: 'flac' as const,
        container: 'FLAC',
        title,
        artistName,
        albumTitle,
        trackNumber: index + 1,
        discNumber: 1,
        releaseYear: null,
      })),
    );
    return tracks;
  }
  const scope = { day: '2026-12-24' };
  const titles = (id: 'weihnachten' | 'silvester' | 'karneval' | 'halloween') =>
    (repos.occasions.get(id, scope)?.tracks ?? [])
      .map((track) => track.title)
      .sort();

  it('findet Weihnachtslieder an Titel und Album', () => {
    addTracks([
      ['Last Christmas', 'Wham', 'Hits'],
      ['O du fröhliche', 'Chor', 'Lieder'],
      ['Track 3', 'Chor', 'Weihnachtsalbum'],
      ['Adventure', 'Band', 'Solo'],
      ['Lied', 'Bläck Fööss', 'Solo'],
      ['Square Hammer', 'Ghost', 'Ghost Live'],
    ]);
    expect(titles('weihnachten')).toEqual([
      'Last Christmas',
      'O du fröhliche',
      'Track 3',
    ]);
    expect(titles('karneval')).toEqual(['Lied']);
    // Weder Bandname noch Albumname machen ein Lied schaurig.
    expect(titles('halloween')).toEqual([]);
    expect(repos.occasions.list({})[0]).toMatchObject({
      id: 'weihnachten',
      trackCount: 3,
      matchCount: 3,
    });
  });

  it('füllt Silvester mit Tanzmusik, aber nicht mit Weihnachtsliedern', () => {
    const tracks = addTracks([
      ['Happy New Year', 'Abba', 'Hits'],
      ['Schnell', 'DJ', 'Club'],
      ['Ruhig', 'DJ', 'Club'],
      ['Christmas Rave', 'DJ', 'Club'],
    ]);
    for (const track of tracks) {
      repos.audioFeatures.upsertFeatures({
        trackId: track.id,
        fileHashSha256: track.id,
        status: 'completed',
        energy: track.title === 'Ruhig' ? 0.2 : 0.9,
        danceability: 0.8,
        embedding: [0.6, 0.8],
      });
    }
    expect(titles('silvester')).toEqual(['Happy New Year', 'Schnell']);
  });

  it('mischt jeden Tag neu und hält sich an die Freigaben', () => {
    addTracks(
      Array.from({ length: 30 }, (_, index) => [
        `Christmas ${String(index)}`,
        `Künstler ${String(index % 7)}`,
        'Hits',
      ]),
    );
    const order = (day: string) =>
      repos.occasions.get('weihnachten', { day })?.tracks.map((t) => t.id);
    expect(order('2026-12-24')).toEqual(order('2026-12-24'));
    expect(order('2026-12-24')).not.toEqual(order('2026-12-25'));
    const first = repos.occasions.get('weihnachten', scope)?.tracks ?? [];
    expect(
      new Set(first.slice(0, 7).map((track) => track.primaryArtistId)).size,
    ).toBeGreaterThanOrEqual(5);
    expect(
      repos.occasions.get('weihnachten', { ...scope, allowedLibraryIds: [] })
        ?.tracks,
    ).toEqual([]);
  });

  function addSounds(
    ids: readonly string[],
    sound: { energy: number; acousticness?: number; danceability?: number },
  ) {
    for (const trackId of ids) {
      repos.audioFeatures.upsertFeatures({
        trackId,
        fileHashSha256: trackId,
        status: 'completed',
        embedding: [0.6, 0.8],
        ...sound,
      });
    }
  }

  it('reicht für einen Abend und bringt beim Neumischen andere Musik', () => {
    const christmas = Array.from(
      { length: 40 },
      (_, index): [string, string, string] => [
        `Christmas ${String(index)}`,
        `Sänger ${String(index % 9)}`,
        'Hits',
      ],
    );
    const others = Array.from(
      { length: 400 },
      (_, index): [string, string, string] => [
        `Lied ${String(index)}`,
        `Band ${String(index % 50)}`,
        `Album ${String(index % 50)}`,
      ],
    );
    const tracks = addTracks([...christmas, ...others]);
    const ids = tracks.map((track) => track.id);
    addSounds(ids.slice(40, 340), { energy: 0.3, acousticness: 0.8 });
    addSounds(ids.slice(340), { energy: 0.9, acousticness: 0.1 });
    const wild = new Set(ids.slice(340));

    const open = (mix: number, onlyMatches = false) => {
      const detail = repos.occasions.get('weihnachten', {
        ...scope,
        mix,
        onlyMatches,
      });
      expect(detail?.occasion.matchCount).toBe(40);
      return detail?.tracks ?? [];
    };
    const first = open(0);
    expect(first).toHaveLength(120);
    expect(first.some((track) => wild.has(track.id))).toBe(false);
    expect(repos.occasions.list({})[0]).toMatchObject({ trackCount: 120 });
    // Nach jedem dritten Titel ist wieder Weihnachten.
    const isChristmas = first.map(({ title }) => title.startsWith('Christmas'));
    for (let start = 0; start < 120; start += 6) {
      expect(isChristmas.slice(start, start + 6)).toContain(true);
    }

    const filling = (list: typeof first) =>
      list.filter(({ title }) => title.startsWith('Lied')).map(({ id }) => id);
    const heard = new Set(filling(first));
    const second = open(1);
    expect(second.map(({ id }) => id)).toEqual(open(1).map(({ id }) => id));
    expect(filling(second)).toHaveLength(80);
    expect(filling(second).filter((id) => heard.has(id))).toEqual([]);

    const pure = open(0, true);
    expect(pure).toHaveLength(40);
    expect(filling(pure)).toEqual([]);
  });

  it('nimmt jedes Lied nur einmal und nichts Gesprochenes', () => {
    addTracks([
      ['Last Christmas', 'Wham', 'Hits'],
      ['Last Christmas (Pudding Mix)', 'Wham', 'Mehr Hits'],
      ['Last Christmas - Remastered 2019', 'Wham', 'Noch mehr Hits'],
      ['Last Christmas', 'Coverband', 'Hits'],
      ['Weihnachten bei Oma, Kapitel 1', 'Erzähler', 'Geschichten'],
    ]);
    db.prepare(
      "UPDATE tracks_fts SET genre_names = 'Hörspiel' WHERE title LIKE '%Kapitel%'",
    ).run();
    const found = repos.occasions.get('weihnachten', scope)?.tracks ?? [];
    expect(found).toHaveLength(2);
    expect(repos.occasions.list({})[0]?.trackCount).toBe(2);
  });

  it('sucht mit und ohne Verbindung nach derselben Regel', () => {
    const samples = OCCASIONS.flatMap((occasion) =>
      occasion.words.map((word) => `Lied ${word} hier`),
    );
    addTracks(samples.map((title) => [title, 'Band', 'Solo']));
    for (const occasion of OCCASIONS) {
      const expected = samples.filter((title) =>
        fitsOccasion(occasion, {
          title,
          albumTitle: 'Solo',
          artistName: 'Band',
          genres: [],
        }),
      );
      const found =
        repos.occasions.get(occasion.id, { ...scope, onlyMatches: true })
          ?.tracks ?? [];
      expect(found.map((track) => track.title).sort()).toEqual(expected.sort());
    }
  });
});
