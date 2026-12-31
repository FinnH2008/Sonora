import type { Track } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  encodeStudioHash,
  parseStudioHash,
  pushStudioHistoryEntry,
} from '../App.js';
import { flowPose } from '../features/playlists/CoverFlow.js';
import {
  journeyPoint,
  spreadStations,
} from '../features/playlists/JourneyStage.js';
import { rotateQuadrants } from '../features/playlists/LiveCollage.js';
import { orbitRadius } from '../features/playlists/MixStage.js';
import {
  fillRing,
  findKnownArtist,
  receptionOf,
  replyTo,
  resolveMoodAura,
} from '../features/playlists/wish-model.js';
import {
  describeTracks,
  moveItem,
  pickCollageTracks,
  shuffleTracks,
} from '../features/playlists/playlist-helpers.js';
import {
  encodePlaylistRoute,
  parsePlaylistRoute,
  type PlaylistRoute,
  resolvePlaylistPageTitle,
} from '../features/playlists/playlist-routes.js';

function track(id: string, albumId: string | null, cover = true): Track {
  return {
    id,
    albumId,
    title: id,
    durationMs: 200_000,
    coverArtPath: cover ? `/covers/${id}.jpg` : null,
  } as unknown as Track;
}

describe('Playlist-Adressen', () => {
  const routes: PlaylistRoute[] = [
    { kind: 'overview' },
    { kind: 'playlist', id: '3f2a-77' },
    { kind: 'auto', id: '3f2a-77' },
    { kind: 'rules', id: null },
    { kind: 'rules', id: '3f2a-77' },
    { kind: 'occasion', id: 'silvester' },
    { kind: 'mix' },
    { kind: 'journey' },
    { kind: 'describe' },
  ];

  it('übersteht Hin- und Rückweg über die Adresszeile', () => {
    for (const route of routes) {
      const hash = encodeStudioHash({
        section: 'playlists',
        selectedAlbumId: null,
        selectedArtistId: null,
        subRoute: encodePlaylistRoute(route),
      });
      const parsed = parseStudioHash(hash);
      expect(parsed?.section).toBe('playlists');
      expect(parsePlaylistRoute(parsed?.subRoute ?? null)).toEqual(route);
    }
  });

  it('trennt Unterseiten im Verlauf', () => {
    const entry = (subRoute: string | null) => ({
      section: 'playlists' as const,
      selectedAlbumId: null,
      selectedArtistId: null,
      subRoute,
    });
    const next = pushStudioHistoryEntry([entry(null)], 0, entry('a'));
    expect(next.history).toHaveLength(2);
    expect(
      pushStudioHistoryEntry(next.history, 1, entry('a')).history,
    ).toHaveLength(2);
  });

  it('nennt für jede Unterseite einen Titel', () => {
    for (const route of routes) {
      const title = resolvePlaylistPageTitle(route, [], []);
      if (route.kind === 'overview') expect(title).toBeNull();
      else expect(title).toBeTruthy();
    }
  });
});

