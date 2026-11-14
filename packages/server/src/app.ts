import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  DatabaseError,
  type EnvConfig,
  type HealthResponse,
  NotFoundError,
  RangeNotSatisfiableError,
  SonoraError,
} from '@sonora/core';
import {
  checkDatabaseHealth,
  createRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import type {
  BackgroundAnalysisManager,
  BackgroundScanManager,
} from '@sonora/scanner';
import { registerApiV1Routes } from './api-v1.js';
import { registerAuthAndSetupRoutes } from './auth.js';
import { type Argon2idParams, generateSetupToken } from './crypto.js';
import { registerStreamRoutes } from './stream.js';
import { registerSubsonicRoutes } from './subsonic-routes.js';
import type {
  BoundedRenderQueue,
  EffectRenderCache,
  EffectRenderManager,
} from './effect-render.js';
import type { AsyncSemaphore, TranscodeCache } from './transcode.js';
import type { LibrarySyncService } from './library-sync.js';

export interface BuildServerOptions {
  config: EnvConfig;
  db: SqliteDatabase;
  staticDir?: string;
  setupToken?: string | null;
  argon2Params?: Argon2idParams;
  transcodeCache?: TranscodeCache;
  transcodeSemaphore?: AsyncSemaphore;
  effectRenderCache?: EffectRenderCache;
  effectRenderQueue?: BoundedRenderQueue;
  effectRenderManager?: EffectRenderManager;
  ffmpegBinary?: string;
  scanManager?: BackgroundScanManager;
  analysisManager?: BackgroundAnalysisManager;
  librarySync?: LibrarySyncService;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const defaultWebDist = path.resolve(currentDir, '../../web/dist');

const SENSITIVE_QUERY_KEYS = new Set([
  'sessiontoken',
  'apikey',
  'p',
  't',
  's',
  'invitationtoken',
  'setuptoken',
]);

export function redactSensitiveUrlQuery(rawUrl: string): string {
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) {
    return rawUrl;
  }
  const pathname = rawUrl.slice(0, qIndex);
  const query = rawUrl.slice(qIndex + 1);
  const redactedParts = query.split('&').map((part) => {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) {
      return part;
    }
    const key = part.slice(0, eqIndex);
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      return `${key}=[REDACTED]`;
    }
    return part;
  });
  return `${pathname}?${redactedParts.join('&')}`;
}

