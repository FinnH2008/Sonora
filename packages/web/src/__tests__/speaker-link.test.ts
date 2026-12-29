import type { SoundSettings, UpnpRendererStatus } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import type { QueueState } from '../player/queue.js';
import {
  adjustSpeakerClock,
  createOwnSoundKeeper,
  cropQueueForSpeaker,
  describeQueueDuty,
  planSpeakerOrders,
  readSpeakerClock,
} from '../player/speaker-link.js';

function queueOf(count: number, patch: Partial<QueueState> = {}): QueueState {
  return {
    items: Array.from({ length: count }, (_, i) => ({
      queueItemId: `q${String(i)}`,
      track: { id: `t${String(i)}`, durationMs: 200_000 },
    })) as unknown as QueueState['items'],
    currentIndex: 0,
    repeat: 'off',
    shuffle: false,
    ...patch,
  };
}
const plan = (
  before: QueueState | null,
  queue: QueueState,
  patch: {
    isPlaying?: boolean;
    startSec?: number | null;
    stationId?: string | null;
  } = {},
) =>
  planSpeakerOrders(before ? describeQueueDuty(before) : { kind: 'none' }, {
    queue,
    stationId: null,
    isPlaying: true,
    startSec: null,
    ...patch,
  });

describe('Player als Fernbedienung', () => {
  it('schickt die Musik an derselben Stelle hinüber, aber erst beim Abspielen', () => {
    expect(plan(null, queueOf(3), { startSec: 42 })).toEqual([
      { type: 'cast', positionSec: 42 },
    ]);
    expect(plan(null, queueOf(3), { isPlaying: false })).toEqual([]);
  });

  it('bleibt still, solange sich nichts ändert', () => {
    expect(plan(queueOf(3), queueOf(3))).toEqual([]);
    expect(plan(queueOf(3), queueOf(3), { isPlaying: false })).toEqual([]);
  });

  it('übersetzt jede Änderung in den kleinsten Auftrag', () => {
    const before = queueOf(3);
    expect(plan(before, queueOf(3, { currentIndex: 2 }))).toEqual([
      { type: 'jump', index: 2 },
    ]);
    expect(plan(before, queueOf(4))).toEqual([{ type: 'update' }]);
    expect(plan(before, queueOf(3, { shuffle: true }))).toEqual([
      { type: 'mode' },
    ]);
    expect(plan(before, queueOf(5, { currentIndex: 4 }))).toEqual([
      { type: 'cast', positionSec: 0 },
    ]);
    expect(plan(before, queueOf(0))).toEqual([{ type: 'stop' }]);
    expect(plan(before, before, { stationId: 'fip' })).toEqual([
      { type: 'radio', stationId: 'fip' },
    ]);
  });

  it('kürzt lange Schlangen um den aktuellen Titel herum', () => {
    const long = queueOf(900, { currentIndex: 850, upcomingShuffleIndex: 3 });
    const cropped = cropQueueForSpeaker(long, 500);
    expect(cropped.items).toHaveLength(500);
    expect(cropped.items[cropped.currentIndex]?.track.id).toBe('t850');
    expect(cropped.upcomingShuffleIndex).toBeNull();
    const short = queueOf(10);
    expect(cropQueueForSpeaker(short, 500)).toBe(short);
  });

  it('lässt die Uhr zwischen den Meldungen weiterlaufen', () => {
    const at = (
      positionSec: number,
      transportState: UpnpRendererStatus['transportState'] = 'PLAYING',
    ) => ({ positionSec, transportState });
    const clock = adjustSpeakerClock(
      { sec: 0, atMs: 0, isRunning: false },
      at(10),
      1000,
    );
    expect(readSpeakerClock(clock, 3500)).toBe(12.5);
    // Ganze Sekunden vom Gerät lassen den Balken nicht zurückspringen.
    expect(adjustSpeakerClock(clock, at(12), 3500)).toBe(clock);
    expect(adjustSpeakerClock(clock, at(60), 3500).sec).toBe(60);
    const paused = adjustSpeakerClock(clock, at(12, 'PAUSED_PLAYBACK'), 3500);
    expect(readSpeakerClock(paused, 99_000)).toBe(12);
  });
});

describe('Eigener Klang', () => {
  const sound = (intensityPercent: number) =>
    ({ intensityPercent }) as SoundSettings;

  it('bleibt von PC zu PC liegen und kommt erst danach zurück', () => {
    const keep = createOwnSoundKeeper();
    const own = sound(10);
    expect(keep(null, own)).toBeNull();
    expect(keep('sonora-app-a', own)).toBeNull();
    // Beim Wechsel steht hier noch der Klang von PC A.
    expect(keep('sonora-app-b', sound(70))).toBeNull();
    expect(keep(null, sound(80))).toBe(own);
    expect(keep(null, own)).toBeNull();
  });
});
