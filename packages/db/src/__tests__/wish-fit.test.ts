import { AiRankedLibraryQuerySchema, ANALYSIS_VERSION } from '@sonora/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '../index.js';

type Sound = [energy: number, acousticness: number];
type Row = [title: string, artist: string, genres: string[], sound?: Sound];

const FOLK: Sound = [0.2, 0.85];
const METAL: Sound = [0.85, 0.1];

describe('Musik passend zum Wunsch', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let libraryId: string;

  beforeEach(() => {
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: '/music',
    }).id;
  });
  afterEach(() => {
    db.close();
  });

  function addTracks(rows: Row[], version = ANALYSIS_VERSION): string[] {
    const { tracks } = repos.catalog.ingestSkeletonTracksBatch(
      rows.map(([title, artistName], index) => ({
        libraryId,
        filePath: `/music/${String(index)}.flac`,
        fileSizeBytes: 10,
        fileMtimeMs: 1,
        fileHashSha256: `hash-${String(index)}`,
        codec: 'flac' as const,
        container: 'FLAC',
        title,
        artistName,
        albumTitle: `Album von ${artistName}`,
        trackNumber: index + 1,
        discNumber: 1,
        releaseYear: null,
      })),
    );
    return tracks.map((track, index) => {
      const [, , genres = [], sound] = rows[index] ?? [];
      repos.catalog.setTrackGenres(track.id, genres);
      if (sound) {
        repos.audioFeatures.upsertFeatures({
          trackId: track.id,
          fileHashSha256: track.id,
          status: 'completed',
          energy: sound[0],
          acousticness: sound[1],
          embedding: [0.6, 0.8],
          mix: {
            introSec: 0,
            outroLeadSec: 0,
            endLeadSec: 0,
            firstBeatSec: null,
            tailBeatLeadSec: null,
          },
          mixVersion: version,
        });
      }
      return track.id;
    });
  }
  const find = (query: Record<string, unknown>) =>
    repos.aiPlaylists
      .evaluateRankedQuery(
        'x',
        AiRankedLibraryQuerySchema.parse({ sortBy: 'mixed', ...query }),
        'seed',
      )
      .map((track) => track.title);

  /** „Etwas Warmes und Akustisches zum Kochen“ */
  const COOKING = {
    genres: ['Acoustic', 'Film Scores', 'Indie'],
    targetEnergy: 0.15,
    targetAcousticness: 0.85,
  };

  it('nimmt zu ruhigen Wünschen keinen Metal, auch nicht bei falschem Genre', () => {
    addTracks([
      ['Kaminlied', 'Sängerin', ['Acoustic'], FOLK],
      ['Alone', 'Laute Band', ['Acoustic', 'Indie', 'Film Scores'], METAL],
      // Noch nicht gemessen, aber der Künstler macht sonst Metal.
      ['Ungemessen', 'Laute Band', ['Acoustic']],
      ['Drop', 'Laute Band', ['Metalcore']],
      ['Riff', 'Laute Band', ['Metalcore']],
      ['Wall', 'Laute Band', ['Metalcore']],
      ['Neu dabei', 'Unbekannt', ['Indie']],
    ]);
    expect(find(COOKING)).toEqual(['Kaminlied', 'Neu dabei']);
  });

  it('lässt die leise Ballade einer lauten Band durch', () => {
    addTracks([
      ['Ballade', 'Laute Band', ['Metal', 'Acoustic'], FOLK],
      ['Drop', 'Laute Band', ['Metal'], METAL],
    ]);
    expect(find(COOKING)).toEqual(['Ballade']);
  });

  it('nimmt lieber gar nichts als etwas Unpassendes', () => {
    addTracks([['Drop', 'Laute Band', ['Indie'], METAL]]);
    expect(find(COOKING)).toEqual([]);
  });

  it('gibt, was beim Namen genannt ist', () => {
    addTracks([
      ['Drop', 'Laute Band', ['Metal'], METAL],
      ['Kaminlied', 'Sängerin', ['Acoustic'], FOLK],
    ]);
    expect(find({ ...COOKING, artistNames: ['Laute Band'] })).toContain('Drop');
    // „Ruhiger Metal“: Dann zählt nur noch der Klang.
    expect(find({ ...COOKING, genres: ['Metal'] })).not.toContain('Drop');
  });

  it('stellt guten Klang vor viele passende Genres', () => {
    addTracks([
      ['Halb', 'A', ['Acoustic', 'Indie', 'Film Scores'], [0.5, 0.5]],
      ['Ganz', 'B', ['Indie'], FOLK],
    ]);
    expect(find(COOKING)).toEqual(['Ganz', 'Halb']);
  });

  it('traut Werten einer älteren Messung nicht', () => {
    addTracks(
      [
        ['Kaminlied', 'Sängerin', ['Acoustic'], METAL],
        ['Drop', 'Laute Band', ['Metal'], FOLK],
      ],
      ANALYSIS_VERSION - 1,
    );
    expect(find(COOKING)).toEqual(['Kaminlied']);
  });

  it('nennt der KI bis zu drei Genres und das Jahr', () => {
    const [id = ''] = addTracks([
      ['Lied', 'A', ['Indie', 'Folk', 'Pop', 'Rock']],
    ]);
    expect(repos.aiPlaylists.getCandidateHints([id]).get(id)).toEqual({
      genres: 'Folk, Indie, Pop',
      year: null,
    });
  });
});
