import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import {
  type AudioCodec,
  type ScanFileError,
  type ScanRun,
  ValidationError,
} from '@sonora/core';
import type { SonoraRepositories } from '@sonora/db';
import { extractAndCacheCoverArt } from './cover.js';

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.flac',
  '.mp3',
  '.m4a',
  '.mp4',
  '.aac',
  '.alac',
  '.ogg',
  '.oga',
  '.opus',
  '.wav',
  '.aiff',
  '.aif',
  '.wv',
  '.ape',
  '.dsf',
  '.dff',
  '.wma',
  '.mka',
]);

/**
 * Resolves a relative media path against mediaRoot while enforcing strict
 * path-traversal and null-byte protection.
 */
export function resolveSafeMediaPath(
  mediaRoot: string,
  relativePath: string,
): string {
  if (mediaRoot.includes('\0') || relativePath.includes('\0')) {
    throw new ValidationError('File path must not contain null bytes');
  }

  if (path.isAbsolute(relativePath)) {
    throw new ValidationError('Relative media path must not be absolute');
  }

  const resolvedRoot = path.resolve(mediaRoot);
  const resolvedTarget = path.resolve(resolvedRoot, relativePath);
  const rel = path.relative(resolvedRoot, resolvedTarget);

  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new ValidationError('Path traversal outside media root is forbidden');
  }

  return resolvedTarget;
}

/**
 * Resolves a relative media path and verifies its canonical target (or parent
 * directory when missing) stays inside the canonical media root.
 */
export function resolveRealMediaPath(
  mediaRoot: string,
  relativePath: string,
): string {
  const safeTarget = resolveSafeMediaPath(mediaRoot, relativePath);
  const resolvedRoot = path.resolve(mediaRoot);
  if (!fs.existsSync(resolvedRoot)) {
    return safeTarget;
  }

  const canonicalRoot = fs.realpathSync(resolvedRoot);
  const candidate = fs.existsSync(safeTarget)
    ? safeTarget
    : path.dirname(safeTarget);
  if (!fs.existsSync(candidate)) {
    return safeTarget;
  }

  const canonicalCandidate = fs.realpathSync(candidate);
  const rel = path.relative(canonicalRoot, canonicalCandidate);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new ValidationError(
      'Symlink target points outside library media root',
    );
  }

  return candidate === safeTarget ? canonicalCandidate : safeTarget;
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function computeFileSha256(fullPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(fullPath);
    stream.on('data', (chunk) => {
      hash.update(chunk);
    });
    stream.on('error', (err) => {
      reject(err);
    });
    stream.on('end', () => {
      resolve(hash.digest('hex'));
    });
  });
}

function classifyCodec(
  ext: string,
  metadataCodec: string | undefined,
): { codec: AudioCodec; container: string } {
  const lowerCodec = (metadataCodec ?? '').toLowerCase();
  const lowerExt = ext.toLowerCase();

  if (lowerCodec.includes('flac') || lowerExt === '.flac') {
    return { codec: 'flac', container: 'FLAC' };
  }
  if (
    lowerCodec.includes('mpeg') ||
    lowerCodec.includes('mp3') ||
    lowerExt === '.mp3'
  ) {
    return { codec: 'mp3', container: 'MPEG' };
  }
  if (lowerCodec.includes('opus') || lowerExt === '.opus') {
    return { codec: 'opus', container: 'Ogg/Opus' };
  }
  if (lowerCodec.includes('vorbis') || lowerExt === '.ogg') {
    return { codec: 'vorbis', container: 'Ogg' };
  }
  if (lowerCodec.includes('alac') || lowerExt === '.alac') {
    return { codec: 'aac', container: 'ALAC' };
  }
  if (
    lowerCodec.includes('aac') ||
    lowerCodec.includes('mp4') ||
    lowerExt === '.m4a' ||
    lowerExt === '.aac'
  ) {
    return { codec: 'aac', container: 'M4A/AAC' };
  }
  if (lowerCodec.includes('aiff') || lowerExt === '.aiff') {
    return { codec: 'wav', container: 'AIFF' };
  }
  if (lowerCodec.includes('wavpack') || lowerExt === '.wv') {
    return { codec: 'wav', container: 'WavPack' };
  }
  return { codec: 'wav', container: 'WAV' };
}

