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

  it('enforces FORCE_HTTPS redirects (exempting /healthz and /dlna/*) and compresses large JSON responses with gzip', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      TRUST_PROXY: 'true',
      FORCE_HTTPS: 'true',
      PUBLIC_BASE_URL: 'https://sonora.demo-tailnet.ts.net',
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'false',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
    });

    app.get('/api/test-large-json', async () => ({
      items: Array.from({ length: 120 }, (_, i) => ({
        id: `trk-${String(i)}`,
        title: `Audiospur Nummer ${String(i)} mit etwas längerem Titel für Kompression`,
      })),
    }));

    // 1. Plain HTTP redirects 308 to PUBLIC_BASE_URL
    const httpRes = await app.inject({
      method: 'GET',
      url: '/api/test-large-json?foo=1',
      headers: { host: '192.168.178.10:3000' },
    });
    expect(httpRes.statusCode).toBe(308);
    expect(httpRes.headers.location).toBe(
      'https://sonora.demo-tailnet.ts.net/api/test-large-json?foo=1',
    );

    // 2. /healthz stays accessible without redirect for Docker healthchecks
    const healthRes = await app.inject({
      method: 'GET',
      url: '/healthz',
    });
    expect(healthRes.statusCode).toBe(200);

    // 3. HTTPS (via Tailscale X-Forwarded-Proto: https) returns 200 + HSTS + gzip
    const httpsRes = await app.inject({
      method: 'GET',
      url: '/api/test-large-json',
      headers: {
        'x-forwarded-proto': 'https',
        'accept-encoding': 'gzip',
      },
    });
    expect(httpsRes.statusCode).toBe(200);
    expect(httpsRes.headers['strict-transport-security']).toContain(
      'max-age=63072000',
    );
    expect(httpsRes.headers['content-encoding']).toBe('gzip');

    await app.close();

    // 4. Without PUBLIC_BASE_URL, plain HTTP returns 426 (never reflects untrusted Host header)
    const noOriginConfig = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      TRUST_PROXY: 'true',
      FORCE_HTTPS: 'true',
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'false',
    });
    const appNoOrigin = await buildServer({
      config: noOriginConfig,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
    });
    const upgradeRes = await appNoOrigin.inject({
      method: 'GET',
      url: '/api/v1/system/info',
      headers: { host: 'evil.attacker.example' },
    });
    expect(upgradeRes.statusCode).toBe(426);
    expect(upgradeRes.headers.location).toBeUndefined();
    await appNoOrigin.close();
  });
});
