import {
  AiDraftSchema,
  type AiRankedLibraryQuery,
  fitSound,
  hashFraction,
  normalizeCatalogKey,
  type Track,
} from '@sonora/core';
import type { TrackTraits } from '@sonora/db';
import { describe, expect, it } from 'vitest';
import {
  type AiChange,
  buildChangeForm,
  findNamedTracks,
  isEmptyChange,
  parseChange,
  refersTo,
} from '../ai-change.js';
import { toStructuredSchema } from '../ai-chat.js';
import { type RefineContext, refinePlaylist } from '../ai-refine.js';

const GENRES = ['Rock', 'Metal', 'Jazz', 'Ambient', 'Classical', 'Hip-Hop'];
/** Grundkraft je Genre; einzelne Titel streuen darum. */
const ENERGY: Record<string, number> = {
  Rock: 0.7,
  Metal: 0.9,
  Jazz: 0.4,
  Ambient: 0.15,
  Classical: 0.3,
  'Hip-Hop': 0.6,
};

interface Song extends Track {
  traits: TrackTraits;
}
const library: Song[] = GENRES.flatMap((genre) =>
  Array.from({ length: 48 }, (_, index) => {
    const artist = `${genre} Band ${String(index % 6)}`;
    const id = `${genre}-${String(index)}`;
    return {
      id,
      title: `${genre} Song ${String(index)}`,
      primaryArtistId: artist,
      artistName: artist,
      albumId: `${artist}/${String(index % 3)}`,
      durationMs: 200_000,
      traits: {
        genres: [genre.toLowerCase()],
        artistKeys: [normalizeCatalogKey(artist)],
        year: 1970 + (index % 50),
        sound: {
          energy: Math.min(
            1,
            Math.max(0, (ENERGY[genre] ?? 0.5) + hashFraction(id) * 0.3 - 0.15),
          ),
          danceability: hashFraction(`${id}d`),
          valence: hashFraction(`${id}v`),
          acousticness: genre === 'Classical' ? 0.9 : 0.3,
        },
      },
    } as Song;
  }),
);
const songs = new Map(library.map((song) => [song.id, song]));
const traitsOf = (track: Track) => songs.get(track.id)?.traits;
const energyOf = (track: Track) => traitsOf(track)?.sound.energy ?? 0;
const mean = (tracks: readonly Track[]) =>
  tracks.reduce((sum, track) => sum + energyOf(track), 0) / tracks.length;
const has = (track: Track, genre: string) =>
  traitsOf(track)?.genres.includes(genre.toLowerCase()) ?? false;

/** Sucht wie die Datenbank: harte Grenzen, dann nach Passung. */
function search(query: AiRankedLibraryQuery): Track[] {
  const named = query.artistNames.map(normalizeCatalogKey);
  const barred = query.withoutArtistNames.map(normalizeCatalogKey);
  const targets = {
    energy: query.targetEnergy,
    danceability: query.targetDanceability,
    valence: query.targetValence,
    acousticness: query.targetAcousticness,
  };
  return library
    .filter(({ traits }) => {
      const { genres, artistKeys, year } = traits;
      if (query.withoutGenres.some((g) => genres.includes(g.toLowerCase())))
        return false;
      if (barred.some((key) => artistKeys.includes(key))) return false;
      if (query.yearFrom && (year ?? 0) < query.yearFrom) return false;
      if (query.yearTo && (year ?? 9999) > query.yearTo) return false;
      return (
        query.genres.length + named.length === 0 ||
        query.genres.some((g) => genres.includes(g.toLowerCase())) ||
        named.some((key) => artistKeys.includes(key))
      );
    })
    .sort(
      (a, b) =>
        (fitSound(targets, b.traits.sound)?.fit ?? 0) -
        (fitSound(targets, a.traits.sound)?.fit ?? 0),
    )
    .slice(0, query.limit);
}

const NO_CHANGE: AiChange = {
  more: [],
  less: [],
  without: [],
  isOnly: false,
  songs: null,
  minutes: null,
  yearFrom: null,
  yearTo: null,
  changes: [],
};
const pick = (genre: string, count: number) =>
  library.filter((track) => has(track, genre)).slice(0, count);

