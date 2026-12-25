import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_APP_NAME,
  type ListeningStatsResponse,
  parseEnvConfig,
  type ScrobbleFlushResponse,
  type ScrobbleStatusResponse,
  type TrackLyricsResponse,
} from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { scanLibrary, writeSyntheticAudioFile } from '@sonora/scanner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPoliteUserAgent,
  buildServer,
  parseLrcContent,
  TEST_ARGON2ID_PARAMS,
} from '../index.js';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('Prompt 15: Synchronized Lyrics (LRC), ListenBrainz Scrobbling & Listening Stats', () => {
  const tempDirs: string[] = [];
  const mockServers: http.Server[] = [];
  let activeDb: SqliteDatabase | undefined;

  afterEach(async () => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
    for (const srv of mockServers.splice(0, mockServers.length)) {
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
      });
    }
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parses synchronized LRC timestamps, [offset:] headers, multi-timestamp lines, and plain text fallback', () => {
    const ua = buildPoliteUserAgent(DEFAULT_APP_NAME);
    expect(ua).toContain(DEFAULT_APP_NAME);
    expect(ua).toContain('+https://github.com/FinnH2008/Sonora');

    const lrcRaw = [
      '[ti:Midnight Horizon]',
      '[ar:Kiasmos]',
      '[offset:+500]',
      '[00:01.00]First line with positive offset',
      '[00:05.25][00:12.50]Repeated chorus hook',
      '[00:08.125]Bridge verse in milliseconds',
    ].join('\n');

    const parsed = parseLrcContent(lrcRaw);
    expect(parsed.isSynced).toBe(true);
    expect(parsed.lines).toEqual([
      { timeMs: 500, text: 'First line with positive offset' },
      { timeMs: 4750, text: 'Repeated chorus hook' },
      { timeMs: 7625, text: 'Bridge verse in milliseconds' },
      { timeMs: 12000, text: 'Repeated chorus hook' },
    ]);
    expect(parsed.plainText).toContain('First line with positive offset');

    const plainRaw = 'Unsynchronized verse line one\nVerse line two';
    const parsedPlain = parseLrcContent(plainRaw);
    expect(parsedPlain.isSynced).toBe(false);
    expect(parsedPlain.lines).toEqual([
      { timeMs: 0, text: 'Unsynchronized verse line one' },
      { timeMs: 0, text: 'Verse line two' },
    ]);
    expect(parsedPlain.plainText).toBe(
      'Unsynchronized verse line one\nVerse line two',
    );
  });

  it('resolves lyrics across embedded tags, sidecar .lrc files, and mocked LRCLIB with SQLite caching and polite User-Agent', async () => {
    const tmpDir = createTempDir('sonora-lyrics-scrobble-');
    tempDirs.push(tmpDir);

    const mediaRoot = path.join(tmpDir, 'music');
    const coverCacheDir = path.join(tmpDir, 'covers');
    const transcodeCacheDir = path.join(tmpDir, 'transcodes');
    fs.mkdirSync(mediaRoot, { recursive: true });

    // Track 1: Embedded TXXX:LYRICS inside WAV ID3v2 chunk
    const track1Path = path.join(
      mediaRoot,
      'Nils Frahm/All Melody/01 - Embedded Dawn.wav',
    );
    writeSyntheticAudioFile(track1Path, {
      title: 'Embedded Dawn',
      artists: ['Nils Frahm'],
      albumArtist: 'Nils Frahm',
      album: 'All Melody',
      trackNumber: 1,
      discNumber: 1,
      year: 2023,
      genres: ['Ambient', 'Modern Classical'],
      lyrics:
        '[00:00.00]Soft felt hammers wake\n[00:03.50]Over warm analog tape',
    });

    // Track 2: Sidecar .lrc file alongside WAV
    const track2Path = path.join(
      mediaRoot,
      'Kiasmos/Blurred/01 - Sidecar Pulse.wav',
    );
    writeSyntheticAudioFile(track2Path, {
      title: 'Sidecar Pulse',
      artists: ['Kiasmos'],
      albumArtist: 'Kiasmos',
      album: 'Blurred EP',
      trackNumber: 1,
      discNumber: 1,
      year: 2024,
      genres: ['Electronic'],
      durationMs: 4000,
    });
    fs.writeFileSync(
      path.join(mediaRoot, 'Kiasmos/Blurred/01 - Sidecar Pulse.lrc'),
      '[00:00.00]Sub bass beneath Reykjavik\n[00:02.00] Crisp hi-hats in sync\n',
      'utf8',
    );

    // Track 3: No embedded or sidecar lyrics -> resolved via LRCLIB HTTP API
    const track3Path = path.join(
      mediaRoot,
      'Rival Consoles/Persona/01 - Lrclib Odyssey.wav',
    );
    writeSyntheticAudioFile(track3Path, {
      title: 'Lrclib Odyssey',
      artists: ['Rival Consoles'],
      albumArtist: 'Rival Consoles',
      album: 'Persona',
      trackNumber: 1,
      discNumber: 1,
      year: 2022,
      genres: ['Electronic', 'IDM'],
      durationMs: 5000,
    });

    // Start mocked LRCLIB & ListenBrainz HTTP server
    const lrclibRequests: {
      url: string;
      userAgent: string | undefined;
    }[] = [];
    const listenbrainzRequests: {
      url: string;
      authorization: string | undefined;
      userAgent: string | undefined;
      body: unknown;
    }[] = [];
    let listenbrainzShouldFailWithStatus: number | null = 503;

    const mockExternalServer = http.createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl.startsWith('/api/get')) {
        lrclibRequests.push({
          url: reqUrl,
          userAgent: req.headers['user-agent'],
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 42,
            trackName: 'Lrclib Odyssey',
            artistName: 'Rival Consoles',
            albumName: 'Persona',
            duration: 5,
            instrumental: false,
            plainLyrics: 'Synthesized horizon\nEchoes across the room',
            syncedLyrics:
              '[00:00.50]Synthesized horizon\n[00:02.75]Echoes across the room',
          }),
        );
        return;
      }

      if (reqUrl === '/1/submit-listens' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          listenbrainzRequests.push({
            url: reqUrl,
            authorization: req.headers.authorization,
            userAgent: req.headers['user-agent'],
            body: JSON.parse(raw),
          });

          if (listenbrainzShouldFailWithStatus !== null) {
            res.writeHead(listenbrainzShouldFailWithStatus, {
              'Content-Type': 'application/json',
              'X-RateLimit-Reset-In': '0',
            });
            res.end(JSON.stringify({ error: 'Simulated temporary outage' }));
            return;
          }

          res.writeHead(200, {
            'Content-Type': 'application/json',
            'X-RateLimit-Remaining': '49',
            'X-RateLimit-Reset-In': '5',
          });
          res.end(JSON.stringify({ status: 'ok' }));
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      mockExternalServer.listen(0, '127.0.0.1', () => resolve());
    });
    mockServers.push(mockExternalServer);
    const addr = mockExternalServer.address() as AddressInfo;
    const mockBaseUrl = `http://127.0.0.1:${String(addr.port)}`;

    const db = createDatabase(':memory:');
    activeDb = db;
    runMigrations(db);

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
      LRCLIB_ENABLED: 'true',
      LRCLIB_BASE_URL: mockBaseUrl,
      LISTENBRAINZ_BASE_URL: mockBaseUrl,
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });
    await app.ready();

    try {
      // 1. Setup admin user
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'admin',
          password: 'AdminPassword!2026',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const sessionCookie = setupRes.headers['set-cookie'];
      const cookieHeader = Array.isArray(sessionCookie)
        ? (sessionCookie[0]?.split(';')[0] ?? '')
        : typeof sessionCookie === 'string'
          ? (sessionCookie.split(';')[0] ?? '')
          : '';

      // 2. Register and scan library
      const createLibRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/libraries',
        headers: { cookie: cookieHeader },
        payload: { name: 'Studio Vault', rootPath: mediaRoot },
      });
      expect(createLibRes.statusCode).toBe(201);
      const libraryId = (createLibRes.json() as { library: { id: string } })
        .library.id;

      await scanLibrary(createRepositories(db), libraryId, {
        coverCacheDir,
      });

      const tracksRes = await app.inject({
        method: 'GET',
        url: '/api/v1/tracks',
        headers: { cookie: cookieHeader },
      });
      expect(tracksRes.statusCode).toBe(200);
      const allTracks = (
        tracksRes.json() as { items: { id: string; title: string }[] }
      ).items;
      expect(allTracks.length).toBe(3);

      const embeddedTrack = allTracks.find((t) => t.title === 'Embedded Dawn');
      const sidecarTrack = allTracks.find((t) => t.title === 'Sidecar Pulse');
      const lrclibTrack = allTracks.find((t) => t.title === 'Lrclib Odyssey');
      expect(embeddedTrack).toBeDefined();
      expect(sidecarTrack).toBeDefined();
      expect(lrclibTrack).toBeDefined();

      // 3. Verify Tier 1: Embedded tag lyrics
      const lyr1Res = await app.inject({
        method: 'GET',
        url: `/api/v1/tracks/${embeddedTrack?.id ?? ''}/lyrics`,
        headers: { cookie: cookieHeader },
      });
      expect(lyr1Res.statusCode).toBe(200);
      const lyr1 = (lyr1Res.json() as TrackLyricsResponse).lyrics;
      expect(lyr1.source).toBe('embedded');
      expect(lyr1.isSynced).toBe(true);
      expect(lyr1.lines).toEqual([
        { timeMs: 0, text: 'Soft felt hammers wake' },
        { timeMs: 3500, text: 'Over warm analog tape' },
      ]);

      // 4. Verify Tier 2: Sidecar .lrc lyrics
      const lyr2Res = await app.inject({
        method: 'GET',
        url: `/api/v1/tracks/${sidecarTrack?.id ?? ''}/lyrics`,
        headers: { cookie: cookieHeader },
      });
      expect(lyr2Res.statusCode).toBe(200);
      const lyr2 = (lyr2Res.json() as TrackLyricsResponse).lyrics;
      expect(lyr2.source).toBe('sidecar');
      expect(lyr2.isSynced).toBe(true);
      expect(lyr2.lines[0]?.text).toBe('Sub bass beneath Reykjavik');

      // 5. Verify Tier 3: LRCLIB fallback + Polite User-Agent + SQLite cache
      expect(lrclibRequests.length).toBe(0);
      const lyr3Res = await app.inject({
        method: 'GET',
        url: `/api/v1/tracks/${lrclibTrack?.id ?? ''}/lyrics`,
        headers: { cookie: cookieHeader },
      });
      expect(lyr3Res.statusCode).toBe(200);
      const lyr3 = (lyr3Res.json() as TrackLyricsResponse).lyrics;
      expect(lyr3.source).toBe('lrclib');
      expect(lyr3.isSynced).toBe(true);
      expect(lyr3.lines).toEqual([
        { timeMs: 500, text: 'Synthesized horizon' },
        { timeMs: 2750, text: 'Echoes across the room' },
      ]);
      expect(lrclibRequests.length).toBe(1);
      expect(lrclibRequests[0]?.userAgent).toBe(
        buildPoliteUserAgent(DEFAULT_APP_NAME),
      );

      // Second request hits SQLite cache without hitting LRCLIB again
      const lyr3CachedRes = await app.inject({
        method: 'GET',
        url: `/api/v1/tracks/${lrclibTrack?.id ?? ''}/lyrics`,
        headers: { cookie: cookieHeader },
      });
      expect(lyr3CachedRes.statusCode).toBe(200);
      expect(lrclibRequests.length).toBe(1);

      // Also verify OpenSubsonic /rest/getLyricsBySongId
      const subLyricsRes = await app.inject({
        method: 'GET',
        url: `/rest/getLyricsBySongId.view?u=admin&p=AdminPassword!2026&v=1.16.1&c=sonora-test&f=json&id=${embeddedTrack?.id ?? ''}`,
      });
      expect(subLyricsRes.statusCode).toBe(200);
      const subBody = subLyricsRes.json() as {
        'subsonic-response': {
          status: string;
          lyricsList: {
            structuredLyrics: {
              synced: boolean;
              line: { start: number; value: string }[];
            }[];
          };
        };
      };
      expect(subBody['subsonic-response'].status).toBe('ok');
      expect(
        subBody['subsonic-response'].lyricsList.structuredLyrics[0]?.synced,
      ).toBe(true);
      expect(
        subBody['subsonic-response'].lyricsList.structuredLyrics[0]?.line[1]
          ?.start,
      ).toBe(3500);

      // 6. Verify ListenBrainz Scrobbling & Queued Retries
      const putScrobbleRes = await app.inject({
        method: 'PUT',
        url: '/api/v1/scrobbling/settings',
        headers: { cookie: cookieHeader },
        payload: {
          listenbrainzEnabled: true,
          listenbrainzToken: 'lb-secret-user-token-1234',
          listenbrainzBaseUrl: mockBaseUrl,
        },
      });
      expect(putScrobbleRes.statusCode).toBe(200);
      const scrobbleInit = putScrobbleRes.json() as ScrobbleStatusResponse;
      expect(scrobbleInit.settings.listenbrainzEnabled).toBe(true);
      expect(scrobbleInit.settings.hasToken).toBe(true);

      // SSRF vectors on user-configured ListenBrainz base URL are rejected before saving
      for (const badUrl of [
        'http://169.254.169.254/latest/meta-data',
        'https://user:secret@api.listenbrainz.org',
        'file:///etc/passwd',
      ]) {
        const ssrfRes = await app.inject({
          method: 'PUT',
          url: '/api/v1/scrobbling/settings',
          headers: { cookie: cookieHeader },
          payload: { listenbrainzBaseUrl: badUrl },
        });
        expect(ssrfRes.statusCode).toBe(400);
      }

      // Record a completed play while ListenBrainz returns 503 -> should stay pending in scrobble_queue
      const hist1Res = await app.inject({
        method: 'POST',
        url: '/api/v1/history',
        headers: { cookie: cookieHeader },
        payload: {
          trackId: embeddedTrack?.id ?? '',
          completed: true,
          positionMs: 180_000,
          clientName: 'Sonora Test Suite',
        },
      });
      expect(hist1Res.statusCode).toBe(201);
      await vi.waitFor(() => {
        expect(listenbrainzRequests.length).toBe(1);
      });
      expect(listenbrainzRequests[0]?.authorization).toBe(
        'Token lb-secret-user-token-1234',
      );
      expect(listenbrainzRequests[0]?.userAgent).toBe(
        buildPoliteUserAgent(DEFAULT_APP_NAME),
      );

      // Check scrobble status: item is pending with 1 attempt and error message
      let statusPending!: ScrobbleStatusResponse;
      await vi.waitFor(async () => {
        const statusPendingRes = await app.inject({
          method: 'GET',
          url: '/api/v1/scrobbling/status',
          headers: { cookie: cookieHeader },
        });
        expect(statusPendingRes.statusCode).toBe(200);
        statusPending = statusPendingRes.json() as ScrobbleStatusResponse;
        expect(statusPending.recentQueue[0]?.attemptCount).toBe(1);
      });
      expect(statusPending.counts.pending).toBe(1);
      expect(statusPending.counts.sent).toBe(0);
      expect(statusPending.recentQueue[0]?.status).toBe('pending');

      // Now recover the mock ListenBrainz server and flush the retry queue
      listenbrainzShouldFailWithStatus = null;
      const flushRes = await app.inject({
        method: 'POST',
        url: '/api/v1/scrobbling/flush',
        headers: { cookie: cookieHeader },
      });
      expect(flushRes.statusCode).toBe(200);
      const flushData = flushRes.json() as ScrobbleFlushResponse;
      expect(flushData.processed).toBe(1);
      expect(flushData.sent).toBe(1);
      expect(flushData.failed).toBe(0);

      // Also test playing_now notification
      const playingNowRes = await app.inject({
        method: 'POST',
        url: '/api/v1/scrobbling/playing-now',
        headers: { cookie: cookieHeader },
        payload: { trackId: sidecarTrack?.id ?? '' },
      });
      expect(playingNowRes.statusCode).toBe(200);
      expect((playingNowRes.json() as { sent: boolean }).sent).toBe(true);

      // Record additional plays for stats verification
      await app.inject({
        method: 'POST',
        url: '/api/v1/history',
        headers: { cookie: cookieHeader },
        payload: {
          trackId: embeddedTrack?.id ?? '',
          completed: true,
          positionMs: 180_000,
          clientName: 'Sonora Test Suite',
        },
      });
      await app.inject({
        method: 'POST',
        url: '/api/v1/history',
        headers: { cookie: cookieHeader },
        payload: {
          trackId: sidecarTrack?.id ?? '',
          completed: true,
          positionMs: 120_000,
          clientName: 'Sonora Test Suite',
        },
      });

      // 7. Verify Listening Statistics & Year in Review
      const currentYear = new Date().getUTCFullYear();
      const statsRes = await app.inject({
        method: 'GET',
        url: `/api/v1/stats?range=30d&year=${String(currentYear)}`,
        headers: { cookie: cookieHeader },
      });
      expect(statsRes.statusCode).toBe(200);
      const stats = statsRes.json() as ListeningStatsResponse;

      expect(stats.overview.totalPlays).toBe(3);
      expect(stats.overview.totalListenMs).toBe(480_000);
      expect(stats.overview.uniqueTracks).toBe(2);
      expect(stats.overview.uniqueArtists).toBe(2);
      expect(stats.topTracks[0]?.track.title).toBe('Embedded Dawn');
      expect(stats.topTracks[0]?.playCount).toBe(2);
      expect(stats.topArtists[0]?.artist.name).toBe('Nils Frahm');
      expect(stats.topArtists[0]?.playCount).toBe(2);
      expect(stats.yearInReview.year).toBe(currentYear);
      expect(stats.yearInReview.totalPlays).toBe(3);
      expect(stats.yearInReview.topArtist?.artist.name).toBe('Nils Frahm');
      expect(stats.yearInReview.topTrack?.track.title).toBe('Embedded Dawn');
      expect(stats.hourOfDayDistribution.length).toBe(24);
    } finally {
      await app.close();
    }
  });
});
