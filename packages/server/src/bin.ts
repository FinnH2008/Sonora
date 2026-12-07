import fs from 'node:fs';
import path from 'node:path';
import { parseEnvConfig } from '@sonora/core';
import { createDatabase, createRepositories, runMigrations } from '@sonora/db';
import {
  BackgroundAnalysisManager,
  BackgroundEnrichmentManager,
  BackgroundScanManager,
} from '@sonora/scanner';
import { triggerLibraryScanPipeline } from './api-v1/shared.js';
import { buildServer } from './app.js';
import {
  discoverAudioMountCandidatesAsync,
  LibrarySyncService,
} from './library-sync.js';
import { createWebhookDispatcher } from './webhooks.js';

async function main(): Promise<void> {
  const config = parseEnvConfig(process.env);
  const db = createDatabase(config.DATABASE_PATH);
  const appliedMigrations = runMigrations(db);
  const repos = createRepositories(db);
  const abortedScanRuns = repos.scanRuns.markRunningAsAborted(
    'Interrupted by previous server shutdown',
  );
  const webhookDispatcher = createWebhookDispatcher({ db });
  const analysisManager = new BackgroundAnalysisManager(repos, {
    enabled: config.AUDIO_ANALYSIS_ENABLED,
    throttleMs: config.AUDIO_ANALYSIS_THROTTLE_MS,
    essentiaBinaryPath: config.ESSENTIA_BINARY_PATH,
  });
  let appLogger: { warn: (obj: unknown, msg: string) => void } | null = null;
  const enrichmentManager = new BackgroundEnrichmentManager({
    db,
    coverCacheDir: config.COVER_CACHE_DIR,
    onLibraryEnriched: () => {
      if (
        analysisManager.isEnabled() &&
        repos.audioFeatures.getCounts().pendingTracks > 0
      ) {
        void analysisManager.start().catch((err: unknown) => {
          appLogger?.warn(
            { err },
            'Post-enrichment background audio analysis failed',
          );
        });
      }
    },
  });
  const scanManager = new BackgroundScanManager(repos, {
    coverCacheDir: config.COVER_CACHE_DIR,
    enrichmentManager,
    onScanCompleted: (run) => {
      webhookDispatcher.dispatch('scan.completed', { scanRun: run });
    },
  });

  const librarySync = new LibrarySyncService({
    config,
    repos,
    scanManager,
    enrichmentManager,
    analysisManager,
  });

  const app = await buildServer({
    config,
    db,
    scanManager,
    enrichmentManager,
    analysisManager,
    librarySync,
    webhookDispatcher,
  });
  appLogger = app.log;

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
    const candidates = await discoverAudioMountCandidatesAsync(config, []);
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
      void triggerLibraryScanPipeline({
        libraryId: library.id,
        repos,
        scanManager,
        enrichmentManager,
        analysisManager,
        isShuttingDown: () => shuttingDown,
        logger: app.log,
      }).catch((err: unknown) => {
        app.log.warn({ err }, 'Initial background scan failed');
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
      await Promise.allSettled([
        scanManager.shutdown(),
        analysisManager.shutdown(),
        enrichmentManager.close(),
        webhookDispatcher.close(),
      ]);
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

  if (!startedBackgroundScan) {
    const startPendingAnalysis = (): void => {
      if (
        !shuttingDown &&
        analysisManager.isEnabled() &&
        repos.audioFeatures.getCounts().pendingTracks > 0
      ) {
        void analysisManager.start().catch((err: unknown) => {
          app.log.warn({ err }, 'Startup background audio analysis failed');
        });
      }
    };
    if (enrichmentManager.getStatus().discoveredCount > 0) {
      enrichmentManager.start();
      void enrichmentManager
        .waitForIdle()
        .then(startPendingAnalysis)
        .catch((err: unknown) => {
          app.log.warn({ err }, 'Startup background enrichment wait failed');
        });
    } else {
      startPendingAnalysis();
    }
  }
}

main().catch((err: unknown) => {
  process.stderr.write(
    `Fatal startup error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
