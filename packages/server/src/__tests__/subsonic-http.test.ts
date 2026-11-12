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
    fs.rmSync(tmpDir, { recursive: true, force: true });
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
      musicFolder: Array<{ id: string; name: string }>;
    };
    expect(musicFolders.musicFolder).toHaveLength(1);
    expect(musicFolders.musicFolder[0]?.name).toBe('Main Music Folder');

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
});
