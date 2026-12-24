import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEnvConfig } from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import { afterEach, describe, expect, it } from 'vitest';
import { createOnlineMetadataClient } from '@sonora/scanner';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';

// Minimal valid 1x1 PNG (67 bytes)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

function extractCookieValue(
  setCookie: string | string[] | undefined,
  cookieName: string,
): string | null {
  const list = Array.isArray(setCookie)
    ? setCookie
    : setCookie
      ? [setCookie]
      : [];
  for (const header of list) {
    const match = new RegExp(`^${cookieName}=([^;]+)`).exec(header);
    if (match?.[1]) return match[1];
  }
  return null;
}

describe('Artwork Upload & Library Quality Inspector API', () => {
  let db: SqliteDatabase | undefined;
  let tmpDir: string | undefined;

  afterEach(() => {
    db?.close();
    db = undefined;
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = undefined;
    }
  });

  it('uploads custom album/artist artwork, locks fields, and inspects library quality', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-meta-tools-'));
    const coverCacheDir = path.join(tmpDir, 'covers');
    fs.mkdirSync(coverCacheDir, { recursive: true });

    db = createDatabase(':memory:');
    runMigrations(db);

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      COVER_CACHE_DIR: coverCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'false',
    });

    const searches: unknown[] = [];
    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
      onlineMetadataClient: {
        ...createOnlineMetadataClient(),
        searchTrackCandidates: (params) => {
          searches.push(params);
          return Promise.resolve([]);
        },
      },
    });

    try {
      // Setup admin
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'admin',
          password: 'SuperSecurePassword123!',
          displayName: 'Admin',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const cookie = extractCookieValue(
        setupRes.headers['set-cookie'],
        SESSION_COOKIE_NAME,
      );
      const authHeaders = { cookie: `${SESSION_COOKIE_NAME}=${cookie ?? ''}` };

      // Seed library, artist, album (without cover), and 2 duplicate tracks (one upsampled suspect)
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO libraries (id, name, root_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      ).run('lib-1', 'Main', '/music', now, now);
      db.prepare(
        `INSERT INTO artists (id, name, normalized_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      ).run('art-1', 'Daft Punk', 'daft punk', now, now);
      db.prepare(
        `INSERT INTO albums (id, title, normalized_title, release_year, is_compilation, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)`,
      ).run('alb-1', 'Discovery', 'discovery', 2001, now, now);
      db.prepare(
        `INSERT INTO tracks (id, library_id, album_id, primary_artist_id, file_path, file_size_bytes, file_mtime_ms, file_hash_sha256, title, duration_ms, codec, container, bitrate_kbps, sample_rate_hz, bits_per_sample, channels, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'trk-1',
        'lib-1',
        'alb-1',
        'art-1',
        '/music/01.flac',
        25_000_000,
        1,
        'hash-1',
        'One More Time',
        320_000,
        'flac',
        'FLAC',
        1000,
        44_100,
        16,
        2,
        now,
        now,
      );
      db.prepare(
        `INSERT INTO tracks (id, library_id, album_id, primary_artist_id, file_path, file_size_bytes, file_mtime_ms, file_hash_sha256, title, duration_ms, codec, container, bitrate_kbps, sample_rate_hz, bits_per_sample, channels, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'trk-2',
        'lib-1',
        'alb-1',
        'art-1',
        '/music/01-copy.mp3',
        8_000_000,
        2,
        'hash-2',
        'One More Time',
        320_500,
        'mp3',
        'MP3',
        320,
        44_100,
        null,
        2,
        now,
        now,
      );

      // Eine Titelsuche nimmt Künstler und Länge vom Titel selbst.
      db.prepare(
        `INSERT INTO track_artists (track_id, artist_id, role, position) VALUES ('trk-1', 'art-1', 'main', 0)`,
      ).run();
      const search = {
        method: 'POST',
        url: '/api/v1/admin/metadata/search',
        payload: { kind: 'track', query: 'One More Time', trackId: 'trk-1' },
      } as const;
      const searchRes = await app.inject({ ...search, headers: authHeaders });
      expect(searchRes.statusCode).toBe(200);
      expect(searchRes.json()).toEqual({ candidates: [] });
      expect(searches).toEqual([
        {
          query: 'One More Time',
          artist: 'Daft Punk',
          durationMs: 320_000,
          limit: 6,
        },
      ]);
      expect((await app.inject(search)).statusCode).toBe(401);

      // Inspector before cover upload
      const inspRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/inspector',
        headers: authHeaders,
      });
      expect(inspRes.statusCode).toBe(200);
      const insp = inspRes.json<{
        summary: {
          missingCoverAlbums: number;
          unmatchedTracks: number;
          duplicateGroups: number;
        };
        missingCoverAlbums: Array<{ id: string }>;
        duplicateGroups: Array<{ title: string; count: number }>;
      }>();
      expect(insp.summary.missingCoverAlbums).toBe(1);
      expect(insp.summary.unmatchedTracks).toBe(2);
      expect(insp.summary.duplicateGroups).toBe(1);
      expect(insp.duplicateGroups[0]?.title).toBe('One More Time');

      // Upload custom album cover via Base64 PNG
      const albArtRes = await app.inject({
        method: 'POST',
        url: '/api/v1/albums/alb-1/artwork',
        headers: authHeaders,
        payload: { imageDataUrl: TINY_PNG_DATA_URL },
      });
      expect(albArtRes.statusCode).toBe(200);
      const albBody = albArtRes.json<{
        album: { coverArtPath: string | null; metadataLockedFields: string[] };
      }>();
      expect(albBody.album.coverArtPath).toBeTruthy();
      expect(albBody.album.metadataLockedFields).toContain('coverArtPath');

      // Upload custom artist portrait
      const artRes = await app.inject({
        method: 'POST',
        url: '/api/v1/artists/art-1/artwork',
        headers: authHeaders,
        payload: {
          imageDataUrl: TINY_PNG_DATA_URL,
          attribution: 'Studio Press Photo',
        },
      });
      expect(artRes.statusCode).toBe(200);
      const artBody = artRes.json<{
        artist: { imagePath: string | null; metadataLockedFields: string[] };
      }>();
      expect(artBody.artist.imagePath).toBeTruthy();
      expect(artBody.artist.metadataLockedFields).toContain('imagePath');

      // Invalid payload rejected
      const badRes = await app.inject({
        method: 'POST',
        url: '/api/v1/albums/alb-1/artwork',
        headers: authHeaders,
        payload: { imageDataUrl: 'data:text/plain;base64,SGVsbG8=' },
      });
      expect(badRes.statusCode).toBe(400);

      // Inspector now shows 0 missing cover albums
      const inspAfter = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/inspector',
        headers: authHeaders,
      });
      expect(
        inspAfter.json<{ summary: { missingCoverAlbums: number } }>().summary
          .missingCoverAlbums,
      ).toBe(0);
    } finally {
      await app.close();
    }
  });
});
