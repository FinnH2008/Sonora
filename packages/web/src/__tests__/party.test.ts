import type { JamSession, Track } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  describeRules,
  findFreshWishes,
  findMove,
  livePositionMs,
  partyPeople,
  partyUrl,
  personColor,
  queueEntries,
  rulesOf,
  wishAuthor,
} from '../features/party/party-model.js';
import {
  cellNoise,
  cellProgress,
  codeGrid,
  gradientGrid,
  hexToRgb,
  lightUp,
  QUIET_ZONE,
} from '../features/party/light-wall.js';

const NOW = '2026-12-01T20:00:00.000Z';

function track(id: string, durationMs = 180_000): Track {
  return { id, title: id, durationMs } as Track;
}

function session(patch: Partial<JamSession> = {}): JamSession {
  return {
    id: 'jam-1',
    suggestions: [],
    queueTracks: [],
    partyGuests: [],
    participants: [],
    ...patch,
  } as unknown as JamSession;
}

function guest(guestId: string, nickname: string, tracksAddedCount = 0) {
  return {
    guestId,
    nickname,
    joinedAt: NOW,
    tracksAddedCount,
    lastActionAtMs: null,
    isBlocked: false,
  };
}

describe('Party-Modell', () => {
  it('liest den Absender eines Wunsches aus dem Notizfeld', () => {
    const base = { username: 'Party-Gast' };
    expect(wishAuthor({ ...base, note: '[Party-Gast Mia] Bitte!' })).toEqual({
      name: 'Mia',
      note: 'Bitte!',
      isGuest: true,
    });
    expect(
      wishAuthor({ ...base, note: 'Vorgeschlagen von Party-Gast Jo' }),
    ).toEqual({ name: 'Jo', note: null, isGuest: true });
    expect(wishAuthor({ username: 'Ada', note: null })).toEqual({
      name: 'Ada',
      note: null,
      isGuest: false,
    });
  });

  it('stellt den Host nach vorn und behält Farben je Person', () => {
    const people = partyPeople(
      [
        {
          sessionId: 'jam-1',
          lastSeenAt: NOW,
          userId: 'u2',
          username: 'Ben',
          role: 'listener',
          joinedAt: NOW,
          connected: false,
        },
        {
          sessionId: 'jam-1',
          lastSeenAt: NOW,
          userId: 'u1',
          username: 'Ada',
          role: 'host',
          joinedAt: NOW,
          connected: true,
        },
      ],
      [guest('g1', 'Mia', 2)],
    );
    expect(people.map((person) => person.key)).toEqual([
      'u-u1',
      'u-u2',
      'g-g1',
    ]);
    expect(people[2]?.wishCount).toBe(2);
    expect(personColor(' MIA ')).toBe(personColor('mia'));
  });

  it('erkennt, welcher Titel beim Umsortieren gewandert ist', () => {
    expect(findMove(['a', 'b', 'c', 'd'], ['b', 'c', 'a', 'd'])).toEqual({
      from: 0,
      to: 2,
    });
    expect(findMove(['a', 'b', 'c', 'd'], ['a', 'd', 'b', 'c'])).toEqual({
      from: 3,
      to: 1,
    });
    expect(findMove(['a', 'b'], ['a', 'b'])).toBeNull();
    expect(
      queueEntries([track('a'), track('b'), track('a')]).map((e) => e.key),
    ).toEqual(['a#0', 'b#0', 'a#1']);
  });

  it('rechnet die Position hoch und bleibt am Titelende stehen', () => {
    const playing = {
      currentPositionMs: 10_000,
      isPlaying: true,
      playbackRate: 1,
      currentTrack: track('a', 12_000),
    };
    expect(livePositionMs(playing, 1000, 2500)).toBe(11_500);
    expect(livePositionMs(playing, 1000, 90_000)).toBe(12_000);
    expect(livePositionMs({ ...playing, isPlaying: false }, 1000, 90_000)).toBe(
      10_000,
    );
  });

  it('erklärt die Regeln als Satz und baut den Einladungslink', () => {
    const rules = rulesOf(session());
    expect(
      describeRules({
        ...rules,
        guestAccessEnabled: true,
        maxTracksPerGuest: 1,
        cooldownSeconds: 60,
        queueMode: 'approval',
      }),
    ).toBe(
      'Jeder Gast darf sich 1 Titel wünschen, mit einer Minute Pause dazwischen. Du entscheidest, was gespielt wird.',
    );
    expect(describeRules({ ...rules, guestAccessEnabled: false })).toContain(
      'kommen gerade nicht herein',
    );
    expect(partyUrl('http://192.168.1.2:3000/', 'AB C')).toBe(
      'http://192.168.1.2:3000/?party=AB%20C',
    );
  });

  it('meldet neue Wünsche einmal, auch solche ohne Freigabe', () => {
    const before = session({
      partyGuests: [guest('g1', 'Mia'), guest('g2', 'Jo')],
      queueTracks: [track('a')],
    });
    const after = session({
      partyGuests: [guest('g1', 'Mia'), guest('g2', 'Jo', 1)],
      queueTracks: [track('a'), track('b')],
      suggestions: [
        {
          id: 's1',
          sessionId: 'jam-1',
          userId: 'u1',
          username: 'Party-Gast',
          trackId: 'c',
          track: track('c'),
          note: '[Party-Gast Mia] ',
          status: 'pending',
          createdAt: NOW,
          resolvedAt: null,
        },
      ],
    });
    expect(
      findFreshWishes(before, after).map((w) => [w.personKey, w.track.id]),
    ).toEqual([
      ['g-g1', 'c'],
      ['g-g2', 'b'],
    ]);
    expect(findFreshWishes(after, after)).toEqual([]);
    expect(findFreshWishes(session({ id: 'jam-0' }), after)).toEqual([]);
  });
});

describe('Lichtwand', () => {
  it('legt eine Ruhezone um den Code', () => {
    const { size, dark } = codeGrid([
      [true, false],
      [false, true],
    ]);
    expect(size).toBe(2 + QUIET_ZONE * 2);
    expect(dark.reduce((sum, value) => sum + value, 0)).toBe(2);
    expect(dark[QUIET_ZONE * size + QUIET_ZONE]).toBe(1);
  });

  it('baut jeden Punkt vollständig um', () => {
    for (const distance of [0, 0.5, 1]) {
      const noise = cellNoise(17);
      expect(cellProgress(0, distance, noise)).toBe(0);
      expect(cellProgress(1, distance, noise)).toBe(1);
    }
  });

  it('hellt dunkle Cover auf und liest Farben sicher', () => {
    const dim = gradientGrid(6, [20, 10, 10], [40, 20, 20]);
    expect(Math.max(...lightUp(dim))).toBeGreaterThan(Math.max(...dim));
    expect(hexToRgb('#ff0080')).toEqual([255, 0, 128]);
    expect(hexToRgb('kaputt')).toEqual([255, 106, 77]);
  });
});
