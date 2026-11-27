import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { scanLibrary, writeSyntheticAudioFile } from '@sonora/scanner';
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';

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

describe('Real Device File & Streaming ZIP Downloads (/api/v1/*/download)', () => {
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

  it('downloads original track file and streams valid STORE ZIP archives for albums and playlists', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-downloads-'));
    const musicDir = path.join(tmpDir, 'music');
    const coverCacheDir = path.join(tmpDir, 'covers');
    fs.mkdirSync(musicDir, { recursive: true });
    fs.mkdirSync(coverCacheDir, { recursive: true });

    await writeSyntheticAudioFile(path.join(musicDir, '01-intro.wav'), {
      title: 'Klangreise Eins',
      artists: ['Sonora Ensemble'],
      album: 'Hörprobe Deluxe',
      trackNumber: 1,
      durationMs: 1000,
    });
    await writeSyntheticAudioFile(path.join(musicDir, '02-finale.wav'), {
      title: 'Klangreise Zwei',
      artists: ['Sonora Ensemble'],
      album: 'Hörprobe Deluxe',
      trackNumber: 2,
      durationMs: 1000,
    });

    db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Downloads Test',
      rootPath: musicDir,
    });
    await scanLibrary(repos, lib.id, { coverCacheDir });

    const tracks = repos.catalog.listActiveTracks({ limit: 10, offset: 0 });
    expect(tracks).toHaveLength(2);
    const firstTrack = tracks[0];
    const albumId = firstTrack?.albumId ?? '';
    expect(albumId).toBeTruthy();

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      COVER_CACHE_DIR: coverCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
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

      // 1. Single track real file download
      const trackDlRes = await app.inject({
        method: 'GET',
        url: `/api/v1/tracks/${firstTrack?.id ?? ''}/download`,
        headers: authHeaders,
      });
      expect(trackDlRes.statusCode).toBe(200);
      expect(String(trackDlRes.headers['content-disposition'])).toContain(
        'attachment;',
      );
      expect(String(trackDlRes.headers['content-disposition'])).toContain(
        'filename*=UTF-8',
      );
      expect(trackDlRes.rawPayload.byteLength).toBeGreaterThan(100);
      // RIFF WAV header
      expect(trackDlRes.rawPayload.subarray(0, 4).toString('ascii')).toBe(
        'RIFF',
      );

      // 2. Album streaming ZIP download
      const albumDlRes = await app.inject({
        method: 'GET',
        url: `/api/v1/albums/${albumId}/download`,
        headers: authHeaders,
      });
      expect(albumDlRes.statusCode).toBe(200);
      expect(albumDlRes.headers['content-type']).toBe('application/zip');
      expect(String(albumDlRes.headers['content-disposition'])).toContain(
        '.zip',
      );
      const zipBuf = albumDlRes.rawPayload;
      // Local File Header signature PK\x03\x04 at offset 0
      expect(zipBuf.readUInt32LE(0)).toBe(0x04034b50);
      // End of Central Directory signature PK\x05\x06 at end - 22
      expect(zipBuf.readUInt32LE(zipBuf.length - 22)).toBe(0x06054b50);
      // Entry count in EOCD = 2 files
      expect(zipBuf.readUInt16LE(zipBuf.length - 12)).toBe(2);

      // 3. Playlist streaming ZIP download
      const plCreateRes = await app.inject({
        method: 'POST',
        url: '/api/v1/playlists',
        headers: authHeaders,
        payload: { name: 'Reise Mix', isPublic: false },
      });
      expect(plCreateRes.statusCode).toBe(201);
      const plId = plCreateRes.json<{ playlist: { id: string } }>().playlist.id;
      for (const t of tracks) {
        const addRes = await app.inject({
          method: 'POST',
          url: `/api/v1/playlists/${plId}/tracks`,
          headers: authHeaders,
          payload: { trackId: t.id },
        });
        expect(addRes.statusCode).toBe(201);
      }

      const plDlRes = await app.inject({
        method: 'GET',
        url: `/api/v1/playlists/${plId}/download`,
        headers: authHeaders,
      });
      expect(plDlRes.statusCode).toBe(200);
      expect(plDlRes.headers['content-type']).toBe('application/zip');
      const plZip = plDlRes.rawPayload;
      expect(plZip.readUInt32LE(0)).toBe(0x04034b50);
      expect(plZip.readUInt32LE(plZip.length - 22)).toBe(0x06054b50);
      expect(plZip.readUInt16LE(plZip.length - 12)).toBe(2);
    } finally {
      await app.close();
    }
  });
});
