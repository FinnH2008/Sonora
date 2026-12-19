import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, createRepositories, runMigrations } from '@sonora/db';
import {
  analyzeSpectralCutoffFromPcm,
  BackgroundAnalysisManager,
  decodeAndExtractAudioFeatures,
  extractAudioFeaturesFromPcm,
} from '../analyzer.js';
import { writeSyntheticAudioFile } from '../fixtures.js';
import { classifyCodec, detectDjRemixAndSetTag } from '../metadata-utils.js';
import { resolveRealMediaPath } from '../scanner.js';

function cosineSim(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA * normB);
  return denom <= 1e-9 ? 0 : dot / denom;
}

describe('Audio Feature & Embedding Extractor (Prompt 12)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-analyzer-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('extracts tempo, key/scale, loudness, mood descriptors, and a 24-D unit L2 embedding from synthetic audio', async () => {
    const cMajor90File = path.join(tempDir, 'c-major-90bpm.wav');
    const aMinor140File = path.join(tempDir, 'a-minor-140bpm.wav');
    const aMinor140TwinFile = path.join(tempDir, 'a-minor-140bpm-twin.wav');

    writeSyntheticAudioFile(cMajor90File, {
      durationMs: 4000,
      frequencyHz: 261.63,
      chordFrequenciesHz: [261.63, 329.63, 392.0], // C4-E4-G4 (C major)
      pulseBpm: 90,
      amplitudeScale: 0.35,
      title: 'Warm C Major 90',
    });

    writeSyntheticAudioFile(aMinor140File, {
      durationMs: 4000,
      frequencyHz: 220.0,
      chordFrequenciesHz: [220.0, 261.63, 329.63, 440.0], // A3-C4-E4-A4 (A minor)
      pulseBpm: 140,
      amplitudeScale: 0.85,
      title: 'Energetic A Minor 140',
    });

    writeSyntheticAudioFile(aMinor140TwinFile, {
      durationMs: 4000,
      frequencyHz: 220.0,
      chordFrequenciesHz: [220.0, 261.63, 329.63, 440.0], // Same A minor chord & tempo
      pulseBpm: 140,
      amplitudeScale: 0.8,
      title: 'Energetic A Minor 140 Twin',
    });

    const cMajorFeatures = await decodeAndExtractAudioFeatures(cMajor90File);
    const aMinorFeatures = await decodeAndExtractAudioFeatures(aMinor140File);
    const aMinorTwinFeatures =
      await decodeAndExtractAudioFeatures(aMinor140TwinFile);

    // Verify 24-D unit L2-normalized embedding
    expect(cMajorFeatures.embedding).toHaveLength(24);
    const norm = Math.sqrt(
      cMajorFeatures.embedding.reduce((acc, v) => acc + v * v, 0),
    );
    expect(norm).toBeCloseTo(1.0, 3);

    // Tempo & loudness differentiation
    expect(aMinorFeatures.bpm).toBeGreaterThan(cMajorFeatures.bpm + 20);
    expect(aMinorFeatures.loudnessLufs).toBeGreaterThan(
      cMajorFeatures.loudnessLufs,
    );
    expect(aMinorFeatures.energy).toBeGreaterThan(cMajorFeatures.energy);

    // Key & scale detection
    expect(cMajorFeatures.musicalKey).toBe('C');
    expect(cMajorFeatures.musicalScale).toBe('major');
    expect(aMinorFeatures.musicalKey).toBe('A');
    expect(aMinorFeatures.musicalScale).toBe('minor');

    // Embedding cosine similarity ranks the acoustic twin higher than the contrasting track
    const simTwin = cosineSim(
      aMinorFeatures.embedding,
      aMinorTwinFeatures.embedding,
    );
    const simContrast = cosineSim(
      aMinorFeatures.embedding,
      cMajorFeatures.embedding,
    );
    expect(simTwin).toBeGreaterThan(0.95);
    expect(simTwin).toBeGreaterThan(simContrast);

    // Verify 64-bin normalized waveformPeaks
    expect(cMajorFeatures.waveformPeaks).toHaveLength(64);
    for (const peak of cMajorFeatures.waveformPeaks) {
      expect(Number.isFinite(peak)).toBe(true);
      expect(peak).toBeGreaterThanOrEqual(0);
      expect(peak).toBeLessThanOrEqual(1);
    }
  });

  it('respects valid embedded bpm/initialKey hints and persists 64-bin waveformPeaks via concurrent workers', async () => {
    const sampleRate = 8000;
    const samples = new Float32Array(sampleRate * 2);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }

    const withHints = extractAudioFeaturesFromPcm(samples, sampleRate, {
      bpm: 128,
      initialKey: 'F#m',
    });
    expect(withHints.bpm).toBe(128);
    expect(withHints.musicalKey).toBe('F#');
    expect(withHints.musicalScale).toBe('minor');
    expect(withHints.embedding).toHaveLength(24);
    expect(withHints.waveformPeaks).toHaveLength(64);

    // Invalid hints must fall back to DSP detection
    const invalidHints = extractAudioFeaturesFromPcm(samples, sampleRate, {
      bpm: 9999,
      initialKey: 'INVALID_KEY',
    });
    expect(invalidHints.bpm).toBeGreaterThanOrEqual(60);
    expect(invalidHints.bpm).toBeLessThanOrEqual(190);
    expect(invalidHints.waveformPeaks).toHaveLength(64);

    // Concurrent background analysis persistence of waveformPeaks & embedded rawTags hints
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const mediaRoot = path.join(tempDir, 'media-concurrent');
    fs.mkdirSync(mediaRoot, { recursive: true });
    const lib = repos.libraries.createLibrary({
      name: 'Concurrent Analysis',
      rootPath: mediaRoot,
    });

    const f1 = path.join(mediaRoot, 't1.wav');
    const f2 = path.join(mediaRoot, 't2.wav');
    writeSyntheticAudioFile(f1, { durationMs: 1000, title: 'T1' });
    writeSyntheticAudioFile(f2, { durationMs: 1000, title: 'T2' });

    const t1 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      title: 'T1',
      durationMs: 1000,
      filePath: 't1.wav',
      fileSizeBytes: fs.statSync(f1).size,
      fileMtimeMs: Math.trunc(fs.statSync(f1).mtimeMs),
      fileHashSha256: 'hash_t1',
      codec: 'wav',
      container: 'WAV',
      rawTags: { bpm: 174, initialKey: '8A' },
    });
    const t2 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      title: 'T2',
      durationMs: 1000,
      filePath: 't2.wav',
      fileSizeBytes: fs.statSync(f2).size,
      fileMtimeMs: Math.trunc(fs.statSync(f2).mtimeMs),
      fileHashSha256: 'hash_t2',
      codec: 'wav',
      container: 'WAV',
    });

    const manager = new BackgroundAnalysisManager(repos, {
      throttleMs: 0,
      concurrency: 2,
    });
    const processed = await manager.start();
    expect(processed).toBe(2);

    const feat1 = repos.audioFeatures.getByTrackId(t1.id);
    expect(feat1?.bpm).toBe(174);
    expect(feat1?.musicalKey).toBe('A');
    expect(feat1?.musicalScale).toBe('minor');

    expect(repos.catalog.getTrackById(t1.id).waveformPeaks).toHaveLength(64);
    expect(repos.catalog.getTrackById(t2.id).waveformPeaks).toHaveLength(64);

    // Automix transition points are measured with the same analysis (ffmpeg head + tail).
    expect(feat1?.mix).not.toBeNull();
    expect(feat1?.mix?.introSec).toBeGreaterThanOrEqual(0);
    expect(feat1?.mix?.endLeadSec).toBeGreaterThanOrEqual(0);

    // Tracks analyzed before Automix get measured once more, then stay settled.
    repos.audioFeatures.upsertFeatures({
      trackId: t2.id,
      fileHashSha256: 'hash_t2',
      status: 'completed',
      bpm: 120,
      embedding: feat1?.embedding ?? [],
    });
    expect(repos.audioFeatures.getByTrackId(t2.id)?.mix).toBeNull();
    expect(await manager.start()).toBe(1);
    expect(repos.audioFeatures.getByTrackId(t2.id)?.mix).not.toBeNull();
    expect(await manager.start()).toBe(0);

    await manager.shutdown();
    db.close();
  });

  it('skips previously failed unchanged files on subsequent start() calls and shuts down cleanly', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const mediaRoot = path.join(tempDir, 'media');
    fs.mkdirSync(mediaRoot, { recursive: true });

    const lib = repos.libraries.createLibrary({
      name: 'Analyzer Fault Tolerance',
      rootPath: mediaRoot,
    });
    const invalidPath = path.join(mediaRoot, 'not-real-audio.wav');
    fs.writeFileSync(invalidPath, 'corrupt-bytes');

    repos.catalog.upsertTrack({
      libraryId: lib.id,
      title: 'Corrupt File',
      durationMs: 1000,
      filePath: 'not-real-audio.wav',
      fileSizeBytes: 13,
      fileMtimeMs: 1,
      fileHashSha256: 'bad_hash',
      codec: 'wav',
      container: 'WAV',
    });

    const manager = new BackgroundAnalysisManager(repos, { throttleMs: 0 });
    const firstProcessed = await manager.start();
    expect(firstProcessed).toBe(1);
    expect(manager.getStatus().failedTracks).toBe(1);
    expect(manager.getStatus().pendingTracks).toBe(0);

    // Second run must NOT retry unchanged failed tracks infinitely
    const secondProcessed = await manager.start();
    expect(secondProcessed).toBe(0);

    // Path traversal escapes are blocked before spawning decoder
    expect(() => resolveRealMediaPath(mediaRoot, '../outside.wav')).toThrow();

    await manager.shutdown();
    db.close();
  });

  it('detects 16 kHz spectral brickwall cutoffs as upsampled suspects while passing full-band and quiet bass signals', async () => {
    const sampleRate = 44100;
    const len = sampleRate * 2;

    // 1) Full-band broadband signal (energy up to 21 kHz) -> NOT upsampled
    const fullBand = new Float32Array(len);
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      fullBand[i] =
        0.15 * Math.sin(2 * Math.PI * 1000 * t) +
        0.1 * Math.sin(2 * Math.PI * 11000 * t) +
        0.1 * Math.sin(2 * Math.PI * 15000 * t) +
        0.1 * Math.sin(2 * Math.PI * 18500 * t) +
        0.1 * Math.sin(2 * Math.PI * 20800 * t);
    }
    const fullRes = analyzeSpectralCutoffFromPcm(fullBand, sampleRate);
    expect(fullRes.isUpsampledSuspect).toBe(false);

    // 2) Sharp 16 kHz brickwall cutoff (no energy above 16 kHz) -> upsampled suspect
    const cutoff16k = new Float32Array(len);
    for (let i = 0; i < len; i += 1) {
      const t = i / sampleRate;
      cutoff16k[i] =
        0.15 * Math.sin(2 * Math.PI * 1000 * t) +
        0.12 * Math.sin(2 * Math.PI * 11000 * t) +
        0.12 * Math.sin(2 * Math.PI * 15000 * t);
    }
    const suspectRes = analyzeSpectralCutoffFromPcm(cutoff16k, sampleRate);
    expect(suspectRes.isUpsampledSuspect).toBe(true);
    expect(suspectRes.spectralCutoffHz).toBeGreaterThanOrEqual(15000);
    expect(suspectRes.spectralCutoffHz).toBeLessThanOrEqual(17000);

    // 3) Quiet / bass-only signal (natural lack of >10 kHz energy) -> NOT flagged
    const bassOnly = new Float32Array(len);
    for (let i = 0; i < len; i += 1) {
      bassOnly[i] = 0.25 * Math.sin((2 * Math.PI * 120 * i) / sampleRate);
    }
    const bassRes = analyzeSpectralCutoffFromPcm(bassOnly, sampleRate);
    expect(bassRes.isUpsampledSuspect).toBe(false);

    // 4) End-to-end ffmpeg FLAC decode with 16 kHz lowpass vs fullband 44.1 kHz
    const fakeFlac = path.join(tempDir, 'fake-lossless.flac');
    const trueFlac = path.join(tempDir, 'true-lossless.flac');
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'anoisesrc=color=white:amplitude=0.35:sample_rate=44100:duration=2',
        '-af',
        'lowpass=f=16000,lowpass=f=16000,lowpass=f=16000',
        '-c:a',
        'flac',
        fakeFlac,
      ],
      { stdio: 'ignore' },
    );
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'anoisesrc=color=white:amplitude=0.35:sample_rate=44100:duration=2',
        '-c:a',
        'flac',
        trueFlac,
      ],
      { stdio: 'ignore' },
    );

    const fakeFeatures = await decodeAndExtractAudioFeatures(fakeFlac);
    const trueFeatures = await decodeAndExtractAudioFeatures(trueFlac);
    expect(fakeFeatures.isUpsampledSuspect).toBe(true);
    expect(fakeFeatures.spectralCutoffHz).toBeLessThan(18000);
    expect(trueFeatures.isUpsampledSuspect).toBe(false);
  });

  it('classifies DSD (.dsf/.dff) and detects DJ remixes/edits and set tags without false positives', () => {
    expect(classifyCodec('.dsf', undefined)).toEqual({
      codec: 'wav',
      container: 'DSF',
    });
    expect(classifyCodec('.dff', undefined)).toEqual({
      codec: 'wav',
      container: 'DFF',
    });

    expect(
      detectDjRemixAndSetTag({
        title: 'Midnight Pulse (Extended Mix)',
        genres: ['Melodic Techno'],
        comments: ['set: Peak Time'],
      }),
    ).toEqual({ isDjRemix: true, setTag: 'Peak Time' });

    expect(
      detectDjRemixAndSetTag({
        title: 'Sunset Horizon',
        artistRoles: ['main', 'remixer'],
        grouping: 'Warmup',
      }),
    ).toEqual({ isDjRemix: true, setTag: 'Warmup' });

    expect(
      detectDjRemixAndSetTag({
        title: 'Kind of Blue',
        albumTitle: 'Kind of Blue (2025 Limited Edition)',
        filePath: 'Miles Davis/Kind of Blue/01 - So What.flac',
        libraryName: 'HiFi Archive',
      }),
    ).toEqual({ isDjRemix: false, setTag: null });
  });

  it('marks missing audio files (ENOENT) as failed in analyzeTrackById without throwing unhandled exceptions', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const mediaRoot = path.join(tempDir, 'media-enoent');
    fs.mkdirSync(mediaRoot, { recursive: true });

    const lib = repos.libraries.createLibrary({
      name: 'Analyzer ENOENT',
      rootPath: mediaRoot,
    });
    const missingFile = path.join(mediaRoot, 'disappeared.wav');
    writeSyntheticAudioFile(missingFile, {
      durationMs: 1000,
      title: 'Missing',
    });
    const stat = fs.statSync(missingFile);
    const track = repos.catalog.upsertTrack({
      libraryId: lib.id,
      title: 'Disappeared Track',
      durationMs: 1000,
      filePath: 'disappeared.wav',
      fileSizeBytes: stat.size,
      fileMtimeMs: Math.trunc(stat.mtimeMs),
      fileHashSha256: 'hash_missing',
      codec: 'wav',
      container: 'WAV',
    });

    fs.unlinkSync(missingFile);

    const manager = new BackgroundAnalysisManager(repos, { throttleMs: 0 });
    const result = await manager.analyzeTrackById(track.id);
    expect(result.status).toBe('failed');
    expect(result.errorMessage).toBeTruthy();
    expect(repos.audioFeatures.getByTrackId(track.id)?.status).toBe('failed');

    await manager.shutdown();
    db.close();
  });
});
