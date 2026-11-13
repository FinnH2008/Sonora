import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  decodePaginationCursor,
  encodePaginationCursor,
  type EnvConfig,
  ForbiddenError,
  NotFoundError,
  type PaginatedResponse,
} from '@sonora/core';
import type { SonoraRepositories } from '@sonora/db';
import type {
  BackgroundAnalysisManager,
  BackgroundScanManager,
} from '@sonora/scanner';
import type { AuthContext } from '../auth.js';
import type { JamSessionManager } from '../jam.js';
import type { LibrarySyncService } from '../library-sync.js';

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
  let realCacheRoot: string;
  try {
    realCacheRoot = fs.realpathSync(coverCacheDir);
  } catch {
    throw new NotFoundError('Cover art cache directory does not exist');
  }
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
  librarySync?: LibrarySyncService;
}

export interface ApiV1RouteContext {
  app: FastifyInstance;
  config: EnvConfig;
  repos: SonoraRepositories;
  authenticateRequest: (request: FastifyRequest) => AuthContext;
  requireAuth: (request: FastifyRequest) => Promise<void>;
  requireAdmin: (request: FastifyRequest) => Promise<void>;
  scanManager: BackgroundScanManager;
  analysisManager: BackgroundAnalysisManager;
  jamManager: JamSessionManager;
  librarySync?: LibrarySyncService | undefined;
  ensureCatalogAnalyzedIfIdle: () => void;
}