function splitArtistNames(
  artistsArray: string[] | undefined,
  artistSingle: string | undefined,
  albumArtist?: string | undefined,
): string[] {
  const rawSource =
    artistsArray && artistsArray.length > 0
      ? artistsArray
      : artistSingle
        ? [artistSingle]
        : [];

  const normalizedAlbumArtist = albumArtist?.trim().toLowerCase() ?? '';
  const mergedSource: string[] = [];
  for (let i = 0; i < rawSource.length; i += 1) {
    const curr = rawSource[i] ?? '';
    const next = rawSource[i + 1];
    if (next !== undefined) {
      const joined = `${curr}/${next}`;
      const isAcDcSplit =
        curr.trim().toUpperCase() === 'AC' &&
        /^DC(?:\b|\s|$)/i.test(next.trim());
      const matchesAlbumArtistSlash =
        normalizedAlbumArtist.includes('/') &&
        joined.trim().toLowerCase().startsWith(normalizedAlbumArtist) &&
        (joined.trim().length === normalizedAlbumArtist.length ||
          /\s/.test(joined.trim().charAt(normalizedAlbumArtist.length)));

      if (isAcDcSplit || matchesAlbumArtistSlash) {
        mergedSource.push(joined);
        i += 1;
        continue;
      }
    }
    mergedSource.push(curr);
  }

  const result: string[] = [];
  for (const item of mergedSource) {
    const parts = item
      .split(/\s*(?:;\s*|\s+\/\s+|\s+(?:feat\.|ft\.)\s+)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (!result.includes(part)) {
        result.push(part);
      }
    }
  }
  return result.length > 0 ? result : ['Unknown Artist'];
}

export interface DiscoveredAudioFile {
  relativePath: string;
  fullPath: string;
  sizeBytes: number;
  mtimeMs: number;
}

/**
 * Walks a mediaRoot directory asynchronously, enforcing path-traversal and
 * symlink-loop protection via canonical realpath tracking.
 */
