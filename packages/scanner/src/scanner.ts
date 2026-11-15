import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { type IAudioMetadata, parseFile } from 'music-metadata';
import {
  type AudioCodec,
  type ScanFileError,
  type ScanRun,
  ValidationError,
} from '@sonora/core';
import type { SonoraRepositories } from '@sonora/db';
import { extractAndCacheCoverArt } from './cover.js';

const execFileAsync = promisify(execFile);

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

interface InferredPathMetadata {
  artist: string | null;
  album: string | null;
  title: string;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
}

function cleanFolderAlbumTitle(rawAlbum: string): {
  album: string;
  year: number | null;
} {
  let text = rawAlbum.trim();
  let year: number | null = null;

  const leadingYearMatch = /^(19\d{2}|20\d{2})\s*[-._]\s*(.+)$/.exec(text);
  if (leadingYearMatch?.[1] && leadingYearMatch[2]) {
    year = Number.parseInt(leadingYearMatch[1], 10);
    text = leadingYearMatch[2].trim();
  }

  const bracketYearMatch = /[([]\s*(19\d{2}|20\d{2})\s*[)\]]/.exec(text);
  if (bracketYearMatch?.[1]) {
    year ??= Number.parseInt(bracketYearMatch[1], 10);
    text = text.replace(bracketYearMatch[0], ' ').trim();
  }

  text = text
    .replace(
      /\s*[([]\s*(?:flac|mp3|aac|alac|wav|ogg|opus|web|cd|vinyl|deluxe|remaster(?:ed)?|\d{2}[-/]\d{2,3}|\d{3}\s*kbps)[^)\]]*[)\]]/gi,
      ' ',
    )
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { album: text || rawAlbum.trim(), year };
}

function inferPathMetadataFallback(relativePath: string): InferredPathMetadata {
  const normalized = relativePath.split(path.sep).join(path.posix.sep);
  const segments = normalized.split('/').filter(Boolean);
  const ext = path.posix.extname(normalized);
  const rawBase = path.posix.basename(normalized, ext).trim();

  const dirSegments = segments.slice(0, -1);
  let discNumber: number | null = null;
  let effectiveDirs = dirSegments;

  const lastDir = dirSegments[dirSegments.length - 1];
  if (lastDir) {
    const discMatch = /^(?:cd|disc|disk)\s*0*(\d+)$/i.exec(lastDir.trim());
    if (discMatch?.[1]) {
      discNumber = Number.parseInt(discMatch[1], 10);
      effectiveDirs = dirSegments.slice(0, -1);
    }
  }

  let album: string | null = null;
  let artist: string | null = null;
  let year: number | null = null;

  if (effectiveDirs.length >= 2) {
    const rawAlbumDir = effectiveDirs[effectiveDirs.length - 1]?.trim() || null;
    artist = effectiveDirs[effectiveDirs.length - 2]?.trim() || null;
    if (rawAlbumDir) {
      const cleaned = cleanFolderAlbumTitle(rawAlbumDir);
      album = cleaned.album;
      year = cleaned.year;
    }
  } else if (effectiveDirs.length === 1) {
    const singleDir = effectiveDirs[0]?.trim() || null;
    if (singleDir) {
      if (singleDir.includes(' - ')) {
        const sepIdx = singleDir.indexOf(' - ');
        const left = singleDir.slice(0, sepIdx).trim();
        const right = singleDir.slice(sepIdx + 3).trim();
        if (left && right && !/^\d+$/.test(left)) {
          artist = left;
          const cleaned = cleanFolderAlbumTitle(right);
          album = cleaned.album;
          year = cleaned.year;
        } else {
          const cleaned = cleanFolderAlbumTitle(singleDir);
          album = cleaned.album;
          year = cleaned.year;
        }
      } else {
        const cleaned = cleanFolderAlbumTitle(singleDir);
        album = cleaned.album;
        year = cleaned.year;
      }
    }
  }

  if (
    album &&
    artist &&
    album.toLowerCase().startsWith(`${artist.toLowerCase()} - `)
  ) {
    const stripped = album.slice(artist.length + 3).trim();
    if (stripped) {
      album = stripped;
    }
  }

  let trackNumber: number | null = null;
  let restTitle = rawBase;

  const discTrackMatch =
    /^0*(\d{1,2})\s*[-.]\s*0*(\d{1,3})(?:\s*[-._]\s*|\s+)(.+)$/.exec(rawBase);
  if (discTrackMatch?.[1] && discTrackMatch[2] && discTrackMatch[3]) {
    const parsedDisc = Number.parseInt(discTrackMatch[1], 10);
    const parsedTrack = Number.parseInt(discTrackMatch[2], 10);
    if (
      parsedDisc >= 1 &&
      parsedDisc <= 99 &&
      parsedTrack >= 1 &&
      parsedTrack <= 999
    ) {
      discNumber ??= parsedDisc;
      trackNumber = parsedTrack;
      restTitle = discTrackMatch[3].trim();
    }
  } else {
    const trackPrefixMatch = /^0*(\d{1,3})(?:\s*[-._]\s*|\s+)(.+)$/.exec(
      rawBase,
    );
    if (trackPrefixMatch?.[1] && trackPrefixMatch[2]) {
      const parsedNo = Number.parseInt(trackPrefixMatch[1], 10);
      if (parsedNo >= 1 && parsedNo <= 999) {
        trackNumber = parsedNo;
        restTitle = trackPrefixMatch[2].trim();
      }
    }
  }

  if (restTitle.includes(' - ')) {
    const sepIdx = restTitle.indexOf(' - ');
    const left = restTitle.slice(0, sepIdx).trim();
    const right = restTitle.slice(sepIdx + 3).trim();
    if (left && right && /[a-zA-Z\u00C0-\u024F]/.test(left)) {
      if (!artist) {
        artist = left;
        restTitle = right;
      } else if (left.toLowerCase() === artist.toLowerCase()) {
        restTitle = right;
      }
    }
  }

  return {
    artist,
    album,
    title: restTitle || rawBase || 'Unbekannter Titel',
    trackNumber,
    discNumber,
    year,
  };
}

