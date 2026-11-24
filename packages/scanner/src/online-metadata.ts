import {
  type AlbumReleaseType,
  NotFoundError,
  validateExternalServiceUrl,
} from '@sonora/core';

export const DEFAULT_MUSICBRAINZ_BASE_URL = 'https://musicbrainz.org';
export const DEFAULT_COVER_ART_ARCHIVE_BASE_URL = 'https://coverartarchive.org';
export const SONORA_METADATA_USER_AGENT =
  'Sonora/1.0 (+https://github.com/FinnH2008/Sonora---Audio)';

const REQUEST_TIMEOUT_MS = 8_000;
const DEFAULT_MIN_INTERVAL_MS = 1_100;
const MAX_COVER_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 3;

export interface OnlineCoverArtResult {
  imageBytes: Uint8Array;
  ext: '.jpg' | '.png' | '.webp';
}

export interface OnlineReleaseLookupResult {
  albumMbid: string | null;
  albumReleaseGroupId: string | null;
  releaseYear: number | null;
  releaseType: AlbumReleaseType | null;
  genres: string[];
  cover: OnlineCoverArtResult | null;
}

export interface LookupReleaseMetadataParams {
  artistName: string;
  albumTitle: string;
  existingAlbumMbid?: string | null | undefined;
  existingReleaseGroupId?: string | null | undefined;
  needCover: boolean;
  signal?: AbortSignal | undefined;
}

export interface LookupArtistBioParams {
  artistName: string;
  existingArtistMbid?: string | null | undefined;
  signal?: AbortSignal | undefined;
}

export interface OnlineMetadataClientOptions {
  fetchImpl?: typeof fetch | undefined;
  minIntervalMs?: number | undefined;
  musicBrainzBaseUrl?: string | undefined;
  coverArtBaseUrl?: string | undefined;
}

export interface OnlineMetadataClient {
  lookupReleaseMetadata(
    params: LookupReleaseMetadataParams,
  ): Promise<OnlineReleaseLookupResult | null>;
  lookupArtistBio(params: LookupArtistBioParams): Promise<string | null>;
}

interface MusicBrainzTag {
  name?: string;
  count?: number;
}

interface MusicBrainzReleaseGroup {
  id?: string;
  'primary-type'?: string;
  'secondary-types'?: string[];
}

interface MusicBrainzRelease {
  id?: string;
  title?: string;
  date?: string;
  status?: string;
  score?: number;
  'release-group'?: MusicBrainzReleaseGroup;
  tags?: MusicBrainzTag[];
}

interface MusicBrainzReleaseSearchResponse {
  releases?: MusicBrainzRelease[];
}

interface MusicBrainzArtist {
  id?: string;
  name?: string;
  type?: string;
  country?: string;
  disambiguation?: string;
  area?: { name?: string };
  'life-span'?: { begin?: string; end?: string | null; ended?: boolean };
  tags?: MusicBrainzTag[];
}

interface MusicBrainzArtistSearchResponse {
  artists?: MusicBrainzArtist[];
}

function normalizeTextForCompare(value: string): string {
  return value.normalize('NFC').trim().toLocaleLowerCase('en-US');
}

function escapeLucenePhrase(value: string): string {
  return value.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1').trim();
}

function parseReleaseYear(dateStr: string | undefined): number | null {
  if (!dateStr) return null;
  const match = /^(\d{4})/.exec(dateStr.trim());
  if (!match?.[1]) return null;
  const yr = Number.parseInt(match[1], 10);
  return yr >= 1850 && yr <= 2100 ? yr : null;
}

function mapReleaseGroupType(
  rg: MusicBrainzReleaseGroup | undefined,
): AlbumReleaseType | null {
  if (!rg) return null;
  const secondary = (rg['secondary-types'] ?? []).map((s) => s.toLowerCase());
  if (secondary.includes('live')) return 'live';
  if (secondary.includes('soundtrack')) return 'soundtrack';
  if (secondary.includes('compilation')) return 'compilation';

  const primary = rg['primary-type']?.toLowerCase();
  if (primary === 'ep') return 'ep';
  if (primary === 'single') return 'single';
  if (primary === 'album') return 'album';
  return null;
}

function extractTopTags(
  tags: MusicBrainzTag[] | undefined,
  limit = 3,
): string[] {
  if (!tags || tags.length === 0) {
    return [];
  }
  return [...tags]
    .filter((t): t is Required<Pick<MusicBrainzTag, 'name'>> & MusicBrainzTag =>
      Boolean(t.name && t.name.trim().length > 0),
    )
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    .slice(0, limit)
    .map((t) => t.name.trim().replace(/\b\w/g, (ch) => ch.toUpperCase()));
}

function detectImageExtFromBytes(
  bytes: Uint8Array,
): '.jpg' | '.png' | '.webp' | null {
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return '.jpg';
  }
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return '.png';
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return '.webp';
  }
  return null;
}

