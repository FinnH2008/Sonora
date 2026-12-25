import { describe, expect, it } from 'vitest';
import {
  addShape,
  addVibration,
  isRinging,
  pluckModes,
  PULL_ARM_PX,
  pullDistance,
  stepSpring,
  STRING_COUNT,
  STRING_POINTS,
  stringPlace,
  type Vibration,
} from '../studio/pull-strings/string-model.js';

const peakOf = (shape: Float64Array) => {
  const height = Math.max(...shape);
  return { height, at: shape.indexOf(height) / (STRING_POINTS - 1) };
};
const shapeAt = (vibration: Vibration, now: number) => {
  const shape = new Float64Array(STRING_POINTS);
  addVibration(shape, vibration, now);
  return shape;
};

describe('Saiten beim Herunterziehen', () => {
  it('geben erst leicht und dann immer zäher nach', () => {
    expect(pullDistance(-20)).toBe(0);
    expect(pullDistance(80)).toBeLessThan(PULL_ARM_PX);
    expect(pullDistance(150)).toBeGreaterThan(PULL_ARM_PX);
    expect(pullDistance(5000)).toBeLessThanOrEqual(150);
  });

  it('biegen sich dort, wo der Finger zieht', () => {
    for (const at of [0.25, 0.5, 0.8]) {
      const shape = new Float64Array(STRING_POINTS);
      addShape(shape, pluckModes(at, 40), () => 1);
      const peak = peakOf(shape);
      expect(peak.at).toBeCloseTo(at, 1);
      expect(peak.height).toBeGreaterThan(34);
      expect(peak.height).toBeLessThan(42);
      expect(shape[0]).toBeCloseTo(0);
      expect(shape.at(-1)).toBeCloseTo(0);
    }
  });

  it('schwingen losgelassen ohne Sprung los und klingen aus', () => {
    const modes = pluckModes(0.3, 40);
    const released: Vibration = {
      modes,
      kind: 'released',
      startedAt: 10,
      hz: 7,
    };
    expect(peakOf(shapeAt(released, 10)).height).toBeGreaterThan(34);
    const later = shapeAt(released, 11.8).map((value) => Math.abs(value));
    expect(Math.max(...later)).toBeLessThan(4);
    expect(isRinging(released, 11)).toBe(true);
    expect(isRinging(released, 13)).toBe(false);
    // Angeschlagen beginnt die Saite dagegen in Ruhe.
    const struck: Vibration = { ...released, kind: 'struck' };
    expect(Math.max(...shapeAt(struck, 10))).toBeCloseTo(0);
    expect(Math.max(...shapeAt(struck, 9.9))).toBeCloseTo(0);
    expect(Math.max(...shapeAt(struck, 10.03))).toBeGreaterThan(5);
  });

  it('liegen geordnet zwischen Kopfleiste und Seite', () => {
    for (const spread of [0, 0.5, 1]) {
      const places = Array.from({ length: STRING_COUNT }, (_, index) =>
        stringPlace(index, spread),
      );
      const edges = places.map(({ edge }) => edge);
      expect(edges).toEqual([...edges].sort((a, b) => a - b));
      expect(places.every(({ edge, peak }) => peak > edge)).toBe(true);
      expect(places.at(-1)?.peak).toBeCloseTo(1);
    }
  });

  it('federn auch nach einem Ruckler ruhig zurück', () => {
    let state = { position: 84, velocity: 0 };
    for (const seconds of [0.016, 0.05, 0.016, 0.3]) {
      state = stepSpring(state, 0, seconds);
      expect(Math.abs(state.position)).toBeLessThanOrEqual(84);
    }
    for (let i = 0; i < 60; i += 1) state = stepSpring(state, 0, 0.016);
    expect(Math.abs(state.position)).toBeLessThan(0.3);
  });
});
