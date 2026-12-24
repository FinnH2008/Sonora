import { describe, expect, it } from 'vitest';
import {
  type DeckSnapshot,
  retryDelayMs,
  StallWatch,
} from '../player/stream-guard.js';

const waiting: DeckSnapshot = {
  src: '/api/stream/a',
  currentTime: 0,
  bufferedEnd: 0,
  readyState: 0,
  paused: false,
};

/** Prüft jede Sekunde und merkt sich alles, was nicht „ok“ ist. */
function watchFor(
  seconds: number,
  deckAt: (second: number) => DeckSnapshot,
  watch = new StallWatch(),
): string[] {
  const events: string[] = [];
  for (let second = 0; second <= seconds; second += 1) {
    const verdict = watch.check(deckAt(second), second * 1000);
    if (verdict !== 'ok') events.push(`${String(second)}:${verdict}`);
    if (verdict === 'give-up') break;
  }
  return events;
}

describe('Wächter über die Wiedergabe', () => {
  it('lädt einen stummen Stream neu und gibt erst nach vier Anläufen auf', () => {
    expect(watchFor(60, () => waiting)).toEqual([
      '8:reload',
      '17:reload',
      '31:reload',
      '51:give-up',
    ]);
  });

  it('lässt laufende und langsam ladende Titel in Ruhe', () => {
    expect(
      watchFor(40, (s) => ({ ...waiting, readyState: 4, currentTime: s })),
    ).toEqual([]);
    expect(
      watchFor(40, (s) => ({ ...waiting, readyState: 1, bufferedEnd: s / 4 })),
    ).toEqual([]);
  });

  it('stößt einen geladenen, aber stillen Titel erst an und lädt dann neu', () => {
    const events = watchFor(12, () => ({
      ...waiting,
      readyState: 4,
      paused: true,
    }));
    expect(events).toEqual(['3:resume', '6:resume', '9:resume', '12:reload']);
  });

  it('beginnt beim nächsten Titel von vorn', () => {
    const watch = new StallWatch();
    watchFor(7, () => waiting, watch);
    expect(watch.isStuck(7000)).toBe(true);
    watch.check({ ...waiting, src: '/api/stream/b' }, 8000);
    expect(watch.isStuck(8500)).toBe(false);
  });

  it('versucht es nach Ladefehlern dreimal mit wachsendem Abstand', () => {
    const delays = [0, 1, 2].map((attempt) => retryDelayMs(attempt) ?? 0);
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(retryDelayMs(3)).toBeNull();
  });
});
