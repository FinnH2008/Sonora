import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILT_IN_AUDIO_PRESETS,
  getBuiltInAudioPresetEntry,
  normalizeAudioPresetDefinition,
  parseEnvConfig,
  RateLimitError,
} from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';
import {
  BoundedRenderQueue,
  buildAtempoFilterStages,
  buildEffectRenderFfmpegArgs,
  buildPresetFfmpegFilterChain,
  EffectRenderCache,
  EffectRenderManager,
  generateProceduralImpulseResponseWav,
  sanitizeRenderedDownloadFilename,
} from '../effect-render.js';

function createToneWavBuffer(
  durationMs = 400,
  sampleRate = 22050,
  freqHz = 440,
  amplitude = 0.65,
): Buffer {
  const numSamples = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  const channels = 2;
  const bytesPerSample = 2;
  const dataSize = numSamples * channels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  buffer.writeUInt16LE(channels * bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  const scale = Math.min(32767, Math.round(amplitude * 32767));
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.round(Math.sin(2 * Math.PI * freqHz * t) * scale);
    const offset = 44 + i * 4;
    buffer.writeInt16LE(sample, offset);
    buffer.writeInt16LE(sample, offset + 2);
  }
  return buffer;
}

function inspectPcm16WavBuffer(wavBytes: Buffer): {
  sampleRate: number;
  channels: number;
  durationSec: number;
  rms: number;
  peak: number;
} {
  expect(wavBytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(wavBytes.subarray(8, 12).toString('ascii')).toBe('WAVE');

  let offset = 12;
  let sampleRate = 22050;
  let channels = 2;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= wavBytes.length) {
    const chunkId = wavBytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = wavBytes.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;

    if (chunkId === 'fmt ' && payloadStart + 16 <= wavBytes.length) {
      channels = wavBytes.readUInt16LE(payloadStart + 2);
      sampleRate = wavBytes.readUInt32LE(payloadStart + 4);
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataSize = Math.min(chunkSize, wavBytes.length - payloadStart);
      break;
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  expect(dataOffset).toBeGreaterThanOrEqual(44);
  const totalSamples = Math.floor(dataSize / 2);
  const totalFrames = Math.floor(totalSamples / Math.max(1, channels));
  let sumSq = 0;
  let peak = 0;

  for (let i = 0; i < totalSamples; i++) {
    const val = wavBytes.readInt16LE(dataOffset + i * 2) / 32768;
    const abs = Math.abs(val);
    if (abs > peak) peak = abs;
    sumSq += val * val;
  }

  const rms = totalSamples > 0 ? Math.sqrt(sumSq / totalSamples) : 0;
  return {
    sampleRate,
    channels,
    durationSec: totalFrames / sampleRate,
    rms,
    peak,
  };
}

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

describe('@sonora/server effect-render (ffmpeg server-side preset rendering)', () => {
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
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('maps all 12 built-in presets to deterministic, shell-safe ffmpeg filter chains with end-of-chain brickwall limiter', () => {
    for (const entry of BUILT_IN_AUDIO_PRESETS) {
      const plan = buildPresetFfmpegFilterChain(entry.defaultDefinition, {
        intensity: 1.0,
        sampleRateHz: 44100,
        replayGainDb: -1.5,
      });

      expect(plan.filterChain.length).toBeGreaterThan(0);
      // Every chain must end with the brickwall limiter
      expect(plan.stages[plan.stages.length - 1]).toContain(
        'alimiter=limit=0.891',
      );
      // Must never contain shell metacharacters or quotes
      expect(plan.filterChain).not.toMatch(/[;`$"'&\n\r]/);
    }

    // Verify specific filter mappings
    const slowed = buildPresetFfmpegFilterChain(
      getBuiltInAudioPresetEntry('slowed-reverb').defaultDefinition,
      { sampleRateHz: 44100 },
    );
    expect(slowed.filterChain).toContain('asetrate=37044,aresample=44100');
    expect(slowed.filterChain).toContain('lowpass=f=5200');
    expect(slowed.filterChain).toContain('aecho=');
    expect(slowed.preservesPitch).toBe(false);

    const nightcore = buildPresetFfmpegFilterChain(
      getBuiltInAudioPresetEntry('nightcore').defaultDefinition,
      { sampleRateHz: 44100 },
    );
    expect(nightcore.filterChain).toContain('asetrate=53802,aresample=44100');
    expect(nightcore.filterChain).toContain('treble=g=1.5:f=6500');
    expect(nightcore.effectivePlaybackRate).toBeCloseTo(1.22, 2);

    const lofi = buildPresetFfmpegFilterChain(
      getBuiltInAudioPresetEntry('lofi').defaultDefinition,
      { sampleRateHz: 44100 },
    );
    expect(lofi.filterChain).toContain('highpass=f=180');
    expect(lofi.filterChain).toContain('lowpass=f=3800');
    expect(lofi.filterChain).toContain('acrusher=bits=11');
    expect(lofi.filterChain).toContain('vibrato=');
    expect(lofi.filterChain).toContain('stereotools=');

    const eightD = buildPresetFfmpegFilterChain(
      getBuiltInAudioPresetEntry('8d-audio').defaultDefinition,
    );
    expect(eightD.filterChain).toContain('apulsator=mode=sine:hz=0.12');

    const manualPitchOnly = buildPresetFfmpegFilterChain(
      normalizeAudioPresetDefinition({
        presetId: 'manual-speed-pitch',
        parameters: {
          playbackRate: 1.0,
          pitchSemitones: 5,
          lockPitchToSpeed: 0,
        },
      }),
      { sampleRateHz: 44100 },
    );
    expect(manualPitchOnly.filterChain).toContain('asetrate=');
    expect(manualPitchOnly.filterChain).toContain('atempo=');

    // Out-of-range parameters are strictly clamped and never inject malicious strings
    const malicious = buildPresetFfmpegFilterChain(
      normalizeAudioPresetDefinition({
        presetId: 'nightcore',
        name: 'bad; rm -rf /',
        parameters: {
          playbackRate: 999,
          highShelfGainDb: -999,
        },
      }),
      { sampleRateHz: 44100 },
    );
    expect(malicious.effectivePlaybackRate).toBeCloseTo(1.35, 2);
    expect(malicious.filterChain).not.toContain('rm -rf');
    expect(buildAtempoFilterStages(0.35)).toEqual(['atempo=0.5', 'atempo=0.7']);
  });

  it('generates procedural stereo impulse response WAV buffers and builds afir filter_complex arguments without third-party files', () => {
    const irWav = generateProceduralImpulseResponseWav({
      sampleRateHz: 22050,
      decaySec: 1.2,
      dampingHz: 4800,
      preDelayMs: 15,
    });
    const stats = inspectPcm16WavBuffer(irWav);
    expect(stats.sampleRate).toBe(22050);
    expect(stats.channels).toBe(2);
    expect(stats.durationSec).toBeCloseTo(1.2, 1);
    expect(stats.peak).toBeGreaterThan(0.1);
    expect(stats.peak).toBeLessThanOrEqual(1.0);

    const afirArgs = buildEffectRenderFfmpegArgs({
      inputPath: '/library/song.flac',
      outputPath: '/cache/out.mp3',
      filterChain: 'lowpass=f=5000:poles=2,alimiter=limit=0.891',
      format: 'mp3',
      bitrateKbps: 192,
      impulseResponsePath: '/cache/ir.wav',
      wetMix: 0.4,
    });
    expect(afirArgs).toContain('-filter_complex');
    expect(afirArgs.join(' ')).toContain('afir=dry=10:wet=10');
    expect(
      sanitizeRenderedDownloadFilename(
        'Midnight City / ../bad',
        'Slowed + Reverb',
        'mp3',
      ),
    ).toBe('Midnight City  ..bad (Slowed + Reverb).mp3');
  });

  it('enforces bounded queue concurrency, deduplicates in-flight renders, and rejects overflow with 429 RateLimitError', async () => {
    const queue = new BoundedRenderQueue(1, 1);
    let resolveFirst: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });

    let task1Executions = 0;
    const job1A = queue.runDeduplicated('key-1', async () => {
      task1Executions++;
      await firstGate;
      return 'done-1';
    });
    // Duplicate key joins the same in-flight promise without consuming a queue slot
    const job1B = queue.runDeduplicated('key-1', async () => {
      task1Executions++;
      return 'should-not-run';
    });

    expect(queue.activeCount()).toBe(1);
    expect(queue.waitingCount()).toBe(0);

    // Enqueue second distinct job (fills waiting queue of size 1)
    const job2 = queue.runDeduplicated('key-2', async () => 'done-2');
    expect(queue.waitingCount()).toBe(1);

    // Third distinct job overflows maxQueueSize=1 and is rejected with RateLimitError (429)
    await expect(
      queue.runDeduplicated('key-3', async () => 'done-3'),
    ).rejects.toThrow(RateLimitError);

    resolveFirst?.();
    const [res1A, res1B, res2] = await Promise.all([job1A, job1B, job2]);
    expect(res1A).toBe('done-1');
    expect(res1B).toBe('done-1');
    expect(res2).toBe('done-2');
    expect(task1Executions).toBe(1);
  });

  it('evicts least-recently-used rendered files when EffectRenderCache exceeds maxBytes', () => {
    const cacheDir = makeTempDir('sonora-render-lru-');
    // Limit cache to 1500 bytes
    const cache = new EffectRenderCache(cacheDir, 1500);

    const keyA = 'a'.repeat(64);
    const keyB = 'b'.repeat(64);
    const keyC = 'c'.repeat(64);

    const tmpA = cache.createTempFilePath(keyA, 'mp3');
    fs.writeFileSync(tmpA, Buffer.alloc(600, 1));
    cache.commitTempFile(keyA, 'mp3', tmpA);

    const tmpB = cache.createTempFilePath(keyB, 'mp3');
    fs.writeFileSync(tmpB, Buffer.alloc(600, 2));
    cache.commitTempFile(keyB, 'mp3', tmpB);

    // Touch A so B becomes the least-recently-used entry
    expect(cache.get(keyA)).not.toBeNull();

    // Commit C (600 bytes) -> total would be 1800 > 1500, so B must be evicted
    const tmpC = cache.createTempFilePath(keyC, 'mp3');
    fs.writeFileSync(tmpC, Buffer.alloc(600, 3));
    cache.commitTempFile(keyC, 'mp3', tmpC);

    expect(cache.get(keyB)).toBeNull();
    expect(cache.get(keyA)).not.toBeNull();
    expect(cache.get(keyC)).not.toBeNull();
    expect(cache.getStats().totalSizeBytes).toBeLessThanOrEqual(1500);
  });

  it('renders presets via GET /api/v1/tracks/:id/render, scales audio duration & spectrum, supports HTTP 206 Range seeking, enforces user-scoped custom presets, and serves OpenSubsonic /rest/stream?preset=...', async () => {
    const libraryDir = makeTempDir('sonora-fx-lib-');
    const transcodeCacheDir = makeTempDir('sonora-fx-tc-');
    const renderCacheDir = makeTempDir('sonora-fx-rc-');

    // Create a 500ms 5kHz test tone WAV fixture to test both duration scaling and low-pass attenuation
    const wavBytes = createToneWavBuffer(500, 22050, 5000, 0.7);
    const wavPath = path.join(libraryDir, 'bright-tone.wav');
    fs.writeFileSync(wavPath, wavBytes);
    const stat = fs.statSync(wavPath);
    const fileSha256 = crypto
      .createHash('sha256')
      .update(wavBytes)
      .digest('hex');

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      RENDER_CACHE_DIR: renderCacheDir,
      RENDER_CACHE_MAX_BYTES: '10485760',
      MAX_CONCURRENT_RENDERS: '2',
      MAX_RENDER_QUEUE_SIZE: '8',
    });

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);

    const lib = repos.libraries.createLibrary({
      name: 'FX Test Library',
      rootPath: libraryDir,
    });
    const artist = repos.catalog.upsertArtist({ name: 'Synth Lab' });
    const album = repos.catalog.upsertAlbum({
      title: 'Test Signals',
      albumArtistId: artist.id,
    });
    const track = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Five Kilohertz Pulse',
      trackNumber: 1,
      discNumber: 1,
      durationMs: 500,
      filePath: wavPath,
      fileSizeBytes: stat.size,
      fileMtimeMs: Math.floor(stat.mtimeMs),
      fileHashSha256: fileSha256,
      codec: 'wav',
      container: 'wav',
      sampleRateHz: 22050,
      channels: 2,
      replaygainTrackGain: -1.0,
      replaygainTrackPeak: 0.7,
    });

    const app = await buildServer({
      config,
      db: activeDb,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // 1. Setup User A (admin)
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'alice',
        password: 'CorrectHorseBatteryStaple1!',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const aliceCookie = extractCookieValue(
      setupRes.headers['set-cookie'],
      SESSION_COOKIE_NAME,
    );
    expect(aliceCookie).toBeTruthy();

    // 2. Render 'off' preset as baseline WAV
    const offRes = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=off&format=wav`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
    });
    expect(offRes.statusCode).toBe(200);
    expect(offRes.headers['x-sonora-render-cache']).toBe('MISS');
    expect(offRes.headers['x-sonora-render-preset']).toBe('off');
    expect(offRes.headers['accept-ranges']).toBe('bytes');
    const offStats = inspectPcm16WavBuffer(offRes.rawPayload);
    expect(offStats.durationSec).toBeCloseTo(0.5, 1);
    expect(offStats.peak).toBeLessThanOrEqual(1.0);

    // 3. Render 'nightcore' (1.22x speed & pitch) -> MISS on first request, shorter duration
    const nightcoreMiss = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=nightcore&format=wav&download=1`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
    });
    expect(nightcoreMiss.statusCode).toBe(200);
    expect(nightcoreMiss.headers['x-sonora-render-cache']).toBe('MISS');
    expect(nightcoreMiss.headers['x-sonora-render-preset']).toBe('nightcore');
    expect(nightcoreMiss.headers['content-disposition']).toContain(
      'attachment; filename="Five Kilohertz Pulse (Nightcore).wav"',
    );
    const nightcoreStats = inspectPcm16WavBuffer(nightcoreMiss.rawPayload);
    expect(nightcoreStats.durationSec).toBeLessThan(offStats.durationSec * 0.9);
    expect(nightcoreStats.durationSec).toBeCloseTo(0.5 / 1.22, 1);

    // Second request for the same render hits the on-disk LRU cache
    const nightcoreHit = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=nightcore&format=wav`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
    });
    expect(nightcoreHit.statusCode).toBe(200);
    expect(nightcoreHit.headers['x-sonora-render-cache']).toBe('HIT');

    // 4. HTTP 206 Partial Content Range seeking on the rendered file
    const rangeRes = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=nightcore&format=wav`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
        range: 'bytes=100-299',
      },
    });
    expect(rangeRes.statusCode).toBe(206);
    expect(rangeRes.headers['content-range']).toBe(
      `bytes 100-299/${String(nightcoreMiss.rawPayload.length)}`,
    );
    expect(rangeRes.rawPayload.length).toBe(200);
    expect(
      rangeRes.rawPayload.equals(nightcoreMiss.rawPayload.subarray(100, 300)),
    ).toBe(true);

    // 5. Render 'slowed_reverb' (underscore alias for slowed-reverb, 0.84x) -> longer duration than original
    const slowedRes = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=slowed_reverb&format=wav`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
    });
    expect(slowedRes.statusCode).toBe(200);
    expect(slowedRes.headers['x-sonora-render-preset']).toBe('slowed-reverb');
    const slowedStats = inspectPcm16WavBuffer(slowedRes.rawPayload);
    expect(slowedStats.durationSec).toBeGreaterThan(
      offStats.durationSec * 1.12,
    );

    // 6. Render 'underwater' (heavy lowpass around 480 Hz on 5 kHz tone) -> strong high-frequency attenuation
    const underwaterRes = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=underwater&format=wav`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
    });
    expect(underwaterRes.statusCode).toBe(200);
    const underwaterStats = inspectPcm16WavBuffer(underwaterRes.rawPayload);
    expect(underwaterStats.rms).toBeLessThan(offStats.rms * 0.25);
    expect(underwaterStats.peak).toBeLessThanOrEqual(1.0);

    // 7. User-scoped custom presets: Alice saves a custom preset; Bob cannot render Alice's custom preset
    const createCustomRes = await app.inject({
      method: 'POST',
      url: '/api/v1/audio-presets',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
      payload: {
        name: 'Alice Custom Nightcore',
        definition: normalizeAudioPresetDefinition({
          presetId: 'nightcore',
          name: 'Alice Custom Nightcore',
          parameters: {
            playbackRate: 1.3,
            highShelfGainDb: 2.0,
          },
        }),
      },
    });
    expect(createCustomRes.statusCode).toBe(201);
    const customPresetId = (
      createCustomRes.json() as { preset: { id: string } }
    ).preset.id;

    // Alice can render her custom preset
    const aliceCustomRender = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=custom:${customPresetId}&format=mp3&bitrate=128`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
    });
    expect(aliceCustomRender.statusCode).toBe(200);
    expect(aliceCustomRender.headers['x-sonora-render-preset']).toBe(
      `custom:${customPresetId}`,
    );
    expect(aliceCustomRender.headers['content-type']).toBe('audio/mpeg');

    // Create User B (bob)
    const createBobRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(aliceCookie)}`,
      },
      payload: {
        username: 'bob',
        password: 'BobPassword12345!',
        roleName: 'user',
      },
    });
    expect(createBobRes.statusCode).toBe(201);

    const bobLoginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'bob',
        password: 'BobPassword12345!',
      },
    });
    const bobCookie = extractCookieValue(
      bobLoginRes.headers['set-cookie'],
      SESSION_COOKIE_NAME,
    );
    expect(bobCookie).toBeTruthy();

    // Bob attempting to render Alice's custom preset gets 404 NotFoundError
    const bobForbiddenCustom = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=${customPresetId}&format=mp3`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(bobCookie)}`,
      },
    });
    expect(bobForbiddenCustom.statusCode).toBe(404);

    // Invalid shell characters in preset query parameter are rejected with 400 ValidationError
    const shellAttempt = await app.inject({
      method: 'GET',
      url: `/api/v1/tracks/${track.id}/render?preset=${encodeURIComponent('nightcore;id')}`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(bobCookie)}`,
      },
    });
    expect(shellAttempt.statusCode).toBe(400);

    // 8. OpenSubsonic /rest/stream.view with preset parameter and Range request support
    const subsonicStreamRes = await app.inject({
      method: 'GET',
      url: `/rest/stream.view?id=tr-${track.id}&preset=nightcore&format=wav&u=bob&p=BobPassword12345!&v=1.16.1&c=symfonium`,
      headers: {
        range: 'bytes=0-127',
      },
    });
    expect(subsonicStreamRes.statusCode).toBe(206);
    expect(subsonicStreamRes.headers['x-sonora-render-preset']).toBe(
      'nightcore',
    );
    expect(subsonicStreamRes.headers['x-sonora-render-cache']).toBe('HIT');
    expect(subsonicStreamRes.rawPayload.length).toBe(128);

    // Also supports format=preset_lofi for Subsonic clients that configure transcode format strings
    const subsonicFormatPresetRes = await app.inject({
      method: 'GET',
      url: `/rest/stream.view?id=${track.id}&format=preset_lofi&u=bob&p=BobPassword12345!&v=1.16.1&c=dsub`,
    });
    expect(subsonicFormatPresetRes.statusCode).toBe(200);
    expect(subsonicFormatPresetRes.headers['x-sonora-render-preset']).toBe(
      'lofi',
    );
    expect(subsonicFormatPresetRes.headers['content-type']).toBe('audio/mpeg');

    await app.close();
  });

  it('serves HEAD /api/v1/tracks/:id/render on cache miss without spawning ffmpeg and shuts down cleanly', async () => {
    const libraryDir = makeTempDir('sonora-fx-head-lib-');
    const cacheDir = makeTempDir('sonora-fx-head-cache-');

    const wavBytes = createToneWavBuffer(300, 22050, 440, 0.5);
    const wavPath = path.join(libraryDir, 'head-test.wav');
    fs.writeFileSync(wavPath, wavBytes);
    const stat = fs.statSync(wavPath);
    const fileSha256 = crypto
      .createHash('sha256')
      .update(wavBytes)
      .digest('hex');

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: libraryDir,
      COVER_CACHE_DIR: makeTempDir('sonora-fx-head-cov-'),
      TRANSCODE_CACHE_DIR: makeTempDir('sonora-fx-head-tc-'),
      RENDER_CACHE_DIR: cacheDir,
    });

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);

    const lib = repos.libraries.createLibrary({
      name: 'HEAD Test Library',
      rootPath: libraryDir,
    });
    const track = repos.catalog.upsertTrack({
      libraryId: lib.id,
      title: 'Head Probe Tone',
      trackNumber: 1,
      discNumber: 1,
      durationMs: 300,
      filePath: wavPath,
      fileSizeBytes: stat.size,
      fileMtimeMs: Math.floor(stat.mtimeMs),
      fileHashSha256: fileSha256,
      codec: 'wav',
      container: 'wav',
      sampleRateHz: 22050,
      channels: 2,
    });

    const renderCache = new EffectRenderCache(cacheDir, 1024 * 1024);
    const renderQueue = new BoundedRenderQueue(1, 4);
    const effectRenderManager = new EffectRenderManager({
      cache: renderCache,
      queue: renderQueue,
      repos,
      ffmpegBinary: '/nonexistent/ffmpeg-binary',
    });

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
      effectRenderCache: renderCache,
      effectRenderQueue: renderQueue,
      effectRenderManager,
      ffmpegBinary: '/nonexistent/ffmpeg-binary',
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'headadmin',
        password: 'HeadAdminPassword!123',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const cookieVal = extractCookieValue(
      setupRes.headers['set-cookie'],
      SESSION_COOKIE_NAME,
    );
    expect(cookieVal).toBeTruthy();

    const headRes = await app.inject({
      method: 'HEAD',
      url: `/api/v1/tracks/${track.id}/render?preset=nightcore&format=wav`,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${String(cookieVal)}`,
      },
    });
    expect(headRes.statusCode).toBe(200);
    expect(headRes.headers['x-sonora-render-cache']).toBe('MISS');
    expect(headRes.headers['x-sonora-render-preset']).toBe('nightcore');
    expect(headRes.headers['content-type']).toBe('audio/wav');
    expect(headRes.rawPayload.length).toBe(0);

    await expect(effectRenderManager.shutdown(500)).resolves.toBeUndefined();
    await app.close();
  });
});
