import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_NAME,
  HealthResponseSchema,
  parseEnvConfig,
  ValidationError,
} from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import { buildServer } from '../app.js';

describe('@sonora/server HTTP integration', () => {
  let activeDb: SqliteDatabase | undefined;

  afterEach(() => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
  });

  it('GET /healthz returns 200 with { status: "ok", appName }', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/healthz',
    });

    expect(response.statusCode).toBe(200);
    const body = HealthResponseSchema.parse(response.json());
    expect(body).toEqual({
      status: 'ok',
      appName: DEFAULT_APP_NAME,
    });

    await app.close();
  });

  it('serves nested static assets instead of the SPA fallback', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const staticDir = mkdtempSync(join(tmpdir(), 'sonora-static-'));
    const assetsDir = join(staticDir, 'assets');
    mkdirSync(assetsDir);
    writeFileSync(join(staticDir, 'index.html'), '<div>Sonora</div>');
    writeFileSync(join(assetsDir, 'app.js'), 'export const ready = true;');

    const app = await buildServer({ config, db: activeDb, staticDir });
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/assets/app.js',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('javascript');
      expect(response.body).toBe('export const ready = true;');
    } finally {
      await app.close();
      rmSync(staticDir, { recursive: true, force: true });
    }
  });

  it('reflects configured APP_NAME from single config source on GET /healthz', async () => {
    const config = parseEnvConfig({
      APP_NAME: 'MySelfHostedAudio',
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/healthz',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'ok',
      appName: 'MySelfHostedAudio',
    });

    await app.close();
  });

  it('maps typed SonoraError instances via central Fastify error handler', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
    });

    app.get('/api/test-validation-error', async () => {
      throw new ValidationError('Invalid parameter');
    });

    const errRes = await app.inject({
      method: 'GET',
      url: '/api/test-validation-error',
    });

    expect(errRes.statusCode).toBe(400);
    expect(errRes.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid parameter',
      },
    });

    const notFoundRes = await app.inject({
      method: 'GET',
      url: '/api/unknown-route',
    });

    expect(notFoundRes.statusCode).toBe(404);
    expect(notFoundRes.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET:/api/unknown-route not found',
      },
    });

    await app.close();
  });
});
