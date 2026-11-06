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
import type { SonoraRepositories, TrackArtistCreditInput } from '@sonora/db';
import { extractAndCacheCoverArt } from './cover.js';

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.flac',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.wav',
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
  if (
    lowerCodec.includes('aac') ||
    lowerCodec.includes('mp4') ||
    lowerCodec.includes('alac') ||
    lowerExt === '.m4a' ||
    lowerExt === '.aac'
  ) {
    return { codec: 'aac', container: 'M4A/AAC' };
  }
  return { codec: 'wav', container: 'WAV' };
}

function splitArtistNames(
  artistsArray: string[] | undefined,
  artistSingle: string | undefined,
): string[] {
  const source =
    artistsArray && artistsArray.length > 0
      ? artistsArray
      : artistSingle
        ? [artistSingle]
        : [];

  const result: string[] = [];
  for (const item of source) {
    const parts = item
      .split(/\s*(?:\/|;|feat\.|ft\.)\s*/i)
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
): Promise<{ files: DiscoveredAudioFile[]; errors: ScanFileError[] }> {
  const resolvedRoot = path.resolve(mediaRoot);
  if (!fs.existsSync(resolvedRoot)) {
    return { files: [], errors: [] };
  }

  const canonicalRoot = await fs.promises.realpath(resolvedRoot);
  const visitedDirectories = new Set<string>();
  const discovered: DiscoveredAudioFile[] = [];
  const errors: ScanFileError[] = [];

  async function walkDir(currentRelDir: string): Promise<void> {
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
      await walkLibraryAudioFiles(library.rootPath);
    stats.errors.push(...walkErrors);

    const existingTracks = repos.catalog.listTracksForLibrary(libraryId, true);
    const existingByPath = new Map(
      existingTracks.map((track) => [track.filePath, track]),
    );
    const discoveredPathsSet = new Set(
      discoveredFiles.map((f) => f.relativePath),
    );

    // Tracks that are currently missing from their recorded path on disk
    // (candidates for move detection if their hash+size appears at a new path)
    const missingCandidateTracks = existingTracks.filter(
      (track) => !discoveredPathsSet.has(track.filePath),
    );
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
      stats.filesScanned += 1;

      try {
        if (file.sizeBytes === 0) {
          throw new Error('Audio file is empty (0 bytes)');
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
          const movedCandidate = missingCandidateTracks.find(
            (candidate) =>
              !claimedMoveTrackIds.has(candidate.id) &&
              candidate.fileSizeBytes === file.sizeBytes &&
              candidate.fileHashSha256 === fileHashSha256,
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
          throw new Error('Unrecognized or corrupt audio stream');
        }

        const ext = path.extname(file.relativePath);
        const { codec, container } = classifyCodec(ext, metadata.format.codec);
        const durationMs = Math.max(0, Math.round(durationSeconds * 1000));

        const common = metadata.common;
        const parsedArtistNames = splitArtistNames(
          common.artists,
          common.artist,
        );
        const isCompilation = Boolean(common.compilation);
        const albumArtistName =
          common.albumartist?.trim() ||
          (isCompilation
            ? 'Various Artists'
            : (parsedArtistNames[0] ?? 'Unknown Artist'));

        // Upsert artists
        const mainArtists = parsedArtistNames.map((name, idx) =>
          repos.catalog.upsertArtist({
            name,
            mbid: idx === 0 ? (common.musicbrainz_artistid?.[0] ?? null) : null,
          }),
        );

        const primaryArtist = mainArtists[0];
        const albumArtist =
          albumArtistName === primaryArtist?.name
            ? primaryArtist
            : repos.catalog.upsertArtist({
                name: albumArtistName,
                mbid: common.musicbrainz_albumartistid?.[0] ?? null,
              });

        // Extract and cache cover art (embedded or folder.jpg/cover.jpg)
        const trackRelDir = path.posix.dirname(file.relativePath);
        const cachedCoverPath = await extractAndCacheCoverArt({
          mediaRoot: library.rootPath,
          trackRelativeDir: trackRelDir === '.' ? '' : trackRelDir,
          embeddedPictures: common.picture,
          coverCacheDir,
        });

        const albumTitle = common.album?.trim() || 'Unknown Album';
        const album = repos.catalog.upsertAlbum({
          title: albumTitle,
          albumArtistId: albumArtist?.id ?? null,
          releaseYear: common.year ?? null,
          isCompilation,
          mbid: common.musicbrainz_albumid ?? null,
          mbReleaseGroupId: common.musicbrainz_releasegroupid ?? null,
          coverArtPath: cachedCoverPath,
          replaygainAlbumGain: common.replaygain_album_gain?.dB ?? null,
          replaygainAlbumPeak: common.replaygain_album_peak?.ratio ?? null,
        });

        if (albumArtist) {
          repos.catalog.setAlbumArtists(album.id, [
            { artistId: albumArtist.id, position: 0 },
          ]);
        }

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

        const upsertedTrack = repos.catalog.upsertTrack({
          libraryId,
          albumId: album.id,
          primaryArtistId: primaryArtist?.id ?? null,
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
        });

        const credits: TrackArtistCreditInput[] = mainArtists.map(
          (artist, index) => ({
            artistId: artist.id,
            role: index === 0 ? 'main' : 'featured',
            position: index,
          }),
        );

        if (common.composer && common.composer.length > 0) {
          for (const compName of common.composer) {
            const trimmedComp = compName.trim();
            if (trimmedComp) {
              const compArtist = repos.catalog.upsertArtist({
                name: trimmedComp,
              });
              credits.push({
                artistId: compArtist.id,
                role: 'composer',
                position: credits.length,
              });
            }
          }
        }

        repos.catalog.setTrackArtists(upsertedTrack.id, credits);

        if (common.genre && common.genre.length > 0) {
          const splitGenres = common.genre
            .flatMap((g) => g.split(/[;/]/))
            .map((g) => g.trim())
            .filter(Boolean);
          repos.catalog.setTrackGenres(upsertedTrack.id, splitGenres);
        }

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

      repos.scanRuns.updateProgress(scanRun.id, stats);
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

  public triggerScan(
    libraryId: string,
    triggeredByUserId?: string | null,
  ): Promise<ScanRun> {
    const existing = this.activeScans.get(libraryId);
    if (existing) {
      return existing;
    }

    const scanOptions: ScanLibraryOptions = {
      triggeredByUserId: triggeredByUserId ?? null,
      onProgress: (snapshot) => {
        this.latestProgress.set(libraryId, snapshot);
      },
    };
    if (this.coverCacheDir !== undefined) {
      scanOptions.coverCacheDir = this.coverCacheDir;
    }

    const promise = scanLibrary(this.repos, libraryId, scanOptions).finally(
      () => {
        this.activeScans.delete(libraryId);
      },
    );

    this.activeScans.set(libraryId, promise);
    return promise;
  }
}
