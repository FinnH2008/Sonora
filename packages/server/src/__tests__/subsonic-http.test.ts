import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import {
  createSyntheticPngBuffer,
  scanLibrary,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import { buildServer } from '../app.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';

interface SubsonicJsonEnvelope {
  'subsonic-response': {
    status: 'ok' | 'failed';
    version: string;
    type: string;
    serverVersion: string;
    openSubsonic: boolean;
    error?: {
      code: number;
      message: string;
    };
    [key: string]: unknown;
  };
}

describe('OpenSubsonic API adapter (/rest/*)', () => {
  let tmpDir: string;
  let musicRoot: string;
  let coverCacheDir: string;
  let transcodeCacheDir: string;
  let db: SqliteDatabase;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-subsonic-test-'));
    musicRoot = path.join(tmpDir, 'music');
    coverCacheDir = path.join(tmpDir, 'covers');
    transcodeCacheDir = path.join(tmpDir, 'transcodes');
    fs.mkdirSync(musicRoot, { recursive: true });
    fs.mkdirSync(coverCacheDir, { recursive: true });
    fs.mkdirSync(transcodeCacheDir, { recursive: true });

    db = createDatabase(':memory:');
    runMigrations(db);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  });

  it('supports OpenSubsonic apiKey, enc:<hex> password, formPost, XML/JSON, and rejects legacy t+s with code 41', async () => {
    const coverPng = createSyntheticPngBuffer();
    const track1Path = path.join(
      musicRoot,
      'The Beatles',
      'Abbey Road',
      '01 - Come Together.wav',
    );
    const track2Path = path.join(musicRoot, 'Bicep', 'Isles', '01 - Atlas.wav');

    writeSyntheticAudioFile(track1Path, {
      durationMs: 250,
      frequencyHz: 440,
      title: 'Come Together',
      artists: ['The Beatles'],
      albumArtist: 'The Beatles',
      album: 'Abbey Road',
      trackNumber: 1,
      discNumber: 1,
      year: 1969,
      genres: ['Rock'],
      replaygainTrackGainDb: -6.2,
      replaygainTrackPeak: 0.95,
      pictureBytes: coverPng,
    });

    writeSyntheticAudioFile(track2Path, {
      durationMs: 300,
      frequencyHz: 523.25,
      title: 'Atlas',
      artists: ['Bicep'],
      albumArtist: 'Bicep',
      album: 'Isles',
      trackNumber: 1,
      discNumber: 1,
      year: 2021,
      genres: ['Electronic'],
      pictureBytes: coverPng,
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      MUSIC_DIR: musicRoot,
      DATA_DIR: tmpDir,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
    });

    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Main Music Folder',
      rootPath: musicRoot,
    });
    await scanLibrary(repos, lib.id, { coverCacheDir });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // 1. Setup admin user and create an API key + regular user
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'admin',
        password: 'AdminPassword123!',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const sessionCookie = setupRes.cookies.find(
      (c) => c.name === 'sonora_session',
    );
    const csrfCookie = setupRes.cookies.find((c) => c.name === 'sonora_csrf');
    const cookieHeader = `sonora_session=${String(sessionCookie?.value)}; sonora_csrf=${String(csrfCookie?.value)}`;

    const keyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: {
        cookie: cookieHeader,
        'x-csrf-token': String(csrfCookie?.value),
      },
      payload: { label: 'iOS Subsonic Client' },
    });
    expect(keyRes.statusCode).toBe(201);
    const { apiKey: rawKey } = keyRes.json<{ apiKey: string }>();

    const createListenerRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: {
        cookie: cookieHeader,
        'x-csrf-token': String(csrfCookie?.value),
      },
      payload: {
        username: 'listener',
        password: 'ListenerPassword123!',
        roleName: 'user',
      },
    });
    expect(createListenerRes.statusCode).toBe(201);

    // 2. Reject legacy MD5 token + salt (`t` and `s`) with Subsonic error code 41
    const legacyRes = await app.inject({
      method: 'GET',
      url: '/rest/ping.view?u=admin&t=deadbeef&s=123456&v=1.16.1&c=Amperfy&f=json',
    });
    expect(legacyRes.statusCode).toBe(200);
    const legacyBody = legacyRes.json<SubsonicJsonEnvelope>();
    expect(legacyBody['subsonic-response'].status).toBe('failed');
    expect(legacyBody['subsonic-response'].error?.code).toBe(41);

    // 3. Ping with XML (default format) via apiKey
    const xmlPingRes = await app.inject({
      method: 'GET',
      url: `/rest/ping.view?apiKey=${encodeURIComponent(rawKey)}&v=1.16.1&c=Symfonium`,
    });
    expect(xmlPingRes.statusCode).toBe(200);
    expect(xmlPingRes.headers['content-type']).toContain('application/xml');
    expect(xmlPingRes.body).toContain('status="ok"');
    expect(xmlPingRes.body).toContain('openSubsonic="true"');

    // 4. Ping with enc:<hex> password and formPost (`POST /rest/ping`)
    const hexPass = Buffer.from('ListenerPassword123!', 'utf8').toString('hex');
    const formPostRes = await app.inject({
      method: 'POST',
      url: '/rest/ping',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: `u=listener&p=enc:${hexPass}&v=1.16.1&c=Tempo&f=json`,
    });
    expect(formPostRes.statusCode).toBe(200);
    const formPostBody = formPostRes.json<SubsonicJsonEnvelope>();
    expect(formPostBody['subsonic-response'].status).toBe('ok');

    // 5. getOpenSubsonicExtensions & getLicense
    const extRes = await app.inject({
      method: 'GET',
      url: `/rest/getOpenSubsonicExtensions.view?apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    const extBody = extRes.json<SubsonicJsonEnvelope>();
    expect(extBody['subsonic-response'].status).toBe('ok');
    expect(extBody['subsonic-response'].openSubsonicExtensions).toEqual([
      { name: 'apiKeyAuthentication', versions: [1] },
      { name: 'formPost', versions: [1] },
      { name: 'audioEffectPresets', versions: [1] },
      { name: 'songLyrics', versions: [1] },
    ]);

    const licenseRes = await app.inject({
      method: 'GET',
      url: `/rest/getLicense?apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    expect(
      licenseRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    // 6. getMusicFolders, getArtists, getArtist, getAlbum, getSong
    const foldersRes = await app.inject({
      method: 'GET',
      url: `/rest/getMusicFolders?apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    const foldersJson = foldersRes.json<SubsonicJsonEnvelope>();
    const musicFolders = foldersJson['subsonic-response'].musicFolders as {
      musicFolder: Array<{ id: number; name: string }>;
    };
    expect(musicFolders.musicFolder[0]).toEqual({
      id: 1,
      name: 'Main Music Folder',
    });
    expect(musicFolders.musicFolder.some((f) => f.id === 9002)).toBe(true);

    // Virtual quality musicFolderId=9002 (Lossless) returns WAV albums/tracks; 9003 (Komprimiert) returns 0
    const losslessAlbumsRes = await app.inject({
      method: 'GET',
      url: `/rest/getAlbumList2?type=alphabeticalByName&musicFolderId=9002&apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    const losslessAlbums = (
      losslessAlbumsRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .albumList2 as { album: Array<{ id: string }> }
    ).album;
    expect(losslessAlbums.length).toBeGreaterThan(0);

    const lossyAlbumsRes = await app.inject({
      method: 'GET',
      url: `/rest/getAlbumList2?type=alphabeticalByName&musicFolderId=9003&apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    const lossyAlbums = (
      lossyAlbumsRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .albumList2 as { album: Array<{ id: string }> }
    ).album;
    expect(lossyAlbums).toHaveLength(0);

    const lossyRandomRes = await app.inject({
      method: 'GET',
      url: `/rest/getRandomSongs?size=10&musicFolderId=9003&apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    const lossyRandom = (
      lossyRandomRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .randomSongs as { song: Array<{ id: string }> }
    ).song;
    expect(lossyRandom).toHaveLength(0);

    const artistsRes = await app.inject({
      method: 'GET',
      url: `/rest/getArtists.view?apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    const artistsJson = artistsRes.json<SubsonicJsonEnvelope>();
    const indexGroups = (
      artistsJson['subsonic-response'].artists as {
        index: Array<{
          name: string;
          artist: Array<{ id: string; name: string; albumCount: number }>;
        }>;
      }
    ).index;
    // Both 'Bicep' and 'The Beatles' (stripped 'The ') fall under 'B'!
    expect(indexGroups).toHaveLength(1);
    expect(indexGroups[0]?.name).toBe('B');
    expect(indexGroups[0]?.artist).toHaveLength(2);

    const beatlesId = indexGroups[0]?.artist.find(
      (a) => a.name === 'The Beatles',
    )?.id;
    expect(beatlesId).toBeDefined();

    const artistDetailRes = await app.inject({
      method: 'GET',
      url: `/rest/getArtist?apiKey=${encodeURIComponent(rawKey)}&id=${String(beatlesId)}&f=json`,
    });
    const artistDetail = artistDetailRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].artist as {
      id: string;
      name: string;
      album: Array<{ id: string; name: string }>;
    };
    expect(artistDetail.name).toBe('The Beatles');
    expect(artistDetail.album).toHaveLength(1);
    const abbeyRoadId = artistDetail.album[0]?.id;
    expect(abbeyRoadId).toBeDefined();

    const albumDetailRes = await app.inject({
      method: 'GET',
      url: `/rest/getAlbum?apiKey=${encodeURIComponent(rawKey)}&id=${String(abbeyRoadId)}&f=json`,
    });
    const albumDetail = albumDetailRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].album as {
      id: string;
      name: string;
      song: Array<{
        id: string;
        title: string;
        replayGain?: { trackGain?: number };
      }>;
    };
    expect(albumDetail.name).toBe('Abbey Road');
    expect(albumDetail.song).toHaveLength(1);
    const comeTogetherId = albumDetail.song[0]?.id;
    expect(comeTogetherId).toBeDefined();
    expect(albumDetail.song[0]?.replayGain?.trackGain).toBeCloseTo(-6.2);

    const songDetailRes = await app.inject({
      method: 'GET',
      url: `/rest/getSong?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}&f=json`,
    });
    const songDetail = songDetailRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].song as { id: string; title: string; artist: string };
    expect(songDetail.title).toBe('Come Together');
    expect(songDetail.artist).toBe('The Beatles');

    // 7. getAlbumList2 & search3
    const byGenreRes = await app.inject({
      method: 'GET',
      url: `/rest/getAlbumList2?apiKey=${encodeURIComponent(rawKey)}&type=byGenre&genre=Electronic&f=json`,
    });
    const byGenreAlbums = (
      byGenreRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .albumList2 as { album: Array<{ name: string }> }
    ).album;
    expect(byGenreAlbums.map((a) => a.name)).toEqual(['Isles']);

    const searchRes = await app.inject({
      method: 'GET',
      url: `/rest/search3?apiKey=${encodeURIComponent(rawKey)}&query=Atlas&f=json`,
    });
    const searchResult = searchRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].searchResult3 as {
      song: Array<{ title: string }>;
    };
    expect(searchResult.song.map((s) => s.title)).toEqual(['Atlas']);

    // 8. Star, getStarred2, unstar
    const starRes = await app.inject({
      method: 'GET',
      url: `/rest/star?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}&albumId=${String(abbeyRoadId)}&artistId=${String(beatlesId)}&f=json`,
    });
    expect(
      starRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const starred2Res = await app.inject({
      method: 'GET',
      url: `/rest/getStarred2?apiKey=${encodeURIComponent(rawKey)}&f=json`,
    });
    const starred2 = starred2Res.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].starred2 as {
      artist: Array<{ id: string }>;
      album: Array<{ id: string }>;
      song: Array<{ id: string }>;
    };
    expect(starred2.artist).toHaveLength(1);
    expect(starred2.album).toHaveLength(1);
    expect(starred2.song).toHaveLength(1);

    const unstarRes = await app.inject({
      method: 'GET',
      url: `/rest/unstar?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}&f=json`,
    });
    expect(
      unstarRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    // 9. Playlists CRUD (createPlaylist, getPlaylists, getPlaylist, updatePlaylist, deletePlaylist)
    const createPlRes = await app.inject({
      method: 'GET',
      url: `/rest/createPlaylist?apiKey=${encodeURIComponent(rawKey)}&name=Subsonic+Mix&songId=${String(comeTogetherId)}&f=json`,
    });
    const createdPl = createPlRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].playlist as { id: string; name: string; songCount: number };
    expect(createdPl.name).toBe('Subsonic Mix');
    expect(createdPl.songCount).toBe(1);

    const updatePlRes = await app.inject({
      method: 'GET',
      url: `/rest/updatePlaylist?apiKey=${encodeURIComponent(rawKey)}&playlistId=${createdPl.id}&name=Updated+Subsonic+Mix&comment=Roadtrip&public=true&f=json`,
    });
    expect(
      updatePlRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const getPlRes = await app.inject({
      method: 'GET',
      url: `/rest/getPlaylist?apiKey=${encodeURIComponent(rawKey)}&id=${createdPl.id}&f=json`,
    });
    const fetchedPl = getPlRes.json<SubsonicJsonEnvelope>()['subsonic-response']
      .playlist as {
      name: string;
      comment: string;
      public: boolean;
      entry: Array<{ id: string }>;
    };
    expect(fetchedPl.name).toBe('Updated Subsonic Mix');
    expect(fetchedPl.comment).toBe('Roadtrip');
    expect(fetchedPl.public).toBe(true);
    expect(fetchedPl.entry).toHaveLength(1);

    const delPlRes = await app.inject({
      method: 'GET',
      url: `/rest/deletePlaylist?apiKey=${encodeURIComponent(rawKey)}&id=${createdPl.id}&f=json`,
    });
    expect(
      delPlRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    // 10. Scrobble & verify recent/frequent albumList2
    const scrobbleRes = await app.inject({
      method: 'GET',
      url: `/rest/scrobble?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}&submission=true&c=Symfonium&f=json`,
    });
    expect(
      scrobbleRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const recentAlbumsRes = await app.inject({
      method: 'GET',
      url: `/rest/getAlbumList2?apiKey=${encodeURIComponent(rawKey)}&type=recent&f=json`,
    });
    const recentAlbums = (
      recentAlbumsRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .albumList2 as { album: Array<{ id: string }> }
    ).album;
    expect(recentAlbums.map((a) => a.id)).toEqual([abbeyRoadId]);

    // 11. getUser permission checks
    const userSelfRes = await app.inject({
      method: 'GET',
      url: `/rest/getUser?u=listener&p=enc:${hexPass}&username=listener&f=json`,
    });
    expect(
      userSelfRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const userForbiddenRes = await app.inject({
      method: 'GET',
      url: `/rest/getUser?u=listener&p=enc:${hexPass}&username=admin&f=json`,
    });
    const userForbiddenBody = userForbiddenRes.json<SubsonicJsonEnvelope>();
    expect(userForbiddenBody['subsonic-response'].status).toBe('failed');
    expect(userForbiddenBody['subsonic-response'].error?.code).toBe(50);

    // 12. stream (Range 206 + transcoding), download, and getCoverArt
    const streamRangeRes = await app.inject({
      method: 'GET',
      url: `/rest/stream?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}`,
      headers: {
        range: 'bytes=0-63',
      },
    });
    expect(streamRangeRes.statusCode).toBe(206);
    expect(streamRangeRes.rawPayload.length).toBe(64);
    expect(streamRangeRes.headers['x-replaygain-track-gain']).toBe('-6.20 dB');

    const streamTranscodeRes = await app.inject({
      method: 'GET',
      url: `/rest/stream?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}&format=mp3&maxBitRate=128`,
    });
    expect(streamTranscodeRes.statusCode).toBe(200);
    expect(streamTranscodeRes.headers['content-type']).toBe('audio/mpeg');
    expect(streamTranscodeRes.rawPayload.length).toBeGreaterThan(100);

    const downloadRes = await app.inject({
      method: 'GET',
      url: `/rest/download?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}`,
    });
    expect(downloadRes.statusCode).toBe(200);
    expect(downloadRes.headers['content-disposition']).toContain('attachment;');

    const coverRes = await app.inject({
      method: 'GET',
      url: `/rest/getCoverArt?apiKey=${encodeURIComponent(rawKey)}&id=${String(abbeyRoadId)}&size=256`,
    });
    expect(coverRes.statusCode).toBe(200);
    expect(coverRes.headers['content-type']).toContain('image/');
    expect(coverRes.rawPayload.length).toBeGreaterThan(32);

    // 13. HEAD /rest/stream and conditional 304 behavior
    const headRawRes = await app.inject({
      method: 'HEAD',
      url: `/rest/stream?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}`,
    });
    expect(headRawRes.statusCode).toBe(200);
    expect(headRawRes.rawPayload.length).toBe(0);
    const streamEtag = String(headRawRes.headers.etag ?? '');
    expect(streamEtag).toBeTruthy();

    const notModifiedRes = await app.inject({
      method: 'GET',
      url: `/rest/stream?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}`,
      headers: {
        'if-none-match': streamEtag,
      },
    });
    expect(notModifiedRes.statusCode).toBe(304);
    expect(notModifiedRes.rawPayload.length).toBe(0);

    const headTranscodeRes = await app.inject({
      method: 'HEAD',
      url: `/rest/stream?apiKey=${encodeURIComponent(rawKey)}&id=${String(comeTogetherId)}&format=opus&maxBitRate=96`,
    });
    expect(headTranscodeRes.statusCode).toBe(200);
    expect(headTranscodeRes.rawPayload.length).toBe(0);

    // 14. Brute-force account lockout & IP rate limit on OpenSubsonic u+p
    for (let i = 0; i < 5; i++) {
      const badLogin = await app.inject({
        method: 'GET',
        url: '/rest/ping?u=listener&p=wrong-password&f=json',
      });
      const body = badLogin.json<SubsonicJsonEnvelope>()['subsonic-response'];
      expect(body.status).toBe('failed');
      expect(body.error?.code).toBe(40);
    }

    // 6th attempt hits account lockout -> Subsonic error code 50
    const lockedSubsonicRes = await app.inject({
      method: 'GET',
      url: `/rest/ping?u=listener&p=enc:${hexPass}&f=json`,
    });
    const lockedBody =
      lockedSubsonicRes.json<SubsonicJsonEnvelope>()['subsonic-response'];
    expect(lockedBody.status).toBe('failed');
    expect(lockedBody.error?.code).toBe(50);

    // Continue failed invalid attempts from same IP until 15-failure window triggers IP rate limit (code 50)
    for (let i = 0; i < 10; i++) {
      await app.inject({
        method: 'GET',
        url: '/rest/ping?u=nonexistent-user&p=wrong&f=json',
      });
    }
    const rateLimitedRes = await app.inject({
      method: 'GET',
      url: '/rest/ping?u=nonexistent-user&p=wrong&f=json',
    });
    const rateLimitedBody =
      rateLimitedRes.json<SubsonicJsonEnvelope>()['subsonic-response'];
    expect(rateLimitedBody.status).toBe('failed');
    expect(rateLimitedBody.error?.code).toBe(50);

    await app.close();
  });

  it('supports directory browse, genres, metadata/similar endpoints, lyrics, ratings, play queue, scan status, disabled-library filtering, and apiKey rate limiting', async () => {
    const coverPng = createSyntheticPngBuffer();
    const alphaTrackPath = path.join(
      musicRoot,
      'ArtistAlpha',
      'AlbumOne',
      '01 - Alpha Song.wav',
    );
    const alphaRemixPath = path.join(
      musicRoot,
      'ArtistAlpha',
      'AlbumOne',
      'Bonus',
      '02 - Alpha Remix.wav',
    );
    const betaTrackPath = path.join(
      musicRoot,
      'ArtistBeta',
      'AlbumTwo',
      '01 - Beta Song.wav',
    );

    writeSyntheticAudioFile(alphaTrackPath, {
      durationMs: 250,
      frequencyHz: 440,
      title: 'Alpha Song',
      artists: ['ArtistAlpha'],
      albumArtist: 'ArtistAlpha',
      album: 'AlbumOne',
      trackNumber: 1,
      discNumber: 1,
      year: 2020,
      genres: ['Electronic'],
      mbArtistId: '11111111-1111-4111-8111-111111111111',
      mbAlbumId: '22222222-2222-4222-8222-222222222222',
      lyrics: '[00:01.00] Alpha line one\n[00:02.50] Alpha chorus',
      pictureBytes: coverPng,
    });

    writeSyntheticAudioFile(alphaRemixPath, {
      durationMs: 240,
      frequencyHz: 493.88,
      title: 'Alpha Remix',
      artists: ['ArtistAlpha'],
      albumArtist: 'ArtistAlpha',
      album: 'AlbumOne',
      trackNumber: 2,
      discNumber: 1,
      year: 2020,
      genres: ['Ambient'],
      pictureBytes: coverPng,
    });

    writeSyntheticAudioFile(betaTrackPath, {
      durationMs: 260,
      frequencyHz: 523.25,
      title: 'Beta Song',
      artists: ['ArtistBeta'],
      albumArtist: 'ArtistBeta',
      album: 'AlbumTwo',
      trackNumber: 1,
      discNumber: 1,
      year: 2022,
      genres: ['Electronic'],
      pictureBytes: coverPng,
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      MUSIC_DIR: musicRoot,
      DATA_DIR: tmpDir,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
      LRCLIB_ENABLED: 'false',
    });

    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Multi Folder Music',
      rootPath: musicRoot,
    });
    await scanLibrary(repos, lib.id, { coverCacheDir });

    const app = await buildServer({
      config,
      db,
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
    expect(setupRes.statusCode).toBe(201);
    const adminSession = setupRes.cookies.find(
      (c) => c.name === 'sonora_session',
    );
    const adminCsrf = setupRes.cookies.find((c) => c.name === 'sonora_csrf');
    const adminCookieHeader = `sonora_session=${String(adminSession?.value)}; sonora_csrf=${String(adminCsrf?.value)}`;

    const adminKeyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: {
        cookie: adminCookieHeader,
        'x-csrf-token': String(adminCsrf?.value),
      },
      payload: { label: 'Admin Subsonic' },
    });
    expect(adminKeyRes.statusCode).toBe(201);
    const { apiKey: adminKey } = adminKeyRes.json<{ apiKey: string }>();

    const createListenerRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: {
        cookie: adminCookieHeader,
        'x-csrf-token': String(adminCsrf?.value),
      },
      payload: {
        username: 'listener',
        password: 'ListenerPassword123!',
        roleName: 'user',
      },
    });
    expect(createListenerRes.statusCode).toBe(201);

    const listenerLoginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'listener',
        password: 'ListenerPassword123!',
      },
    });
    expect(listenerLoginRes.statusCode).toBe(200);
    const listenerSession = listenerLoginRes.cookies.find(
      (c) => c.name === 'sonora_session',
    );
    const listenerCsrf = listenerLoginRes.cookies.find(
      (c) => c.name === 'sonora_csrf',
    );
    const listenerCookieHeader = `sonora_session=${String(listenerSession?.value)}; sonora_csrf=${String(listenerCsrf?.value)}`;

    const listenerKeyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: {
        cookie: listenerCookieHeader,
        'x-csrf-token': String(listenerCsrf?.value),
      },
      payload: { label: 'Listener Subsonic' },
    });
    expect(listenerKeyRes.statusCode).toBe(201);
    const { apiKey: listenerKey } = listenerKeyRes.json<{ apiKey: string }>();

    // Resolve IDs via getArtists
    const artistsRes = await app.inject({
      method: 'GET',
      url: `/rest/getArtists?apiKey=${encodeURIComponent(adminKey)}&f=json`,
    });
    const artistEntries = (
      artistsRes.json<SubsonicJsonEnvelope>()['subsonic-response'].artists as {
        index: Array<{
          artist: Array<{ id: string; name: string }>;
        }>;
      }
    ).index.flatMap((grp) => grp.artist);
    const artistAlphaId = artistEntries.find(
      (a) => a.name === 'ArtistAlpha',
    )?.id;
    const artistBetaId = artistEntries.find((a) => a.name === 'ArtistBeta')?.id;
    expect(artistAlphaId).toBeDefined();
    expect(artistBetaId).toBeDefined();

    // getIndexes
    const indexesRes = await app.inject({
      method: 'GET',
      url: `/rest/getIndexes?apiKey=${encodeURIComponent(adminKey)}&musicFolderId=${encodeURIComponent(lib.id)}&f=json`,
    });
    const indexesPayload = indexesRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].indexes as {
      ignoredArticles: string;
      index: Array<{ artist: Array<{ name: string }> }>;
    };
    expect(indexesPayload.ignoredArticles).toContain('The');
    expect(
      indexesPayload.index.flatMap((g) => g.artist.map((a) => a.name)),
    ).toEqual(['ArtistAlpha', 'ArtistBeta']);

    // getMusicDirectory (root folder -> ArtistAlpha -> AlbumOne -> Bonus subdir, plus artist/album IDs)
    const rootDirRes = await app.inject({
      method: 'GET',
      url: `/rest/getMusicDirectory?apiKey=${encodeURIComponent(adminKey)}&id=${encodeURIComponent(lib.id)}&f=json`,
    });
    const rootDir = rootDirRes.json<SubsonicJsonEnvelope>()['subsonic-response']
      .directory as {
      id: string;
      child: Array<{ id: string; title: string; isDir: boolean }>;
    };
    expect(rootDir.id).toBe(lib.id);
    const alphaFolder = rootDir.child.find((c) => c.title === 'ArtistAlpha');
    expect(alphaFolder?.isDir).toBe(true);
    expect(alphaFolder?.id.startsWith(`dir:${lib.id}:`)).toBe(true);

    const alphaFolderRes = await app.inject({
      method: 'GET',
      url: `/rest/getMusicDirectory?apiKey=${encodeURIComponent(adminKey)}&id=${encodeURIComponent(String(alphaFolder?.id))}&f=json`,
    });
    const alphaFolderDir = alphaFolderRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].directory as {
      parent: string;
      child: Array<{ id: string; title: string; isDir: boolean }>;
    };
    expect(alphaFolderDir.parent).toBe(lib.id);
    const albumOneFolder = alphaFolderDir.child.find(
      (c) => c.title === 'AlbumOne',
    );
    expect(albumOneFolder?.isDir).toBe(true);

    const albumOneFolderRes = await app.inject({
      method: 'GET',
      url: `/rest/getMusicDirectory?apiKey=${encodeURIComponent(adminKey)}&id=${encodeURIComponent(String(albumOneFolder?.id))}&f=json`,
    });
    const albumOneFolderDir = albumOneFolderRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].directory as {
      parent: string;
      child: Array<{ id: string; title: string; isDir?: boolean }>;
    };
    expect(albumOneFolderDir.parent).toBe(alphaFolder?.id);
    expect(
      albumOneFolderDir.child.some(
        (c) => c.title === 'Bonus' && c.isDir === true,
      ),
    ).toBe(true);
    expect(albumOneFolderDir.child.some((c) => c.title === 'Alpha Song')).toBe(
      true,
    );

    const artistDirRes = await app.inject({
      method: 'GET',
      url: `/rest/getMusicDirectory?apiKey=${encodeURIComponent(adminKey)}&id=${String(artistAlphaId)}&f=json`,
    });
    const artistDir = artistDirRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].directory as {
      child: Array<{ id: string; title: string; isDir: boolean }>;
    };
    const albumOneId = artistDir.child.find((c) => c.title === 'AlbumOne')?.id;
    expect(albumOneId).toBeDefined();

    const albumDirRes = await app.inject({
      method: 'GET',
      url: `/rest/getMusicDirectory?apiKey=${encodeURIComponent(adminKey)}&id=${String(albumOneId)}&f=json`,
    });
    const albumDir = albumDirRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].directory as {
      child: Array<{ id: string; title: string }>;
    };
    const alphaTrackId = albumDir.child.find(
      (c) => c.title === 'Alpha Song',
    )?.id;
    expect(alphaTrackId).toBeDefined();

    // Resolve Beta Song ID via search2
    const search2Res = await app.inject({
      method: 'GET',
      url: `/rest/search2?apiKey=${encodeURIComponent(adminKey)}&query=Beta&f=json`,
    });
    const searchResult2 = search2Res.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].searchResult2 as {
      artist: Array<{ id: string; name: string }>;
      album: Array<{ id: string; name: string }>;
      song: Array<{ id: string; title: string }>;
    };
    expect(searchResult2.artist.map((a) => a.name)).toEqual(['ArtistBeta']);
    expect(searchResult2.album.map((a) => a.name)).toEqual(['AlbumTwo']);
    const betaTrackId = searchResult2.song[0]?.id;
    expect(betaTrackId).toBeDefined();

    // getGenres (JSON + XML _value)
    const genresJsonRes = await app.inject({
      method: 'GET',
      url: `/rest/getGenres?apiKey=${encodeURIComponent(adminKey)}&f=json`,
    });
    const genreList = (
      genresJsonRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .genres as {
        genre: Array<{ value: string; songCount: number; albumCount: number }>;
      }
    ).genre;
    expect(genreList).toEqual([
      { value: 'Ambient', songCount: 1, albumCount: 1 },
      { value: 'Electronic', songCount: 2, albumCount: 2 },
    ]);

    const genresXmlRes = await app.inject({
      method: 'GET',
      url: `/rest/getGenres?apiKey=${encodeURIComponent(adminKey)}&f=xml`,
    });
    expect(genresXmlRes.headers['content-type']).toContain('application/xml');
    expect(genresXmlRes.body).toContain(
      '<genre songCount="2" albumCount="2">Electronic</genre>',
    );

    // getRandomSongs & getSongsByGenre & getAlbumList (v1)
    const randomRes = await app.inject({
      method: 'GET',
      url: `/rest/getRandomSongs?apiKey=${encodeURIComponent(adminKey)}&genre=Electronic&fromYear=2019&toYear=2021&size=5&f=json`,
    });
    const randomSongs = (
      randomRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .randomSongs as { song: Array<{ title: string }> }
    ).song;
    expect(randomSongs.map((s) => s.title)).toEqual(['Alpha Song']);

    const byGenreSongsRes = await app.inject({
      method: 'GET',
      url: `/rest/getSongsByGenre?apiKey=${encodeURIComponent(adminKey)}&genre=Electronic&count=1&offset=1&f=json`,
    });
    const byGenreSongs = (
      byGenreSongsRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .songsByGenre as { song: Array<{ title: string }> }
    ).song;
    expect(byGenreSongs).toHaveLength(1);

    const albumListV1Res = await app.inject({
      method: 'GET',
      url: `/rest/getAlbumList?apiKey=${encodeURIComponent(adminKey)}&type=alphabeticalByName&f=json`,
    });
    const albumListV1 = (
      albumListV1Res.json<SubsonicJsonEnvelope>()['subsonic-response']
        .albumList as {
        album: Array<{ name: string; title: string; isDir: boolean }>;
      }
    ).album;
    expect(albumListV1.map((a) => a.title)).toEqual(['AlbumOne', 'AlbumTwo']);
    expect(albumListV1.every((a) => a.isDir)).toBe(true);

    // star + legacy getStarred + unstar
    await app.inject({
      method: 'GET',
      url: `/rest/star?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&f=json`,
    });
    const starredV1Res = await app.inject({
      method: 'GET',
      url: `/rest/getStarred?apiKey=${encodeURIComponent(adminKey)}&f=json`,
    });
    const starredV1 = starredV1Res.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].starred as { song: Array<{ id: string }> };
    expect(starredV1.song.map((s) => s.id)).toEqual([alphaTrackId]);

    await app.inject({
      method: 'GET',
      url: `/rest/unstar?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&f=json`,
    });

    // setRating (valid 5, reset 0, invalid 6 -> code 10)
    const rateOk = await app.inject({
      method: 'GET',
      url: `/rest/setRating?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&rating=5&f=json`,
    });
    expect(
      rateOk.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const rateClear = await app.inject({
      method: 'GET',
      url: `/rest/setRating?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&rating=0&f=json`,
    });
    expect(
      rateClear.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const rateInvalid = await app.inject({
      method: 'GET',
      url: `/rest/setRating?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&rating=6&f=json`,
    });
    expect(
      rateInvalid.json<SubsonicJsonEnvelope>()['subsonic-response'].error?.code,
    ).toBe(10);

    // getLyrics (JSON & XML) + getLyricsBySongId
    const lyricsJsonRes = await app.inject({
      method: 'GET',
      url: `/rest/getLyrics?apiKey=${encodeURIComponent(adminKey)}&artist=ArtistAlpha&title=Alpha+Song&f=json`,
    });
    const lyricsJson = lyricsJsonRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].lyrics as { artist: string; title: string; value: string };
    expect(lyricsJson.artist).toBe('ArtistAlpha');
    expect(lyricsJson.value).toContain('Alpha line one');

    const lyricsXmlRes = await app.inject({
      method: 'GET',
      url: `/rest/getLyrics?apiKey=${encodeURIComponent(adminKey)}&artist=ArtistAlpha&title=Alpha+Song&f=xml`,
    });
    expect(lyricsXmlRes.body).toContain('Alpha chorus</lyrics>');

    const lyricsByIdRes = await app.inject({
      method: 'GET',
      url: `/rest/getLyricsBySongId?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&f=json`,
    });
    const structuredLyrics = (
      lyricsByIdRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .lyricsList as {
        structuredLyrics: Array<{
          synced: boolean;
          line: Array<{ start: number; value: string }>;
        }>;
      }
    ).structuredLyrics;
    expect(structuredLyrics[0]?.synced).toBe(true);
    expect(structuredLyrics[0]?.line).toEqual([
      { start: 1000, value: 'Alpha line one' },
      { start: 2500, value: 'Alpha chorus' },
    ]);

    // getArtistInfo2, getAlbumInfo/2, getSimilarSongs/2, getTopSongs
    const artistInfo2Res = await app.inject({
      method: 'GET',
      url: `/rest/getArtistInfo2?apiKey=${encodeURIComponent(adminKey)}&id=${String(artistAlphaId)}&f=json`,
    });
    const artistInfo2 = artistInfo2Res.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].artistInfo2 as {
      musicBrainzId?: string;
      similarArtist: Array<{ name: string }>;
    };
    expect(artistInfo2.musicBrainzId).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(artistInfo2.similarArtist.map((a) => a.name)).toContain(
      'ArtistBeta',
    );

    const albumInfo2Res = await app.inject({
      method: 'GET',
      url: `/rest/getAlbumInfo2?apiKey=${encodeURIComponent(adminKey)}&id=${String(albumOneId)}&f=json`,
    });
    const albumInfo = albumInfo2Res.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].albumInfo as { musicBrainzId?: string; notes: string };
    expect(albumInfo.musicBrainzId).toBe(
      '22222222-2222-4222-8222-222222222222',
    );
    expect(albumInfo.notes).toBe('AlbumOne (2020)');

    const similar2Res = await app.inject({
      method: 'GET',
      url: `/rest/getSimilarSongs2?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&count=5&f=json`,
    });
    const similarSongs2 = (
      similar2Res.json<SubsonicJsonEnvelope>()['subsonic-response']
        .similarSongs2 as { song: Array<{ title: string }> }
    ).song;
    expect(similarSongs2.map((s) => s.title)).toContain('Beta Song');

    const topSongsRes = await app.inject({
      method: 'GET',
      url: `/rest/getTopSongs?apiKey=${encodeURIComponent(adminKey)}&artist=ArtistAlpha&count=5&f=json`,
    });
    const topSongs = (
      topSongsRes.json<SubsonicJsonEnvelope>()['subsonic-response']
        .topSongs as { song: Array<{ title: string }> }
    ).song;
    expect(topSongs.map((s) => s.title)).toEqual(['Alpha Song', 'Alpha Remix']);

    // savePlayQueue & getPlayQueue
    const saveQueueRes = await app.inject({
      method: 'GET',
      url: `/rest/savePlayQueue?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&id=${String(betaTrackId)}&current=${String(betaTrackId)}&position=45000&c=Symfonium&f=json`,
    });
    expect(
      saveQueueRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const getQueueRes = await app.inject({
      method: 'GET',
      url: `/rest/getPlayQueue?apiKey=${encodeURIComponent(adminKey)}&f=json`,
    });
    const playQueue = getQueueRes.json<SubsonicJsonEnvelope>()[
      'subsonic-response'
    ].playQueue as {
      current: string;
      position: number;
      changedBy: string;
      entry: Array<{ id: string }>;
    };
    expect(playQueue.current).toBe(betaTrackId);
    expect(playQueue.position).toBe(45000);
    expect(playQueue.changedBy).toBe('Symfonium');
    expect(playQueue.entry.map((e) => e.id)).toEqual([
      alphaTrackId,
      betaTrackId,
    ]);

    // startScan permission check + admin trigger + getScanStatus
    const listenerStartScan = await app.inject({
      method: 'GET',
      url: `/rest/startScan?apiKey=${encodeURIComponent(listenerKey)}&f=json`,
    });
    expect(
      listenerStartScan.json<SubsonicJsonEnvelope>()['subsonic-response'].error
        ?.code,
    ).toBe(50);

    const adminStartScan = await app.inject({
      method: 'GET',
      url: `/rest/startScan?apiKey=${encodeURIComponent(adminKey)}&f=json`,
    });
    const startScanEnvelope =
      adminStartScan.json<SubsonicJsonEnvelope>()['subsonic-response'];
    const startScanStatus = startScanEnvelope.scanStatus as {
      scanning: boolean;
      count: number;
    };
    expect(startScanEnvelope.status).toBe('ok');
    expect(startScanStatus.count).toBeGreaterThanOrEqual(3);

    for (let i = 0; i < 40; i += 1) {
      const statusRes = await app.inject({
        method: 'GET',
        url: `/rest/getScanStatus?apiKey=${encodeURIComponent(adminKey)}&f=json`,
      });
      const scanStatus = statusRes.json<SubsonicJsonEnvelope>()[
        'subsonic-response'
      ].scanStatus as { scanning: boolean; count: number };
      expect(scanStatus.count).toBeGreaterThanOrEqual(3);
      if (!scanStatus.scanning) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    // stream Direct-Play header & maxBitRate validation
    const directStreamRes = await app.inject({
      method: 'GET',
      url: `/rest/stream?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}`,
    });
    expect(directStreamRes.statusCode).toBe(200);
    expect(directStreamRes.headers['x-sonora-stream-quality']).toBe(
      'Hi-Res-Lossless',
    );

    const badBitrateRes = await app.inject({
      method: 'GET',
      url: `/rest/stream?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&maxBitRate=99999&f=json`,
    });
    expect(
      badBitrateRes.json<SubsonicJsonEnvelope>()['subsonic-response'].error
        ?.code,
    ).toBe(10);

    // Disabled library invisibility across OpenSubsonic
    repos.libraries.updateLibrary(lib.id, { isEnabled: false });

    const disabledFolders = await app.inject({
      method: 'GET',
      url: `/rest/getMusicFolders?apiKey=${encodeURIComponent(adminKey)}&f=json`,
    });
    expect(
      (
        disabledFolders.json<SubsonicJsonEnvelope>()['subsonic-response']
          .musicFolders as { musicFolder: unknown[] }
      ).musicFolder,
    ).toHaveLength(0);

    for (const hiddenUrl of [
      `/rest/getSong?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&f=json`,
      `/rest/getAlbum?apiKey=${encodeURIComponent(adminKey)}&id=${String(albumOneId)}&f=json`,
      `/rest/getArtist?apiKey=${encodeURIComponent(adminKey)}&id=${String(artistAlphaId)}&f=json`,
      `/rest/stream?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&f=json`,
      `/rest/download?apiKey=${encodeURIComponent(adminKey)}&id=${String(alphaTrackId)}&f=json`,
      `/rest/getCoverArt?apiKey=${encodeURIComponent(adminKey)}&id=${String(albumOneId)}&f=json`,
    ]) {
      const res = await app.inject({ method: 'GET', url: hiddenUrl });
      const body = res.json<SubsonicJsonEnvelope>()['subsonic-response'];
      expect(body.status).toBe('failed');
      expect(body.error?.code).toBe(70);
    }

    repos.libraries.updateLibrary(lib.id, { isEnabled: true });

    // Invalid apiKey brute-force IP rate limiting (15 bad keys -> code 40, 16th -> code 50)
    for (let i = 0; i < 15; i += 1) {
      const badKeyRes = await app.inject({
        method: 'GET',
        url: `/rest/ping?apiKey=invalid-api-key-${String(i)}&f=json`,
      });
      const body = badKeyRes.json<SubsonicJsonEnvelope>()['subsonic-response'];
      expect(body.status).toBe('failed');
      expect(body.error?.code).toBe(40);
    }

    const blockedKeyRes = await app.inject({
      method: 'GET',
      url: '/rest/ping?apiKey=invalid-api-key-15&f=json',
    });
    const blockedBody =
      blockedKeyRes.json<SubsonicJsonEnvelope>()['subsonic-response'];
    expect(blockedBody.status).toBe('failed');
    expect(blockedBody.error?.code).toBe(50);

    await app.close();
  });

  it('rejects session-cookie fallback on /rest/* and advertises serverVersion 1.2.0', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      MUSIC_DIR: musicRoot,
      DATA_DIR: tmpDir,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
    });

    const app = await buildServer({
      config,
      db,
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
    expect(setupRes.statusCode).toBe(201);
    const sessionCookie = setupRes.cookies.find(
      (c) => c.name === 'sonora_session',
    );
    const csrfCookie = setupRes.cookies.find((c) => c.name === 'sonora_csrf');
    const cookieHeader = `sonora_session=${String(sessionCookie?.value)}; sonora_csrf=${String(csrfCookie?.value)}`;

    const keyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: {
        cookie: cookieHeader,
        'x-csrf-token': String(csrfCookie?.value),
      },
      payload: { label: 'Subsonic Check Key' },
    });
    expect(keyRes.statusCode).toBe(201);
    const { apiKey } = keyRes.json<{ apiKey: string }>();

    // Cookie alone must NOT authenticate OpenSubsonic /rest/* endpoints
    const cookieOnlyPing = await app.inject({
      method: 'GET',
      url: '/rest/ping?f=json',
      headers: {
        cookie: `sonora_session=${String(sessionCookie?.value)}`,
      },
    });
    expect(cookieOnlyPing.statusCode).toBe(200);
    const cookieOnlyBody = cookieOnlyPing.json<SubsonicJsonEnvelope>();
    expect(cookieOnlyBody['subsonic-response'].status).toBe('failed');
    expect(cookieOnlyBody['subsonic-response'].error?.code).toBe(10);
    expect(cookieOnlyBody['subsonic-response'].serverVersion).toBe('1.2.0');

    // Explicit apiKey, Bearer token, X-API-Key header, and u+p succeed
    const queryKeyRes = await app.inject({
      method: 'GET',
      url: `/rest/ping?apiKey=${encodeURIComponent(apiKey)}&f=json`,
    });
    expect(
      queryKeyRes.json<SubsonicJsonEnvelope>()['subsonic-response'],
    ).toMatchObject({
      status: 'ok',
      serverVersion: '1.2.0',
    });

    const bearerRes = await app.inject({
      method: 'GET',
      url: '/rest/ping?f=json',
      headers: { authorization: `Bearer ${apiKey}` },
    });
    expect(
      bearerRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const headerKeyRes = await app.inject({
      method: 'GET',
      url: '/rest/ping?f=json',
      headers: { 'x-api-key': apiKey },
    });
    expect(
      headerKeyRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    const passwordRes = await app.inject({
      method: 'GET',
      url: '/rest/ping?u=admin&p=AdminPassword123!&f=json',
    });
    expect(
      passwordRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    // Opt-in Subsonic App Password lifecycle (for legacy MD5 t+s clients like Arpeggi)
    const statusBefore = await app.inject({
      method: 'GET',
      url: '/api/auth/subsonic-app-password',
      headers: { cookie: cookieHeader },
    });
    expect(statusBefore.statusCode).toBe(200);
    expect(statusBefore.json<{ configured: boolean }>().configured).toBe(false);

    const createAppPwRes = await app.inject({
      method: 'POST',
      url: '/api/auth/subsonic-app-password',
      headers: {
        cookie: cookieHeader,
        'x-csrf-token': String(csrfCookie?.value),
      },
    });
    expect(createAppPwRes.statusCode).toBe(201);
    const createdAppPw = createAppPwRes.json<{
      appPassword: string;
      configured: boolean;
    }>();
    expect(createdAppPw.configured).toBe(true);
    expect(createdAppPw.appPassword).toMatch(/^snrsub_[a-f0-9]{24}$/);

    // GET never leaks the secret
    const statusAfter = await app.inject({
      method: 'GET',
      url: '/api/auth/subsonic-app-password',
      headers: { cookie: cookieHeader },
    });
    expect(statusAfter.statusCode).toBe(200);
    const statusAfterBody = statusAfter.json<Record<string, unknown>>();
    expect(statusAfterBody['configured']).toBe(true);
    expect(statusAfterBody['appPassword']).toBeUndefined();

    // Valid MD5 (t + s) using the dedicated Subsonic App Password succeeds
    const salt = 'arpeggi987654';
    const validToken = crypto
      .createHash('md5')
      .update(`${createdAppPw.appPassword}${salt}`, 'utf8')
      .digest('hex');
    const arpeggiOkRes = await app.inject({
      method: 'GET',
      url: `/rest/ping.view?u=admin&t=${validToken}&s=${salt}&v=1.16.1&c=Arpeggi&f=json`,
    });
    expect(
      arpeggiOkRes.json<SubsonicJsonEnvelope>()['subsonic-response'].status,
    ).toBe('ok');

    // Wrong MD5 token returns Subsonic error 40
    const badToken = '0'.repeat(32);
    const arpeggiBadRes = await app.inject({
      method: 'GET',
      url: `/rest/ping.view?u=admin&t=${badToken}&s=${salt}&v=1.16.1&c=Arpeggi&f=json`,
    });
    const arpeggiBadBody = arpeggiBadRes.json<SubsonicJsonEnvelope>();
    expect(arpeggiBadBody['subsonic-response'].status).toBe('failed');
    expect(arpeggiBadBody['subsonic-response'].error?.code).toBe(40);

    // Revoking immediately disables t + s again (code 41)
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: '/api/auth/subsonic-app-password',
      headers: {
        cookie: cookieHeader,
        'x-csrf-token': String(csrfCookie?.value),
      },
    });
    expect(revokeRes.statusCode).toBe(200);

    const arpeggiRevokedRes = await app.inject({
      method: 'GET',
      url: `/rest/ping.view?u=admin&t=${validToken}&s=${salt}&v=1.16.1&c=Arpeggi&f=json`,
    });
    const arpeggiRevokedBody = arpeggiRevokedRes.json<SubsonicJsonEnvelope>();
    expect(arpeggiRevokedBody['subsonic-response'].status).toBe('failed');
    expect(arpeggiRevokedBody['subsonic-response'].error?.code).toBe(41);

    await app.close();
  });

  it('supports numeric getMusicDirectory, folder-scoped getStarred2, XML/unsynced getLyricsBySongId, and album cover fallback', async () => {
    const repos = createRepositories(db);
    const libOneDir = path.join(musicRoot, 'lib-one');
    const libTwoDir = path.join(musicRoot, 'lib-two');
    const wavOne = path.join(
      libOneDir,
      'ArtistOne',
      'FallbackAlbum',
      '01 - Synced Track.wav',
    );
    const wavTwo = path.join(
      libTwoDir,
      'ArtistTwo',
      'SecondAlbum',
      '01 - Plain Track.wav',
    );
    fs.mkdirSync(path.dirname(wavOne), { recursive: true });
    fs.mkdirSync(path.dirname(wavTwo), { recursive: true });
    writeSyntheticAudioFile(wavOne, {
      durationMs: 300,
      sampleRateHz: 96000,
    });
    writeSyntheticAudioFile(wavTwo, {
      durationMs: 300,
      sampleRateHz: 44100,
    });

    const libOne = repos.libraries.createLibrary({
      name: 'Lib One',
      rootPath: libOneDir,
    });
    const libTwo = repos.libraries.createLibrary({
      name: 'Lib Two',
      rootPath: libTwoDir,
    });
    await scanLibrary(repos, libOne.id, { coverCacheDir });
    await scanLibrary(repos, libTwo.id, { coverCacheDir });

    // Seed explicit cover file in coverCacheDir and attach ONLY to track 1 (not album 1)
    const fakeCoverName = 'track-only-cover-512.jpg';
    fs.writeFileSync(
      path.join(coverCacheDir, fakeCoverName),
      createSyntheticPngBuffer(),
    );
    const t1 = repos.catalog.listActiveTracks({ libraryId: libOne.id })[0];
    const t2 = repos.catalog.listActiveTracks({ libraryId: libTwo.id })[0];
    expect(t1).toBeDefined();
    expect(t2).toBeDefined();
    if (!t1 || !t2 || !t1.albumId || !t2.albumId) return;

    db.prepare('UPDATE albums SET cover_art_path = NULL WHERE id = ?').run(
      t1.albumId,
    );
    db.prepare('UPDATE tracks SET cover_art_path = ? WHERE id = ?').run(
      fakeCoverName,
      t1.id,
    );

    // Seed synced lyrics for t1 and unsynced lyrics for t2
    repos.lyrics.upsertCache({
      trackId: t1.id,
      source: 'sidecar',
      isSynced: true,
      instrumental: false,
      rawLyrics: '[00:01.00]Synced line',
      lines: [{ timeMs: 1000, text: 'Synced line' }],
    });
    repos.lyrics.upsertCache({
      trackId: t2.id,
      source: 'sidecar',
      isSynced: false,
      instrumental: false,
      rawLyrics: 'Unsynced verse',
      lines: [{ timeMs: 0, text: 'Unsynced verse' }],
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      MEDIA_ROOT: musicRoot,
      SETUP_TOKEN_REQUIRED: 'false',
      AUTO_CREATE_DEFAULT_LIBRARY: 'false',
    });
    const app = await buildServer({
      config,
      db,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'admin', password: 'AdminPassword!2026' },
      });
      expect(setupRes.statusCode).toBe(201);
      const sessionCookie = setupRes.cookies.find(
        (c) => c.name === 'sonora_session',
      );
      const csrfCookie = setupRes.cookies.find((c) => c.name === 'sonora_csrf');
      const cookieHeader = `sonora_session=${String(sessionCookie?.value)}; sonora_csrf=${String(csrfCookie?.value)}`;
      const keyRes = await app.inject({
        method: 'POST',
        url: '/api/auth/api-keys',
        headers: {
          cookie: cookieHeader,
          'x-csrf-token': String(csrfCookie?.value),
        },
        payload: { label: 'Arpeggi Check' },
      });
      expect(keyRes.statusCode).toBe(201);
      const apiKey = (keyRes.json() as { apiKey: string }).apiKey;

      // 1. Numeric getMusicDirectory id=1 and virtual quality folder id=9001
      const dir1Res = await app.inject({
        method: 'GET',
        url: `/rest/getMusicDirectory?apiKey=${encodeURIComponent(apiKey)}&id=1&f=json`,
      });
      expect(dir1Res.statusCode).toBe(200);
      const dir1 = dir1Res.json<SubsonicJsonEnvelope>()['subsonic-response']
        .directory as {
        id: string;
        child: Array<{ title: string }>;
      };
      expect(dir1.id).toBe('1');
      expect(dir1.child.some((c) => c.title === 'ArtistOne')).toBe(true);

      const dirLosslessRes = await app.inject({
        method: 'GET',
        url: `/rest/getMusicDirectory?apiKey=${encodeURIComponent(apiKey)}&id=9001&f=json`,
      });
      expect(dirLosslessRes.statusCode).toBe(200);
      const dirLossless = dirLosslessRes.json<SubsonicJsonEnvelope>()[
        'subsonic-response'
      ].directory as { id: string; child: Array<{ id: string }> };
      expect(dirLossless.id).toBe('9001');
      expect(dirLossless.child.some((c) => c.id === t1.albumId)).toBe(true);

      // 2. Fallback album coverArt populated when album cover_art_path is NULL but track has cover
      const albumListRes = await app.inject({
        method: 'GET',
        url: `/rest/getAlbumList2?type=alphabeticalByName&apiKey=${encodeURIComponent(apiKey)}&f=json`,
      });
      const albumList = (
        albumListRes.json<SubsonicJsonEnvelope>()['subsonic-response']
          .albumList2 as {
          album: Array<{ id: string; coverArt?: string }>;
        }
      ).album;
      const fallbackAlbumDto = albumList.find((a) => a.id === t1.albumId);
      expect(fallbackAlbumDto?.coverArt).toBe(t1.albumId);

      // 3. Star both libraries, then verify getStarred2 scoped by musicFolderId=1
      await app.inject({
        method: 'GET',
        url: `/rest/star?apiKey=${encodeURIComponent(apiKey)}&id=${encodeURIComponent(t1.id)}&id=${encodeURIComponent(t2.id)}&albumId=${encodeURIComponent(t1.albumId)}&albumId=${encodeURIComponent(t2.albumId)}&f=json`,
      });
      const starredLib1Res = await app.inject({
        method: 'GET',
        url: `/rest/getStarred2?apiKey=${encodeURIComponent(apiKey)}&musicFolderId=1&f=json`,
      });
      const starredLib1 = starredLib1Res.json<SubsonicJsonEnvelope>()[
        'subsonic-response'
      ].starred2 as {
        album: Array<{ id: string }>;
        song: Array<{ id: string }>;
      };
      expect(starredLib1.album.map((a) => a.id)).toEqual([t1.albumId]);
      expect(starredLib1.song.map((s) => s.id)).toEqual([t1.id]);

      // 4. getLyricsBySongId XML body & unsynced lyrics omitting start attribute
      const lyricsXmlRes = await app.inject({
        method: 'GET',
        url: `/rest/getLyricsBySongId?apiKey=${encodeURIComponent(apiKey)}&id=${encodeURIComponent(t1.id)}&f=xml`,
      });
      expect(lyricsXmlRes.statusCode).toBe(200);
      expect(lyricsXmlRes.body).toContain(
        '<line start="1000">Synced line</line>',
      );

      const unsyncedRes = await app.inject({
        method: 'GET',
        url: `/rest/getLyricsBySongId?apiKey=${encodeURIComponent(apiKey)}&id=${encodeURIComponent(t2.id)}&f=json`,
      });
      const unsyncedLines = (
        unsyncedRes.json<SubsonicJsonEnvelope>()['subsonic-response']
          .lyricsList as {
          structuredLyrics: Array<{
            synced: boolean;
            line: Array<{ start?: number; value: string }>;
          }>;
        }
      ).structuredLyrics[0]?.line;
      expect(unsyncedLines).toEqual([{ value: 'Unsynced verse' }]);
    } finally {
      await app.close();
    }
  });
});
