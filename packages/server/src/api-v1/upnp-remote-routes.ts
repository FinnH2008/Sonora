import path from 'node:path';
import {
  UpnpCastRequestSchema,
  UpnpCommandRequestSchema,
  ValidationError,
} from '@sonora/core';
import {
  resolveRadioContentType,
  resolveRadioDlnaContentFeatures,
  resolveRadioStreamExtension,
  shouldTranscodeRadioForDlna,
} from '../radio-relay.js';
import { resolveAudioContentType } from '../stream.js';
import {
  type ApiV1RouteContext,
  assertTrackLibraryAccess,
  resolveAllowedLibraries,
} from './shared.js';

function resolveCastBaseUrl(
  ctx: ApiV1RouteContext,
  requestHost: string | undefined,
  protocol: string,
): string {
  const origin = requestHost ? `${protocol}://${requestHost}` : undefined;
  const dlnaBase = ctx.dlnaController?.getStatus(origin).deviceDescriptionUrl;
  if (dlnaBase) {
    try {
      return new URL(dlnaBase).origin;
    } catch {
      // fall through
    }
  }
  return origin ?? `http://127.0.0.1:${String(ctx.config.PORT)}`;
}

function buildTrackDlnaContentFeatures(mime: string): string {
  const flags = '01700000000000000000000000000000';
  if (mime === 'audio/mpeg') {
    return `DLNA.ORG_PN=MP3;DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=${flags}`;
  }
  return `DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=${flags}`;
}

export function registerUpnpRemoteRoutes(ctx: ApiV1RouteContext): void {
  const { app, repos, authenticateRequest, requireAuth, upnpControlPoint } =
    ctx;

  app.get(
    '/api/v1/upnp/renderers',
    { preHandler: requireAuth },
    async (_request, reply) => {
      return reply.status(200).send(upnpControlPoint.listRenderers());
    },
  );

  app.post(
    '/api/v1/upnp/renderers/discover',
    { preHandler: requireAuth },
    async (_request, reply) => {
      const discovered = await upnpControlPoint.discoverRenderers();
      return reply.status(200).send(discovered);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/upnp/renderers/:id/status',
    { preHandler: requireAuth },
    async (request, reply) => {
      const status = await upnpControlPoint.getStatus(request.params.id);
      return reply.status(200).send(status);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/upnp/renderers/:id/cast',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = UpnpCastRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues[0]?.message ?? 'Ungültige Cast-Anfrage',
        );
      }

      const baseUrl = resolveCastBaseUrl(
        ctx,
        request.headers.host,
        request.protocol,
      );

      if (parsed.data.radioStationId) {
        const station = repos.radioStations.getById(parsed.data.radioStationId);
        const transcodeToMp3 = shouldTranscodeRadioForDlna(station.codec);
        const mimeType = transcodeToMp3
          ? 'audio/mpeg'
          : resolveRadioContentType(station.codec);
        const ext = transcodeToMp3
          ? '.mp3'
          : resolveRadioStreamExtension(station.codec);
        const streamUrl = `${baseUrl}/dlna/radio/${encodeURIComponent(station.id)}${ext}`;
        const artistLabel =
          [station.genre, station.country]
            .filter(
              (p): p is string => typeof p === 'string' && p.trim().length > 0,
            )
            .join(' · ') || 'Internet-Radio';

        const status = await upnpControlPoint.castMedia(request.params.id, {
          streamUrl,
          mimeType,
          contentFeatures: resolveRadioDlnaContentFeatures(
            station.codec,
            transcodeToMp3,
          ),
          title: station.name,
          artist: artistLabel,
          album: 'Internet-Radio',
          artUrl:
            station.faviconUrl && /^https?:\/\//i.test(station.faviconUrl)
              ? station.faviconUrl
              : null,
          isLiveRadio: true,
          autoPlay: parsed.data.autoPlay,
        });
        return reply.status(200).send(status);
      }

      const trackId = parsed.data.trackId;
      if (!trackId) {
        throw new ValidationError('trackId oder radioStationId erforderlich');
      }
      const allowedLibraryIds = resolveAllowedLibraries(repos, authCtx.user);
      const track = repos.catalog.getTrackById(trackId);
      assertTrackLibraryAccess(allowedLibraryIds, track.libraryId);

      const ext = path.extname(track.filePath).toLowerCase() || '.flac';
      const mimeType = resolveAudioContentType(track.codec, track.filePath);
      const streamUrl = `${baseUrl}/dlna/stream/${encodeURIComponent(track.id)}${ext}`;
      const artist = track.primaryArtistId
        ? (() => {
            try {
              return repos.catalog.getArtistById(track.primaryArtistId).name;
            } catch {
              return null;
            }
          })()
        : null;
      const album = track.albumId
        ? (() => {
            try {
              return repos.catalog.getAlbumById(track.albumId).title;
            } catch {
              return null;
            }
          })()
        : null;
      const artUrl = track.coverArtPath
        ? `${baseUrl}/dlna/cover/${encodeURIComponent(track.albumId ?? track.id)}`
        : null;

      const status = await upnpControlPoint.castMedia(request.params.id, {
        streamUrl,
        mimeType,
        contentFeatures: buildTrackDlnaContentFeatures(mimeType),
        title: track.title,
        artist,
        album,
        artUrl,
        isLiveRadio: false,
        autoPlay: parsed.data.autoPlay,
      });
      return reply.status(200).send(status);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/upnp/renderers/:id/command',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = UpnpCommandRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues[0]?.message ?? 'Ungültiger UPnP-Befehl',
        );
      }
      const status = await upnpControlPoint.sendCommand(
        request.params.id,
        parsed.data,
      );
      return reply.status(200).send(status);
    },
  );
}
