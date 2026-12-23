import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveTrackLyrics } from '../lyrics.js';

const SYNCED = '[00:00.50]Erste Zeile\n[00:02.00]Zweite Zeile';

describe('Songtexte werden von selbst mitlaufend', () => {
  let dir = '';
  let db: SqliteDatabase;
  let server: http.Server;
  let requests = 0;
  let status = 200;
  let syncedLyrics: string | null = SYNCED;

  beforeEach(async () => {
    requests = 0;
    status = 200;
    syncedLyrics = SYNCED;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-autosync-'));
    server = http.createServer((req, res) => {
      requests += 1;
      const found = (req.url ?? '').startsWith('/api/get');
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          found
            ? { duration: 5, plainLyrics: 'Erste Zeile', syncedLyrics }
            : [],
        ),
      );
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    db = createDatabase(':memory:');
    runMigrations(db);
  });

  afterEach(async () => {
    db.close();
    await new Promise((resolve) => {
      server.close(resolve);
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function setup() {
    const mediaRoot = path.join(dir, 'music');
    writeSyntheticAudioFile(path.join(mediaRoot, 'A/B/01.wav'), {
      title: 'Text im Tag',
      artists: ['Testband'],
      albumArtist: 'Testband',
      album: 'Testalbum',
      trackNumber: 1,
      discNumber: 1,
      year: 2024,
      genres: ['Pop'],
      durationMs: 5000,
      lyrics: 'Erste Zeile\nZweite Zeile',
    });
    const repos = createRepositories(db);
    const library = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: mediaRoot,
    });
    await scanLibrary(repos, library.id, {
      coverCacheDir: path.join(dir, 'covers'),
    });
    const track = repos.catalog.listActiveTracks()[0];
    const { port } = server.address() as AddressInfo;
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      LRCLIB_ENABLED: 'true',
      LRCLIB_BASE_URL: `http://127.0.0.1:${String(port)}`,
    });
    return { trackId: track?.id ?? '', repos, config };
  }

  it('zeigt den einfachen Text sofort und findet dann die Zeitangaben', async () => {
    const options = await setup();
    const first = await resolveTrackLyrics({ ...options, deferSearch: true });
    expect(first).toMatchObject({ isSynced: false, searchPending: true });
    expect(first.lines).toHaveLength(2);
    expect(requests).toBe(0);

    const synced = await resolveTrackLyrics({ ...options, refresh: true });
    expect(synced).toMatchObject({ isSynced: true, source: 'lrclib' });

    const again = await resolveTrackLyrics({ ...options, deferSearch: true });
    expect(again.isSynced).toBe(true);
    expect(again.searchPending).toBeUndefined();
    expect(requests).toBe(1);
  });

  it('fragt nach einer Suche ohne Treffer nicht bei jedem Abspielen erneut', async () => {
    syncedLyrics = null;
    const options = await setup();
    await resolveTrackLyrics({ ...options, refresh: true });
    const asked = requests;
    const again = await resolveTrackLyrics({ ...options, deferSearch: true });
    expect(again).toMatchObject({ isSynced: false, source: 'embedded' });
    expect(again.searchPending).toBeUndefined();
    expect(requests).toBe(asked);
  });

  it('versucht es wieder, wenn der Dienst gestört war', async () => {
    status = 503;
    const options = await setup();
    await resolveTrackLyrics({ ...options, refresh: true });
    const again = await resolveTrackLyrics({ ...options, deferSearch: true });
    expect(again.searchPending).toBe(true);
  });
});