interface CueTrackEntry {
  trackNumber: number | null;
  title: string | null;
  artist: string | null;
  fileStem: string | null;
}

interface FolderSidecarMetadata {
  artist: string | null;
  albumArtist: string | null;
  album: string | null;
  year: number | null;
  genres: string[];
  mbAlbumId: string | null;
  mbReleaseGroupId: string | null;
  mbArtistId: string | null;
  cueTracks: CueTrackEntry[];
}

interface TrackSidecarMetadata {
  title: string | null;
  artist: string | null;
  albumArtist: string | null;
  album: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  genres: string[];
  lyrics: string | null;
  mbAlbumId: string | null;
  mbReleaseGroupId: string | null;
  mbArtistId: string | null;
  mbRecordingId: string | null;
}

function decodeBasicXmlEntities(input: string): string {
  const withoutCdata = input
    .trim()
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1');
  return withoutCdata
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .trim();
}

function extractXmlTags(rawText: string, tagName: string): string[] {
  const results: string[] = [];
  const lower = rawText.toLowerCase();
  const openPrefix = `<${tagName.toLowerCase()}`;
  const closeTag = `</${tagName.toLowerCase()}>`;
  let cursor = 0;
  let cachedCloseIdx = -2;

  while (cursor < lower.length) {
    const openIdx = lower.indexOf(openPrefix, cursor);
    if (openIdx === -1) break;

    const afterNameChar = lower.charAt(openIdx + openPrefix.length);
    if (afterNameChar !== '>' && !/\s/.test(afterNameChar)) {
      cursor = openIdx + openPrefix.length;
      continue;
    }

    const openEndIdx = rawText.indexOf('>', openIdx + openPrefix.length);
    if (openEndIdx === -1) break;

    if (rawText.charAt(openEndIdx - 1) === '/') {
      cursor = openEndIdx + 1;
      continue;
    }

    if (cachedCloseIdx === -2 || cachedCloseIdx < openEndIdx + 1) {
      cachedCloseIdx = lower.indexOf(closeTag, openEndIdx + 1);
    }
    if (cachedCloseIdx === -1) break;

    const closeIdx = cachedCloseIdx;
    const rawInner = rawText.slice(openEndIdx + 1, closeIdx);
    const val = decodeBasicXmlEntities(rawInner);
    if (val.length > 0 && !/<[a-zA-Z/]/.test(val)) {
      results.push(val);
    }

    cursor = closeIdx + closeTag.length;
    cachedCloseIdx = -2;
  }

  return results;
}

