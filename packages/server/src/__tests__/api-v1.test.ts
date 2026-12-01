import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildOpenApiV1Spec, parseEnvConfig } from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import {
  createSyntheticPngBuffer,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import { createSonoraApiClient } from '../../../web/src/client.js';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const openApiSnapshotPath = path.resolve(
  currentDir,
  '../../../../docs/api/openapi.v1.json',
);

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

describe('@sonora/server REST API v1 & OpenAPI 3.1', () => {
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
          retryDelay: 100,
        });
      }
    }
  });

  it('serves GET /api/v1/openapi.json matching committed docs/api/openapi.v1.json snapshot', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/openapi.json',
    });

    expect(res.statusCode).toBe(200);
    const liveSpec = res.json() as unknown;
    expect(liveSpec).toEqual(buildOpenApiV1Spec(config.APP_NAME));

    const committedSnapshot = JSON.parse(
      fs.readFileSync(openApiSnapshotPath, 'utf8'),
    ) as unknown;
    expect(liveSpec).toEqual(committedSnapshot);

    await app.close();
  });

  it('scans a library via admin API, paginates catalog with cursors, searches via FTS5, and serves cover art', async () => {
    const libraryDir = makeTempDir('sonora-v1-lib-');
    const coverCacheDir = makeTempDir('sonora-v1-covers-');
    const transcodeCacheDir = makeTempDir('sonora-v1-tc-');

    const coverPng = createSyntheticPngBuffer();
    writeSyntheticAudioFile(path.join(libraryDir, 'Solaris/01 - Aurora.wav'), {
      title: 'Aurora Horizon',
      artists: ['Solaris Ensemble'],
      albumArtist: 'Solaris Ensemble',
      album: 'Northern Lights',
      trackNumber: 1,
      discNumber: 1,
      year: 2024,
      genres: ['Ambient'],
      pictureBytes: coverPng,
    });
    writeSyntheticAudioFile(path.join(libraryDir, 'Solaris/02 - Zenith.wav'), {
      title: 'Zenith Pulse',
      artists: ['Solaris Ensemble'],
      albumArtist: 'Solaris Ensemble',
      album: 'Northern Lights',
      trackNumber: 2,
      discNumber: 1,
      year: 2024,
      genres: ['Electronic'],
    });
    writeSyntheticAudioFile(path.join(libraryDir, 'Vega/01 - Nocturne.wav'), {
      title: 'Midnight Nocturne',
      artists: ['Vega Quartet'],
      albumArtist: 'Vega Quartet',
      album: 'Acoustic Sessions',
      trackNumber: 1,
      discNumber: 1,
      year: 2023,
      genres: ['Classical'],
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'false',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'admin',
        password: 'AdminPassword123!',
      },
    });
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    // 1. Admin creates library and triggers scan
    const createLibRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        name: 'Studio Collection',
        rootPath: libraryDir,
      },
    });
    expect(createLibRes.statusCode).toBe(201);
    const libraryId = (createLibRes.json() as { library: { id: string } })
      .library.id;

    const scanRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/libraries/${libraryId}/scan`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { waitForCompletion: true },
    });
    expect(scanRes.statusCode).toBe(200);
    const scanRun = (
      scanRes.json() as { scanRun: { id: string; tracksAdded: number } }
    ).scanRun;
    expect(scanRun.tracksAdded).toBe(3);

    const listScansRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/scans',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(listScansRes.statusCode).toBe(200);
    expect(listScansRes.json().scanRuns.length).toBe(1);

    // 2. Cursor pagination over tracks (limit=2 -> page 1 has 2 items + nextCursor, page 2 has 1 item + null nextCursor)
    const tracksPage1 = await app.inject({
      method: 'GET',
      url: '/api/v1/tracks?limit=2',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(tracksPage1.statusCode).toBe(200);
    const p1Body = tracksPage1.json() as {
      items: Array<{ id: string; title: string }>;
      nextCursor: string | null;
    };
    expect(p1Body.items.length).toBe(2);
    expect(p1Body.nextCursor).toBeTruthy();

    const tracksPage2 = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks?limit=2&cursor=${encodeURIComponent(p1Body.nextCursor ?? '')}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(tracksPage2.statusCode).toBe(200);
    const p2Body = tracksPage2.json() as {
      items: Array<{ id: string; title: string }>;
      nextCursor: string | null;
    };
    expect(p2Body.items.length).toBe(1);
    expect(p2Body.nextCursor).toBeNull();

    const allTrackIds = new Set([
      ...p1Body.items.map((t) => t.id),
      ...p2Body.items.map((t) => t.id),
    ]);
    expect(allTrackIds.size).toBe(3);

    // 3. Genres list with trackCount
    const genresRes = await app.inject({
      method: 'GET',
      url: '/api/v1/genres',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(genresRes.statusCode).toBe(200);
    const genres = (
      genresRes.json() as {
        genres: Array<{ name: string; trackCount: number }>;
      }
    ).genres;
    expect(genres.map((g) => g.name)).toEqual([
      'Ambient',
      'Classical',
      'Electronic',
    ]);

    // 4. Full-text search via SQLite FTS5
    const searchRes = await app.inject({
      method: 'GET',
      url: '/api/v1/search?q=Aurora',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(searchRes.statusCode).toBe(200);
    const searchBody = searchRes.json() as {
      tracks: Array<{ id: string; title: string; albumId: string }>;
    };
    expect(searchBody.tracks.length).toBe(1);
    expect(searchBody.tracks[0]?.title).toBe('Aurora Horizon');

    // 5. Artist and Album detail endpoints
    const albumsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/albums',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    const albums = (albumsRes.json() as { items: Array<{ id: string }> }).items;
    expect(albums.length).toBe(2);

    const auroraAlbumId = searchBody.tracks[0]?.albumId ?? '';
    const albumDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/albums/${auroraAlbumId}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(albumDetailRes.statusCode).toBe(200);
    expect(albumDetailRes.json().tracks.length).toBe(2);

    // 6. Cover art endpoint (200 OK + ETag + 304 Not Modified)
    const coverRes = await app.inject({
      method: 'GET',
      url: `/api/v1/cover/${auroraAlbumId}?size=256`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(coverRes.statusCode).toBe(200);
    expect(coverRes.rawPayload.length).toBeGreaterThan(50);
    const coverEtag = coverRes.headers.etag as string;
    expect(coverEtag).toBeTruthy();

    const cover304 = await app.inject({
      method: 'GET',
      url: `/api/v1/cover/${auroraAlbumId}?size=256`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      headers: { 'if-none-match': coverEtag },
    });
    expect(cover304.statusCode).toBe(304);

    await app.close();
  });

  it('enforces multi-user playlist ownership, atomic reordering, favorites, play history, and typed web client', async () => {
    const libraryDir = makeTempDir('sonora-v1-users-lib-');
    writeSyntheticAudioFile(path.join(libraryDir, 'track-a.wav'), {
      title: 'Track Alpha',
      artists: ['Alpha Artist'],
      album: 'Alpha Album',
      trackNumber: 1,
    });
    writeSyntheticAudioFile(path.join(libraryDir, 'track-b.wav'), {
      title: 'Track Beta',
      artists: ['Beta Artist'],
      album: 'Beta Album',
      trackNumber: 2,
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      COVER_CACHE_DIR: makeTempDir('sonora-v1-users-cov-'),
      TRANSCODE_CACHE_DIR: makeTempDir('sonora-v1-users-tc-'),
      AUDIO_ANALYSIS_ENABLED: 'false',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // Setup admin (Alice) and create user (Bob)
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: { username: 'alice', password: 'AlicePassword123!' },
    });
    const aliceCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      payload: {
        username: 'bob',
        password: 'BobPassword123!',
        roleName: 'user',
      },
    });
    const bobLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bob', password: 'BobPassword123!' },
    });
    const bobCookie =
      extractCookieValue(bobLogin.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    // Issue an API key for Alice and wire createSonoraApiClient using app.inject
    const keyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      cookies: { [SESSION_COOKIE_NAME]: aliceCookie },
      payload: { label: 'Typed Web Client' },
    });
    const { apiKey } = keyRes.json() as { apiKey: string };

    const injectFetch: typeof fetch = async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const headersObj: Record<string, string> = {};
      if (init?.headers) {
        const h = new Headers(init.headers);
        h.forEach((v, k) => {
          headersObj[k] = v;
        });
      }
      const method = (init?.method ?? 'GET') as
        'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      const res = await app.inject(
        typeof init?.body === 'string'
          ? {
              method,
              url: urlStr,
              headers: headersObj,
              payload: init.body,
            }
          : {
              method,
              url: urlStr,
              headers: headersObj,
            },
      );
      return new Response(res.body, {
        status: res.statusCode,
        headers: { 'content-type': 'application/json' },
      });
    };

    const aliceClient = createSonoraApiClient({
      fetchImpl: injectFetch,
      apiKey,
    });

    const { library } = await aliceClient.adminCreateLibrary({
      name: 'Shared Lib',
      rootPath: libraryDir,
      isEnabled: true,
    });
    await aliceClient.adminTriggerScan(library.id, true);

    const tracksPage = await aliceClient.listTracks();
    expect(tracksPage.items.length).toBe(2);
    const track1 = tracksPage.items[0];
    const track2 = tracksPage.items[1];
    expect(track1).toBeDefined();
    expect(track2).toBeDefined();
    if (!track1 || !track2) {
      throw new Error('Expected two tracks');
    }

    // Alice creates a private playlist, adds both tracks, and reorders them
    const { playlist } = await aliceClient.createPlaylist({
      name: 'Alice Private Mix',
      description: 'Late night coding',
      isPublic: false,
    });

    const added1 = await aliceClient.addPlaylistTrack(playlist.id, track1.id);
    const added2 = await aliceClient.addPlaylistTrack(playlist.id, track2.id);

    // Bob cannot view or modify Alice's private playlist (403 Forbidden)
    const bobGetPrivate = await app.inject({
      method: 'GET',
      url: `/api/v1/playlists/${playlist.id}`,
      cookies: { [SESSION_COOKIE_NAME]: bobCookie },
    });
    expect(bobGetPrivate.statusCode).toBe(403);

    const bobPatchPrivate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/playlists/${playlist.id}`,
      cookies: { [SESSION_COOKIE_NAME]: bobCookie },
      payload: { name: 'Hijacked' },
    });
    expect(bobPatchPrivate.statusCode).toBe(403);

    // Alice reorders tracks [added2, added1]
    const reordered = await aliceClient.reorderPlaylistTracks(playlist.id, [
      added2.entry.id,
      added1.entry.id,
    ]);
    expect(reordered.entries.map((e) => e.track.id)).toEqual([
      track2.id,
      track1.id,
    ]);

    // Alice makes playlist public -> Bob can now view it, but still cannot delete entries
    await aliceClient.updatePlaylist(playlist.id, { isPublic: true });
    const bobGetPublic = await app.inject({
      method: 'GET',
      url: `/api/v1/playlists/${playlist.id}`,
      cookies: { [SESSION_COOKIE_NAME]: bobCookie },
    });
    expect(bobGetPublic.statusCode).toBe(200);

    const bobDeleteEntry = await app.inject({
      method: 'DELETE',
      url: `/api/v1/playlists/${playlist.id}/tracks/${added2.entry.id}`,
      cookies: { [SESSION_COOKIE_NAME]: bobCookie },
    });
    expect(bobDeleteEntry.statusCode).toBe(403);

    // Alice removes first entry and verifies remaining entry is re-indexed to position 0
    await aliceClient.removePlaylistTrack(playlist.id, added2.entry.id);
    const afterRemove = await aliceClient.getPlaylist(playlist.id);
    expect(afterRemove.entries.length).toBe(1);
    expect(afterRemove.entries[0]?.entry.position).toBe(0);

    // Favorites & Play History via typed client
    await aliceClient.starEntity('track', track1.id);
    const favs = await aliceClient.listFavorites();
    expect(favs.tracks.map((t) => t.id)).toEqual([track1.id]);

    await aliceClient.unstarEntity('track', track1.id);
    const favsAfter = await aliceClient.listFavorites();
    expect(favsAfter.tracks.length).toBe(0);

    await aliceClient.recordPlay({
      trackId: track1.id,
      completed: true,
      positionMs: 1200,
      clientName: 'Sonora Web',
    });
    const history = await aliceClient.listHistory();
    expect(history.items.length).toBe(1);
    expect(history.items[0]?.track.id).toBe(track1.id);

    await app.close();
  });

  it('supports PATCH libraries, disabled-library invisibility, folder browsing, SQL catalog filters/sorting, continue-listening progress, and player queue state', async () => {
    const libDir1 = makeTempDir('sonora-plex-lib1-');
    const libDir2 = makeTempDir('sonora-plex-lib2-');
    const coverPng = createSyntheticPngBuffer();

    writeSyntheticAudioFile(
      path.join(libDir1, 'Rock/1980 - Classic/01 - Opening Riff.wav'),
      {
        title: 'Opening Riff',
        artists: ['Electric Stones'],
        albumArtist: 'Electric Stones',
        album: 'Classic Cuts',
        trackNumber: 1,
        year: 1980,
        genres: ['Rock'],
        pictureBytes: coverPng,
      },
    );
    writeSyntheticAudioFile(
      path.join(libDir1, 'Compilations/01 - Various Hit.wav'),
      {
        title: 'Festival Anthem',
        artists: ['Guest Star'],
        albumArtist: 'Various Artists',
        album: 'Summer Hits',
        compilation: true,
        trackNumber: 1,
        year: 2024,
        genres: ['Pop'],
      },
    );
    writeSyntheticAudioFile(path.join(libDir2, 'Ambient/01 - Drift.wav'), {
      title: 'Subzero Drift',
      artists: ['Glacier Synth'],
      albumArtist: 'Glacier Synth',
      album: 'Arctic Field',
      trackNumber: 1,
      year: 2022,
      genres: ['Ambient'],
      durationMs: 120_000,
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      COVER_CACHE_DIR: makeTempDir('sonora-plex-cov-'),
      TRANSCODE_CACHE_DIR: makeTempDir('sonora-plex-tc-'),
      AUDIO_ANALYSIS_ENABLED: 'false',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: { username: 'admin', password: 'AdminPassword123!' },
    });
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    // Create and scan two separate libraries
    const lib1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { name: 'Rock & Pop Vault', rootPath: libDir1, isEnabled: true },
    });
    expect(lib1Res.statusCode).toBe(201);
    const lib1Id = (lib1Res.json() as { library: { id: string } }).library.id;

    const lib2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { name: 'Ambient Vault', rootPath: libDir2, isEnabled: true },
    });
    expect(lib2Res.statusCode).toBe(201);
    const lib2Id = (lib2Res.json() as { library: { id: string } }).library.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/admin/libraries/${lib1Id}/scan`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { waitForCompletion: true },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/admin/libraries/${lib2Id}/scan`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { waitForCompletion: true },
    });

    // 1. Public library summaries
    const publicLibsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(publicLibsRes.statusCode).toBe(200);
    const publicLibs = publicLibsRes.json().libraries as Array<{
      id: string;
      name: string;
      trackCount: number;
      albumCount: number;
    }>;
    expect(publicLibs).toHaveLength(2);
    expect(publicLibs.find((l) => l.id === lib1Id)?.trackCount).toBe(2);
    expect(publicLibs.find((l) => l.id === lib2Id)?.trackCount).toBe(1);

    // 2. Folder browse & path traversal rejection
    const foldersRootRes = await app.inject({
      method: 'GET',
      url: `/api/v1/folders?libraryId=${lib1Id}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(foldersRootRes.statusCode).toBe(200);
    const foldersRoot = foldersRootRes.json() as {
      directories: Array<{ name: string; relativePath: string }>;
    };
    expect(foldersRoot.directories.map((d) => d.name).sort()).toEqual([
      'Compilations',
      'Rock',
    ]);

    const foldersSubRes = await app.inject({
      method: 'GET',
      url: `/api/v1/folders?libraryId=${lib1Id}&path=Rock/1980%20-%20Classic`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(foldersSubRes.statusCode).toBe(200);
    expect(foldersSubRes.json().tracks).toHaveLength(1);
    const rockTrack = foldersSubRes.json().tracks[0] as {
      id: string;
      albumId: string;
    };

    const traversalFolderRes = await app.inject({
      method: 'GET',
      url: `/api/v1/folders?libraryId=${lib1Id}&path=../etc`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect([400, 403]).toContain(traversalFolderRes.statusCode);

    // 3. SQL filters: year, isCompilation, libraryId, q, sortBy & offset pagination
    const yearAlbumsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/albums?year=1980',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(yearAlbumsRes.statusCode).toBe(200);
    expect(
      (yearAlbumsRes.json().items as Array<{ title: string }>).map(
        (a) => a.title,
      ),
    ).toEqual(['Classic Cuts']);

    const compAlbumsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/albums?isCompilation=true',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(
      (compAlbumsRes.json().items as Array<{ title: string }>).map(
        (a) => a.title,
      ),
    ).toEqual(['Summer Hits']);

    const sortedAlbumsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/albums?sortBy=year',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(sortedAlbumsRes.statusCode).toBe(200);
    expect(
      (sortedAlbumsRes.json().items as Array<{ title: string }>).map(
        (a) => a.title,
      ),
    ).toEqual(['Summer Hits', 'Arctic Field', 'Classic Cuts']);

    const lib2TracksRes = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks?libraryId=${lib2Id}&q=Subzero&sortBy=alphabetical`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(lib2TracksRes.statusCode).toBe(200);
    expect(lib2TracksRes.json().items).toHaveLength(1);
    const driftTrackId = (lib2TracksRes.json().items[0] as { id: string }).id;

    // 4. PATCH library (rename + disable) -> verify total invisibility across REST catalog, cover & stream
    const patchDisableRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/libraries/${lib1Id}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { name: 'Rock & Pop Renamed', isEnabled: false },
    });
    expect(patchDisableRes.statusCode).toBe(200);
    expect(patchDisableRes.json().library.name).toBe('Rock & Pop Renamed');
    expect(patchDisableRes.json().library.isEnabled).toBe(false);

    const visibleLibsAfterDisable = await app.inject({
      method: 'GET',
      url: '/api/v1/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(
      (visibleLibsAfterDisable.json().libraries as Array<{ id: string }>).map(
        (l) => l.id,
      ),
    ).toEqual([lib2Id]);

    const tracksAfterDisable = await app.inject({
      method: 'GET',
      url: '/api/v1/tracks',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(
      (tracksAfterDisable.json().items as Array<{ id: string }>).map(
        (t) => t.id,
      ),
    ).toEqual([driftTrackId]);

    const disabledCoverRes = await app.inject({
      method: 'GET',
      url: `/api/v1/cover/${rockTrack.albumId}?size=256`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(disabledCoverRes.statusCode).toBe(404);

    const disabledStreamRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${rockTrack.id}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(disabledStreamRes.statusCode).toBe(404);

    // Re-enable library -> visible again
    const patchEnableRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/libraries/${lib1Id}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { isEnabled: true },
    });
    expect(patchEnableRes.statusCode).toBe(200);

    // 5. Playback progress / continue listening & cross-device queue state
    const progressRes = await app.inject({
      method: 'POST',
      url: '/api/v1/history/progress',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        trackId: driftTrackId,
        positionMs: 42_500,
        durationMs: 120_000,
      },
    });
    expect(progressRes.statusCode).toBe(200);
    expect(progressRes.json().progress.trackId).toBe(driftTrackId);
    expect(progressRes.json().progress.positionMs).toBe(42_500);
    expect(progressRes.json().progress.durationMs).toBe(120_000);

    const continueRes = await app.inject({
      method: 'GET',
      url: '/api/v1/history/continue?limit=10',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(continueRes.statusCode).toBe(200);
    expect(continueRes.json().items).toHaveLength(1);
    expect(continueRes.json().items[0].track.id).toBe(driftTrackId);

    const saveQueueRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/player/state',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        currentTrackId: rockTrack.id,
        positionMs: 15_000,
        queueTrackIds: [rockTrack.id, driftTrackId],
        clientName: 'Sonora PWA Desktop',
      },
    });
    expect(saveQueueRes.statusCode).toBe(200);
    expect(saveQueueRes.json().queueTracks).toHaveLength(2);

    const getQueueRes = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(getQueueRes.statusCode).toBe(200);
    expect(getQueueRes.json().currentTrackId).toBe(rockTrack.id);
    expect(getQueueRes.json().positionMs).toBe(15_000);
    expect(getQueueRes.json().updatedByClient).toBe('Sonora PWA Desktop');

    await app.close();
  });

  it('filters tracks, albums, and artists by audio quality (hires, lossless, lossy) in SQL', async () => {
    const libraryDir = makeTempDir('sonora-v1-quality-');
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: libraryDir,
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: { username: 'qualityadmin', password: 'QualityPassword123!' },
    });
    expect(setupRes.statusCode).toBe(201);
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    const { createRepositories } = await import('@sonora/db');
    const repos = createRepositories(activeDb);
    const lib = repos.libraries.createLibrary({
      name: 'Quality Lab',
      rootPath: libraryDir,
      isEnabled: true,
    });

    const aHiRes = repos.catalog.upsertArtist({ name: 'HiRes Artist' });
    const aCd = repos.catalog.upsertArtist({ name: 'CD Lossless Artist' });
    const aMp3 = repos.catalog.upsertArtist({ name: 'MP3 Artist' });

    const alHiRes = repos.catalog.upsertAlbum({
      title: 'Studio Master 24/96',
      albumArtistId: aHiRes.id,
      releaseYear: 2025,
    });
    const alCd = repos.catalog.upsertAlbum({
      title: 'CD Edition 16/44',
      albumArtistId: aCd.id,
      releaseYear: 2024,
    });
    const alMp3 = repos.catalog.upsertAlbum({
      title: 'Portable MP3 Mix',
      albumArtistId: aMp3.id,
      releaseYear: 2023,
    });

    repos.catalog.upsertTrack({
      libraryId: lib.id,
      filePath: 'hires/01.flac',
      fileSizeBytes: 50_000_000,
      fileMtimeMs: Date.now(),
      fileHashSha256: 'hash-hires',
      title: 'Master Track',
      albumId: alHiRes.id,
      primaryArtistId: aHiRes.id,
      durationMs: 240_000,
      codec: 'flac',
      container: 'FLAC',
      sampleRateHz: 96_000,
      bitsPerSample: 24,
      bitrateKbps: 2800,
    });
    repos.catalog.upsertTrack({
      libraryId: lib.id,
      filePath: 'cd/01.flac',
      fileSizeBytes: 25_000_000,
      fileMtimeMs: Date.now(),
      fileHashSha256: 'hash-cd',
      title: 'CD Track',
      albumId: alCd.id,
      primaryArtistId: aCd.id,
      durationMs: 200_000,
      codec: 'flac',
      container: 'FLAC',
      sampleRateHz: 44_100,
      bitsPerSample: 16,
      bitrateKbps: 900,
    });
    repos.catalog.upsertTrack({
      libraryId: lib.id,
      filePath: 'mp3/01.mp3',
      fileSizeBytes: 6_000_000,
      fileMtimeMs: Date.now(),
      fileHashSha256: 'hash-mp3',
      title: 'Compressed Track',
      albumId: alMp3.id,
      primaryArtistId: aMp3.id,
      durationMs: 180_000,
      codec: 'mp3',
      container: 'MP3',
      sampleRateHz: 44_100,
      bitsPerSample: null,
      bitrateKbps: 320,
    });

    const check = async (
      endpoint: string,
      quality: 'hires' | 'lossless' | 'lossy',
    ): Promise<string[]> => {
      const res = await app.inject({
        method: 'GET',
        url: `${endpoint}?quality=${quality}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        items: Array<{ title?: string; name?: string }>;
      };
      return body.items.map((it) => it.title ?? it.name ?? '').sort();
    };

    expect(await check('/api/v1/tracks', 'hires')).toEqual(['Master Track']);
    expect(await check('/api/v1/tracks', 'lossless')).toEqual([
      'CD Track',
      'Master Track',
    ]);
    expect(await check('/api/v1/tracks', 'lossy')).toEqual([
      'Compressed Track',
    ]);

    expect(await check('/api/v1/albums', 'hires')).toEqual([
      'Studio Master 24/96',
    ]);
    expect(await check('/api/v1/albums', 'lossless')).toEqual([
      'CD Edition 16/44',
      'Studio Master 24/96',
    ]);
    expect(await check('/api/v1/albums', 'lossy')).toEqual([
      'Portable MP3 Mix',
    ]);

    expect(await check('/api/v1/artists', 'hires')).toEqual(['HiRes Artist']);
    expect(await check('/api/v1/artists', 'lossless')).toEqual([
      'CD Lossless Artist',
      'HiRes Artist',
    ]);
    expect(await check('/api/v1/artists', 'lossy')).toEqual(['MP3 Artist']);

    await app.close();
  });
});
