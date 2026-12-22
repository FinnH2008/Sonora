import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  refreshQueryStatistics,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '../index.js';
import { createEmbeddingCache } from '../repositories/embedding-cache.js';

describe('queries tuned for large libraries', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let userId: string;

  beforeEach(() => {
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    userId = repos.users.createUser({
      username: 'hoerer',
      passwordHash: 'hash',
      roleName: 'user',
    }).id;
  });

  afterEach(() => {
    db.close();
  });

  function addLibrary(name: string): string {
    return repos.libraries.createLibrary({ name, rootPath: `/music/${name}` })
      .id;
  }

  function addTrack(
    libraryId: string,
    title: string,
    options: { artist?: string; genre?: string; embedding?: number[] } = {},
  ): string {
    const artist = { name: options.artist ?? 'Studio Band' };
    const track = repos.catalog.ingestScannedTrack({
      mainArtists: [artist],
      albumArtist: artist,
      album: { title: `Album ${title}`, releaseYear: 1994 },
      genres: [options.genre ?? 'Jazz'],
      track: {
        libraryId,
        title,
        durationMs: 200_000,
        filePath: `/music/${title}.flac`,
        fileSizeBytes: 1,
        fileMtimeMs: 1,
        fileHashSha256: `hash-${title}`,
        codec: 'flac',
        container: 'flac',
      },
    });
    if (options.embedding) {
      repos.audioFeatures.upsertFeatures({
        trackId: track.id,
        fileHashSha256: `hash-${title}`,
        embedding: options.embedding,
      });
    }
    return track.id;
  }

  let playNumber = 0;
  function addPlay(trackId: string, playedAt: string, positionMs: number) {
    playNumber += 1;
    db.prepare(
      `INSERT INTO play_history (id, user_id, track_id, played_at, completed, position_ms)
       VALUES (?, ?, ?, ?, 1, ?)`,
    ).run(`play-${String(playNumber)}`, userId, trackId, playedAt, positionMs);
  }

  it('sums up plays per track, artist, genre and year without hidden tracks', () => {
    const lib = addLibrary('offen');
    const hidden = addLibrary('versteckt');
    const often = addTrack(lib, 'Oft');
    const rare = addTrack(lib, 'Selten', { artist: 'Andere', genre: 'Rock' });
    const removed = addTrack(lib, 'Entfernt');
    const disabled = addTrack(hidden, 'Versteckt');

    addPlay(often, '2025-03-01T08:15:00.000Z', 60_000);
    // Without a stored position the whole track counts.
    addPlay(often, '2025-03-01T08:45:00.000Z', 0);
    addPlay(often, '2024-12-31T23:59:00.000Z', 50_000);
    addPlay(rare, '2025-06-10T20:00:00.000Z', 10_000);
    addPlay(removed, '2025-06-11T20:00:00.000Z', 10_000);
    addPlay(disabled, '2025-06-12T20:00:00.000Z', 10_000);
    repos.catalog.softDeleteTrack(removed);
    repos.libraries.updateLibrary(hidden, { isEnabled: false });

    const stats = repos.stats.getListeningStats(userId, { range: 'all' });
    expect(stats.overview).toEqual({
      totalPlays: 4,
      completedPlays: 4,
      totalListenMs: 320_000,
      uniqueTracks: 2,
      uniqueArtists: 2,
      uniqueAlbums: 2,
      activeDays: 3,
    });
    expect(
      stats.topTracks.map((t) => [t.track.title, t.playCount, t.totalListenMs]),
    ).toEqual([
      ['Oft', 3, 310_000],
      ['Selten', 1, 10_000],
    ]);
    expect(stats.topTracks[0]?.lastPlayedAt).toBe('2025-03-01T08:45:00.000Z');
    expect(stats.topArtists.map((a) => a.artist.name)).toEqual([
      'Studio Band',
      'Andere',
    ]);
    expect(stats.topGenres.map((g) => g.genreName)).toEqual(['Jazz', 'Rock']);
    expect(stats.hourOfDayDistribution[8]?.playCount).toBe(2);
    expect(stats.yearInReview).toMatchObject({
      year: 2025,
      availableYears: [2025, 2024],
      totalPlays: 3,
      totalListenMs: 270_000,
      activeDays: 2,
      uniqueTracks: 2,
      topGenre: 'Jazz',
      peakMonth: '2025-03',
    });
  });

  it('shows the latest 24 months of a long history, not the first ones', () => {
    const track = addTrack(addLibrary('lang'), 'Dauerbrenner');
    for (let month = 0; month < 30; month += 1) {
      addPlay(
        track,
        new Date(Date.UTC(2022, month, 15)).toISOString(),
        100_000,
      );
    }
    const months = repos.stats.getListeningStats(userId).activityByMonth;
    expect(months).toHaveLength(24);
    expect(months[0]?.month).toBe('2022-07');
    expect(months.at(-1)?.month).toBe('2024-06');
  });

  it('fills recommendations from allowed libraries only', () => {
    const own = addLibrary('eigene');
    const foreign = addLibrary('fremde');
    const seed = addTrack(own, 'Start', { artist: 'A', embedding: [1, 0] });
    for (let i = 0; i < 5; i += 1) {
      addTrack(foreign, `Fremd ${String(i)}`, {
        artist: `F${String(i)}`,
        embedding: [1, 0],
      });
    }
    const match = addTrack(own, 'Passt', { artist: 'B', embedding: [0.6, 1] });

    // The five foreign tracks fit better, but must neither appear nor use up places.
    const similar = repos.audioFeatures.findSimilarTracks(seed, 2, [own]);
    expect(similar.items.map((i) => i.track.id)).toEqual([match]);
    expect(
      repos.radio.buildTrackRadio(seed, 10, [own]).items.map((i) => i.track.id),
    ).toEqual([seed, match]);

    const seedArtistId = repos.catalog.getTrackById(seed).primaryArtistId ?? '';
    expect(
      repos.radio
        .findSimilarArtists(seedArtistId, 2, [own])
        .items.map((i) => i.artist.name),
    ).toEqual(['B']);
    expect(repos.audioFeatures.findSimilarTracks(seed, 2).items).toHaveLength(
      2,
    );
  });

  it('notices a new analysis although embeddings are kept in memory', () => {
    const lib = addLibrary('analyse');
    const seed = addTrack(lib, 'Start', { embedding: [1, 0] });
    const other = addTrack(lib, 'Anders', { embedding: [0, 1] });
    const score = () =>
      repos.audioFeatures.findSimilarTracks(seed).items[0]?.similarityScore ??
      0;

    expect(score()).toBeLessThan(0.5);
    repos.audioFeatures.upsertFeatures({
      trackId: other,
      fileHashSha256: 'hash-Anders',
      embedding: [1, 0],
    });
    expect(score()).toBeGreaterThan(0.8);
  });

  it('still returns every embedding once the memory limit is reached', () => {
    const lib = addLibrary('voll');
    const ids = ['Eins', 'Zwei', 'Drei'].map((title, index) =>
      addTrack(lib, title, { embedding: [index, 1] }),
    );
    const cache = createEmbeddingCache(db, 1);
    const rows = ids.map((track_id) => ({ track_id, updated_at: 'x' }));
    for (let round = 0; round < 2; round += 1) {
      expect(ids.map((id) => cache.load(rows).get(id))).toEqual([
        [0, 1],
        [1, 1],
        [2, 1],
      ]);
    }
  });

  it('collects row counts for the query planner', () => {
    addTrack(addLibrary('zahlen'), 'Eins');
    refreshQueryStatistics(db);
    const tables = db
      .prepare<[], { tbl: string }>('SELECT DISTINCT tbl FROM sqlite_stat1')
      .all()
      .map((row) => row.tbl);
    expect(tables).toEqual(expect.arrayContaining(['tracks', 'libraries']));
  });

  it('finds tracks exactly once after a drive was gone and came back', () => {
    const lib = addLibrary('usb');
    const file = {
      libraryId: lib,
      filePath: 'Band/Platte/01 - Rueckkehr.flac',
      fileSizeBytes: 10,
      fileMtimeMs: 1,
      fileHashSha256: 'usb-1',
      codec: 'flac' as const,
      container: 'flac',
      title: 'Rueckkehr',
      artistName: 'Band',
      albumTitle: 'Platte',
    };
    repos.catalog.ingestSkeletonTracksBatch([file]);
    const [track] = repos.catalog.searchTracks('Rueckkehr');
    expect(track).toBeDefined();

    repos.catalog.softDeleteTracksBatch([track?.id ?? '']);
    expect(repos.catalog.searchTracks('Rueckkehr')).toHaveLength(0);

    repos.catalog.ingestSkeletonTracksBatch([file]);
    expect(repos.catalog.searchTracks('Rueckkehr')).toHaveLength(1);
    const entries = db
      .prepare('SELECT COUNT(*) AS n FROM tracks_fts WHERE track_id = ?')
      .get(track?.id);
    expect(entries).toEqual({ n: 1 });
  });
});
