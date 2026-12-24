import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseEnvConfig,
  RangeNotSatisfiableError,
  RateLimitError,
  ValidationError,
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
import { parseHttpByteRange } from '../stream.js';
import {
  AsyncSemaphore,
  buildFfmpegArgs,
  startLiveTranscode,
  TranscodeCache,
} from '../transcode.js';

function createSineWaveWavBuffer(durationMs = 300, sampleRate = 22050): Buffer {
  const numSamples = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  const dataSize = numSamples * 2; // 16-bit mono
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // 1 channel
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.round(Math.sin(2 * Math.PI * 440 * t) * 16000);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }
  return buffer;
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

describe('@sonora/server audio streaming & transcoding', () => {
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
          maxRetries: 5,
          retryDelay: 50,
        });
      }
    }
  });

  it('parses RFC 9110 HTTP byte ranges and throws RangeNotSatisfiableError on invalid ranges', () => {
    expect(parseHttpByteRange('bytes=0-99', 1000)).toEqual({
      start: 0,
      end: 99,
    });
    expect(parseHttpByteRange('bytes=500-', 1000)).toEqual({
      start: 500,
      end: 999,
    });
    expect(parseHttpByteRange('bytes=-200', 1000)).toEqual({
      start: 800,
      end: 999,
    });
    // End beyond total size is clamped to totalSize - 1
    expect(parseHttpByteRange('bytes=900-5000', 1000)).toEqual({
      start: 900,
      end: 999,
    });

    expect(() => parseHttpByteRange('bytes=1000-1001', 1000)).toThrow(
      RangeNotSatisfiableError,
    );
    expect(() => parseHttpByteRange('bytes=500-400', 1000)).toThrow(
      RangeNotSatisfiableError,
    );
    expect(() => parseHttpByteRange('bytes=-0', 1000)).toThrow(
      RangeNotSatisfiableError,
    );
    expect(() => parseHttpByteRange('bytes=0-10, 20-30', 1000)).toThrow(
      RangeNotSatisfiableError,
    );
    expect(() => parseHttpByteRange('items=0-10', 1000)).toThrow(
      RangeNotSatisfiableError,
    );
  });

  it('builds explicit ffmpeg argument arrays and enforces bounded concurrency in AsyncSemaphore', async () => {
    const opusArgs = buildFfmpegArgs('/music/song.flac', 'opus', 128);
    expect(opusArgs).toContain('libopus');
    expect(opusArgs).toContain('128k');
    expect(opusArgs).toContain('/music/song.flac');

    const sem = new AsyncSemaphore(2);
    const release1 = await sem.acquire();
    const release2 = await sem.acquire();
    expect(sem.activeCount()).toBe(2);

    let thirdAcquired = false;
    const thirdPromise = sem.acquire().then((rel) => {
      thirdAcquired = true;
      return rel;
    });
    expect(sem.waitingCount()).toBe(1);
    expect(thirdAcquired).toBe(false);

    release1();
    const release3 = await thirdPromise;
    expect(thirdAcquired).toBe(true);
    expect(sem.activeCount()).toBe(2);

    release2();
    release3();
    expect(sem.activeCount()).toBe(0);
  });

  it('streams direct audio with 200 OK, ReplayGain headers, 304 conditional ETag, 206 byte ranges, and 416 invalid range', async () => {
    const libraryDir = makeTempDir('sonora-stream-lib-');
    const cacheDir = makeTempDir('sonora-stream-cache-');
    const wavBytes = createSineWaveWavBuffer(250, 22050);
    const wavPath = path.join(libraryDir, 'fixture.wav');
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
      TRANSCODE_CACHE_DIR: cacheDir,
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);

    const library = repos.libraries.createLibrary({
      name: 'Main Audio',
      rootPath: libraryDir,
    });
    const artist = repos.catalog.upsertArtist({ name: 'Test Synth' });
    const album = repos.catalog.upsertAlbum({
      title: 'Range Semantics EP',
      albumArtistId: artist.id,
    });
    const track = repos.catalog.upsertTrack({
      libraryId: library.id,
      albumId: album.id,
      title: 'Sine 440',
      trackNumber: 1,
      discNumber: 1,
      durationMs: 250,
      filePath: wavPath,
      fileSizeBytes: stat.size,
      fileMtimeMs: Math.floor(stat.mtimeMs),
      fileHashSha256: fileSha256,
      codec: 'wav',
      container: 'WAVE',
      sampleRateHz: 22050,
      channels: 1,
      replaygainTrackGain: -6.5,
      replaygainTrackPeak: 0.98855,
      replaygainAlbumGain: -5.25,
      replaygainAlbumPeak: 0.995,
    });

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // Unauthenticated stream request returns 401
    const unauthRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}`,
    });
    expect(unauthRes.statusCode).toBe(401);

    // Setup admin and issue an API key for ?apiKey= streaming
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'streamer',
        password: 'StreamerPassword123!',
      },
    });
    const sessionCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    const keyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      payload: { label: 'HTML5 Audio Element' },
    });
    const { apiKey } = keyRes.json() as { apiKey: string };

    // 1. Full 200 OK stream using ?apiKey=
    const fullRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}?apiKey=${apiKey}`,
    });
    expect(fullRes.statusCode).toBe(200);
    expect(fullRes.headers['content-type']).toBe('audio/wav');
    expect(fullRes.headers['accept-ranges']).toBe('bytes');
    expect(fullRes.headers['content-length']).toBe(String(wavBytes.length));
    expect(fullRes.headers['x-replaygain-track-gain']).toBe('-6.50 dB');
    expect(fullRes.headers['x-replaygain-track-peak']).toBe('0.988550');
    expect(fullRes.headers['x-replaygain-album-gain']).toBe('-5.25 dB');
    expect(fullRes.headers['x-replaygain-album-peak']).toBe('0.995000');
    expect(fullRes.headers['x-sonora-duration-seconds']).toBe('0.250');
    expect(Buffer.compare(fullRes.rawPayload, wavBytes)).toBe(0);

    const etag = fullRes.headers.etag as string;
    expect(etag).toBeTruthy();

    // 2. Conditional If-None-Match -> 304 Not Modified
    const notModifiedRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      headers: {
        'if-none-match': etag,
      },
    });
    expect(notModifiedRes.statusCode).toBe(304);
    expect(notModifiedRes.rawPayload.length).toBe(0);

    // 3. Explicit byte range: bytes=0-63 -> 206 Partial Content
    const rangeStartEnd = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      headers: {
        range: 'bytes=0-63',
      },
    });
    expect(rangeStartEnd.statusCode).toBe(206);
    expect(rangeStartEnd.headers['content-range']).toBe(
      `bytes 0-63/${String(wavBytes.length)}`,
    );
    expect(rangeStartEnd.headers['content-length']).toBe('64');
    expect(
      Buffer.compare(rangeStartEnd.rawPayload, wavBytes.subarray(0, 64)),
    ).toBe(0);

    // 4. Open-ended range: bytes=100- -> 206 Partial Content
    const rangeOpen = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      headers: {
        range: 'bytes=100-',
      },
    });
    expect(rangeOpen.statusCode).toBe(206);
    expect(rangeOpen.headers['content-range']).toBe(
      `bytes 100-${String(wavBytes.length - 1)}/${String(wavBytes.length)}`,
    );
    expect(Buffer.compare(rangeOpen.rawPayload, wavBytes.subarray(100))).toBe(
      0,
    );

    // 5. Suffix range: bytes=-128 -> 206 Partial Content
    const rangeSuffix = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      headers: {
        range: 'bytes=-128',
      },
    });
    expect(rangeSuffix.statusCode).toBe(206);
    expect(
      Buffer.compare(
        rangeSuffix.rawPayload,
        wavBytes.subarray(wavBytes.length - 128),
      ),
    ).toBe(0);

    // 6. Invalid / out-of-bounds range -> 416 Range Not Satisfiable with Content-Range: bytes */total
    const invalidRangeRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      headers: {
        range: `bytes=${String(wavBytes.length + 500)}-${String(wavBytes.length + 1000)}`,
      },
    });
    expect(invalidRangeRes.statusCode).toBe(416);
    expect(invalidRangeRes.headers['content-range']).toBe(
      `bytes */${String(wavBytes.length)}`,
    );

    // 7. Soft-deleted track returns 404
    repos.catalog.softDeleteTrack(track.id);
    const deletedRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
    });
    expect(deletedRes.statusCode).toBe(404);

    await app.close();
  });

  it('transcodes audio via ffmpeg, populates the on-disk LRU cache for seekable HITs, evicts oldest entries, and kills ffmpeg on client abort', async () => {
    const libraryDir = makeTempDir('sonora-tc-lib-');
    const cacheDir = makeTempDir('sonora-tc-cache-');
    const wavBytes = createSineWaveWavBuffer(400, 22050);
    const wavPath = path.join(libraryDir, 'source.wav');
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
      TRANSCODE_CACHE_DIR: cacheDir,
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);

    const library = repos.libraries.createLibrary({
      name: 'Transcode Lib',
      rootPath: libraryDir,
    });
    const track = repos.catalog.upsertTrack({
      libraryId: library.id,
      title: 'Transcode Source',
      durationMs: 400,
      filePath: wavPath,
      fileSizeBytes: stat.size,
      fileMtimeMs: Math.floor(stat.mtimeMs),
      fileHashSha256: fileSha256,
      codec: 'wav',
      container: 'WAVE',
      sampleRateHz: 22050,
      channels: 1,
    });

    const transcodeCache = new TranscodeCache(cacheDir, 50 * 1024 * 1024);
    const transcodeSemaphore = new AsyncSemaphore(2);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
      transcodeCache,
      transcodeSemaphore,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'tcadmin',
        password: 'TcAdminPassword123!',
      },
    });
    const sessionCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    // 1. Live MP3 transcode (MISS)
    const missRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}?format=mp3&maxBitrate=128`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
    });
    expect(missRes.statusCode).toBe(200);
    expect(missRes.headers['x-sonora-transcode-cache']).toBe('MISS');
    expect(missRes.headers['x-sonora-transcode-bitrate']).toBe('128');
    expect(missRes.headers['content-type']).toBe('audio/mpeg');
    expect(missRes.rawPayload.length).toBeGreaterThan(200);
    expect(transcodeCache.getStats().entryCount).toBe(1);

    // 2. Subsequent MP3 request hits on-disk LRU cache (HIT) and supports 206 Partial Content Range
    const hitRangeRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}?format=mp3&maxBitrate=128`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      headers: {
        range: 'bytes=0-31',
      },
    });
    expect(hitRangeRes.statusCode).toBe(206);
    expect(hitRangeRes.headers['x-sonora-transcode-cache']).toBe('HIT');
    expect(hitRangeRes.rawPayload.length).toBe(32);
    expect(
      Buffer.compare(
        hitRangeRes.rawPayload,
        missRes.rawPayload.subarray(0, 32),
      ),
    ).toBe(0);

    // 3. Verify LRU eviction when maxBytes budget is tight
    const tinyCacheDir = makeTempDir('sonora-tiny-lru-');
    const singleFileSize = missRes.rawPayload.length;
    // Allow at most 1.5x of a single file so adding a 2nd entry evicts the 1st
    const tinyCache = new TranscodeCache(
      tinyCacheDir,
      Math.floor(singleFileSize * 1.5),
    );
    const key1 = tinyCache.computeKey(fileSha256, 'mp3', 128);
    const tmp1 = tinyCache.createTempFilePath(key1, 'mp3');
    fs.writeFileSync(tmp1, missRes.rawPayload);
    tinyCache.commitTempFile(key1, 'mp3', tmp1);
    expect(tinyCache.get(key1)).not.toBeNull();

    const key2 = tinyCache.computeKey(fileSha256, 'mp3', 192);
    const tmp2 = tinyCache.createTempFilePath(key2, 'mp3');
    fs.writeFileSync(tmp2, missRes.rawPayload);
    tinyCache.commitTempFile(key2, 'mp3', tmp2);

    // key1 (oldest) must have been evicted to stay under maxBytes
    expect(tinyCache.get(key1)).toBeNull();
    expect(tinyCache.get(key2)).not.toBeNull();
    expect(tinyCache.getStats().entryCount).toBe(1);

    // 4. Verify client disconnect/abort kills ffmpeg process and releases semaphore slot
    const liveHandle = await startLiveTranscode({
      inputPath: wavPath,
      fileSha256,
      format: 'opus',
      bitrateKbps: 96,
      semaphore: transcodeSemaphore,
      cache: transcodeCache,
    });
    liveHandle.abort();
    expect(transcodeSemaphore.activeCount()).toBe(0);

    // 5. Verify ?maxBitrate=192 with default format=raw triggers lossy transcoding instead of raw bypass
    const cappedRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${track.id}?maxBitrate=192`,
      cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
    });
    expect(cappedRes.statusCode).toBe(200);
    expect(cappedRes.headers['x-sonora-stream-quality']).toBeUndefined();
    expect(cappedRes.headers['x-sonora-transcode-bitrate']).toBe('192');
    expect(cappedRes.headers['content-type']).toBe('audio/mpeg');
    expect(cappedRes.rawPayload.length).toBeGreaterThan(200);

    // 6. Verify AsyncSemaphore removes aborted queued waiters cleanly
    const singleSlot = new AsyncSemaphore(1);
    const releaseFirst = await singleSlot.acquire();
    const waitAbort = new AbortController();
    const queuedPromise = singleSlot.acquire(waitAbort.signal);
    expect(singleSlot.waitingCount()).toBe(1);
    waitAbort.abort();
    await expect(queuedPromise).rejects.toBeInstanceOf(ValidationError);
    expect(singleSlot.waitingCount()).toBe(0);
    releaseFirst();

    await app.close();
  });

  it('frees the transcode slot even when the listener stops reading', async () => {
    const dir = makeTempDir('sonora-slow-listener-');
    const wavPath = path.join(dir, 'lang.wav');
    fs.writeFileSync(wavPath, createSineWaveWavBuffer(20_000));
    const cache = new TranscodeCache(path.join(dir, 'cache'), 50_000_000);
    const semaphore = new AsyncSemaphore(1);
    const start = (sha: string) =>
      startLiveTranscode({
        inputPath: wavPath,
        fileSha256: sha.repeat(64),
        format: 'mp3',
        bitrateKbps: 320,
        semaphore,
        cache,
      });

    const paused = await start('a');
    // Niemand liest „paused“, trotzdem kommt der nächste Titel dran.
    const next = await start('b');
    let nextBytes = 0;
    for await (const chunk of next.stream)
      nextBytes += (chunk as Buffer).length;
    expect(nextBytes).toBeGreaterThan(300_000);
    expect(semaphore.activeCount()).toBe(0);

    // Der pausierte Hörer bekommt danach noch jedes Byte.
    let pausedBytes = 0;
    for await (const chunk of paused.stream)
      pausedBytes += (chunk as Buffer).length;
    expect(pausedBytes).toBe(nextBytes);
    expect(cache.getStats().entryCount).toBe(2);
  });

  it('sends AAC in short pieces instead of one block at the very end', async () => {
    const dir = makeTempDir('sonora-aac-pieces-');
    const wavPath = path.join(dir, 'aac.wav');
    fs.writeFileSync(wavPath, createSineWaveWavBuffer(6000));
    const handle = await startLiveTranscode({
      inputPath: wavPath,
      fileSha256: 'd'.repeat(64),
      format: 'aac',
      bitrateKbps: 128,
      semaphore: new AsyncSemaphore(1),
      cache: new TranscodeCache(path.join(dir, 'cache'), 50_000_000),
    });
    const chunks: Buffer[] = [];
    for await (const chunk of handle.stream) chunks.push(chunk as Buffer);
    const pieces = Buffer.concat(chunks).toString('latin1').split('moof');
    expect(pieces.length - 1).toBeGreaterThanOrEqual(5);
  });

  it('still transcodes when the cache folder cannot be written', async () => {
    const dir = makeTempDir('sonora-no-cache-');
    const wavPath = path.join(dir, 'kurz.wav');
    fs.writeFileSync(wavPath, createSineWaveWavBuffer(2_000));
    const cacheDir = path.join(dir, 'cache');
    const cache = new TranscodeCache(cacheDir, 50_000_000);
    fs.rmSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheDir, 'keine Ordner hier');
    const semaphore = new AsyncSemaphore(1);
    const handle = await startLiveTranscode({
      inputPath: wavPath,
      fileSha256: 'c'.repeat(64),
      format: 'mp3',
      bitrateKbps: 128,
      semaphore,
      cache,
    });
    let bytes = 0;
    for await (const chunk of handle.stream) bytes += (chunk as Buffer).length;
    expect(bytes).toBeGreaterThan(10_000);
    expect(semaphore.activeCount()).toBe(0);
  });

  it('rejects semaphore queue overflow with RateLimitError and maintains accurate TranscodeCache totalSizeBytes', async () => {
    const sem = new AsyncSemaphore(1, 1);
    const rel1 = await sem.acquire();
    const waitPromise = sem.acquire();
    await expect(sem.acquire()).rejects.toBeInstanceOf(RateLimitError);
    rel1();
    const rel2 = await waitPromise;
    rel2();

    const cacheDir = makeTempDir('sonora-tc-size-');
    const cache = new TranscodeCache(cacheDir, 10_000);
    const key1 = '1'.repeat(64);
    const key2 = '2'.repeat(64);

    const tmp1 = cache.createTempFilePath(key1, 'mp3');
    fs.writeFileSync(tmp1, Buffer.alloc(400, 1));
    const hit1 = cache.commitTempFile(key1, 'mp3', tmp1);
    expect(hit1?.sizeBytes).toBe(400);
    expect(cache.getStats().totalSizeBytes).toBe(400);

    // Re-reading via get() when file size grew externally updates totalSizeBytes delta accurately
    fs.writeFileSync(hit1?.filePath ?? '', Buffer.alloc(650, 2));
    const refreshed = cache.get(key1);
    expect(refreshed?.sizeBytes).toBe(650);
    expect(cache.getStats().totalSizeBytes).toBe(650);

    const tmp2 = cache.createTempFilePath(key2, 'mp3');
    fs.writeFileSync(tmp2, Buffer.alloc(350, 3));
    cache.commitTempFile(key2, 'mp3', tmp2);
    expect(cache.getStats().totalSizeBytes).toBe(1000);

    // Re-committing same key adjusts size without double counting
    const tmp1Replace = cache.createTempFilePath(key1, 'mp3');
    fs.writeFileSync(tmp1Replace, Buffer.alloc(250, 4));
    cache.commitTempFile(key1, 'mp3', tmp1Replace);
    expect(cache.getStats().totalSizeBytes).toBe(600);
  });

  it('honors explicit format=mp3 with maxBitrate=1411, recognizes ALAC as Hi-Res-Lossless, and avoids re-encoding lower-bitrate lossy files', async () => {
    const libraryDir = makeTempDir('sonora-pass-lib-');
    const cacheDir = makeTempDir('sonora-pass-cache-');
    const wavBytes = createSineWaveWavBuffer(250, 22050);

    const alacPath = path.join(libraryDir, 'alac-track.m4a');
    fs.writeFileSync(alacPath, wavBytes);
    const alacStat = fs.statSync(alacPath);
    const alacSha = crypto.createHash('sha256').update(wavBytes).digest('hex');

    const lossyPath = path.join(libraryDir, 'lossy-track.mp3');
    fs.writeFileSync(lossyPath, wavBytes);
    const lossyStat = fs.statSync(lossyPath);

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      TRANSCODE_CACHE_DIR: cacheDir,
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);

    const library = repos.libraries.createLibrary({
      name: 'Passthrough Test Lib',
      rootPath: libraryDir,
    });
    const alacTrack = repos.catalog.upsertTrack({
      libraryId: library.id,
      title: 'ALAC Source',
      durationMs: 250,
      filePath: alacPath,
      fileSizeBytes: alacStat.size,
      fileMtimeMs: Math.floor(alacStat.mtimeMs),
      fileHashSha256: alacSha,
      codec: 'aac',
      container: 'ALAC',
      sampleRateHz: 96000,
      bitsPerSample: 24,
      channels: 2,
    });
    const lossyTrack = repos.catalog.upsertTrack({
      libraryId: library.id,
      title: 'Lossy 192',
      durationMs: 250,
      filePath: lossyPath,
      fileSizeBytes: lossyStat.size,
      fileMtimeMs: Math.floor(lossyStat.mtimeMs),
      fileHashSha256: `${alacSha.slice(0, 60)}beef`,
      codec: 'mp3',
      container: 'MPEG',
      bitrateKbps: 192,
      sampleRateHz: 44100,
      channels: 2,
    });

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
      transcodeCache: new TranscodeCache(cacheDir, 20 * 1024 * 1024),
      transcodeSemaphore: new AsyncSemaphore(2),
    });

    try {
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'passadmin', password: 'PassAdminPassword123!' },
      });
      const sessionCookie =
        extractCookieValue(
          setupRes.headers['set-cookie'],
          SESSION_COOKIE_NAME,
        ) ?? '';

      // 1. Explicit format=mp3&maxBitrate=1411 must transcode instead of bypassing
      const explicitMp3Res = await app.inject({
        method: 'GET',
        url: `/api/stream/${alacTrack.id}?format=mp3&maxBitrate=1411`,
        cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      });
      expect(explicitMp3Res.statusCode).toBe(200);
      expect(explicitMp3Res.headers['content-type']).toBe('audio/mpeg');
      expect(explicitMp3Res.headers['x-sonora-transcode-cache']).toBe('MISS');

      // 2. ALAC raw passthrough advertises Hi-Res-Lossless
      const alacRawRes = await app.inject({
        method: 'GET',
        url: `/api/stream/${alacTrack.id}?format=raw`,
        cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      });
      expect(alacRawRes.statusCode).toBe(200);
      expect(alacRawRes.headers['x-sonora-stream-quality']).toBe(
        'Hi-Res-Lossless',
      );

      // 3. Lossy 192kbps with format=raw&maxBitrate=320 passes through directly
      const lossyCapRes = await app.inject({
        method: 'GET',
        url: `/api/stream/${lossyTrack.id}?format=raw&maxBitrate=320`,
        cookies: { [SESSION_COOKIE_NAME]: sessionCookie },
      });
      expect(lossyCapRes.statusCode).toBe(200);
      expect(lossyCapRes.headers['x-sonora-stream-quality']).toBe(
        'Direct-Play',
      );
      expect(Buffer.compare(lossyCapRes.rawPayload, wavBytes)).toBe(0);
    } finally {
      await app.close();
    }
  });
});
