import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { UI_PREFS_KEY } from '../prefs.js';
import {
  burstProgress,
  FULL_TIMING,
  letterPoints,
  QUICK_TIMING,
  tracePosition,
} from '../studio/start/start-model.js';

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('Lichtspuren beim Öffnen', () => {
  const input = {
    index: 11,
    timing: FULL_TIMING,
    target: { x: 120, y: 390 },
    center: { x: 196, y: 392 },
    scale: 1,
    width: 393,
  };
  const formAt = 2;
  const leave = formAt + FULL_TIMING.form + FULL_TIMING.hold;

  it('kreisen, solange geladen wird', () => {
    for (const time of [1, 5, 11]) {
      const trace = tracePosition({ ...input, time, formAt: null });
      expect(trace.formed).toBe(0);
      expect(trace.gone).toBe(0);
      expect(Math.hypot(trace.x - 196, trace.y - 392)).toBeLessThan(230);
    }
  });

  it('fliegen beim Kreisen noch nirgendwohin', () => {
    expect(burstProgress(9, null, FULL_TIMING)).toBe(0);
    expect(burstProgress(leave, formAt, FULL_TIMING)).toBe(0);
    expect(burstProgress(leave + 5, formAt, FULL_TIMING)).toBe(1);
  });

  it('stehen dann genau auf ihrem Punkt im Namen', () => {
    const trace = tracePosition({
      ...input,
      time: formAt + FULL_TIMING.form,
      formAt,
    });
    expect(trace.formed).toBe(1);
    expect(trace.x).toBeCloseTo(120);
    expect(trace.y).toBeCloseTo(390);
  });

  it('fliegen am Ende alle hinaus', () => {
    for (let index = 0; index < 50; index += 1) {
      const trace = tracePosition({
        ...input,
        index,
        time: leave + FULL_TIMING.burst,
        formAt,
      });
      expect(trace.gone).toBe(1);
    }
  });

  it('sind beim Neuladen deutlich schneller durch', () => {
    const total = (t: typeof FULL_TIMING) =>
      t.gather + t.form + t.hold + t.burst;
    expect(total(QUICK_TIMING)).toBeLessThan(total(FULL_TIMING) / 2);
  });
});

describe('Punkte der Schrift', () => {
  // 4 × 2 Bildpunkte, gedeckt sind (1,0), (3,0) und (0,1).
  const data = new Uint8ClampedArray(32);
  for (const pixel of [1, 3, 4]) data[pixel * 4 + 3] = 255;

  it('nimmt nur gedeckte Stellen', () => {
    expect(letterPoints(data, 4, 2, 1, 100)).toEqual([
      { x: 1, y: 0 },
      { x: 3, y: 0 },
      { x: 0, y: 1 },
    ]);
  });

  it('dünnt auf die Obergrenze aus', () => {
    expect(letterPoints(data, 4, 2, 1, 2)).toHaveLength(2);
  });
});

describe('Vorhang in der HTML-Datei', () => {
  const html = read('../../index.html');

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
