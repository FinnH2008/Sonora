import { shuffleBySeed, type Track } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import { chooseVaried, mixUp } from '../ai-playlists.js';
import { type AiWish, toTranslation } from '../ai-wish.js';

const album = (artist: string, name: string, count: number): Track[] =>
  Array.from(
    { length: count },
    (_, index) =>
      ({
        id: `${artist}/${name}/${String(index)}`,
        title: `${name} ${String(index)}`,
        primaryArtistId: artist,
        artistName: artist,
        albumId: `${artist}/${name}`,
      }) as Track,
  );
const MIW = 'Motionless In White';
/** So kommt es aus der Datenbank: Gleich gut Passendes steht gemischt. */
const library = shuffleBySeed(
  [
    ...album(MIW, 'Reincarnate', 12),
    ...album('Starset', 'Vessels', 13),
    ...album(MIW, 'Disguise', 11),
    ...album('Starset', 'Transmissions', 12),
    ...album('Bad Omens', 'Finding God', 12),
  ],
  'test',
);
const generate = (text: string, artistNames: string[], limit: number) =>
  mixUp(chooseVaried(library, limit, { text, artistNames }));
const runs = (tracks: Track[], keyOf: (track: Track) => string | null) =>
  tracks.filter((track, index) => {
    const before = tracks[index - 1];
    return before !== undefined && keyOf(before) === keyOf(track);
  }).length;

describe('KI-Playlists durchmischen', () => {
  it('spielt nie ein Album am Stück', () => {
    const tracks = generate('Motionless in White soll rein', [MIW], 25);
    expect(tracks).toHaveLength(25);
    expect(new Set(tracks.map(({ id }) => id)).size).toBe(25);
    expect(runs(tracks, (track) => track.albumId)).toBe(0);
    const named = tracks.filter((track) => track.artistName === MIW);
    expect(named).toHaveLength(15);
    // Beide Alben des genannten Künstlers sind etwa gleich oft dabei.
    const first = named.filter((track) => track.albumId?.endsWith('Disguise'));
    expect(first.length).toBeGreaterThanOrEqual(7);
    expect(new Set(tracks.map((track) => track.artistName)).size).toBe(3);
  });

  it('wechselt mehrere genannte Künstler ab', () => {
    const tracks = generate(
      'Mix aus Motionless in White und Starset',
      [MIW, 'Starset'],
      20,
    );
    expect(runs(tracks, (track) => track.primaryArtistId)).toBeLessThan(6);
    for (const artist of [MIW, 'Starset']) {
      const count = tracks.filter((t) => t.artistName === artist).length;
      expect(count).toBeGreaterThanOrEqual(6);
    }
  });

  it('nimmt bei „nur“ niemand anderen dazu', () => {
    const tracks = generate('Nur Motionless in White', [MIW], 20);
    expect(tracks).toHaveLength(20);
    expect(tracks.every((track) => track.artistName === MIW)).toBe(true);
    expect(runs(tracks, (track) => track.albumId)).toBeLessThan(2);
  });

  it('sortiert nur, wenn der Wunsch danach klingt', () => {
    const wish: AiWish = {
      name: 'Test',
      explanation: 'Test',
      genres: ['Rock'],
      energy: 'any',
      mood: 'any',
      danceable: 'any',
      acoustic: 'any',
    };
    const orderOf = (text: string) => {
      const { translation } = toTranslation(wish, {
        text,
        genres: ['Rock'],
        artistNames: [],
        limit: 25,
      });
      const { strategy } = translation;
      return strategy.kind === 'smart_rules'
        ? strategy.rules.sortBy
        : strategy.query.sortBy;
    };
    expect(orderOf('Rock für die Fahrt')).toBe('mixed');
    expect(orderOf('Neue Deutsche Welle')).toBe('mixed');
    expect(orderOf('Rock, der zuletzt hinzugefügt wurde')).toBe(
      'recently_added',
    );
    expect(orderOf('Mein meistgehörter Rock')).toBe('play_count_desc');
  });
});
