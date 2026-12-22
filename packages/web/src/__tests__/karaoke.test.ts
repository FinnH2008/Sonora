import { describe, expect, it } from 'vitest';
import {
  ballHop,
  buildPhrases,
  karaokeMoment,
  wordProgress,
} from '../features/karaoke/karaoke-model.js';

const LINES = [
  { timeMs: 10_000, text: 'Komm wir singen' },
  { timeMs: 13_000, text: 'noch ein Lied' },
  { timeMs: 15_000, text: '' },
  { timeMs: 30_000, text: 'Ende' },
];

describe('Karaoke-Zeilen', () => {
  const phrases = buildPhrases(LINES, 60_000);

  it('lässt leere Zeilen weg und endet vor der nächsten Zeile', () => {
    expect(phrases).toHaveLength(3);
    phrases.forEach((phrase, index) => {
      expect(phrase.endMs).toBeGreaterThan(phrase.startMs);
      const next = phrases[index + 1];
      if (next) expect(phrase.endMs).toBeLessThanOrEqual(next.startMs);
      // Die Wörter füllen die Zeile lückenlos.
      expect(phrase.words[0]?.startMs).toBe(phrase.startMs);
      expect(phrase.words.at(-1)?.endMs).toBeCloseTo(phrase.endMs);
    });
    expect(phrases[1]?.endMs).toBeLessThan(15_000);
  });

  it('verschiebt alles um die eingestellte Korrektur', () => {
    expect(buildPhrases(LINES, 60_000, 500)[0]?.startMs).toBe(9500);
  });

  it('zählt vor dem ersten Einsatz und nach langen Pausen herunter', () => {
    expect(karaokeMoment(phrases, 0)).toMatchObject({ index: 0, countIn: 10 });
    expect(karaokeMoment(phrases, 9500)).toMatchObject({
      index: 0,
      countIn: 1,
    });
    expect(karaokeMoment(phrases, 10_100)).toMatchObject({
      index: 0,
      countIn: 0,
    });
    // Kurze Atempause: Die nächste Zeile rückt ohne Countdown vor.
    expect(karaokeMoment(phrases, 12_900)).toMatchObject({
      index: 1,
      countIn: 0,
    });
    expect(karaokeMoment(phrases, 20_000)).toMatchObject({
      index: 2,
      countIn: 10,
    });
  });

  it('kennt das Ende und den Fall ohne Text', () => {
    expect(karaokeMoment(phrases, 50_000).isOver).toBe(true);
    expect(karaokeMoment([], 5000)).toEqual({
      index: -1,
      countIn: 0,
      isOver: false,
    });
  });

  it('springt mit dem Licht von Wort zu Wort', () => {
    const words = phrases[0]?.words ?? [];
    const [first, second] = words;
    expect(ballHop(words, 0)).toMatchObject({ from: 0, to: 0, lift: 0 });
    const middle = ((first?.startMs ?? 0) + (first?.endMs ?? 0)) / 2;
    expect(ballHop(words, middle)).toMatchObject({ from: 0, to: 1 });
    expect(ballHop(words, middle).lift).toBeCloseTo(1);
    expect(ballHop(words, 99_000)).toMatchObject({ from: 2, to: 2 });
    expect(second && wordProgress(second, middle)).toBe(0);
  });
});