export async function buildServer(
  options: BuildServerOptions,
): Promise<FastifyInstance> {
  const { config, db, staticDir = defaultWebDist } = options;
  const repos = createRepositories(db);

  const app: FastifyInstance = Fastify({
    trustProxy: config.TRUST_PROXY,
    logger: {
      level: config.LOG_LEVEL,
      redact: {
        paths: [
          'req.url',
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-api-key"]',
          'req.headers["x-sonora-session"]',
          'res.headers["set-cookie"]',
          'res.headers["x-sonora-session"]',
        ],
        censor(value: unknown, pathParts: string[]) {
          if (
            pathParts[0] === 'req' &&
            pathParts[1] === 'url' &&
            typeof value === 'string'
          ) {
            return redactSensitiveUrlQuery(value);
          }
          return '[REDACTED]';
        },
      },
    },
  });

  await app.register(fastifyCookie);

  const httpRequestCounts = new Map<string, number>();

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    if (config.NODE_ENV === 'production') {
      reply.header('X-Frame-Options', 'SAMEORIGIN');
    }
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    if (!reply.hasHeader('Content-Security-Policy')) {
      const frameAncestors = config.NODE_ENV === 'production' ? "'self'" : '*';
      reply.header(
        'Content-Security-Policy',
        `default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: data:; connect-src 'self'; font-src 'self' data:; frame-ancestors ${frameAncestors}; base-uri 'self'; form-action 'self'`,
      );
    }
    if (
      config.NODE_ENV === 'production' &&
      !config.ALLOW_INSECURE_LAN_COOKIES
    ) {
      reply.header(
        'Strict-Transport-Security',
        'max-age=63072000; includeSubDomains',
      );
    }

    const statusClass = `${String(Math.floor(reply.statusCode / 100))}xx`;
    const metricKey = `${request.method}:${statusClass}`;
    httpRequestCounts.set(
      metricKey,
      (httpRequestCounts.get(metricKey) ?? 0) + 1,
    );

    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof RangeNotSatisfiableError) {
      reply.header('Content-Range', `bytes */${String(error.totalSizeBytes)}`);
    }

    if (error instanceof SonoraError) {
      request.log.warn(
        { err: error, code: error.code, statusCode: error.statusCode },
        error.message,
      );
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
        },
      });
    }

    request.log.error({ err: error }, 'Unhandled server error');
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  });

  // Generate or use provided first-run setup token when no admin exists and SETUP_TOKEN_REQUIRED is enabled
  let activeSetupToken: string | null = options.setupToken ?? null;
  if (
    config.SETUP_TOKEN_REQUIRED &&
    !activeSetupToken &&
    repos.users.countAdmins() === 0
  ) {
    activeSetupToken = generateSetupToken();
    app.log.info(
      { setupToken: activeSetupToken },
      'First-run setup token generated (printed once at startup)',
    );
  }

  const authOptions: Parameters<typeof registerAuthAndSetupRoutes>[1] = {
    config,
    db,
    repos,
    setupToken: activeSetupToken,
  };
  if (options.argon2Params !== undefined) {
    authOptions.argon2Params = options.argon2Params;
  }
  const {
    authenticateRequest,
    requireAuth,
    requireAdmin,
    assertAuthRateLimitAllowed,
    recordAuthRateLimitFailure,
    verifyPasswordWithLockout,
  } = registerAuthAndSetupRoutes(app, authOptions);

  const streamOptions: Parameters<typeof registerStreamRoutes>[1] = {
    config,
    repos,
    requireAuth,
    authenticateRequest,
  };
  if (options.transcodeCache !== undefined) {
    streamOptions.transcodeCache = options.transcodeCache;
  }
  if (options.transcodeSemaphore !== undefined) {
    streamOptions.transcodeSemaphore = options.transcodeSemaphore;
  }
  if (options.effectRenderCache !== undefined) {
    streamOptions.effectRenderCache = options.effectRenderCache;
  }
  if (options.effectRenderQueue !== undefined) {
    streamOptions.effectRenderQueue = options.effectRenderQueue;
  }
  if (options.effectRenderManager !== undefined) {
    streamOptions.effectRenderManager = options.effectRenderManager;
  }
  if (options.ffmpegBinary !== undefined) {
    streamOptions.ffmpegBinary = options.ffmpegBinary;
  }
  const { transcodeCache, transcodeSemaphore, effectRenderManager } =
    registerStreamRoutes(app, streamOptions);

  const apiV1Options: Parameters<typeof registerApiV1Routes>[1] = {
    config,
    repos,
    authenticateRequest,
    requireAuth,
    requireAdmin,
  };
  if (options.scanManager !== undefined) {
    apiV1Options.scanManager = options.scanManager;
  }
  if (options.analysisManager !== undefined) {
    apiV1Options.analysisManager = options.analysisManager;
  }
  if (options.librarySync !== undefined) {
    apiV1Options.librarySync = options.librarySync;
    const syncRef = options.librarySync;
    app.addHook('preClose', async () => {
      syncRef.close();
    });
  }
  const { scanManager } = registerApiV1Routes(app, apiV1Options);

  const subsonicOptions: Parameters<typeof registerSubsonicRoutes>[1] = {
    config,
    repos,
    authenticateRequest,
    assertAuthRateLimitAllowed,
    recordAuthRateLimitFailure,
    verifyPasswordWithLockout,
    transcodeCache,
    transcodeSemaphore,
    effectRenderManager,
    scanManager,
  };
  if (options.ffmpegBinary !== undefined) {
    subsonicOptions.ffmpegBinary = options.ffmpegBinary;
  }
  registerSubsonicRoutes(app, subsonicOptions);

  app.get('/healthz', async (_request, reply) => {
    const healthy = checkDatabaseHealth(db);
    if (!healthy) {
      throw new DatabaseError('Database health probe returned false');
    }

    const payload: HealthResponse = {
      status: 'ok',
      appName: config.APP_NAME,
    };

    return reply.status(200).send(payload);
  });

  app.get('/metrics', async (_request, reply) => {
    if (!config.METRICS_ENABLED) {
      throw new NotFoundError('Metrics endpoint is disabled');
    }

    const summary = repos.stats.getServerMetricsSummary();

    const lines: string[] = [
      '# HELP sonora_info Sonora server metadata',
      '# TYPE sonora_info gauge',
      `sonora_info{app_name="${config.APP_NAME.replace(/"/g, '\\"')}"} 1`,
      '# HELP sonora_users_total Total registered users',
      '# TYPE sonora_users_total gauge',
      `sonora_users_total ${String(summary.usersCount)}`,
      '# HELP sonora_libraries_total Total configured media libraries',
      '# TYPE sonora_libraries_total gauge',
      `sonora_libraries_total ${String(summary.librariesCount)}`,
      '# HELP sonora_tracks_active_total Total active indexed audio tracks',
      '# TYPE sonora_tracks_active_total gauge',
      `sonora_tracks_active_total ${String(summary.activeTracksCount)}`,
      '# HELP sonora_albums_total Total indexed albums',
      '# TYPE sonora_albums_total gauge',
      `sonora_albums_total ${String(summary.albumsCount)}`,
      '# HELP sonora_artists_total Total indexed artists',
      '# TYPE sonora_artists_total gauge',
      `sonora_artists_total ${String(summary.artistsCount)}`,
      '# HELP sonora_scan_runs_total Total recorded scanner runs',
      '# TYPE sonora_scan_runs_total gauge',
      `sonora_scan_runs_total ${String(summary.scanRunsCount)}`,
      '# HELP sonora_http_requests_total Total HTTP requests processed by method and status class',
      '# TYPE sonora_http_requests_total counter',
    ];

    for (const [key, count] of httpRequestCounts.entries()) {
      const [method, statusClass] = key.split(':');
      lines.push(
        `sonora_http_requests_total{method="${String(method)}",status_class="${String(statusClass)}"} ${String(count)}`,
      );
    }

    reply.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return reply.status(200).send(`${lines.join('\n')}\n`);
  });

  if (fs.existsSync(staticDir)) {
    await app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (
        request.method === 'GET' &&
        !request.url.startsWith('/api/') &&
        !request.url.startsWith('/rest/') &&
        !request.url.startsWith('/healthz') &&
        !request.url.startsWith('/metrics')
      ) {
        return reply.sendFile('index.html');
      }
      throw new NotFoundError(
        `Route ${request.method}:${redactSensitiveUrlQuery(request.url)} not found`,
      );
    });
  } else {
    app.setNotFoundHandler((request) => {
      throw new NotFoundError(
        `Route ${request.method}:${redactSensitiveUrlQuery(request.url)} not found`,
      );
    });
  }

  return app;
}
