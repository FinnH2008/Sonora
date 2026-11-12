import fs from 'node:fs';
import path from 'node:path';
import querystring from 'node:querystring';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  type Album,
  AuthError,
  type EnvConfig,
  ForbiddenError,
  NotFoundError,
  RangeNotSatisfiableError,
  RateLimitError,
  SonoraError,
  type Track,
  type User,
  ValidationError,
} from '@sonora/core';
import type { SonoraRepositories } from '@sonora/db';
import {
  decodeSubsonicPassword,
  groupArtistsByIndex,
  IGNORED_ARTICLES,
  mapAlbumToSubsonic,
  mapArtistToSubsonic,
  mapPlaylistToSubsonic,
  mapTrackToSubsonicChild,
  mapUserToSubsonic,
  normalizeSubsonicFormat,
  serializeSubsonicError,
  serializeSubsonicResponse,
  type SubsonicAlbumID3,
  type SubsonicArtistID3,
  type SubsonicChild,
  type SubsonicEnvelopeOptions,
  type SubsonicErrorCode,
  SubsonicProtocolError,
} from '@sonora/subsonic';
import { resolveCoverVariantPath } from './api-v1.js';
import type { AuthContext } from './auth.js';
import { sha256Hex, verifyPasswordArgon2id } from './crypto.js';
import { resolveTrackLyrics } from './lyrics.js';
import {
  enqueueListenBrainzScrobbleIfEnabled,
  flushScrobbleQueue,
  submitListenBrainzPlayingNow,
} from './scrobbler.js';
import {
  applyReplayGainHeaders,
  resolveAudioContentType,
  serveSeekableAudioFile,
  verifySafeLibraryFilePath,
} from './stream.js';
import {
  type AsyncSemaphore,
  type LiveTranscodeHandle,
  normalizeTranscodeBitrate,
  startLiveTranscode,
  TRANSCODE_PROFILES,
  type TranscodeCache,
  type TranscodeFormat,
} from './transcode.js';
import {
  type EffectRenderManager,
  type RenderTrackFormat,
} from './effect-render.js';

type SubsonicParamsDict = Record<string, unknown>;

function mergeSubsonicParams(request: FastifyRequest): SubsonicParamsDict {
  const merged: SubsonicParamsDict = {};
  if (typeof request.query === 'object' && request.query !== null) {
    Object.assign(merged, request.query as SubsonicParamsDict);
  }
  if (typeof request.body === 'object' && request.body !== null) {
    Object.assign(merged, request.body as SubsonicParamsDict);
  }
  return merged;
}

function getParamString(
  params: SubsonicParamsDict,
  key: string,
): string | undefined {
  const raw = params[key];
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === 'string') {
    return raw[0];
  }
  return undefined;
}

function getRequiredParamString(
  params: SubsonicParamsDict,
  key: string,
): string {
  const val = getParamString(params, key)?.trim();
  if (!val) {
    throw new SubsonicProtocolError(
      10,
      `Required parameter '${key}' is missing`,
    );
  }
  return val;
}

function getParamStringArray(
  params: SubsonicParamsDict,
  key: string,
): string[] {
  const raw = params[key];
  if (typeof raw === 'string') {
    return raw.trim() ? [raw.trim()] : [];
  }
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return [];
}

function getParamInt(
  params: SubsonicParamsDict,
  key: string,
  defaultValue: number,
): number {
  const raw = getParamString(params, key);
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) {
    throw new SubsonicProtocolError(10, `Invalid integer parameter '${key}'`);
  }
  return parsed;
}

function getParamBool(
  params: SubsonicParamsDict,
  key: string,
  defaultValue: boolean,
): boolean {
  const raw = getParamString(params, key)?.trim().toLowerCase();
  if (!raw) return defaultValue;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return defaultValue;
}

function stripEntityPrefix(rawId: string): string {
  if (
    rawId.startsWith('al-') ||
    rawId.startsWith('ar-') ||
    rawId.startsWith('tr-')
  ) {
    return rawId.slice(3);
  }
  return rawId;
}

export interface RegisterSubsonicRoutesOptions {
  config: EnvConfig;
  repos: SonoraRepositories;
  authenticateRequest: (request: FastifyRequest) => AuthContext;
  checkAuthRateLimit?: (ip: string) => void;
  assertAuthRateLimitAllowed?: (ip: string) => void;
  recordAuthRateLimitFailure?: (ip: string) => void;
  verifyPasswordWithLockout?: (
    user: User,
    candidatePassword: string,
    ipAddress: string,
  ) => User;
  transcodeCache: TranscodeCache;
  transcodeSemaphore: AsyncSemaphore;
  effectRenderManager?: EffectRenderManager;
  ffmpegBinary?: string;
}

