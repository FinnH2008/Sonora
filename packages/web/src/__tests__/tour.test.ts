import { describe, expect, it } from 'vitest';
import {
  hasSeenTour,
  markTourSeen,
  placeCard,
  type TourSituation,
  tourSteps,
} from '../features/tour/tour-model.js';

const situation: TourSituation = {
  hasMusic: true,
  hasTrack: true,
  isAdmin: true,
  isStandalone: false,
};
const ids = (change: Partial<TourSituation>) =>
  tourSteps({ ...situation, ...change }).map((step) => step.id);

describe('Rundgang', () => {
  it('zeigt den Player erst, wenn ein Titel darin liegt', () => {
    expect(ids({})).toEqual([
      'welcome',
      'overview',
      'library',
      'search',
      'dock',
      'look',
      'lyrics',
      'lab',
      'more',
      'end',
    ]);
    expect(ids({ hasTrack: false })).toEqual([
      'welcome',
      'overview',
      'library',
      'search',
      'play',
      'more',
      'end',
    ]);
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

  it('verspricht ohne Server keine Party', () => {
    const more = tourSteps({ ...situation, isStandalone: true }).find(
      (step) => step.id === 'more',
    );
    expect(more?.text).not.toContain('Party');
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
