import { z } from 'zod';
import {
  CreateJamSessionRequestSchema,
  ForbiddenError,
  InviteJamUserRequestSchema,
  JamControlActionSchema,
  JoinJamByCodeRequestSchema,
  JoinJamSessionRequestSchema,
  JoinPartyGuestRequestSchema,
  ManagePartyGuestRequestSchema,
  NotFoundError,
  PartyGuestActionRequestSchema,
  ResolveJamSuggestionRequestSchema,
  SuggestJamTrackRequestSchema,
  TransferJamHostRequestSchema,
  UpdatePartyPermissionsRequestSchema,
  ValidationError,
} from '@sonora/core';
import { serveCoverArtReply } from '../cover-http.js';
import { detectPrimaryLanIpv4 } from '../dlna.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { isPrivateLanIpv4 } from '../upnp-control-point.js';
import type { ApiV1RouteContext } from './shared.js';

export function registerJamAndPartyRoutes(ctx: ApiV1RouteContext): void {
  const { app, config, repos, authenticateRequest, requireAuth, jamManager } =
    ctx;
  let cachedLanIp: string | null = null;
  let cachedLanIpAtMs = 0;

  const resolveLanBaseUrl = (): string | null => {
    let dbAdvertiseHost = '';
    try {
      const rawDbHost = repos.settings.getSetting('dlna.advertise_host').value;
      if (typeof rawDbHost === 'string') {
        dbAdvertiseHost = rawDbHost.trim();
      }
    } catch {
      // Optional setting not present yet
    }
    const configuredHost = dbAdvertiseHost || config.DLNA_ADVERTISE_HOST.trim();

    let lanHost: string | null;
    if (configuredHost && isPrivateLanIpv4(configuredHost)) {
      lanHost = configuredHost;
    } else {
      const now = Date.now();
      if (now - cachedLanIpAtMs > 15_000) {
        const detected = detectPrimaryLanIpv4();
        cachedLanIp = detected && isPrivateLanIpv4(detected) ? detected : null;
        cachedLanIpAtMs = now;
      }
      lanHost = cachedLanIp;
    }
    if (!lanHost) {
      return null;
    }
    const addr = app.server.address();
    const listeningPort =
      addr && typeof addr === 'object' && addr.port > 0
        ? addr.port
        : config.PORT;
    if (!Number.isInteger(listeningPort) || listeningPort <= 0) {
      return null;
    }
    return `http://${lanHost}:${String(listeningPort)}`;
  };
  const partyJoinLimiter = new SlidingWindowRateLimiter(
    20,
    60_000,
    'Too many Party join attempts from this IP address',
  );
  const partyActionLimiter = new SlidingWindowRateLimiter(
    90,
    60_000,
    'Too many Party guest actions from this IP address',
  );
  const partyStateLimiter = new SlidingWindowRateLimiter(
    180,
    60_000,
    'Too many Party state requests from this IP address',
  );

  // Shared Listening Sessions (Jam)
  app.get(
    '/api/v1/jams',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const items = jamManager.listSessionsForUser(authCtx.user.id);
      return reply.status(200).send({ items, lanBaseUrl: resolveLanBaseUrl() });
    },
  );

  app.post(
    '/api/v1/jams',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = CreateJamSessionRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.createSession({
        name: parsed.data.name,
        hostUserId: authCtx.user.id,
        initialTrackIds: parsed.data.initialTrackIds,
        currentTrackId: parsed.data.currentTrackId,
        invitedUserIds: parsed.data.invitedUserIds,
        isPlaying: parsed.data.isPlaying,
        positionMs: parsed.data.positionMs,
        partyPermissions: parsed.data.partyPermissions,
      });

      return reply
        .status(201)
        .send({ session, lanBaseUrl: resolveLanBaseUrl() });
    },
  );

  app.post(
    '/api/v1/jams/join',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = JoinJamByCodeRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.joinByInviteCode({
        userId: authCtx.user.id,
        inviteCode: parsed.data.inviteCode,
      });

      return reply
        .status(200)
        .send({ session, lanBaseUrl: resolveLanBaseUrl() });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/jams/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const session = jamManager.getAuthorizedSession(
        request.params.id,
        authCtx.user.id,
      );
      return reply
        .status(200)
        .send({ session, lanBaseUrl: resolveLanBaseUrl() });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/jams/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      jamManager.closeSession({
        sessionId: request.params.id,
        actorUserId: authCtx.user.id,
      });
      return reply.status(200).send({ closed: true });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/invite',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = InviteJamUserRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      let targetUserId = parsed.data.userId;
      if (!targetUserId && parsed.data.username) {
        const userByUsername = repos.users.findUserByUsername(
          parsed.data.username,
        );
        if (!userByUsername) {
          throw new NotFoundError(
            `User '${parsed.data.username}' not found on this server`,
          );
        }
        targetUserId = userByUsername.id;
      }

      if (!targetUserId) {
        throw new ValidationError('Target user is required');
      }

      const session = jamManager.inviteUser({
        sessionId: request.params.id,
        actorUserId: authCtx.user.id,
        targetUserId,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/join',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = JoinJamSessionRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.joinSession({
        sessionId: request.params.id,
        userId: authCtx.user.id,
        inviteCode: parsed.data.inviteCode,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/leave',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const result = jamManager.leaveSession({
        sessionId: request.params.id,
        userId: authCtx.user.id,
      });

      return reply.status(200).send(result);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/host',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = TransferJamHostRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.transferHost({
        sessionId: request.params.id,
        actorUserId: authCtx.user.id,
        newHostUserId: parsed.data.newHostUserId,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/control',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = JamControlActionSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.applyControl({
        sessionId: request.params.id,
        actorUserId: authCtx.user.id,
        control: parsed.data,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/jams/:id/suggestions',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = SuggestJamTrackRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const suggestion = jamManager.suggestTrack({
        sessionId: request.params.id,
        userId: authCtx.user.id,
        trackId: parsed.data.trackId,
        note: parsed.data.note,
      });

      return reply.status(201).send({ suggestion });
    },
  );

  app.post<{ Params: { id: string; suggestionId: string } }>(
    '/api/v1/jams/:id/suggestions/:suggestionId/resolve',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = ResolveJamSuggestionRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.resolveSuggestion({
        sessionId: request.params.id,
        suggestionId: request.params.suggestionId,
        actorUserId: authCtx.user.id,
        decision: parsed.data.decision,
        playNext: parsed.data.playNext,
      });

      return reply.status(200).send({ session });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/jams/:id/events',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      jamManager.attachSseClient({
        sessionId: request.params.id,
        userId: authCtx.user.id,
        rawResponse: reply.raw,
      });
      return reply.hijack();
    },
  );

  // Party Mode Admin Configuration & Guest QR Endpoints
  app.put<{ Params: { id: string } }>(
    '/api/v1/jams/:id/party-permissions',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = UpdatePartyPermissionsRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.updatePartyPermissions({
        sessionId: request.params.id,
        actorUserId: authCtx.user.id,
        updates: parsed.data,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { id: string; guestId: string } }>(
    '/api/v1/jams/:id/party-guests/:guestId/manage',
    { preHandler: requireAuth },
    async (request, reply) => {
      const authCtx = authenticateRequest(request);
      const parsed = ManagePartyGuestRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const session = jamManager.managePartyGuest({
        sessionId: request.params.id,
        actorUserId: authCtx.user.id,
        guestId: request.params.guestId,
        action: parsed.data.action,
      });

      return reply.status(200).send({ session });
    },
  );

  app.post<{ Params: { inviteCode: string } }>(
    '/api/v1/party/:inviteCode/join',
    async (request, reply) => {
      partyJoinLimiter.check(request.ip);
      const parsed = JoinPartyGuestRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const result = jamManager.joinPartyGuest({
        inviteCode: request.params.inviteCode,
        nickname: parsed.data.nickname,
        guestId: parsed.data.guestId,
      });

      return reply.status(200).send(result);
    },
  );

  app.get<{
    Params: { inviteCode: string };
    Querystring: { guestId?: string; q?: string };
  }>('/api/v1/party/:inviteCode/state', async (request, reply) => {
    partyStateLimiter.check(request.ip);
    const result = jamManager.getPartyGuestState({
      inviteCode: request.params.inviteCode,
      guestId: request.query.guestId,
      searchQuery: request.query.q,
    });
    return reply.status(200).send(result);
  });

  app.post<{ Params: { inviteCode: string } }>(
    '/api/v1/party/:inviteCode/action',
    async (request, reply) => {
      partyActionLimiter.check(request.ip);
      const parsed = PartyGuestActionRequestSchema.safeParse(
        request.body ?? {},
      );
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues.map((i) => i.message).join('; '),
        );
      }

      const result = jamManager.applyPartyGuestAction({
        inviteCode: request.params.inviteCode,
        request: parsed.data,
      });

      return reply.status(200).send(result);
    },
  );

  const PartyCoverQuerySchema = z.object({
    size: z.enum(['128', '256', '512', 'original']).optional().default('512'),
  });

  app.get<{ Params: { inviteCode: string; id: string } }>(
    '/api/v1/party/:inviteCode/cover/:id',
    async (request, reply) => {
      partyStateLimiter.check(request.ip);
      const parsedQuery = PartyCoverQuerySchema.safeParse(request.query ?? {});
      if (!parsedQuery.success) {
        throw new ValidationError('Invalid cover art size parameter');
      }

      if (!repos.jams.hasActiveSessionByInviteCode(request.params.inviteCode)) {
        throw new NotFoundError(
          'Keine aktive Party-Session mit diesem Code gefunden.',
        );
      }
      if (!jamManager.isPartyGuestAccessAllowed(request.params.inviteCode)) {
        throw new ForbiddenError(
          'Der Gast-Zugang für diese Party-Session wurde vom Admin deaktiviert.',
        );
      }

      return serveCoverArtReply({
        request,
        reply,
        repos,
        coverCacheDir: config.COVER_CACHE_DIR,
        entityId: request.params.id,
        size: parsedQuery.data.size,
        cacheControl: 'private, max-age=3600',
      });
    },
  );
}
