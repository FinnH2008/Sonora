import type { SoundSettings, Track } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import type { QueueState } from '../player/queue.js';
import {
  describePlayer,
  type PlayerSnapshot,
  rebuildQueue,
  shareWindow,
  withModes,
} from '../player/remote-orders.js';

const track = (id: string) => ({ id, durationMs: 200_000 }) as Track;
function queueOf(ids: string, patch: Partial<QueueState> = {}): QueueState {
  return {
    items: [...ids].map((id, index) => ({
      queueItemId: `${id}${String(index)}`,
      track: track(id),
    })),
    currentIndex: 0,
    repeat: 'off',
    shuffle: false,
    ...patch,
  } as QueueState;
}
const idsOf = ({ items }: QueueState) =>
  items.map(({ track: { id } }) => id).join('');
const player = (patch: Partial<PlayerSnapshot> = {}): PlayerSnapshot => ({
  queue: queueOf('abc'),
  stationId: null,
  isPlaying: true,
  hasRunOut: false,
  positionSec: 12.5,
  speed: 1,
  volumePercent: 64.4,
  isMuted: false,
  sleepMode: 'off',
  sleepRemainingSec: null,
  sound: {} as SoundSettings,
  ...patch,
});

describe('Aufträge von anderen Geräten', () => {
  it('zeigt kurze Warteschlangen ganz und von langen einen ruhigen Ausschnitt', () => {
    expect(shareWindow(7, 3, null, 10)).toEqual({ start: 0, length: 7 });
    const first = shareWindow(100, 50, null, 10);
    expect(first).toEqual({ start: 48, length: 10 });
    // Weiter in der Mitte bleibt er liegen, am Rand rückt er nach.
    expect(shareWindow(100, 53, first, 10)).toBe(first);
    expect(shareWindow(100, 57, first, 10)).toEqual({ start: 55, length: 10 });
    expect(shareWindow(100, 20, first, 10)).toEqual({ start: 18, length: 10 });
    // Am Ende gibt es nichts mehr zum Nachrücken.
    const last = shareWindow(100, 99, null, 10);
    expect(last).toEqual({ start: 90, length: 10 });
    expect(shareWindow(100, 98, last, 10)).toBe(last);
    // Wurde die Liste kürzer, passt der alte Ausschnitt nicht mehr.
    expect(shareWindow(95, 94, last, 10)).toEqual({ start: 85, length: 10 });
  });

  it('baut nur den Ausschnitt um und lässt den laufenden Titel in Ruhe', () => {
    const before = queueOf('abcdefg', { currentIndex: 3 });
    const running = before.items[3];
    const after = rebuildQueue(
      before,
      { start: 2, length: 3 },
      {
        tracks: ['x', 'e', 'd', 'd'].map(track),
        currentIndex: 2,
        repeat: 'all',
        shuffle: false,
      },
    );
    expect(idsOf(after)).toBe('abxeddfg');
    expect(after.currentIndex).toBe(4);
    expect(after.items[4]).toBe(running);
    expect(after.items[3]).toBe(before.items[4]);
    expect(after.repeat).toBe('all');
    // Derselbe Titel zweimal bleibt zwei Einträge.
    expect(new Set(after.items.map((item) => item.queueItemId)).size).toBe(8);
  });

  const update = (ids: string, currentIndex: number) => ({
    tracks: [...ids].map(track),
    currentIndex,
    repeat: 'off' as const,
    shuffle: false,
  });

  it('springt bei einem veralteten Umbau nicht zum vorigen Titel zurück', () => {
    // Der PC ist schon bei b, das Handy hängt noch bei a und hängt x an.
    const before = queueOf('abc', { currentIndex: 1 });
    const after = rebuildQueue(
      before,
      { start: 0, length: 3 },
      update('abcx', 0),
    );
    expect(after.currentIndex).toBe(1);
    expect(after.items[1]).toBe(before.items[1]);
    expect(after.items[0]).toBe(before.items[0]);
    // Von zwei gleichen Titeln zählt der nächstgelegene, nach vorn zuerst.
    const twice = queueOf('abcb', { currentIndex: 3 });
    expect(
      rebuildQueue(twice, { start: 0, length: 4 }, update('babcb', 2))
        .currentIndex,
    ).toBe(2);
    // Ist der laufende Titel weg, gilt wieder, was das Handy sagt.
    expect(
      rebuildQueue(before, { start: 0, length: 3 }, update('acx', 1))
        .currentIndex,
    ).toBe(1);
  });

  it('lässt einen laufenden Titel außerhalb des Ausschnitts in Ruhe', () => {
    const later = queueOf('abcdef', { currentIndex: 5 });
    const after = rebuildQueue(
      later,
      { start: 0, length: 3 },
      update('abcxy', 1),
    );
    expect(after.currentIndex).toBe(7);
    expect(after.items[7]).toBe(later.items[5]);
    const earlier = queueOf('abcdef', { currentIndex: 0 });
    expect(
      rebuildQueue(earlier, { start: 3, length: 3 }, update('d', 0))
        .currentIndex,
    ).toBe(0);
  });

  it('würfelt den nächsten Zufallstitel nicht ohne Grund neu', () => {
    const shuffled = queueOf('abcdef', {
      shuffle: true,
      upcomingShuffleIndex: 4,
    });
    expect(withModes(shuffled, 'one', true)).toMatchObject({
      repeat: 'one',
      upcomingShuffleIndex: 4,
    });
    expect(withModes(shuffled, 'off', false).upcomingShuffleIndex ?? null).toBe(
      null,
    );
    expect(
      withModes(queueOf('abcdef'), 'off', true).upcomingShuffleIndex,
    ).toBeGreaterThan(0);
  });

  it('meldet Stelle, Lautstärke und den nächsten Titel', () => {
    const all = { start: 0, length: 3 };
    expect(describePlayer(player(), all, 'r1')).toMatchObject({
      transportState: 'PLAYING',
      volume: 64,
      positionSec: 12.5,
      queueRevision: 'r1',
      queueIndex: 0,
      queueNextIndex: 1,
    });
    const last = queueOf('abc', { currentIndex: 2 });
    expect(
      describePlayer(player({ queue: last }), all, 'r1').queueNextIndex,
    ).toBeNull();
    expect(
      describePlayer(player({ queue: { ...last, repeat: 'all' } }), all, 'r1')
        .queueNextIndex,
    ).toBe(0);
    // Zählt innerhalb des Ausschnitts, nicht der ganzen Liste.
    expect(
      describePlayer(player({ queue: last }), { start: 1, length: 2 }, 'r1')
        .queueIndex,
    ).toBe(1);
  });

  it('unterscheidet Radio, Pause und einen leeren Player', () => {
    const window = { start: 0, length: 3 };
    expect(
      describePlayer(player({ stationId: 's1' }), window, 'r1'),
    ).toMatchObject({ radioStationId: 's1', queueRevision: null });
    expect(
      describePlayer(player({ isPlaying: false }), window, 'r1').transportState,
    ).toBe('PAUSED_PLAYBACK');
    expect(
      describePlayer(
        player({ isPlaying: false, queue: queueOf('') }),
        { start: 0, length: 0 },
        'r1',
      ),
    ).toMatchObject({
      transportState: 'NO_MEDIA_PRESENT',
      queueRevision: null,
      queueIndex: null,
    });
  });
});
