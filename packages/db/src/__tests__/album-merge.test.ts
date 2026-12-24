import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '../index.js';

const id = (digit: number) =>
  `${String(digit).repeat(8)}-1111-4111-8111-111111111111`;

interface Song {
  title: string;
  no: number | null;
  folder?: string;
  release?: string;
  group?: string;
  album?: string;
  albumArtist?: string;
  year?: number;
}

describe('Zerfallene Alben', () => {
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

  function add(song: Song) {
    const folder = song.folder ?? 'Unheilig/Lichter der Stadt';
    return repos.catalog.ingestScannedTrack({
      mainArtists: [{ name: 'Unheilig' }],
      albumArtist: { name: song.albumArtist ?? 'Unheilig' },
      album: {
        title: song.album ?? 'Lichter der Stadt',
        releaseYear: song.year ?? 2012,
        mbid: song.release ?? null,
        mbReleaseGroupId: song.group ?? null,
      },
      track: {
        libraryId,
        title: song.title,
        trackNumber: song.no,
        discNumber: 1,
        durationMs: 1000,
        filePath: `${folder}/${song.release ?? 'x'}-${song.title}.flac`,
        fileSizeBytes: 10,
        fileMtimeMs: 1,
        fileHashSha256: `${folder}-${song.title}-${song.release ?? ''}`,
        codec: 'flac',
        container: 'FLAC',
      },
    });
  }
  const albums = () =>
    repos.catalog
      .listAlbums()
      .map((album) => repos.catalog.listTracksForAlbum(album.id).length)
      .sort();

  it('fügt Titel mit verschiedenen Kennungen aus einem Ordner zusammen', () => {
    add({ title: 'Eins', no: 1, release: id(1), group: id(8) });
    add({ title: 'Zwei', no: 2, release: id(1), group: id(8) });
    const stray = add({ title: 'Drei', no: 3, release: id(2), group: id(9) });
    expect(albums()).toEqual([1, 2]);
    const userId = repos.users.createUser({
      username: 'admin',
      roleName: 'admin',
      passwordHash: 'x',
    }).id;
    repos.favorites.star({
      userId,
      entityType: 'album',
      targetId: stray.albumId ?? '',
    });

    expect(repos.catalog.mergeSplitAlbums()).toBe(1);
    expect(albums()).toEqual([3]);
    const [album] = repos.catalog.listAlbums();
    expect(db.prepare('SELECT album_id FROM favorites').pluck().all()).toEqual([
      album?.id,
    ]);
    expect(repos.catalog.mergeSplitAlbums()).toBe(0);
  });

  it('erkennt Schreibweisen und Gastkünstler im selben Ordner', () => {
    add({ title: 'Eins', no: 1, album: 'Unter Dampf - Ohne Strom' });
    add({ title: 'Zwei', no: 2, album: 'Unter Dampf – Ohne Strom' });
    add({
      title: 'Drei',
      no: 3,
      album: 'Unter Dampf - Ohne Strom',
      albumArtist: 'Unheilig feat. Gast',
    });
    expect(albums()).toEqual([1, 1, 1]);
    expect(repos.catalog.mergeSplitAlbums()).toBe(2);
    expect(albums()).toEqual([3]);
    const [album] = repos.catalog.listAlbums();
    const found = db
      .prepare('SELECT DISTINCT album_title FROM tracks_fts')
      .pluck()
      .all();
    expect(found).toEqual([album?.title]);
  });

  it('fügt auch Teile aus verschiedenen Ordnern zusammen', () => {
    add({ title: 'Eins', no: 1, folder: 'A', release: id(1), group: id(8) });
    add({ title: 'Zwei', no: 2, folder: 'B', release: id(2), group: id(8) });
    expect(repos.catalog.mergeSplitAlbums()).toBe(1);
  });

  it('lässt zwei Ausgaben und zwei Alben gleichen Namens getrennt', () => {
    for (const [folder, release] of [
      ['CD', id(1)],
      ['Deluxe', id(2)],
    ] as const) {
      add({ title: 'Eins', no: 1, folder, release, group: id(8) });
      add({ title: 'Zwei', no: 2, folder, release, group: id(8) });
    }
    const weezer = { album: 'Weezer', folder: 'Weezer' };
    add({ ...weezer, title: 'Blau', no: 1, release: id(3), group: id(6) });
    add({ ...weezer, title: 'Grün', no: 1, release: id(4), group: id(7) });
    const hits = { album: 'Greatest Hits', folder: 'Hits' };
    add({ ...hits, title: 'Lied A', no: 1, albumArtist: 'Queen' });
    add({ ...hits, title: 'Lied B', no: 2, albumArtist: 'Abba' });
    expect(repos.catalog.mergeSplitAlbums()).toBe(0);
  });

  const sampler = (count: number, folder = 'Sampler/Bravo Hits') =>
    Array.from({ length: count }, (_, index) => ({
      title: `Lied ${String(index + 1)}`,
      no: index + 1,
      folder,
      album: 'Bravo Hits',
      albumArtist: `Künstler ${String(index + 1)}`,
    }));

  it('erkennt einen Sampler ohne Kennzeichnung', () => {
    for (const song of sampler(5)) add(song);
    expect(repos.catalog.mergeSplitAlbums()).toBe(4);
    const [album] = repos.catalog.listAlbums();
    expect(album).toMatchObject({
      title: 'Bravo Hits',
      isCompilation: true,
      releaseType: 'compilation',
    });
    expect(repos.catalog.getAlbumArtists(album?.id ?? '')).toMatchObject([
      { artistName: 'Various Artists' },
    ]);
    // Wird ein Titel neu gelesen, findet er wieder in den Sampler.
    add({ ...sampler(6)[5], title: 'Neu', no: 6 } as Song);
    expect(repos.catalog.mergeSplitAlbums()).toBe(1);
    expect(albums()).toEqual([6]);
  });

  it('macht aus einem bunten Ordner keinen Sampler', () => {
    const mixed = { album: 'Greatest Hits', folder: 'Downloads' };
    add({ ...mixed, title: 'A', no: 1, albumArtist: 'Queen' });
    add({ ...mixed, title: 'B', no: 2, albumArtist: 'Abba' });
    add({ ...mixed, title: 'C', no: 3, albumArtist: 'Toto' });
    add({ folder: 'Downloads', title: 'D', no: 4, album: 'Anderes' });
    expect(repos.catalog.mergeSplitAlbums()).toBe(0);
    // Sammelbecken sind kein Album.
    for (const song of sampler(4, 'Lose')) {
      add({ ...song, album: '[standalone recordings]' });
    }
    expect(repos.catalog.mergeSplitAlbums()).toBe(0);
  });

  it('gibt Duette dem Künstler, dem das Album gehört', () => {
    const album = { album: 'Duette', folder: 'Duette' };
    add({ ...album, title: 'A', no: 1, albumArtist: 'Anna' });
    add({ ...album, title: 'B', no: 2, albumArtist: 'Anna' });
    add({ ...album, title: 'C', no: 3, albumArtist: 'Anna & Ben' });
    expect(repos.catalog.mergeSplitAlbums()).toBe(1);
    const [only] = repos.catalog.listAlbums();
    expect(only?.isCompilation).toBe(false);
    expect(repos.catalog.getAlbumArtists(only?.id ?? '')).toMatchObject([
      { artistName: 'Anna' },
    ]);
  });
});
