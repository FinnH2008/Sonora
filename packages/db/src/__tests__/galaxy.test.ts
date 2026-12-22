import { describe, expect, it } from 'vitest';
import { layoutGalaxy } from '../repositories/galaxy-layout.js';

function star(id: string, energy: number, tone: number) {
  return {
    id,
    energy,
    embedding: Array.from({ length: 24 }, (_, i) =>
      i % 2 === 0 ? tone : 1 - tone,
    ),
  };
}

describe('Galaxy layout', () => {
  const inputs = Array.from({ length: 400 }, (_, i) =>
    star(`track-${String(i)}`, (i % 100) / 100, i % 2 === 0 ? 0.1 : 0.9),
  );

  it('puts calm music left, wild music right, inside a round rim', () => {
    const points = layoutGalaxy(inputs);
    const mean = (from: number, to: number) => {
      const part = points.filter((_, i) => i % 100 >= from && i % 100 < to);
      return part.reduce((sum, p) => sum + p.x, 0) / part.length;
    };
    expect(mean(0, 20)).toBeLessThan(-0.4);
    expect(mean(80, 100)).toBeGreaterThan(0.4);
    for (const point of points) {
      expect(Math.hypot(point.x, point.y)).toBeLessThanOrEqual(1.0001);
    }
  });

  it('keeps similar sound together and is the same every time', () => {
    const points = layoutGalaxy(inputs);
    expect(layoutGalaxy(inputs)).toEqual(points);
    const soft = points.filter((_, i) => i % 2 === 0).map((p) => p.y);
    const hard = points.filter((_, i) => i % 2 === 1).map((p) => p.y);
    const overlap =
      Math.min(...soft) < Math.max(...hard) &&
      Math.min(...hard) < Math.max(...soft);
    expect(overlap).toBe(false);
  });

  it('copes with an empty library, one track and identical tracks', () => {
    expect(layoutGalaxy([])).toEqual([]);
    const same = layoutGalaxy([star('a', 0.5, 0.5), star('b', 0.5, 0.5)]);
    for (const point of [...layoutGalaxy([star('a', 1, 0)]), ...same]) {
      expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
    }
    expect(same[0]).not.toEqual(same[1]);
  });
});
