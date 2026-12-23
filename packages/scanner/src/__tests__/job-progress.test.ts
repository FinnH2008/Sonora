import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { JobProgress } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BackgroundAnalysisManager,
  BackgroundEnrichmentManager,
  scanLibrary,
  type ScanProgressSnapshot,
  writeSyntheticAudioFile,
} from '../index.js';

const COUNT = 30;

describe('Fortschritt der Hintergrundarbeiten', () => {
  let dir = '';
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let libraryId = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-progress-'));
    for (let i = 1; i <= COUNT; i += 1) {
      writeSyntheticAudioFile(
        path.join(dir, 'music', `Album ${String(i % 3)}`, `${String(i)}.wav`),
        {
          title: `Titel ${String(i)}`,
          artists: ['Testband'],
          albumArtist: 'Testband',
          album: `Album ${String(i % 3)}`,
          trackNumber: i,
          discNumber: 1,
          year: 2024,
          genres: ['Pop'],
          durationMs: 200,
        },
      );
    }
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    libraryId = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: path.join(dir, 'music'),
    }).id;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function scan(): Promise<ScanProgressSnapshot[]> {
    const seen: ScanProgressSnapshot[] = [];
    await scanLibrary(repos, libraryId, {
      coverCacheDir: path.join(dir, 'covers'),
      enrichInline: false,
      onProgress: (snapshot) => seen.push(snapshot),
    });
    return seen;
  }

  /** Fragt den Stand ab, bis die Arbeit fertig ist. */
  async function watch(
    read: () => JobProgress | null | undefined,
    work: Promise<unknown>,
  ): Promise<JobProgress[]> {
    const seen: JobProgress[] = [];
    let isDone = false;
    const finished = work.finally(() => {
      isDone = true;
    });
    while (!isDone) {
      const progress = read();
      if (progress) seen.push(progress);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await finished;
    return seen;
  }

  function expectSteady(seen: JobProgress[], total: number): void {
    expect(seen.length).toBeGreaterThan(2);
    expect(seen[0]?.done).toBeLessThan(total);
    for (const [index, item] of seen.entries()) {
      expect(item.total).toBe(total);
      expect(item.done).toBeLessThanOrEqual(total);
      expect(item.done).toBeGreaterThanOrEqual(seen[index - 1]?.done ?? 0);
    }
    expect(new Set(seen.map((item) => item.done)).size).toBeGreaterThan(2);
  }

  it('kennt beim zweiten Einlesen die erwartete Menge von Anfang an', async () => {
    const first = await scan();
    expect(first[0]?.totalFilesExpected).toBeNull();
    expect(first.at(-1)?.totalFilesExpected).toBe(COUNT);
    const second = await scan();
    expect(second[0]).toMatchObject({
      filesScanned: 0,
      totalFilesExpected: COUNT,
    });
  });

  it('zählt Angaben und Klanganalyse gleichmäßig hoch', async () => {
    await scan();
    const enrichment = new BackgroundEnrichmentManager({
      db,
      coverCacheDir: path.join(dir, 'covers'),
      concurrency: 2,
    });
    expect(enrichment.getStatus().progress).toBeNull();
    enrichment.start(libraryId, { localOnly: true, purpose: 'tags' });
    const tags = await watch(
      () => enrichment.getStatus().progress,
      enrichment.waitForIdle(),
    );
    expectSteady(tags, COUNT);
    expect(tags[0]?.kind).toBe('tags');
    expect(enrichment.getStatus().progress).toBeNull();
    await enrichment.close();
  });

  it('zählt auch Titel mit, die sich nicht auswerten lassen', async () => {
    await scan();
    const enrichment = new BackgroundEnrichmentManager({
      db,
      coverCacheDir: path.join(dir, 'covers'),
    });
    enrichment.start(libraryId, { localOnly: true });
    await enrichment.waitForIdle();
    await enrichment.close();
    // Zeigt ein Titel aus dem Ordner heraus, blieb die Analyse früher hängen.
    const outside = path.join(dir, 'fremd.wav');
    fs.renameSync(path.join(dir, 'music', 'Album 1', '1.wav'), outside);
    fs.symlinkSync(outside, path.join(dir, 'music', 'Album 1', '1.wav'));
    db.prepare(
      "UPDATE tracks SET metadata_status = 'discovered' WHERE file_path NOT LIKE 'Album 1/1%'",
    ).run();
    const open = repos.audioFeatures.countTracksNeedingAnalysis(1);
    expect(open).toBeLessThan(COUNT);

    const analysis = new BackgroundAnalysisManager(repos, { throttleMs: 0 });
    const seen = await watch(
      () => analysis.getStatus().progress,
      analysis.start(),
    );
    expect(seen.at(-1)?.total).toBe(open);
    expect(analysis.getStatus()).toMatchObject({
      progress: null,
      failedTracks: 1,
    });
    await analysis.shutdown();
  });
});
