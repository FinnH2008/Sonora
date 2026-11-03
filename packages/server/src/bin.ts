import { parseEnvConfig } from '@sonora/core';
import { createDatabase, runMigrations } from '@sonora/db';
import { buildServer } from './app.js';

async function main(): Promise<void> {
  const config = parseEnvConfig(process.env);
  const db = createDatabase(config.DATABASE_PATH);
  const appliedMigrations = runMigrations(db);

  const app = await buildServer({ config, db });

  if (appliedMigrations.length > 0) {
    app.log.info(
      { appliedMigrations },
      'Applied pending SQLite database migrations',
    );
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
