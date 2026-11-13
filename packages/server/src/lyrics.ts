import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_APP_NAME,
  type EnvConfig,
  type LyricsLine,
  type TrackLyrics,
} from '@sonora/core';
import type { SonoraRepositories } from '@sonora/db';
import { resolveRealMediaPath } from '@sonora/scanner';
import { z } from 'zod';
import { validateAndResolveExternalUrl } from './url-guard.js';

const LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_OFFSET_REGEX = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i;
const LRC_META_TAG_REGEX =
  /^\s*\[(?:ar|ti|al|au|by|length|re|ve|id|tool| lyrics):\s*.*\]\s*$/i;

const LrclibResponseSchema = z.object({
  id: z.number().optional(),
  trackName: z.string().nullable().optional(),
  artistName: z.string().nullable().optional(),
  albumName: z.string().nullable().optional(),
  duration: z.number().nullable().optional(),
  instrumental: z.boolean().optional(),
  plainLyrics: z.string().nullable().optional(),
  syncedLyrics: z.string().nullable().optional(),
});

export function buildPoliteUserAgent(
  appName: string = DEFAULT_APP_NAME,
): string {
  const safeName = appName.replace(/[^\w.-]/g, '') || DEFAULT_APP_NAME;
  return `${safeName}/1.0.0 (+https://github.com/sonora/sonora)`;
}

/**
 * Parses synchronized LRC or plain-text lyrics into sorted timestamped lines.
 */
export function parseLrcContent(rawContent: string): {
  isSynced: boolean;
  lines: LyricsLine[];
  plainText: string;
} {
  const normalized = rawContent.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return { isSynced: false, lines: [], plainText: '' };
  }

  const rawLines = normalized.split('\n');
  let offsetMs = 0;
  const syncedEntries: LyricsLine[] = [];
  const plainLines: string[] = [];

  for (const rawLine of rawLines) {
    const offsetMatch = LRC_OFFSET_REGEX.exec(rawLine);
    if (offsetMatch && offsetMatch[1] !== undefined) {
      const parsedOffset = Number.parseInt(offsetMatch[1], 10);
      if (Number.isFinite(parsedOffset)) {
        offsetMs = parsedOffset;
      }
      continue;
    }

    if (LRC_META_TAG_REGEX.test(rawLine)) {
      continue;
    }

    LRC_TIMESTAMP_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null = LRC_TIMESTAMP_REGEX.exec(rawLine);
    while (match !== null) {
      const minutes = Number.parseInt(match[1] ?? '0', 10);
      const seconds = Number.parseInt(match[2] ?? '0', 10);
      const fracRaw = match[3] ?? '0';
      const fracMs =
        fracRaw.length === 1
          ? Number.parseInt(fracRaw, 10) * 100
          : fracRaw.length === 2
            ? Number.parseInt(fracRaw, 10) * 10
            : Number.parseInt(fracRaw.slice(0, 3), 10);
      const totalMs = minutes * 60_000 + seconds * 1000 + fracMs;
      timestamps.push(totalMs);
      match = LRC_TIMESTAMP_REGEX.exec(rawLine);
    }

    if (timestamps.length > 0) {
      const lyricText = rawLine.replace(LRC_TIMESTAMP_REGEX, '').trim();
      for (const ts of timestamps) {
        const adjusted = Math.max(0, ts - offsetMs);
        syncedEntries.push({
          timeMs: adjusted,
          text: lyricText,
        });
      }
      if (lyricText) {
        plainLines.push(lyricText);
      }
    } else {
      const trimmed = rawLine.trim();
      if (trimmed.length > 0) {
        plainLines.push(trimmed);
      }
    }
  }

  if (syncedEntries.length > 0) {
    syncedEntries.sort((a, b) => a.timeMs - b.timeMs);
    return {
      isSynced: true,
      lines: syncedEntries,
      plainText: plainLines.join('\n'),
    };
  }

  return {
    isSynced: false,
    lines: plainLines.map((text) => ({ timeMs: 0, text })),
    plainText: plainLines.join('\n'),
  };
}

