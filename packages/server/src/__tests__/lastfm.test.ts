import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { type LastfmStatusResponse, parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { scanLibrary, writeSyntheticAudioFile } from '@sonora/scanner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildServer, TEST_ARGON2ID_PARAMS } from '../index.js';
import { signLastfm } from '../lastfm.js';

describe('Last.fm', () => {
  let db: SqliteDatabase | undefined;
  let mock: http.Server | undefined;
  let dir = '';

  afterEach(async () => {
    db?.close();
    await new Promise<void>((resolve) => {
      if (mock) mock.close(() => resolve());
      else resolve();
    });
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('sortiert die Namen für die Signatur und hängt das Geheimnis an', () => {
    expect(signLastfm({ method: 'm', api_key: 'K' }, 'S')).toBe(
      signLastfm({ api_key: 'K', method: 'm' }, 'S'),
    );
    expect(signLastfm({ a: '1' }, 'x')).not.toBe(signLastfm({ a: '1' }, 'y'));
  });

  it('richtet Schlüssel ein, verbindet ein Konto und schickt Gehörtes', async () => {
    const requests: URLSearchParams[] = [];
    mock = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8');
      });
      req.on('end', () => {
        const params = new URLSearchParams(body);
        requests.push(params);
        const method = params.get('method');
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify(
            method === 'auth.getToken'
              ? { token: 'tok123' }
              : method === 'auth.getSession'
                ? { session: { name: 'finnfm', key: 'sess-key' } }
                : { ok: true },
          ),
        );
      });
    });
    await new Promise<void>((resolve) => mock?.listen(0, '127.0.0.1', resolve));
    const port = (mock.address() as AddressInfo).port;

    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-lastfm-'));
    const mediaRoot = path.join(dir, 'music');
    writeSyntheticAudioFile(path.join(mediaRoot, 'A/B/01 - Lang.wav'), {
      title: 'Lang genug',
      artists: ['Testband'],
      albumArtist: 'Testband',
      album: 'Testalbum',
      trackNumber: 1,
      durationMs: 31_000,
    });

    db = createDatabase(':memory:');
    runMigrations(db);
    const app = await buildServer({
      config: parseEnvConfig({
        NODE_ENV: 'test',
        DATABASE_PATH: ':memory:',
        MEDIA_ROOT: mediaRoot,
        COVER_CACHE_DIR: path.join(dir, 'covers'),
        TRANSCODE_CACHE_DIR: path.join(dir, 'transcodes'),
        SETUP_TOKEN_REQUIRED: 'false',
        LASTFM_BASE_URL: `http://127.0.0.1:${String(port)}/2.0/`,
      }),
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });
    await app.ready();
    try {
      const setup = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'admin', password: 'AdminPassword!2026' },
      });
      const cookie = String([setup.headers['set-cookie']].flat()[0]).split(
        ';',
      )[0];
      const headers = { cookie };

      const early = await app.inject({
        method: 'POST',
        url: '/api/v1/lastfm/connect',
        headers,
      });
      expect(early.statusCode).toBe(400);

      for (const [key, value] of [
        ['lastfm.api_key', 'my-key'],
        ['lastfm.shared.secret', 'my-secret'],
      ]) {
        const saved = await app.inject({
          method: 'PUT',
          url: `/api/v1/admin/settings/${String(key)}`,
          headers,
          payload: { value },
        });
        expect(saved.statusCode).toBe(200);
        expect(saved.body).not.toContain(value);
      }
      const listed = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/settings',
        headers,
      });
      expect(listed.body).not.toContain('my-key');
      expect(listed.body).not.toContain('my-secret');

      const connect = await app.inject({
        method: 'POST',
        url: '/api/v1/lastfm/connect',
        headers,
      });
      expect(connect.json()).toEqual({
        url: 'https://www.last.fm/api/auth/?api_key=my-key&token=tok123',
      });
      const finish = await app.inject({
        method: 'POST',
        url: '/api/v1/lastfm/finish',
        headers,
      });
      expect(finish.json<LastfmStatusResponse>()).toMatchObject({
        connected: true,
        username: 'finnfm',
      });
      expect(finish.body).not.toContain('sess-key');

      const library = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/libraries',
        headers,
        payload: { name: 'Test', rootPath: mediaRoot },
      });
      const libraryId = library.json<{ library: { id: string } }>().library.id;
      await scanLibrary(createRepositories(db), libraryId, {
        coverCacheDir: path.join(dir, 'covers'),
      });
      const tracks = await app.inject({
        method: 'GET',
        url: '/api/v1/tracks',
        headers,
      });
      const trackId = tracks.json<{ items: { id: string }[] }>().items[0]?.id;

      await app.inject({
        method: 'POST',
        url: '/api/v1/history',
        headers,
        payload: { trackId, completed: true, positionMs: 31_000 },
      });
      await vi.waitFor(() => {
        expect(requests.some((p) => p.get('method') === 'track.scrobble')).toBe(
          true,
        );
      });
      const sent = requests.find((p) => p.get('method') === 'track.scrobble');
      expect(sent?.get('artist')).toBe('Testband');
      expect(sent?.get('track')).toBe('Lang genug');
      expect(sent?.get('sk')).toBe('sess-key');
      const unsigned = Object.fromEntries(sent ?? []);
      delete unsigned.api_sig;
      delete unsigned.format;
      expect(sent?.get('api_sig')).toBe(signLastfm(unsigned, 'my-secret'));

      const gone = await app.inject({
        method: 'DELETE',
        url: '/api/v1/lastfm',
        headers,
      });
      expect(gone.json<LastfmStatusResponse>().connected).toBe(false);
    } finally {
      await app.close();
    }
  });
});
