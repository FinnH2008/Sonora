import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { UI_PREFS_KEY } from '../prefs.js';
import {
  GROOVE_RADII,
  LABEL_RADIUS,
  litGrooves,
  revealFrame,
} from '../studio/start/start-model.js';

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('Rillen beim Laden', () => {
  const known = { isSessionKnown: true, isViewReady: true };

  it('leuchten mit jedem echten Schritt eine weiter', () => {
    const none = { isSessionKnown: false, isViewReady: false };
    expect(litGrooves({ ...none, settled: 0, total: 0 })).toBe(1);
    expect(
      litGrooves({ ...none, isSessionKnown: true, settled: 0, total: 4 }),
    ).toBe(2);
    expect(litGrooves({ ...known, settled: 1, total: 4 })).toBe(3);
    expect(litGrooves({ ...known, settled: 2, total: 4 })).toBe(4);
    expect(litGrooves({ ...known, settled: 4, total: 4 })).toBe(5);
  });
});

describe('Flug durch die Platte', () => {
  const RADIUS = 120;
  const REACH = 465;
  const frames = Array.from({ length: 101 }, (_, index) =>
    revealFrame(index / 100, RADIUS, REACH),
  );

  it('beginnt genau dort, wo die Platte liegt', () => {
    const first = revealFrame(0, RADIUS, REACH);
    expect(first.disc).toBe(RADIUS);
    expect(first.label).toBeCloseTo(RADIUS * LABEL_RADIUS);
    expect(first.hole).toBeLessThan(RADIUS * 0.05);
    expect(first.grooves.map(({ radius }) => radius / RADIUS)).toEqual(
      GROOVE_RADII.map((radius) => expect.closeTo(radius) as number),
    );
  });

  it('öffnet sich stetig, bis nichts mehr verdeckt ist', () => {
    frames.slice(1).forEach((frame, index) => {
      expect(frame.hole).toBeGreaterThanOrEqual(frames[index]?.hole ?? 0);
      expect(frame.label).toBeGreaterThan(frame.hole);
      // Das Loch holt keine Rille ein.
      expect(Math.min(...frame.grooves.map((g) => g.radius))).toBeGreaterThan(
        frame.label,
      );
    });
    expect(frames.at(-1)?.hole).toBeGreaterThan(REACH);
  });

  it('passt auch für große Bildschirme', () => {
    expect(revealFrame(1, 170, 2200).hole).toBeGreaterThan(2200);
  });
});

describe('Vorhang in der HTML-Datei', () => {
  const html = read('../../index.html');
  const css = read('../studio/start/start.css');

  it('hat so viele Rillen wie berechnet, an denselben Stellen', () => {
    expect(html.match(/class="start__groove"/g)).toHaveLength(
      GROOVE_RADII.length,
    );
    const radii = [...css.matchAll(/--r: ([\d.]+);/g)].map((m) => Number(m[1]));
    expect(radii).toEqual([...GROOVE_RADII]);
    const inset = /\.start__label \{[^}]*inset: (\d+)%/.exec(css)?.[1];
    expect(1 - (Number(inset) * 2) / 100).toBeCloseTo(LABEL_RADIUS);
  });

  it('kennt Helligkeit und Neuladen vor dem ersten Bild', () => {
    expect(html).toContain('<script src="/start.js"></script>');
    expect(read('../../public/sw.js')).toContain("'/start.js'");
    const script = read('../../public/start.js');
    const session = new Map<string, string>();
    const run = (saved: string | null) => {
      const dataset: Record<string, string> = {};
      vm.runInNewContext(script, {
        document: { documentElement: { dataset } },
        localStorage: {
          getItem: (key: string) => (key === UI_PREFS_KEY ? saved : null),
        },
        sessionStorage: {
          getItem: (key: string) => session.get(key) ?? null,
          setItem: (key: string, value: string) => session.set(key, value),
        },
      });
      return dataset;
    };
    expect(run('{"theme":"light"}')).toEqual({ theme: 'light' });
    expect(run('{"theme":"dark"}')).toEqual({ start: 'quick' });
    expect(run('kaputt')).toEqual({ start: 'quick' });
    expect(run(null)).toEqual({ start: 'quick' });
  });
});
