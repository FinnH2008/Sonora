import { z } from 'zod';
import {
  type Album,
  type Artist,
  BUILT_IN_AUDIO_PRESETS,
  CreateCustomAudioPresetRequestSchema,
  FavoriteEntityTypeSchema,
  ListeningStatsQuerySchema,
  NotFoundError,
  type PlayHistoryItem,
  RecordPlayRequestSchema,
  ScrobblePlayingNowRequestSchema,
  SetTrackRatingRequestSchema,
  StarEntityRequestSchema,
  type Track,
  UpdateCustomAudioPresetRequestSchema,
  UpdateUserScrobbleSettingsRequestSchema,
  validateExternalServiceUrl,
  ValidationError,
} from '@sonora/core';
import {
  enqueueListenBrainzScrobbleIfEnabled,
  flushScrobbleQueue,
  getUserScrobbleStatus,
  submitListenBrainzPlayingNow,
} from '../scrobbler.js';
import type { ApiV1RouteContext } from './shared.js';

export function registerUserMediaRoutes(ctx: ApiV1RouteContext): void {
  const { app, config, repos, authenticateRequest, requireAuth } = ctx;

  // Per-User Track Ratings (1..5 stars, or null to clear)
  app.get(
    '/api/v1/ratings',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const ratings = repos.ratings.listUserRatings(authCtx.user.id);
      return reply.status(200).send({ ratings });
    },
  );

  app.put<{ Params: { id: string } }>(
    '/api/v1/tracks/:id/rating',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = SetTrackRatingRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const rating = repos.ratings.setTrackRating(
        authCtx.user.id,
        request.params.id,
        parsed.data.rating,
      );
      return reply.status(200).send({ rating });
    },
  );

  // Favorites (per-user)
  app.get(
    '/api/v1/favorites',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const favorites = repos.favorites.listForUser(authCtx.user.id);

      const tracks: Track[] = [];
      const albums: Album[] = [];
      const artists: Artist[] = [];

      for (const fav of favorites) {
        try {
          if (fav.entityType === 'track' && fav.trackId) {
            const track = repos.catalog.getTrackById(fav.trackId);
            if (track.deletedAt === null) {
              tracks.push(track);
            }
          } else if (fav.entityType === 'album' && fav.albumId) {
            albums.push(repos.catalog.getAlbumById(fav.albumId));
          } else if (fav.entityType === 'artist' && fav.artistId) {
            artists.push(repos.catalog.getArtistById(fav.artistId));
          }
        } catch {
          // Ignore deleted/missing entity
        }
      }

      return reply.status(200).send({
        favorites,
        tracks,
        albums,
        artists,
      });
    },
  );

  app.post(
    '/api/v1/favorites',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = StarEntityRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const { entityType, entityId } = parsed.data;
      if (entityType === 'track') {
        const track = repos.catalog.getTrackById(entityId);
        if (track.deletedAt !== null) {
          throw new NotFoundError(`Track ${entityId} not found`);
        }
      } else if (entityType === 'album') {
        repos.catalog.getAlbumById(entityId);
      } else {
        repos.catalog.getArtistById(entityId);
      }

      const favorite = repos.favorites.star({
        userId: authCtx.user.id,
        entityType,
        targetId: entityId,
      });

      return reply.status(201).send({ favorite });
    },
  );

  app.delete<{ Params: { entityType: string; entityId: string } }>(
    '/api/v1/favorites/:entityType/:entityId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsedType = FavoriteEntityTypeSchema.safeParse(
        request.params.entityType,
      );
      if (!parsedType.success) {
        throw new ValidationError('Invalid favorite entityType');
      }

      repos.favorites.unstar(
        authCtx.user.id,
        parsedType.data,
        request.params.entityId,
      );
      return reply.status(200).send({ status: 'unstarred' });
    },
  );

  // Play History (per-user)
  const HistoryListQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  });

  app.get(
    '/api/v1/history',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = HistoryListQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid history limit parameter');
      }

      const rawEntries = repos.playHistory.listForUser(
        authCtx.user.id,
        parsed.data.limit,
      );
      const items: PlayHistoryItem[] = [];
      for (const entry of rawEntries) {
        try {
          const track = repos.catalog.getTrackById(entry.trackId);
          items.push({ entry, track });
        } catch {
          // Ignore missing track
        }
      }

      return reply.status(200).send({ items });
    },
  );

  app.post(
    '/api/v1/history',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = RecordPlayRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const track = repos.catalog.getTrackById(parsed.data.trackId);
      const entry = repos.playHistory.recordPlay({
        userId: authCtx.user.id,
        trackId: track.id,
        completed: parsed.data.completed,
        positionMs: parsed.data.positionMs,
        clientName: parsed.data.clientName ?? null,
      });

      const enqueued = enqueueListenBrainzScrobbleIfEnabled({
        userId: authCtx.user.id,
        trackId: track.id,
        playedAtIso: entry.playedAt,
        completed: entry.completed,
        config,
        repos,
      });
      if (enqueued) {
        // Attempt background delivery; failures stay in scrobble_queue for retry
        await flushScrobbleQueue({
          userId: authCtx.user.id,
          config,
          repos,
        });
      }

      return reply.status(201).send({ entry });
    },
  );

  // Listening Statistics & Year in Review (computed from play_history)
  app.get(
    '/api/v1/stats',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = ListeningStatsQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const stats = repos.stats.getListeningStats(authCtx.user.id, {
        range: parsed.data.range,
        ...(parsed.data.year !== undefined ? { year: parsed.data.year } : {}),
      });
      return reply.status(200).send(stats);
    },
  );

  // Per-User ListenBrainz Scrobbling & Retry Queue
  app.get(
    '/api/v1/scrobbling/status',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const status = getUserScrobbleStatus(authCtx.user.id, config, repos);
      return reply.status(200).send(status);
    },
  );

  app.put(
    '/api/v1/scrobbling/settings',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = UpdateUserScrobbleSettingsRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const validatedBaseUrl =
        parsed.data.listenbrainzBaseUrl !== undefined
          ? validateExternalServiceUrl(parsed.data.listenbrainzBaseUrl, {
              allowHttp: config.NODE_ENV === 'test',
              allowPrivateNetwork: config.NODE_ENV === 'test',
              trustedOrigins: [config.LISTENBRAINZ_BASE_URL],
              label: 'ListenBrainz base URL',
            })
          : undefined;

      repos.scrobbling.upsertSettings(
        authCtx.user.id,
        {
          ...(parsed.data.listenbrainzEnabled !== undefined
            ? { listenbrainzEnabled: parsed.data.listenbrainzEnabled }
            : {}),
          ...(parsed.data.listenbrainzToken !== undefined
            ? { listenbrainzToken: parsed.data.listenbrainzToken }
            : {}),
          ...(validatedBaseUrl !== undefined
            ? { listenbrainzBaseUrl: validatedBaseUrl }
            : {}),
        },
        config.LISTENBRAINZ_BASE_URL,
      );

      const status = getUserScrobbleStatus(authCtx.user.id, config, repos);
      return reply.status(200).send(status);
    },
  );

  app.post(
    '/api/v1/scrobbling/playing-now',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = ScrobblePlayingNowRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const result = await submitListenBrainzPlayingNow({
        userId: authCtx.user.id,
        trackId: parsed.data.trackId,
        config,
        repos,
      });

      return reply.status(200).send(result);
    },
  );

  app.post(
    '/api/v1/scrobbling/flush',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const result = await flushScrobbleQueue({
        userId: authCtx.user.id,
        ignoreBackoffDelay: true,
        config,
        repos,
      });
      return reply.status(200).send(result);
    },
  );

  // Per-User Web Audio Effect Presets
  app.get(
    '/api/v1/audio-presets',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const customPresets = repos.audioPresets.listByUser(authCtx.user.id);
      return reply.status(200).send({
        builtInPresets: BUILT_IN_AUDIO_PRESETS.map(
          (entry) => entry.defaultDefinition,
        ),
        customPresets,
      });
    },
  );

  app.post(
    '/api/v1/audio-presets',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = CreateCustomAudioPresetRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }
      const preset = repos.audioPresets.create({
        userId: authCtx.user.id,
        name: parsed.data.name,
        definition: parsed.data.definition,
      });
      return reply.status(201).send({ preset });
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/v1/audio-presets/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = UpdateCustomAudioPresetRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }
      const preset = repos.audioPresets.update({
        id: request.params.id,
        actorUserId: authCtx.user.id,
        name: parsed.data.name,
        definition: parsed.data.definition,
      });
      return reply.status(200).send({ preset });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/audio-presets/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      repos.audioPresets.delete({
        id: request.params.id,
        actorUserId: authCtx.user.id,
      });
      return reply.status(200).send({ deleted: true });
    },
  );
}
