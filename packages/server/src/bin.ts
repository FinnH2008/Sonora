import fs from 'node:fs';
import path from 'node:path';
import { parseEnvConfig } from '@sonora/core';
import { createDatabase, createRepositories, runMigrations } from '@sonora/db';
import { BackgroundScanManager } from '@sonora/scanner';
import { countAudioFilesRecursive } from './api-v1/admin-routes.js';
import { buildServer } from './app.js';

async function main(): Promise<void> {
  const config = parseEnvConfig(process.env);
  const db = createDatabase(config.DATABASE_PATH);
  const appliedMigrations = runMigrations(db);
  const repos = createRepositories(db);
  const scanManager = new BackgroundScanManager(repos, config.COVER_CACHE_DIR);

  const app = await buildServer({ config, db, scanManager });

  if (appliedMigrations.length > 0) {
    app.log.info(
      { appliedMigrations },
      'Applied pending SQLite database migrations',
    );
  }

  // Ensure MEDIA_ROOT exists and purge any legacy demo-studio-library sample data
  const absMediaRoot = path.resolve(config.MEDIA_ROOT);
  fs.mkdirSync(absMediaRoot, { recursive: true });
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
    fs.rmSync(legacyDemoDir, { recursive: true, force: true });
    app.log.info(
      { legacyDemoDir },
      'Removed legacy demo-studio-library directory',
    );
  }

  // Auto-provision MEDIA_ROOT (/music) when setup is complete and audio files are present
  if (
    repos.users.countAdmins() > 0 &&
    repos.libraries.listLibraries().length === 0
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
      void scanManager.triggerScan(library.id);
    }
  }

  const closeGracefully = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Shutting down server');
    await app.close();
    db.close();
    process.exit(0);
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
}

main().catch((err: unknown) => {
  process.stderr.write(
    `Fatal startup error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});
