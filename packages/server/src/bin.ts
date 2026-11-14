import fs from 'node:fs';
import path from 'node:path';
import { parseEnvConfig } from '@sonora/core';
import { createDatabase, createRepositories, runMigrations } from '@sonora/db';
import {
  BackgroundAnalysisManager,
  BackgroundScanManager,
} from '@sonora/scanner';
import { buildServer } from './app.js';
import {
  discoverAudioMountCandidates,
  LibrarySyncService,
} from './library-sync.js';

async function main(): Promise<void> {
  const config = parseEnvConfig(process.env);
  const db = createDatabase(config.DATABASE_PATH);
  const appliedMigrations = runMigrations(db);
  const repos = createRepositories(db);
  const abortedScanRuns = repos.scanRuns.markRunningAsAborted(
    'Interrupted by previous server shutdown',
  );
  const scanManager = new BackgroundScanManager(repos, config.COVER_CACHE_DIR);
  const analysisManager = new BackgroundAnalysisManager(repos, {
    enabled: config.AUDIO_ANALYSIS_ENABLED,
    throttleMs: config.AUDIO_ANALYSIS_THROTTLE_MS,
    essentiaBinaryPath: config.ESSENTIA_BINARY_PATH,
  });

  const librarySync = new LibrarySyncService({
    config,
    repos,
    scanManager,
    analysisManager,
  });

  const app = await buildServer({
    config,
    db,
    scanManager,
    analysisManager,
    librarySync,
  });

  if (appliedMigrations.length > 0) {
    app.log.info(
      { appliedMigrations },
      'Applied pending SQLite database migrations',
    );
  }
  if (abortedScanRuns > 0) {
    app.log.warn(
      { abortedScanRuns },
      'Marked stale running scanner jobs from previous process as failed',
    );
  }

  // Ensure MEDIA_ROOT exists when writable and purge any legacy demo-studio-library sample data
  const absMediaRoot = path.resolve(config.MEDIA_ROOT);
  if (!fs.existsSync(absMediaRoot)) {
    try {
      fs.mkdirSync(absMediaRoot, { recursive: true });
    } catch (err) {
      app.log.warn(
        { mediaRoot: absMediaRoot, err },
        'Could not create MEDIA_ROOT directory (continuing with read-only mount check)',
      );
    }
  }
  const legacyDemoDir = path.resolve(absMediaRoot, 'demo-studio-library');
  for (const lib of repos.libraries.listLibraries()) {
    if (
      lib.name === 'Studio Reference Library (CC0)' ||
      lib.rootPath.endsWith('demo-studio-library')
    ) {
      repos.libraries.deleteLibrary(lib.id);
      app.log.info(
        { libraryId: lib.id, name: lib.name },
        'Removed legacy sample demo library from database',
      );
    }
  }
  if (fs.existsSync(legacyDemoDir)) {
    try {
      fs.rmSync(legacyDemoDir, { recursive: true, force: true });
      app.log.info(
        { legacyDemoDir },
        'Removed legacy demo-studio-library directory',
      );
    } catch (err) {
      app.log.warn(
        { legacyDemoDir, err },
        'Could not remove legacy demo-studio-library directory (read-only mount?)',
      );
    }
  }

  let shuttingDown = false;
  let startedBackgroundScan = false;
  // Auto-provision primary or mounted audio volume when setup is complete and libraries are still empty
  if (
    config.AUTO_CREATE_DEFAULT_LIBRARY &&
    repos.users.countAdmins() > 0 &&
    repos.libraries.listLibraries().length === 0
  ) {
    const candidates = discoverAudioMountCandidates(config, []);
    const unreadable = candidates.filter((c) => c.exists && !c.readable);
    for (const bad of unreadable) {
      app.log.warn(
        { path: bad.path, errorCode: bad.errorCode },
        'Detected mounted media volume that is not readable by the Sonora process user (check PUID/PGID or folder permissions)',
      );
    }

    const bestCandidate =
      candidates.find(
        (c) => c.id === 'media_root' && c.readable && c.audioFileCount > 0,
      ) ?? candidates.find((c) => c.readable && c.audioFileCount > 0);

    if (bestCandidate) {
      const library = repos.libraries.createLibrary({
        name:
          bestCandidate.source === 'media_root'
            ? 'Hauptmediathek'
            : bestCandidate.label,
        rootPath: bestCandidate.path,
        isEnabled: true,
      });
      librarySync.refresh();
      app.log.info(
        {
          libraryId: library.id,
          rootPath: bestCandidate.path,
          detectedAudioCount: bestCandidate.audioFileCount,
        },
        'Auto-registered mounted audio volume and starting initial background scan',
      );
      startedBackgroundScan = true;
      void scanManager.triggerScan(library.id).finally(() => {
        if (
          !shuttingDown &&
          analysisManager.isEnabled() &&
          repos.audioFeatures.getCounts().pendingTracks > 0
        ) {
          void analysisManager.start().catch((err: unknown) => {
            app.log.warn({ err }, 'Post-scan background audio analysis failed');
          });
        }
      });
    }
  }

  const closeGracefully = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down server');

    const forceTimer = setTimeout(() => {
      app.log.error('Forced exit after graceful shutdown timeout');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    let exitCode = 0;
    try {
      librarySync.close();
      await app.close();
    } catch (err) {
      exitCode = 1;
      app.log.error({ err }, 'Error during graceful shutdown');
    } finally {
      try {
        db.close();
      } catch (dbErr) {
        exitCode = 1;
        app.log.error({ err: dbErr }, 'Error closing database during shutdown');
      }
      clearTimeout(forceTimer);
    }
    process.exit(exitCode);
  };

  process.on('SIGINT', () => {
    void closeGracefully('SIGINT');
  });
  process.on('SIGTERM', () => {
    void closeGracefully('SIGTERM');
  });

  await app.listen({
    host: config.HOST,
    port: config.PORT,
  });

  librarySync.start();

  if (
    !startedBackgroundScan &&
    analysisManager.isEnabled() &&
    repos.audioFeatures.getCounts().pendingTracks > 0
  ) {
    void analysisManager.start().catch((err: unknown) => {
      app.log.warn({ err }, 'Startup background audio analysis failed');
    });
  }
}

main().catch((err: unknown) => {
  process.stderr.write(
    `Fatal startup error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
