import { describe, expect, it } from 'vitest';
import { lowestAudioQuality, resolveAudioQuality } from '../index.js';

const quality = (
  codec: string,
  bitsPerSample: number | null,
  sampleRateHz: number | null,
) =>
  resolveAudioQuality({ codec, container: null, bitsPerSample, sampleRateHz });

describe('Klangqualität', () => {
  it('unterscheidet Hi-Res, Lossless und Lossy', () => {
    expect(quality('FLAC', 24, 48_000)).toBe('hires');
    expect(quality('FLAC', 16, 96_000)).toBe('hires');
    expect(quality('FLAC', 16, 44_100)).toBe('lossless');
    expect(quality('MPEG 1 Layer 3', null, 44_100)).toBe('lossy');
    expect(quality('AAC', 24, 96_000)).toBe('lossy');
  });

  it('nennt ein Album nur so gut wie seinen schwächsten Titel', () => {
    expect(lowestAudioQuality(['hires', 'lossless'])).toBe('lossless');
    expect(lowestAudioQuality(['hires', 'lossy', 'lossless'])).toBe('lossy');
    expect(lowestAudioQuality([])).toBeNull();
  });
});