function refine(
  tracks: readonly Track[],
  change: Partial<AiChange>,
  more: Partial<RefineContext> = {},
) {
  const names = [...(change.more ?? []), ...(change.without ?? [])];
  return refinePlaylist({
    tracks,
    draft: AiDraftSchema.parse({ query: { limit: tracks.length } }),
    change: { ...NO_CHANGE, ...change },
    artistNames: names.filter((name) => !GENRES.includes(name)),
    drop: new Set(),
    startId: null,
    seed: 'test',
    readTraits: (ids) =>
      new Map(
        ids.flatMap((id) => {
          const song = songs.get(id);
          return song ? [[id, song.traits] as const] : [];
        }),
      ),
    search: (query) => search({ ...query, limit: 200 }),
    ...more,
  });
}

describe('Zuruf verstehen', () => {
  const names = (message: string, artistNames: string[] = []) => ({
    genres: GENRES,
    artistNames: artistNames.filter((name) => message.includes(name)),
  });
  const read = (
    message: string,
    answer: Record<string, unknown>,
    artists: string[] = [],
  ) => {
    const change = parseChange(answer, message, names(message, artists));
    if (!change) throw new Error('nicht verstanden');
    return change;
  };

  it('fragt nur nach dem, wovon der Satz spricht', () => {
    const fields = (message: string) =>
      Object.keys(
        toStructuredSchema(buildChangeForm(message, names(message)).schema)[
          'properties'
        ] as object,
      );
    expect(fields('ruhiger zum Ende')).toEqual(['changes']);
    expect(fields('mehr Jazz')).toEqual(['more', 'without', 'changes']);
    expect(fields('nur 15 Titel aus den 90ern')).toEqual([
      'more',
      'without',
      'songs',
      'minutes',
      'yearFrom',
      'yearTo',
      'changes',
    ]);
  });

  it('liest die Richtung wörtlich genannter Namen aus dem Satz', () => {
    const artists = ['Adele', 'Nils Frahm'];
    // So antwortet ein kleines Modell wirklich: beide in dieselbe Liste.
    expect(
      read(
        'Adele raus und Nils Frahm rein',
        { more: ['Adele', 'Nils Frahm'] },
        artists,
      ),
    ).toMatchObject({ more: ['Nils Frahm'], without: ['Adele'] });
    expect(read('Weniger Metal, dafür mehr Jazz', {})).toMatchObject({
      more: ['Jazz'],
      less: ['Metal'],
    });
    expect(read('statt Rock lieber Jazz', {})).toMatchObject({
      more: ['Jazz'],
      without: ['Rock'],
    });
    expect(read('nicht so viel Metal', {})).toMatchObject({ less: ['Metal'] });
    expect(read('nur noch Jazz', {})).toMatchObject({
      more: ['Jazz'],
      isOnly: true,
    });
  });

  it('glaubt dem Modell keine Genres, die der Satz nicht hergibt', () => {
    expect(
      read('bitte nur Sachen aus den 80ern', {
        more: ['Rock', 'Jazz'],
        yearFrom: 1989,
        yearTo: 1980,
      }),
    ).toMatchObject({ more: [], yearFrom: 1980, yearTo: 1989 });
    expect(read('ohne Klassik', { without: ['Classical'] })).toMatchObject({
      without: ['Classical'],
    });
    expect(refersTo('mehr Hiphop', 'Hip-Hop')).toBe(true);
    expect(refersTo('rockiger bitte', 'Rock')).toBe(true);
    expect(refersTo('mehr Klavier', 'Solo Piano')).toBe(true);
    expect(refersTo('soll länger sein', 'Soul')).toBe(false);
    expect(refersTo('mehr zum Tanzen', 'Electronic')).toBe(false);
  });

  it('meint mit „am Ende ruhiger“ nur den Schluss', () => {
    const calmer = { changes: ['calmer'] };
    expect(read('am Ende ruhiger', calmer).changes).toEqual(['calm_end']);
    expect(read('zum Schluß ruhiger', calmer).changes).toEqual(['calm_end']);
    expect(read('ruhiger bitte', calmer).changes).toEqual(['calmer']);
    expect(
      read('hinten mehr Dampf', { changes: ['stronger'] }).changes,
    ).toEqual(['strong_end']);
  });

  it('erkennt Unsinn und leere Antworten', () => {
    expect(parseChange('hallo', 'hallo', names('hallo'))).toBeNull();
    expect(isEmptyChange(read('hallo du', { changes: [] }))).toBe(true);
  });

  it('findet einzelne Titel über Nummer, Platz und Namen', () => {
    const list = ['Halo', 'Ruhiger', 'Black Hole Sun (Live)', 'Nachts'].map(
      (title, index) => ({ id: String(index + 1), title }) as Track,
    );
    const drop = (message: string) => [...findNamedTracks(message, list).drop];
    expect(drop('nimm Nummer 3 raus')).toEqual(['3']);
    expect(drop('das letzte Lied weg')).toEqual(['4']);
    expect(drop('ohne den zweiten Titel')).toEqual(['2']);
    expect(drop('black hole sun bitte raus')).toEqual(['3']);
    expect(drop('ruhiger, aber ohne Gitarren')).toEqual([]);
    expect(findNamedTracks('fang mit Halo an', list).startId).toBe('1');
    expect(findNamedTracks('mehr wie Halo', list).drop.size).toBe(0);
  });
});