function parseNfoText(rawText: string): {
  title: string | null;
  artist: string | null;
  albumArtist: string | null;
  album: string | null;
  year: number | null;
  genres: string[];
  mbAlbumId: string | null;
  mbReleaseGroupId: string | null;
  mbArtistId: string | null;
  mbRecordingId: string | null;
} {
  const isXml =
    /<\s*(?:album|artist|musicvideo|song|track|episodedetails)\b/i.test(
      rawText,
    );
  if (isXml) {
    const isArtistRoot =
      /<\s*artist\b/i.test(rawText) && !/<\s*album\b/i.test(rawText);
    const isAlbumRoot = /<\s*album\b/i.test(rawText);
    const titleVal = extractXmlTags(rawText, 'title')[0] ?? null;
    const nameVal = extractXmlTags(rawText, 'name')[0] ?? null;
    const artistVal = isArtistRoot
      ? (nameVal ?? titleVal)
      : (extractXmlTags(rawText, 'artist')[0] ?? null);
    const albumArtistVal =
      extractXmlTags(rawText, 'albumartist')[0] ?? artistVal;
    const albumVal = isAlbumRoot
      ? titleVal
      : (extractXmlTags(rawText, 'album')[0] ?? null);
    const yearStr =
      extractXmlTags(rawText, 'year')[0] ??
      extractXmlTags(rawText, 'premiered')[0] ??
      extractXmlTags(rawText, 'releasedate')[0] ??
      null;
    const yearMatch = yearStr ? /\b(19\d{2}|20\d{2})\b/.exec(yearStr) : null;
    const year = yearMatch?.[1] ? Number.parseInt(yearMatch[1], 10) : null;
    const genres = extractXmlTags(rawText, 'genre')
      .flatMap((g) => g.split(/[;/,]/))
      .map((g) => g.trim())
      .filter(Boolean);

    return {
      title: !isAlbumRoot && !isArtistRoot ? titleVal : null,
      artist: artistVal,
      albumArtist: albumArtistVal,
      album: albumVal,
      year,
      genres,
      mbAlbumId:
        extractXmlTags(rawText, 'musicbrainzalbumid')[0] ??
        extractXmlTags(rawText, 'releaseid')[0] ??
        null,
      mbReleaseGroupId:
        extractXmlTags(rawText, 'musicbrainzreleasegroupid')[0] ?? null,
      mbArtistId: extractXmlTags(rawText, 'musicbrainzartistid')[0] ?? null,
      mbRecordingId:
        extractXmlTags(rawText, 'musicbrainztrackid')[0] ??
        extractXmlTags(rawText, 'musicbrainzrecordingid')[0] ??
        null,
    };
  }

  const findKv = (pattern: RegExp): string | null => {
    const m = pattern.exec(rawText);
    const val = m?.[1]?.trim();
    return val && val.length > 0 ? val : null;
  };

  const artist = findKv(
    /^\s*(?:artist|interpret|performer|band)(?:\s|\.)*[:=-]\s*(.+)$/im,
  );
  const albumArtist = findKv(
    /^\s*(?:album\s*artist|albumartist)(?:\s|\.)*[:=-]\s*(.+)$/im,
  );
  const album = findKv(
    /^\s*(?:album|release\s*title|album\s*title)(?:\s|\.)*[:=-]\s*(.+)$/im,
  );
  const title = findKv(
    /^\s*(?:track\s*title|title|titel)(?:\s|\.)*[:=-]\s*(.+)$/im,
  );
  const yearLine = findKv(
    /^\s*(?:year|date|release\s*date|jahr)(?:\s|\.)*[:=-]\s*(.+)$/im,
  );
  const yearMatch = yearLine ? /\b(19\d{2}|20\d{2})\b/.exec(yearLine) : null;
  const year = yearMatch?.[1] ? Number.parseInt(yearMatch[1], 10) : null;
  const genreLine = findKv(/^\s*(?:genre|style)(?:\s|\.)*[:=-]\s*(.+)$/im);
  const genres = genreLine
    ? genreLine
        .split(/[;/,]/)
        .map((g) => g.trim())
        .filter(Boolean)
    : [];

  return {
    title,
    artist,
    albumArtist: albumArtist ?? artist,
    album,
    year,
    genres,
    mbAlbumId: null,
    mbReleaseGroupId: null,
    mbArtistId: null,
    mbRecordingId: null,
  };
}

function parseCueSheet(rawText: string): {
  album: string | null;
  albumArtist: string | null;
  year: number | null;
  genres: string[];
  tracks: CueTrackEntry[];
} {
  let album: string | null = null;
  let albumArtist: string | null = null;
  let year: number | null = null;
  const genres: string[] = [];
  const tracks: CueTrackEntry[] = [];

  let currentFileStem: string | null = null;
  let currentTrack: CueTrackEntry | null = null;

  const unquote = (val: string): string =>
    val
      .trim()
      .replace(/^["']|["']$/g, '')
      .trim();

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const remDateMatch = /^REM\s+DATE\s+(.+)$/i.exec(line);
    if (remDateMatch?.[1]) {
      const ym = /\b(19\d{2}|20\d{2})\b/.exec(unquote(remDateMatch[1]));
      if (ym?.[1]) {
        year ??= Number.parseInt(ym[1], 10);
      }
      continue;
    }

    const remGenreMatch = /^REM\s+GENRE\s+(.+)$/i.exec(line);
    if (remGenreMatch?.[1]) {
      const g = unquote(remGenreMatch[1]);
      if (g && !genres.includes(g)) {
        genres.push(g);
      }
      continue;
    }

    const fileMatch = /^FILE\s+(?:"([^"]+)"|(\S+))\s+\S+$/i.exec(line);
    if (fileMatch) {
      const fileName = (fileMatch[1] ?? fileMatch[2] ?? '').trim();
      const base = path.posix.basename(fileName.replace(/\\/g, '/'));
      const ext = path.posix.extname(base);
      currentFileStem =
        path.posix.basename(base, ext).trim().toLowerCase() || null;
      continue;
    }

    const trackMatch = /^TRACK\s+0*(\d+)\s+AUDIO$/i.exec(line);
    if (trackMatch?.[1]) {
      if (currentTrack) {
        tracks.push(currentTrack);
      }
      currentTrack = {
        trackNumber: Number.parseInt(trackMatch[1], 10),
        title: null,
        artist: null,
        fileStem: currentFileStem,
      };
      continue;
    }

    const titleMatch = /^TITLE\s+(.+)$/i.exec(line);
    if (titleMatch?.[1]) {
      const val = unquote(titleMatch[1]);
      if (val) {
        if (currentTrack) {
          currentTrack.title = val;
        } else {
          album ??= val;
        }
      }
      continue;
    }

    const performerMatch = /^PERFORMER\s+(.+)$/i.exec(line);
    if (performerMatch?.[1]) {
      const val = unquote(performerMatch[1]);
      if (val) {
        if (currentTrack) {
          currentTrack.artist = val;
        } else {
          albumArtist ??= val;
        }
      }
    }
  }

  if (currentTrack) {
    tracks.push(currentTrack);
  }

  return { album, albumArtist, year, genres, tracks };
}

