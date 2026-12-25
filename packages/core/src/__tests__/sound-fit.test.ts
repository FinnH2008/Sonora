import { describe, expect, it } from 'vitest';
import { fitSound, isLoudGenre, wantsCalm } from '../sound-fit.js';

const COOKING = { energy: 0.15, acousticness: 0.85 };

describe('Klang und Wunsch vergleichen', () => {
  it('erkennt, was gar nicht passt', () => {
    const folk = fitSound(COOKING, { energy: 0.24, acousticness: 0.8 });
    const pop = fitSound(COOKING, { energy: 0.5, acousticness: 0.5 });
    const metal = fitSound(COOKING, { energy: 0.8, acousticness: 0.1 });
    expect(folk).toMatchObject({ clashes: false });
    expect(folk?.fit).toBeGreaterThan(0.85);
    expect(pop?.clashes).toBe(false);
    expect(pop?.fit).toBeLessThan(folk?.fit ?? 0);
    expect(metal).toMatchObject({ clashes: true });
  });

  it('bestraft nicht, wenn etwas noch ruhiger oder noch lauter ist', () => {
    expect(fitSound({ energy: 0.15 }, { energy: 0 })?.fit).toBe(1);
    expect(fitSound({ energy: 0.85 }, { energy: 1 })?.fit).toBe(1);
    expect(fitSound({ energy: 0.5 }, { energy: 1 })?.clashes).toBe(true);
  });

  it('sagt nichts, wenn nichts verlangt oder nichts gemessen ist', () => {
    expect(fitSound({}, { energy: 0.5 })).toBeNull();
    expect(fitSound(COOKING, { energy: null })).toBeNull();
  });

  it('kennt laute Genres, auch zusammengesetzte', () => {
    for (const genre of [
      'Metalcore',
      'Alternative Metal',
      'Post-Hardcore',
      'Pop Punk',
      'Hard Rock',
    ]) {
      expect(isLoudGenre(genre)).toBe(true);
    }
    for (const genre of ['Acoustic', 'Indie', 'Film Scores', 'Soft Rock']) {
      expect(isLoudGenre(genre)).toBe(false);
    }
    expect(wantsCalm(COOKING)).toBe(true);
    expect(wantsCalm({ energy: 0.85 })).toBe(false);
    expect(wantsCalm({})).toBe(false);
  });
});
