import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assignArtistIds,
  extractMusicBrainzIds,
  readEmbeddedIds,
} from '../embedded-ids.js';
import { createOnlineMetadataClient, scanLibrary } from '../index.js';

const id = (n: number) =>
  `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ALBUM, GROUP, RECORDING, TRACK, ARTIST_A, ARTIST_B] = [
  id(1),
  id(2),
  id(3),
  id(4),
  id(5),
  id(6),
] as const;

describe('Eingebettete MusicBrainz-IDs', () => {
  let dir = '';
  let db: SqliteDatabase;
  let repos: SonoraRepositories;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-ids-'));
    fs.mkdirSync(path.join(dir, 'music'));
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Erzeugt Stille mit ffmpeg, also echte FLAC- und MP3-Dateien. */
  async function readFile(name: string, tags: Record<string, string>) {
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono'],
      ...['-t', '0.3'],
      ...Object.entries(tags).flatMap(([key, value]) => [
        '-metadata',
        `${key}=${value}`,
      ]),
      path.join(dir, 'music', name),
    ]);
    const library = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: path.join(dir, 'music'),
    });
    await scanLibrary(repos, library.id, {
      coverCacheDir: path.join(dir, 'covers'),
      enrichInline: true,
    });
    const track = repos.catalog.listActiveTracks()[0];
    if (!track?.albumId) throw new Error('Titel fehlt');
    return {
      track,
      album: repos.catalog.getAlbumById(track.albumId),
      artists: repos.catalog
        .getTrackArtists(track.id)
        .map((credit) => repos.catalog.getArtistById(credit.artistId)),
    };
  }

  it('übernimmt sie aus FLAC, auch mehrere Künstler in einem Feld', async () => {
    const { track, album, artists } = await readFile('a.flac', {
      TITLE: 'Zusammen',
      ARTIST: 'Anna; Ben',
      ALBUM: 'Duette',
      MUSICBRAINZ_TRACKID: RECORDING,
      MUSICBRAINZ_RELEASETRACKID: TRACK,
      MUSICBRAINZ_ALBUMID: `https://musicbrainz.org/release/${ALBUM.toUpperCase()}`,
      MUSICBRAINZ_RELEASEGROUPID: GROUP,
      MUSICBRAINZ_ARTISTID: `${ARTIST_A}; ${ARTIST_B}`,
      BARCODE: '0602435 123456',
    });
    expect(track.mbid).toBe(RECORDING);
    expect(track.mbReleaseTrackId).toBe(TRACK);
    expect(album).toMatchObject({ mbid: ALBUM, mbReleaseGroupId: GROUP });
    expect(artists.map((artist) => [artist.name, artist.mbid])).toEqual([
      ['Anna', ARTIST_A],
      ['Ben', ARTIST_B],
    ]);
  });

  it('erkennt in MP3 auch die Schreibweise anderer Programme', async () => {
    const { track, album } = await readFile('a.mp3', {
      title: 'Allein',
      artist: 'Anna',
      album: 'Solo',
      MUSICBRAINZ_TRACKID: RECORDING,
      MUSICBRAINZ_ALBUMID: ALBUM,
    });
    expect(track.mbid).toBe(RECORDING);
    expect(album.mbid).toBe(ALBUM);
  });

  it('nimmt nichts an, was keine ID ist', () => {
    expect(extractMusicBrainzIds('mbid-123')).toEqual([]);
    const ids = readEmbeddedIds({
      common: {
        track: { no: null, of: null },
        disk: { no: null, of: null },
        movementIndex: { no: null, of: null },
        musicbrainz_albumid: 'unbekannt',
        barcode: 'keiner',
        isrc: ['DE-A12-34-56789'],
      },
      native: {},
    });
    expect(ids).toMatchObject({
      releaseId: null,
      barcode: null,
      isrc: 'DEA123456789',
    });
  });

  it('gibt einem gemeinsamen Namen keine einzelne ID', () => {
    expect(assignArtistIds(['A & B'], [ARTIST_A, ARTIST_B])).toEqual([null]);
    expect(assignArtistIds(['A', 'B'], [ARTIST_A])).toEqual([ARTIST_A, null]);
  });

  it('räumt früher falsch gespeicherte IDs auf', () => {
    const old = createDatabase(':memory:');
    runMigrations(old);
    const oldRepos = createRepositories(old);
    const artist = oldRepos.catalog.upsertArtist({
      name: 'Anna',
      mbid: `${ARTIST_A}; ${ARTIST_B}`,
    });
    const other = oldRepos.catalog.upsertArtist({
      name: 'Ben',
      mbid: ARTIST_B,
    });
    old.exec(
      fs.readFileSync(
        new URL(
          '../../../db/migrations/020_clean_musicbrainz_ids.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    expect(oldRepos.catalog.getArtistById(artist.id).mbid).toBeNull();
    expect(oldRepos.catalog.getArtistById(other.id).mbid).toBe(ARTIST_B);
    // Die richtige ID landet beim selben Künstler.
    expect(
      oldRepos.catalog.upsertArtist({ name: 'Anna', mbid: ARTIST_A }).id,
    ).toBe(artist.id);
    old.close();
  });

  describe('Online-Suche', () => {
    function clientWith(answers: Record<string, unknown>) {
      const asked: string[] = [];
      const client = createOnlineMetadataClient({
        minIntervalMs: 0,
        fetchImpl: (input) => {
          const url = decodeURIComponent(
            input instanceof Request ? input.url : String(input),
          );
          asked.push(url);
          const key = Object.keys(answers).find((part) => url.includes(part));
          return Promise.resolve(
            key
              ? Response.json(answers[key])
              : new Response(null, { status: 404 }),
          );
        },
      });
      return { asked, client };
    }
    const base = { artistName: 'Anna', albumTitle: 'Solo', needCover: false };

    it('fragt mit der Aufnahme direkt nach und nimmt das passende Album', async () => {
      const { asked, client } = clientWith({
        [`/recording/${RECORDING}`]: {
          releases: [
            { id: id(8), title: 'Bravo Hits', date: '1999' },
            { id: ALBUM, title: 'Solo', date: '2011-02-01' },
          ],
        },
      });
      const result = await client.lookupReleaseMetadata({
        ...base,
        recordingMbid: RECORDING,
      });
      expect(result).toMatchObject({ albumMbid: ALBUM, releaseYear: 2011 });
      expect(asked).toHaveLength(1);
    });

    it('kennt auch Albumgruppe und Strichcode', async () => {
      const release = { id: ALBUM, title: 'Solo', date: '2011' };
      for (const [extra, part] of [
        [{ existingReleaseGroupId: GROUP }, `release-group=${GROUP}`],
        [{ barcode: '0602435123456' }, 'barcode:0602435123456'],
      ] as const) {
        const { asked, client } = clientWith({
          [part]: { releases: [release] },
        });
        const result = await client.lookupReleaseMetadata({
          ...base,
          ...extra,
        });
        expect(result?.albumMbid).toBe(ALBUM);
        expect(asked).toHaveLength(1);
      }
    });

    it('sucht nach Namen, wenn die ID ins Leere führt', async () => {
      const { asked, client } = clientWith({
        'query=release:': { releases: [{ id: id(9), title: 'Solo' }] },
      });
      const result = await client.lookupReleaseMetadata({
        ...base,
        existingAlbumMbid: ALBUM,
      });
      expect(asked).toHaveLength(2);
      expect(result?.albumMbid).toBe(id(9));
    });
  });
});
