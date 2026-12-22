import { describe, expect, it } from 'vitest';
import { fitText, shareFileName } from '../features/share/card-text.js';
import { samplePeak } from '../features/share/share-cards.js';
import { resolveVideoType } from '../features/share/share-export.js';

/** Jeder Buchstabe ist halb so breit wie die Schrift hoch ist. */
const measure = (text: string, size: number) => text.length * size * 0.5;

describe('Schrift auf der Teilen-Karte', () => {
  it('nimmt die größte Schrift, die in die Fläche passt', () => {
    const box = { width: 600, maxLines: 2, from: 120, to: 40 };
    const short = fitText('Hallo', box, measure);
    const long = fitText('Ein Titel mit recht vielen Wörtern', box, measure);
    expect(short).toEqual({ lines: ['Hallo'], size: 120 });
    expect(long.size).toBeLessThan(120);
    for (const line of long.lines) {
      expect(measure(line, long.size)).toBeLessThanOrEqual(600);
    }
  });

  it('kürzt, was auch klein nicht passt', () => {
    const box = { width: 300, maxLines: 2, from: 80, to: 40 };
    const text = fitText('wort '.repeat(60), box, measure);
    expect(text.lines).toHaveLength(2);
    expect(text.lines[1]?.endsWith('…')).toBe(true);
    const giant = fitText('x'.repeat(200), box, measure);
    expect(measure(giant.lines[0] ?? '', giant.size)).toBeLessThanOrEqual(300);
    expect(fitText('   ', box, measure).lines).toEqual([]);
  });
});

describe('Dateien zum Teilen', () => {
  it('bildet Namen, die jedes System annimmt', () => {
    expect(shareFileName('AC/DC: "Live"?', 'png')).toBe('AC DC Live.png');
    expect(shareFileName('///', 'mp4')).toBe('Sonora.mp4');
  });

  it('bevorzugt MP4 und verzichtet ohne Format auf Video', () => {
    expect(resolveVideoType(() => true)).toContain('mp4');
    expect(resolveVideoType((type) => type === 'video/webm')).toBe(
      'video/webm',
    );
    expect(resolveVideoType(() => false)).toBeNull();
  });

  it('zeichnet auch ohne gemessenen Lautstärkeverlauf', () => {
    for (const peaks of [[], [0, 0], [0.2, 0.9]]) {
      for (const at of [0, 0.5, 1]) {
        const value = samplePeak(peaks, at);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});
