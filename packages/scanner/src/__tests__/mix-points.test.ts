import { describe, expect, it } from 'vitest';
import { computeMixPoints, NEUTRAL_MIX_POINTS } from '../mix-points.js';

const SR = 16000;

interface SynthOptions {
  seconds: number;
  /** Leading silence before the music starts. */
  silenceStartSec?: number;
  /** Trailing silence after the music ends. */
  silenceEndSec?: number;
  /** Fade-out length right before the trailing silence (falls to -30 dB). */
  fadeOutSec?: number;
  bpm?: number;
  /** Time of the first beat after the leading silence. */
  beatOffsetSec?: number;
}

/** Synthetic track: steady pad plus decaying low bursts on every beat. */
function synth(opts: SynthOptions): Float32Array {
  const n = Math.round(opts.seconds * SR);
  const out = new Float32Array(n);
  const start = opts.silenceStartSec ?? 0;
  const end = opts.seconds - (opts.silenceEndSec ?? 0);
  const fadeStart = end - (opts.fadeOutSec ?? 0);
  const period = opts.bpm ? 60 / opts.bpm : 0;
  const beat0 = start + (opts.beatOffsetSec ?? 0);
  for (let i = 0; i < n; i += 1) {
    const t = i / SR;
    if (t < start || t >= end) continue;
    let v = 0.12 * Math.sin(2 * Math.PI * 330 * t);
    if (period > 0 && t >= beat0) {
      const sinceBeat = (t - beat0) % period;
      if (sinceBeat < 0.06) {
        v += 0.7 * Math.exp(-sinceBeat * 60) * Math.sin(2 * Math.PI * 90 * t);
      }
    }
    if (t >= fadeStart && opts.fadeOutSec) {
      const progress = (t - fadeStart) / opts.fadeOutSec;
      v *= 10 ** ((-30 * progress) / 20);
    }
    out[i] = v;
  }
  return out;
}

describe('computeMixPoints (Automix transition points)', () => {
  it('finds the music start, the outro, the trailing silence, and the beat grid', () => {
    const head = synth({ seconds: 30, silenceStartSec: 2, bpm: 120 });
    // Tail: 27 s of music, a 10 s fade-out, then 3 s of silence.
    const tail = synth({
      seconds: 40,
      silenceEndSec: 3,
      fadeOutSec: 10,
      bpm: 120,
      beatOffsetSec: 0.2,
    });
    const mix = computeMixPoints(head, tail, SR, 120);

    expect(mix.introSec).toBeGreaterThanOrEqual(1.9);
    expect(mix.introSec).toBeLessThanOrEqual(2.1);
    expect(mix.endLeadSec).toBeGreaterThan(2.5);
    expect(mix.endLeadSec).toBeLessThan(5);
    // The level falls 6 dB a few seconds into the 10 s fade (13 s before the end).
    expect(mix.outroLeadSec).toBeGreaterThan(8);
    expect(mix.outroLeadSec).toBeLessThan(13.5);

    expect(mix.firstBeatSec).not.toBeNull();
    expect(Math.abs((mix.firstBeatSec ?? 0) - 2)).toBeLessThan(0.05);

    // The tail beat sits on the 0.5 s grid that started 0.2 s into the tail.
    expect(mix.tailBeatLeadSec).not.toBeNull();
    const tailBeatTime = 40 - (mix.tailBeatLeadSec ?? 0);
    const offGrid = (((tailBeatTime - 0.2) % 0.5) + 0.5) % 0.5;
    expect(Math.min(offGrid, 0.5 - offGrid)).toBeLessThan(0.05);
  });

  it('keeps a hard ending as a short outro', () => {
    const head = synth({ seconds: 30, bpm: 100 });
    const tail = synth({ seconds: 40, bpm: 100 });
    const mix = computeMixPoints(head, tail, SR, 100);
    expect(mix.introSec).toBeLessThan(0.1);
    expect(mix.endLeadSec).toBeLessThan(0.2);
    expect(mix.outroLeadSec).toBeLessThan(1.5);
  });

  it('reports no beat grid without tempo or without a pulse', () => {
    const pad = synth({ seconds: 30 });
    const withoutTempo = computeMixPoints(pad, pad, SR, null);
    expect(withoutTempo.firstBeatSec).toBeNull();
    expect(withoutTempo.tailBeatLeadSec).toBeNull();

    const withoutPulse = computeMixPoints(pad, pad, SR, 120);
    expect(withoutPulse.firstBeatSec).toBeNull();
  });

  it('falls back to neutral points for silence or empty input', () => {
    const silence = new Float32Array(SR * 5);
    expect(computeMixPoints(silence, silence, SR, 120)).toEqual(
      NEUTRAL_MIX_POINTS,
    );
    expect(computeMixPoints(new Float32Array(0), silence, SR, 120)).toEqual(
      NEUTRAL_MIX_POINTS,
    );
  });
});
