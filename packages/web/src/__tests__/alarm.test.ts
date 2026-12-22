import type { Alarm } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  clockText,
  countdownText,
  describeDays,
  nearestMinute,
  nextAlarmPollMs,
  outcomeNote,
  parseClock,
  skyAt,
  starLight,
  sunPlace,
} from '../features/alarm/alarm-model.js';

const ALARM: Alarm = {
  id: 'a',
  minuteOfDay: 420,
  weekdays: [1],
  timeZone: 'Europe/Berlin',
  source: 'favorites',
  sourceId: null,
  rendererId: 'r',
  rendererName: 'Bett',
  volume: 30,
  fadeMinutes: 10,
  isEnabled: true,
  nextRunAt: null,
  lastRunAt: null,
  lastOutcome: null,
  ring: null,
};

describe('Wecker-Himmel', () => {
  it('geht nahtlos über Mitternacht und zeigt nachts Sterne', () => {
    expect(skyAt(1440)).toEqual(skyAt(0));
    expect(starLight(0)).toBe(1);
    expect(starLight(720)).toBe(0);
    const morning = sunPlace(8 * 60);
    const noon = sunPlace(12 * 60);
    const evening = sunPlace(17 * 60);
    expect(morning.x).toBeLessThan(noon.x);
    expect(noon.x).toBeLessThan(evening.x);
    expect(noon.y).toBeLessThan(morning.y);
  });

  it('nimmt zur Zielzeit immer den kurzen Weg', () => {
    expect(nearestMinute(23 * 60, 60)).toBe(25 * 60);
    expect(nearestMinute(60, 23 * 60)).toBe(-60);
    expect(nearestMinute(25 * 60, 120)).toBe(26 * 60);
  });
});

describe('Wecker-Texte', () => {
  it('liest und schreibt Uhrzeiten', () => {
    expect(clockText(425)).toBe('07:05');
    expect(clockText(-5)).toBe('23:55');
    expect(parseClock('07:05')).toBe(425);
    expect(parseClock('')).toBeNull();
    expect(parseClock('25:00')).toBeNull();
  });

  it('nennt Restzeit, Tage und Aussetzer', () => {
    expect(countdownText(20_000)).toBe('Klingelt gleich');
    expect(countdownText(45 * 60_000)).toBe('Klingelt in 45 Min.');
    expect(countdownText(492 * 60_000)).toBe('Klingelt in 8 Std. 12 Min.');
    expect(countdownText(26 * 3_600_000)).toBe('Klingelt in 1 Tag und 2 Std.');
    expect(describeDays([])).toBe('Einmal');
    expect(describeDays([7, 6])).toBe('Am Wochenende');
    expect(describeDays([1, 3])).toBe('Mo, Mi');
    expect(outcomeNote('rang', 'Bett')).toBeNull();
    expect(outcomeNote('speaker_missing', 'Bett')).toContain('Bett');
  });
});

describe('Abfrage der Wecker', () => {
  it('fragt nur, wenn bald etwas passiert', () => {
    const now = Date.parse('2026-01-12T05:59:00Z');
    expect(nextAlarmPollMs(undefined, now)).toBe(false);
    expect(nextAlarmPollMs([ALARM], now)).toBe(false);
    const due = { ...ALARM, nextRunAt: '2026-01-12T06:00:00.000Z' };
    expect(nextAlarmPollMs([due], now)).toBe(64_000);
    const later = { ...ALARM, nextRunAt: '2026-01-13T06:00:00.000Z' };
    expect(nextAlarmPollMs([later], now)).toBe(300_000);
    const ring = { phase: 'rising' as const, volume: 5, resumesAt: null };
    expect(nextAlarmPollMs([{ ...ALARM, ring }], now)).toBe(4000);
  });
});
