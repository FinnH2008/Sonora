import { BUILT_IN_AUDIO_PRESETS } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  computeAudioPulse,
  SILENT_PULSE,
  syntheticBreath,
} from '../studio/audio-pulse.js';
import {
  FILTER_WORLDS,
  mixHex,
  resolveFilterWorld,
} from '../studio/filter-worlds.js';
import {
  resolveNavDirection,
  staggerDelay,
  viewTransitionFrames,
} from '../studio/motion.js';
import { resolveMoreDestinations } from '../studio/MoreSheet.js';
import { resolveIngestProgress } from '../studio/StudioTopBar.js';

describe('Studio-Bewegungssystem', () => {
  it('staffelt Verzögerungen und begrenzt sie nach oben', () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(-3)).toBe(0);
    expect(staggerDelay(2)).toBeCloseTo(0.07);
    expect(staggerDelay(500)).toBe(0.32);
    expect(staggerDelay(Number.NaN)).toBe(0);
  });

  it('leitet die Richtung eines Ansichtswechsels aus der Tiefe ab', () => {
    expect(resolveNavDirection(0, 1)).toBe('forward');
    expect(resolveNavDirection(1, 0)).toBe('back');
    expect(resolveNavDirection(0, 0)).toBe('lateral');
  });

  it('spiegelt Vorwärts- und Rückwärtsbewegung', () => {
    const forward = viewTransitionFrames('forward');
    const back = viewTransitionFrames('back');
    expect(forward.initial.x).toBeGreaterThan(0);
    expect(back.initial.x).toBe(-forward.initial.x);
    expect(viewTransitionFrames('lateral').initial.x).toBe(0);
  });
});

describe('Audio-Puls', () => {
  it('bleibt bei Stille ruhig', () => {
    const next = computeAudioPulse(new Float32Array(16), SILENT_PULSE);
    expect(next.level).toBe(0);
    expect(next.bass).toBe(0);
    expect(next.beat).toBe(0);
  });

  it('erkennt einen Bass-Schlag nach ruhiger Phase und lässt ihn abklingen', () => {
    let state = SILENT_PULSE;
    const quiet = new Float32Array(16).fill(0.05);
    for (let i = 0; i < 60; i += 1) state = computeAudioPulse(quiet, state);
    const kick = new Float32Array(16).fill(0.05);
    kick.fill(0.9, 0, 4);
    const hit = computeAudioPulse(kick, state);
    expect(hit.beat).toBeGreaterThan(0.8);
    const after = computeAudioPulse(quiet, hit);
    expect(after.beat).toBeLessThan(hit.beat);
  });

  it('skaliert mit der Verstärkung der Filterwelt und bleibt im Bereich 0–1', () => {
    const bars = new Float32Array(16).fill(0.3);
    const soft = computeAudioPulse(bars, SILENT_PULSE, 0.3);
    const strong = computeAudioPulse(bars, SILENT_PULSE, 1.5);
    expect(strong.level).toBeGreaterThan(soft.level);
    const wild = computeAudioPulse(
      new Float32Array(16).fill(5),
      SILENT_PULSE,
      9,
    );
    expect(wild.level).toBeLessThanOrEqual(1);
    expect(wild.beat).toBeLessThanOrEqual(1);
  });

  it('klingt bei leerem Spektrum ab', () => {
    const start = { level: 0.8, bass: 0.6, beat: 0.9, bassAverage: 0.4 };
    const next = computeAudioPulse([], start);
    expect(next.level).toBeLessThan(start.level);
    expect(next.beat).toBeLessThan(start.beat);
  });

  it('atmet ohne Spektrum sanft und ohne Schläge', () => {
    for (const t of [0, 1234, 98765]) {
      const breath = syntheticBreath(t);
      expect(breath.beat).toBe(0);
      expect(breath.level).toBeGreaterThan(0.1);
      expect(breath.level).toBeLessThan(0.35);
    }
  });
});

describe('Filterwelten', () => {
  it('hat für jedes eingebaute Klangprofil genau eine Welt', () => {
    const ids = BUILT_IN_AUDIO_PRESETS.map((p) => p.presetId).sort();
    const worldIds = FILTER_WORLDS.map((w) => w.presetId).sort();
    expect(worldIds).toEqual(ids);
  });

  it('zeigt bei überbrücktem Filter die Direkt-Welt', () => {
    expect(resolveFilterWorld('lofi').presetId).toBe('lofi');
    expect(resolveFilterWorld('lofi', true).presetId).toBe('off');
  });

  it('mischt Farben linear und robust', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#000000', '#ffffff', 7)).toBe('#ffffff');
    expect(mixHex('kaputt', '#123456', 0.5)).toBe('#123456');
  });
});

describe('Studio-Rahmen', () => {
  it('zeigt die Verwaltung nur Administratoren', () => {
    const member = resolveMoreDestinations(false).map((d) => d.id);
    const admin = resolveMoreDestinations(true).map((d) => d.id);
    expect(member).not.toContain('admin');
    expect(admin).toContain('admin');
    expect(member).toEqual(
      expect.arrayContaining([
        'radio',
        'jam',
        'speakers',
        'alarm',
        'history',
        'account',
      ]),
    );
  });

  it('berechnet den Einlese-Fortschritt', () => {
    expect(resolveIngestProgress(null).active).toBe(false);
    const p = resolveIngestProgress({
      running: true,
      scanRunning: false,
      discoveredCount: 50,
      enrichedCount: 50,
      totalActiveTracks: 80,
    });
    expect(p.active).toBe(true);
    expect(p.ratio).toBeCloseTo(0.5);
    expect(p.label).toBe('Einlesen 50 von 100');
    const covers = resolveIngestProgress({
      running: true,
      scanRunning: false,
      discoveredCount: 3,
      enrichedCount: 5000,
      totalActiveTracks: 5003,
      progress: { kind: 'covers', done: 1, total: 4, elapsedMs: 900 },
    });
    expect(covers.label).toBe('Cover 25 %');
    const scanning = resolveIngestProgress({
      running: false,
      scanRunning: true,
      discoveredCount: 0,
      enrichedCount: 0,
      totalActiveTracks: 0,
    });
    expect(scanning.label).toBe('Ordner werden durchsucht');
  });
});