export async function walkLibraryAudioFiles(
  mediaRoot: string,
  options: { signal?: AbortSignal } = {},
): Promise<{ files: DiscoveredAudioFile[]; errors: ScanFileError[] }> {
  const resolvedRoot = path.resolve(mediaRoot);
  if (options.signal?.aborted) {
    return { files: [], errors: [] };
  }

  let rootStat: fs.Stats;
  try {
    rootStat = await fs.promises.stat(resolvedRoot);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code ?? 'ENOENT';
    const message =
      code === 'EACCES' || code === 'EPERM'
        ? `Keine Leseberechtigung für '${resolvedRoot}' (${code}) – bitte Dateirechte für den Container-Benutzer prüfen.`
        : `Ordnerpfad '${resolvedRoot}' existiert im Container/Server nicht (${code}) – in Docker wird dein Host-Musikordner normalerweise unter '/music' eingebunden.`;
    return {
      files: [],
      errors: [{ filePath: resolvedRoot, error: message }],
    };
  }

  if (!rootStat.isDirectory()) {
    return {
      files: [],
      errors: [
        {
          filePath: resolvedRoot,
          error: `Pfad '${resolvedRoot}' ist kein Verzeichnis.`,
        },
      ],
    };
  }

  const canonicalRoot = await fs.promises.realpath(resolvedRoot);
  const visitedDirectories = new Set<string>();
  const discovered: DiscoveredAudioFile[] = [];
  const errors: ScanFileError[] = [];

  async function walkDir(currentRelDir: string): Promise<void> {
    if (options.signal?.aborted) {
      return;
    }
    const fullDir =
      currentRelDir === ''
        ? resolvedRoot
        : resolveSafeMediaPath(resolvedRoot, currentRelDir);

    let canonicalDir: string;
    try {
      canonicalDir = await fs.promises.realpath(fullDir);
    } catch (err) {
      errors.push({
        filePath: currentRelDir || '.',
        error: `Cannot resolve realpath: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    const relToRoot = path.relative(canonicalRoot, canonicalDir);
    if (
      relToRoot === '..' ||
      relToRoot.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relToRoot)
    ) {
      errors.push({
        filePath: currentRelDir || '.',
        error: 'Symlink target points outside library media root',
      });
      return;
    }

    if (visitedDirectories.has(canonicalDir)) {
      // Symlink loop detected — skip silently without hanging
      return;
    }
    visitedDirectories.add(canonicalDir);

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(fullDir, { withFileTypes: true });
    } catch (err) {
      errors.push({
        filePath: currentRelDir || '.',
        error: `Failed to read directory: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (options.signal?.aborted) {
        return;
      }
      const entryRelPath =
        currentRelDir === ''
          ? entry.name
          : path.posix.join(
              currentRelDir.split(path.sep).join(path.posix.sep),
              entry.name,
            );

      const safeFullPath = resolveSafeMediaPath(resolvedRoot, entryRelPath);

      try {
        const stat = await fs.promises.stat(safeFullPath);
        if (stat.isDirectory()) {
          await walkDir(entryRelPath);
        } else if (stat.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
            const canonicalFile = await fs.promises.realpath(safeFullPath);
            const fileRelToRoot = path.relative(canonicalRoot, canonicalFile);
            if (
              fileRelToRoot === '..' ||
              fileRelToRoot.startsWith(`..${path.sep}`) ||
              path.isAbsolute(fileRelToRoot)
            ) {
              errors.push({
                filePath: entryRelPath,
                error: 'Symlink target points outside library media root',
              });
              continue;
            }
            discovered.push({
              relativePath: entryRelPath,
              fullPath: safeFullPath,
              sizeBytes: stat.size,
              mtimeMs: Math.trunc(stat.mtimeMs),
            });
          }
        }
      } catch (err) {
        errors.push({
          filePath: entryRelPath,
          error: `Filesystem stat failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }

      await yieldEventLoop();
    }
  }

  await walkDir('');
  return { files: discovered, errors };
}

export interface ScanProgressSnapshot {
  scanRunId: string;
  libraryId: string;
  status: 'running' | 'completed' | 'failed';
  filesScanned: number;
  totalFilesDiscovered: number;
  tracksAdded: number;
  tracksUpdated: number;
  tracksMoved: number;
  tracksSoftDeleted: number;
  errors: ScanFileError[];
}

export interface ScanLibraryOptions {
  triggeredByUserId?: string | null;
  coverCacheDir?: string;
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgressSnapshot) => void;
}

export async function scanLibrary(
  repos: SonoraRepositories,
  libraryId: string,
  options: ScanLibraryOptions = {},
): Promise<ScanRun> {
  const library = repos.libraries.getLibraryById(libraryId);
  const coverCacheDir = options.coverCacheDir ?? path.resolve('./data/covers');

  const scanRun = repos.scanRuns.startScanRun({
    libraryId,
    triggeredByUserId: options.triggeredByUserId ?? null,
  });

  const stats = {
    filesScanned: 0,
    tracksAdded: 0,
    tracksUpdated: 0,
    tracksMoved: 0,
    tracksSoftDeleted: 0,
    errors: [] as ScanFileError[],
  };

  try {
    const { files: discoveredFiles, errors: walkErrors } =
      await walkLibraryAudioFiles(
        library.rootPath,
        options.signal ? { signal: options.signal } : {},
      );
    stats.errors.push(...walkErrors);

    if (options.signal?.aborted) {
      stats.errors.push({
        filePath: '.',
        error: 'Scan aborted due to server shutdown',
      });
      return repos.scanRuns.finishScanRun(scanRun.id, 'failed', stats);
    }

    if (discoveredFiles.length === 0 && walkErrors.length > 0) {
      if (options.onProgress) {
        options.onProgress({
          scanRunId: scanRun.id,
          libraryId,
          status: 'failed',
          filesScanned: 0,
          totalFilesDiscovered: 0,
          tracksAdded: 0,
          tracksUpdated: 0,
          tracksMoved: 0,
          tracksSoftDeleted: 0,
          errors: [...stats.errors],
        });
      }
      return repos.scanRuns.finishScanRun(scanRun.id, 'failed', stats);
    }

    const existingTracks = repos.catalog.listTracksForLibrary(libraryId, true);
    const existingByPath = new Map(
      existingTracks.map((track) => [track.filePath, track]),
    );
    const discoveredPathsSet = new Set(
      discoveredFiles.map((f) => f.relativePath),
    );

    // Tracks that are currently missing from their recorded path on disk, indexed by size:sha256 for O(1) move detection
    const missingBySizeHash = new Map<string, typeof existingTracks>();
    for (const track of existingTracks) {
      if (!discoveredPathsSet.has(track.filePath)) {
        const key = `${track.fileSizeBytes}:${track.fileHashSha256}`;
        const bucket = missingBySizeHash.get(key);
        if (bucket) {
          bucket.push(track);
        } else {
          missingBySizeHash.set(key, [track]);
        }
      }
    }
    const claimedMoveTrackIds = new Set<string>();
    const activeSeenTrackIds = new Set<string>();

    const emitProgress = () => {
      if (options.onProgress) {
        options.onProgress({
          scanRunId: scanRun.id,
          libraryId,
          status: 'running',
          filesScanned: stats.filesScanned,
          totalFilesDiscovered: discoveredFiles.length,
          tracksAdded: stats.tracksAdded,
          tracksUpdated: stats.tracksUpdated,
          tracksMoved: stats.tracksMoved,
          tracksSoftDeleted: stats.tracksSoftDeleted,
          errors: [...stats.errors],
        });
      }
    };

    emitProgress();

    for (const file of discoveredFiles) {
      if (options.signal?.aborted) {
        stats.errors.push({
          filePath: '.',
          error: 'Scan aborted due to server shutdown',
        });
        return repos.scanRuns.finishScanRun(scanRun.id, 'failed', stats);
      }

      stats.filesScanned += 1;

      try {
        if (file.sizeBytes === 0) {
          throw new ValidationError('Audio file is empty (0 bytes)');
        }

        const existingAtPath = existingByPath.get(file.relativePath);

        // Fast incremental skip if path, size, and mtime match an active track
        if (
          existingAtPath &&
          existingAtPath.deletedAt === null &&
          existingAtPath.fileSizeBytes === file.sizeBytes &&
          existingAtPath.fileMtimeMs === file.mtimeMs
        ) {
          activeSeenTrackIds.add(existingAtPath.id);
          emitProgress();
          await yieldEventLoop();
          continue;
        }

        const fileHashSha256 = await computeFileSha256(file.fullPath);

        // Check if this is a moved file (new path on disk matching a missing track's size + sha256)
        if (!existingAtPath) {
          const moveCandidates =
            missingBySizeHash.get(`${file.sizeBytes}:${fileHashSha256}`) ?? [];
          const movedCandidate = moveCandidates.find(
            (candidate) => !claimedMoveTrackIds.has(candidate.id),
          );

          if (movedCandidate) {
            claimedMoveTrackIds.add(movedCandidate.id);
            activeSeenTrackIds.add(movedCandidate.id);
            repos.catalog.moveTrackPath(
              movedCandidate.id,
              file.relativePath,
              file.mtimeMs,
            );
            stats.tracksMoved += 1;
            emitProgress();
            await yieldEventLoop();
            continue;
          }
        }

        // Parse tags and technical stream info via music-metadata
        const metadata = await parseFile(file.fullPath, {
          duration: true,
          skipCovers: false,
        });

        const durationSeconds = metadata.format.duration ?? 0;
        if (!metadata.format.codec && durationSeconds <= 0) {
          throw new ValidationError('Unrecognized or corrupt audio stream');
        }

        const ext = path.extname(file.relativePath);
        const { codec, container } = classifyCodec(ext, metadata.format.codec);
        const durationMs = Math.max(0, Math.round(durationSeconds * 1000));

        const common = metadata.common;
        const parsedArtistNames = splitArtistNames(
          common.artists,
          common.artist,
          common.albumartist,
        );
        const isCompilation = Boolean(common.compilation);
        const albumArtistName =
          common.albumartist?.trim() ||
          (isCompilation
            ? 'Various Artists'
            : (parsedArtistNames[0] ?? 'Unknown Artist'));

        const mainArtistsInput = parsedArtistNames.map((name, idx) => ({
          name,
          mbid: idx === 0 ? (common.musicbrainz_artistid?.[0] ?? null) : null,
        }));

        const albumArtistInput = {
          name: albumArtistName,
          mbid: common.musicbrainz_albumartistid?.[0] ?? null,
        };

        // Extract and cache cover art (embedded or folder.jpg/cover.jpg)
        const trackRelDir = path.posix.dirname(file.relativePath);
        const cachedCoverPath = await extractAndCacheCoverArt({
          mediaRoot: library.rootPath,
          trackRelativeDir: trackRelDir === '.' ? '' : trackRelDir,
          embeddedPictures: common.picture,
          coverCacheDir,
        });

        const albumTitle = common.album?.trim() || 'Unknown Album';
        const fallbackTitle = path.basename(
          file.relativePath,
          path.extname(file.relativePath),
        );
        const trackTitle = common.title?.trim() || fallbackTitle;

        let embeddedLyrics: string | undefined;
        if (common.lyrics && common.lyrics.length > 0) {
          const firstLyric: unknown = common.lyrics[0];
          if (typeof firstLyric === 'string' && firstLyric.trim().length > 0) {
            embeddedLyrics = firstLyric.trim();
          } else if (
            firstLyric &&
            typeof firstLyric === 'object' &&
            'text' in firstLyric &&
            typeof (firstLyric as { text?: unknown }).text === 'string'
          ) {
            embeddedLyrics = (firstLyric as { text: string }).text.trim();
          }
        }
        if (!embeddedLyrics && metadata.native) {
          for (const tagList of Object.values(metadata.native)) {
            for (const tag of tagList) {
              const tagIdUpper = tag.id.toUpperCase();
              if (
                tagIdUpper === 'USLT' ||
                tagIdUpper === 'SYLT' ||
                tagIdUpper === 'LYRICS' ||
                tagIdUpper === 'UNSYNCEDLYRICS' ||
                tagIdUpper === 'TXXX:LYRICS'
              ) {
                if (
                  typeof tag.value === 'string' &&
                  tag.value.trim().length > 0
                ) {
                  embeddedLyrics = tag.value.trim();
                  break;
                } else if (
                  tag.value &&
                  typeof tag.value === 'object' &&
                  'text' in tag.value &&
                  typeof (tag.value as { text?: unknown }).text === 'string'
                ) {
                  embeddedLyrics = (tag.value as { text: string }).text.trim();
                  break;
                }
              }
            }
            if (embeddedLyrics) break;
          }
        }

        const composerInputs = (common.composer ?? [])
          .map((compName) => compName.trim())
          .filter(Boolean)
          .map((name) => ({ name }));

        const splitGenres =
          common.genre && common.genre.length > 0
            ? common.genre
                .flatMap((g) => g.split(/[;/]/))
                .map((g) => g.trim())
                .filter(Boolean)
            : [];

        const upsertedTrack = repos.catalog.ingestScannedTrack({
          mainArtists: mainArtistsInput,
          albumArtist: albumArtistInput,
          album: {
            title: albumTitle,
            releaseYear: common.year ?? null,
            isCompilation,
            mbid: common.musicbrainz_albumid ?? null,
            mbReleaseGroupId: common.musicbrainz_releasegroupid ?? null,
            coverArtPath: cachedCoverPath,
            replaygainAlbumGain: common.replaygain_album_gain?.dB ?? null,
            replaygainAlbumPeak: common.replaygain_album_peak?.ratio ?? null,
          },
          track: {
            libraryId,
            title: trackTitle,
            trackNumber: common.track.no ?? null,
            discNumber:
              common.disk.no && common.disk.no >= 1 ? common.disk.no : 1,
            durationMs,
            filePath: file.relativePath,
            fileSizeBytes: file.sizeBytes,
            fileMtimeMs: file.mtimeMs,
            fileHashSha256,
            codec,
            container,
            bitrateKbps: metadata.format.bitrate
              ? Math.round(metadata.format.bitrate / 1000)
              : null,
            sampleRateHz: metadata.format.sampleRate ?? null,
            channels: metadata.format.numberOfChannels ?? null,
            bitsPerSample: metadata.format.bitsPerSample ?? null,
            mbid: common.musicbrainz_recordingid ?? null,
            mbReleaseTrackId: common.musicbrainz_trackid ?? null,
            replaygainTrackGain: common.replaygain_track_gain?.dB ?? null,
            replaygainTrackPeak: common.replaygain_track_peak?.ratio ?? null,
            replaygainAlbumGain: common.replaygain_album_gain?.dB ?? null,
            replaygainAlbumPeak: common.replaygain_album_peak?.ratio ?? null,
            rawTags: {
              comment: common.comment,
              composer: common.composer,
              isrc: common.isrc,
              ...(embeddedLyrics ? { lyrics: embeddedLyrics } : {}),
            },
            coverArtPath: cachedCoverPath,
          },
          composers: composerInputs,
          genres: splitGenres,
        });

        activeSeenTrackIds.add(upsertedTrack.id);
        if (existingAtPath && existingAtPath.deletedAt === null) {
          stats.tracksUpdated += 1;
        } else {
          stats.tracksAdded += 1;
        }
      } catch (err) {
        stats.errors.push({
          filePath: file.relativePath,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      if (stats.filesScanned % 25 === 0) {
        repos.scanRuns.updateProgress(scanRun.id, stats);
      }
      emitProgress();
      await yieldEventLoop();
    }

    // Soft-delete any previously active track that is no longer present and was not moved
    for (const track of existingTracks) {
      if (
        track.deletedAt === null &&
        !activeSeenTrackIds.has(track.id) &&
        !claimedMoveTrackIds.has(track.id)
      ) {
        repos.catalog.softDeleteTrack(track.id);
        stats.tracksSoftDeleted += 1;
      }
    }

    if (stats.tracksSoftDeleted > 0) {
      repos.catalog.pruneOrphanedEntities();
    }

    repos.libraries.markScanned(libraryId);
    const finished = repos.scanRuns.finishScanRun(
      scanRun.id,
      'completed',
      stats,
    );

    if (options.onProgress) {
      options.onProgress({
        scanRunId: scanRun.id,
        libraryId,
        status: 'completed',
        filesScanned: stats.filesScanned,
        totalFilesDiscovered: discoveredFiles.length,
        tracksAdded: stats.tracksAdded,
        tracksUpdated: stats.tracksUpdated,
        tracksMoved: stats.tracksMoved,
        tracksSoftDeleted: stats.tracksSoftDeleted,
        errors: [...stats.errors],
      });
    }

    return finished;
  } catch (err) {
    stats.errors.push({
      filePath: '.',
      error: err instanceof Error ? err.message : String(err),
    });
    return repos.scanRuns.finishScanRun(scanRun.id, 'failed', stats);
  }
}

export class BackgroundScanManager {
  private readonly activeScans = new Map<string, Promise<ScanRun>>();
  private readonly abortControllers = new Map<string, AbortController>();
  private readonly latestProgress = new Map<string, ScanProgressSnapshot>();

  constructor(
    private readonly repos: SonoraRepositories,
    private readonly coverCacheDir?: string,
  ) {}

  public isScanning(libraryId: string): boolean {
    return this.activeScans.has(libraryId);
  }

  public getProgress(libraryId: string): ScanProgressSnapshot | null {
    return this.latestProgress.get(libraryId) ?? null;
  }

  public stopAll(): void {
    for (const controller of this.abortControllers.values()) {
      controller.abort();
    }
  }

  public async shutdown(timeoutMs = 5000): Promise<void> {
    this.stopAll();
    if (this.activeScans.size === 0) {
      return;
    }
    await Promise.race([
      Promise.allSettled(Array.from(this.activeScans.values())),
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        timer.unref();
      }),
    ]);
  }

  public triggerScan(
    libraryId: string,
    triggeredByUserId?: string | null,
  ): Promise<ScanRun> {
    const existing = this.activeScans.get(libraryId);
    if (existing) {
      return existing;
    }

    const controller = new AbortController();
    this.abortControllers.set(libraryId, controller);

    const scanOptions: ScanLibraryOptions = {
      triggeredByUserId: triggeredByUserId ?? null,
      signal: controller.signal,
      onProgress: (snapshot) => {
        this.latestProgress.set(libraryId, snapshot);
      },
    };
    if (this.coverCacheDir !== undefined) {
      scanOptions.coverCacheDir = this.coverCacheDir;
    }

    const promise = scanLibrary(this.repos, libraryId, scanOptions).finally(
      () => {
        this.abortControllers.delete(libraryId);
        this.activeScans.delete(libraryId);
      },
    );

    this.activeScans.set(libraryId, promise);
    return promise;
  }
}
