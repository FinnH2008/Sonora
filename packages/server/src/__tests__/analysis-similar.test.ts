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
import {
  BackgroundAnalysisManager,
  scanLibrary,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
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

describe('Background Audio Analysis & Track Similarity API (Prompt 12)', () => {
  let tempDir: string;
  let mediaRoot: string;
  let dataDir: string;
  let coverCacheDir: string;
  let transcodeCacheDir: string;
  let activeDb: SqliteDatabase | undefined;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-similar-api-'));
    mediaRoot = path.join(tempDir, 'music');
    dataDir = path.join(tempDir, 'data');
    coverCacheDir = path.join(dataDir, 'covers');
    transcodeCacheDir = path.join(dataDir, 'transcode');
    fs.mkdirSync(mediaRoot, { recursive: true });
    fs.mkdirSync(coverCacheDir, { recursive: true });
    fs.mkdirSync(transcodeCacheDir, { recursive: true });
  });

  afterEach(() => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('supports resumable, throttled, and optional background analysis', async () => {
    const trackFile1 = path.join(mediaRoot, 'track1.wav');
    const trackFile2 = path.join(mediaRoot, 'track2.wav');

    writeSyntheticAudioFile(trackFile1, {
      durationMs: 3000,
      chordFrequenciesHz: [220, 261.63, 329.63],
      pulseBpm: 120,
      title: 'Pulse One',
      artists: ['Sonora Synth'],
      album: 'Lab',
    });
    writeSyntheticAudioFile(trackFile2, {
      durationMs: 3000,
      chordFrequenciesHz: [261.63, 329.63, 392.0],
      pulseBpm: 92,
      title: 'Warm Two',
      artists: ['Sonora Synth'],
      album: 'Lab',
    });

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);
    const lib = repos.libraries.createLibrary({
      name: 'Test Library',
      rootPath: mediaRoot,
    });

    await scanLibrary(repos, lib.id, {
      coverCacheDir,
    });

    // 1. Optional mode: when disabled, start() is a no-op
    const disabledManager = new BackgroundAnalysisManager(repos, {
      enabled: false,
      throttleMs: 10,
    });
    const countWhenDisabled = await disabledManager.start();
    expect(countWhenDisabled).toBe(0);
    expect(disabledManager.getStatus().analyzedTracks).toBe(0);
    expect(disabledManager.getStatus().pendingTracks).toBe(2);

    // 2. Enabled mode with throttling: analyzes all pending tracks
    const manager = new BackgroundAnalysisManager(repos, {
      enabled: true,
      throttleMs: 15,
    });
    const processedCount = await manager.start();
    expect(processedCount).toBe(2);
    const statusAfterFirstRun = manager.getStatus();
    expect(statusAfterFirstRun.analyzedTracks).toBe(2);
    expect(statusAfterFirstRun.pendingTracks).toBe(0);
    expect(statusAfterFirstRun.failedTracks).toBe(0);

    // 3. Resumable: running again skips already-analyzed tracks whose SHA-256 matches
    const needAnalysis = repos.audioFeatures.listTracksNeedingAnalysis(25);
    expect(needAnalysis).toHaveLength(0);
    const secondRunCount = await manager.start();
    expect(secondRunCount).toBe(0);
  });

  it('serves GET /api/v1/tracks/:id/features, GET /api/v1/tracks/:id/similar, and admin analysis controls', async () => {
    const seedA = path.join(mediaRoot, '01-seed-aminor-128.wav');
    const matchB = path.join(mediaRoot, '02-match-aminor-128.wav');
    const diffC = path.join(mediaRoot, '03-diff-cmajor-84.wav');

    writeSyntheticAudioFile(seedA, {
      durationMs: 4000,
      chordFrequenciesHz: [220.0, 261.63, 329.63, 440.0], // A minor
      pulseBpm: 128,
      amplitudeScale: 0.85,
      title: 'Midnight Pulse Seed',
      artists: ['Kiasmos'],
      album: 'Midnight',
      trackNumber: 1,
    });

    writeSyntheticAudioFile(matchB, {
      durationMs: 4000,
      chordFrequenciesHz: [220.0, 261.63, 329.63, 440.0], // Same A minor chord & 128 BPM
      pulseBpm: 128,
      amplitudeScale: 0.82,
      title: 'Midnight Pulse Companion',
      artists: ['Kiasmos'],
      album: 'Midnight',
      trackNumber: 2,
    });

    writeSyntheticAudioFile(diffC, {
      durationMs: 4000,
      chordFrequenciesHz: [261.63, 329.63, 392.0], // C major, 84 BPM, quieter
      pulseBpm: 84,
      amplitudeScale: 0.3,
      title: 'Slow Ambient Morning',
      artists: ['Nils Frahm'],
      album: 'Morning',
      trackNumber: 1,
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'true',
      AUDIO_ANALYSIS_THROTTLE_MS: '5',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const server = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // Complete setup & create library
    const setupRes = await server.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'admin',
        password: 'AdminStrongPassword!123',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    const createLibRes = await server.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        name: 'Similarity Test Library',
        rootPath: mediaRoot,
        isEnabled: true,
      },
    });
    expect(createLibRes.statusCode).toBe(201);
    const libraryId = (createLibRes.json() as { library: { id: string } })
      .library.id;

    // Scan library synchronously
    const scanRes = await server.inject({
      method: 'POST',
      url: `/api/v1/admin/libraries/${libraryId}/scan`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { waitForCompletion: true },
    });
    expect(scanRes.statusCode).toBe(200);

    // Trigger analysis completion via admin endpoint
    const analyzeRes = await server.inject({
      method: 'POST',
      url: '/api/v1/admin/analysis/start',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { waitForCompletion: true },
    });
    expect(analyzeRes.statusCode).toBe(200);
    const analysisStatus = (
      analyzeRes.json() as {
        status: {
          analyzedTracks: number;
          pendingTracks: number;
          totalTracks: number;
        };
      }
    ).status;
    expect(analysisStatus.totalTracks).toBe(3);
    expect(analysisStatus.analyzedTracks).toBe(3);
    expect(analysisStatus.pendingTracks).toBe(0);

    // List tracks
    const tracksRes = await server.inject({
      method: 'GET',
      url: '/api/v1/tracks',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(tracksRes.statusCode).toBe(200);
    const tracks = (
      tracksRes.json() as { items: Array<{ id: string; title: string }> }
    ).items;
    const seedTrack = tracks.find((t) => t.title === 'Midnight Pulse Seed');
    const companionTrack = tracks.find(
      (t) => t.title === 'Midnight Pulse Companion',
    );
    expect(seedTrack).toBeDefined();
    expect(companionTrack).toBeDefined();

    // GET /api/v1/tracks/:id/features
    const featuresRes = await server.inject({
      method: 'GET',
      url: `/api/v1/tracks/${seedTrack?.id ?? ''}/features`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(featuresRes.statusCode).toBe(200);
    const featuresBody = featuresRes.json() as {
      features: {
        bpm: number;
        musicalKey: string;
        musicalScale: string;
        embedding: number[];
      } | null;
    };
    expect(featuresBody.features).not.toBeNull();
    expect(featuresBody.features?.musicalKey).toBe('A');
    expect(featuresBody.features?.musicalScale).toBe('minor');
    expect(featuresBody.features?.embedding).toHaveLength(24);

    // GET /api/v1/tracks/:id/similar
    const similarRes = await server.inject({
      method: 'GET',
      url: `/api/v1/tracks/${seedTrack?.id ?? ''}/similar?limit=5`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(similarRes.statusCode).toBe(200);
    const similarBody = similarRes.json() as {
      seedTrack: { id: string; title: string };
      items: Array<{
        track: { id: string; title: string };
        similarityScore: number;
        matchReasons: string[];
      }>;
    };
    expect(similarBody.seedTrack.id).toBe(seedTrack?.id);
    expect(similarBody.items).toHaveLength(2);
    // First nearest neighbor must be the acoustic companion
    expect(similarBody.items[0]?.track.id).toBe(companionTrack?.id);
    expect(similarBody.items[0]?.similarityScore).toBeGreaterThan(
      similarBody.items[1]?.similarityScore ?? 0,
    );
    expect(similarBody.items[0]?.matchReasons.length).toBeGreaterThan(0);

    // Pause endpoint works and returns updated status
    const pauseRes = await server.inject({
      method: 'POST',
      url: '/api/v1/admin/analysis/pause',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(pauseRes.statusCode).toBe(200);
    expect(
      (pauseRes.json() as { status: { paused: boolean } }).status.paused,
    ).toBe(true);

    // Track radio must trigger analysis in the background without blocking HTTP response
    if (seedTrack) {
      const testRepos = createRepositories(activeDb);
      const fullSeedTrack = testRepos.catalog.getTrackById(seedTrack.id);
      testRepos.audioFeatures.upsertFeatures({
        trackId: fullSeedTrack.id,
        fileHashSha256: fullSeedTrack.fileHashSha256,
        status: 'pending',
        analyzerBackend: 'sonora-dsp-v1',
        bpm: null,
        musicalKey: null,
        musicalScale: null,
        keyStrength: null,
        loudnessLufs: null,
        dynamicRangeDb: null,
        danceability: null,
        energy: null,
        valence: null,
        acousticness: null,
        spectralCentroidHz: null,
        embedding: [],
        errorMessage: null,
      });
      const startedAt = Date.now();
      const radioRes = await server.inject({
        method: 'GET',
        url: `/api/v1/tracks/${fullSeedTrack.id}/radio?limit=3`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(radioRes.statusCode).toBe(200);
      expect(Date.now() - startedAt).toBeLessThan(1000);
    }

    await server.close();
  });
});
