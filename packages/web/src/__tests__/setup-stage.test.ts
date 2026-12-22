import type { Library, ScanRun } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import type { ScanProgressDto } from '../client.js';
import { normalizePartyCode } from '../features/setup/PartyCodeField.js';
import { summarizeLibraryScans } from '../features/setup/ScanProgressStep.js';
import {
  advanceString,
  createString,
  isStringAtRest,
  pluckString,
  STRING_COUNT,
  stringBlur,
  stringHeight,
  stringOffset,
  stringsCrossed,
} from '../features/setup/strings-model.js';
import { getTimeOfDayGreeting } from '../utils/greeting.js';
import {
  evaluatePasswordStrength,
  suggestPassword,
} from '../utils/passwordStrength.js';

describe('strings behind sign-in and setup', () => {
  it('starts silent, swings when plucked and comes to rest again', () => {
    const string = createString();
    expect(isStringAtRest(string)).toBe(true);

    pluckString(string, 0.3, 1);
    expect(isStringAtRest(string)).toBe(false);
    expect(stringBlur(string, 0.3)).toBeGreaterThan(0.5);
    // Beide Enden sind eingespannt.
    expect(stringOffset(string, 0)).toBeCloseTo(0);
    expect(stringOffset(string, 1)).toBeCloseTo(0);

    for (let i = 0; i < 60 * 12; i += 1) advanceString(string, 1 / 60, 8, 1);
    expect(isStringAtRest(string)).toBe(true);
  });

  it('stays within bounds however often it is plucked', () => {
    const string = createString();
    for (let i = 0; i < 500; i += 1) pluckString(string, 0.5, 1);
    expect(Math.max(...string.modes.map(Math.abs))).toBeLessThanOrEqual(1.6);
  });

  it('finds the strings a pointer passes', () => {
    const band = { top: 100, bottom: 200 };
    expect(stringHeight(0, band)).toBe(100);
    expect(stringHeight(STRING_COUNT - 1, band)).toBe(200);
    expect(stringsCrossed(90, 125, band)).toEqual([0, 1]);
    expect(stringsCrossed(125, 90, band)).toEqual([0, 1]);
    expect(stringsCrossed(101, 119, band)).toEqual([]);
  });
});

describe('sign-in and setup helpers', () => {
  it('cleans up a typed or pasted party code', () => {
    expect(normalizePartyCode(' ab12-cd34xyz ')).toBe('AB12CD34');
  });

  it('greets by time of day', () => {
    expect(getTimeOfDayGreeting(7)).toBe('Guten Morgen');
    expect(getTimeOfDayGreeting(14)).toBe('Guten Tag');
    expect(getTimeOfDayGreeting(21)).toBe('Guten Abend');
  });

  it('suggests strong passwords that never repeat', () => {
    const suggestions = Array.from({ length: 50 }, suggestPassword);
    expect(new Set(suggestions).size).toBe(50);
    for (const password of suggestions) {
      expect(password).toMatch(
        /^[A-HJ-NP-Za-km-z2-9]{4}(-[A-HJ-NP-Za-km-z2-9]{4}){3}$/,
      );
      expect(evaluatePasswordStrength(password).score).toBeGreaterThanOrEqual(
        4,
      );
    }
  });

  it('shows the running scan before the last finished one', () => {
    const libraries = [
      { id: 'a', name: 'Archiv' },
      { id: 'b', name: 'Neu' },
      { id: 'c', name: 'Leer' },
    ] as Library[];
    const runs = [
      {
        libraryId: 'a',
        status: 'completed',
        filesScanned: 5,
        tracksAdded: 5,
        errorCount: 1,
      },
      {
        libraryId: 'b',
        status: 'completed',
        filesScanned: 9,
        tracksAdded: 9,
        errorCount: 0,
      },
    ] as ScanRun[];
    const progress = {
      x: {
        libraryId: 'b',
        status: 'running',
        filesScanned: 2,
        totalFilesDiscovered: 40,
        tracksAdded: 1,
        errors: [],
      },
    } as unknown as Record<string, ScanProgressDto>;

    expect(summarizeLibraryScans(libraries, runs, progress)).toMatchObject([
      { name: 'Archiv', running: false, filesScanned: 5, errorCount: 1 },
      { name: 'Neu', running: true, filesScanned: 2, filesTotal: 40 },
      { name: 'Leer', running: false, filesScanned: 0 },
    ]);
  });
});