let lastLrclibRequestMs = 0;
let lrclibRateQueue: Promise<void> = Promise.resolve();

async function waitForLrclibRateLimit(minIntervalMs: number): Promise<void> {
  const next = lrclibRateQueue.then(async () => {
    const now = Date.now();
    const elapsed = now - lastLrclibRequestMs;
    if (elapsed < minIntervalMs) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, minIntervalMs - elapsed);
      });
    }
    lastLrclibRequestMs = Date.now();
  });
  lrclibRateQueue = next.catch(() => undefined);
  await next;
}

function extractEmbeddedLyricsFromRawTags(
  rawTags: Record<string, unknown>,
): string | null {
  const candidateKeys = ['lyrics', 'LYRICS', 'unsyncedlyrics', 'USLT', 'SYLT'];
  for (const key of candidateKeys) {
    const val = rawTags[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
    if (Array.isArray(val) && val.length > 0) {
      const first = val[0];
      if (typeof first === 'string' && first.trim().length > 0) {
        return first.trim();
      }
      if (
        first &&
        typeof first === 'object' &&
        'text' in first &&
        typeof (first as { text?: unknown }).text === 'string'
      ) {
        const text = (first as { text: string }).text.trim();
        if (text.length > 0) return text;
      }
    }
  }
  return null;
}

function readSidecarLyricsFile(
  mediaRoot: string,
  trackRelativePath: string,
): string | null {
  const parsed = path.posix.parse(trackRelativePath);
  const baseRel =
    parsed.dir && parsed.dir !== '.'
      ? `${parsed.dir}/${parsed.name}`
      : parsed.name;

  for (const ext of ['.lrc', '.LRC', '.txt', '.TXT']) {
    try {
      const candidateRel = `${baseRel}${ext}`;
      const fullPath = resolveRealMediaPath(mediaRoot, candidateRel);
      if (fs.existsSync(fullPath)) {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && stat.size > 0 && stat.size <= 262_144) {
          const content = fs.readFileSync(fullPath, 'utf8').trim();
          if (content.length > 0) {
            return content;
          }
        }
      }
    } catch {
      // Ignore missing or invalid sidecar candidate
    }
  }
  return null;
}

export interface ResolveTrackLyricsOptions {
  trackId: string;
  refresh?: boolean;
  config: EnvConfig;
  repos: SonoraRepositories;
}

