import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type AlbumRadioResponse,
  type BuildMixResponse,
  parseEnvConfig,
  type PreviewSmartPlaylistResponse,
  type SmartPlaylistDetailResponse,
  type Track,
  type TrackRadioResponse,
  type UserRatingsResponse,
} from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import { writeSyntheticAudioFile } from '@sonora/scanner';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

describe('Prompt 13: Track/Album Radio, Mix Builder, Ratings, and Smart Playlists', () => {
  let tempDir: string;
  let activeDb: SqliteDatabase | undefined;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-p13-test-'));
  });

  afterEach(() => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function createTestConfig() {
    return parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: path.join(tempDir, 'media'),
      COVER_CACHE_DIR: path.join(tempDir, 'covers'),
      TRANSCODE_CACHE_DIR: path.join(tempDir, 'transcodes'),
      AUDIO_ANALYSIS_ENABLED: 'true',
      AUDIO_ANALYSIS_THROTTLE_MS: '5',
    });
  }

  it('evaluates Track Radio, Album Radio, Artist/Album Mix Builder, 1-5 star ratings, and SQL-parameterized Smart Playlists', async () => {
    const config = createTestConfig();
    fs.mkdirSync(config.MEDIA_ROOT, { recursive: true });
    fs.mkdirSync(config.COVER_CACHE_DIR, { recursive: true });
    fs.mkdirSync(config.TRANSCODE_CACHE_DIR, { recursive: true });

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // 1. Complete first-run setup
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'studio_admin',
        password: 'CorrectHorseBatteryStaple!99',
      },
    });
    expect(setupRes.statusCode).toBe(201);

    const sessionToken = extractCookieValue(
      setupRes.headers['set-cookie'],
      SESSION_COOKIE_NAME,
    );
    expect(sessionToken).toBeTruthy();
    const cookieHeader = `${SESSION_COOKIE_NAME}=${String(sessionToken)}`;

    // 2. Write 5 synthetic WAV fixtures across 3 albums & 4 artists, then register and scan library
    const fixtures = [
      {
        relPath: 'Solaris/A01 - Horizon.wav',
        title: 'Horizon Pulse',
        artists: ['Solaris'],
        albumArtist: 'Solaris',
        album: 'Northern Waves',
        trackNumber: 1,
        year: 2024,
        genres: ['Electronic'],
        pulseBpm: 120,
        chordFrequenciesHz: [220, 277.18, 329.63],
      },
      {
        relPath: 'Solaris/A02 - Solstice.wav',
        title: 'Solstice Drift',
        artists: ['Solaris'],
        albumArtist: 'Solaris',
        album: 'Northern Waves',
        trackNumber: 2,
        year: 2024,
        genres: ['Electronic'],
        pulseBpm: 124,
        chordFrequenciesHz: [246.94, 293.66, 369.99],
      },
      {
        relPath: 'Klangwerk/01 - Monochrome.wav',
        title: 'Monochrome Echo',
        artists: ['Klangwerk', 'Mina Pulse'],
        albumArtist: 'Klangwerk',
        album: 'Berlin Tape',
        trackNumber: 1,
        year: 2023,
        genres: ['Electronic', 'Ambient'],
        pulseBpm: 112,
        chordFrequenciesHz: [261.63, 329.63, 392.0],
      },
      {
        relPath: 'Klangwerk/02 - Velvet.wav',
        title: 'Velvet Grid',
        artists: ['Klangwerk'],
        albumArtist: 'Klangwerk',
        album: 'Berlin Tape',
        trackNumber: 2,
        year: 2023,
        genres: ['Electronic'],
        pulseBpm: 128,
        chordFrequenciesHz: [293.66, 349.23, 440.0],
      },
      {
        relPath: 'Nordlicht/01 -Fjord.wav',
        title: 'Fjord Stillness',
        artists: ['Nordlicht'],
        albumArtist: 'Nordlicht',
        album: 'Winter Analog',
        trackNumber: 1,
        year: 2021,
        genres: ['Ambient'],
        pulseBpm: 92,
        chordFrequenciesHz: [196.0, 246.94, 293.66],
      },
    ];
    for (const fixture of fixtures) {
      writeSyntheticAudioFile(path.join(config.MEDIA_ROOT, fixture.relPath), {
        durationMs: 3000,
        title: fixture.title,
        artists: fixture.artists,
        albumArtist: fixture.albumArtist,
        album: fixture.album,
        trackNumber: fixture.trackNumber,
        discNumber: 1,
        year: fixture.year,
        genres: fixture.genres,
        pulseBpm: fixture.pulseBpm,
        chordFrequenciesHz: fixture.chordFrequenciesHz,
      });
    }

    const createLibRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      headers: { cookie: cookieHeader },
      payload: {
        name: 'Studio Test Library',
        rootPath: '.',
        isEnabled: true,
      },
    });
    expect(createLibRes.statusCode).toBe(201);
    const createdLibId = (createLibRes.json() as { library: { id: string } })
      .library.id;

    const scanRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/libraries/${createdLibId}/scan`,
      headers: { cookie: cookieHeader },
      payload: { waitForCompletion: true },
    });
    expect(scanRes.statusCode).toBe(200);
    expect(
      (scanRes.json() as { scanRun: { tracksAdded: number } }).scanRun
        .tracksAdded,
    ).toBe(5);

    // 3. Run background audio analysis synchronously so all tracks have acoustic features & embeddings
    const analysisRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/analysis/start',
      headers: { cookie: cookieHeader },
      payload: { waitForCompletion: true, throttleMs: 0 },
    });
    expect(analysisRes.statusCode).toBe(200);

    // Fetch catalog tracks
    const tracksRes = await app.inject({
      method: 'GET',
      url: '/api/v1/tracks?limit=50',
      headers: { cookie: cookieHeader },
    });
    const tracks = (tracksRes.json() as { items: Track[] }).items;
    expect(tracks.length).toBeGreaterThanOrEqual(4);
    const firstTrack = tracks[0];
    const secondTrack = tracks[1];
    if (!firstTrack || !secondTrack) {
      throw new Error('Expected at least two tracks');
    }

    // 4. Test Track Radio (GET /api/v1/tracks/:id/radio)
    const trackRadioRes = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${firstTrack.id}/radio?limit=4`,
      headers: { cookie: cookieHeader },
    });
    expect(trackRadioRes.statusCode).toBe(200);
    const trackRadio = trackRadioRes.json() as TrackRadioResponse;
    expect(trackRadio.seedTrack.id).toBe(firstTrack.id);
    expect(trackRadio.items.length).toBe(4);
    expect(trackRadio.items[0]?.track.id).toBe(firstTrack.id);
    if (trackRadio.items[1]) {
      expect(trackRadio.items[1].similarityScore).toBeGreaterThan(0);
    }

    // 5. Test Album Radio (GET /api/v1/albums/:id/radio)
    const seedAlbumId = firstTrack.albumId;
    expect(seedAlbumId).toBeTruthy();
    const albumRadioRes = await app.inject({
      method: 'GET',
      url: `/api/v1/albums/${String(seedAlbumId)}/radio?limit=5`,
      headers: { cookie: cookieHeader },
    });
    expect(albumRadioRes.statusCode).toBe(200);
    const albumRadio = albumRadioRes.json() as AlbumRadioResponse;
    expect(albumRadio.seedAlbum.id).toBe(seedAlbumId);
    expect(albumRadio.items.length).toBe(5);

    // 6. Test Artist/Album Mix Builder (POST /api/v1/mix/build)
    const seedArtistId = firstTrack.primaryArtistId;
    expect(seedArtistId).toBeTruthy();
    for (const orderMode of [
      'harmonic_flow',
      'interleaved',
      'high_energy',
    ] as const) {
      const mixRes = await app.inject({
        method: 'POST',
        url: '/api/v1/mix/build',
        headers: { cookie: cookieHeader },
        payload: {
          artistIds: [seedArtistId],
          albumIds: [seedAlbumId],
          discoveryRatio: 0.4,
          orderMode,
          limit: 5,
        },
      });
      expect(mixRes.statusCode).toBe(200);
      const mixBody = mixRes.json() as BuildMixResponse;
      expect(mixBody.orderMode).toBe(orderMode);
      expect(mixBody.items.length).toBeGreaterThanOrEqual(2);
      expect(mixBody.items.some((i) => i.source === 'seed')).toBe(true);
      expect(mixBody.items.some((i) => i.source === 'discovery')).toBe(true);
    }

    // 7. Test Per-User Track Ratings (PUT /api/v1/tracks/:id/rating & GET /api/v1/ratings)
    const rate1 = await app.inject({
      method: 'PUT',
      url: `/api/v1/tracks/${firstTrack.id}/rating`,
      headers: { cookie: cookieHeader },
      payload: { rating: 5 },
    });
    expect(rate1.statusCode).toBe(200);
    expect((rate1.json() as { rating: { rating: number } }).rating.rating).toBe(
      5,
    );

    const rate2 = await app.inject({
      method: 'PUT',
      url: `/api/v1/tracks/${secondTrack.id}/rating`,
      headers: { cookie: cookieHeader },
      payload: { rating: 3 },
    });
    expect(rate2.statusCode).toBe(200);

    const listRatingsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/ratings',
      headers: { cookie: cookieHeader },
    });
    expect(listRatingsRes.statusCode).toBe(200);
    const userRatings = listRatingsRes.json() as UserRatingsResponse;
    expect(userRatings.ratings.length).toBe(2);

    // Record play history and star firstTrack so we can test playCount and isFavorite rules
    await app.inject({
      method: 'POST',
      url: '/api/v1/history',
      headers: { cookie: cookieHeader },
      payload: {
        trackId: firstTrack.id,
        completed: true,
        positionMs: 4000,
        clientName: 'SonoraTest',
      },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/favorites',
      headers: { cookie: cookieHeader },
      payload: {
        entityType: 'track',
        entityId: firstTrack.id,
      },
    });

    // 8. Test Rule-Based Smart Playlist Preview (POST /api/v1/smart-playlists/preview)
    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/v1/smart-playlists/preview',
      headers: { cookie: cookieHeader },
      payload: {
        rules: {
          version: 1,
          match: 'all',
          conditions: [
            { field: 'rating', operator: 'gte', value: 4 },
            { field: 'playCount', operator: 'gte', value: 1 },
            { field: 'isFavorite', operator: 'eq', value: true },
            {
              field: 'recentlyAddedDays',
              operator: 'within_days',
              value: 30,
            },
            { field: 'bpm', operator: 'gte', value: 60 },
            { field: 'energy', operator: 'gte', value: 0 },
          ],
          sortBy: 'rating_desc',
          limit: 25,
        },
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const previewData = previewRes.json() as PreviewSmartPlaylistResponse;
    expect(previewData.tracks.map((t) => t.id)).toEqual([firstTrack.id]);

    // 9. Test SQL Injection safety on string conditions (parameterized ? bindings only)
    const sqliPreviewRes = await app.inject({
      method: 'POST',
      url: '/api/v1/smart-playlists/preview',
      headers: { cookie: cookieHeader },
      payload: {
        rules: {
          version: 1,
          match: 'all',
          conditions: [
            {
              field: 'genre',
              operator: 'is',
              value: "Electronic' OR 1=1 --",
            },
          ],
          sortBy: 'title_asc',
          limit: 50,
        },
      },
    });
    expect(sqliPreviewRes.statusCode).toBe(200);
    expect(
      (sqliPreviewRes.json() as PreviewSmartPlaylistResponse).tracks,
    ).toEqual([]);

    // 10. Test Smart Playlist CRUD (Create, List, Get + Dynamic Evaluation, Update, Delete)
    const createSmartRes = await app.inject({
      method: 'POST',
      url: '/api/v1/smart-playlists',
      headers: { cookie: cookieHeader },
      payload: {
        name: 'Electronic & Ambient Studio Cuts',
        description: 'Evaluated via parameterized SQLite rules',
        isPublic: true,
        rules: {
          version: 1,
          match: 'any',
          conditions: [
            { field: 'genre', operator: 'contains', value: 'Electronic' },
            { field: 'year', operator: 'between', value: 2020, valueTo: 2025 },
          ],
          sortBy: 'bpm_desc',
          limit: 20,
        },
      },
    });
    expect(createSmartRes.statusCode).toBe(201);
    const createdSmart = createSmartRes.json() as SmartPlaylistDetailResponse;
    expect(createdSmart.smartPlaylist.name).toBe(
      'Electronic & Ambient Studio Cuts',
    );
    expect(createdSmart.tracks.length).toBeGreaterThanOrEqual(3);

    const getSmartRes = await app.inject({
      method: 'GET',
      url: `/api/v1/smart-playlists/${createdSmart.smartPlaylist.id}`,
      headers: { cookie: cookieHeader },
    });
    expect(getSmartRes.statusCode).toBe(200);
    expect(
      (getSmartRes.json() as SmartPlaylistDetailResponse).tracks.length,
    ).toBe(createdSmart.tracks.length);

    const patchSmartRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/smart-playlists/${createdSmart.smartPlaylist.id}`,
      headers: { cookie: cookieHeader },
      payload: {
        name: 'Updated Studio Smart Playlist',
      },
    });
    expect(patchSmartRes.statusCode).toBe(200);
    expect(
      (patchSmartRes.json() as SmartPlaylistDetailResponse).smartPlaylist.name,
    ).toBe('Updated Studio Smart Playlist');

    const delSmartRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/smart-playlists/${createdSmart.smartPlaylist.id}`,
      headers: { cookie: cookieHeader },
    });
    expect(delSmartRes.statusCode).toBe(200);

    await app.close();
  }, 15_000);
});