describe('Playlist umbauen', () => {
  const mixed = [...pick('Rock', 10), ...pick('Jazz', 10), ...pick('Metal', 5)];

  it('macht ruhiger und behält, was schon passt, an seinem Platz', async () => {
    const result = await refine(mixed, { changes: ['calmer'] });
    expect(result.tracks).toHaveLength(25);
    expect(mean(result.tracks)).toBeLessThan(mean(mixed) - 0.1);
    expect(result.addedIds.length).toBeLessThanOrEqual(15);
    expect(result.removedIds).toHaveLength(result.addedIds.length);
    result.tracks.forEach((track, index) => {
      if (!result.addedIds.includes(track.id)) {
        expect(mixed[index]?.id).toBe(track.id);
      }
    });
    expect(result.reply).toContain('Jetzt ist sie ruhiger.');
    expect(result.reply).toContain('neu');
  });

  it('wird mit jedem „noch ruhiger“ ruhiger', async () => {
    const once = await refine(mixed, { changes: ['calmer'] });
    const twice = await refine(
      once.tracks,
      { changes: ['calmer'] },
      { draft: once.draft },
    );
    expect(mean(twice.tracks)).toBeLessThan(mean(once.tracks));
    // Einmal aussortiert kommt nichts wieder.
    const gone = new Set(once.removedIds);
    expect(twice.tracks.some(({ id }) => gone.has(id))).toBe(false);
  });

  it('schrumpft nicht, wenn es nichts Ruhigeres gibt', async () => {
    const calmest = [...library]
      .sort((a, b) => energyOf(a) - energyOf(b))
      .slice(0, 20);
    const result = await refine(
      calmest,
      { changes: ['calmer'] },
      { search: () => calmest },
    );
    expect(result.tracks).toHaveLength(20);
    expect(result.draft.droppedIds).toEqual([]);
  });

  it('tauscht ein Genre gegen ein anderes', async () => {
    const result = await refine(mixed, { without: ['Metal'], more: ['Jazz'] });
    expect(result.tracks).toHaveLength(25);
    expect(result.tracks.some((track) => has(track, 'Metal'))).toBe(false);
    const jazz = result.tracks.filter((track) => has(track, 'Jazz'));
    expect(jazz.length).toBeGreaterThan(14);
    expect(result.draft.query).toMatchObject({
      genres: ['Jazz'],
      withoutGenres: ['Metal'],
    });
    expect(result.reply).toContain('Metal ist raus. Mehr Jazz ist drin.');
  });

  it('nimmt Künstler raus und rein, auch nacheinander', async () => {
    const artist = 'Jazz Band 1';
    const without = await refine(mixed, { without: [artist] });
    expect(without.tracks.some((t) => t.artistName === artist)).toBe(false);
    expect(without.draft.query.withoutArtistNames).toEqual([artist]);
    const back = await refine(
      without.tracks,
      { more: [artist] },
      { draft: without.draft },
    );
    expect(back.tracks.some((t) => t.artistName === artist)).toBe(true);
    expect(back.draft.query.withoutArtistNames).toEqual([]);
  });

  it('füllt bei „nur noch“ alles mit dem Genannten', async () => {
    const result = await refine(mixed, { more: ['Ambient'], isOnly: true });
    expect(result.tracks).toHaveLength(25);
    expect(result.tracks.every((track) => has(track, 'Ambient'))).toBe(true);
  });

  it('beruhigt nur das Ende und lässt den Anfang stehen', async () => {
    const result = await refine(mixed, { changes: ['calm_end'] });
    const tail = result.tracks.slice(-6);
    expect(mean(tail)).toBeLessThan(mean(result.tracks) - 0.15);
    expect(result.tracks.slice(0, 5).every((t) => energyOf(t) > 0.4)).toBe(
      true,
    );
    expect(result.draft.flow).toBe('calm_end');
    expect(result.reply).toContain('Zum Ende hin wird es jetzt ruhiger.');
  });

  it('steigert sich oder legt den Höhepunkt in die Mitte', async () => {
    const rising = await refine(mixed, { changes: ['strong_end'] });
    expect(mean(rising.tracks.slice(0, 5))).toBeLessThan(
      mean(rising.tracks.slice(-5)) - 0.3,
    );
    const peak = await refine(mixed, { changes: ['peak_middle'] });
    const middle = mean(peak.tracks.slice(10, 15));
    expect(middle).toBeGreaterThan(mean(peak.tracks.slice(0, 5)) + 0.2);
    expect(middle).toBeGreaterThan(mean(peak.tracks.slice(-5)) + 0.2);
  });

  it('hält sich an Länge und Spielzeit', async () => {
    expect((await refine(mixed, { songs: 15 })).tracks).toHaveLength(15);
    // 200 Sekunden je Titel: 36 Titel für zwei Stunden.
    expect((await refine(mixed, { minutes: 120 })).tracks).toHaveLength(36);
    const shorter = await refine(mixed, { changes: ['shorter'] });
    expect(shorter.tracks).toHaveLength(18);
    expect(shorter.addedIds).toEqual([]);
    expect(shorter.reply).toContain('Kürzer: jetzt 18 Titel.');
    const longer = await refine(mixed, { changes: ['longer'] });
    expect(longer.tracks).toHaveLength(35);
    expect(longer.removedIds).toEqual([]);
  });

  it('nimmt bei Jahren nur, was hineingehört', async () => {
    const result = await refine(mixed, { yearFrom: 1980, yearTo: 1989 });
    for (const track of result.tracks) {
      const year = traitsOf(track)?.year ?? 0;
      expect(year).toBeGreaterThanOrEqual(1980);
      expect(year).toBeLessThanOrEqual(1989);
    }
    expect(result.reply).toContain('von 1980 bis 1989');
  });

  it('tauscht einen einzelnen Titel und fängt mit einem anderen an', async () => {
    const third = mixed[2]?.id ?? '';
    const swapped = await refine(mixed, {}, { drop: new Set([third]) });
    expect(swapped.tracks).toHaveLength(25);
    expect(swapped.removedIds).toEqual([third]);
    expect(swapped.addedIds).toHaveLength(1);
    expect(swapped.reply).toContain('„Rock Song 2“ ist raus.');
    const eighth = mixed[7]?.id ?? '';
    const started = await refine(mixed, {}, { startId: eighth });
    expect(started.tracks[0]?.id).toBe(eighth);
    expect(started.addedIds).toEqual([]);
  });

  it('mischt neu und macht auf Wunsch alles anders', async () => {
    const shuffled = await refine(mixed, { changes: ['shuffle'] });
    expect(new Set(shuffled.tracks)).toEqual(new Set(mixed));
    expect(shuffled.tracks).not.toEqual(mixed);
    const other = await refine(mixed, { changes: ['start_over'] });
    expect(other.addedIds).toHaveLength(25);
    expect(other.reply).toContain('Dann noch einmal ganz anders.');
  });

  it('verspricht nichts, was die Mediathek nicht hergibt', async () => {
    const all = library.filter((track) => has(track, 'Ambient'));
    const same = await refine(all, { more: ['Ambient'], isOnly: true });
    expect(same.addedIds).toEqual([]);
    expect(same.reply).toContain('Deshalb bleibt sie, wie sie ist.');
    const silent = await refine(
      mixed,
      { changes: ['calm_end'] },
      {
        readTraits: (ids) =>
          new Map(
            ids.map((id) => [
              id,
              { genres: [], artistKeys: [], year: null, sound: {} },
            ]),
          ),
      },
    );
    expect(silent.reply).toContain('erst anhören');
    expect(silent.tracks.map(({ id }) => id)).toEqual(
      mixed.map(({ id }) => id),
    );
  });

  it('lässt die KI Neues prüfen', async () => {
    const seen: string[] = [];
    const result = await refine(
      mixed,
      { without: ['Metal'] },
      {
        review: async (candidates) => {
          seen.push(...candidates.map(({ id }) => id));
          return candidates.filter((track) => !has(track, 'Rock'));
        },
      },
    );
    expect(seen.length).toBeGreaterThan(0);
    const added = result.tracks.filter(({ id }) =>
      result.addedIds.includes(id),
    );
    expect(added.some((track) => has(track, 'Rock'))).toBe(false);
  });
});
