import { describe, expect, it } from 'vitest';
import type { Backup } from '@sonora/core';
import {
  backupFacts,
  backupTimeInText,
  describeDeck,
  formatSize,
  missingSpan,
} from '../features/admin/backup-model.js';

const NOW = new Date(2026, 5, 10, 12, 0);
const at = (day: number, hour: number) =>
  new Date(2026, 5, day, hour, 0).toISOString();
const backup = (createdAt: string): Backup => ({
  id: createdAt,
  createdAt,
  reason: 'nightly',
  version: '1.8.0',
  sizeBytes: 1_617_219,
});

describe('Sicherung', () => {
  it('sagt, wann zuletzt gesichert wurde und wie es weitergeht', () => {
    const deck = (day: number | null, keepNights = 7) =>
      describeDeck(
        {
          backups: day === null ? [] : [backup(at(day, 4))],
          keepNights,
          lastError: null,
        },
        NOW,
      );
    expect(deck(10).headline).toBe('Gesichert heute um 04:00');
    expect(deck(9).headline).toBe('Gesichert gestern um 04:00');
    expect(deck(1).headline).toBe('Gesichert am Montag, 1. Juni um 04:00');
    expect(deck(1).detail).toContain('die letzten 7 bleiben');
    expect(
      describeDeck({ backups: [], keepNights: 7, lastError: null }, NOW, true)
        .detail,
    ).toMatch(/^Jeden Tag /);
    expect(deck(null).headline).toBe('Noch nichts gesichert');
    expect(deck(null, 0).detail).toContain('BACKUP_KEEP');
  });

  it('zeigt einen Fehler, auch wenn es ältere Stände gibt', () => {
    expect(
      describeDeck(
        {
          backups: [backup(at(1, 4))],
          keepNights: 7,
          lastError: 'Kein Platz.',
        },
        NOW,
      ),
    ).toEqual({
      headline: 'Die letzte Sicherung fehlt',
      detail: 'Kein Platz.',
    });
  });

  it('nennt, was beim Zurückspielen verloren geht', () => {
    expect(missingSpan(at(10, 12), NOW)).toBe('in der letzten Stunde');
    expect(missingSpan(at(10, 4), NOW)).toBe('in den letzten 8 Stunden');
    expect(missingSpan(at(9, 4), NOW)).toBe('in den letzten 32 Stunden');
    expect(missingSpan(at(7, 4), NOW)).toBe('in den letzten 3 Tagen');
    expect(backupTimeInText(at(9, 4), NOW)).toBe('gestern, 04:00');
  });

  it('schreibt Größen kurz', () => {
    expect(formatSize(1200)).toBe('1 KB');
    expect(formatSize(999_600)).toBe('1 MB');
    expect(formatSize(48_300_000)).toBe('48 MB');
    expect(formatSize(1_240_000_000)).toBe('1,2 GB');
    expect(backupFacts(backup(at(1, 4)))).toBe('1,6 MB, Sonora 1.8.0');
    expect(backupFacts({ ...backup(at(1, 4)), version: null })).toBe('1,6 MB');
  });
});
