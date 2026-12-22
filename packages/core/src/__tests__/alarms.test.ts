import { describe, expect, it } from 'vitest';
import {
  ALARM_START_VOLUME,
  alarmVolumeAt,
  nextAlarmTime,
  SaveAlarmRequestSchema,
} from '../index.js';

const BERLIN = { minuteOfDay: 7 * 60, weekdays: [], timeZone: 'Europe/Berlin' };

function nextIso(
  alarm: Parameters<typeof nextAlarmTime>[0],
  after: string,
): string {
  return new Date(nextAlarmTime(alarm, Date.parse(after))).toISOString();
}

describe('nextAlarmTime', () => {
  it('rechnet in der Ortszeit des Weckers, nicht in der des Servers', () => {
    expect(nextIso(BERLIN, '2026-01-10T03:00:00Z')).toBe(
      '2026-01-10T06:00:00.000Z',
    );
    expect(nextIso(BERLIN, '2026-01-10T06:00:00Z')).toBe(
      '2026-01-11T06:00:00.000Z',
    );
    // 23:30 UTC ist in Berlin schon der nächste Tag.
    expect(nextIso(BERLIN, '2026-01-10T23:30:00Z')).toBe(
      '2026-01-11T06:00:00.000Z',
    );
  });

  it('bleibt über die Zeitumstellung bei sieben Uhr', () => {
    expect(nextIso(BERLIN, '2026-03-28T12:00:00Z')).toBe(
      '2026-03-29T05:00:00.000Z',
    );
    expect(nextIso(BERLIN, '2026-10-24T12:00:00Z')).toBe(
      '2026-10-25T06:00:00.000Z',
    );
    // 2:30 gibt es in dieser Nacht nicht, geklingelt wird trotzdem.
    const lost = { ...BERLIN, minuteOfDay: 150 };
    expect(nextIso(lost, '2026-03-28T12:00:00Z')).toMatch(/^2026-03-29T0[01]/);
  });

  it('wartet auf den nächsten gewählten Wochentag', () => {
    // Samstag, der 10. Januar 2026
    const monday = { ...BERLIN, weekdays: [1] };
    expect(nextIso(monday, '2026-01-10T12:00:00Z')).toBe(
      '2026-01-12T06:00:00.000Z',
    );
    expect(nextIso(monday, '2026-01-12T06:00:00Z')).toBe(
      '2026-01-19T06:00:00.000Z',
    );
  });
});

describe('alarmVolumeAt', () => {
  it('steigt ohne Sprünge vom leisen Anfang bis zum Ziel', () => {
    const steps = Array.from({ length: 101 }, (_, i) =>
      alarmVolumeAt(i, 100, 40),
    );
    expect(steps[0]).toBe(ALARM_START_VOLUME);
    expect(steps.at(-1)).toBe(40);
    steps.forEach((volume, i) => {
      const before = steps[i - 1] ?? volume;
      expect(volume - before).toBeGreaterThanOrEqual(0);
      expect(volume - before).toBeLessThanOrEqual(1);
    });
    expect(alarmVolumeAt(0, 0, 40)).toBe(40);
  });
});

describe('SaveAlarmRequestSchema', () => {
  const alarm = {
    ...BERLIN,
    weekdays: [5, 1, 5],
    source: 'favorites',
    sourceId: null,
    rendererId: 'r1',
    volume: 30,
    fadeMinutes: 10,
    isEnabled: true,
  };

  it('ordnet die Tage und verlangt eine Playlist, wenn eine gewählt ist', () => {
    expect(SaveAlarmRequestSchema.parse(alarm).weekdays).toEqual([1, 5]);
    for (const wrong of [
      { source: 'playlist' },
      { timeZone: 'Mond/Krater' },
      { volume: 101 },
      { minuteOfDay: 1440 },
    ]) {
      expect(
        SaveAlarmRequestSchema.safeParse({ ...alarm, ...wrong }).success,
      ).toBe(false);
    }
  });
});