function parseJsonSidecar(rawText: string): Partial<TrackSidecarMetadata> {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const obj = parsed as Record<string, unknown>;
    const str = (...keys: string[]): string | null => {
      for (const k of keys) {
        const v = obj[k];
        if (typeof v === 'string' && v.trim().length > 0) {
          return v.trim();
        }
        if (Array.isArray(v)) {
          const firstStr = v.find(
            (item): item is string =>
              typeof item === 'string' && item.trim().length > 0,
          );
          if (firstStr) return firstStr.trim();
        }
      }
      return null;
    };
    const num = (...keys: string[]): number | null => {
      for (const k of keys) {
        const v = obj[k];
        if (typeof v === 'number' && Number.isFinite(v)) {
          return Math.trunc(v);
        }
        if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
          return Number.parseInt(v.trim(), 10);
        }
      }
      return null;
    };

    const rawYear =
      num('release_year', 'year') ??
      (() => {
        const dateStr = str('release_date', 'upload_date', 'date');
        if (!dateStr) return null;
        const m = /^(19\d{2}|20\d{2})/.exec(dateStr);
        return m?.[1] ? Number.parseInt(m[1], 10) : null;
      })();

    const genres: string[] = [];
    for (const k of ['genre', 'genres', 'style']) {
      const v = obj[k];
      if (typeof v === 'string' && v.trim().length > 0) {
        for (const part of v.split(/[;/,]/)) {
          if (part.trim()) genres.push(part.trim());
        }
      } else if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string' && item.trim()) {
            genres.push(item.trim());
          }
        }
      }
    }

    const result: Partial<TrackSidecarMetadata> = {};
    const title = str('track', 'title', 'name');
    const artist = str(
      'artist',
      'artists',
      'creator',
      'performer',
      'uploader',
      'channel',
    );
    const albumArtist = str('album_artist', 'albumArtist');
    const album = str('album', 'playlist_title');
    const trackNumber = num('track_number', 'trackNumber', 'playlist_index');
    const discNumber = num('disc_number', 'discNumber');
    const lyrics = str('lyrics', 'unsynced_lyrics');

    if (title) result.title = title;
    if (artist) result.artist = artist;
    if (albumArtist) result.albumArtist = albumArtist;
    if (album) result.album = album;
    if (trackNumber !== null && trackNumber > 0)
      result.trackNumber = trackNumber;
    if (discNumber !== null && discNumber > 0) result.discNumber = discNumber;
    if (rawYear !== null) result.year = rawYear;
    if (genres.length > 0) result.genres = genres;
    if (lyrics) result.lyrics = lyrics;
    return result;
  } catch {
    return {};
  }
}

