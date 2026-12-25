import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import { scanAudiobookFolder } from '../audiobooks.js';
import {
  createSyntheticPngBuffer,
  type SyntheticAudioFixtureOptions,
  writeSyntheticAudioFile,
} from '../fixtures.js';
import { streamLibraryAudioFiles } from '../scanner.js';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('audiobook folder', () => {
  let root: string;
  let covers: string;
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let userId: string;

  beforeEach(() => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-books-'));
    root = path.join(base, 'books');
    covers = path.join(base, 'covers');
    fs.mkdirSync(root);
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    userId = repos.users.createUser({
      username: 'lena',
      passwordHash: 'x',
      roleName: 'user',
    }).id;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(path.dirname(root), { recursive: true, force: true });
  });

  const write = (name: string, options: SyntheticAudioFixtureOptions = {}) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeSyntheticAudioFile(file, {
      durationMs: 1000,
      sampleRateHz: 8000,
      ...options,
    });
  };
  const scan = () =>
    scanAudiobookFolder(repos, root, { coverCacheDir: covers });
  const shelf = () => repos.audiobooks.listShelf(userId);
  const open = (title: string) => {
    const book = shelf().find((entry) => entry.title === title);
    if (!book) throw new Error(`${title} fehlt: ${JSON.stringify(shelf())}`);
    return repos.audiobooks.getForUser(book.id, userId);
  };

  it('turns a folder with CDs into one book in the right order', async () => {
    write('Michael Ende/Momo/CD 2/01.wav', { title: 'Zwei Eins' });
    write('Michael Ende/Momo/CD 1/10.wav', { title: 'Eins Zehn' });
    write('Michael Ende/Momo/CD 1/9.wav', { title: 'Eins Neun' });
    fs.writeFileSync(
      path.join(root, 'Michael Ende/Momo/cover.png'),
      createSyntheticPngBuffer(),
    );

    expect(await scan()).toEqual({
      isReadable: true,
      added: 1,
      updated: 0,
      removed: 0,
    });
    const book = open('Momo');
    expect(book).toMatchObject({
      author: 'Michael Ende',
      hasCover: true,
      isOnShelf: true,
      durationSec: 3,
      chapterCount: 3,
    });
    expect(book.chapters).toEqual([
      { title: 'Eins Neun', startSec: 0 },
      { title: 'Eins Zehn', startSec: 1 },
      { title: 'Zwei Eins', startSec: 2 },
    ]);
    expect(book.parts[2]).toEqual({ index: 2, startSec: 2, durationSec: 1 });
    expect(repos.audiobooks.getPart(book.id, 0).location).toBe(
      'Michael Ende/Momo/CD 1/9.wav',
    );
  });

  it('trusts the tags over the names', async () => {
    const tags = {
      album: 'Der Sandmann (CD 1)',
      albumArtist: 'E. T. A. Hoffmann',
      composer: 'Rosa Klar',
      year: 1816,
    };
    write('xyz/b.wav', { ...tags, trackNumber: 1, title: 'Der Sandmann' });
    write('xyz/a.wav', { ...tags, trackNumber: 2, title: 'Der Sandmann' });

    await scan();
    expect(open('Der Sandmann')).toMatchObject({
      author: 'E. T. A. Hoffmann',
      narrator: 'Rosa Klar',
      year: 1816,
      chapters: [
        { title: 'Kapitel 1', startSec: 0 },
        { title: 'Kapitel 2', startSec: 1 },
      ],
    });
  });

  it('keeps single files in the root apart unless the album joins them', async () => {
    write('Franz Kafka - Die Verwandlung.wav');
    write('teil-a.wav', { album: 'Faust', trackNumber: 1 });
    write('teil-b.wav', { album: 'Faust', trackNumber: 2 });
    await scan();
    expect(shelf().map(({ title }) => title)).toEqual([
      'Faust',
      'Die Verwandlung',
    ]);
    expect(open('Die Verwandlung')).toMatchObject({
      author: 'Franz Kafka',
      chapterCount: 0,
    });
    expect(open('Faust').parts).toHaveLength(2);
  });

  it('remembers the place when a book moves, leaves or comes back', async () => {
    write('Alt/Momo/1.wav');
    write('Bleibt/1.wav');
    await scan();
    const { id } = open('Momo');
    repos.audiobooks.saveProgress(id, userId, 0.5, false);
    expect(await scan()).toMatchObject({ added: 0, updated: 0, removed: 0 });

    // Umbenannt, der Autor steht nur im Ordnernamen.
    fs.mkdirSync(path.join(root, 'Regal/Alt'), { recursive: true });
    fs.renameSync(
      path.join(root, 'Alt/Momo'),
      path.join(root, 'Regal/Alt/Momo'),
    );
    expect(await scan()).toMatchObject({ added: 0, updated: 1, removed: 0 });
    expect(open('Momo')).toMatchObject({ id, progress: { positionSec: 0.5 } });

    const parked = path.join(path.dirname(root), 'parked');
    fs.renameSync(path.join(root, 'Regal'), parked);
    expect(await scan()).toMatchObject({ removed: 1 });
    expect(shelf()).toHaveLength(1);
    expect(repos.audiobooks.listBegun(userId, 9)).toEqual([]);

    fs.renameSync(parked, path.join(root, 'Regal'));
    expect(await scan()).toMatchObject({ added: 1, updated: 0 });
    expect(open('Momo').id).toBe(id);
  });

  it('changes nothing while the folder cannot be read', async () => {
    write('Momo/1.wav');
    await scan();
    fs.renameSync(root, `${root}-weg`);
    expect(await scan()).toMatchObject({ isReadable: false, removed: 0 });
    expect(shelf()).toHaveLength(1);
  });

  it('survives broken and empty files', async () => {
    write('Momo/1.wav');
    fs.writeFileSync(path.join(root, 'Momo/2.mp3'), 'kein Ton');
    fs.writeFileSync(path.join(root, 'Momo/3.mp3'), '');
    await scan();
    expect(open('Momo').parts).toHaveLength(1);
  });

  it.skipIf(!hasFfmpeg)('reads the chapters inside an m4b', async () => {
    const meta = path.join(root, 'meta.txt');
    fs.writeFileSync(
      meta,
      `;FFMETADATA1
title=Die Zeitmaschine
album=Die Zeitmaschine
artist=H. G. Wells
composer=Rosa Klar
comment=Eine Reise.
[CHAPTER]
TIMEBASE=1/1000
START=0
END=2000
title=Der Erfinder
[CHAPTER]
TIMEBASE=1/1000
START=2000
END=4000
title=Die Reise
`,
    );
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=4', '-i', meta],
      ...['-map_metadata', '1', '-c:a', 'aac', '-f', 'mp4'],
      path.join(root, 'zeit.m4b'),
    ]);
    fs.rmSync(meta);
    write('Andere/x.wav');
    fs.copyFileSync(
      path.join(root, 'zeit.m4b'),
      path.join(root, 'Andere/y.m4b'),
    );
    fs.rmSync(path.join(root, 'Andere/x.wav'));

    await scan();
    expect(shelf()).toHaveLength(2);
    expect(open('Die Zeitmaschine')).toMatchObject({
      author: 'H. G. Wells',
      narrator: 'Rosa Klar',
      description: 'Eine Reise.',
      chapters: [
        { title: 'Der Erfinder', startSec: 0 },
        { title: 'Die Reise', startSec: 2 },
      ],
    });
  });

  it('keeps the audiobook folder out of the music', async () => {
    write('Album/lied.wav');
    write('Hörbücher/Momo/1.wav');
    const list = async (excluded: string[]) => {
      const files: string[] = [];
      for await (const batch of streamLibraryAudioFiles(root, {
        excludedDirectories: excluded,
      })) {
        files.push(...batch.map(({ relativePath }) => relativePath));
      }
      return files;
    };
    const books = path.join(root, 'Hörbücher');
    expect(await list([])).toHaveLength(2);
    expect(await list([books, '/gibt/es/nicht'])).toEqual(['Album/lied.wav']);
    // Wer nur diesen Ordner hat, verliert nicht alles.
    expect(await list([root])).toHaveLength(2);
  });
});
