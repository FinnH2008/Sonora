import { describe, expect, it } from 'vitest';
import { ListenMeter } from '../player/listen-meter.js';

function play(
  meter: ListenMeter,
  itemId: string,
  fromSec: number,
  toSec: number,
  durationSec = 200,
): boolean {
  let heard = false;
  for (let sec = fromSec; sec <= toSec; sec += 0.25) {
    heard = meter.isHeard(itemId, sec, durationSec);
  }
  return heard;
}

describe('ListenMeter', () => {
  it('zählt einen Titel nach 30 gehörten Sekunden', () => {
    const meter = new ListenMeter();
    expect(play(meter, 'a', 0, 29.75)).toBe(false);
    expect(play(meter, 'a', 30, 30.25)).toBe(true);
  });

  it('zählt nicht, nur weil der Player mitten im Titel steht', () => {
    const meter = new ListenMeter();
    expect(meter.isHeard('a', 150, 200)).toBe(false);
    expect(play(meter, 'a', 150, 160)).toBe(false);
    expect(play(meter, 'a', 160, 181)).toBe(true);
  });

  it('lässt Vorspulen nicht als Hören gelten', () => {
    const meter = new ListenMeter();
    play(meter, 'a', 0, 10);
    expect(meter.isHeard('a', 170, 200)).toBe(false);
    expect(play(meter, 'a', 20, 30)).toBe(false);
    expect(play(meter, 'a', 30, 41)).toBe(true);
  });

  it('beginnt bei jedem Titel neu und kennt kurze Titel', () => {
    const meter = new ListenMeter();
    expect(play(meter, 'a', 0, 40)).toBe(true);
    expect(play(meter, 'b', 0, 11, 20)).toBe(true);
    expect(play(meter, 'c', 0, 9, 20)).toBe(false);
  });

  it('zählt nichts, solange die Länge unbekannt ist', () => {
    expect(play(new ListenMeter(), 'a', 0, 60, 0)).toBe(false);
  });
});
