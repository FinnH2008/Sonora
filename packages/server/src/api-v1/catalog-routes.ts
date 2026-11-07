import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  AlbumsListQuerySchema,
  buildOpenApiV1Spec,
  CursorPaginationQuerySchema,
  NotFoundError,
  SearchQuerySchema,
  SimilarTracksQuerySchema,
  type Track,
  TrackLyricsQuerySchema,
  TracksListQuerySchema,
  ValidationError,
} from '@sonora/core';
import { resolveTrackLyrics } from '../lyrics.js';
import {
  type ApiV1RouteContext,
  paginateSortedItems,
  resolveCoverVariantPath,
} from './shared.js';

export function registerCatalogAndCoverRoutes(ctx: ApiV1RouteContext): void {
  const {
    app,
    config,
    repos,
    requireAuth,
    analysisManager,
    ensureCatalogAnalyzedIfIdle,
  } = ctx;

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

      await ensureCatalogAnalyzedIfIdle();

      const similarResult = repos.audioFeatures.findSimilarTracks(
        track.id,
        parsedQuery.data.limit,
      );

      return reply.status(200).send(similarResult);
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
}
