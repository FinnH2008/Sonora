import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type IPicture } from 'music-metadata';
import { resolveRealMediaPath } from './scanner.js';

const COVER_STEM_RANK: ReadonlyArray<string> = [
  'cover',
  'folder',
  'front',
  'album',
  'artwork',
  'poster',
  'thumb',
  'default',
];
const COVER_EXT_RANK: Record<string, number> = {
  '.jpg': 0,
  '.jpeg': 1,
  '.png': 2,
  '.webp': 3,
};
const FFMPEG_RESIZE_TIMEOUT_MS = 45_000;

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('webp')) return '.webp';
  return '.jpg';
}

function resizeCoverWithFfmpeg(
  sourcePath: string,
  targetPath: string,
  sizePx: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        sourcePath,
        '-vf',
        `scale=${String(sizePx)}:${String(sizePx)}:force_original_aspect_ratio=decrease`,
        '-frames:v',
        '1',
        targetPath,
      ],
      {
        shell: false,
        stdio: 'ignore',
      },
    );

    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };

    const timer = setTimeout(() => {
      if (!child.killed) {
        child.kill('SIGTERM');
        const forceTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            child.kill('SIGKILL');
          }
        }, 1000);
        forceTimer.unref();
      }
      finish(false);
    }, FFMPEG_RESIZE_TIMEOUT_MS);
    timer.unref();

    child.on('error', () => {
      finish(false);
    });
    child.on('close', (code) => {
      finish(code === 0 && fs.existsSync(targetPath));
    });
  });
}

async function findFallbackCoverInDirs(
  mediaRoot: string,
  trackRelativeDir: string,
  trackBasename?: string,
): Promise<{ bytes: Uint8Array; ext: string } | null> {
  const normalizedRel = trackRelativeDir
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
  const cleanRel = normalizedRel === '.' ? '' : normalizedRel;
  const candidateDirs: string[] = [cleanRel];
  if (cleanRel !== '') {
    const parent = path.posix.dirname(cleanRel);
    candidateDirs.push(parent === '.' ? '' : parent);
  }

  const normalizedTrackStem = trackBasename?.trim().toLowerCase() ?? '';

  for (let dirIdx = 0; dirIdx < candidateDirs.length; dirIdx += 1) {
    const relDir = candidateDirs[dirIdx] ?? '';
    let realDir: string;
    try {
      realDir = resolveRealMediaPath(mediaRoot, relDir === '' ? '.' : relDir);
    } catch {
      continue;
    }

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(realDir, { withFileTypes: true });
    } catch {
      continue;
    }

    const candidates: Array<{
      name: string;
      stemRank: number;
      extRank: number;
      ext: string;
    }> = [];

    const folderStem = path.posix.basename(relDir).trim().toLowerCase();

    for (const entry of entries) {
      if (!entry.isFile() && !entry.isSymbolicLink()) {
        continue;
      }
      const rawExt = path.extname(entry.name).toLowerCase();
      const extRank = COVER_EXT_RANK[rawExt];
      if (extRank === undefined) {
        continue;
      }
      const stem = path
        .basename(entry.name, path.extname(entry.name))
        .trim()
        .toLowerCase();
      if (!stem) {
        continue;
      }

      let stemRank = -1;
      if (
        dirIdx === 0 &&
        normalizedTrackStem.length > 0 &&
        stem === normalizedTrackStem
      ) {
        stemRank = 0;
      } else {
        const exactIdx = COVER_STEM_RANK.indexOf(stem);
        if (exactIdx !== -1) {
          stemRank = exactIdx + 1;
        } else if (folderStem.length > 0 && stem === folderStem) {
          stemRank = 20;
        } else if (
          stem.startsWith('cover') ||
          stem.startsWith('folder') ||
          stem.startsWith('front') ||
          stem.startsWith('albumart') ||
          stem.startsWith('artwork')
        ) {
          stemRank = stem.includes('small') ? 35 : 25;
        } else if (
          relDir !== '' &&
          !stem.startsWith('back') &&
          !stem.startsWith('inlay') &&
          !stem.startsWith('booklet')
        ) {
          // Any image file inside a dedicated album/artist subfolder
          stemRank = 50;
        }
      }

      if (stemRank === -1) {
        continue;
      }

      candidates.push({
        name: entry.name,
        stemRank,
        extRank,
        ext: rawExt === '.jpeg' ? '.jpg' : rawExt,
      });
    }

    candidates.sort((a, b) => {
      if (a.stemRank !== b.stemRank) return a.stemRank - b.stemRank;
      if (a.extRank !== b.extRank) return a.extRank - b.extRank;
      return a.name.localeCompare(b.name);
    });

    for (const candidate of candidates) {
      const candidateRel =
        relDir === ''
          ? candidate.name
          : path.posix.join(relDir, candidate.name);
      try {
        const safeFull = resolveRealMediaPath(mediaRoot, candidateRel);
        const stat = await fs.promises.stat(safeFull);
        if (stat.isFile() && stat.size > 0 && stat.size <= 25 * 1024 * 1024) {
          const bytes = await fs.promises.readFile(safeFull);
          if (bytes.byteLength > 0) {
            return { bytes, ext: candidate.ext };
          }
        }
      } catch {
        // Ignore escaping symlink or unreadable fallback cover candidate
      }
    }
  }

  return null;
}