async function readSafeTextFile(
  mediaRoot: string,
  relativePath: string,
  maxBytes = 512 * 1024,
): Promise<string | null> {
  try {
    const safeFull = resolveRealMediaPath(mediaRoot, relativePath);
    const stat = await fs.promises.stat(safeFull);
    if (!stat.isFile() || stat.size <= 0 || stat.size > maxBytes) {
      return null;
    }
    const buf = await fs.promises.readFile(safeFull);
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

async function loadFolderSidecarMetadata(
  mediaRoot: string,
  trackRelativeDir: string,
  cache: Map<string, FolderSidecarMetadata>,
): Promise<FolderSidecarMetadata> {
  const cleanRel = trackRelativeDir === '.' ? '' : trackRelativeDir;
  const cached = cache.get(cleanRel);
  if (cached) {
    return cached;
  }

  const meta: FolderSidecarMetadata = {
    artist: null,
    albumArtist: null,
    album: null,
    year: null,
    genres: [],
    mbAlbumId: null,
    mbReleaseGroupId: null,
    mbArtistId: null,
    cueTracks: [],
  };

  const dirsToInspect: string[] = [cleanRel];
  if (cleanRel !== '') {
    const parent = path.posix.dirname(cleanRel);
    dirsToInspect.push(parent === '.' ? '' : parent);
  }

  for (let i = 0; i < dirsToInspect.length; i += 1) {
    const relDir = dirsToInspect[i] ?? '';
    const isParentDir = i > 0;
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

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      const lowerName = entry.name.toLowerCase();
      const entryRel =
        relDir === '' ? entry.name : path.posix.join(relDir, entry.name);

      if (lowerName.endsWith('.nfo')) {
        if (isParentDir && lowerName !== 'artist.nfo') {
          continue;
        }
        const text = await readSafeTextFile(mediaRoot, entryRel);
        if (!text) continue;
        const parsed = parseNfoText(text);
        meta.artist ??= parsed.artist;
        meta.albumArtist ??= parsed.albumArtist;
        if (!isParentDir) {
          meta.album ??= parsed.album;
          meta.year ??= parsed.year;
          meta.mbAlbumId ??= parsed.mbAlbumId;
          meta.mbReleaseGroupId ??= parsed.mbReleaseGroupId;
          for (const g of parsed.genres) {
            if (!meta.genres.includes(g)) meta.genres.push(g);
          }
        }
        meta.mbArtistId ??= parsed.mbArtistId;
      } else if (!isParentDir && lowerName.endsWith('.cue')) {
        const text = await readSafeTextFile(mediaRoot, entryRel);
        if (!text) continue;
        const parsedCue = parseCueSheet(text);
        meta.album ??= parsedCue.album;
        meta.albumArtist ??= parsedCue.albumArtist;
        meta.artist ??= parsedCue.albumArtist;
        meta.year ??= parsedCue.year;
        for (const g of parsedCue.genres) {
          if (!meta.genres.includes(g)) meta.genres.push(g);
        }
        if (parsedCue.tracks.length > 0) {
          meta.cueTracks.push(...parsedCue.tracks);
        }
      } else if (
        !isParentDir &&
        (lowerName === 'album.json' ||
          lowerName === 'metadata.json' ||
          lowerName === 'info.json')
      ) {
        const text = await readSafeTextFile(mediaRoot, entryRel);
        if (!text) continue;
        const parsedJson = parseJsonSidecar(text);
        meta.artist ??= parsedJson.artist ?? null;
        meta.albumArtist ??=
          parsedJson.albumArtist ?? parsedJson.artist ?? null;
        meta.album ??= parsedJson.album ?? null;
        meta.year ??= parsedJson.year ?? null;
        for (const g of parsedJson.genres ?? []) {
          if (!meta.genres.includes(g)) meta.genres.push(g);
        }
      }
    }
  }

  cache.set(cleanRel, meta);
  return meta;
}

async function loadTrackSidecarMetadata(
  mediaRoot: string,
  trackRelativePath: string,
  folderSidecar: FolderSidecarMetadata,
  fallbackTrackNumber: number | null,
): Promise<TrackSidecarMetadata> {
  const relDir = path.posix.dirname(trackRelativePath);
  const cleanDir = relDir === '.' ? '' : relDir;
  const ext = path.posix.extname(trackRelativePath);
  const trackStem = path.posix.basename(trackRelativePath, ext).trim();
  const joinRel = (fileName: string): string =>
    cleanDir === '' ? fileName : path.posix.join(cleanDir, fileName);

  const result: TrackSidecarMetadata = {
    title: null,
    artist: folderSidecar.artist,
    albumArtist: folderSidecar.albumArtist,
    album: folderSidecar.album,
    trackNumber: null,
    discNumber: null,
    year: folderSidecar.year,
    genres: [...folderSidecar.genres],
    lyrics: null,
    mbAlbumId: folderSidecar.mbAlbumId,
    mbReleaseGroupId: folderSidecar.mbReleaseGroupId,
    mbArtistId: folderSidecar.mbArtistId,
    mbRecordingId: null,
  };

  if (folderSidecar.cueTracks.length > 0) {
    const lowerStem = trackStem.toLowerCase();
    const cueMatch =
      folderSidecar.cueTracks.find(
        (t) => t.fileStem !== null && t.fileStem === lowerStem,
      ) ??
      (fallbackTrackNumber !== null
        ? folderSidecar.cueTracks.find(
            (t) => t.trackNumber === fallbackTrackNumber,
          )
        : undefined);
    if (cueMatch) {
      if (cueMatch.title) result.title = cueMatch.title;
      if (cueMatch.artist) result.artist = cueMatch.artist;
      if (cueMatch.trackNumber !== null)
        result.trackNumber = cueMatch.trackNumber;
    }
  }

  for (const jsonCandidate of [`${trackStem}.info.json`, `${trackStem}.json`]) {
    const jsonText = await readSafeTextFile(mediaRoot, joinRel(jsonCandidate));
    if (jsonText) {
      const parsed = parseJsonSidecar(jsonText);
      if (parsed.title) result.title = parsed.title;
      if (parsed.artist) result.artist = parsed.artist;
      if (parsed.albumArtist) result.albumArtist = parsed.albumArtist;
      if (parsed.album) result.album = parsed.album;
      if (parsed.trackNumber !== undefined && parsed.trackNumber !== null) {
        result.trackNumber = parsed.trackNumber;
      }
      if (parsed.discNumber !== undefined && parsed.discNumber !== null) {
        result.discNumber = parsed.discNumber;
      }
      if (parsed.year !== undefined && parsed.year !== null) {
        result.year = parsed.year;
      }
      if (parsed.genres && parsed.genres.length > 0) {
        for (const g of parsed.genres) {
          if (!result.genres.includes(g)) result.genres.push(g);
        }
      }
      if (parsed.lyrics) result.lyrics = parsed.lyrics;
      break;
    }
  }

  const trackNfoText = await readSafeTextFile(
    mediaRoot,
    joinRel(`${trackStem}.nfo`),
  );
  if (trackNfoText) {
    const parsedNfo = parseNfoText(trackNfoText);
    if (parsedNfo.title) result.title = parsedNfo.title;
    if (parsedNfo.artist) result.artist = parsedNfo.artist;
    if (parsedNfo.albumArtist) result.albumArtist = parsedNfo.albumArtist;
    if (parsedNfo.album) result.album = parsedNfo.album;
    if (parsedNfo.year !== null) result.year = parsedNfo.year;
    if (parsedNfo.mbRecordingId) result.mbRecordingId = parsedNfo.mbRecordingId;
    for (const g of parsedNfo.genres) {
      if (!result.genres.includes(g)) result.genres.push(g);
    }
  }

  if (!result.lyrics) {
    const lrcText = await readSafeTextFile(
      mediaRoot,
      joinRel(`${trackStem}.lrc`),
    );
    if (lrcText && lrcText.trim().length > 0) {
      result.lyrics = lrcText.trim();
    } else {
      const txtText = await readSafeTextFile(
        mediaRoot,
        joinRel(`${trackStem}.txt`),
      );
      if (txtText && txtText.trim().length > 0) {
        result.lyrics = txtText.trim();
      }
    }
  }

  return result;
}

interface FfprobeProbeOutput {
  streams?: Array<{
    codec_type?: string;
    codec_name?: string;
    sample_rate?: string;
    channels?: number;
    bits_per_sample?: number;
    bit_rate?: string;
    tags?: Record<string, string>;
  }>;
  format?: {
    duration?: string;
    bit_rate?: string;
    tags?: Record<string, string>;
  };
}

async function probeAudioWithFfprobe(
  fullPath: string,
): Promise<IAudioMetadata | null> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration,bit_rate:format_tags:stream=codec_type,codec_name,sample_rate,channels,bits_per_sample,bit_rate:stream_tags',
        '-of',
        'json',
        fullPath,
      ],
      { timeout: 10_000, windowsHide: true },
    );
    const parsed = JSON.parse(stdout) as FfprobeProbeOutput;
    const audioStream = (parsed.streams ?? []).find(
      (s) => s.codec_type === 'audio' && Boolean(s.codec_name),
    );
    if (!audioStream?.codec_name) {
      return null;
    }

    const durationSec = Number.parseFloat(parsed.format?.duration ?? '0');
    const sampleRate = Number.parseInt(audioStream.sample_rate ?? '0', 10);
    if (
      (!Number.isFinite(durationSec) || durationSec <= 0) &&
      (!Number.isFinite(sampleRate) || sampleRate <= 0)
    ) {
      return null;
    }

    const rawTags: Record<string, string> = {
      ...(audioStream.tags ?? {}),
      ...(parsed.format?.tags ?? {}),
    };
    const getTag = (...keys: string[]): string | undefined => {
      for (const [k, v] of Object.entries(rawTags)) {
        if (keys.includes(k.toLowerCase()) && v.trim().length > 0) {
          return v.trim();
        }
      }
      return undefined;
    };

    const bitrateRaw = Number.parseInt(
      audioStream.bit_rate ?? parsed.format?.bit_rate ?? '0',
      10,
    );
    const trackTag = getTag('track', 'tracknumber');
    const trackNo = trackTag
      ? Number.parseInt(trackTag.split('/')[0] ?? '', 10)
      : null;
    const discTag = getTag('disc', 'discnumber');
    const discNo = discTag
      ? Number.parseInt(discTag.split('/')[0] ?? '', 10)
      : null;
    const yearTag = getTag('date', 'year', 'originaldate');
    const yearNo = yearTag ? Number.parseInt(yearTag.slice(0, 4), 10) : null;
    const artistVal = getTag('artist', 'performer');
    const genreVal = getTag('genre');

    return {
      format: {
        tagTypes: [],
        trackInfo: [],
        codec: audioStream.codec_name,
        duration:
          Number.isFinite(durationSec) && durationSec > 0
            ? durationSec
            : undefined,
        bitrate:
          Number.isFinite(bitrateRaw) && bitrateRaw > 0
            ? bitrateRaw
            : undefined,
        sampleRate:
          Number.isFinite(sampleRate) && sampleRate > 0
            ? sampleRate
            : undefined,
        numberOfChannels: audioStream.channels,
        bitsPerSample:
          audioStream.bits_per_sample && audioStream.bits_per_sample > 0
            ? audioStream.bits_per_sample
            : undefined,
      },
      native: {},
      quality: { warnings: [] },
      common: {
        track: {
          no: Number.isFinite(trackNo) ? trackNo : null,
          of: null,
        },
        disk: {
          no: Number.isFinite(discNo) ? discNo : null,
          of: null,
        },
        movementIndex: { no: null, of: null },
        title: getTag('title'),
        artist: artistVal,
        artists: artistVal ? [artistVal] : undefined,
        albumartist: getTag('album_artist', 'albumartist'),
        album: getTag('album'),
        year: Number.isFinite(yearNo) ? (yearNo ?? undefined) : undefined,
        genre: genreVal ? [genreVal] : undefined,
      },
    } as IAudioMetadata;
  } catch {
    return null;
  }
}

