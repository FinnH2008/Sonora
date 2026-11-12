import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { type IPicture } from 'music-metadata';
import { resolveRealMediaPath } from './scanner.js';

const FALLBACK_COVER_FILENAMES = [
  'cover.jpg',
  'folder.jpg',
  'cover.jpeg',
  'folder.jpeg',
  'cover.png',
  'folder.png',
] as const;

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

    child.on('error', () => {
      resolve(false);
    });
    child.on('close', (code) => {
      resolve(code === 0 && fs.existsSync(targetPath));
    });
  });
}

export async function extractAndCacheCoverArt(options: {
  mediaRoot: string;
  trackRelativeDir: string;
  embeddedPictures: IPicture[] | undefined;
  coverCacheDir: string;
}): Promise<string | null> {
  const { mediaRoot, trackRelativeDir, embeddedPictures, coverCacheDir } =
    options;

  let imageBytes: Uint8Array | null = null;
  let ext = '.jpg';

  const firstEmbedded = embeddedPictures?.[0];
  if (firstEmbedded && firstEmbedded.data.byteLength > 0) {
    imageBytes = firstEmbedded.data;
    ext = extensionForMime(firstEmbedded.format);
  } else {
    for (const candidateName of FALLBACK_COVER_FILENAMES) {
      const candidateRel =
        trackRelativeDir === '' || trackRelativeDir === '.'
          ? candidateName
          : path.join(trackRelativeDir, candidateName);
      try {
        const safeFull = resolveRealMediaPath(mediaRoot, candidateRel);
        if (fs.existsSync(safeFull)) {
          const stat = await fs.promises.stat(safeFull);
          if (stat.isFile() && stat.size > 0 && stat.size <= 25 * 1024 * 1024) {
            imageBytes = await fs.promises.readFile(safeFull);
            ext = path.extname(candidateName).toLowerCase() || '.jpg';
            break;
          }
        }
      } catch {
        // Ignore escaping symlink or unreadable fallback cover candidate
      }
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
