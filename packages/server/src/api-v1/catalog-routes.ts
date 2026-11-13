import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  AlbumsListQuerySchema,
  ArtistsListQuerySchema,
  buildOpenApiV1Spec,
  decodePaginationCursor,
  encodePaginationCursor,
  FolderBrowseQuerySchema,
  GenresListQuerySchema,
  NotFoundError,
  type PaginatedResponse,
  SearchQuerySchema,
  SimilarTracksQuerySchema,
  TrackLyricsQuerySchema,
  TracksListQuerySchema,
  ValidationError,
} from '@sonora/core';
import { resolveTrackLyrics } from '../lyrics.js';
import { type ApiV1RouteContext, resolveCoverVariantPath } from './shared.js';

function parseSqlOffsetCursor(cursor: string | undefined): number {
  if (!cursor) {
    return 0;
  }
  const decoded = decodePaginationCursor(cursor);
  if (decoded.sortKey !== 'offset') {
    throw new ValidationError('Invalid pagination cursor');
  }
  const offset = Number(decoded.id);
  if (!Number.isInteger(offset) || offset < 0) {
    throw new ValidationError('Invalid pagination cursor');
  }
  return offset;
}

function buildOffsetPaginatedResult<T>(
  rowsWithLookahead: T[],
  offset: number,
  limit: number,
): PaginatedResponse<T> {
  const hasMore = rowsWithLookahead.length > limit;
  const items = hasMore ? rowsWithLookahead.slice(0, limit) : rowsWithLookahead;
  const nextCursor = hasMore
    ? encodePaginationCursor({
        sortKey: 'offset',
        id: String(offset + limit),
      })
    : null;
  return {
    items,
    nextCursor,
  };
}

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

  // Enabled Libraries & Relative Folder Browsing (Plex-parity multi-library view)
  app.get(
    '/api/v1/libraries',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const libraries = repos.libraries.listPublicLibrarySummaries();
      return reply.status(200).send({ libraries });
    },
  );

  app.get(
    '/api/v1/folders',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = FolderBrowseQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const result = repos.catalog.browseFolder({
        libraryId: parsed.data.libraryId,
        path: parsed.data.path,
      });
      return reply.status(200).send(result);
    },
  );

  // Catalog: Artists (SQL-filtered & sorted with SQL offset cursor pagination)
  app.get(
    '/api/v1/artists',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = ArtistsListQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const offset = parseSqlOffsetCursor(parsed.data.cursor);
      const limit = parsed.data.limit;
      const rows = repos.catalog.listArtists({
        libraryId: parsed.data.libraryId,
        q: parsed.data.q,
        sortBy: parsed.data.sortBy,
        limit: limit + 1,
        offset,
      });

      return reply
        .status(200)
        .send(buildOffsetPaginatedResult(rows, offset, limit));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/artists/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const artist = repos.catalog.getArtistById(request.params.id);
      if (!repos.catalog.hasActiveEnabledTracksForArtist(artist.id)) {
        throw new NotFoundError(`Artist ${artist.id} not found`);
      }
      const albums = repos.catalog.listAlbumsForArtist(artist.id);
      const tracks = repos.catalog.listTracksForArtist(artist.id);

      return reply.status(200).send({
        artist,
        albums,
        tracks,
      });
    },
  );

  // Catalog: Albums (SQL-filtered & sorted)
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

      const offset = parseSqlOffsetCursor(parsed.data.cursor);
      const limit = parsed.data.limit;
      const rows = repos.catalog.listAlbums({
        artistId: parsed.data.artistId,
        genreId: parsed.data.genreId,
        libraryId: parsed.data.libraryId,
        q: parsed.data.q,
        year: parsed.data.year,
        isCompilation: parsed.data.isCompilation,
        sortBy: parsed.data.sortBy,
        limit: limit + 1,
        offset,
      });

      return reply
        .status(200)
        .send(buildOffsetPaginatedResult(rows, offset, limit));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/albums/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const album = repos.catalog.getAlbumById(request.params.id);
      if (
        repos.catalog.hasAnyTracksForAlbum(album.id) &&
        !repos.catalog.hasActiveEnabledTracksForAlbum(album.id)
      ) {
        throw new NotFoundError(`Album ${album.id} not found`);
      }
      const artists = repos.catalog.getAlbumArtists(album.id);
      const tracks = repos.catalog.listTracksForAlbum(album.id);

      return reply.status(200).send({
        album,
        artists,
        tracks,
      });
    },
  );

  // Catalog: Tracks (SQL-filtered & sorted)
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

      const offset = parseSqlOffsetCursor(parsed.data.cursor);
      const limit = parsed.data.limit;
      const rows = repos.catalog.listActiveTracks({
        albumId: parsed.data.albumId,
        artistId: parsed.data.artistId,
        genreId: parsed.data.genreId,
        libraryId: parsed.data.libraryId,
        q: parsed.data.q,
        sortBy: parsed.data.sortBy,
        limit: limit + 1,
        offset,
      });

      return reply
        .status(200)
        .send(buildOffsetPaginatedResult(rows, offset, limit));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/tracks/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const track = repos.catalog.getActiveEnabledTrackById(request.params.id);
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
      const track = repos.catalog.getActiveEnabledTrackById(request.params.id);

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

      const track = repos.catalog.getActiveEnabledTrackById(request.params.id);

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

      ensureCatalogAnalyzedIfIdle();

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

      const track = repos.catalog.getActiveEnabledTrackById(request.params.id);
      const lyrics = await resolveTrackLyrics({
        trackId: track.id,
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
    async (request, reply) => {
      const parsed = GenresListQuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const genres = repos.catalog.listGenresWithCounts(parsed.data.libraryId);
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

      const { q, limit, libraryId } = parsed.data;
      const tracks = repos.catalog.searchTracks(q, limit, libraryId);
      const albums = repos.catalog.searchAlbums(q, limit, libraryId);
      const artists = repos.catalog.searchArtists(q, limit, libraryId);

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
        if (
          repos.catalog.hasAnyTracksForAlbum(album.id) &&
          !repos.catalog.hasActiveEnabledTracksForAlbum(album.id)
        ) {
          throw new NotFoundError(`Album ${album.id} not found`);
        }
        coverArtFilename = album.coverArtPath;
      } catch {
        try {
          const track = repos.catalog.getActiveEnabledTrackById(entityId);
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
