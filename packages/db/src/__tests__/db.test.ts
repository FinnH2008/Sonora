import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DatabaseError, ValidationError } from '@sonora/core';
import {
  checkDatabaseHealth,
  createDatabase,
  createRepositories,
  createStatementCache,
  DEFAULT_MIGRATIONS_DIR,
  listAppliedMigrations,
  runMigrations,
  validateDatabasePath,
} from '../index.js';

describe('@sonora/db migrations', () => {
  it('applies forward-only migrations 001 through 025 against an empty database', () => {
    const db = createDatabase(':memory:');
    const applied = runMigrations(db);

    expect(applied).toEqual([
      '001_initial.sql',
      '002_domain_schema.sql',
      '003_track_audio_features.sql',
      '004_smart_playlists_and_ratings.sql',
      '005_lyrics_scrobbling_stats.sql',
      '006_jam_sessions.sql',
      '007_audio_effect_presets.sql',
      '008_plex_parity.sql',
      '009_ingest_and_plex_jellyfin_parity.sql',
      '010_user_library_access.sql',
      '011_dlna_quality_and_flags.sql',
      '012_artist_online_images.sql',
      '013_internet_radio.sql',
      '014_subsonic_app_passwords.sql',
      '015_track_mix_points.sql',
      '016_large_library_indexes.sql',
      '017_party_votes.sql',
      '018_alarms.sql',
      '019_lyrics_online_check.sql',
      '020_clean_musicbrainz_ids.sql',
      '021_album_quality_index.sql',
      '022_album_matching.sql',
      '023_one_row_per_play.sql',
      '024_spoken_word.sql',
      '025_lastfm.sql',
    ]);
    expect(checkDatabaseHealth(db)).toBe(true);

    const records = listAppliedMigrations(db);
    expect(records.map((r) => r.name)).toEqual([
      '001_initial.sql',
      '002_domain_schema.sql',
      '003_track_audio_features.sql',
      '004_smart_playlists_and_ratings.sql',
      '005_lyrics_scrobbling_stats.sql',
      '006_jam_sessions.sql',
      '007_audio_effect_presets.sql',
      '008_plex_parity.sql',
      '009_ingest_and_plex_jellyfin_parity.sql',
      '010_user_library_access.sql',
      '011_dlna_quality_and_flags.sql',
      '012_artist_online_images.sql',
      '013_internet_radio.sql',
      '014_subsonic_app_passwords.sql',
      '015_track_mix_points.sql',
      '016_large_library_indexes.sql',
      '017_party_votes.sql',
      '018_alarms.sql',
      '019_lyrics_online_check.sql',
      '020_clean_musicbrainz_ids.sql',
      '021_album_quality_index.sql',
      '022_album_matching.sql',
      '023_one_row_per_play.sql',
      '024_spoken_word.sql',
      '025_lastfm.sql',
    ]);

    const userTables = db
      .prepare<[], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'tracks_fts%' ORDER BY name ASC",
      )
      .all()
      .map((row) => row.name);

    expect(userTables).toEqual([
      '_migrations',
      'alarms',
      'album_artists',
      'albums',
      'api_keys',
      'artists',
      'audiobook_parts',
      'audiobook_progress',
      'audiobook_shelf',
      'audiobooks',
      'audit_log',
      'collection_items',
      'collections',
      'favorites',
      'genres',
      'internet_radio_stations',
      'invitations',
      'jam_participants',
      'jam_sessions',
      'jam_suggestions',
      'jam_votes',
      'lastfm_queue',
      'libraries',
      'play_history',
      'play_history_repeats',
      'playlist_tracks',
      'playlists',
      'podcast_episodes',
      'podcast_progress',
      'podcast_subscriptions',
      'podcasts',
      'roles',
      'scan_runs',
      'scrobble_queue',
      'sessions',
      'settings',
      'smart_playlists',
      'track_artists',
      'track_audio_features',
      'track_genres',
      'track_lyrics_cache',
      'tracks',
      'user_audio_presets',
      'user_lastfm',
      'user_library_access',
      'user_play_queues',
      'user_scrobble_settings',
      'user_subsonic_app_passwords',
      'user_track_progress',
      'user_track_ratings',
      'users',
      'webhooks',
    ]);

    const roles = createRepositories(db).roles.listRoles();
    expect(roles.map((r) => r.name)).toEqual(['admin', 'user']);

    db.close();
  });

  it('applies incremental migrations cleanly against a pre-seeded database and remains idempotent', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-mig-'));
    try {
      const sql001 = fs.readFileSync(
        path.join(DEFAULT_MIGRATIONS_DIR, '001_initial.sql'),
        'utf8',
      );
      fs.writeFileSync(path.join(tempDir, '001_initial.sql'), sql001);

      const db = createDatabase(':memory:');
      const step1 = runMigrations(db, tempDir);
      expect(step1).toEqual(['001_initial.sql']);

      const sql002 = fs.readFileSync(
        path.join(DEFAULT_MIGRATIONS_DIR, '002_domain_schema.sql'),
        'utf8',
      );
      fs.writeFileSync(path.join(tempDir, '002_domain_schema.sql'), sql002);

      const step2 = runMigrations(db, tempDir);
      expect(step2).toEqual(['002_domain_schema.sql']);

      // Seed data after 002 and verify re-running migrations preserves seeded rows
      const repos = createRepositories(db);
      const admin = repos.users.createUser({
        username: 'seed_admin',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$salt$hash',
        roleName: 'admin',
      });

      const step3 = runMigrations(db, tempDir);
      expect(step3).toEqual([]);
      expect(repos.users.getUserById(admin.id).username).toBe('seed_admin');

      db.close();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('enforces foreign key constraints at the SQLite engine level', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);

    expect(() =>
      repos.sessions.createSession({
        userId: 'non-existent-user-id',
        tokenHash: 'hash123',
        expiresAt: '2099-01-01T00:00:00.000Z',
      }),
    ).toThrow(DatabaseError);

    db.close();
  });

  it('configures SQLite WAL mode, busy_timeout, performance pragmas, foreign_keys, and statement cache', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-pragma-'));
    try {
      const db = createDatabase(path.join(tempDir, 'test.db'));
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
      expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(db.pragma('synchronous', { simple: true })).toBe(1); // NORMAL = 1
      expect(db.pragma('temp_store', { simple: true })).toBe(2); // MEMORY = 2
      expect(db.pragma('cache_size', { simple: true })).toBe(-32000);
      expect(db.pragma('mmap_size', { simple: true })).toBe(134217728);

      const cache = createStatementCache(db);
      const s1 = cache.prepare<[], { ok: number }>('SELECT 1 AS ok');
      const s2 = cache.prepare<[], { ok: number }>('SELECT 1 AS ok');
      expect(s1).toBe(s2);
      expect(s1.get()?.ok).toBe(1);

      db.close();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects database paths with path traversal segments or null bytes', () => {
    expect(() => validateDatabasePath('../outside.db')).toThrow(
      ValidationError,
    );
    expect(() => validateDatabasePath('data/\0bad.db')).toThrow(
      ValidationError,
    );
  });

  it('sanitizes FTS5 metacharacters and null bytes in catalog.searchTracks without SQLite syntax errors', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);

    const library = repos.libraries.createLibrary({
      name: 'FTS Guard Lib',
      rootPath: '/tmp/fts-guard',
      isEnabled: true,
    });
    const artist = repos.catalog.upsertArtist({ name: 'Alpha Artist' });
    const album = repos.catalog.upsertAlbum({
      title: 'First Record',
      albumArtistId: artist.id,
    });
    repos.catalog.upsertTrack({
      libraryId: library.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Alpha Song',
      trackNumber: 1,
      discNumber: 1,
      durationMs: 120_000,
      filePath: '/tmp/fts-guard/01.wav',
      fileSizeBytes: 1024,
      fileMtimeMs: 1_700_000_000_000,
      fileHashSha256: 'a'.repeat(64),
      codec: 'wav',
      container: 'WAVE',
    });

    const results = repos.catalog.searchTracks('Alpha\0 "Song"*');
    expect(results.map((t) => t.title)).toEqual(['Alpha Song']);
    expect(repos.catalog.searchTracks('\0""**\'')).toEqual([]);

    db.close();
  });
});
