import type { PlayHistoryItem } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import { fillHeart, HEART_CELLS } from '../features/favorites/heart.js';
import { skyColor } from '../features/history/DayClock.js';
import { formatMonthLongDe } from '../features/history/stats-helpers.js';
import {
  describeDay,
  groupHistoryByDay,
  skipRepeats,
  timeMachinePose,
} from '../features/history/time-machine.js';

function play(id: string, playedAt: Date): PlayHistoryItem {
  return {
    entry: { id, playedAt: playedAt.toISOString() },
    track: { id: `t-${id}` },
  } as PlayHistoryItem;
}

describe('Herz aus Favoriten', () => {
  it('füllt jedes Feld und wiederholt Cover nur bei Bedarf', () => {
    const cells = fillHeart([{ id: 'a' }, { id: 'b' }]);
    expect(cells).toHaveLength(HEART_CELLS.length);
    expect(new Set(cells.map((cell) => cell.key)).size).toBe(cells.length);
    expect(fillHeart([])).toEqual([]);
  });

  it('beginnt in der Mitte und ist symmetrisch', () => {
    expect(HEART_CELLS[0]).toMatchObject({ row: 3, column: 4 });
    const places = new Set(
      HEART_CELLS.map((cell) => `${String(cell.row)}:${String(cell.column)}`),
    );
    for (const { row, column } of HEART_CELLS) {
      expect(places.has(`${String(row)}:${String(8 - column)}`)).toBe(true);
    }
  });
});

describe('Hörverlauf', () => {
  const now = new Date(2026, 11, 22, 10, 0);

  it('benennt Tage so, wie man sie sagt', () => {
    expect(describeDay(new Date(2026, 11, 22, 0, 5), now)).toBe('Heute');
    expect(describeDay(new Date(2026, 11, 21, 23, 55), now)).toBe('Gestern');
    expect(describeDay(new Date(2026, 11, 18), now)).toBe('Freitag');
    expect(describeDay(new Date(2026, 10, 3), now)).toBe('3. November');
    expect(describeDay(new Date(2025, 10, 3), now)).toBe('3. November 2025');
  });

  it('gruppiert nach Kalendertag statt nach 24 Stunden', () => {
    const groups = groupHistoryByDay(
      [
        play('1', new Date(2026, 11, 22, 0, 10)),
        play('2', new Date(2026, 11, 21, 23, 50)),
        play('3', new Date(2026, 11, 21, 8, 0)),
      ],
      now,
    );
    expect(groups.map((group) => [group.label, group.items.length])).toEqual([
      ['Heute', 1],
      ['Gestern', 2],
    ]);
  });

  it('lässt neuere Karten am Betrachter vorbeifliegen', () => {
    expect(timeMachinePose(0)).toMatchObject({ x: 0, z: 0, opacity: 1 });
    expect(timeMachinePose(3).z).toBeLessThan(0);
    expect(timeMachinePose(-1)).toMatchObject({ opacity: 0 });
  });

  it('fasst Wiederholungen direkt hintereinander zusammen', () => {
    const a = play('a', now);
    const b = play('b', now);
    expect(skipRepeats([a, a, b, a])).toEqual([a, b, a]);
  });

  it('färbt die Uhr rund um den Tag und benennt Monate', () => {
    expect(skyColor(0)).toBe(skyColor(24));
    expect(skyColor(12)).not.toBe(skyColor(0));
    expect(formatMonthLongDe('2026-12')).toBe('Dezember');
    expect(formatMonthLongDe('quatsch')).toBe('quatsch');
  });
});
