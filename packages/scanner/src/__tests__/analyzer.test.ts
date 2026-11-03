import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decodeAndExtractAudioFeatures } from '../analyzer.js';
import { writeSyntheticAudioFile } from '../fixtures.js';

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
  });
});