export async function resolveTrackLyrics(
  options: ResolveTrackLyricsOptions,
): Promise<TrackLyrics> {
  const { trackId, refresh = false, config, repos } = options;
  const track = repos.catalog.getTrackById(trackId);

  if (!refresh) {
    const cached = repos.lyrics.getCached(trackId);
    if (cached) {
      return cached;
    }
  }

  // Tier 1: Embedded tags on the track
  const embeddedText = extractEmbeddedLyricsFromRawTags(track.rawTags);
  if (embeddedText) {
    const parsed = parseLrcContent(embeddedText);
    return repos.lyrics.upsertCache({
      trackId,
      source: 'embedded',
      isSynced: parsed.isSynced,
      instrumental: false,
      rawLyrics: embeddedText,
      lines: parsed.lines,
    });
  }

  // Tier 2: Sidecar .lrc or .txt file next to the audio file inside library root
  try {
    const library = repos.libraries.getLibraryById(track.libraryId);
    const sidecarText = readSidecarLyricsFile(library.rootPath, track.filePath);
    if (sidecarText) {
      const parsed = parseLrcContent(sidecarText);
      return repos.lyrics.upsertCache({
        trackId,
        source: 'sidecar',
        isSynced: parsed.isSynced,
        instrumental: false,
        rawLyrics: sidecarText,
        lines: parsed.lines,
      });
    }
  } catch {
    // Proceed to Tier 3 if library lookup or sidecar check fails
  }

  // Tier 3: External LRCLIB lookup (if enabled)
  const settingsMap = new Map(
    repos.settings.listSettings().map((s) => [s.key, s.value]),
  );
  const lrclibEnabledSetting = settingsMap.get('lyrics.lrclib_enabled');
  const lrclibEnabled =
    typeof lrclibEnabledSetting === 'boolean'
      ? lrclibEnabledSetting
      : lrclibEnabledSetting === 'true'
        ? true
        : lrclibEnabledSetting === 'false'
          ? false
          : config.LRCLIB_ENABLED;

  const lrclibBaseUrlSetting = settingsMap.get('lyrics.lrclib_base_url');
  const lrclibBaseUrl = (
    typeof lrclibBaseUrlSetting === 'string' &&
    lrclibBaseUrlSetting.trim().length > 0
      ? lrclibBaseUrlSetting.trim()
      : config.LRCLIB_BASE_URL
  ).replace(/\/+$/, '');

  if (lrclibEnabled) {
    let safeBaseUrl: string;
    try {
      safeBaseUrl = await validateAndResolveExternalUrl(lrclibBaseUrl, {
        allowHttp: config.NODE_ENV === 'test',
        allowPrivateNetwork: config.NODE_ENV === 'test',
        trustedOrigins: [config.LRCLIB_BASE_URL],
        skipDnsLookup: config.NODE_ENV === 'test',
        label: 'LRCLIB base URL',
      });
    } catch {
      safeBaseUrl = '';
    }

    if (safeBaseUrl) {
      const minIntervalMs = config.NODE_ENV === 'test' ? 20 : 1000;
      await waitForLrclibRateLimit(minIntervalMs);

      const artistName = track.primaryArtistId
        ? repos.catalog.getArtistById(track.primaryArtistId).name
        : 'Unknown Artist';
      const albumTitle = track.albumId
        ? repos.catalog.getAlbumById(track.albumId).title
        : '';
      const durationSec = Math.max(1, Math.round(track.durationMs / 1000));

      const url = new URL(`${safeBaseUrl.replace(/\/+$/, '')}/api/get`);
      url.searchParams.set('track_name', track.title);
      url.searchParams.set('artist_name', artistName);
      if (albumTitle) {
        url.searchParams.set('album_name', albumTitle);
      }
      url.searchParams.set('duration', String(durationSec));

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);

      try {
        const response = await fetch(url.toString(), {
          method: 'GET',
          redirect: 'error',
          headers: {
            Accept: 'application/json',
            'User-Agent': buildPoliteUserAgent(config.APP_NAME),
          },
          signal: controller.signal,
        });

        if (response.ok) {
          const json = (await response.json()) as unknown;
          const parsedRes = LrclibResponseSchema.safeParse(json);
          if (parsedRes.success) {
            const data = parsedRes.data;
            if (data.instrumental) {
              return repos.lyrics.upsertCache({
                trackId,
                source: 'lrclib',
                isSynced: false,
                instrumental: true,
                rawLyrics: '[Instrumental]',
                lines: [{ timeMs: 0, text: '♪ Instrumental ♪' }],
              });
            }
            const bestLyrics =
              data.syncedLyrics?.trim() || data.plainLyrics?.trim() || null;
            if (bestLyrics) {
              const parsedLrc = parseLrcContent(bestLyrics);
              return repos.lyrics.upsertCache({
                trackId,
                source: 'lrclib',
                isSynced: parsedLrc.isSynced,
                instrumental: false,
                rawLyrics: bestLyrics,
                lines: parsedLrc.lines,
              });
            }
          }
        }
      } catch {
        // Network timeout or offline: fall through to negative cache
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return repos.lyrics.upsertCache({
    trackId,
    source: 'none',
    isSynced: false,
    instrumental: false,
    rawLyrics: null,
    lines: [],
  });
}