function formatMusicBrainzArtistBio(artist: MusicBrainzArtist): string | null {
  const parts: string[] = [];
  const typeMap: Record<string, string> = {
    Group: 'Band / Gruppe',
    Person: 'Solokünstler/in',
    Orchestra: 'Orchester',
    Choir: 'Chor',
    Character: 'Musikprojekt',
  };
  if (artist.type && typeMap[artist.type]) {
    parts.push(typeMap[artist.type] ?? artist.type);
  }
  const area = artist.area?.name?.trim() || artist.country?.trim();
  if (area) {
    parts.push(`Herkunft: ${area}`);
  }
  const begin = artist['life-span']?.begin?.trim();
  const end = artist['life-span']?.end?.trim();
  if (begin) {
    parts.push(end ? `Aktiv: ${begin}–${end}` : `Aktiv seit ${begin}`);
  }
  if (artist.disambiguation?.trim()) {
    parts.push(artist.disambiguation.trim());
  }
  const genres = extractTopTags(artist.tags, 3);
  if (genres.length > 0) {
    parts.push(`Stile: ${genres.join(', ')}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) {
    return;
  }
  await new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    timer.unref();
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createOnlineMetadataClient(
  options: OnlineMetadataClientOptions = {},
): OnlineMetadataClient {
  const fetchFn = options.fetchImpl ?? fetch;
  const minIntervalMs = Math.max(
    0,
    options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS,
  );
  const mbBase = (options.musicBrainzBaseUrl ?? DEFAULT_MUSICBRAINZ_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const caaBase = (
    options.coverArtBaseUrl ?? DEFAULT_COVER_ART_ARCHIVE_BASE_URL
  )
    .trim()
    .replace(/\/+$/, '');

  let rateQueue: Promise<void> = Promise.resolve();
  let lastRequestAt = 0;

  async function paceMusicBrainzRequest(signal?: AbortSignal): Promise<void> {
    const prev = rateQueue;
    let releaseCurrent!: () => void;
    rateQueue = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    await prev;
    try {
      if (minIntervalMs > 0 && lastRequestAt > 0) {
        const waitMs = minIntervalMs - (Date.now() - lastRequestAt);
        if (waitMs > 0) {
          await sleepWithAbort(waitMs, signal);
        }
      }
      lastRequestAt = Date.now();
    } finally {
      releaseCurrent();
    }
  }

  async function ssrfSafeFetch(
    rawUrl: string,
    acceptHeader: string,
    signal?: AbortSignal,
    rateLimitMusicBrainz = false,
  ): Promise<Response | null> {
    let currentUrl = validateExternalServiceUrl(rawUrl, {
      label: 'Online Metadata URL',
    });

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      if (signal?.aborted) {
        return null;
      }
      if (rateLimitMusicBrainz && hop === 0) {
        await paceMusicBrainzRequest(signal);
        if (signal?.aborted) {
          return null;
        }
      }

      const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const combinedSignal = signal
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal;

      const response = await fetchFn(currentUrl, {
        method: 'GET',
        headers: {
          Accept: acceptHeader,
          'User-Agent': SONORA_METADATA_USER_AGENT,
        },
        redirect: 'manual',
        signal: combinedSignal,
      });

      if (
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308
      ) {
        const location = response.headers.get('location');
        if (!location) {
          return null;
        }
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = validateExternalServiceUrl(resolved, {
          label: 'Online Metadata Redirect URL',
        });
        continue;
      }

      return response;
    }

    return null;
  }

  async function fetchJsonSafely<T>(
    url: string,
    signal?: AbortSignal,
    rateLimitMusicBrainz = true,
  ): Promise<T | null> {
    try {
      const response = await ssrfSafeFetch(
        url,
        'application/json',
        signal,
        rateLimitMusicBrainz,
      );
      if (!response || !response.ok) {
        return null;
      }
      return (await response.json()) as T;
    } catch {
      return null;
    }
  }

  async function fetchCoverArtSafely(
    albumMbid: string | null,
    releaseGroupId: string | null,
    signal?: AbortSignal,
  ): Promise<OnlineCoverArtResult | null> {
    const candidatePaths: string[] = [];
    if (albumMbid) {
      candidatePaths.push(
        `${caaBase}/release/${encodeURIComponent(albumMbid)}/front-500`,
      );
    }
    if (releaseGroupId) {
      candidatePaths.push(
        `${caaBase}/release-group/${encodeURIComponent(releaseGroupId)}/front-500`,
      );
    }

    for (const candidateUrl of candidatePaths) {
      if (signal?.aborted) {
        return null;
      }
      try {
        const response = await ssrfSafeFetch(
          candidateUrl,
          'image/jpeg, image/png, image/webp',
          signal,
          false,
        );
        if (!response || !response.ok) {
          continue;
        }
        const declaredLen = Number(response.headers.get('content-length') ?? 0);
        if (
          Number.isFinite(declaredLen) &&
          declaredLen > MAX_COVER_IMAGE_BYTES
        ) {
          continue;
        }
        const buf = new Uint8Array(await response.arrayBuffer());
        if (buf.byteLength === 0 || buf.byteLength > MAX_COVER_IMAGE_BYTES) {
          continue;
        }
        const ext = detectImageExtFromBytes(buf);
        if (!ext) {
          continue;
        }
        return { imageBytes: buf, ext };
      } catch {
        continue;
      }
    }

    return null;
  }

  return {
    async lookupReleaseMetadata(
      params: LookupReleaseMetadataParams,
    ): Promise<OnlineReleaseLookupResult | null> {
      const cleanAlbum = params.albumTitle.trim();
      const cleanArtist = params.artistName.trim();
      if (
        (!params.existingAlbumMbid &&
          (!cleanAlbum ||
            cleanAlbum === 'Unknown Album' ||
            !cleanArtist ||
            cleanArtist === 'Unknown Artist')) ||
        params.signal?.aborted
      ) {
        return null;
      }

      let release: MusicBrainzRelease | null = null;
      if (params.existingAlbumMbid) {
        const directUrl = `${mbBase}/ws/2/release/${encodeURIComponent(params.existingAlbumMbid)}?inc=release-groups+tags&fmt=json`;
        release = await fetchJsonSafely<MusicBrainzRelease>(
          directUrl,
          params.signal,
          true,
        );
      }

      if (!release && cleanAlbum && cleanAlbum !== 'Unknown Album') {
        const terms: string[] = [`release:"${escapeLucenePhrase(cleanAlbum)}"`];
        if (
          cleanArtist &&
          cleanArtist !== 'Unknown Artist' &&
          cleanArtist !== 'Various Artists'
        ) {
          terms.push(`artist:"${escapeLucenePhrase(cleanArtist)}"`);
        }
        const searchUrl = `${mbBase}/ws/2/release/?query=${encodeURIComponent(terms.join(' AND '))}&fmt=json&limit=3`;
        const searchData =
          await fetchJsonSafely<MusicBrainzReleaseSearchResponse>(
            searchUrl,
            params.signal,
            true,
          );
        const candidates = searchData?.releases ?? [];
        const normAlbum = normalizeTextForCompare(cleanAlbum);
        release =
          candidates.find(
            (r) => r.title && normalizeTextForCompare(r.title) === normAlbum,
          ) ??
          candidates[0] ??
          null;
      }

      const resolvedMbid = release?.id ?? params.existingAlbumMbid ?? null;
      const resolvedRgId =
        release?.['release-group']?.id ?? params.existingReleaseGroupId ?? null;
      const releaseYear = parseReleaseYear(release?.date);
      const releaseType = mapReleaseGroupType(release?.['release-group']);
      const genres = extractTopTags(release?.tags, 3);

      let cover: OnlineCoverArtResult | null = null;
      if (params.needCover && (resolvedMbid || resolvedRgId)) {
        cover = await fetchCoverArtSafely(
          resolvedMbid,
          resolvedRgId,
          params.signal,
        );
      }

      if (
        !resolvedMbid &&
        !resolvedRgId &&
        releaseYear === null &&
        releaseType === null &&
        genres.length === 0 &&
        cover === null
      ) {
        return null;
      }

      return {
        albumMbid: resolvedMbid,
        albumReleaseGroupId: resolvedRgId,
        releaseYear,
        releaseType,
        genres,
        cover,
      };
    },

    async lookupArtistBio(
      params: LookupArtistBioParams,
    ): Promise<string | null> {
      const cleanArtist = params.artistName.trim();
      if (
        params.signal?.aborted ||
        (!params.existingArtistMbid &&
          (!cleanArtist ||
            cleanArtist === 'Unknown Artist' ||
            cleanArtist === 'Various Artists'))
      ) {
        return null;
      }

      let artist: MusicBrainzArtist | null = null;
      if (params.existingArtistMbid) {
        const directUrl = `${mbBase}/ws/2/artist/${encodeURIComponent(params.existingArtistMbid)}?inc=tags&fmt=json`;
        artist = await fetchJsonSafely<MusicBrainzArtist>(
          directUrl,
          params.signal,
          true,
        );
      }

      if (!artist && cleanArtist) {
        const query = `artist:"${escapeLucenePhrase(cleanArtist)}"`;
        const searchUrl = `${mbBase}/ws/2/artist/?query=${encodeURIComponent(query)}&fmt=json&limit=2`;
        const searchData =
          await fetchJsonSafely<MusicBrainzArtistSearchResponse>(
            searchUrl,
            params.signal,
            true,
          );
        const candidates = searchData?.artists ?? [];
        const normArtist = normalizeTextForCompare(cleanArtist);
        artist =
          candidates.find(
            (a) => a.name && normalizeTextForCompare(a.name) === normArtist,
          ) ??
          candidates[0] ??
          null;
      }

      return artist ? formatMusicBrainzArtistBio(artist) : null;
    },
  };
}

export function readBooleanSetting(
  repos: { settings: { getSetting(key: string): { value: unknown } } },
  key: string,
  defaultValue: boolean,
): boolean {
  try {
    const val = repos.settings.getSetting(key).value;
    if (val === true || val === 'true' || val === '1') return true;
    if (val === false || val === 'false' || val === '0') return false;
    return defaultValue;
  } catch (err) {
    if (err instanceof NotFoundError) {
      return defaultValue;
    }
    return defaultValue;
  }
}
