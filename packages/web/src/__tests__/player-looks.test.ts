import { describe, expect, it } from 'vitest';
import {
  angleDelta,
  DECK,
  glowColor,
  grooveRadius,
  pointAngle,
  ridgeProfile,
  ringRatio,
  tonearmDeg,
} from '../features/player/looks/look-model.js';

const rect = { left: 0, top: 0, width: 100, height: 100 };

describe('Drehregler', () => {
  it('measures angles clockwise from the top', () => {
    expect(pointAngle(50, 0, rect)).toBeCloseTo(0);
    expect(pointAngle(100, 50, rect)).toBeCloseTo(90);
    expect(pointAngle(0, 50, rect)).toBeCloseTo(270);
  });

  it('turns the short way across the top', () => {
    expect(angleDelta(350, 10)).toBeCloseTo(20);
    expect(angleDelta(10, 350)).toBeCloseTo(-20);
  });

  it('keeps the ring at the nearer end inside its gap', () => {
    expect(ringRatio(215, 215, 290)).toBe(0);
    expect(ringRatio(0, 215, 290)).toBeCloseTo(0.5);
    expect(ringRatio(150, 215, 290)).toBe(1);
    expect(ringRatio(200, 215, 290)).toBe(0);
  });
});

describe('Plattenspieler', () => {
  it('places the needle exactly in the groove that is playing', () => {
    for (const progress of [0, 0.35, 1]) {
      const angle = (tonearmDeg(progress) * Math.PI) / 180;
      const needleX = DECK.pivot.x - Math.sin(angle) * DECK.armLength;
      const needleY = DECK.pivot.y + Math.cos(angle) * DECK.armLength;
      expect(
        Math.hypot(needleX - DECK.center.x, needleY - DECK.center.y),
      ).toBeCloseTo(grooveRadius(progress), 5);
    }
  });

  it('moves inwards while the track runs', () => {
    expect(tonearmDeg(1)).toBeGreaterThan(tonearmDeg(0));
  });
});

describe('Klanggebirge', () => {
  it('makes dark cover colours glow and leaves bright ones alone', () => {
    expect(glowColor('#ffd0a0')).toBe('#ffd0a0');
    const [red, green, blue] = [1, 3, 5].map((at) =>
      parseInt(glowColor('#1e3a32').slice(at, at + 2), 16),
    );
    expect(green).toBeGreaterThan(130);
    expect(green).toBeGreaterThan(red ?? 255);
    expect(green).toBeGreaterThan(blue ?? 255);
  });

  it('puts the bass in the middle and flattens the edges', () => {
    const ridge = ridgeProfile([1, 0.5, 0.2, 0.2], 9);
    expect(ridge).toHaveLength(9);
    expect(ridge[4]).toBeCloseTo(1);
    expect(ridge[0]).toBeCloseTo(0);
    expect(ridge[2]).toBeCloseTo(ridge[6] ?? -1);
  });
});
