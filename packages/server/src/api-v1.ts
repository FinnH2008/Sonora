import type { FastifyInstance } from 'fastify';
import {
  BackgroundAnalysisManager,
  BackgroundScanManager,
} from '@sonora/scanner';
import { registerAdminRoutes } from './api-v1/admin-routes.js';
import { registerCatalogAndCoverRoutes } from './api-v1/catalog-routes.js';
import { registerJamAndPartyRoutes } from './api-v1/jam-routes.js';
import { registerPlaylistsAndDiscoveryRoutes } from './api-v1/playlists-routes.js';
import {
  type ApiV1RouteContext,
  paginateSortedItems,
  type RegisterApiV1RoutesOptions,
  resolveCoverVariantPath,
} from './api-v1/shared.js';
import { registerUserMediaRoutes } from './api-v1/user-media-routes.js';
import { JamSessionManager } from './jam.js';

export {
  paginateSortedItems,
  type RegisterApiV1RoutesOptions,
  resolveCoverVariantPath,
};

export function registerApiV1Routes(
  app: FastifyInstance,
  options: RegisterApiV1RoutesOptions,
): {
  scanManager: BackgroundScanManager;
  analysisManager: BackgroundAnalysisManager;
  jamManager: JamSessionManager;
} {
  const { config, repos, authenticateRequest, requireAuth, requireAdmin } =
    options;

  const scanManager =
    options.scanManager ??
    new BackgroundScanManager(repos, config.COVER_CACHE_DIR);

  const analysisManager =
    options.analysisManager ??
    new BackgroundAnalysisManager(repos, {
      enabled: config.AUDIO_ANALYSIS_ENABLED,
      throttleMs: config.AUDIO_ANALYSIS_THROTTLE_MS,
      essentiaBinaryPath: config.ESSENTIA_BINARY_PATH,
    });

  const jamManager = options.jamManager ?? new JamSessionManager({ repos });
  jamManager.startHeartbeat();

  app.addHook('preClose', async () => {
    options.librarySync?.close();
    jamManager.shutdown();
  });

  app.addHook('onClose', async () => {
    await Promise.allSettled([
      analysisManager.shutdown(),
      scanManager.shutdown(),
    ]);
  });

  function ensureCatalogAnalyzedIfIdle(): void {
    const counts = repos.audioFeatures.getCounts();
    if (
      counts.analyzedTracks <= 1 &&
      counts.pendingTracks > 0 &&
      analysisManager.isEnabled()
    ) {
      void analysisManager.start().catch((err: unknown) => {
        app.log.warn({ err }, 'Background audio analysis failed');
      });
    }
  }

  const ctx: ApiV1RouteContext = {
    app,
    config,
    repos,
    authenticateRequest,
    requireAuth,
    requireAdmin,
    scanManager,
    analysisManager,
    jamManager,
    ...(options.librarySync !== undefined
      ? { librarySync: options.librarySync }
      : {}),
    ensureCatalogAnalyzedIfIdle,
  };

  registerCatalogAndCoverRoutes(ctx);
  registerPlaylistsAndDiscoveryRoutes(ctx);
  registerUserMediaRoutes(ctx);
  registerJamAndPartyRoutes(ctx);
  registerAdminRoutes(ctx);

  return {
    scanManager,
    analysisManager,
    jamManager,
  };
}