export function registerSubsonicRoutes(
  app: FastifyInstance,
  options: RegisterSubsonicRoutesOptions,
): void {
  const {
    config,
    repos,
    authenticateRequest,
    checkAuthRateLimit,
    assertAuthRateLimitAllowed,
    recordAuthRateLimitFailure,
    verifyPasswordWithLockout,
    transcodeCache,
    transcodeSemaphore,
    effectRenderManager,
    ffmpegBinary = 'ffmpeg',
  } = options;

  if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) {
    app.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_req, body, done) => {
        try {
          const parsed = querystring.parse(
            typeof body === 'string' ? body : body.toString('utf8'),
          );
          done(null, parsed);
        } catch (err) {
          done(
            err instanceof Error
              ? err
              : new ValidationError('Invalid form body'),
          );
        }
      },
    );
  }

  function authenticateSubsonic(
    request: FastifyRequest,
    params: SubsonicParamsDict,
  ): User {
    // 1. Reject legacy MD5 token + salt (`t` and `s`) per ADR 0003
    const legacyToken = getParamString(params, 't');
    const legacySalt = getParamString(params, 's');
    if (legacyToken !== undefined || legacySalt !== undefined) {
      throw new SubsonicProtocolError(
        41,
        'Token authentication (t + s) is not supported because Sonora stores passwords with Argon2id. Use apiKey or password authentication.',
      );
    }

    // 2. Check OpenSubsonic `apiKey` parameter (or header / session cookie)
    const apiKeyParam = getParamString(params, 'apiKey')?.trim();
    if (apiKeyParam) {
      const keyHash = sha256Hex(apiKeyParam);
      const apiKeyRecord = repos.apiKeys.findActiveByKeyHash(keyHash);
      if (!apiKeyRecord) {
        throw new SubsonicProtocolError(40, 'Invalid or revoked API key');
      }
      const user = repos.users.getUserById(apiKeyRecord.userId);
      if (!user.isActive) {
        throw new SubsonicProtocolError(50, 'User account is disabled');
      }
      repos.apiKeys.touchApiKey(apiKeyRecord.id);
      return user;
    }

    // 3. Check `u` + `p` (`enc:<hex>` or plain password verified against Argon2id)
    const username = getParamString(params, 'u')?.trim();
    const rawPassword = getParamString(params, 'p');
    if (username && rawPassword !== undefined) {
      try {
        if (assertAuthRateLimitAllowed) {
          assertAuthRateLimitAllowed(request.ip);
        } else if (checkAuthRateLimit) {
          checkAuthRateLimit(request.ip);
        }
      } catch (err) {
        if (err instanceof RateLimitError) {
          throw new SubsonicProtocolError(50, err.message);
        }
        throw err;
      }

      const decodedPassword = decodeSubsonicPassword(rawPassword);
      const user = repos.users.findUserByUsername(username);
      if (!user || !user.isActive) {
        recordAuthRateLimitFailure?.(request.ip);
        throw new SubsonicProtocolError(40, 'Wrong username or password');
      }

      if (verifyPasswordWithLockout) {
        try {
          return verifyPasswordWithLockout(user, decodedPassword, request.ip);
        } catch (err) {
          if (err instanceof RateLimitError) {
            throw new SubsonicProtocolError(
              50,
              'Account is temporarily locked due to failed login attempts',
            );
          }
          if (err instanceof AuthError) {
            recordAuthRateLimitFailure?.(request.ip);
            throw new SubsonicProtocolError(40, 'Wrong username or password');
          }
          throw err;
        }
      }

      if (
        user.lockedUntil !== null &&
        new Date(user.lockedUntil).getTime() > Date.now()
      ) {
        throw new SubsonicProtocolError(
          50,
          'Account is temporarily locked due to failed login attempts',
        );
      }
      const valid = verifyPasswordArgon2id(decodedPassword, user.passwordHash);
      if (!valid) {
        recordAuthRateLimitFailure?.(request.ip);
        throw new SubsonicProtocolError(40, 'Wrong username or password');
      }
      return user;
    }

    // 4. Fallback to session cookie or Authorization header if present
    try {
      const authCtx = authenticateRequest(request);
      return authCtx.user;
    } catch {
      throw new SubsonicProtocolError(
        10,
        'Required authentication parameters missing (provide apiKey or u + p)',
      );
    }
  }

  function buildFavoriteMaps(userId: string): {
    trackStars: Map<string, string>;
    albumStars: Map<string, string>;
    artistStars: Map<string, string>;
  } {
    const favs = repos.favorites.listForUser(userId);
    const trackStars = new Map<string, string>();
    const albumStars = new Map<string, string>();
    const artistStars = new Map<string, string>();

    for (const fav of favs) {
      if (fav.entityType === 'track' && fav.trackId) {
        trackStars.set(fav.trackId, fav.createdAt);
      } else if (fav.entityType === 'album' && fav.albumId) {
        albumStars.set(fav.albumId, fav.createdAt);
      } else if (fav.entityType === 'artist' && fav.artistId) {
        artistStars.set(fav.artistId, fav.createdAt);
      }
    }

    return { trackStars, albumStars, artistStars };
  }

  function enrichTrackToChild(
    track: Track,
    trackStars: Map<string, string>,
  ): SubsonicChild {
    let album: Album | null = null;
    if (track.albumId) {
      try {
        album = repos.catalog.getAlbumById(track.albumId);
      } catch {
        album = null;
      }
    }

    const credits = repos.catalog.getTrackArtists(track.id);
    let artistName =
      credits.length > 0
        ? credits.map((c) => c.artistName).join(', ')
        : undefined;
    if (!artistName && track.primaryArtistId) {
      try {
        artistName = repos.catalog.getArtistById(track.primaryArtistId).name;
      } catch {
        artistName = undefined;
      }
    }

    const genres = repos.catalog.getTrackGenres(track.id);
    const genreName = genres[0]?.name;

    return mapTrackToSubsonicChild(track, {
      album,
      artistName,
      genreName,
      starredAt: trackStars.get(track.id),
    });
  }

  function enrichAlbumToId3(
    album: Album,
    albumStars: Map<string, string>,
    trackStars?: Map<string, string>,
    includeSongs = false,
  ): SubsonicAlbumID3 {
    const tracks = repos.catalog.listTracksForAlbum(album.id);
    const durationSeconds = Math.round(
      tracks.reduce((sum, t) => sum + t.durationMs, 0) / 1000,
    );

    const albumCredits = repos.catalog.getAlbumArtists(album.id);
    let artistName =
      albumCredits.length > 0
        ? albumCredits.map((c) => c.artistName).join(', ')
        : undefined;
    if (!artistName && album.albumArtistId) {
      try {
        artistName = repos.catalog.getArtistById(album.albumArtistId).name;
      } catch {
        artistName = undefined;
      }
    }

    let genreName: string | undefined;
    const firstTrack = tracks[0];
    if (firstTrack) {
      const genres = repos.catalog.getTrackGenres(firstTrack.id);
      genreName = genres[0]?.name;
    }

    const songs =
      includeSongs && trackStars
        ? tracks.map((t) => enrichTrackToChild(t, trackStars))
        : undefined;

    return mapAlbumToSubsonic(album, {
      artistName,
      songCount: tracks.length,
      durationSeconds,
      genreName,
      starredAt: albumStars.get(album.id),
      songs,
    });
  }

  function enrichArtistToId3(
    artistId: string,
    artistStars: Map<string, string>,
  ): SubsonicArtistID3 {
    const artist = repos.catalog.getArtistById(artistId);
    const albums = repos.catalog.listAlbumsForArtist(artist.id);
    const albumWithCover = albums.find((a) => a.coverArtPath !== null);

    return mapArtistToSubsonic(artist, {
      albumCount: albums.length,
      starredAt: artistStars.get(artist.id),
      coverArtId: albumWithCover?.id,
    });
  }

  function sendSubsonicSuccess(
    reply: FastifyReply,
    bodyFields: Record<string, unknown>,
    envelopeOptions: SubsonicEnvelopeOptions,
  ): FastifyReply {
    const payload = serializeSubsonicResponse(bodyFields, envelopeOptions);
    reply.header('Content-Type', payload.contentType);
    return reply.status(200).send(payload.body);
  }

  function sendSubsonicFailure(
    reply: FastifyReply,
    code: SubsonicErrorCode,
    message: string,
    envelopeOptions: SubsonicEnvelopeOptions,
  ): FastifyReply {
    const payload = serializeSubsonicError(code, message, envelopeOptions);
    reply.header('Content-Type', payload.contentType);
    return reply.status(200).send(payload.body);
  }

  function serveSubsonicSeekableFile(
    request: FastifyRequest,
    reply: FastifyReply,
    filePath: string,
    contentType: string,
    etagValue: string,
    mtimeMs: number,
  ): FastifyReply {
    return serveSeekableAudioFile(
      request,
      reply,
      filePath,
      contentType,
      etagValue,
      mtimeMs,
      () => {
        throw new SubsonicProtocolError(70, 'Audio file is missing on disk');
      },
    );
  }

  async function handleSubsonicEndpoint(
    request: FastifyRequest<{ Params: { rawMethod: string } }>,
    reply: FastifyReply,
  ): Promise<FastifyReply> {
    const params = mergeSubsonicParams(request);
    const format = normalizeSubsonicFormat(getParamString(params, 'f'));
    const callback = getParamString(params, 'callback');
    const envelopeOptions: SubsonicEnvelopeOptions = {
      format,
      callback,
      serverName: config.APP_NAME,
      serverVersion: '0.1.0',
    };

    const rawMethod = request.params.rawMethod;
    const method = rawMethod.endsWith('.view')
      ? rawMethod.slice(0, -'.view'.length)
      : rawMethod;

    try {
      const user = authenticateSubsonic(request, params);

      switch (method) {
        case 'ping': {
          return sendSubsonicSuccess(reply, {}, envelopeOptions);
        }

        case 'getLicense': {
          return sendSubsonicSuccess(
            reply,
            {
              license: {
                valid: true,
                email: `${user.username}@sonora.local`,
                licenseExpires: '2099-12-31T23:59:59.000Z',
              },
            },
            envelopeOptions,
          );
        }

        case 'getOpenSubsonicExtensions': {
          return sendSubsonicSuccess(
            reply,
            {
              openSubsonicExtensions: [
                { name: 'apiKeyAuthentication', versions: [1] },
                { name: 'formPost', versions: [1] },
                { name: 'audioEffectPresets', versions: [1] },
              ],
            },
            envelopeOptions,
          );
        }

        case 'getMusicFolders': {
          const libraries = repos.libraries
            .listLibraries()
            .filter((lib) => lib.isEnabled);
          return sendSubsonicSuccess(
            reply,
            {
              musicFolders: {
                musicFolder: libraries.map((lib) => ({
                  id: lib.id,
                  name: lib.name,
                })),
              },
            },
            envelopeOptions,
          );
        }

        case 'getArtists': {
          const { artistStars } = buildFavoriteMaps(user.id);
          const allArtists = repos.catalog.listArtists();
          const mapped = allArtists.map((artist) =>
            enrichArtistToId3(artist.id, artistStars),
          );
          const indexGroups = groupArtistsByIndex(mapped);

          return sendSubsonicSuccess(
            reply,
            {
              artists: {
                ignoredArticles: IGNORED_ARTICLES,
                index: indexGroups,
              },
            },
            envelopeOptions,
          );
        }

        case 'getArtist': {
          const artistId = stripEntityPrefix(
            getRequiredParamString(params, 'id'),
          );
          const { artistStars, albumStars } = buildFavoriteMaps(user.id);
          const artistDto = enrichArtistToId3(artistId, artistStars);
          const albums = repos.catalog
            .listAlbumsForArtist(artistId)
            .map((album) => enrichAlbumToId3(album, albumStars, undefined));

          return sendSubsonicSuccess(
            reply,
            {
              artist: {
                ...artistDto,
                album: albums,
              },
            },
            envelopeOptions,
          );
        }

        case 'getAlbum': {
          const albumId = stripEntityPrefix(
            getRequiredParamString(params, 'id'),
          );
          const album = repos.catalog.getAlbumById(albumId);
          const { albumStars, trackStars } = buildFavoriteMaps(user.id);
          const albumDto = enrichAlbumToId3(
            album,
            albumStars,
            trackStars,
            true,
          );

          return sendSubsonicSuccess(
            reply,
            {
              album: albumDto,
            },
            envelopeOptions,
          );
        }

        case 'getSong': {
          const trackId = stripEntityPrefix(
            getRequiredParamString(params, 'id'),
          );
          const track = repos.catalog.getTrackById(trackId);
          if (track.deletedAt !== null) {
            throw new SubsonicProtocolError(70, 'Song not found');
          }
          const { trackStars } = buildFavoriteMaps(user.id);
          const songDto = enrichTrackToChild(track, trackStars);

          return sendSubsonicSuccess(
            reply,
            {
              song: songDto,
            },
            envelopeOptions,
          );
        }

        case 'getAlbumList2': {
          const listType = getRequiredParamString(params, 'type');
          const size = Math.min(
            Math.max(getParamInt(params, 'size', 10), 1),
            500,
          );
          const offset = Math.max(getParamInt(params, 'offset', 0), 0);

          const { albumStars } = buildFavoriteMaps(user.id);
          let albums = repos.catalog.listAlbums();

          if (listType === 'alphabeticalByName') {
            albums = [...albums].sort((a, b) =>
              (a.sortTitle ?? a.normalizedTitle).localeCompare(
                b.sortTitle ?? b.normalizedTitle,
              ),
            );
          } else if (listType === 'alphabeticalByArtist') {
            albums = [...albums].sort((a, b) => {
              const artistA = a.albumArtistId
                ? repos.catalog.getArtistById(a.albumArtistId).name
                : '';
              const artistB = b.albumArtistId
                ? repos.catalog.getArtistById(b.albumArtistId).name
                : '';
              const cmp = artistA.localeCompare(artistB);
              return cmp !== 0
                ? cmp
                : a.normalizedTitle.localeCompare(b.normalizedTitle);
            });
          } else if (listType === 'newest') {
            albums = [...albums].sort((a, b) =>
              b.createdAt.localeCompare(a.createdAt),
            );
          } else if (listType === 'starred') {
            albums = albums.filter((a) => albumStars.has(a.id));
          } else if (listType === 'byYear') {
            const fromYear = getParamInt(params, 'fromYear', 0);
            const toYear = getParamInt(params, 'toYear', 9999);
            const minYear = Math.min(fromYear, toYear);
            const maxYear = Math.max(fromYear, toYear);
            albums = albums
              .filter(
                (a) =>
                  a.releaseYear !== null &&
                  a.releaseYear >= minYear &&
                  a.releaseYear <= maxYear,
              )
              .sort((a, b) =>
                fromYear <= toYear
                  ? (a.releaseYear ?? 0) - (b.releaseYear ?? 0)
                  : (b.releaseYear ?? 0) - (a.releaseYear ?? 0),
              );
          } else if (listType === 'byGenre') {
            const targetGenre = getRequiredParamString(params, 'genre')
              .trim()
              .toLowerCase();
            albums = albums.filter((album) => {
              const tracks = repos.catalog.listTracksForAlbum(album.id);
              return tracks.some((t) =>
                repos.catalog
                  .getTrackGenres(t.id)
                  .some((g) => g.name.toLowerCase() === targetGenre),
              );
            });
          } else if (listType === 'recent' || listType === 'frequent') {
            const history = repos.playHistory.listForUser(user.id, 500);
            const albumScores = new Map<string, number>();
            for (const entry of history) {
              try {
                const track = repos.catalog.getTrackById(entry.trackId);
                if (track.albumId) {
                  if (listType === 'recent') {
                    const ts = new Date(entry.playedAt).getTime();
                    const prev = albumScores.get(track.albumId) ?? 0;
                    if (ts > prev) albumScores.set(track.albumId, ts);
                  } else {
                    albumScores.set(
                      track.albumId,
                      (albumScores.get(track.albumId) ?? 0) + 1,
                    );
                  }
                }
              } catch {
                // Skip removed tracks
              }
            }
            albums = albums
              .filter((a) => albumScores.has(a.id))
              .sort(
                (a, b) =>
                  (albumScores.get(b.id) ?? 0) - (albumScores.get(a.id) ?? 0),
              );
          } else if (listType === 'random') {
            albums = [...albums];
          } else {
            throw new SubsonicProtocolError(
              10,
              `Unsupported album list type '${listType}'`,
            );
          }

          const sliced = albums
            .slice(offset, offset + size)
            .map((a) => enrichAlbumToId3(a, albumStars));

          return sendSubsonicSuccess(
            reply,
            {
              albumList2: {
                album: sliced,
              },
            },
            envelopeOptions,
          );
        }

        case 'search3': {
          const rawQuery = (getParamString(params, 'query') ?? '')
            .replace(/^"+|"+$/g, '')
            .trim();
          const artistCount = Math.min(
            Math.max(getParamInt(params, 'artistCount', 20), 0),
            500,
          );
          const artistOffset = Math.max(
            getParamInt(params, 'artistOffset', 0),
            0,
          );
          const albumCount = Math.min(
            Math.max(getParamInt(params, 'albumCount', 20), 0),
            500,
          );
          const albumOffset = Math.max(
            getParamInt(params, 'albumOffset', 0),
            0,
          );
          const songCount = Math.min(
            Math.max(getParamInt(params, 'songCount', 20), 0),
            500,
          );
          const songOffset = Math.max(getParamInt(params, 'songOffset', 0), 0);

          const { artistStars, albumStars, trackStars } = buildFavoriteMaps(
            user.id,
          );

          const matchedArtists =
            rawQuery === ''
              ? repos.catalog.listArtists()
              : repos.catalog.searchArtists(
                  rawQuery,
                  artistOffset + artistCount,
                );
          const matchedAlbums =
            rawQuery === ''
              ? repos.catalog.listAlbums()
              : repos.catalog.searchAlbums(rawQuery, albumOffset + albumCount);
          const matchedSongs =
            rawQuery === ''
              ? repos.catalog.listActiveTracks()
              : repos.catalog.searchTracks(rawQuery, songOffset + songCount);

          return sendSubsonicSuccess(
            reply,
            {
              searchResult3: {
                artist: matchedArtists
                  .slice(artistOffset, artistOffset + artistCount)
                  .map((a) => enrichArtistToId3(a.id, artistStars)),
                album: matchedAlbums
                  .slice(albumOffset, albumOffset + albumCount)
                  .map((al) => enrichAlbumToId3(al, albumStars)),
                song: matchedSongs
                  .slice(songOffset, songOffset + songCount)
                  .map((t) => enrichTrackToChild(t, trackStars)),
              },
            },
            envelopeOptions,
          );
        }

        case 'getPlaylists': {
          const accessible = repos.playlists.listAccessibleForUser(user.id);
          const mapped = accessible.map((pl) => {
            const owner = repos.users.getUserById(pl.ownerUserId);
            const entries = repos.playlists.listEntries(pl.id);
            let durationSeconds = 0;
            for (const entry of entries) {
              try {
                const track = repos.catalog.getTrackById(entry.trackId);
                durationSeconds += Math.round(track.durationMs / 1000);
              } catch {
                // ignore missing track
              }
            }
            return mapPlaylistToSubsonic(pl, {
              ownerUsername: owner.username,
              songCount: entries.length,
              durationSeconds,
            });
          });

          return sendSubsonicSuccess(
            reply,
            {
              playlists: {
                playlist: mapped,
              },
            },
            envelopeOptions,
          );
        }

        case 'getPlaylist': {
          const playlistId = getRequiredParamString(params, 'id');
          const playlist = repos.playlists.getPlaylistById(playlistId);
          if (playlist.ownerUserId !== user.id && !playlist.isPublic) {
            throw new SubsonicProtocolError(
              50,
              'Not authorized to view this private playlist',
            );
          }

          const { trackStars } = buildFavoriteMaps(user.id);
          const owner = repos.users.getUserById(playlist.ownerUserId);
          const rawEntries = repos.playlists.listEntries(playlist.id);
          const childEntries: SubsonicChild[] = [];
          let totalDurationSeconds = 0;

          for (const entry of rawEntries) {
            try {
              const track = repos.catalog.getTrackById(entry.trackId);
              if (track.deletedAt === null) {
                const child = enrichTrackToChild(track, trackStars);
                childEntries.push(child);
                totalDurationSeconds += child.duration;
              }
            } catch {
              // skip missing
            }
          }

          return sendSubsonicSuccess(
            reply,
            {
              playlist: mapPlaylistToSubsonic(playlist, {
                ownerUsername: owner.username,
                songCount: childEntries.length,
                durationSeconds: totalDurationSeconds,
                entries: childEntries,
              }),
            },
            envelopeOptions,
          );
        }

        case 'createPlaylist': {
          const existingPlaylistId = getParamString(
            params,
            'playlistId',
          )?.trim();
          const name = getParamString(params, 'name')?.trim();
          const songIds = getParamStringArray(params, 'songId').map(
            stripEntityPrefix,
          );

          let playlistId: string;
          if (existingPlaylistId) {
            const existing =
              repos.playlists.getPlaylistById(existingPlaylistId);
            if (existing.ownerUserId !== user.id && user.roleName !== 'admin') {
              throw new SubsonicProtocolError(
                50,
                'Not authorized to modify this playlist',
              );
            }
            if (name) {
              repos.playlists.updatePlaylist(existing.id, { name });
            }
            const currentEntries = repos.playlists.listEntries(existing.id);
            for (const entry of currentEntries) {
              repos.playlists.removeEntry(existing.id, entry.id);
            }
            playlistId = existing.id;
          } else {
            if (!name) {
              throw new SubsonicProtocolError(
                10,
                "Required parameter 'name' or 'playlistId' is missing",
              );
            }
            const created = repos.playlists.createPlaylist({
              ownerUserId: user.id,
              name,
              isPublic: false,
            });
            playlistId = created.id;
          }

          for (const trackId of songIds) {
            const track = repos.catalog.getTrackById(trackId);
            repos.playlists.addTrack(playlistId, track.id);
          }

          const updatedPlaylist = repos.playlists.getPlaylistById(playlistId);
          const { trackStars } = buildFavoriteMaps(user.id);
          const entries = repos.playlists
            .listEntries(playlistId)
            .map((e) =>
              enrichTrackToChild(
                repos.catalog.getTrackById(e.trackId),
                trackStars,
              ),
            );

          return sendSubsonicSuccess(
            reply,
            {
              playlist: mapPlaylistToSubsonic(updatedPlaylist, {
                ownerUsername: user.username,
                songCount: entries.length,
                durationSeconds: entries.reduce((s, e) => s + e.duration, 0),
                entries,
              }),
            },
            envelopeOptions,
          );
        }

        case 'updatePlaylist': {
          const playlistId = getRequiredParamString(params, 'playlistId');
          const playlist = repos.playlists.getPlaylistById(playlistId);
          if (playlist.ownerUserId !== user.id && user.roleName !== 'admin') {
            throw new SubsonicProtocolError(
              50,
              'Not authorized to update this playlist',
            );
          }

          const name = getParamString(params, 'name')?.trim();
          const comment = getParamString(params, 'comment');
          const publicRaw = getParamString(params, 'public');
          const isPublic =
            publicRaw !== undefined
              ? getParamBool(params, 'public', playlist.isPublic)
              : undefined;

          if (
            name !== undefined ||
            comment !== undefined ||
            isPublic !== undefined
          ) {
            repos.playlists.updatePlaylist(playlist.id, {
              name: name || undefined,
              description: comment,
              isPublic,
            });
          }

          const removeIndices = getParamStringArray(params, 'songIndexToRemove')
            .map((idx) => Number(idx))
            .filter((idx) => Number.isInteger(idx) && idx >= 0)
            .sort((a, b) => b - a);

          if (removeIndices.length > 0) {
            const currentEntries = repos.playlists.listEntries(playlist.id);
            for (const removeIdx of removeIndices) {
              const target = currentEntries[removeIdx];
              if (target) {
                repos.playlists.removeEntry(playlist.id, target.id);
              }
            }
          }

          const songsToAdd = getParamStringArray(params, 'songIdToAdd').map(
            stripEntityPrefix,
          );
          for (const trackId of songsToAdd) {
            const track = repos.catalog.getTrackById(trackId);
            repos.playlists.addTrack(playlist.id, track.id);
          }

          return sendSubsonicSuccess(reply, {}, envelopeOptions);
        }

        case 'deletePlaylist': {
          const playlistId = getRequiredParamString(params, 'id');
          const playlist = repos.playlists.getPlaylistById(playlistId);
          if (playlist.ownerUserId !== user.id && user.roleName !== 'admin') {
            throw new SubsonicProtocolError(
              50,
              'Not authorized to delete this playlist',
            );
          }
          repos.playlists.deletePlaylist(playlist.id);
          return sendSubsonicSuccess(reply, {}, envelopeOptions);
        }

        case 'star':
        case 'unstar': {
          const isStar = method === 'star';
          const ids = getParamStringArray(params, 'id').map(stripEntityPrefix);
          const albumIds = getParamStringArray(params, 'albumId').map(
            stripEntityPrefix,
          );
          const artistIds = getParamStringArray(params, 'artistId').map(
            stripEntityPrefix,
          );

          if (
            ids.length === 0 &&
            albumIds.length === 0 &&
            artistIds.length === 0
          ) {
            throw new SubsonicProtocolError(
              10,
              "At least one of 'id', 'albumId', or 'artistId' must be provided",
            );
          }

          for (const rawId of ids) {
            // Try track first, then album, then artist
            let resolvedType: 'track' | 'album' | 'artist' = 'track';
            try {
              repos.catalog.getTrackById(rawId);
              resolvedType = 'track';
            } catch {
              try {
                repos.catalog.getAlbumById(rawId);
                resolvedType = 'album';
              } catch {
                repos.catalog.getArtistById(rawId);
                resolvedType = 'artist';
              }
            }

            if (isStar) {
              repos.favorites.star({
                userId: user.id,
                entityType: resolvedType,
                targetId: rawId,
              });
            } else {
              repos.favorites.unstar(user.id, resolvedType, rawId);
            }
          }

          for (const albumId of albumIds) {
            repos.catalog.getAlbumById(albumId);
            if (isStar) {
              repos.favorites.star({
                userId: user.id,
                entityType: 'album',
                targetId: albumId,
              });
            } else {
              repos.favorites.unstar(user.id, 'album', albumId);
            }
          }

          for (const artistId of artistIds) {
            repos.catalog.getArtistById(artistId);
            if (isStar) {
              repos.favorites.star({
                userId: user.id,
                entityType: 'artist',
                targetId: artistId,
              });
            } else {
              repos.favorites.unstar(user.id, 'artist', artistId);
            }
          }

          return sendSubsonicSuccess(reply, {}, envelopeOptions);
        }

        case 'getStarred2': {
          const { artistStars, albumStars, trackStars } = buildFavoriteMaps(
            user.id,
          );
          const starredArtists: SubsonicArtistID3[] = [];
          const starredAlbums: SubsonicAlbumID3[] = [];
          const starredSongs: SubsonicChild[] = [];

          for (const [artistId] of artistStars) {
            try {
              starredArtists.push(enrichArtistToId3(artistId, artistStars));
            } catch {
              // ignore missing
            }
          }

          for (const [albumId] of albumStars) {
            try {
              const album = repos.catalog.getAlbumById(albumId);
              starredAlbums.push(enrichAlbumToId3(album, albumStars));
            } catch {
              // ignore missing
            }
          }

          for (const [trackId] of trackStars) {
            try {
              const track = repos.catalog.getTrackById(trackId);
              if (track.deletedAt === null) {
                starredSongs.push(enrichTrackToChild(track, trackStars));
              }
            } catch {
              // ignore missing
            }
          }

          return sendSubsonicSuccess(
            reply,
            {
              starred2: {
                artist: starredArtists,
                album: starredAlbums,
                song: starredSongs,
              },
            },
            envelopeOptions,
          );
        }

        case 'scrobble': {
          const ids = getParamStringArray(params, 'id').map(stripEntityPrefix);
          if (ids.length === 0) {
            throw new SubsonicProtocolError(
              10,
              "Required parameter 'id' is missing",
            );
          }
          const submission = getParamBool(params, 'submission', true);
          const clientName = getParamString(params, 'c') ?? 'OpenSubsonic';

          let anyEnqueued = false;
          for (const trackId of ids) {
            const track = repos.catalog.getTrackById(trackId);
            const entry = repos.playHistory.recordPlay({
              userId: user.id,
              trackId: track.id,
              completed: submission,
              positionMs: submission ? track.durationMs : 0,
              clientName,
            });
            if (submission) {
              if (
                enqueueListenBrainzScrobbleIfEnabled({
                  userId: user.id,
                  trackId: track.id,
                  playedAtIso: entry.playedAt,
                  completed: true,
                  config,
                  repos,
                })
              ) {
                anyEnqueued = true;
              }
            } else {
              await submitListenBrainzPlayingNow({
                userId: user.id,
                trackId: track.id,
                config,
                repos,
              });
            }
          }
          if (anyEnqueued) {
            await flushScrobbleQueue({
              userId: user.id,
              config,
              repos,
            });
          }

          return sendSubsonicSuccess(reply, {}, envelopeOptions);
        }

        case 'getLyricsBySongId': {
          const trackId = stripEntityPrefix(
            getRequiredParamString(params, 'id'),
          );
          const track = repos.catalog.getTrackById(trackId);
          const artistName = track.primaryArtistId
            ? repos.catalog.getArtistById(track.primaryArtistId).name
            : 'Unknown Artist';
          const resolved = await resolveTrackLyrics({
            trackId: track.id,
            config,
            repos,
          });
          return sendSubsonicSuccess(
            reply,
            {
              lyricsList: {
                structuredLyrics:
                  resolved.lines.length > 0
                    ? [
                        {
                          displayArtist: artistName,
                          displayTitle: track.title,
                          lang: 'und',
                          synced: resolved.isSynced,
                          line: resolved.lines.map((l) => ({
                            start: l.timeMs,
                            value: l.text,
                          })),
                        },
                      ]
                    : [],
              },
            },
            envelopeOptions,
          );
        }

        case 'getUser': {
          const targetUsername =
            getParamString(params, 'username')?.trim() ?? user.username;
          if (targetUsername !== user.username && user.roleName !== 'admin') {
            throw new SubsonicProtocolError(
              50,
              'Not authorized to inspect other user profiles',
            );
          }
          const targetUser = repos.users.findUserByUsername(targetUsername);
          if (!targetUser) {
            throw new SubsonicProtocolError(70, 'Requested user not found');
          }

          return sendSubsonicSuccess(
            reply,
            {
              user: mapUserToSubsonic(targetUser),
            },
            envelopeOptions,
          );
        }

        case 'stream': {
          const trackId = stripEntityPrefix(
            getRequiredParamString(params, 'id'),
          );
          const track = repos.catalog.getTrackById(trackId);
          if (track.deletedAt !== null) {
            throw new SubsonicProtocolError(70, 'Track not found');
          }

          const library = repos.libraries.getLibraryById(track.libraryId);
          const safeFilePath = verifySafeLibraryFilePath(
            track.filePath,
            library.rootPath,
          );

          applyReplayGainHeaders(reply, track);

          const rawFormatParam = (
            getParamString(params, 'format') ?? 'raw'
          ).trim();
          const rawFormat = rawFormatParam.toLowerCase();
          const maxBitRateRaw =
            getParamString(params, 'maxBitRate') ??
            getParamString(params, 'maxBitrate');
          const maxBitRate = maxBitRateRaw ? Number(maxBitRateRaw) : 0;

          const explicitPreset = getParamString(params, 'preset')?.trim();
          const formatPresetMatch = /^preset[_:]([a-zA-Z0-9_:-]+)$/i.exec(
            rawFormatParam,
          );
          const requestedPreset =
            explicitPreset || formatPresetMatch?.[1] || undefined;

          if (requestedPreset && effectRenderManager) {
            const renderFormat: RenderTrackFormat =
              rawFormat === 'opus' ||
              rawFormat === 'mp3' ||
              rawFormat === 'aac' ||
              rawFormat === 'flac' ||
              rawFormat === 'wav'
                ? rawFormat
                : 'mp3';
            const intensityRaw = getParamString(params, 'intensity');
            let intensity = 1;
            if (intensityRaw !== undefined && intensityRaw.trim() !== '') {
              const parsedIntensity = Number(intensityRaw);
              if (Number.isFinite(parsedIntensity)) {
                intensity =
                  parsedIntensity > 1
                    ? Math.min(1, Math.max(0, parsedIntensity / 100))
                    : Math.min(1, Math.max(0, parsedIntensity));
              }
            }

            const rendered = await effectRenderManager.renderTrack({
              track,
              safeInputPath: safeFilePath,
              userId: user.id,
              presetParam: requestedPreset,
              format: renderFormat,
              requestedBitrateKbps: maxBitRate > 0 ? maxBitRate : undefined,
              intensity,
            });

            reply.header('X-Sonora-Render-Cache', rendered.cacheStatus);
            reply.header(
              'X-Sonora-Render-Preset',
              rendered.resolvedPreset.presetKey,
            );
            reply.header('X-Sonora-Render-Format', rendered.extension);
            const etag = `"fx-${rendered.cacheKey}-${String(rendered.sizeBytes)}"`;
            return serveSubsonicSeekableFile(
              request,
              reply,
              rendered.filePath,
              rendered.contentType,
              etag,
              rendered.mtimeMs,
            );
          }

          if (
            (rawFormat === 'raw' && (!maxBitRate || maxBitRate <= 0)) ||
            rawFormat === 'flac' ||
            rawFormat === 'hires' ||
            maxBitRate >= 1411
          ) {
            const contentType = resolveAudioContentType(
              track.codec,
              safeFilePath,
            );
            const etag = `"${track.fileHashSha256}-${String(track.fileSizeBytes)}"`;
            return serveSubsonicSeekableFile(
              request,
              reply,
              safeFilePath,
              contentType,
              etag,
              track.fileMtimeMs,
            );
          }

          const transcodeFormat: TranscodeFormat =
            rawFormat === 'opus' || rawFormat === 'mp3' || rawFormat === 'aac'
              ? rawFormat
              : 'mp3';
          const bitrateKbps = normalizeTranscodeBitrate(
            transcodeFormat,
            maxBitRate > 0 ? maxBitRate : undefined,
          );
          const profile = TRANSCODE_PROFILES[transcodeFormat];
          const cacheKey = transcodeCache.computeKey(
            track.fileHashSha256,
            transcodeFormat,
            bitrateKbps,
          );

          const cachedHit = transcodeCache.get(cacheKey);
          if (cachedHit) {
            reply.header('X-Sonora-Transcode-Cache', 'HIT');
            reply.header('X-Sonora-Transcode-Bitrate', String(bitrateKbps));
            const etag = `"tc-${cacheKey}-${String(cachedHit.sizeBytes)}"`;
            return serveSubsonicSeekableFile(
              request,
              reply,
              cachedHit.filePath,
              profile.contentType,
              etag,
              cachedHit.mtimeMs,
            );
          }

          reply.header('X-Sonora-Transcode-Cache', 'MISS');
          reply.header('X-Sonora-Transcode-Bitrate', String(bitrateKbps));
          reply.header('Content-Type', profile.contentType);
          reply.header('Cache-Control', 'no-store');

          if (request.method === 'HEAD') {
            return reply.status(200).send();
          }

          const abortController = new AbortController();
          const onDisconnect = (): void => {
            abortController.abort();
          };
          request.raw.once('aborted', onDisconnect);
          reply.raw.once('close', onDisconnect);

          let liveHandle: LiveTranscodeHandle;
          try {
            liveHandle = await startLiveTranscode({
              inputPath: safeFilePath,
              fileSha256: track.fileHashSha256,
              format: transcodeFormat,
              bitrateKbps,
              semaphore: transcodeSemaphore,
              cache: transcodeCache,
              ffmpegBinary,
              signal: abortController.signal,
            });
          } catch (err) {
            request.raw.removeListener('aborted', onDisconnect);
            reply.raw.removeListener('close', onDisconnect);
            throw err;
          }

          liveHandle.stream.once('close', () => {
            request.raw.removeListener('aborted', onDisconnect);
            reply.raw.removeListener('close', onDisconnect);
          });

          return reply.status(200).send(liveHandle.stream);
        }

        case 'download': {
          const trackId = stripEntityPrefix(
            getRequiredParamString(params, 'id'),
          );
          const track = repos.catalog.getTrackById(trackId);
          if (track.deletedAt !== null) {
            throw new SubsonicProtocolError(70, 'Track not found');
          }

          const library = repos.libraries.getLibraryById(track.libraryId);
          const safeFilePath = verifySafeLibraryFilePath(
            track.filePath,
            library.rootPath,
          );

          const requestedPreset = getParamString(params, 'preset')?.trim();
          if (requestedPreset && effectRenderManager) {
            const rawFormat = (
              getParamString(params, 'format') ?? 'mp3'
            ).toLowerCase();
            const renderFormat: RenderTrackFormat =
              rawFormat === 'opus' ||
              rawFormat === 'mp3' ||
              rawFormat === 'aac' ||
              rawFormat === 'flac' ||
              rawFormat === 'wav'
                ? rawFormat
                : 'mp3';
            const bitrateRaw = getParamString(params, 'bitrate');
            const bitrate = bitrateRaw ? Number(bitrateRaw) : undefined;
            const rendered = await effectRenderManager.renderTrack({
              track,
              safeInputPath: safeFilePath,
              userId: user.id,
              presetParam: requestedPreset,
              format: renderFormat,
              requestedBitrateKbps: bitrate,
            });
            reply.header('X-Sonora-Render-Cache', rendered.cacheStatus);
            reply.header(
              'X-Sonora-Render-Preset',
              rendered.resolvedPreset.presetKey,
            );
            reply.header(
              'Content-Disposition',
              `attachment; filename="${rendered.downloadFilename}"`,
            );
            const etag = `"fx-${rendered.cacheKey}-${String(rendered.sizeBytes)}"`;
            return serveSubsonicSeekableFile(
              request,
              reply,
              rendered.filePath,
              rendered.contentType,
              etag,
              rendered.mtimeMs,
            );
          }

          const contentType = resolveAudioContentType(
            track.codec,
            safeFilePath,
          );
          const downloadFilename = path
            .basename(safeFilePath)
            .replace(/["\r\n]/g, '_');

          reply.header(
            'Content-Disposition',
            `attachment; filename="${downloadFilename}"`,
          );
          const etag = `"${track.fileHashSha256}-${String(track.fileSizeBytes)}"`;
          return serveSubsonicSeekableFile(
            request,
            reply,
            safeFilePath,
            contentType,
            etag,
            track.fileMtimeMs,
          );
        }

        case 'getCoverArt': {
          const rawId = stripEntityPrefix(getRequiredParamString(params, 'id'));
          const requestedSize = getParamInt(params, 'size', 512);
          const sizeBucket: '128' | '256' | '512' | 'original' =
            requestedSize <= 128
              ? '128'
              : requestedSize <= 256
                ? '256'
                : requestedSize <= 512
                  ? '512'
                  : 'original';

          let coverArtFilename: string | null = null;
          try {
            const album = repos.catalog.getAlbumById(rawId);
            coverArtFilename = album.coverArtPath;
          } catch {
            try {
              const track = repos.catalog.getTrackById(rawId);
              coverArtFilename = track.coverArtPath;
              if (!coverArtFilename && track.albumId) {
                const album = repos.catalog.getAlbumById(track.albumId);
                coverArtFilename = album.coverArtPath;
              }
            } catch {
              try {
                const artistAlbums = repos.catalog.listAlbumsForArtist(rawId);
                coverArtFilename =
                  artistAlbums.find((a) => a.coverArtPath !== null)
                    ?.coverArtPath ?? null;
              } catch {
                throw new SubsonicProtocolError(70, 'Cover art not found');
              }
            }
          }

          if (!coverArtFilename) {
            throw new SubsonicProtocolError(70, 'Cover art not found');
          }

          const { filePath, contentType } = resolveCoverVariantPath(
            config.COVER_CACHE_DIR,
            coverArtFilename,
            sizeBucket,
          );
          let stat: fs.Stats;
          try {
            stat = fs.statSync(filePath);
          } catch {
            throw new SubsonicProtocolError(70, 'Cover art not found');
          }
          reply.header('Content-Type', contentType);
          reply.header('Content-Length', String(stat.size));
          reply.header('Cache-Control', 'private, max-age=86400');

          if (request.method === 'HEAD') {
            return reply.status(200).send();
          }

          return reply.status(200).send(fs.createReadStream(filePath));
        }

        default: {
          throw new SubsonicProtocolError(
            0,
            `Unknown or unsupported OpenSubsonic endpoint '${method}'`,
          );
        }
      }
    } catch (err) {
      if (err instanceof RangeNotSatisfiableError) {
        reply.header('Content-Range', `bytes */${String(err.totalSizeBytes)}`);
        return reply.status(416).send();
      }
      if (err instanceof SubsonicProtocolError) {
        return sendSubsonicFailure(
          reply,
          err.subsonicCode,
          err.message,
          envelopeOptions,
        );
      }
      if (err instanceof NotFoundError) {
        return sendSubsonicFailure(reply, 70, err.message, envelopeOptions);
      }
      if (err instanceof ForbiddenError) {
        return sendSubsonicFailure(reply, 50, err.message, envelopeOptions);
      }
      if (err instanceof SonoraError) {
        const mappedCode: SubsonicErrorCode =
          err.statusCode === 401
            ? 40
            : err.statusCode === 403
              ? 50
              : err.statusCode === 404
                ? 70
                : 0;
        return sendSubsonicFailure(
          reply,
          mappedCode,
          err.message,
          envelopeOptions,
        );
      }

      request.log.error({ err }, 'Unhandled error in OpenSubsonic endpoint');
      return sendSubsonicFailure(
        reply,
        0,
        'Internal server error',
        envelopeOptions,
      );
    }
  }

  app.get<{ Params: { rawMethod: string } }>(
    '/rest/:rawMethod',
    handleSubsonicEndpoint,
  );
  app.post<{ Params: { rawMethod: string } }>(
    '/rest/:rawMethod',
    handleSubsonicEndpoint,
  );
}
