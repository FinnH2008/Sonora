import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDatabase,
  createRepositories,
  DEFAULT_MIGRATIONS_DIR,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '../index.js';

const CLIENT = 'Sonora Web PWA';

describe('Hörverlauf: einmal gehört ist ein Eintrag', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let userId: string;
  let songA: string;
  let songB: string;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00.000Z') });
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    userId = repos.users.createUser({
      username: 'mia',
      passwordHash: 'hash',
      roleName: 'user',
    }).id;
    const libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: '/music',
    }).id;
    const { tracks } = repos.catalog.ingestSkeletonTracksBatch(
      ['A', 'B'].map((title, index) => ({
        libraryId,
        filePath: `/music/${title}.flac`,
        fileSizeBytes: 10,
        fileMtimeMs: 1,
        fileHashSha256: `hash-${title}`,
        codec: 'flac' as const,
        container: 'FLAC',
        title,
        artistName: 'Band',
        albumTitle: 'Album',
        trackNumber: index + 1,
        discNumber: 1,
        releaseYear: null,
      })),
    );
    songA = tracks[0]?.id ?? '';
    songB = tracks[1]?.id ?? '';
  });
  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  const report = (
    trackId: string,
    completed: boolean,
    positionMs: number,
    clientName = CLIENT,
  ) =>
    repos.playHistory.recordPlay({
      userId,
      trackId,
      completed,
      positionMs,
      clientName,
    });
  const history = () =>
    repos.playHistory
      .listForUser(userId)
      .map((entry) => [entry.trackId, entry.completed, entry.positionMs]);

  it('macht aus „läuft“ und „zu Ende“ einen Eintrag', () => {
    const first = report(songA, false, 30_000);
    vi.advanceTimersByTime(150_000);
    const last = report(songA, true, 180_000);
    expect(last).toMatchObject({
      id: first.id,
      completed: true,
      positionMs: 180_000,
      playedAt: first.playedAt,
    });
    expect(history()).toEqual([[songA, true, 180_000]]);
  });

  it('zählt denselben Titel beim zweiten Hören wieder', () => {
    report(songA, true, 180_000);
    vi.advanceTimersByTime(180_000);
    report(songA, true, 180_000);
    expect(history()).toHaveLength(2);
  });

  it('trennt andere Titel, andere Geräte und den nächsten Tag', () => {
    report(songA, false, 30_000);
    vi.advanceTimersByTime(1000);
    report(songB, false, 30_000);
    vi.advanceTimersByTime(1000);
    report(songB, false, 30_000, 'Symfonium');
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    report(songB, true, 180_000, 'Symfonium');
    expect(history()).toHaveLength(4);
  });

  it('räumt alte Mehrfacheinträge beiseite, ohne sie wegzuwerfen', () => {
    const insert = db.prepare(
      `INSERT INTO play_history (id, user_id, track_id, played_at, completed, position_ms, client_name)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const rows: [id: string, track: string, completed: 0 | 1][] = [
      ['a-start', songA, 0],
      ['a-ende', songA, 1],
      ['a-nochmal', songA, 1],
      ['b-start', songB, 0],
      ['b-geoeffnet-1', songB, 0],
      ['b-geoeffnet-2', songB, 0],
      ['a-spaeter', songA, 0],
      ['a-geoeffnet', songA, 0],
      ['a-spaeter-ende', songA, 1],
    ];
    rows.forEach(([id, track, completed], index) => {
      insert.run(
        id,
        userId,
        track,
        `2026-12-2${String(Math.floor(index / 3))}T1${String(index)}:00:00.000Z`,
        completed,
        completed ? 180_000 : 30_000,
        CLIENT,
      );
    });
    insert.run(
      'fremd',
      userId,
      songB,
      '2026-12-20T10:30:00.000Z',
      1,
      180_000,
      null,
    );

    db.exec(
      fs.readFileSync(
        path.join(DEFAULT_MIGRATIONS_DIR, '023_one_row_per_play.sql'),
        'utf8',
      ),
    );

    const ids = (table: string) =>
      db
        .prepare<[], { id: string }>(`SELECT id FROM ${table} ORDER BY id`)
        .all()
        .map((row) => row.id);
    expect(ids('play_history')).toEqual([
      'a-ende',
      'a-nochmal',
      'a-spaeter-ende',
      'b-start',
      'fremd',
    ]);
    expect(ids('play_history_repeats')).toEqual([
      'a-geoeffnet',
      'a-spaeter',
      'a-start',
      'b-geoeffnet-1',
      'b-geoeffnet-2',
    ]);
  });
});
