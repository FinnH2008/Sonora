import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, createRepositories, runMigrations } from '@sonora/db';
import {
  BackgroundAnalysisManager,
  decodeAndExtractAudioFeatures,
  extractAudioFeaturesFromPcm,
} from '../analyzer.js';
import { writeSyntheticAudioFile } from '../fixtures.js';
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
});
