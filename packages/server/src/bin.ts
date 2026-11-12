import fs from 'node:fs';
import path from 'node:path';
import { parseEnvConfig } from '@sonora/core';
import { createDatabase, createRepositories, runMigrations } from '@sonora/db';
import {
  BackgroundAnalysisManager,
  BackgroundScanManager,
} from '@sonora/scanner';
import { countAudioFilesRecursive } from './api-v1/admin-routes.js';
import { buildServer } from './app.js';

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

  const app = await buildServer({
    config,
    db,
    scanManager,
    analysisManager,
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

  let startedBackgroundScan = false;
  // Auto-provision MEDIA_ROOT (/music) when setup is complete and audio files are present
  if (
    repos.users.countAdmins() > 0 &&
    repos.libraries.listLibraries().length === 0 &&
    fs.existsSync(absMediaRoot)
  ) {
    const realMediaRoot = fs.realpathSync(absMediaRoot);
    const detectedAudioCount = countAudioFilesRecursive(realMediaRoot);
    if (detectedAudioCount > 0) {
      const library = repos.libraries.createLibrary({
        name: 'Hauptmediathek',
        rootPath: realMediaRoot,
        isEnabled: true,
      });
      app.log.info(
        {
          libraryId: library.id,
          rootPath: realMediaRoot,
          detectedAudioCount,
        },
        'Auto-registered MEDIA_ROOT library and starting initial background scan',
      );
      startedBackgroundScan = true;
      void scanManager.triggerScan(library.id).finally(() => {
        if (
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

  let shuttingDown = false;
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

    try {
      await app.close();
      db.close();
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'Error during graceful shutdown');
      clearTimeout(forceTimer);
      process.exit(1);
    }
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
