import { describe, expect, it } from 'vitest';
import { fitsOccasion, getOccasion, occasionOn } from '../occasions.js';

describe('Feste', () => {
  it('kennt die Tage, auch die beweglichen', () => {
    expect(occasionOn(new Date(2026, 11, 24))).toBe('weihnachten');
    expect(occasionOn(new Date(2026, 11, 27))).toBe('silvester');
    expect(occasionOn(new Date(2027, 0, 1))).toBe('silvester');
    expect(occasionOn(new Date(2027, 0, 2))).toBeNull();
    // Ostern 2027 ist am 28. März, Rosenmontag also am 8. Februar.
    expect(occasionOn(new Date(2027, 1, 8))).toBe('karneval');
    expect(occasionOn(new Date(2027, 1, 4))).toBe('karneval');
    expect(occasionOn(new Date(2027, 1, 10))).toBeNull();
    expect(occasionOn(new Date(2027, 1, 14))).toBe('valentinstag');
    expect(occasionOn(new Date(2027, 9, 31))).toBe('halloween');
    expect(occasionOn(new Date(2027, 6, 1))).toBeNull();
  });

  it('erkennt passende Titel ohne Verbindung', () => {
    const song = { title: '', albumTitle: '', artistName: '', genres: [] };
    const christmas = getOccasion('weihnachten');
    const halloween = getOccasion('halloween');
    if (!christmas || !halloween) throw new Error('Feste fehlen');
    const fits = (title: string) => fitsOccasion(christmas, { ...song, title });
    expect(fits('Last Christmas')).toBe(true);
    expect(fits('O du fröhliche')).toBe(true);
    expect(fits('In der Weihnachtsbäckerei')).toBe(true);
    expect(fits('Adventure of a Lifetime')).toBe(false);
    expect(fits('Night Silent')).toBe(false);
    expect(fitsOccasion(christmas, { ...song, albumTitle: 'Xmas Hits' })).toBe(
      true,
    );
    expect(
      fitsOccasion(halloween, { ...song, albumTitle: 'Ghost Stories' }),
    ).toBe(false);
  });
});
