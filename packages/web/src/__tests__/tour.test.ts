import { describe, expect, it } from 'vitest';
import {
  hasSeenTour,
  markTourSeen,
  placeCard,
  TOUR_CHAPTERS,
  tourChapters,
  type TourSituation,
  tourSteps,
} from '../features/tour/tour-model.js';

const situation: TourSituation = {
  hasMusic: true,
  hasTrack: true,
  isPlaying: true,
  hasSpeaker: false,
  hasLyrics: true,
  hasKeyboard: false,
  isAdmin: true,
  isStandalone: false,
};
const ids = (change: Partial<TourSituation>) =>
  tourSteps({ ...situation, ...change }).map((step) => step.id);

describe('Rundgang', () => {
  it('führt durch alle Kapitel, den Player aber erst mit einem Titel', () => {
    const all = ids({});
    expect(all.length).toBeGreaterThan(24);
    expect(new Set(all).size).toBe(all.length);
    for (const id of ['wave', 'turntable', 'lab', 'signal', 'device']) {
      expect(all).toContain(id);
      expect(ids({ hasTrack: false })).not.toContain(id);
    }
    expect(ids({ hasTrack: false })).toContain('play');
    expect(all).not.toContain('play');
    // Angehalten: erst weiterspielen, dann zeigen.
    const paused = ids({ isPlaying: false });
    expect(paused[paused.indexOf('dock') - 1]).toBe('play');
  });

  it('bleibt innerhalb eines Kapitels zusammen und misst den Weg', () => {
    const steps = tourSteps(situation);
    const order = TOUR_CHAPTERS.map(({ id }) => id);
    const visited = steps.map((step) => order.indexOf(step.chapter));
    expect(visited).toEqual([...visited].sort((a, b) => a - b));
    const start = tourChapters(steps, 0);
    expect(start.map(({ id }) => id)).toEqual(order);
    expect(start[1]?.filled).toBe(0);
    expect(
      tourChapters(steps, steps.length - 1).every(({ filled }) => filled === 1),
    ).toBe(true);
  });

  it('führt keine Filter vor, solange ein Lautsprecher spielt', () => {
    const steps = tourSteps({ ...situation, hasSpeaker: true });
    expect(steps.some((step) => step.stage === 'lab')).toBe(false);
    expect(steps.find(({ id }) => id === 'device')?.text).toContain(
      'Dieses Gerät',
    );
  });

  it('lädt nur bei vorhandenem Text zum Tippen auf Zeilen ein', () => {
    const lyrics = (hasLyrics: boolean) =>
      tourSteps({ ...situation, hasLyrics }).find(({ id }) => id === 'lyrics');
    expect(lyrics(true)?.tryIt).toBeDefined();
    expect(lyrics(false)?.tryIt).toBeUndefined();
  });

  it('erklärt ohne Musik, wie es weitergeht', () => {
    const steps = tourSteps({ ...situation, hasMusic: false, hasTrack: false });
    const hint = steps.find((step) => step.id === 'no-music');
    expect(hint?.text).toContain('Verwaltung');
    expect(
      tourSteps({ ...situation, hasMusic: false, isAdmin: false }).find(
        (step) => step.id === 'no-music',
      )?.text,
    ).not.toContain('Verwaltung');
  });

  it('verspricht ohne Server keine Party und Mitgliedern keine Verwaltung', () => {
    const alone = tourSteps({ ...situation, isStandalone: true });
    expect(alone.map(({ text }) => text).join()).not.toMatch(/Party|einladen/);
    expect(ids({ isAdmin: false })).not.toContain('admin');
  });

  it('hält die Karte im Bild und neben dem gezeigten Element', () => {
    const view = { width: 390, height: 844 };
    const card = { width: 366, height: 230 };
    const dock = { left: 10, top: 720, width: 90, height: 60 };
    const low = placeCard(dock, card, view);
    expect(low.top + card.height).toBeLessThanOrEqual(dock.top);
    expect(low.left).toBe(12);
    const high = placeCard(
      { left: 330, top: 10, width: 44, height: 44 },
      card,
      view,
    );
    expect(high.top).toBeGreaterThanOrEqual(54);
    const huge = placeCard(
      { left: 0, top: 100, width: 390, height: 700 },
      card,
      view,
    );
    expect(huge.top).toBeGreaterThanOrEqual(12);
    expect(huge.top + card.height).toBeLessThanOrEqual(832);
  });

  it('kommt je Konto nur einmal von selbst', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
    expect(hasSeenTour('a', storage)).toBe(false);
    markTourSeen('a', storage);
    expect(hasSeenTour('a', storage)).toBe(true);
    expect(hasSeenTour('b', storage)).toBe(false);
    expect(hasSeenTour('b', null)).toBe(true);
    data.set('sonora.tour.v1', 'kaputt');
    expect(hasSeenTour('a', storage)).toBe(false);
  });
});
