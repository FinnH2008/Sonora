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
  BackgroundEnrichmentManager,
  scanLibrary,
  type SyntheticAudioFixtureOptions,
  writeSyntheticAudioFile,
} from '../index.js';

const RELEASE = '11111111-1111-4111-8111-111111111111';
const GROUP = '22222222-2222-4222-8222-222222222222';
const recording = (index: number) =>
  `33333333-3333-4333-8333-${String(index).padStart(12, '0')}`;
const TITLES = ['Das Licht', 'Herzwerk', 'Feuerland', 'Ein guter Weg'];

describe('Alles neu taggen', () => {
  let dir = '';
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let manager: BackgroundEnrichmentManager;
  let asked: string[] = [];
  let isDown = false;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-retag-'));
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    asked = [];
    isDown = false;
    manager = new BackgroundEnrichmentManager({
      db,
      coverCacheDir: path.join(dir, 'covers'),
      onlineLookupMinIntervalMs: 0,
      onlineLookupFetch: (input) => {
        const url = decodeURIComponent(
          input instanceof Request ? input.url : String(input),
        );
        asked.push(url);
        if (isDown) return Promise.reject(new TypeError('fetch failed'));
        const group = {
          id: GROUP,
          'primary-type': 'Album',
          'secondary-types': ['Live'],
          'first-release-date': '2012-03-16',
        };
        if (url.includes(`/release/${RELEASE}`)) {
          return Promise.resolve(
            Response.json({
              id: RELEASE,
              title: 'Lichter der Stadt',
              status: 'Official',
              'artist-credit': [{ name: 'Unheilig', artist: { id: 'x' } }],
              'release-group': group,
              media: [
                {
                  position: 1,
                  tracks: TITLES.map((title, index) => ({
                    position: index + 1,
                    title,
                    length: 200,
                    recording: { id: recording(index + 1), title },
                  })),
                },
              ],
            }),
          );
        }
        return Promise.resolve(
          Response.json({
            releases: url.includes('Lichter')
              ? [
                  {
                    id: RELEASE,
                    title: 'Lichter der Stadt',
                    score: 100,
                    'track-count': 4,
                    'release-group': group,
                  },
                ]
              : [],
          }),
        );
      },
    });
  });

  afterEach(async () => {
    await manager.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function write(file: string, tags: Partial<SyntheticAudioFixtureOptions>) {
    writeSyntheticAudioFile(path.join(dir, 'music', file), {
      title: 'Titel',
      artists: ['Unheilig'],
      album: 'Lichter der Stadt',
      durationMs: 200,
      ...tags,
    });
  }

  async function retag(): Promise<void> {
    manager.retag();
    await manager.waitForIdle();
    await manager.matchAlbums();
  }

  it('bestätigt ein Album, ordnet die Titel und behält Favoriten', async () => {
    TITLES.forEach((title, index) => {
      write(`Unheilig/${String(index)}.wav`, { title });
    });
    const libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: path.join(dir, 'music'),
    }).id;
    await scanLibrary(repos, libraryId, {
      coverCacheDir: path.join(dir, 'covers'),
    });
    const [before] = repos.catalog.listAlbums();
    expect(before?.releaseType).toBe('album');
    await manager.matchAlbums();
    // Ohne die Einstellung fragt Sonora von selbst niemanden.
    expect(asked).toEqual([]);

    await retag();
    const [album, ...rest] = repos.catalog.listAlbums();
    expect(rest).toEqual([]);
    expect(album).toMatchObject({
      id: before?.id,
      releaseType: 'live',
      releaseYear: 2012,
      mbid: RELEASE,
    });
    expect(
      repos.catalog
        .listTracksForAlbum(album?.id ?? '')
        .map((track) => [track.trackNumber, track.title, track.mbid]),
    ).toEqual(
      TITLES.map((title, index) => [index + 1, title, recording(index + 1)]),
    );
    expect(manager.getStatus().albums).toEqual({
      matched: 1,
      total: 1,
      problem: null,
    });

    // Was verglichen ist, wird nicht noch einmal gefragt.
    repos.settings.setSetting('metadata.lookup_enabled', true);
    asked = [];
    await manager.matchAlbums();
    expect(asked).toEqual([]);
  });

  it('hält Sampler beim zweiten Durchgang zusammen', async () => {
    for (let index = 1; index <= 5; index += 1) {
      write(`Hits/${String(index)}.wav`, {
        title: `Lied ${String(index)}`,
        artists: [`Künstler ${String(index)}`],
        album: 'Sommerhits',
        trackNumber: index,
      });
    }
    const libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: path.join(dir, 'music'),
    }).id;
    await scanLibrary(repos, libraryId, {
      coverCacheDir: path.join(dir, 'covers'),
    });
    const [before] = repos.catalog.listAlbums();
    expect(before).toMatchObject({ title: 'Sommerhits', isCompilation: true });
    await retag();
    expect(repos.catalog.listAlbums()).toMatchObject([
      { id: before?.id, isCompilation: true, releaseType: 'compilation' },
    ]);
  });

  it('bricht ab, wenn MusicBrainz ausfällt, und macht später weiter', async () => {
    TITLES.forEach((title, index) => {
      write(`Unheilig/${String(index)}.wav`, { title });
    });
    const libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: path.join(dir, 'music'),
    }).id;
    await scanLibrary(repos, libraryId, {
      coverCacheDir: path.join(dir, 'covers'),
    });
    isDown = true;
    await retag();
    expect(manager.getStatus().albums).toMatchObject({
      matched: 0,
      problem: expect.stringContaining(
        'MusicBrainz ist gerade nicht erreichbar',
      ) as string,
    });
    expect(repos.albumMatches.countOpenAlbums()).toBe(1);
    isDown = false;
    repos.settings.setSetting('metadata.lookup_enabled', true);
    await manager.matchAlbums();
    expect(manager.getStatus().albums).toMatchObject({
      matched: 1,
      problem: null,
    });
  });
});
