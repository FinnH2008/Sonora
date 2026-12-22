import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '../index.js';

describe('party queue when tracks disappear from the library', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let hostUserId: string;
  let trackIds: string[];
  let sessionId: string;

  beforeEach(() => {
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    hostUserId = repos.users.createUser({
      username: 'gastgeber',
      passwordHash: 'hash',
      roleName: 'user',
    }).id;
    const libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: '/music',
    }).id;
    trackIds = ['Eins', 'Zwei', 'Drei', 'Vier'].map(
      (title) =>
        repos.catalog.ingestScannedTrack({
          mainArtists: [{ name: 'Studio Band' }],
          albumArtist: { name: 'Studio Band' },
          album: { title: 'Album', releaseYear: 2020 },
          genres: [],
          track: {
            libraryId,
            title,
            durationMs: 200_000,
            filePath: `/music/${title}.flac`,
            fileSizeBytes: 1,
            fileMtimeMs: 1,
            fileHashSha256: `hash-${title}`,
            codec: 'flac',
            container: 'flac',
          },
        }).id,
    );
    sessionId = repos.jams.createSession({
      name: 'Party',
      hostUserId,
      initialTrackIds: trackIds,
      isPlaying: true,
    }).id;
    control({ action: 'select_queue_index', index: 2, isPlaying: true });
  });

  afterEach(() => {
    db.close();
  });

  function control(
    action: Parameters<typeof repos.jams.applyControlAction>[0]['control'],
  ) {
    return repos.jams.applyControlAction({
      sessionId,
      actorUserId: hostUserId,
      control: action,
    });
  }

  function titles() {
    const session = repos.jams.getSessionById(sessionId);
    return {
      queue: session?.queueTracks.map((track) => track.title),
      ids: session?.queueTrackIds.length,
      index: session?.currentIndex,
      current: session?.currentTrack?.title ?? null,
    };
  }

  function remove(index: number) {
    repos.catalog.softDeleteTrack(trackIds[index] ?? '');
  }

  it('keeps pointing at the playing track when an earlier one is deleted', () => {
    remove(0);
    expect(titles()).toEqual({
      queue: ['Zwei', 'Drei', 'Vier'],
      ids: 3,
      index: 1,
      current: 'Drei',
    });
    expect(repos.jams.getSessionSyncSnapshot(sessionId)).toMatchObject({
      currentIndex: 1,
      currentTrackIsGone: false,
    });

    // Der Gast sieht „Vier“ an Stelle 2 und entfernt genau diesen Titel.
    control({ action: 'remove_queue_index', index: 2 });
    expect(titles().queue).toEqual(['Zwei', 'Drei']);
    expect(titles().current).toBe('Drei');
  });

  it('lets the following track take over when the playing one is deleted', () => {
    remove(2);
    expect(repos.jams.getSessionSyncSnapshot(sessionId)).toMatchObject({
      currentTrackIsGone: true,
    });
    const session = control({ action: 'next' });
    expect(session.isPlaying).toBe(true);
    expect(session.currentPositionMs).toBeLessThan(1000);
    expect(titles()).toMatchObject({ current: 'Vier', index: 2, ids: 3 });
  });

  it('falls silent when the last track is deleted while playing', () => {
    control({ action: 'select_queue_index', index: 3, isPlaying: true });
    remove(3);
    const session = control({ action: 'next' });
    expect(session.isPlaying).toBe(false);
    expect(session.currentTrackId).toBeNull();
    expect(titles()).toMatchObject({ index: 2, ids: 3 });
  });
});
