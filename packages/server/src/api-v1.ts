import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AddPlaylistTrackRequestSchema,
  type Album,
  AlbumsListQuerySchema,
  type Artist,
  BUILT_IN_AUDIO_PRESETS,
  BuildMixRequestSchema,
  buildOpenApiV1Spec,
  CreateCustomAudioPresetRequestSchema,
  CreateJamSessionRequestSchema,
  CreateLibraryRequestSchema,
  CreatePlaylistRequestSchema,
  CreateSmartPlaylistRequestSchema,
  CursorPaginationQuerySchema,
  decodePaginationCursor,
  encodePaginationCursor,
  type EnvConfig,
  FavoriteEntityTypeSchema,
  ForbiddenError,
  GenerateAiPlaylistRequestSchema,
  InviteJamUserRequestSchema,
  JamControlActionSchema,
  JoinJamByCodeRequestSchema,
  JoinJamSessionRequestSchema,
  JoinPartyGuestRequestSchema,
  ListeningStatsQuerySchema,
  ManagePartyGuestRequestSchema,
  NotFoundError,
  type PaginatedResponse,
  PartyGuestActionRequestSchema,
  type PlayHistoryItem,
  type Playlist,
  type PlaylistDetailEntry,
  PreviewSmartPlaylistRequestSchema,
  RadioQuerySchema,
  RecordPlayRequestSchema,
  ReorderPlaylistTracksRequestSchema,
  ResolveJamSuggestionRequestSchema,
  ScrobblePlayingNowRequestSchema,
  SearchQuerySchema,
  SetTrackRatingRequestSchema,
  SimilarTracksQuerySchema,
  type SmartPlaylist,
  StarEntityRequestSchema,
  SuggestJamTrackRequestSchema,
  type Track,
  TrackLyricsQuerySchema,
  TracksListQuerySchema,
  TransferJamHostRequestSchema,
  UpdateCustomAudioPresetRequestSchema,
  UpdatePartyPermissionsRequestSchema,
  UpdatePlaylistRequestSchema,
  UpdateSmartPlaylistRequestSchema,
  UpdateUserScrobbleSettingsRequestSchema,
  ValidationError,
} from '@sonora/core';
import type { SonoraRepositories } from '@sonora/db';
import {
  BackgroundAnalysisManager,
  BackgroundScanManager,
  type ScanProgressSnapshot,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import {
  getAiPlaylistsStatus,
  translatePromptWithLocalLlm,
} from './ai-playlists.js';
import type { AuthContext } from './auth.js';
import { JamSessionManager } from './jam.js';
import { resolveTrackLyrics } from './lyrics.js';
import {
  enqueueListenBrainzScrobbleIfEnabled,
  flushScrobbleQueue,
  getUserScrobbleStatus,
  submitListenBrainzPlayingNow,
} from './scrobbler.js';

export function paginateSortedItems<T>(
  items: T[],
  getSortKey: (item: T) => string,
  getId: (item: T) => string,
  cursor: string | undefined,
  limit: number,
): PaginatedResponse<T> {
  const sorted = [...items].sort((a, b) => {
    const keyCmp = getSortKey(a).localeCompare(getSortKey(b));
    if (keyCmp !== 0) return keyCmp;
    return getId(a).localeCompare(getId(b));
  });

  let startIndex = 0;
  if (cursor) {
    const decoded = decodePaginationCursor(cursor);
    const foundIdx = sorted.findIndex((item) => {
      const k = getSortKey(item);
      const cmp = k.localeCompare(decoded.sortKey);
      if (cmp > 0) return true;
      if (cmp === 0 && getId(item).localeCompare(decoded.id) > 0) return true;
      return false;
    });
    if (foundIdx === -1) {
      return { items: [], nextCursor: null };
    }
    startIndex = foundIdx;
  }

  const slice = sorted.slice(startIndex, startIndex + limit);
  const hasMore = startIndex + limit < sorted.length;
  const lastItem = slice[slice.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodePaginationCursor({
          sortKey: getSortKey(lastItem),
          id: getId(lastItem),
        })
      : null;

  return {
    items: slice,
    nextCursor,
  };
}

export function resolveCoverVariantPath(
  coverCacheDir: string,
  originalFilename: string,
  size: '128' | '256' | '512' | 'original',
): { filePath: string; contentType: string } {
  const realCacheRoot = fs.realpathSync(coverCacheDir);
  const match = /^([0-9a-f]{64})-orig(\.[a-z0-9]+)$/i.exec(originalFilename);

  let targetFilename = originalFilename;
  if (match && size !== 'original') {
    const hash = match[1];
    const thumbSize = size === '128' || size === '256' ? '256' : '512';
    const candidateThumb = `${String(hash)}-${thumbSize}.jpg`;
    if (fs.existsSync(path.join(realCacheRoot, candidateThumb))) {
      targetFilename = candidateThumb;
    }
  }

  const candidateFull = path.resolve(realCacheRoot, targetFilename);
  let realFile: string;
  try {
    realFile = fs.realpathSync(candidateFull);
  } catch {
    throw new NotFoundError('Cover art file not found on disk');
  }

  const rel = path.relative(realCacheRoot, realFile);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new ForbiddenError('Cover art path escapes cover cache directory');
  }

  const ext = path.extname(realFile).toLowerCase();
  const contentType =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';

  return { filePath: realFile, contentType };
}

export interface RegisterApiV1RoutesOptions {
  config: EnvConfig;
  repos: SonoraRepositories;
  authenticateRequest: (request: FastifyRequest) => AuthContext;
  requireAuth: (request: FastifyRequest) => Promise<void>;
  requireAdmin: (request: FastifyRequest) => Promise<void>;
  scanManager?: BackgroundScanManager;
  analysisManager?: BackgroundAnalysisManager;
  jamManager?: JamSessionManager;
}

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

  app.addHook('onClose', async () => {
    jamManager.shutdown();
  });

  // Public OpenAPI 3.1.0 Specification
  app.get('/api/v1/openapi.json', async (_request, reply) => {
    const spec = buildOpenApiV1Spec(config.APP_NAME);
    return reply.status(200).send(spec);
  });

  // Catalog: Artists
  app.get(
    '/api/v1/artists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = CursorPaginationQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const allArtists = repos.catalog.listArtists();
      const page = paginateSortedItems(
        allArtists,
        (a) => a.sortName ?? a.normalizedName,
        (a) => a.id,
        parsed.data.cursor,
        parsed.data.limit,
      );

      return reply.status(200).send(page);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/artists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const artist = repos.catalog.getArtistById(request.params.id);
      const albums = repos.catalog.listAlbumsForArtist(artist.id);
      const tracks = repos.catalog.listTracksForArtist(artist.id);

      return reply.status(200).send({
        artist,
        albums,
        tracks,
      });
    },
  );

  // Catalog: Albums
  app.get(
    '/api/v1/albums',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = AlbumsListQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      let albums = parsed.data.artistId
        ? repos.catalog.listAlbumsForArtist(parsed.data.artistId)
        : repos.catalog.listAlbums();

      if (parsed.data.genreId) {
        const targetGenreId = parsed.data.genreId;
        const activeTracks = repos.catalog.listActiveTracks();
        const matchingAlbumIds = new Set<string>();
        for (const t of activeTracks) {
          if (!t.albumId) continue;
          const genres = repos.catalog.getTrackGenres(t.id);
          if (
            genres.some(
              (g) => g.id === targetGenreId || g.name === targetGenreId,
            )
          ) {
            matchingAlbumIds.add(t.albumId);
          }
        }
        albums = albums.filter((al) => matchingAlbumIds.has(al.id));
      }

      const page = paginateSortedItems(
        albums,
        (al) => al.sortTitle ?? al.normalizedTitle,
        (al) => al.id,
        parsed.data.cursor,
        parsed.data.limit,
      );

      return reply.status(200).send(page);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/albums/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const album = repos.catalog.getAlbumById(request.params.id);
      const artists = repos.catalog.getAlbumArtists(album.id);
      const tracks = repos.catalog.listTracksForAlbum(album.id);

      return reply.status(200).send({
        album,
        artists,
        tracks,
      });
    },
  );

  // Catalog: Tracks
  app.get(
    '/api/v1/tracks',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = TracksListQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      let tracks: Track[];
      if (parsed.data.albumId) {
        tracks = repos.catalog.listTracksForAlbum(parsed.data.albumId);
      } else if (parsed.data.artistId) {
        tracks = repos.catalog.listTracksForArtist(parsed.data.artistId);
      } else {
        tracks = repos.catalog.listActiveTracks();
      }

      if (parsed.data.genreId) {
        const targetGenre = parsed.data.genreId;
        tracks = tracks.filter((t) =>
          repos.catalog
            .getTrackGenres(t.id)
            .some((g) => g.id === targetGenre || g.name === targetGenre),
        );
      }

      const page = paginateSortedItems(
        tracks,
        (t) =>
          `${t.albumId ?? ''}:${String(t.discNumber).padStart(4, '0')}:${String(t.trackNumber ?? 9999).padStart(4, '0')}:${t.title.toLowerCase()}`,
        (t) => t.id,
        parsed.data.cursor,
        parsed.data.limit,
      );

      return reply.status(200).send(page);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/tracks/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const track = repos.catalog.getTrackById(request.params.id);
      if (track.deletedAt !== null) {
        throw new NotFoundError(`Track ${track.id} not found`);
      }
      const artists = repos.catalog.getTrackArtists(track.id);
      const genres = repos.catalog.getTrackGenres(track.id);

      return reply.status(200).send({
        track,
        artists,
        genres,
      });
    },
  );

  // Catalog: Track Audio Features & Nearest-Neighbor Similarity
  app.get<{ Params: { id: string } }>(
    '/api/v1/tracks/:id/features',
    { preHandler: requireAuth },
    async (request, reply) => {
      const track = repos.catalog.getTrackById(request.params.id);
      if (track.deletedAt !== null) {
        throw new NotFoundError(`Track ${request.params.id} not found`);
      }

      let features = repos.audioFeatures.getByTrackId(track.id);
      if (
        (!features ||
          features.status !== 'completed' ||
          features.fileHashSha256 !== track.fileHashSha256) &&
        analysisManager.isEnabled()
      ) {
        features = await analysisManager.analyzeTrackById(track.id);
      }

      if (!features) {
        throw new NotFoundError(
          `Audio features not yet available for track ${track.id}`,
        );
      }

      return reply.status(200).send({
        trackId: track.id,
        features,
      });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/tracks/:id/similar',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = SimilarTracksQuerySchema.safeParse(
        request.query ?? {},
      );
      if (!parsedQuery.success) {
        throw new ValidationError(
          parsedQuery.error.issues.map((i) => i.message).join('; '),
        );
      }

      const track = repos.catalog.getTrackById(request.params.id);
      if (track.deletedAt !== null) {
        throw new NotFoundError(`Track ${request.params.id} not found`);
      }

      let seedFeatures = repos.audioFeatures.getByTrackId(track.id);
      if (
        (!seedFeatures ||
          seedFeatures.status !== 'completed' ||
          seedFeatures.fileHashSha256 !== track.fileHashSha256) &&
        analysisManager.isEnabled()
      ) {
        seedFeatures = await analysisManager.analyzeTrackById(track.id);
      }

      if (!seedFeatures || seedFeatures.status !== 'completed') {
        throw new NotFoundError(
          `Audio features not yet available for track ${track.id}`,
        );
      }

      // If other tracks in the catalog are still unanalyzed and analysis is enabled,
      // analyze up to a small batch on demand so similarity search is immediately populated
      const counts = repos.audioFeatures.getCounts();
      if (
        counts.analyzedTracks <= 1 &&
        counts.pendingTracks > 0 &&
        analysisManager.isEnabled()
      ) {
        await analysisManager.start();
      }

      const similarResult = repos.audioFeatures.findSimilarTracks(
        track.id,
        parsedQuery.data.limit,
      );

      return reply.status(200).send(similarResult);
    },
  );

  // Radio & Mix Builder (Prompt 13)
  async function ensureCatalogAnalyzedIfIdle(): Promise<void> {
    const counts = repos.audioFeatures.getCounts();
    if (
      counts.analyzedTracks <= 1 &&
      counts.pendingTracks > 0 &&
      analysisManager.isEnabled()
    ) {
      await analysisManager.start();
    }
  }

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

      const track = repos.catalog.getTrackById(request.params.id);
      if (track.deletedAt !== null) {
        throw new NotFoundError(`Track ${request.params.id} not found`);
      }

      await ensureCatalogAnalyzedIfIdle();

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

      await ensureCatalogAnalyzedIfIdle();

      const radioQueue = repos.radio.buildAlbumRadio(
        request.params.id,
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

      await ensureCatalogAnalyzedIfIdle();

      const mixResult = repos.radio.buildMix(parsed.data);
      return reply.status(200).send(mixResult);
    },
  );

  // Per-User Track Ratings (1..5 stars, or null to clear)
  app.get(
    '/api/v1/ratings',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const ratings = repos.ratings.listUserRatings(ctx.user.id);
      return reply.status(200).send({ ratings });
    },
  );

  app.put<{ Params: { id: string } }>(
    '/api/v1/tracks/:id/rating',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = SetTrackRatingRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const rating = repos.ratings.setTrackRating(
        ctx.user.id,
        request.params.id,
        parsed.data.rating,
      );
      return reply.status(200).send({ rating });
    },
  );

  // Synchronized Lyrics (LRC) from Embedded Tags -> Sidecar .lrc/.txt -> LRCLIB with SQLite caching
  app.get<{ Params: { id: string } }>(
    '/api/v1/tracks/:id/lyrics',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = TrackLyricsQuerySchema.safeParse(request.query ?? {});
      if (!parsedQuery.success) {
        throw new ValidationError('Invalid lyrics query parameters');
      }

      const lyrics = await resolveTrackLyrics({
        trackId: request.params.id,
        refresh: Boolean(parsedQuery.data.refresh),
        config,
        repos,
      });

      return reply.status(200).send({ lyrics });
    },
  );

  // Rule-Based Smart Playlists (safe parameterized SQL evaluation)
  app.get(
    '/api/v1/smart-playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const smartPlaylists = repos.smartPlaylists.listAccessibleSmartPlaylists(
        ctx.user.id,
      );
      return reply.status(200).send({ smartPlaylists });
    },
  );

  app.post(
    '/api/v1/smart-playlists/preview',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = PreviewSmartPlaylistRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      await ensureCatalogAnalyzedIfIdle();

      const tracks = repos.smartPlaylists.evaluateRules(
        ctx.user.id,
        parsed.data.rules,
      );
      return reply.status(200).send({ tracks });
    },
  );

  app.post(
    '/api/v1/smart-playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = CreateSmartPlaylistRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      await ensureCatalogAnalyzedIfIdle();

      const smartPlaylist = repos.smartPlaylists.createSmartPlaylist({
        ownerUserId: ctx.user.id,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        isPublic: parsed.data.isPublic,
        rules: parsed.data.rules,
      });

      const tracks = repos.smartPlaylists.evaluateRules(
        ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const smartPlaylist = repos.smartPlaylists.getSmartPlaylistById(
        request.params.id,
      );
      if (
        smartPlaylist.ownerUserId !== ctx.user.id &&
        !smartPlaylist.isPublic
      ) {
        throw new ForbiddenError('This smart playlist is private');
      }

      await ensureCatalogAnalyzedIfIdle();

      const tracks = repos.smartPlaylists.evaluateRules(
        ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const existing = repos.smartPlaylists.getSmartPlaylistById(
        request.params.id,
      );
      if (existing.ownerUserId !== ctx.user.id) {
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
        ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const existing = repos.smartPlaylists.getSmartPlaylistById(
        request.params.id,
      );
      if (existing.ownerUserId !== ctx.user.id) {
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
      const ctx = authenticateRequest(request);
      const parsed = GenerateAiPlaylistRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      await ensureCatalogAnalyzedIfIdle();

      const { translation, promptInjectionFiltered } =
        await translatePromptWithLocalLlm({
          prompt: parsed.data.prompt,
          limit: parsed.data.limit,
          userId: ctx.user.id,
          config,
          repos,
        });

      const tracks =
        translation.strategy.kind === 'smart_rules'
          ? repos.smartPlaylists.evaluateRules(
              ctx.user.id,
              translation.strategy.rules,
            )
          : repos.aiPlaylists.evaluateRankedQuery(
              ctx.user.id,
              translation.strategy.query,
            );

      let savedPlaylist: Playlist | null = null;
      let savedSmartPlaylist: SmartPlaylist | null = null;

      if (parsed.data.saveAs === 'smart_playlist') {
        if (translation.strategy.kind === 'smart_rules') {
          savedSmartPlaylist = repos.smartPlaylists.createSmartPlaylist({
            ownerUserId: ctx.user.id,
            name: translation.name,
            description: translation.explanation,
            isPublic: parsed.data.isPublic,
            rules: translation.strategy.rules,
          });
        } else {
          // Convert ranked_query into a standard playlist if user asked to save
          savedPlaylist = repos.playlists.createPlaylist({
            ownerUserId: ctx.user.id,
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
          ownerUserId: ctx.user.id,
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

  // Catalog: Genres
  app.get(
    '/api/v1/genres',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const genres = repos.catalog.listGenresWithCounts();
      return reply.status(200).send({ genres });
    },
  );

  // Full-Text Search (SQLite FTS5)
  app.get(
    '/api/v1/search',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = SearchQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const { q, limit } = parsed.data;
      const tracks = repos.catalog.searchTracks(q, limit);
      const albums = repos.catalog.searchAlbums(q, limit);
      const artists = repos.catalog.searchArtists(q, limit);

      return reply.status(200).send({
        query: q,
        artists,
        albums,
        tracks,
      });
    },
  );

  // Playlists (multi-user ownership + public sharing)
  function buildPlaylistDetailEntries(
    playlistId: string,
  ): PlaylistDetailEntry[] {
    const rawEntries = repos.playlists.listEntries(playlistId);
    const detailed: PlaylistDetailEntry[] = [];
    for (const entry of rawEntries) {
      try {
        const track = repos.catalog.getTrackById(entry.trackId);
        if (track.deletedAt === null) {
          detailed.push({ entry, track });
        }
      } catch {
        // Ignore missing track
      }
    }
    return detailed;
  }

  app.get(
    '/api/v1/playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const playlists = repos.playlists.listAccessibleForUser(ctx.user.id);
      return reply.status(200).send({ playlists });
    },
  );

  app.post(
    '/api/v1/playlists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = CreatePlaylistRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const playlist = repos.playlists.createPlaylist({
        ownerUserId: ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== ctx.user.id && !playlist.isPublic) {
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
      const ctx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== ctx.user.id) {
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
      const ctx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== ctx.user.id) {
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
      const ctx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== ctx.user.id) {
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

      const track = repos.catalog.getTrackById(parsed.data.trackId);
      if (track.deletedAt !== null) {
        throw new NotFoundError(`Track ${track.id} not found`);
      }

      const entry = repos.playlists.addTrack(playlist.id, track.id);
      return reply.status(201).send({ entry, track });
    },
  );

  app.put<{ Params: { id: string } }>(
    '/api/v1/playlists/:id/tracks/order',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== ctx.user.id) {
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
      const ctx = authenticateRequest(request);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (playlist.ownerUserId !== ctx.user.id) {
        throw new ForbiddenError('Only the playlist owner can remove tracks');
      }

      repos.playlists.removeEntry(playlist.id, request.params.entryId);
      return reply.status(200).send({ status: 'removed' });
    },
  );

  // Favorites (per-user)
  app.get(
    '/api/v1/favorites',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const favorites = repos.favorites.listForUser(ctx.user.id);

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
      const ctx = authenticateRequest(request);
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
        userId: ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const parsedType = FavoriteEntityTypeSchema.safeParse(
        request.params.entityType,
      );
      if (!parsedType.success) {
        throw new ValidationError('Invalid favorite entityType');
      }

      repos.favorites.unstar(
        ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const parsed = HistoryListQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid history limit parameter');
      }

      const rawEntries = repos.playHistory.listForUser(
        ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const parsed = RecordPlayRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const track = repos.catalog.getTrackById(parsed.data.trackId);
      const entry = repos.playHistory.recordPlay({
        userId: ctx.user.id,
        trackId: track.id,
        completed: parsed.data.completed,
        positionMs: parsed.data.positionMs,
        clientName: parsed.data.clientName ?? null,
      });

      const enqueued = enqueueListenBrainzScrobbleIfEnabled({
        userId: ctx.user.id,
        trackId: track.id,
        playedAtIso: entry.playedAt,
        completed: entry.completed,
        config,
        repos,
      });
      if (enqueued) {
        // Attempt background delivery; failures stay in scrobble_queue for retry
        await flushScrobbleQueue({
          userId: ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const parsed = ListeningStatsQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const stats = repos.stats.getListeningStats(ctx.user.id, {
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
      const ctx = authenticateRequest(request);
      const status = getUserScrobbleStatus(ctx.user.id, config, repos);
      return reply.status(200).send(status);
    },
  );

  app.put(
    '/api/v1/scrobbling/settings',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = UpdateUserScrobbleSettingsRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      repos.scrobbling.upsertSettings(
        ctx.user.id,
        {
          ...(parsed.data.listenbrainzEnabled !== undefined
            ? { listenbrainzEnabled: parsed.data.listenbrainzEnabled }
            : {}),
          ...(parsed.data.listenbrainzToken !== undefined
            ? { listenbrainzToken: parsed.data.listenbrainzToken }
            : {}),
          ...(parsed.data.listenbrainzBaseUrl !== undefined
            ? { listenbrainzBaseUrl: parsed.data.listenbrainzBaseUrl }
            : {}),
        },
        config.LISTENBRAINZ_BASE_URL,
      );

      const status = getUserScrobbleStatus(ctx.user.id, config, repos);
      return reply.status(200).send(status);
    },
  );

  app.post(
    '/api/v1/scrobbling/playing-now',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = ScrobblePlayingNowRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const result = await submitListenBrainzPlayingNow({
        userId: ctx.user.id,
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
      const ctx = authenticateRequest(request);
      const result = await flushScrobbleQueue({
        userId: ctx.user.id,
        ignoreBackoffDelay: true,
        config,
        repos,
      });
      return reply.status(200).send(result);
    },
  );

  // Shared Listening Sessions (Jam)
  app.get(
    '/api/v1/jams',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const items = jamManager.listSessionsForUser(ctx.user.id);
      return reply.status(200).send({ items });
    },
  );

  app.post(
    '/api/v1/jams',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = CreateJamSessionRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.createSession({
        name: parsed.data.name,
        hostUserId: ctx.user.id,
        initialTrackIds: parsed.data.initialTrackIds,
        currentTrackId: parsed.data.currentTrackId,
        invitedUserIds: parsed.data.invitedUserIds,
        isPlaying: parsed.data.isPlaying,
        positionMs: parsed.data.positionMs,
        partyPermissions: parsed.data.partyPermissions,
      });

      return reply.status(201).send({ session });
    },
  );

  app.post(
    '/api/v1/jams/join',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = JoinJamByCodeRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.joinByInviteCode({
        userId: ctx.user.id,
        inviteCode: parsed.data.inviteCode,
      });

      return reply.status(200).send({ session });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/jams/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const session = jamManager.getAuthorizedSession(
        request.params.id,
        ctx.user.id,
      );
      return reply.status(200).send({ session });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/jams/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      jamManager.closeSession({
        sessionId: request.params.id,
        actorUserId: ctx.user.id,
      });
      return reply.status(200).send({ closed: true });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/invite',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = InviteJamUserRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      let targetUserId = parsed.data.userId;
      if (!targetUserId && parsed.data.username) {
        const userByUsername = repos.users.findUserByUsername(
          parsed.data.username,
        );
        if (!userByUsername) {
          throw new NotFoundError(
            `User '${parsed.data.username}' not found on this server`,
          );
        }
        targetUserId = userByUsername.id;
      }

      if (!targetUserId) {
        throw new ValidationError('Target user is required');
      }

      const session = jamManager.inviteUser({
        sessionId: request.params.id,
        actorUserId: ctx.user.id,
        targetUserId,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/join',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = JoinJamSessionRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.joinSession({
        sessionId: request.params.id,
        userId: ctx.user.id,
        inviteCode: parsed.data.inviteCode,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/leave',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const result = jamManager.leaveSession({
        sessionId: request.params.id,
        userId: ctx.user.id,
      });

      return reply.status(200).send(result);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/host',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = TransferJamHostRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.transferHost({
        sessionId: request.params.id,
        actorUserId: ctx.user.id,
        newHostUserId: parsed.data.newHostUserId,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/control',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = JamControlActionSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.applyControl({
        sessionId: request.params.id,
        actorUserId: ctx.user.id,
        control: parsed.data,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/suggestions',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = SuggestJamTrackRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const suggestion = jamManager.suggestTrack({
        sessionId: request.params.id,
        userId: ctx.user.id,
        trackId: parsed.data.trackId,
        note: parsed.data.note,
      });

      return reply.status(201).send({ suggestion });
    },
  );

  app.post<{ Params: { id: string; suggestionId: string } }>(
    '/api/v1/jams/:id/suggestions/:suggestionId/resolve',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = ResolveJamSuggestionRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.resolveSuggestion({
        sessionId: request.params.id,
        suggestionId: request.params.suggestionId,
        actorUserId: ctx.user.id,
        decision: parsed.data.decision,
        playNext: parsed.data.playNext,
      });

      return reply.status(200).send({ session });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/jams/:id/events',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      jamManager.attachSseClient({
        sessionId: request.params.id,
        userId: ctx.user.id,
        rawResponse: reply.raw,
      });
      return reply.hijack();
    },
  );

  // Party Mode Admin Configuration & Guest QR Endpoints
  app.put<{ Params: { id: string } }>(
    '/api/v1/jams/:id/party-permissions',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = UpdatePartyPermissionsRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.updatePartyPermissions({
        sessionId: request.params.id,
        actorUserId: ctx.user.id,
        updates: parsed.data,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string; guestId: string } }>(
    '/api/v1/jams/:id/party-guests/:guestId/manage',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = ManagePartyGuestRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.managePartyGuest({
        sessionId: request.params.id,
        actorUserId: ctx.user.id,
        guestId: request.params.guestId,
        action: parsed.data.action,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { inviteCode: string } }>(
    '/api/v1/party/:inviteCode/join',
    async (request, reply) => {
      const parsed = JoinPartyGuestRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const result = jamManager.joinPartyGuest({
        inviteCode: request.params.inviteCode,
        nickname: parsed.data.nickname,
        guestId: parsed.data.guestId,
      });

      return reply.status(200).send(result);
    },
  );

  app.get<{
    Params: { inviteCode: string };
    Querystring: { guestId?: string; q?: string };
  }>('/api/v1/party/:inviteCode/state', async (request, reply) => {
    const result = jamManager.getPartyGuestState({
      inviteCode: request.params.inviteCode,
      guestId: request.query.guestId,
      searchQuery: request.query.q,
    });
    return reply.status(200).send(result);
  });

  app.post<{ Params: { inviteCode: string } }>(
    '/api/v1/party/:inviteCode/action',
    async (request, reply) => {
      const parsed = PartyGuestActionRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const result = jamManager.applyPartyGuestAction({
        inviteCode: request.params.inviteCode,
        request: parsed.data,
      });

      return reply.status(200).send(result);
    },
  );

  // Per-User Web Audio Effect Presets
  app.get(
    '/api/v1/audio-presets',
    { preHandler: requireAuth },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const customPresets = repos.audioPresets.listByUser(ctx.user.id);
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
      const ctx = authenticateRequest(request);
      const parsed = CreateCustomAudioPresetRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }
      const preset = repos.audioPresets.create({
        userId: ctx.user.id,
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
      const ctx = authenticateRequest(request);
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
        actorUserId: ctx.user.id,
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
      const ctx = authenticateRequest(request);
      repos.audioPresets.delete({
        id: request.params.id,
        actorUserId: ctx.user.id,
      });
      return reply.status(200).send({ deleted: true });
    },
  );

  // Cover Art Serving (album ID or track ID, with size variants and path-traversal guard)
  const CoverQuerySchema = z.object({
    size: z.enum(['128', '256', '512', 'original']).optional().default('512'),
    apiKey: z.string().optional(),
  });

  app.get<{ Params: { id: string } }>(
    '/api/v1/cover/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsedQuery = CoverQuerySchema.safeParse(request.query ?? {});
      if (!parsedQuery.success) {
        throw new ValidationError('Invalid cover art size parameter');
      }

      const entityId = request.params.id;
      let coverArtFilename: string | null;

      try {
        const album = repos.catalog.getAlbumById(entityId);
        coverArtFilename = album.coverArtPath;
      } catch {
        try {
          const track = repos.catalog.getTrackById(entityId);
          coverArtFilename = track.coverArtPath;
          if (!coverArtFilename && track.albumId) {
            const album = repos.catalog.getAlbumById(track.albumId);
            coverArtFilename = album.coverArtPath;
          }
        } catch {
          throw new NotFoundError(`Cover art for ${entityId} not found`);
        }
      }

      if (!coverArtFilename) {
        throw new NotFoundError(`No cover art available for ${entityId}`);
      }

      const { filePath, contentType } = resolveCoverVariantPath(
        config.COVER_CACHE_DIR,
        coverArtFilename,
        parsedQuery.data.size,
      );

      const stat = fs.statSync(filePath);
      const etag = `"cov-${path.basename(filePath)}-${String(stat.size)}"`;

      if (request.headers['if-none-match'] === etag) {
        return reply.status(304).send();
      }

      reply.header('Content-Type', contentType);
      reply.header('Content-Length', String(stat.size));
      reply.header('ETag', etag);
      reply.header('Cache-Control', 'private, max-age=86400');

      return reply.status(200).send(fs.createReadStream(filePath));
    },
  );

  const AUDIO_EXTENSIONS = new Set([
    '.flac',
    '.wav',
    '.mp3',
    '.ogg',
    '.opus',
    '.m4a',
    '.aac',
    '.alac',
    '.aiff',
    '.wv',
  ]);

  const FORBIDDEN_SYSTEM_PREFIXES = [
    '/etc',
    '/proc',
    '/sys',
    '/dev',
    '/root',
    '/bin',
    '/sbin',
    '/usr',
    '/boot',
    '/var/log',
    '/windows',
    '/system32',
  ];

  function countAudioFilesOneLevel(dirPath: string): number {
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      let count = 0;
      for (const entry of entries) {
        if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (AUDIO_EXTENSIONS.has(ext)) {
            count += 1;
          }
        }
      }
      return count;
    } catch {
      return 0;
    }
  }

  function resolveInsideMediaRoot(
    mediaRootConfig: string,
    rawSubpath: string,
  ): {
    realMediaRoot: string;
    realTarget: string;
    relativePath: string;
  } {
    if (rawSubpath.includes('\0')) {
      throw new ForbiddenError('Path contains forbidden null byte');
    }

    const absMediaRoot = path.resolve(mediaRootConfig);
    fs.mkdirSync(absMediaRoot, { recursive: true });
    const realMediaRoot = fs.realpathSync(absMediaRoot);

    const trimmed = rawSubpath.trim();
    const rawSegments = trimmed.split(/[\\/]+/);
    if (rawSegments.includes('..')) {
      throw new ForbiddenError(
        'Path traversal outside MEDIA_ROOT is forbidden',
      );
    }

    const candidate =
      trimmed === '' || trimmed === '.' || trimmed === '/'
        ? realMediaRoot
        : path.isAbsolute(trimmed)
          ? path.resolve(trimmed)
          : path.resolve(realMediaRoot, trimmed);

    const relCandidate = path.relative(realMediaRoot, candidate);
    if (
      relCandidate === '..' ||
      relCandidate.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relCandidate)
    ) {
      throw new ForbiddenError(
        'Requested directory escapes configured MEDIA_ROOT',
      );
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(candidate);
    } catch {
      throw new NotFoundError(
        'Requested directory does not exist in MEDIA_ROOT',
      );
    }

    if (!stat.isDirectory()) {
      throw new ValidationError('Requested path is not a directory');
    }

    const realTarget = fs.realpathSync(candidate);
    const relReal = path.relative(realMediaRoot, realTarget);
    if (
      relReal === '..' ||
      relReal.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relReal)
    ) {
      throw new ForbiddenError(
        'Symbolic link target escapes configured MEDIA_ROOT',
      );
    }

    const normalizedRel =
      relReal === '' ? '' : relReal.split(path.sep).join('/');

    return {
      realMediaRoot,
      realTarget,
      relativePath: normalizedRel,
    };
  }

  const BrowseFsQuerySchema = z.object({
    path: z.string().optional().default(''),
  });

  app.get(
    '/api/v1/admin/fs/browse',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const parsed = BrowseFsQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid browse path query');
      }

      const { realMediaRoot, realTarget, relativePath } =
        resolveInsideMediaRoot(config.MEDIA_ROOT, parsed.data.path);

      const parentRelativePath =
        relativePath === ''
          ? null
          : path.posix.dirname(relativePath) === '.'
            ? ''
            : path.posix.dirname(relativePath);

      const entries = fs.readdirSync(realTarget, { withFileTypes: true });
      const directories: Array<{
        name: string;
        fullPath: string;
        relativePath: string;
        audioFileCount: number;
      }> = [];

      for (const entry of entries) {
        if (entry.name.startsWith('.')) {
          continue;
        }
        if (!entry.isDirectory() && !entry.isSymbolicLink()) {
          continue;
        }
        const childCandidate = path.join(realTarget, entry.name);
        try {
          const childStat = fs.statSync(childCandidate);
          if (!childStat.isDirectory()) {
            continue;
          }
          const childReal = fs.realpathSync(childCandidate);
          const childRel = path.relative(realMediaRoot, childReal);
          if (
            childRel === '..' ||
            childRel.startsWith(`..${path.sep}`) ||
            path.isAbsolute(childRel)
          ) {
            continue;
          }
          const normalizedChildRel = childRel.split(path.sep).join('/');
          directories.push({
            name: entry.name,
            fullPath: childReal,
            relativePath: normalizedChildRel,
            audioFileCount: countAudioFilesOneLevel(childReal),
          });
        } catch {
          // Skip unreadable or broken symlink entries
        }
      }

      directories.sort((a, b) => a.name.localeCompare(b.name));

      return reply.status(200).send({
        mediaRoot: realMediaRoot,
        currentPath: realTarget,
        relativePath,
        parentRelativePath,
        audioFileCount: countAudioFilesOneLevel(realTarget),
        directories,
      });
    },
  );

  // Admin: Library Management & Scan Control
  app.get(
    '/api/v1/admin/libraries',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const libraries = repos.libraries.listLibraries();
      return reply.status(200).send({ libraries });
    },
  );

  app.post(
    '/api/v1/admin/libraries',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = CreateLibraryRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const rawRoot = parsed.data.rootPath.trim();
      if (rawRoot.includes('\0') || rawRoot.split(/[\\/]+/).includes('..')) {
        throw new ForbiddenError(
          'Library rootPath contains forbidden traversal segments',
        );
      }

      const candidateRoot = path.isAbsolute(rawRoot)
        ? path.resolve(rawRoot)
        : path.resolve(config.MEDIA_ROOT, rawRoot);

      const normalizedRawPosix = rawRoot
        .replace(/\\/g, '/')
        .replace(/\/+$/, '')
        .toLowerCase();
      const normalizedCandidatePosix = candidateRoot
        .replace(/\\/g, '/')
        .replace(/^[a-zA-Z]:/, '')
        .replace(/\/+$/, '')
        .toLowerCase();

      for (const prefix of FORBIDDEN_SYSTEM_PREFIXES) {
        const lowerPrefix = prefix.toLowerCase();
        if (
          normalizedRawPosix === lowerPrefix ||
          normalizedRawPosix.startsWith(`${lowerPrefix}/`) ||
          normalizedCandidatePosix === lowerPrefix ||
          normalizedCandidatePosix.startsWith(`${lowerPrefix}/`)
        ) {
          throw new ForbiddenError(
            `Library rootPath '${candidateRoot}' is a restricted system directory`,
          );
        }
      }

      let resolvedRoot = candidateRoot;
      if (fs.existsSync(candidateRoot)) {
        const stat = fs.statSync(candidateRoot);
        if (!stat.isDirectory()) {
          throw new ValidationError('Library rootPath must be a directory');
        }
        resolvedRoot = fs.realpathSync(candidateRoot);
      }

      const library = repos.libraries.createLibrary({
        name: parsed.data.name,
        rootPath: resolvedRoot,
        isEnabled: parsed.data.isEnabled,
      });

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.library_created',
        targetType: 'library',
        targetId: library.id,
        ipAddress: request.ip,
        metadata: { name: library.name, rootPath: library.rootPath },
      });

      return reply.status(201).send({ library });
    },
  );

  const UpdateLibraryBodySchema = z.object({
    isEnabled: z.boolean(),
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/admin/libraries/:id',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = UpdateLibraryBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Boolean isEnabled field is required');
      }

      const updated = repos.libraries.setEnabled(
        request.params.id,
        parsed.data.isEnabled,
      );

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.library_updated',
        targetType: 'library',
        targetId: updated.id,
        ipAddress: request.ip,
        metadata: { name: updated.name, isEnabled: updated.isEnabled },
      });

      return reply.status(200).send({ library: updated });
    },
  );

  app.post(
    '/api/v1/admin/libraries/demo',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const demoRoot = path.resolve(config.MEDIA_ROOT, 'demo-studio-library');
      fs.mkdirSync(demoRoot, { recursive: true });

      const demoFixtures = [
        {
          relPath: 'Kiasmos/Blurred Studio Sessions/01 - Looped Horizon.wav',
          title: 'Looped Horizon',
          artists: ['Kiasmos', 'Ólafur Arnalds'],
          albumArtist: 'Kiasmos',
          album: 'Blurred Studio Sessions',
          trackNumber: 1,
          discNumber: 1,
          year: 2024,
          genres: ['Electronic', 'Ambient'],
          durationMs: 4200,
          frequencyHz: 440,
          chordFrequenciesHz: [220, 261.63, 329.63], // A minor
          pulseBpm: 122,
          amplitudeScale: 0.45,
          replaygainTrackGainDb: -4.2,
          replaygainTrackPeak: 0.912,
          lyrics:
            '[ar:Kiasmos]\n[ti:Looped Horizon]\n[00:00.00]Warm analog pulse across the northern bay\n[00:01.40]Drifting sub-bass under glacial skies\n[00:02.80]Echoes folding into midnight tape',
          sidecarLrc: null,
        },
        {
          relPath: 'Kiasmos/Blurred Studio Sessions/02 - Burnt Tape Dub.wav',
          title: 'Burnt Tape Dub',
          artists: ['Kiasmos'],
          albumArtist: 'Kiasmos',
          album: 'Blurred Studio Sessions',
          trackNumber: 2,
          discNumber: 1,
          year: 2024,
          genres: ['Electronic', 'Minimal'],
          durationMs: 3800,
          frequencyHz: 523.25,
          chordFrequenciesHz: [220, 261.63, 329.63, 440], // A minor
          pulseBpm: 124,
          amplitudeScale: 0.5,
          replaygainTrackGainDb: -3.8,
          replaygainTrackPeak: 0.945,
          lyrics: undefined,
          sidecarLrc:
            '[ar:Kiasmos]\n[ti:Burnt Tape Dub]\n[00:00.00]Saturated reel-to-reel dub delay\n[00:01.30]Filtered transients in the control room\n[00:02.50]Fading out into warm hiss',
        },
        {
          relPath: 'Nils Frahm/Tripping With Nils/01 - Enters.wav',
          title: 'Enters',
          artists: ['Nils Frahm'],
          albumArtist: 'Nils Frahm',
          album: 'Tripping With Nils',
          trackNumber: 1,
          discNumber: 1,
          year: 2021,
          genres: ['Modern Classical', 'Ambient'],
          durationMs: 4500,
          frequencyHz: 329.63,
          chordFrequenciesHz: [261.63, 329.63, 392.0], // C major
          pulseBpm: 96,
          amplitudeScale: 0.3,
          replaygainTrackGainDb: -5.1,
          replaygainTrackPeak: 0.884,
          lyrics:
            '[ar:Nils Frahm]\n[ti:Enters]\n[00:00.00]Felt hammers softly strike the upright strings\n[00:01.50]Resonance blooming through the wooden hall\n[00:03.00]Stillness between every arpeggio',
          sidecarLrc: null,
        },
        {
          relPath: 'Nils Frahm/Tripping With Nils/02 - Sunson (Live Cut).wav',
          title: 'Sunson (Live Cut)',
          artists: ['Nils Frahm'],
          albumArtist: 'Nils Frahm',
          album: 'Tripping With Nils',
          trackNumber: 2,
          discNumber: 2,
          year: 2021,
          genres: ['Modern Classical', 'Electronic'],
          durationMs: 4000,
          frequencyHz: 392.0,
          chordFrequenciesHz: [196.0, 246.94, 293.66], // G major
          pulseBpm: 128,
          amplitudeScale: 0.48,
          replaygainTrackGainDb: -4.6,
          replaygainTrackPeak: 0.901,
          lyrics: undefined,
          sidecarLrc: null,
        },
        {
          relPath: 'Hania Rani/On Giacometti/01 - Spring.wav',
          title: 'Spring',
          artists: ['Hania Rani'],
          albumArtist: 'Hania Rani',
          album: 'On Giacometti',
          trackNumber: 1,
          discNumber: 1,
          year: 2023,
          genres: ['Modern Classical', 'Piano'],
          durationMs: 4600,
          frequencyHz: 293.66,
          chordFrequenciesHz: [261.63, 329.63, 392.0], // C major
          pulseBpm: 92,
          amplitudeScale: 0.26,
          replaygainTrackGainDb: -6.0,
          replaygainTrackPeak: 0.85,
          lyrics:
            '[ar:Hania Rani]\n[ti:Spring]\n[00:00.00]Morning light across the alpine studio\n[00:01.60]Delicate piano harmonics in C major\n[00:03.10]Melting snow and quiet breath',
          sidecarLrc: null,
        },
      ];

      for (const item of demoFixtures) {
        const fullAudioPath = path.join(demoRoot, item.relPath);
        writeSyntheticAudioFile(fullAudioPath, {
          title: item.title,
          artists: item.artists,
          albumArtist: item.albumArtist,
          album: item.album,
          trackNumber: item.trackNumber,
          discNumber: item.discNumber,
          year: item.year,
          genres: item.genres,
          durationMs: item.durationMs,
          sampleRateHz: 48000,
          channels: 1,
          frequencyHz: item.frequencyHz,
          chordFrequenciesHz: item.chordFrequenciesHz,
          pulseBpm: item.pulseBpm,
          amplitudeScale: item.amplitudeScale,
          replaygainTrackGainDb: item.replaygainTrackGainDb,
          replaygainTrackPeak: item.replaygainTrackPeak,
          lyrics: item.lyrics,
        });
        if (item.sidecarLrc) {
          const lrcPath = fullAudioPath.replace(/\.wav$/i, '.lrc');
          fs.writeFileSync(lrcPath, item.sidecarLrc, 'utf8');
        }
      }

      const existing = repos.libraries
        .listLibraries()
        .find((lib) => lib.rootPath === demoRoot);
      const library =
        existing ??
        repos.libraries.createLibrary({
          name: 'Studio Reference Library (CC0)',
          rootPath: demoRoot,
          isEnabled: true,
        });

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.demo_library_seeded',
        targetType: 'library',
        targetId: library.id,
        ipAddress: request.ip,
        metadata: { rootPath: demoRoot, trackCount: demoFixtures.length },
      });

      const scanRun = await scanManager.triggerScan(library.id, ctx.user.id);
      if (analysisManager.isEnabled()) {
        void analysisManager.start();
      }
      return reply.status(201).send({ library, scanRun });
    },
  );

  const TriggerScanBodySchema = z.object({
    waitForCompletion: z.boolean().optional().default(false),
  });

  app.post<{ Params: { id: string } }>(
    '/api/v1/admin/libraries/:id/scan',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const library = repos.libraries.getLibraryById(request.params.id);
      const parsed = TriggerScanBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid scan options');
      }

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.scan_triggered',
        targetType: 'library',
        targetId: library.id,
        ipAddress: request.ip,
        metadata: { libraryName: library.name },
      });

      const scanPromise = scanManager.triggerScan(library.id, ctx.user.id);
      if (parsed.data.waitForCompletion) {
        const completedRun = await scanPromise;
        return reply.status(200).send({ scanRun: completedRun });
      }

      return reply.status(202).send({
        status: 'started',
        libraryId: library.id,
        progress: scanManager.getProgress(library.id),
      });
    },
  );

  app.get(
    '/api/v1/admin/scans',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const scanRuns = repos.scanRuns.listRecent(50);
      const libraries = repos.libraries.listLibraries();
      const activeProgress: Record<string, ScanProgressSnapshot> = {};
      for (const lib of libraries) {
        const snap = scanManager.getProgress(lib.id);
        if (snap) {
          activeProgress[lib.id] = snap;
        }
      }

      return reply.status(200).send({
        scanRuns,
        activeProgress,
      });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/admin/scans/:id',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const scanRun = repos.scanRuns.getById(request.params.id);
      return reply.status(200).send({ scanRun });
    },
  );

  // Admin: Settings
  app.get(
    '/api/v1/admin/settings',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      const settings = repos.settings.listSettings();
      return reply.status(200).send({ settings });
    },
  );

  const PutSettingBodySchema = z.object({
    value: z.unknown(),
  });

  app.put<{ Params: { key: string } }>(
    '/api/v1/admin/settings/:key',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const key = request.params.key.trim();
      if (!key || key === 'setup.locked') {
        throw new ValidationError(`Setting '${key}' cannot be modified`);
      }

      const parsed = PutSettingBodySchema.safeParse(request.body ?? {});
      if (!parsed.success || parsed.data.value === undefined) {
        throw new ValidationError('Setting value is required');
      }

      const setting = repos.settings.setSetting(
        key,
        parsed.data.value,
        ctx.user.id,
      );

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.setting_updated',
        targetType: 'setting',
        targetId: key,
        ipAddress: request.ip,
      });

      return reply.status(200).send({ setting });
    },
  );

  // Admin: Background Audio Feature Analysis Control
  app.get(
    '/api/v1/admin/analysis/status',
    { preHandler: requireAdmin },
    async (_request, reply) => {
      return reply.status(200).send({ status: analysisManager.getStatus() });
    },
  );

  const StartAnalysisBodySchema = z.object({
    waitForCompletion: z.boolean().optional().default(false),
    throttleMs: z.number().int().min(0).max(60000).optional(),
  });

  app.post(
    '/api/v1/admin/analysis/start',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      const parsed = StartAnalysisBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid analysis start parameters');
      }

      if (parsed.data.throttleMs !== undefined) {
        analysisManager.setThrottleMs(parsed.data.throttleMs);
      }

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.analysis_started',
        targetType: 'analysis',
        targetId: 'background_analyzer',
        ipAddress: request.ip,
      });

      const runPromise = analysisManager.start({ forceWhenDisabled: true });
      if (parsed.data.waitForCompletion) {
        const processedCount = await runPromise;
        return reply.status(200).send({
          processedCount,
          status: analysisManager.getStatus(),
        });
      }

      return reply.status(202).send({
        status: analysisManager.getStatus(),
      });
    },
  );

  app.post(
    '/api/v1/admin/analysis/pause',
    { preHandler: requireAdmin },
    async (request, reply) => {
      const ctx = authenticateRequest(request);
      analysisManager.pause();

      repos.auditLog.append({
        actorUserId: ctx.user.id,
        action: 'admin.analysis_paused',
        targetType: 'analysis',
        targetId: 'background_analyzer',
        ipAddress: request.ip,
      });

      return reply.status(200).send({
        status: analysisManager.getStatus(),
      });
    },
  );

  return {
    scanManager,
    analysisManager,
    jamManager,
  };
}
