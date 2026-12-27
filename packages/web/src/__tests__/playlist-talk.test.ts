import type { Track } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  addTake,
  currentTake,
  silhouette,
  suggestChanges,
  type Talk,
} from '../features/playlists/talk/takes.js';
import {
  encodePlaylistRoute,
  parsePlaylistRoute,
} from '../features/playlists/playlist-routes.js';

const tracks = (count: number, artist = 'Ida Fjord') =>
  Array.from(
    { length: count },
    (_, index) =>
      ({ id: `${artist}-${String(index)}`, artistName: artist }) as Track,
  );
const take = (said: string, list = tracks(3)) => ({
  said,
  reply: '',
  tracks: list,
  addedIds: [],
});
const talk: Talk = {
  title: 'Abend',
  description: '',
  currentId: 1,
  takes: [{ ...take('Ruhiger Abend'), id: 1 }],
};

describe('Gespräch über eine Playlist', () => {
  it('hebt jede Fassung auf und macht die neue zur aktuellen', () => {
    const second = addTake(talk, take('Mehr Jazz'));
    // Zurück zur ersten und von dort anders weiter: nichts geht verloren.
    const third = addTake({ ...second, currentId: 1 }, take('Mehr Rock'));
    expect(third.takes.map(({ said }) => said)).toEqual([
      'Ruhiger Abend',
      'Mehr Jazz',
      'Mehr Rock',
    ]);
    expect(currentTake(third)?.said).toBe('Mehr Rock');
    expect(currentTake({ ...third, currentId: 1 })?.said).toBe('Ruhiger Abend');
  });

  it('schlägt vor, was zur Playlist passt und noch nicht gesagt ist', () => {
    const mixed = [...tracks(5), ...tracks(20, 'Neonküste')];
    expect(suggestChanges(mixed, [])).toEqual([
      'Ruhiger zum Ende',
      'Weniger Neonküste',
      'Mehr Energie',
    ]);
    expect(
      suggestChanges(mixed, ['Gut, aber am Ende ruhiger', 'mehr energie']),
    ).toEqual(['Weniger Neonküste', 'Fröhlicher', 'Neu mischen']);
    // Von der einzigen Künstlerin kann es nicht weniger geben.
    expect(suggestChanges(tracks(10), [], 9)).toContain('Länger');
    expect(suggestChanges(tracks(10), [], 9).join()).not.toContain('Fjord');
    expect(suggestChanges(tracks(80), [], 9)).toContain('Kürzer');
  });

  it('fasst den Verlauf in wenige Balken zusammen', () => {
    expect(silhouette([0, 1, 0.5, 0.5, null, null], 3)).toEqual([
      0.5, 0.5, 0.3,
    ]);
    expect(silhouette([0.2, 0.4], 20)).toEqual([0.2, 0.4]);
    expect(silhouette([], 20)).toEqual([]);
  });

  it('hat eine eigene Adresse', () => {
    const route = { kind: 'refine', id: 'abc-1' } as const;
    expect(parsePlaylistRoute(encodePlaylistRoute(route))).toEqual(route);
  });
});
