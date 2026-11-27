import fs from 'node:fs';
import path from 'node:path';
import { ForbiddenError, NotFoundError, type Track } from '@sonora/core';
import {
  resolveAudioContentType,
  verifySafeLibraryFilePath,
} from '../stream.js';
import {
  buildContentDispositionAttachment,
  createStreamingZipArchive,
  sanitizeArchiveFilename,
  type ZipFileEntry,
} from '../zip-stream.js';
import {
  type ApiV1RouteContext,
  assertTrackLibraryAccess,
  resolveAllowedLibraries,
} from './shared.js';

function buildUniqueArchiveEntries(
  repos: ApiV1RouteContext['repos'],
  tracks: readonly Track[],
  allowedLibraryIds: string[] | null,
): ZipFileEntry[] {
  const entries: ZipFileEntry[] = [];
  const usedNames = new Set<string>();
  const libraryRoots = new Map<string, string>();

  for (let idx = 0; idx < tracks.length; idx += 1) {
    const track = tracks[idx];
    if (!track) continue;
    assertTrackLibraryAccess(allowedLibraryIds, track.libraryId);

    let rootPath = libraryRoots.get(track.libraryId);
    if (!rootPath) {
      const lib = repos.libraries.getLibraryById(track.libraryId);
      rootPath = lib.rootPath;
      libraryRoots.set(track.libraryId, rootPath);
    }

    let safePath: string;
    let stat: fs.Stats;
    try {
      safePath = verifySafeLibraryFilePath(track.filePath, rootPath);
      stat = fs.statSync(safePath);
      if (!stat.isFile()) continue;
    } catch {
      continue;
    }

    const ext = path.extname(safePath) || '.flac';
    const trackNum = track.trackNumber
      ? String(track.trackNumber).padStart(2, '0')
      : String(idx + 1).padStart(2, '0');
    const baseName = sanitizeArchiveFilename(`${trackNum} - ${track.title}`);
    let candidate = `${baseName}${ext}`;
    let dupCounter = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${baseName} (${String(dupCounter)})${ext}`;
      dupCounter += 1;
    }
    usedNames.add(candidate.toLowerCase());

    entries.push({
      archiveName: candidate,
      filePath: safePath,
      sizeBytes: stat.size,
      mtime: stat.mtime,
    });
  }

  return entries;
}

export function registerDownloadRoutes(ctx: ApiV1RouteContext): void {
  const { app, repos, authenticateRequest, requireAuth } = ctx;

  app.get<{ Params: { id: string } }>(
    '/api/v1/tracks/:id/download',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const allowedLibraryIds = resolveAllowedLibraries(repos, authCtx.user);
      const track = repos.catalog.getTrackById(request.params.id);
      assertTrackLibraryAccess(allowedLibraryIds, track.libraryId);

      const library = repos.libraries.getLibraryById(track.libraryId);
      const safePath = verifySafeLibraryFilePath(
        track.filePath,
        library.rootPath,
      );
      if (!fs.existsSync(safePath)) {
        throw new NotFoundError(
          'Audiodatei auf dem Datenträger nicht gefunden',
        );
      }
      const stat = fs.statSync(safePath);
      const ext = path.extname(safePath) || '.flac';
      const prefix = track.trackNumber
        ? `${String(track.trackNumber).padStart(2, '0')} - `
        : '';
      const filename = `${prefix}${track.title}${ext}`;
      const mimeType = resolveAudioContentType(track.codec, safePath);

      reply.header('Content-Type', mimeType);
      reply.header('Content-Length', String(stat.size));
      reply.header(
        'Content-Disposition',
        buildContentDispositionAttachment(filename),
      );
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'private, no-store');

      return reply.send(fs.createReadStream(safePath));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/albums/:id/download',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const allowedLibraryIds = resolveAllowedLibraries(repos, authCtx.user);
      const album = repos.catalog.getAlbumById(request.params.id);
      const tracks = repos.catalog.listActiveTracks({
        albumId: album.id,
        allowedLibraryIds: allowedLibraryIds ?? undefined,
        limit: 250,
        offset: 0,
      });

      const entries = buildUniqueArchiveEntries(
        repos,
        tracks,
        allowedLibraryIds,
      );
      const zipStream = createStreamingZipArchive(entries);
      const filename = `${sanitizeArchiveFilename(album.title)}.zip`;

      reply.header('Content-Type', 'application/zip');
      reply.header(
        'Content-Disposition',
        buildContentDispositionAttachment(filename),
      );
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'private, no-store');

      return reply.send(zipStream);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/playlists/:id/download',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const allowedLibraryIds = resolveAllowedLibraries(repos, authCtx.user);
      const playlist = repos.playlists.getPlaylistById(request.params.id);
      if (
        !playlist.isPublic &&
        playlist.ownerUserId !== authCtx.user.id &&
        authCtx.user.roleName !== 'admin'
      ) {
        throw new ForbiddenError('Kein Zugriff auf diese Playlist');
      }

      const rawEntries = repos.playlists.listEntries(playlist.id);
      const tracksById = repos.catalog.getActiveEnabledTracksByIds(
        rawEntries.map((entry) => entry.trackId),
      );
      const tracks: Track[] = [];
      for (const entry of rawEntries) {
        const track = tracksById.get(entry.trackId);
        if (track) {
          tracks.push(track);
        }
      }
      const entries = buildUniqueArchiveEntries(
        repos,
        tracks,
        allowedLibraryIds,
      );
      const zipStream = createStreamingZipArchive(entries);
      const filename = `${sanitizeArchiveFilename(playlist.name)}.zip`;

      reply.header('Content-Type', 'application/zip');
      reply.header(
        'Content-Disposition',
        buildContentDispositionAttachment(filename),
      );
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'private, no-store');

      return reply.send(zipStream);
    },
  );
}
