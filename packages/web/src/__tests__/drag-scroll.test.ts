import { describe, expect, it } from 'vitest';
import { coast, isRowDrag } from '../utils/drag-scroll.js';

describe('Reihen mit der Maus ziehen', () => {
  it('unterscheidet Klick, Ziehen und Markieren', () => {
    expect(isRowDrag(3, 0)).toBe(false);
    expect(isRowDrag(-12, 4)).toBe(true);
    expect(isRowDrag(8, 20)).toBe(false);
  });

  it('rollt aus und bleibt stehen', () => {
    let speed = 2;
    let frames = 0;
    while (speed !== 0 && frames < 500) {
      speed = coast(speed, 16.7);
      frames += 1;
    }
    expect(speed).toBe(0);
    expect(frames).toBeGreaterThan(30);
    expect(frames).toBeLessThan(120);
    expect(coast(-1, 16.7)).toBeLessThan(0);
  });
});