describe('Playlist-Helfer', () => {
  it('nimmt für die Collage vier verschiedene Alben, sonst ein Cover', () => {
    const four = ['a', 'b', 'b', 'c', 'd', 'e'].map((album, i) =>
      track(`t${String(i)}`, album),
    );
    expect(pickCollageTracks(four).map((t) => t.albumId)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(pickCollageTracks(four.slice(0, 4))).toHaveLength(1);
    expect(pickCollageTracks([track('x', 'a', false)])).toEqual([]);
  });

  it('beschreibt Anzahl und Dauer', () => {
    expect(describeTracks([])).toBe('Noch leer');
    expect(describeTracks([track('a', null)])).toBe('1 Titel, 3 Min.');
    const many = Array.from({ length: 36 }, (_, i) => track(String(i), null));
    expect(describeTracks(many)).toBe('36 Titel, 2 Std.');
  });

  it('verschiebt und mischt ohne Verlust', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
    const list = ['a', 'b', 'c', 'd'].map((id) => track(id, null));
    expect(
      shuffleTracks(list)
        .map((t) => t.id)
        .sort(),
    ).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('Bühnen der Playlist-Seiten', () => {
  it('dreht die vier Collagebilder im Kreis und kommt wieder an', () => {
    const tiles = ['ol', 'or', 'ul', 'ur'];
    expect(rotateQuadrants(tiles, 1)).toEqual(['ul', 'ol', 'ur', 'or']);
    expect(rotateQuadrants(tiles, 4)).toEqual(tiles);
  });

  it('stellt die Mitte des Coverregals gerade und kippt die Seiten nach innen', () => {
    expect(flowPose(0)).toMatchObject({ x: 0, rotateY: 0, opacity: 1 });
    expect(flowPose(-1).rotateY).toBeGreaterThan(0);
    expect(flowPose(1).rotateY).toBeLessThan(0);
    expect(flowPose(5).opacity).toBe(0);
  });

  it('legt Stationen zwischen Start und Ziel', () => {
    expect(journeyPoint(0)).toEqual({ x: 21, y: 25 });
    expect(journeyPoint(1)).toEqual({ x: 79, y: 75 });
    expect(journeyPoint(0.5).x).toBeCloseTo(50);
    const stations = spreadStations(12);
    const gaps = stations
      .slice(1)
      .map((p, i) =>
        Math.hypot(p.x - (stations[i]?.x ?? 0), p.y - (stations[i]?.y ?? 0)),
      );
    expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.6);
    for (const { x, y } of stations) {
      expect(x > 0 && x < 100 && y > 0 && y < 100).toBe(true);
    }
  });

  it('gibt jeder Reihenfolge des Mixes eine eigene Bahn', () => {
    const shape = (mode: 'harmonic_flow' | 'interleaved' | 'high_energy') =>
      [0, 1, 2].map((i) => orbitRadius(i, 3, mode)).join();
    expect(
      new Set([
        shape('harmonic_flow'),
        shape('interleaved'),
        shape('high_energy'),
      ]).size,
    ).toBe(3);
  });

  it('färbt das Licht nach dem letzten Stimmungswort', () => {
    const run = resolveMoodAura('Etwas Treibendes zum Laufen');
    const rain = resolveMoodAura('Klavier im Regen');
    expect(run.speedSeconds).toBeLessThan(rain.speedSeconds);
    expect(resolveMoodAura('Erst Party, dann Regen')).toEqual(rain);
    expect(resolveMoodAura('xyz')).toEqual(resolveMoodAura(''));
  });
});

describe('Der Wunsch an die KI', () => {
  const names = ['Starset', 'Motionless In White', 'Kiss', 'In', 'White'];

  it('erkennt Künstler aus der Mediathek beim Tippen', () => {
    expect(findKnownArtist('motionless in white soll rein', names)).toBe(
      'Motionless In White',
    );
    expect(findKnownArtist('etwas wie Starset, laut', names)).toBe('Starset');
    expect(findKnownArtist('ein kiss unterm Baum', names)).toBeNull();
    expect(findKnownArtist('Starsets', names)).toBeNull();
  });

  it('antwortet passend und hört mit jedem Wort besser', () => {
    expect(replyTo('', names)).toBe('Beschreibe deinen Wunsch.');
    expect(replyTo('Klavier im Regen', names)).toContain('regnerisch');
    expect(replyTo('Starset im Regen', names)).toBe(
      'Künstler erkannt: Starset',
    );
    expect(receptionOf('')).toBe(0);
    expect(receptionOf('laut und schnell')).toBeCloseTo(1 / 3);
    expect(receptionOf('a b c d e f g h i j k')).toBe(1);
  });

  it('füllt den Ring auch mit wenigen Covern', () => {
    expect(fillRing([], 4)).toEqual([]);
    expect(fillRing(['a', 'b'], 4)).toEqual(['a', 'b', 'a', 'b']);
    expect(fillRing(['a', 'b', 'c', 'd', 'e', 'f'], 3)).toEqual([
      'a',
      'c',
      'e',
    ]);
  });
});
