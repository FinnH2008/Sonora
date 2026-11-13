import {
  AddPlaylistTrackRequestSchema,
  BuildMixRequestSchema,
  CreatePlaylistRequestSchema,
  CreateSmartPlaylistRequestSchema,
  ForbiddenError,
  GenerateAiPlaylistRequestSchema,
  NotFoundError,
  type Playlist,
  type PlaylistDetailEntry,
  PreviewSmartPlaylistRequestSchema,
  RadioQuerySchema,
  ReorderPlaylistTracksRequestSchema,
  type SmartPlaylist,
  UpdatePlaylistRequestSchema,
  UpdateSmartPlaylistRequestSchema,
  ValidationError,
} from '@sonora/core';
import {
  getAiPlaylistsStatus,
  translatePromptWithLocalLlm,
} from '../ai-playlists.js';
import type { ApiV1RouteContext } from './shared.js';

export function registerPlaylistsAndDiscoveryRoutes(
  ctx: ApiV1RouteContext,
): void {
  const {
    app,
    config,
    repos,
    authenticateRequest,
    requireAuth,
    ensureCatalogAnalyzedIfIdle,
  } = ctx;

  // Radio & Mix Builder (Prompt 13)
  app.get<{ Params: { id: string } }>(
    '/api/v1/tracks/:id/radio',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = RadioQuerySchema.safeParse(request.query ?? {});
      if (!parsedQuery.success) {
        throw new ValidationError(
          parsedQuery.error.issues.map((i) => i.message).join('; '),
        );
      }

      const track = repos.catalog.getActiveEnabledTrackById(request.params.id);

      ensureCatalogAnalyzedIfIdle();

      const radioQueue = repos.radio.buildTrackRadio(
        track.id,
        parsedQuery.data.limit,
      );
      return reply.status(200).send(radioQueue);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/albums/:id/radio',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = RadioQuerySchema.safeParse(request.query ?? {});
      if (!parsedQuery.success) {
        throw new ValidationError(
          parsedQuery.error.issues.map((i) => i.message).join('; '),
        );
      }

      const album = repos.catalog.getAlbumById(request.params.id);
      if (
        repos.catalog.hasAnyTracksForAlbum(album.id) &&
        !repos.catalog.hasActiveEnabledTracksForAlbum(album.id)
      ) {
        throw new NotFoundError(`Album ${album.id} not found`);
      }

      ensureCatalogAnalyzedIfIdle();

      const radioQueue = repos.radio.buildAlbumRadio(
        album.id,
        parsedQuery.data.limit,
      );
      return reply.status(200).send(radioQueue);
    },
  );

  app.post(
    '/api/v1/mix/build',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = BuildMixRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      ensureCatalogAnalyzedIfIdle();

      const mixResult = repos.radio.buildMix(parsed.data);
      return reply.status(200).send(mixResult);
    },
  );

  // Rule-Based Smart Playlists (safe parameterized SQL evaluation)
  app.get(
    '/api/v1/smart-playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const smartPlaylists = repos.smartPlaylists.listAccessibleSmartPlaylists(
        authCtx.user.id,
      );
      return reply.status(200).send({ smartPlaylists });
    },
  );

  app.post(
    '/api/v1/smart-playlists/preview',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = PreviewSmartPlaylistRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      ensureCatalogAnalyzedIfIdle();

      const tracks = repos.smartPlaylists.evaluateRules(
        authCtx.user.id,
        parsed.data.rules,
      );
      return reply.status(200).send({ tracks });
    },
  );

  app.post(
    '/api/v1/smart-playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = CreateSmartPlaylistRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      ensureCatalogAnalyzedIfIdle();

      const smartPlaylist = repos.smartPlaylists.createSmartPlaylist({
        ownerUserId: authCtx.user.id,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        isPublic: parsed.data.isPublic,
        rules: parsed.data.rules,
      });

      const tracks = repos.smartPlaylists.evaluateRules(
        authCtx.user.id,
        smartPlaylist.rules,
      );

      return reply.status(201).send({
        smartPlaylist,
        tracks,
      });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/smart-playlists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const smartPlaylist = repos.smartPlaylists.getSmartPlaylistById(
        request.params.id,
      );
      if (
        smartPlaylist.ownerUserId !== authCtx.user.id &&
        !smartPlaylist.isPublic
      ) {
        throw new ForbiddenError('This smart playlist is private');
      }

      ensureCatalogAnalyzedIfIdle();

      const tracks = repos.smartPlaylists.evaluateRules(
        authCtx.user.id,
        smartPlaylist.rules,
      );
      return reply.status(200).send({
        smartPlaylist,
        tracks,
      });
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/v1/smart-playlists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const existing = repos.smartPlaylists.getSmartPlaylistById(
        request.params.id,
      );
      if (existing.ownerUserId !== authCtx.user.id) {
        throw new ForbiddenError('Only the smart playlist owner can update it');
      }

      const parsed = UpdateSmartPlaylistRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const smartPlaylist = repos.smartPlaylists.updateSmartPlaylist(
        existing.id,
        parsed.data,
      );
      const tracks = repos.smartPlaylists.evaluateRules(
        authCtx.user.id,
        smartPlaylist.rules,
      );

      return reply.status(200).send({
        smartPlaylist,
        tracks,
      });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/smart-playlists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const existing = repos.smartPlaylists.getSmartPlaylistById(
        request.params.id,
      );
      if (existing.ownerUserId !== authCtx.user.id) {
        throw new ForbiddenError('Only the smart playlist owner can delete it');
      }

      repos.smartPlaylists.deleteSmartPlaylist(existing.id);
      return reply.status(200).send({ status: 'deleted' });
    },
  );

  // Natural-Language Playlists via Local LLM (Ollama / OpenAI-Compatible, off by default)
  app.get(
    '/api/v1/ai-playlists/status',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const status = getAiPlaylistsStatus(config, repos);
      return reply.status(200).send(status);
    },
  );

  app.post(
    '/api/v1/ai-playlists/generate',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = GenerateAiPlaylistRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      ensureCatalogAnalyzedIfIdle();

      const { translation, promptInjectionFiltered } =
        await translatePromptWithLocalLlm({
          prompt: parsed.data.prompt,
          limit: parsed.data.limit,
          userId: authCtx.user.id,
          config,
          repos,
        });

      const tracks =
        translation.strategy.kind === 'smart_rules'
          ? repos.smartPlaylists.evaluateRules(
              authCtx.user.id,
              translation.strategy.rules,
            )
          : repos.aiPlaylists.evaluateRankedQuery(
              authCtx.user.id,
              translation.strategy.query,
            );

      let savedPlaylist: Playlist | null = null;
      let savedSmartPlaylist: SmartPlaylist | null = null;

      if (parsed.data.saveAs === 'smart_playlist') {
        if (translation.strategy.kind === 'smart_rules') {
          savedSmartPlaylist = repos.smartPlaylists.createSmartPlaylist({
            ownerUserId: authCtx.user.id,
            name: translation.name,
            description: translation.explanation,
            isPublic: parsed.data.isPublic,
            rules: translation.strategy.rules,
          });
        } else {
          // Convert ranked_query into a standard playlist if user asked to save
          savedPlaylist = repos.playlists.createPlaylist({
            ownerUserId: authCtx.user.id,
            name: translation.name,
            description: translation.explanation,
            isPublic: parsed.data.isPublic,
          });
          for (const track of tracks) {
            repos.playlists.addTrack(savedPlaylist.id, track.id);
          }
        }
      } else if (parsed.data.saveAs === 'playlist') {
        savedPlaylist = repos.playlists.createPlaylist({
          ownerUserId: authCtx.user.id,
          name: translation.name,
          description: translation.explanation,
          isPublic: parsed.data.isPublic,
        });
        for (const track of tracks) {
          repos.playlists.addTrack(savedPlaylist.id, track.id);
        }
      }

      return reply.status(200).send({
        translation,
        tracks,
        savedPlaylist,
        savedSmartPlaylist,
        promptInjectionFiltered,
      });
    },
  );

  // Playlists (multi-user ownership + public sharing)
  function buildPlaylistDetailEntries(
    playlistId: string,
  ): PlaylistDetailEntry[] {
    const rawEntries = repos.playlists.listEntries(playlistId);
    const tracksById = repos.catalog.getActiveEnabledTracksByIds(
      rawEntries.map((entry) => entry.trackId),
    );
    const detailed: PlaylistDetailEntry[] = [];
    for (const entry of rawEntries) {
      const track = tracksById.get(entry.trackId);
      if (track) {
        detailed.push({ entry, track });
      }
    }
    return detailed;
  }

  app.get(
    '/api/v1/playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const playlists = repos.playlists.listAccessibleForUser(authCtx.user.id);
      return reply.status(200).send({ playlists });
    },
  );

  app.post(
    '/api/v1/playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = CreatePlaylistRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const playlist = repos.playlists.createPlaylist({
        ownerUserId: authCtx.user.id,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        isPublic: parsed.data.isPublic,
      });

      return reply.status(201).send({ playlist });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/playlists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== authCtx.user.id && !playlist.isPublic) {
        throw new ForbiddenError('This playlist is private');
      }

      const entries = buildPlaylistDetailEntries(playlist.id);
      return reply.status(200).send({
        playlist,
        entries,
      });
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/v1/playlists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== authCtx.user.id) {
        throw new ForbiddenError('Only the playlist owner can update it');
      }

      const parsed = UpdatePlaylistRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const updated = repos.playlists.updatePlaylist(playlist.id, parsed.data);
      return reply.status(200).send({ playlist: updated });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/playlists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== authCtx.user.id) {
        throw new ForbiddenError('Only the playlist owner can delete it');
      }

      repos.playlists.deletePlaylist(playlist.id);
      return reply.status(200).send({ status: 'deleted' });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/playlists/:id/tracks',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== authCtx.user.id) {
        throw new ForbiddenError('Only the playlist owner can add tracks');
      }

      const parsed = AddPlaylistTrackRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const track = repos.catalog.getActiveEnabledTrackById(
        parsed.data.trackId,
      );

      const entry = repos.playlists.addTrack(playlist.id, track.id);
      return reply.status(201).send({ entry, track });
    },
  );

  app.put<{ Params: { id: string } }>(
    '/api/v1/playlists/:id/tracks/order',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== authCtx.user.id) {
        throw new ForbiddenError('Only the playlist owner can reorder tracks');
      }

      const parsed = ReorderPlaylistTracksRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      repos.playlists.reorderEntries(playlist.id, parsed.data.entryIds);
      const refreshedPlaylist = repos.playlists.getPlaylistById(playlist.id);
      const entries = buildPlaylistDetailEntries(playlist.id);

      return reply.status(200).send({
        playlist: refreshedPlaylist,
        entries,
      });
    },
  );

  app.delete<{ Params: { id: string; entryId: string } }>(
    '/api/v1/playlists/:id/tracks/:entryId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== authCtx.user.id) {
        throw new ForbiddenError('Only the playlist owner can remove tracks');
      }

      repos.playlists.removeEntry(playlist.id, request.params.entryId);
      return reply.status(200).send({ status: 'removed' });
    },
  );
}
