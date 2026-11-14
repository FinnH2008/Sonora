import crypto from 'node:crypto';
import type { ServerResponse } from 'node:http';
import {
  ForbiddenError,
  type JamControlAction,
  type JamEventPayload,
  type JamSession,
  type JamSessionSummary,
  type JamSuggestion,
  NotFoundError,
  type PartyGuestActionRequest,
  type PartyGuestEntry,
  type PartyGuestStateResponse,
  type UpdatePartyPermissionsRequest,
} from '@sonora/core';
import type { SonoraRepositories } from '@sonora/db';

export interface JamClientConnection {
  connectionId: string;
  sessionId: string;
  userId: string;
  send: (payload: JamEventPayload) => void;
  close: () => void;
}

export function formatJamSseEvent(payload: JamEventPayload): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

export interface JamSessionManagerOptions {
  repos: SonoraRepositories;
  syncIntervalMs?: number | undefined;
  nowFn?: (() => number) | undefined;
}

export class JamSessionManager {
  private readonly repos: SonoraRepositories;
  private readonly syncIntervalMs: number;
  private readonly nowFn: () => number;
  private readonly connectionsBySession = new Map<
    string,
    Map<string, JamClientConnection>
  >();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  public constructor(options: JamSessionManagerOptions) {
    this.repos = options.repos;
    this.syncIntervalMs = options.syncIntervalMs ?? 2500;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  public startHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      return;
    }
    this.heartbeatTimer = setInterval(() => {
      this.emitPeriodicSync();
    }, this.syncIntervalMs);
    this.heartbeatTimer.unref();
  }

  public stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  public getConnectedUserIds(sessionId: string): Set<string> {
    const conns = this.connectionsBySession.get(sessionId);
    const userIds = new Set<string>();
    if (!conns) return userIds;
    for (const c of conns.values()) {
      userIds.add(c.userId);
    }
    return userIds;
  }

  public getConnectedUsersBySession(): Map<string, Set<string>> {
    const map = new Map<string, Set<string>>();
    for (const sessionId of this.connectionsBySession.keys()) {
      map.set(sessionId, this.getConnectedUserIds(sessionId));
    }
    return map;
  }

  public listSessionsForUser(userId: string): JamSessionSummary[] {
    return this.repos.jams.listAccessibleSessions(userId, {
      connectedUsersBySession: this.getConnectedUsersBySession(),
      nowMs: this.nowFn(),
    });
  }

  public createSession(input: {
    name: string;
    hostUserId: string;
    initialTrackIds?: string[] | undefined;
    currentTrackId?: string | null | undefined;
    invitedUserIds?: string[] | undefined;
    isPlaying?: boolean | undefined;
    positionMs?: number | undefined;
    partyPermissions?: UpdatePartyPermissionsRequest | undefined;
  }): JamSession {
    return this.repos.jams.createSession({
      ...input,
      nowMs: this.nowFn(),
    });
  }

  public getAuthorizedSession(sessionId: string, userId: string): JamSession {
    const session = this.repos.jams.getSessionById(sessionId, {
      connectedUserIds: this.getConnectedUserIds(sessionId),
      nowMs: this.nowFn(),
    });
    if (!session || session.status !== 'active') {
      throw new NotFoundError('Active Jam session not found');
    }
    if (!this.repos.jams.canUserViewSession(sessionId, userId)) {
      throw new ForbiddenError('You do not have access to this Jam session');
    }
    return session;
  }

  public inviteUser(params: {
    sessionId: string;
    actorUserId: string;
    targetUserId: string;
  }): JamSession {
    const session = this.repos.jams.inviteUser({
      sessionId: params.sessionId,
      actorUserId: params.actorUserId,
      targetUserId: params.targetUserId,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });
    this.broadcastToSession(params.sessionId, {
      type: 'jam:state',
      session,
      actorUserId: params.actorUserId,
      reason: 'user_invited',
    });
    return session;
  }

  public joinSession(params: {
    sessionId: string;
    userId: string;
    inviteCode?: string | undefined;
  }): JamSession {
    const session = this.repos.jams.joinSession({
      sessionId: params.sessionId,
      userId: params.userId,
      inviteCode: params.inviteCode,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });
    this.broadcastToSession(params.sessionId, {
      type: 'jam:participants',
      sessionId: session.id,
      hostUserId: session.hostUserId,
      hostUsername: session.hostUsername,
      participants: session.participants,
    });
    return session;
  }

  public joinByInviteCode(params: {
    userId: string;
    inviteCode: string;
  }): JamSession {
    const found = this.repos.jams.getSessionByInviteCode(params.inviteCode, {
      nowMs: this.nowFn(),
    });
    if (!found || found.status !== 'active') {
      throw new NotFoundError('No active Jam session matches this invite code');
    }
    return this.joinSession({
      sessionId: found.id,
      userId: params.userId,
      inviteCode: params.inviteCode,
    });
  }

  public leaveSession(params: { sessionId: string; userId: string }): {
    status: 'active' | 'closed';
    previousHostUserId: string;
    newHostUserId: string | null;
    session: JamSession | null;
  } {
    this.disconnectUserConnections(params.sessionId, params.userId);
    const result = this.repos.jams.leaveSession({
      sessionId: params.sessionId,
      userId: params.userId,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });

    if (result.status === 'closed' || !result.session) {
      this.closeSessionConnections(params.sessionId, 'all_participants_left');
      return {
        status: 'closed',
        previousHostUserId: result.previousHostUserId,
        newHostUserId: null,
        session: null,
      };
    }

    if (
      result.newHostUserId &&
      result.newHostUserId !== result.previousHostUserId
    ) {
      this.broadcastToSession(params.sessionId, {
        type: 'jam:host_changed',
        sessionId: params.sessionId,
        previousHostUserId: result.previousHostUserId,
        newHostUserId: result.newHostUserId,
        newHostUsername: result.newHostUsername ?? result.session.hostUsername,
        participants: result.session.participants,
      });
    } else {
      this.broadcastToSession(params.sessionId, {
        type: 'jam:participants',
        sessionId: params.sessionId,
        hostUserId: result.session.hostUserId,
        hostUsername: result.session.hostUsername,
        participants: result.session.participants,
      });
    }

    return {
      status: 'active',
      previousHostUserId: result.previousHostUserId,
      newHostUserId: result.newHostUserId,
      session: result.session,
    };
  }

  public transferHost(params: {
    sessionId: string;
    actorUserId: string;
    newHostUserId: string;
  }): JamSession {
    const result = this.repos.jams.transferHost({
      sessionId: params.sessionId,
      actorUserId: params.actorUserId,
      newHostUserId: params.newHostUserId,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });

    this.broadcastToSession(params.sessionId, {
      type: 'jam:host_changed',
      sessionId: params.sessionId,
      previousHostUserId: result.previousHostUserId,
      newHostUserId: result.newHostUserId,
      newHostUsername: result.newHostUsername,
      participants: result.session.participants,
    });

    return result.session;
  }

  public applyControl(params: {
    sessionId: string;
    actorUserId: string;
    control: JamControlAction;
  }): JamSession {
    const session = this.repos.jams.applyControlAction({
      sessionId: params.sessionId,
      actorUserId: params.actorUserId,
      control: params.control,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });

    this.broadcastToSession(params.sessionId, {
      type: 'jam:state',
      session,
      actorUserId: params.actorUserId,
      reason: `control:${params.control.action}`,
    });

    return session;
  }

  public suggestTrack(params: {
    sessionId: string;
    userId: string;
    trackId: string;
    note?: string | null | undefined;
  }): JamSuggestion {
    const suggestion = this.repos.jams.createSuggestion(params);
    const session = this.repos.jams.getSessionById(params.sessionId, {
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });
    if (session) {
      this.broadcastToSession(params.sessionId, {
        type: 'jam:suggestions',
        sessionId: params.sessionId,
        suggestions: session.suggestions,
      });
    }
    return suggestion;
  }

  public resolveSuggestion(params: {
    sessionId: string;
    suggestionId: string;
    actorUserId: string;
    decision: 'accept' | 'reject';
    playNext?: boolean | undefined;
  }): JamSession {
    const session = this.repos.jams.resolveSuggestion({
      sessionId: params.sessionId,
      suggestionId: params.suggestionId,
      actorUserId: params.actorUserId,
      decision: params.decision,
      playNext: params.playNext,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });

    this.broadcastToSession(params.sessionId, {
      type: 'jam:state',
      session,
      actorUserId: params.actorUserId,
      reason: `suggestion:${params.decision}`,
    });

    return session;
  }

  public closeSession(params: {
    sessionId: string;
    actorUserId: string;
  }): void {
    this.repos.jams.closeSession(params);
    this.closeSessionConnections(params.sessionId, 'host_closed');
  }

  public updatePartyPermissions(params: {
    sessionId: string;
    actorUserId: string;
    updates: UpdatePartyPermissionsRequest;
  }): JamSession {
    const session = this.repos.jams.updatePartyPermissions({
      sessionId: params.sessionId,
      actorUserId: params.actorUserId,
      updates: params.updates,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });
    this.broadcastToSession(params.sessionId, {
      type: 'jam:state',
      session,
      actorUserId: params.actorUserId,
      reason: 'party:permissions_updated',
    });
    return session;
  }

  public managePartyGuest(params: {
    sessionId: string;
    actorUserId: string;
    guestId: string;
    action: 'reset_quota' | 'toggle_block' | 'remove';
  }): JamSession {
    const session = this.repos.jams.managePartyGuest({
      sessionId: params.sessionId,
      actorUserId: params.actorUserId,
      guestId: params.guestId,
      action: params.action,
      connectedUserIds: this.getConnectedUserIds(params.sessionId),
      nowMs: this.nowFn(),
    });
    this.broadcastToSession(params.sessionId, {
      type: 'jam:state',
      session,
      actorUserId: params.actorUserId,
      reason: `party:guest_${params.action}`,
    });
    return session;
  }

  private sanitizeSessionForPartyGuest(
    session: JamSession,
    selfGuestId: string | null | undefined,
  ): JamSession {
    return {
      ...session,
      partyGuests: selfGuestId
        ? (session.partyGuests ?? []).filter((g) => g.guestId === selfGuestId)
        : [],
    };
  }

  public joinPartyGuest(params: {
    inviteCode: string;
    nickname: string;
    guestId?: string | undefined;
  }): { session: JamSession; guest: PartyGuestEntry } {
    const existing = this.repos.jams.getSessionByInviteCode(params.inviteCode, {
      nowMs: this.nowFn(),
    });
    const connectedIds = existing
      ? this.getConnectedUserIds(existing.id)
      : undefined;
    const result = this.repos.jams.joinPartyGuest({
      inviteCode: params.inviteCode,
      nickname: params.nickname,
      guestId: params.guestId,
      connectedUserIds: connectedIds,
      nowMs: this.nowFn(),
    });
    this.broadcastToSession(result.session.id, {
      type: 'jam:state',
      session: result.session,
      actorUserId: null,
      reason: 'party:guest_joined',
    });
    return {
      ...result,
      session: this.sanitizeSessionForPartyGuest(
        result.session,
        result.guest.guestId,
      ),
    };
  }

  public getPartyGuestState(params: {
    inviteCode: string;
    guestId?: string | undefined;
    searchQuery?: string | undefined;
  }): PartyGuestStateResponse {
    const existing = this.repos.jams.getSessionByInviteCode(params.inviteCode, {
      nowMs: this.nowFn(),
    });
    const connectedIds = existing
      ? this.getConnectedUserIds(existing.id)
      : undefined;
    const state = this.repos.jams.getPartyGuestState({
      inviteCode: params.inviteCode,
      guestId: params.guestId,
      searchQuery: params.searchQuery,
      connectedUserIds: connectedIds,
      nowMs: this.nowFn(),
    });
    return {
      ...state,
      session: this.sanitizeSessionForPartyGuest(
        state.session,
        state.guest?.guestId ?? null,
      ),
    };
  }

  public applyPartyGuestAction(params: {
    inviteCode: string;
    request: PartyGuestActionRequest;
  }): {
    session: JamSession;
    guest: PartyGuestEntry;
    remainingQuota: number;
    cooldownRemainingSec: number;
  } {
    const existing = this.repos.jams.getSessionByInviteCode(params.inviteCode, {
      nowMs: this.nowFn(),
    });
    const connectedIds = existing
      ? this.getConnectedUserIds(existing.id)
      : undefined;
    const result = this.repos.jams.applyPartyGuestAction({
      inviteCode: params.inviteCode,
      request: params.request,
      connectedUserIds: connectedIds,
      nowMs: this.nowFn(),
    });

    this.broadcastToSession(result.session.id, {
      type: 'jam:state',
      session: result.session,
      actorUserId: null,
      reason: `party:${params.request.action}`,
    });

    return {
      ...result,
      session: this.sanitizeSessionForPartyGuest(
        result.session,
        result.guest.guestId,
      ),
    };
  }

  public attachSseClient(params: {
    sessionId: string;
    userId: string;
    rawResponse: ServerResponse;
  }): () => void {
    const existing = this.repos.jams.getSessionById(params.sessionId, {
      nowMs: this.nowFn(),
    });
    if (!existing || existing.status !== 'active') {
      throw new NotFoundError('Active Jam session not found');
    }
    if (!this.repos.jams.isUserParticipant(params.sessionId, params.userId)) {
      throw new ForbiddenError(
        'Only joined participants of this Jam session can subscribe to real-time events',
      );
    }

    const connectionId = crypto.randomUUID();
    const { rawResponse, sessionId, userId } = params;

    rawResponse.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const clientConn: JamClientConnection = {
      connectionId,
      sessionId,
      userId,
      send: (payload: JamEventPayload) => {
        if (!rawResponse.writableEnded && !rawResponse.destroyed) {
          rawResponse.write(formatJamSseEvent(payload));
        }
      },
      close: () => {
        if (!rawResponse.writableEnded && !rawResponse.destroyed) {
          rawResponse.end();
        }
      },
    };

    let sessionMap = this.connectionsBySession.get(sessionId);
    if (!sessionMap) {
      sessionMap = new Map();
      this.connectionsBySession.set(sessionId, sessionMap);
    }
    sessionMap.set(connectionId, clientConn);
    this.repos.jams.touchParticipant(sessionId, userId);

    const hydrated = this.repos.jams.getSessionById(sessionId, {
      connectedUserIds: this.getConnectedUserIds(sessionId),
      nowMs: this.nowFn(),
    });

    if (hydrated) {
      clientConn.send({
        type: 'jam:init',
        session: hydrated,
      });

      this.broadcastToSession(
        sessionId,
        {
          type: 'jam:participants',
          sessionId,
          hostUserId: hydrated.hostUserId,
          hostUsername: hydrated.hostUsername,
          participants: hydrated.participants,
        },
        connectionId,
      );
    }

    let cleanedUp = false;
    const cleanup = (): void => {
      if (cleanedUp) return;
      cleanedUp = true;

      const map = this.connectionsBySession.get(sessionId);
      if (map) {
        map.delete(connectionId);
        if (map.size === 0) {
          this.connectionsBySession.delete(sessionId);
        }
      }

      const currentSession = this.repos.jams.getSessionById(sessionId, {
        connectedUserIds: this.getConnectedUserIds(sessionId),
        nowMs: this.nowFn(),
      });
      if (currentSession && currentSession.status === 'active') {
        this.broadcastToSession(sessionId, {
          type: 'jam:participants',
          sessionId,
          hostUserId: currentSession.hostUserId,
          hostUsername: currentSession.hostUsername,
          participants: currentSession.participants,
        });
      }
    };

    rawResponse.on('close', cleanup);
    rawResponse.on('error', cleanup);
    return cleanup;
  }

  public emitPeriodicSync(): void {
    const nowMs = this.nowFn();
    for (const [sessionId, conns] of this.connectionsBySession.entries()) {
      if (conns.size === 0) continue;
      const connectedUsers = this.getConnectedUserIds(sessionId);
      let session = this.repos.jams.getSessionById(sessionId, {
        connectedUserIds: connectedUsers,
        nowMs,
      });
      if (!session || session.status !== 'active') {
        this.closeSessionConnections(sessionId, 'session_inactive');
        continue;
      }

      // Auto-advance if current track finished playing and there is a next track
      if (
        session.isPlaying &&
        session.currentTrack &&
        session.currentTrack.durationMs > 0 &&
        session.currentPositionMs >= session.currentTrack.durationMs
      ) {
        if (session.currentIndex + 1 < session.queueTrackIds.length) {
          session = this.repos.jams.applyControlAction({
            sessionId,
            actorUserId: session.hostUserId,
            control: { action: 'next' },
            connectedUserIds: connectedUsers,
            nowMs,
          });
          this.broadcastToSession(sessionId, {
            type: 'jam:state',
            session,
            actorUserId: null,
            reason: 'auto_advance',
          });
          continue;
        }
      }

      this.broadcastToSession(sessionId, {
        type: 'jam:sync',
        sessionId: session.id,
        revision: session.revision,
        currentTrackId: session.currentTrackId,
        currentIndex: session.currentIndex,
        isPlaying: session.isPlaying,
        basePositionMs: session.basePositionMs,
        anchorServerTimeMs: session.anchorServerTimeMs,
        currentPositionMs: session.currentPositionMs,
        serverTimeMs: session.serverTimeMs,
        playbackRate: session.playbackRate,
      });
    }
  }

  public broadcastToSession(
    sessionId: string,
    payload: JamEventPayload,
    excludeConnectionId?: string,
  ): void {
    const conns = this.connectionsBySession.get(sessionId);
    if (!conns) return;
    for (const [connId, conn] of conns.entries()) {
      if (excludeConnectionId && connId === excludeConnectionId) {
        continue;
      }
      conn.send(payload);
    }
  }

  public disconnectUserConnections(sessionId: string, userId: string): void {
    const conns = this.connectionsBySession.get(sessionId);
    if (!conns) return;
    for (const [connId, conn] of conns.entries()) {
      if (conn.userId === userId) {
        conns.delete(connId);
        conn.close();
      }
    }
    if (conns.size === 0) {
      this.connectionsBySession.delete(sessionId);
    }
  }

  public closeSessionConnections(sessionId: string, reason: string): void {
    const conns = this.connectionsBySession.get(sessionId);
    if (!conns) return;
    const closedPayload: JamEventPayload = {
      type: 'jam:closed',
      sessionId,
      reason,
    };
    for (const conn of conns.values()) {
      conn.send(closedPayload);
      conn.close();
    }
    this.connectionsBySession.delete(sessionId);
  }

  public shutdown(): void {
    this.stopHeartbeat();
    for (const [sessionId, conns] of this.connectionsBySession.entries()) {
      for (const conn of conns.values()) {
        conn.close();
      }
      this.connectionsBySession.delete(sessionId);
    }
  }
}
