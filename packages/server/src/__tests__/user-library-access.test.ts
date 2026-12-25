import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import {
  createSyntheticPngBuffer,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';

function extractCookieValue(
  setCookieHeader: string | string[] | undefined,
  cookieName: string,
): string | null {
  if (!setCookieHeader) return null;
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : [setCookieHeader];
  for (const header of list) {
    const prefix = `${cookieName}=`;
    if (header.startsWith(prefix)) {
      const semiIdx = header.indexOf(';');
      return semiIdx === -1
        ? header.slice(prefix.length)
        : header.slice(prefix.length, semiIdx);
    }
  }
  return null;
}

describe('@sonora/server per-user library access control', () => {
  let activeDb: SqliteDatabase | undefined;
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 50,
        });
      }
    }
  });

  it('enforces per-user library restrictions across admin API, REST catalog/stream/cover, and OpenSubsonic endpoints', async () => {
    const mediaRoot = makeTempDir('sonora-lib-access-media-');
    const coverCacheDir = makeTempDir('sonora-lib-access-covers-');
    const transcodeCacheDir = makeTempDir('sonora-lib-access-tc-');
    const stagingDir = makeTempDir('sonora-lib-access-stage-');

    const libARoot = path.join(mediaRoot, 'lib-a');
    const libBRoot = path.join(mediaRoot, 'lib-b');
    const albumADir = path.join(libARoot, 'Nordic Echoes', 'Fjord Glass');
    const albumBDir = path.join(libBRoot, 'Velvet Brass', 'Midnight Tube');
    fs.mkdirSync(albumADir, { recursive: true });
    fs.mkdirSync(albumBDir, { recursive: true });

    const coverPng = createSyntheticPngBuffer();
    fs.writeFileSync(path.join(albumADir, 'cover.png'), coverPng);

    // Library A: FLAC track
    const stageWavA = path.join(stagingDir, 'stage-a.wav');
    writeSyntheticAudioFile(stageWavA, {
      title: 'Fjord Signal',
      artists: ['Nordic Echoes'],
      albumArtist: 'Nordic Echoes',
      album: 'Fjord Glass',
      trackNumber: 1,
      discNumber: 1,
      year: 2024,
      genres: ['Ambient'],
      durationMs: 320,
      frequencyHz: 440,
      pulseBpm: 112,
    });
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-i',
        stageWavA,
        '-metadata',
        'title=Fjord Signal',
        '-metadata',
        'artist=Nordic Echoes',
        '-metadata',
        'album_artist=Nordic Echoes',
        '-metadata',
        'album=Fjord Glass',
        '-metadata',
        'track=1',
        '-metadata',
        'genre=Ambient',
        '-c:a',
        'flac',
        path.join(albumADir, '01 - Fjord Signal.flac'),
      ],
      { stdio: 'ignore' },
    );

    // Library B: WAV track with embedded cover art
    writeSyntheticAudioFile(path.join(albumBDir, '01 - Brass Dawn.wav'), {
      title: 'Brass Dawn',
      artists: ['Velvet Brass'],
      albumArtist: 'Velvet Brass',
      album: 'Midnight Tube',
      trackNumber: 1,
      discNumber: 1,
      year: 2025,
      genres: ['Jazz'],
      durationMs: 340,
      frequencyHz: 528,
      pulseBpm: 124,
      pictureBytes: coverPng,
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'false',
      AUTO_CREATE_DEFAULT_LIBRARY: 'false',
      FS_WATCHER_ENABLED: 'false',
    });

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      // 1. Setup admin account
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'masteradmin',
          password: 'MasterAdminPassword!2026',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const adminId = (setupRes.json() as { user: { id: string } }).user.id;
      const adminCookie =
        extractCookieValue(
          setupRes.headers['set-cookie'],
          SESSION_COOKIE_NAME,
        ) ?? '';

      // 2. Register and synchronously scan Library A & Library B
      const createLibARes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { name: 'Library Alpha', rootPath: libARoot, autoScan: false },
      });
      expect(createLibARes.statusCode).toBe(201);
      const libAId = (createLibARes.json() as { library: { id: string } })
        .library.id;

      const createLibBRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { name: 'Library Beta', rootPath: libBRoot, autoScan: false },
      });
      expect(createLibBRes.statusCode).toBe(201);
      const libBId = (createLibBRes.json() as { library: { id: string } })
        .library.id;

      const scanARes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/libraries/${libAId}/scan`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { waitForCompletion: true },
      });
      expect(scanARes.statusCode).toBe(200);
      expect(scanARes.json().scanRun.tracksAdded).toBe(1);

      const scanBRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/libraries/${libBId}/scan`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { waitForCompletion: true },
      });
      expect(scanBRes.statusCode).toBe(200);
      expect(scanBRes.json().scanRun.tracksAdded).toBe(1);

      // Lookup entity IDs as admin
      const adminTracksRes = await app.inject({
        method: 'GET',
        url: '/api/v1/tracks?limit=50',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(adminTracksRes.statusCode).toBe(200);
      const adminTracks = adminTracksRes.json().items as Array<{
        id: string;
        title: string;
        libraryId: string;
        albumId: string | null;
        primaryArtistId: string | null;
      }>;
      const trackA = adminTracks.find((t) => t.libraryId === libAId);
      const trackB = adminTracks.find((t) => t.libraryId === libBId);
      expect(trackA).toBeDefined();
      expect(trackB).toBeDefined();
      const trackAId = trackA?.id ?? '';
      const trackBId = trackB?.id ?? '';
      const albumAId = trackA?.albumId ?? '';
      const albumBId = trackB?.albumId ?? '';
      const artistAId = trackA?.primaryArtistId ?? '';
      const artistBId = trackB?.primaryArtistId ?? '';

      // 3. Create standard user alice + log in + create API key
      const createAliceRes = await app.inject({
        method: 'POST',
        url: '/api/admin/users',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          username: 'alice',
          password: 'AliceUserPassword!2026',
          roleName: 'user',
        },
      });
      expect(createAliceRes.statusCode).toBe(201);
      const aliceId = (createAliceRes.json() as { user: { id: string } }).user
        .id;

      const aliceLoginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          username: 'alice',
          password: 'AliceUserPassword!2026',
        },
      });
      expect(aliceLoginRes.statusCode).toBe(200);
      const aliceCookie =
        extractCookieValue(
          aliceLoginRes.headers['set-cookie'],
          SESSION_COOKIE_NAME,
        ) ?? '';

      const aliceKeyRes = await app.inject({
        method: 'POST',
        url: '/api/auth/api-keys',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
        payload: { label: 'Alice Symfonium' },
      });
      expect(aliceKeyRes.statusCode).toBe(201);
      const aliceApiKey = (aliceKeyRes.json() as { apiKey: string }).apiKey;

      // 4. Attempting to restrict an admin account fails with 400
      const restrictAdminRes = await app.inject({
        method: 'PUT',
        url: `/api/admin/users/${adminId}/libraries`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { mode: 'restricted', libraryIds: [libAId] },
      });
      expect(restrictAdminRes.statusCode).toBe(400);

      // 5. Restrict alice exclusively to Library A
      const restrictAliceRes = await app.inject({
        method: 'PUT',
        url: `/api/admin/users/${aliceId}/libraries`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { mode: 'restricted', libraryIds: [libAId] },
      });
      expect(restrictAliceRes.statusCode).toBe(200);
      expect(restrictAliceRes.json()).toEqual({
        userId: aliceId,
        mode: 'restricted',
        libraryIds: [libAId],
      });

      const getAliceAccessRes = await app.inject({
        method: 'GET',
        url: `/api/admin/users/${aliceId}/libraries`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(getAliceAccessRes.statusCode).toBe(200);
      expect(getAliceAccessRes.json()).toEqual({
        userId: aliceId,
        mode: 'restricted',
        libraryIds: [libAId],
      });

      const listUsersRes = await app.inject({
        method: 'GET',
        url: '/api/admin/users',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(listUsersRes.statusCode).toBe(200);
      const alicePublic = (
        listUsersRes.json() as {
          users: Array<{
            id: string;
            libraryAccessMode: string;
            allowedLibraryIds?: string[];
          }>;
        }
      ).users.find((u) => u.id === aliceId);
      expect(alicePublic?.libraryAccessMode).toBe('restricted');
      expect(alicePublic?.allowedLibraryIds).toEqual([libAId]);

      // 6. Verify alice sees ONLY Library A on REST catalog endpoints
      const aliceLibsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/libraries',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceLibsRes.statusCode).toBe(200);
      const aliceLibs = aliceLibsRes.json().libraries as Array<{ id: string }>;
      expect(aliceLibs.map((l) => l.id)).toEqual([libAId]);

      const aliceTracksRes = await app.inject({
        method: 'GET',
        url: '/api/v1/tracks',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceTracksRes.statusCode).toBe(200);
      const aliceTracks = aliceTracksRes.json().items as Array<{
        id: string;
        libraryId: string;
      }>;
      expect(aliceTracks.map((t) => t.id)).toEqual([trackAId]);

      const aliceAlbumsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/albums',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceAlbumsRes.statusCode).toBe(200);
      expect(
        (aliceAlbumsRes.json().items as Array<{ id: string }>).map((a) => a.id),
      ).toEqual([albumAId]);

      const aliceArtistsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/artists',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceArtistsRes.statusCode).toBe(200);
      expect(
        (aliceArtistsRes.json().items as Array<{ id: string }>).map(
          (a) => a.id,
        ),
      ).toEqual([artistAId]);

      const aliceCodecsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/codecs',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceCodecsRes.statusCode).toBe(200);
      expect(
        (aliceCodecsRes.json().codecs as Array<{ codec: string }>).map(
          (c) => c.codec,
        ),
      ).toEqual(['flac']);

      const aliceSearchRes = await app.inject({
        method: 'GET',
        url: '/api/v1/search?q=Dawn',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceSearchRes.statusCode).toBe(200);
      expect(aliceSearchRes.json().tracks).toEqual([]);
      expect(aliceSearchRes.json().albums).toEqual([]);
      expect(aliceSearchRes.json().artists).toEqual([]);

      const aliceFolderARes = await app.inject({
        method: 'GET',
        url: `/api/v1/folders?libraryId=${encodeURIComponent(libAId)}`,
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceFolderARes.statusCode).toBe(200);
      expect(aliceFolderARes.json().selectedLibrary?.id).toBe(libAId);

      const featureRepos = createRepositories(activeDb);
      for (const trackId of [trackAId, trackBId]) {
        featureRepos.audioFeatures.upsertFeatures({
          trackId,
          fileHashSha256: trackId,
          status: 'completed',
          energy: 0.5,
          embedding: [0.6, 0.8],
        });
      }
      const starsOf = async (cookie: string, query = '') => {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/galaxy${query}`,
          cookies: { [SESSION_COOKIE_NAME]: cookie },
        });
        return {
          status: res.statusCode,
          ids: ((res.json().stars ?? []) as Array<{ id: string }>)
            .map((s) => s.id)
            .sort(),
        };
      };
      const occasionOf = (cookie: string, id: string) =>
        app.inject({
          method: 'GET',
          url: `/api/v1/occasions/${id}`,
          cookies: { [SESSION_COOKIE_NAME]: cookie },
        });
      activeDb
        .prepare(
          "UPDATE tracks_fts SET title = 'Last Christmas' WHERE track_id IN (?, ?)",
        )
        .run(trackAId, trackBId);
      for (const [cookie, count] of [
        [adminCookie, 2],
        [aliceCookie, 1],
      ] as const) {
        const res = await occasionOf(cookie, 'weihnachten');
        expect(res.statusCode).toBe(200);
        expect(res.json().occasion.trackCount).toBe(count);
        expect(res.json().tracks).toHaveLength(count);
      }
      expect((await occasionOf(adminCookie, 'ostern')).statusCode).toBe(404);
      const nextMix = await occasionOf(
        adminCookie,
        'weihnachten?mix=2&only=matches',
      );
      expect(nextMix.json().occasion).toMatchObject({ matchCount: 2 });
      expect(
        (await occasionOf(adminCookie, 'weihnachten?mix=-1')).statusCode,
      ).toBe(400);
      const occasionsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/occasions',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(occasionsRes.json().occasions[0]).toMatchObject({
        id: 'weihnachten',
        trackCount: 1,
      });

      expect(await starsOf(adminCookie)).toEqual({
        status: 200,
        ids: [trackAId, trackBId].sort(),
      });
      expect(await starsOf(aliceCookie)).toEqual({
        status: 200,
        ids: [trackAId],
      });
      expect(
        (await starsOf(aliceCookie, `?libraryId=${encodeURIComponent(libBId)}`))
          .status,
      ).toBe(403);

      const aliceHubsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/discover/hubs',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceHubsRes.statusCode).toBe(200);
      const hubsBody = aliceHubsRes.json() as {
        recentlyAddedAlbums: Array<{ id: string }>;
        genres: Array<{ name: string }>;
      };
      expect(hubsBody.recentlyAddedAlbums.map((a) => a.id)).toEqual([albumAId]);
      expect(hubsBody.genres.map((g) => g.name)).toEqual(['Ambient']);

      // 7. Verify 403 Forbidden for alice on Library B entities, streams & covers
      const forbiddenRequests = [
        `/api/v1/folders?libraryId=${encodeURIComponent(libBId)}`,
        `/api/v1/tracks/${encodeURIComponent(trackBId)}`,
        `/api/v1/albums/${encodeURIComponent(albumBId)}`,
        `/api/v1/artists/${encodeURIComponent(artistBId)}`,
        `/api/stream/${encodeURIComponent(trackBId)}`,
        `/api/v1/cover/${encodeURIComponent(albumBId)}`,
      ];
      for (const url of forbiddenRequests) {
        const res = await app.inject({
          method: 'GET',
          url,
          cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
        });
        expect(res.statusCode, `Expected 403 for ${url}`).toBe(403);
      }

      // Library A stream & cover art succeed for alice
      const streamARes = await app.inject({
        method: 'GET',
        url: `/api/stream/${encodeURIComponent(trackAId)}`,
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(streamARes.statusCode).toBe(200);

      const coverARes = await app.inject({
        method: 'GET',
        url: `/api/v1/cover/${encodeURIComponent(albumAId)}`,
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(coverARes.statusCode).toBe(200);

      // 8. Verify OpenSubsonic (/rest/*) enforcement for alice via API key
      const subFoldersRes = await app.inject({
        method: 'GET',
        url: `/rest/getMusicFolders.view?f=json&v=1.16.1&c=vitest&apiKey=${encodeURIComponent(aliceApiKey)}`,
      });
      expect(subFoldersRes.statusCode).toBe(200);
      const subFolders = (
        subFoldersRes.json()['subsonic-response'] as {
          musicFolders: { musicFolder: Array<{ id: number; name: string }> };
        }
      ).musicFolders.musicFolder;
      const realSubFolders = subFolders.filter((f) => f.id < 9000);
      expect(realSubFolders).toEqual([{ id: 1, name: 'Library Alpha' }]);

      const subAlbumsRes = await app.inject({
        method: 'GET',
        url: `/rest/getAlbumList2.view?type=alphabeticalByName&f=json&v=1.16.1&c=vitest&apiKey=${encodeURIComponent(aliceApiKey)}`,
      });
      expect(subAlbumsRes.statusCode).toBe(200);
      const subAlbums = (
        subAlbumsRes.json()['subsonic-response'] as {
          albumList2: { album: Array<{ id: string }> };
        }
      ).albumList2.album;
      expect(subAlbums.map((a) => a.id)).toEqual([albumAId]);

      const subSearchRes = await app.inject({
        method: 'GET',
        url: `/rest/search3.view?query=Brass&f=json&v=1.16.1&c=vitest&apiKey=${encodeURIComponent(aliceApiKey)}`,
      });
      expect(subSearchRes.statusCode).toBe(200);
      const search3 = (
        subSearchRes.json()['subsonic-response'] as {
          searchResult3: {
            artist?: unknown[];
            album?: unknown[];
            song?: unknown[];
          };
        }
      ).searchResult3;
      expect(search3.artist ?? []).toHaveLength(0);
      expect(search3.album ?? []).toHaveLength(0);
      expect(search3.song ?? []).toHaveLength(0);

      const subStreamBRes = await app.inject({
        method: 'GET',
        url: `/rest/stream.view?id=${encodeURIComponent(trackBId)}&f=json&v=1.16.1&c=vitest&apiKey=${encodeURIComponent(aliceApiKey)}`,
      });
      expect(subStreamBRes.statusCode).toBe(200);
      const subStreamBBody = subStreamBRes.json()['subsonic-response'] as {
        status: string;
        error?: { code: number };
      };
      expect(subStreamBBody.status).toBe('failed');
      expect(subStreamBBody.error?.code).toBe(50);

      const subStreamARes = await app.inject({
        method: 'GET',
        url: `/rest/stream.view?id=${encodeURIComponent(trackAId)}&f=json&v=1.16.1&c=vitest&apiKey=${encodeURIComponent(aliceApiKey)}`,
      });
      expect(subStreamARes.statusCode).toBe(200);

      // 9. Admin still retains unrestricted access to both libraries
      const adminLibsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(adminLibsRes.statusCode).toBe(200);
      expect(
        (adminLibsRes.json().libraries as Array<{ id: string }>).length,
      ).toBe(2);

      // 9b. Restricted user enforcement on ratings, favorites, history, continue/progress, player state, scrobbling, and playlist ZIP
      const forbiddenPostChecks: Array<{
        method: 'GET' | 'POST' | 'PUT';
        url: string;
        payload?: Record<string, unknown>;
        expectedStatus: number;
      }> = [
        {
          method: 'PUT',
          url: `/api/v1/tracks/${encodeURIComponent(trackBId)}/rating`,
          payload: { rating: 4 },
          expectedStatus: 403,
        },
        {
          method: 'POST',
          url: '/api/v1/favorites',
          payload: { entityType: 'track', entityId: trackBId },
          expectedStatus: 403,
        },
        {
          method: 'POST',
          url: '/api/v1/favorites',
          payload: { entityType: 'album', entityId: albumBId },
          expectedStatus: 403,
        },
        {
          method: 'POST',
          url: '/api/v1/favorites',
          payload: { entityType: 'artist', entityId: artistBId },
          expectedStatus: 403,
        },
        {
          method: 'POST',
          url: '/api/v1/history',
          payload: { trackId: trackBId, completed: true, positionMs: 1000 },
          expectedStatus: 403,
        },
        {
          method: 'POST',
          url: '/api/v1/history/progress',
          payload: {
            trackId: trackBId,
            positionMs: 1000,
            durationMs: 10000,
          },
          expectedStatus: 403,
        },
        {
          method: 'PUT',
          url: '/api/v1/player/state',
          payload: {
            currentTrackId: trackBId,
            positionMs: 500,
            queueTrackIds: [trackBId],
          },
          expectedStatus: 403,
        },
        {
          method: 'POST',
          url: '/api/v1/scrobbling/playing-now',
          payload: { trackId: trackBId },
          expectedStatus: 403,
        },
      ];
      for (const check of forbiddenPostChecks) {
        const res = await app.inject({
          method: check.method,
          url: check.url,
          cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
          ...(check.payload ? { payload: check.payload } : {}),
        });
        expect(
          res.statusCode,
          `Expected ${String(check.expectedStatus)} for ${check.method} ${check.url}`,
        ).toBe(check.expectedStatus);
      }

      // Direct repo-seeded forbidden state is filtered out on GET endpoints
      expect(activeDb).toBeDefined();
      if (!activeDb) return;
      const repos = createRepositories(activeDb);
      repos.ratings.setTrackRating(aliceId, trackBId, 5);
      repos.favorites.star({
        userId: aliceId,
        entityType: 'track',
        targetId: trackBId,
      });
      repos.playHistory.recordPlay({
        userId: aliceId,
        trackId: trackBId,
        completed: true,
        positionMs: 1000,
      });
      repos.playbackState.saveTrackProgress({
        userId: aliceId,
        trackId: trackBId,
        positionMs: 1000,
        durationMs: 10000,
      });
      repos.playbackState.saveUserPlayQueue({
        userId: aliceId,
        currentTrackId: trackBId,
        positionMs: 1000,
        queueTrackIds: [trackAId, trackBId],
      });

      const aliceRatingsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/ratings',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceRatingsRes.statusCode).toBe(200);
      expect(aliceRatingsRes.json().ratings).toEqual([]);

      const aliceFavsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/favorites',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceFavsRes.statusCode).toBe(200);
      expect(aliceFavsRes.json().tracks).toEqual([]);
      expect(aliceFavsRes.json().favorites).toEqual([]);

      const aliceHistoryRes = await app.inject({
        method: 'GET',
        url: '/api/v1/history',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceHistoryRes.statusCode).toBe(200);
      expect(aliceHistoryRes.json().items).toEqual([]);

      const aliceContinueRes = await app.inject({
        method: 'GET',
        url: '/api/v1/history/continue',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceContinueRes.statusCode).toBe(200);
      expect(aliceContinueRes.json().items).toEqual([]);

      const alicePlayerStateRes = await app.inject({
        method: 'GET',
        url: '/api/v1/player/state',
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(alicePlayerStateRes.statusCode).toBe(200);
      expect(alicePlayerStateRes.json().currentTrackId).toBeNull();
      expect(alicePlayerStateRes.json().queueTrackIds).toEqual([trackAId]);

      // Public playlist containing only forbidden Library B track cannot be ZIP-downloaded by alice
      const restrictedPl = repos.playlists.createPlaylist({
        ownerUserId: adminId,
        name: 'Forbidden Brass Mix',
        isPublic: true,
      });
      repos.playlists.addTrack(restrictedPl.id, trackBId);
      const plZipRes = await app.inject({
        method: 'GET',
        url: `/api/v1/playlists/${encodeURIComponent(restrictedPl.id)}/download`,
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(plZipRes.statusCode).toBe(403);

      // 10. Switching alice back to mode: 'all' restores access to Library B
      const restoreAliceRes = await app.inject({
        method: 'PUT',
        url: `/api/admin/users/${aliceId}/libraries`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { mode: 'all', libraryIds: [] },
      });
      expect(restoreAliceRes.statusCode).toBe(200);
      expect(restoreAliceRes.json()).toEqual({
        userId: aliceId,
        mode: 'all',
        libraryIds: [],
      });

      const aliceTrackBAfterRestore = await app.inject({
        method: 'GET',
        url: `/api/v1/tracks/${encodeURIComponent(trackBId)}`,
        cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      });
      expect(aliceTrackBAfterRestore.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
