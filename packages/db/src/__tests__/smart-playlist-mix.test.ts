import { afterEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '../index.js';

describe('Automatische Playlist, bunt gemischt', () => {
  let db: SqliteDatabase | null = null;
  afterEach(() => {
    db?.close();
    db = null;
  });

  it('verteilt Alben, bleibt einen Tag lang gleich und ändert sich danach', () => {
    db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: '/music',
    }).id;
    repos.catalog.ingestSkeletonTracksBatch(
      Array.from({ length: 60 }, (_, index) => ({
        libraryId,
        filePath: `/music/${String(index)}.flac`,
        fileSizeBytes: 10,
        fileMtimeMs: 1,
        fileHashSha256: `hash-${String(index)}`,
        codec: 'flac' as const,
        container: 'FLAC',
        title: `Lied ${String(index)}`,
        artistName: `Band ${String(Math.floor(index / 20))}`,
        albumTitle: `Album ${String(Math.floor(index / 10))}`,
        trackNumber: (index % 10) + 1,
        discNumber: 1,
        releaseYear: null,
      })),
    );
    const open = (seed: string) =>
      repos.smartPlaylists.evaluateRules(
        'nutzer',
        {
          version: 1,
          match: 'all',
          conditions: [
            {
              field: 'recentlyAddedDays',
              operator: 'within_days',
              value: 30,
            },
          ],
          sortBy: 'mixed',
          limit: 30,
        },
        seed,
      );
    const today = open('2026-12-24');
    expect(today).toHaveLength(30);
    const sameAlbum = today.filter(
      (track, index) => track.albumId === today[index + 1]?.albumId,
    );
    expect(sameAlbum.length).toBeLessThan(3);
    const ids = (tracks: typeof today) => tracks.map(({ id }) => id);
    expect(ids(open('2026-12-24'))).toEqual(ids(today));
    expect(ids(open('2026-12-25'))).not.toEqual(ids(today));
  });
});
