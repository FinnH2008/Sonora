import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decodeAndExtractAudioFeatures,
  extractAudioFeaturesFromPcm,
} from '../analyzer.js';
import { rateSound } from '../sound-model.js';
import { describeSound, SOUND_FEATURE_NAMES } from '../sound-profile.js';

const RATE = 16000;
const PLUCKED_NOTES = [196, 246.9, 293.7, 392, 329.6, 246.9];

/** Einfacher Zufall mit festem Ablauf. */
function createNoise(): () => number {
  let state = 1;
  return () => {
    state = (state * 48271) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
}

/** Gezupfte Saiten (Karplus-Strong), wie eine Akustikgitarre. */
function playGuitar(seconds: number): Float32Array {
  const samples = new Float32Array(seconds * RATE);
  const noise = createNoise();
  const step = Math.round(0.45 * RATE);
  for (let start = 0, note = 0; start < samples.length; start += step) {
    const pitch = PLUCKED_NOTES[note % PLUCKED_NOTES.length] ?? 196;
    note += 1;
    const string = Float32Array.from(
      { length: Math.round(RATE / pitch) },
      () => noise() * 0.4,
    );
    for (let i = 0; i < 1.6 * RATE && start + i < samples.length; i += 1) {
      const at = i % string.length;
      const value = string[at] ?? 0;
      string[at] = 0.498 * (value + (string[(at + 1) % string.length] ?? 0));
      samples[start + i] = (samples[start + i] ?? 0) + value;
    }
  }
  return samples;
}

/** Verzerrte Gitarren als Wand, dazu schnelles Schlagzeug. */
function playMetal(seconds: number): Float32Array {
  const noise = createNoise();
  return Float32Array.from({ length: seconds * RATE }, (_, i) => {
    const time = i / RATE;
    const root = [82.4, 82.4, 98, 73.4][Math.floor(time / 0.8) % 4] ?? 82.4;
    const wave = [1, 1.5, 2, 2.01].reduce(
      (sum, part) => sum + Math.sin(2 * Math.PI * root * part * time),
      0,
    );
    const wall = Math.tanh(wave * 6) * 0.35 + noise() * 0.08;
    const beat = time % 0.17;
    const drum = noise() * Math.exp(-beat * 40) * 0.5;
    return Math.max(-1, Math.min(1, wall + drum));
  });
}

function toWav(samples: Float32Array): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length * 2, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length * 2, 40);
  const body = Buffer.alloc(samples.length * 2);
  samples.forEach((value, i) => {
    body.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, value)) * 32767),
      i * 2,
    );
  });
  return Buffer.concat([header, body]);
}

describe('Klang bewerten', () => {
  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  it('hält eine gezupfte Gitarre für akustisch und Metal nicht', () => {
    const guitar = extractAudioFeaturesFromPcm(playGuitar(20), RATE);
    const metal = extractAudioFeaturesFromPcm(playMetal(20), RATE);
    expect(guitar.acousticness).toBeGreaterThan(0.6);
    expect(metal.acousticness).toBeLessThan(0.3);
    expect(guitar.energy).toBeLessThan(0.4);
    expect(metal.energy).toBeGreaterThan(0.6);
  });

  it('lässt sich von der Lautstärke nicht täuschen', () => {
    const loud = playGuitar(12);
    const before = rateSound(loud, RATE);
    const after = rateSound(
      loud.map((value) => value * 0.25),
      RATE,
    );
    expect(before?.acousticness).toBeCloseTo(after?.acousticness ?? -1, 1);
    expect(before?.energy).toBeCloseTo(after?.energy ?? -1, 1);
  });

  it('liefert zu jedem Merkmal einen Wert und zu Stille keinen', () => {
    const values = describeSound(playGuitar(5), RATE);
    expect(values).toHaveLength(SOUND_FEATURE_NAMES.length);
    expect(values?.every(Number.isFinite)).toBe(true);
    expect(rateSound(new Float32Array(RATE * 5), RATE)).toBeNull();
    expect(rateSound(playGuitar(1).subarray(0, 4000), RATE)).toBeNull();
  });

  it('urteilt nach der Mitte des Titels, nicht nach dem ruhigen Intro', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-sound-'));
    folders.push(folder);
    const file = path.join(folder, 'intro.wav');
    const song = new Float32Array(130 * RATE);
    song.set(playGuitar(35));
    song.set(playMetal(95), 35 * RATE);
    fs.writeFileSync(file, toWav(song));
    const features = await decodeAndExtractAudioFeatures(file);
    expect(features.acousticness).toBeLessThan(0.3);
    expect(features.energy).toBeGreaterThan(0.6);
    // Die Wellenform zeigt trotzdem den ganzen Titel samt leiserem Anfang.
    const average = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(average(features.waveformPeaks.slice(0, 14))).toBeLessThan(
      average(features.waveformPeaks.slice(24)),
    );
  });
});