async function parseAudioFileResilient(
  fullPath: string,
): Promise<IAudioMetadata> {
  try {
    return await parseFile(fullPath, {
      duration: true,
      skipCovers: false,
    });
  } catch (primaryErr) {
    try {
      const fastMeta = await parseFile(fullPath, {
        duration: false,
        skipCovers: false,
      });
      if (!fastMeta.format.duration || fastMeta.format.duration <= 0) {
        const ffprobeMeta = await probeAudioWithFfprobe(fullPath);
        if (ffprobeMeta) {
          const resolvedDuration =
            ffprobeMeta.format.duration ?? fastMeta.format.duration;
          const resolvedCodec =
            fastMeta.format.codec ?? ffprobeMeta.format.codec;
          return {
            ...fastMeta,
            format: {
              ...fastMeta.format,
              ...(resolvedDuration !== undefined
                ? { duration: resolvedDuration }
                : {}),
              ...(resolvedCodec !== undefined ? { codec: resolvedCodec } : {}),
            },
          };
        }
      }
      return fastMeta;
    } catch {
      const ffprobeMeta = await probeAudioWithFfprobe(fullPath);
      if (ffprobeMeta) {
        return ffprobeMeta;
      }
      throw primaryErr;
    }
  }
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
  forceRescan?: boolean;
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
  const preferEmbeddedSetting = repos.settings
    .listSettings()
    .find((s) => s.key === 'metadata.prefer_embedded_art')?.value;
  const preferEmbeddedArt =
    preferEmbeddedSetting !== false &&
    preferEmbeddedSetting !== 'false' &&
    preferEmbeddedSetting !== '0';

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
    const unknownAlbumIds = new Set(
      repos.catalog
        .listAlbums({ q: 'Unknown Album' })
        .filter((album) => album.title === 'Unknown Album')
        .map((album) => album.id),
    );
    const unknownArtistIds = new Set(
      repos.catalog
        .listArtists({ q: 'Unknown Artist' })
        .filter((artist) => artist.name === 'Unknown Artist')
        .map((artist) => artist.id),
    );
    const folderSidecarCache = new Map<string, FolderSidecarMetadata>();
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
        const pathFallback = inferPathMetadataFallback(file.relativePath);
        const needsMetadataUpgrade = Boolean(
          options.forceRescan ||
          (existingAtPath &&
            ((existingAtPath.albumId &&
              unknownAlbumIds.has(existingAtPath.albumId) &&
              (pathFallback.album !== null || pathFallback.artist !== null)) ||
              (existingAtPath.primaryArtistId &&
                unknownArtistIds.has(existingAtPath.primaryArtistId) &&
                pathFallback.artist !== null))),
        );

        // Fast incremental skip if path, size, and mtime match an active track
        if (
          existingAtPath &&
          existingAtPath.deletedAt === null &&
          existingAtPath.fileSizeBytes === file.sizeBytes &&
          existingAtPath.fileMtimeMs === file.mtimeMs &&
          !needsMetadataUpgrade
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

        // Parse tags and technical stream info via music-metadata (with resilient ADTS/ffprobe fallback)
        const metadata = await parseAudioFileResilient(file.fullPath);

        const durationSeconds = metadata.format.duration ?? 0;
        if (!metadata.format.codec && durationSeconds <= 0) {
          throw new ValidationError('Unrecognized or corrupt audio stream');
        }

        const ext = path.extname(file.relativePath);
        const { codec, container } = classifyCodec(ext, metadata.format.codec);
        const durationMs = Math.max(0, Math.round(durationSeconds * 1000));

        const trackRelDir = path.posix.dirname(file.relativePath);
        const cleanTrackRelDir = trackRelDir === '.' ? '' : trackRelDir;
        const folderSidecar = await loadFolderSidecarMetadata(
          library.rootPath,
          cleanTrackRelDir,
          folderSidecarCache,
        );
        const trackSidecar = await loadTrackSidecarMetadata(
          library.rootPath,
          file.relativePath,
          folderSidecar,
          pathFallback.trackNumber,
        );

        const common = metadata.common;
        const hasEmbeddedArtist = Boolean(
          (common.artists &&
            common.artists.some((name) => name.trim().length > 0)) ||
          common.artist?.trim() ||
          common.albumartist?.trim(),
        );
        const fallbackArtistSource =
          trackSidecar.artist ??
          trackSidecar.albumArtist ??
          pathFallback.artist;
        const parsedArtistNames = hasEmbeddedArtist
          ? splitArtistNames(common.artists, common.artist, common.albumartist)
          : fallbackArtistSource
            ? splitArtistNames(
                undefined,
                fallbackArtistSource,
                trackSidecar.albumArtist ?? undefined,
              )
            : ['Unknown Artist'];
        const isCompilation = Boolean(common.compilation);
        const albumArtistName =
          common.albumartist?.trim() ||
          trackSidecar.albumArtist?.trim() ||
          (isCompilation
            ? 'Various Artists'
            : (parsedArtistNames[0] ?? 'Unknown Artist'));

        const mainArtistsInput = parsedArtistNames.map((name, idx) => ({
          name,
          mbid:
            idx === 0
              ? (common.musicbrainz_artistid?.[0] ??
                trackSidecar.mbArtistId ??
                null)
              : null,
        }));

        const albumArtistInput = {
          name: albumArtistName,
          mbid:
            common.musicbrainz_albumartistid?.[0] ??
            trackSidecar.mbArtistId ??
            null,
        };

        // Extract and cache cover art (embedded or folder/track sidecar image)
        const trackBasename = path.posix.basename(
          file.relativePath,
          path.posix.extname(file.relativePath),
        );
        const cachedCoverPath = await extractAndCacheCoverArt({
          mediaRoot: library.rootPath,
          trackRelativeDir: cleanTrackRelDir,
          trackBasename,
          embeddedPictures: common.picture,
          coverCacheDir,
          preferEmbeddedArt,
        });

        const albumTitle =
          common.album?.trim() ||
          trackSidecar.album ||
          pathFallback.album ||
          'Unknown Album';
        const trackTitle =
          common.title?.trim() || trackSidecar.title || pathFallback.title;
        const resolvedTrackNumber =
          common.track.no ??
          trackSidecar.trackNumber ??
          pathFallback.trackNumber ??
          null;
        const resolvedDiscNumber =
          common.disk.no ??
          trackSidecar.discNumber ??
          pathFallback.discNumber ??
          1;
        const resolvedYear =
          common.year ?? trackSidecar.year ?? pathFallback.year ?? null;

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
            : trackSidecar.genres;

        const upsertedTrack = repos.catalog.ingestScannedTrack({
          mainArtists: mainArtistsInput,
          albumArtist: albumArtistInput,
          album: {
            title: albumTitle,
            releaseYear: resolvedYear,
            isCompilation,
            mbid: common.musicbrainz_albumid ?? trackSidecar.mbAlbumId ?? null,
            mbReleaseGroupId:
              common.musicbrainz_releasegroupid ??
              trackSidecar.mbReleaseGroupId ??
              null,
            coverArtPath: cachedCoverPath,
            replaygainAlbumGain: common.replaygain_album_gain?.dB ?? null,
            replaygainAlbumPeak: common.replaygain_album_peak?.ratio ?? null,
          },
          track: {
            libraryId,
            title: trackTitle,
            trackNumber: resolvedTrackNumber,
            discNumber: resolvedDiscNumber,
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
            mbid:
              common.musicbrainz_recordingid ??
              trackSidecar.mbRecordingId ??
              null,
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
              ...(trackSidecar.lyrics
                ? { sidecarLyrics: trackSidecar.lyrics }
                : {}),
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

    if (stats.tracksSoftDeleted > 0 || stats.tracksUpdated > 0) {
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
    options?: { forceRescan?: boolean },
  ): Promise<ScanRun> {
    const existing = this.activeScans.get(libraryId);
    if (existing) {
      return existing;
    }

    const controller = new AbortController();
    this.abortControllers.set(libraryId, controller);

    const scanOptions: ScanLibraryOptions = {
      triggeredByUserId: triggeredByUserId ?? null,
      ...(options?.forceRescan ? { forceRescan: true } : {}),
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
