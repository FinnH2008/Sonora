import type { OccasionSummary } from '@sonora/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readOccasionChoice,
  writeOccasionChoice,
} from '../features/occasions/occasion-choice.js';
import {
  describeOccasionMix,
  lastsUntil,
} from '../features/occasions/occasion-text.js';

const occasion: OccasionSummary = {
  id: 'weihnachten',
  name: 'Weihnachten',
  description: 'Alles, was nach Plätzchen klingt.',
  trackCount: 120,
  matchCount: 45,
};

describe('Seite eines Fests', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sagt, woraus der Abend besteht', () => {
    expect(describeOccasionMix(occasion)).toBe(
      '45 Weihnachtslieder und 75 gemütliche Titel.',
    );
    expect(describeOccasionMix({ ...occasion, trackCount: 45 })).toBe(
      '45 Weihnachtslieder.',
    );
    expect(
      describeOccasionMix({
        ...occasion,
        id: 'geburtstag',
        trackCount: 101,
        matchCount: 1,
      }),
    ).toBe('1 Geburtstagslied und 100 Titel zum Tanzen.');
    expect(
      describeOccasionMix({ ...occasion, id: 'silvester', matchCount: 0 }),
    ).toBe('120 Titel zum Tanzen.');
    // Ältere Server zählen das nicht.
    expect(describeOccasionMix({ ...occasion, matchCount: undefined })).toBe(
      occasion.description,
    );
  });

  it('rechnet aus, bis wann die Musik reicht', () => {
    const now = new Date(2026, 11, 24, 19, 32);
    expect(lastsUntil(7 * 3_600_000, now)).toBe('2:30 Uhr');
    expect(lastsUntil(7.2 * 3_600_000, now)).toBe('2:45 Uhr');
  });

  it('merkt sich die Mischung für den Tag und die Auswahl für länger', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });
    const evening = new Date(2026, 11, 24, 20);
    writeOccasionChoice('weihnachten', { mix: 3, onlyMatches: true }, evening);
    expect(readOccasionChoice('weihnachten', evening)).toEqual({
      mix: 3,
      onlyMatches: true,
    });
    expect(
      readOccasionChoice('weihnachten', new Date(2026, 11, 25, 9)),
    ).toEqual({ mix: 0, onlyMatches: true });
    expect(readOccasionChoice('silvester', evening).mix).toBe(0);
    store.set('sonora_occasion_mixes', '{"weihnachten":{"mix":"viel"}}');
    expect(readOccasionChoice('weihnachten', evening).mix).toBe(0);
    store.set('sonora_occasion_mixes', 'kaputt');
    expect(readOccasionChoice('weihnachten', evening).mix).toBe(0);
  });
});
