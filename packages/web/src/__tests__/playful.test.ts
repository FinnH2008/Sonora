import { describe, expect, it } from 'vitest';
import { deviceTilt, pointerTilt } from '../features/player/cover-depth.js';
import {
  crackleSamples,
  RUN_OUT_MS,
} from '../features/player/looks/run-out.js';
import { DEFAULT_UI_PREFS, parseUiPrefs } from '../prefs.js';
import { tempoPulse } from '../studio/audio-pulse.js';
import { recordIconUrl, tabTitle } from '../studio/live-tab.js';
import {
  PULL_DROP_PX,
  pullArmDeg,
  pullDistance,
} from '../studio/needle-pull-model.js';
import {
  burst,
  createFlakes,
  moveFlake,
  moveSparks,
  seasonFor,
} from '../studio/season-model.js';

describe('Besondere Tage', () => {
  it('schneit an den Feiertagen und feiert den Jahreswechsel', () => {
    expect(seasonFor(new Date(2026, 11, 23, 23, 59))).toBeNull();
    expect(seasonFor(new Date(2026, 11, 24))).toBe('snow');
    expect(seasonFor(new Date(2026, 11, 26, 23))).toBe('snow');
    expect(seasonFor(new Date(2026, 11, 31, 17, 59))).toBeNull();
    expect(seasonFor(new Date(2026, 11, 31, 18))).toBe('fireworks');
    expect(seasonFor(new Date(2027, 0, 1, 12))).toBe('fireworks');
    expect(seasonFor(new Date(2027, 0, 2))).toBeNull();
  });

  it('hält Flocken im Bild und lässt Funken verglühen', () => {
    const flakes = createFlakes(40);
    for (let step = 0; step < 2000; step += 1) {
      for (const flake of flakes) moveFlake(flake, 0.05, step * 0.05, 1);
    }
    expect(
      flakes.every((f) => f.x > -0.1 && f.x < 1.1 && f.y > -0.1 && f.y < 1.1),
    ).toBe(true);
    let sparks = burst(100, 100, 1, 40);
    expect(sparks.length).toBe(140);
    for (let step = 0; step < 60; step += 1) sparks = moveSparks(sparks, 0.05);
    expect(sparks).toHaveLength(0);
  });
});

describe('Browser-Tab', () => {
  it('zeigt Titel und Künstler, sonst den Namen der App', () => {
    expect(tabTitle({ title: 'Blau', artist: 'Mira' }, 'Sonora')).toBe(
      'Blau · Mira',
    );
    expect(tabTitle({ title: 'Radio Eins', artist: null }, 'Sonora')).toBe(
      'Radio Eins',
    );
    expect(tabTitle(null, 'Sonora')).toBe('Sonora');
  });

  it('dreht das Etikett der Platte', () => {
    const icon = decodeURIComponent(
      recordIconUrl('data:image/jpeg;base64,AA', 90, '#f00'),
    );
    expect(icon).toContain('rotate(90 32 32)');
    expect(icon).toContain('data:image/jpeg;base64,AA');
  });
});

describe('Cover mit Tiefe', () => {
  it('folgt dem Zeiger bis an den Rand', () => {
    const rect = { left: 100, top: 100, width: 200, height: 200 };
    expect(pointerTilt(200, 200, rect)).toEqual({ x: 0, y: 0 });
    expect(pointerTilt(900, 100, rect)).toEqual({ x: 1, y: -1 });
    expect(pointerTilt(1, 1, { ...rect, width: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('gewöhnt sich an die Haltung des Handys', () => {
    let state = deviceTilt(60, 11, { beta: 60, gamma: 0 });
    expect(state.x).toBeGreaterThan(0.45);
    expect(state.y).toBe(0);
    for (let step = 0; step < 400; step += 1) {
      state = deviceTilt(60, 11, state.base);
    }
    expect(state.x).toBeCloseTo(0, 2);
  });
});

describe('Auslaufrille', () => {
  it('knistert leise und klingt am Ende aus', () => {
    const samples = crackleSamples(8000);
    expect(samples.length).toBe((8000 * RUN_OUT_MS) / 1000);
    expect(samples.every((value) => Math.abs(value) < 1.3)).toBe(true);
    expect(Math.abs(samples.at(-1) ?? 1)).toBeLessThan(0.01);
  });
});

describe('Nadel ziehen', () => {
  it('wird zäher und setzt erst nach genug Weg auf', () => {
    expect(pullDistance(-20)).toBe(0);
    expect(pullDistance(60)).toBeLessThan(PULL_DROP_PX);
    expect(pullDistance(170)).toBeGreaterThan(PULL_DROP_PX - 1);
    expect(pullArmDeg(0)).toBe(-34);
    expect(pullArmDeg(PULL_DROP_PX)).toBeCloseTo(0);
  });

  it('ist ohne eigene Wahl aus, der Rest an', () => {
    expect(parseUiPrefs({})).toEqual(DEFAULT_UI_PREFS);
    expect(DEFAULT_UI_PREFS.needlePull).toBe(false);
    expect(parseUiPrefs({ needlePull: true }).needlePull).toBe(true);
    expect(parseUiPrefs({ coverDepth: 'nein' }).coverDepth).toBe(true);
  });
});

describe('Herzschlag im Takt', () => {
  const tempo = { bpm: 120, firstBeatSec: 0.25 };

  it('schlägt genau auf die gemessenen Schläge', () => {
    expect(tempoPulse(0.1, tempo).beat).toBe(0);
    expect(tempoPulse(0.25, tempo).beat).toBeCloseTo(0.8);
    expect(tempoPulse(0.7, tempo).beat).toBeLessThan(0.05);
    expect(tempoPulse(30.25, tempo).beat).toBeCloseTo(0.8);
  });

  it('bleibt bei unbrauchbaren Zeiten still', () => {
    expect(tempoPulse(Number.NaN, tempo).beat).toBe(0);
  });
});