export async function extractAndCacheCoverArt(options: {
  mediaRoot: string;
  trackRelativeDir: string;
  trackBasename?: string | undefined;
  embeddedPictures: IPicture[] | undefined;
  coverCacheDir: string;
  preferEmbeddedArt?: boolean | undefined;
}): Promise<string | null> {
  const {
    mediaRoot,
    trackRelativeDir,
    trackBasename,
    embeddedPictures,
    coverCacheDir,
    preferEmbeddedArt = true,
  } = options;

  let imageBytes: Uint8Array | null = null;
  let ext = '.jpg';

  const firstEmbedded = embeddedPictures?.[0];
  if (preferEmbeddedArt) {
    if (firstEmbedded && firstEmbedded.data.byteLength > 0) {
      imageBytes = firstEmbedded.data;
      ext = extensionForMime(firstEmbedded.format);
    } else {
      const fallback = await findFallbackCoverInDirs(
        mediaRoot,
        trackRelativeDir,
        trackBasename,
      );
      if (fallback) {
        imageBytes = fallback.bytes;
        ext = fallback.ext;
      }
    }
  } else {
    const fallback = await findFallbackCoverInDirs(
      mediaRoot,
      trackRelativeDir,
      trackBasename,
    );
    if (fallback) {
      imageBytes = fallback.bytes;
      ext = fallback.ext;
    } else if (firstEmbedded && firstEmbedded.data.byteLength > 0) {
      imageBytes = firstEmbedded.data;
      ext = extensionForMime(firstEmbedded.format);
    }
  }

  if (!imageBytes || imageBytes.byteLength === 0) {
    return null;
  }

  await fs.promises.mkdir(coverCacheDir, { recursive: true });
  const hash = crypto.createHash('sha256').update(imageBytes).digest('hex');

  const originalFilename = `${hash}-orig${ext}`;
  const originalPath = path.join(coverCacheDir, originalFilename);
  const thumb256Path = path.join(coverCacheDir, `${hash}-256.jpg`);
  const thumb512Path = path.join(coverCacheDir, `${hash}-512.jpg`);

  if (!fs.existsSync(originalPath)) {
    await fs.promises.writeFile(originalPath, imageBytes);
  }

  if (!fs.existsSync(thumb256Path)) {
    const ok256 = await resizeCoverWithFfmpeg(originalPath, thumb256Path, 256);
    if (!ok256 && imageBytes.byteLength <= 1024 * 1024) {
      await fs.promises.copyFile(originalPath, thumb256Path);
    }
  }

  if (!fs.existsSync(thumb512Path)) {
    const ok512 = await resizeCoverWithFfmpeg(originalPath, thumb512Path, 512);
    if (!ok512 && imageBytes.byteLength <= 1024 * 1024) {
      await fs.promises.copyFile(originalPath, thumb512Path);
    }
  }

  return originalFilename;
}
