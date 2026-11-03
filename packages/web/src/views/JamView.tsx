import {
  type JamDriftCorrectionResult,
  type JamEventPayload,
  JamEventPayloadSchema,
  type JamSession,
  type Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type PublicUserDto, sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  Input,
  Skeleton,
  useToast,
} from '../design-system/components.js';
import { formatDurationSeconds } from '../design-system/theme.js';
import { usePlayer } from '../player/PlayerContext.js';

export interface JamViewProps {
  currentUser: PublicUserDto;
}

export function JamView({ currentUser }: JamViewProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [liveSession, setLiveSession] = useState<JamSession | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastDrift, setLastDrift] = useState<JamDriftCorrectionResult | null>(
    null,
  );

  // Lobby form state
  const [newJamName, setNewJamName] = useState('Late Night Listening Room');
  const [seedWithCatalog, setSeedWithCatalog] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [isJoiningByCode, setIsJoiningByCode] = useState(false);

  // Active Jam studio form state
  const [inviteUsername, setInviteUsername] = useState('');
  const [isInviting, setIsInviting] = useState(false);
  const [selectedSuggestTrackId, setSelectedSuggestTrackId] = useState('');
  const [suggestNote, setSuggestNote] = useState('');
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [selectedHostQueueTrackId, setSelectedHostQueueTrackId] = useState('');

  const syncFromJamStateRef = useRef(player.syncFromJamState);
  useEffect(() => {
    syncFromJamStateRef.current = player.syncFromJamState;
  }, [player.syncFromJamState]);

  const jamsQuery = useQuery({
    queryKey: ['jams', 'list'],
    queryFn: () => sonoraApi.listJamSessions(),
    refetchInterval: activeSessionId ? false : 5000,
  });

  const tracksQuery = useQuery({
    queryKey: ['catalog', 'tracks', 'jam-picker'],
    queryFn: () => sonoraApi.listTracks({ limit: 100 }),
  });

  const catalogTracks: Track[] = tracksQuery.data?.items ?? [];

  useEffect(() => {
    if (!selectedSuggestTrackId && catalogTracks[0]) {
      setSelectedSuggestTrackId(catalogTracks[0].id);
    }
    if (!selectedHostQueueTrackId && catalogTracks[0]) {
      setSelectedHostQueueTrackId(catalogTracks[0].id);
    }
  }, [catalogTracks, selectedHostQueueTrackId, selectedSuggestTrackId]);

  const applySessionSync = useCallback(
    (session: JamSession, forceSeek = false) => {
      setLiveSession(session);
      const correction = syncFromJamStateRef.current({
        tracks: session.queueTracks,
        currentIndex: session.currentIndex,
        isPlaying: session.isPlaying,
        serverPositionMs: session.currentPositionMs,
        elapsedSinceReceiptMs: 0,
        playbackRate: session.playbackRate,
        forceSeek,
      });
      if (correction) {
        setLastDrift(correction);
      }
    },
    [],
  );

  // Subscribe to real-time SSE stream when activeSessionId is selected
  useEffect(() => {
    if (!activeSessionId) {
      setLiveSession(null);
      setSseConnected(false);
      setLastDrift(null);
      return;
    }

    let isCancelled = false;
    const eventsUrl = sonoraApi.getJamEventsUrl(activeSessionId);
    const es = new EventSource(eventsUrl, { withCredentials: true });

    es.onopen = () => {
      if (!isCancelled) {
        setSseConnected(true);
      }
    };

    es.onerror = () => {
      if (!isCancelled) {
        setSseConnected(false);
      }
    };

    es.onmessage = (event: MessageEvent<string>) => {
      if (isCancelled) return;
      try {
        const raw: unknown = JSON.parse(event.data);
        const parsed = JamEventPayloadSchema.safeParse(raw);
        if (!parsed.success) return;
        const payload: JamEventPayload = parsed.data;

        switch (payload.type) {
          case 'jam:init': {
            setSseConnected(true);
            applySessionSync(payload.session, true);
            break;
          }
          case 'jam:state': {
            const shouldForceSeek =
              payload.reason.startsWith('control:seek') ||
              payload.reason.startsWith('control:next') ||
              payload.reason.startsWith('control:previous') ||
              payload.reason.startsWith('control:select_queue_index') ||
              payload.reason === 'auto_advance';
            applySessionSync(payload.session, shouldForceSeek);
            break;
          }
          case 'jam:sync': {
            setLiveSession((prev) => {
              if (!prev || prev.id !== payload.sessionId) return prev;
              const updated: JamSession = {
                ...prev,
                revision: payload.revision,
                currentTrackId: payload.currentTrackId,
                currentIndex: payload.currentIndex,
                isPlaying: payload.isPlaying,
                basePositionMs: payload.basePositionMs,
                anchorServerTimeMs: payload.anchorServerTimeMs,
                currentPositionMs: payload.currentPositionMs,
                serverTimeMs: payload.serverTimeMs,
                playbackRate: payload.playbackRate,
              };
              const correction = syncFromJamStateRef.current({
                tracks: updated.queueTracks,
                currentIndex: updated.currentIndex,
                isPlaying: updated.isPlaying,
                serverPositionMs: updated.currentPositionMs,
                elapsedSinceReceiptMs: 0,
                playbackRate: updated.playbackRate,
              });
              if (correction) {
                setLastDrift(correction);
              }
              return updated;
            });
            break;
          }
          case 'jam:participants': {
            setLiveSession((prev) => {
              if (!prev || prev.id !== payload.sessionId) return prev;
              return {
                ...prev,
                hostUserId: payload.hostUserId,
                hostUsername: payload.hostUsername,
                participants: payload.participants,
              };
            });
            break;
          }
          case 'jam:suggestions': {
            setLiveSession((prev) => {
              if (!prev || prev.id !== payload.sessionId) return prev;
              return {
                ...prev,
                suggestions: payload.suggestions,
              };
            });
            break;
          }
          case 'jam:host_changed': {
            setLiveSession((prev) => {
              if (!prev || prev.id !== payload.sessionId) return prev;
              return {
                ...prev,
                hostUserId: payload.newHostUserId,
                hostUsername: payload.newHostUsername,
                participants: payload.participants,
              };
            });
            pushToast(
              `Jam host transferred to ${payload.newHostUsername}`,
              'info',
            );
            break;
          }
          case 'jam:closed': {
            pushToast('Jam session ended', 'info');
            setActiveSessionId(null);
            setLiveSession(null);
            void queryClient.invalidateQueries({ queryKey: ['jams'] });
            break;
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };

    return () => {
      isCancelled = true;
      es.close();
    };
  }, [activeSessionId, applySessionSync, pushToast, queryClient]);

  async function handleCreateJam() {
    const trimmed = newJamName.trim();
    if (!trimmed) {
      pushToast('Please enter a Jam session name', 'danger');
      return;
    }
    setIsCreating(true);
    try {
      const playerQueueIds = player.queue.items.map((i) => i.track.id);
      const initialTrackIds =
        playerQueueIds.length > 0
          ? playerQueueIds
          : seedWithCatalog
            ? catalogTracks.slice(0, 5).map((t) => t.id)
            : [];
      const currentTrackId =
        player.currentItem?.track.id ?? initialTrackIds[0] ?? null;

      const { session } = await sonoraApi.createJamSession({
        name: trimmed,
        initialTrackIds,
        currentTrackId,
        isPlaying: false,
        positionMs: 0,
      });

      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      setLiveSession(session);
      setActiveSessionId(session.id);
      pushToast(`Created Jam "${session.name}"`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to create Jam session',
        'danger',
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleJoinByCode() {
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) {
      pushToast('Enter an invite code to join', 'danger');
      return;
    }
    setIsJoiningByCode(true);
    try {
      const { session } = await sonoraApi.joinJamByCode(code);
      setJoinCodeInput('');
      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      setLiveSession(session);
      setActiveSessionId(session.id);
      pushToast(`Joined "${session.name}"`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Invalid or expired invite code',
        'danger',
      );
    } finally {
      setIsJoiningByCode(false);
    }
  }

  async function handleEnterOrJoinSession(
    sessionId: string,
    alreadyMember: boolean,
  ) {
    try {
      const { session } = alreadyMember
        ? await sonoraApi.getJamSession(sessionId)
        : await sonoraApi.joinJamSession(sessionId);
      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      setLiveSession(session);
      setActiveSessionId(session.id);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to open Jam session',
        'danger',
      );
    }
  }

  async function handleLeaveSession() {
    if (!activeSessionId) return;
    try {
      await sonoraApi.leaveJamSession(activeSessionId);
      setActiveSessionId(null);
      setLiveSession(null);
      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      pushToast('Left Jam session', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to leave Jam session',
        'danger',
      );
    }
  }

  async function handleCloseSession() {
    if (!activeSessionId) return;
    try {
      await sonoraApi.closeJamSession(activeSessionId);
      setActiveSessionId(null);
      setLiveSession(null);
      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      pushToast('Closed Jam session for all participants', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to close Jam session',
        'danger',
      );
    }
  }

  async function handleInviteUser() {
    if (!activeSessionId) return;
    const username = inviteUsername.trim();
    if (!username) {
      pushToast('Enter a username to invite', 'danger');
      return;
    }
    setIsInviting(true);
    try {
      const { session } = await sonoraApi.inviteJamUser(activeSessionId, {
        username,
      });
      setLiveSession(session);
      setInviteUsername('');
      pushToast(`Invited ${username} to this Jam`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to invite user',
        'danger',
      );
    } finally {
      setIsInviting(false);
    }
  }

  async function handleHostControl(
    control: Parameters<typeof sonoraApi.controlJamPlayback>[1],
  ) {
    if (!activeSessionId) return;
    try {
      const { session } = await sonoraApi.controlJamPlayback(
        activeSessionId,
        control,
      );
      applySessionSync(
        session,
        control.action === 'seek' ||
          control.action === 'next' ||
          control.action === 'previous' ||
          control.action === 'select_queue_index',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to update Jam playback',
        'danger',
      );
    }
  }

  async function handleSuggestTrack() {
    if (!activeSessionId || !selectedSuggestTrackId) return;
    setIsSuggesting(true);
    try {
      await sonoraApi.suggestJamTrack(activeSessionId, {
        trackId: selectedSuggestTrackId,
        note: suggestNote.trim() || null,
      });
      setSuggestNote('');
      const { session } = await sonoraApi.getJamSession(activeSessionId);
      setLiveSession(session);
      pushToast('Track suggestion sent to host', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to suggest track',
        'danger',
      );
    } finally {
      setIsSuggesting(false);
    }
  }

  async function handleResolveSuggestion(
    suggestionId: string,
    decision: 'accept' | 'reject',
    playNext = false,
  ) {
    if (!activeSessionId) return;
    try {
      const { session } = await sonoraApi.resolveJamSuggestion(
        activeSessionId,
        suggestionId,
        { decision, playNext },
      );
      applySessionSync(session, false);
      pushToast(
        decision === 'accept'
          ? 'Accepted suggestion into Jam queue'
          : 'Suggestion dismissed',
        'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to resolve suggestion',
        'danger',
      );
    }
  }

  async function handleTransferHost(newHostUserId: string) {
    if (!activeSessionId) return;
    try {
      const { session } = await sonoraApi.transferJamHost(
        activeSessionId,
        newHostUserId,
      );
      setLiveSession(session);
      pushToast(`Transferred host role to ${session.hostUsername}`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to transfer host',
        'danger',
      );
    }
  }

  // Render Live Jam Studio when inside an active session
  if (activeSessionId && liveSession) {
    const isHost = liveSession.hostUserId === currentUser.id;
    const pendingSuggestions = liveSession.suggestions.filter(
      (s) => s.status === 'pending',
    );
    const resolvedSuggestions = liveSession.suggestions.filter(
      (s) => s.status !== 'pending',
    );

    return (
      <div className="space-y-6">
        {/* Top Studio Banner */}
        <section className="sn-card space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-amber-300">
                  {isHost ? 'HOST CONTROLS' : 'SYNCED LISTENER'}
                </span>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-xs ${
                    sseConnected
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {sseConnected ? 'LIVE SSE SYNC' : 'RECONNECTING...'}
                </span>
                {lastDrift ? (
                  <span className="sn-text-secondary rounded bg-white/5 px-2 py-0.5 font-mono text-xs">
                    Δ {lastDrift.driftMs >= 0 ? '+' : ''}
                    {String(lastDrift.driftMs)}ms ·{' '}
                    {lastDrift.action === 'none'
                      ? 'In Sync'
                      : lastDrift.action === 'soft_seek'
                        ? 'Soft Synced'
                        : 'Hard Seeked'}
                  </span>
                ) : null}
              </div>
              <h2 className="text-xl font-bold tracking-tight">
                {liveSession.name}
              </h2>
              <p className="sn-text-secondary text-xs">
                Hosted by{' '}
                <span className="font-semibold text-[var(--sn-text-primary)]">
                  {liveSession.hostUsername}
                </span>{' '}
                · Revision #{String(liveSession.revision)} ·{' '}
                {String(liveSession.participants.length)} participant
                {liveSession.participants.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-1.5">
                <span className="sn-text-secondary text-xs">Invite Code:</span>
                <code
                  className="font-mono text-sm font-bold tracking-wider text-amber-300"
                  data-testid="jam-invite-code"
                >
                  {liveSession.inviteCode}
                </code>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(
                        liveSession.inviteCode,
                      );
                      pushToast('Copied invite code to clipboard', 'info');
                    }
                  }}
                >
                  Copy
                </Button>
              </div>

              <Button
                variant="secondary"
                onClick={() => {
                  setActiveSessionId(null);
                  void queryClient.invalidateQueries({ queryKey: ['jams'] });
                }}
              >
                Lobby
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  void handleLeaveSession();
                }}
              >
                Leave Jam
              </Button>
              {isHost ? (
                <Button
                  variant="danger"
                  onClick={() => {
                    void handleCloseSession();
                  }}
                >
                  End Jam
                </Button>
              ) : null}
            </div>
          </div>

          {isHost ? (
            <div className="flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
              <div className="min-w-[220px] flex-1">
                <Input
                  label="Invite Server User by Username"
                  placeholder="Enter username (e.g. listener2)"
                  value={inviteUsername}
                  onChange={(e) => {
                    setInviteUsername(e.target.value);
                  }}
                />
              </div>
              <Button
                variant="secondary"
                disabled={isInviting}
                onClick={() => {
                  void handleInviteUser();
                }}
              >
                {isInviting ? 'Inviting...' : 'Send Invite'}
              </Button>
            </div>
          ) : null}
        </section>

        {/* Main 3-Column Jam Workspace */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Column 1: Authoritative Now Playing & Shared Queue (5 cols) */}
          <section className="sn-card space-y-4 p-5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                Authoritative Playback & Queue
              </h3>
              <Button
                variant="ghost"
                onClick={() => {
                  applySessionSync(liveSession, true);
                  pushToast('Resynchronized player to server position', 'info');
                }}
              >
                Resync Audio
              </Button>
            </div>

            {liveSession.currentTrack ? (
              <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-black/20 p-3.5">
                <Cover
                  title={liveSession.currentTrack.title}
                  subtitle="Jam Track"
                  src={
                    liveSession.currentTrack.coverArtPath
                      ? sonoraApi.getCoverUrl(
                          liveSession.currentTrack.id,
                          '256',
                        )
                      : undefined
                  }
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate font-semibold">
                    {liveSession.currentTrack.title}
                  </p>
                  <p className="sn-text-secondary font-mono text-xs">
                    {liveSession.isPlaying ? 'PLAYING' : 'PAUSED'} · Server Pos{' '}
                    {formatDurationSeconds(
                      Math.floor(liveSession.currentPositionMs / 1000),
                    )}{' '}
                    /{' '}
                    {formatDurationSeconds(
                      Math.floor(liveSession.currentTrack.durationMs / 1000),
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <p className="sn-text-secondary text-sm">
                No active track in the Jam queue yet.
              </p>
            )}

            {isHost ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    onClick={() => {
                      void handleHostControl({
                        action: liveSession.isPlaying ? 'pause' : 'play',
                      });
                    }}
                  >
                    {liveSession.isPlaying ? 'Pause Jam' : 'Play Jam'}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void handleHostControl({ action: 'previous' });
                    }}
                  >
                    Prev
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void handleHostControl({ action: 'next' });
                    }}
                  >
                    Next
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      const nextPos = Math.max(
                        0,
                        liveSession.currentPositionMs - 10_000,
                      );
                      void handleHostControl({
                        action: 'seek',
                        positionMs: nextPos,
                      });
                    }}
                  >
                    -10s
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      const nextPos = liveSession.currentPositionMs + 10_000;
                      void handleHostControl({
                        action: 'seek',
                        positionMs: nextPos,
                      });
                    }}
                  >
                    +10s
                  </Button>
                </div>

                {catalogTracks.length > 0 ? (
                  <div className="flex flex-wrap items-end gap-2 border-t border-white/10 pt-3">
                    <div className="min-w-[180px] flex-1">
                      <label className="sn-text-secondary mb-1 block text-xs font-medium">
                        Add Library Track to Jam Queue
                      </label>
                      <select
                        aria-label="Add Library Track to Jam Queue"
                        className="sn-input w-full text-sm"
                        value={selectedHostQueueTrackId}
                        onChange={(e) => {
                          setSelectedHostQueueTrackId(e.target.value);
                        }}
                      >
                        {catalogTracks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title} (
                            {formatDurationSeconds(t.durationMs / 1000)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (!selectedHostQueueTrackId) return;
                        void handleHostControl({
                          action: 'append_queue',
                          trackId: selectedHostQueueTrackId,
                        });
                      }}
                    >
                      Add to Queue
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="sn-text-secondary rounded-lg bg-white/5 px-3 py-2 text-xs">
                Transport is controlled by host{' '}
                <span className="font-semibold">
                  {liveSession.hostUsername}
                </span>
                . Use the Track Suggestions panel to propose songs.
              </p>
            )}

            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold tracking-wider uppercase opacity-80">
                  Shared Queue ({String(liveSession.queueTracks.length)})
                </h4>
              </div>

              {liveSession.queueTracks.length === 0 ? (
                <p className="sn-text-secondary text-xs">Queue is empty.</p>
              ) : (
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {liveSession.queueTracks.map((track, idx) => {
                    const isCurrent = idx === liveSession.currentIndex;
                    return (
                      <div
                        key={`${track.id}-${String(idx)}`}
                        className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
                          isCurrent
                            ? 'border border-amber-400/40 bg-amber-500/10'
                            : 'bg-white/5'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">
                            <span className="sn-text-secondary mr-2 font-mono">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {track.title}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="sn-text-secondary font-mono">
                            {formatDurationSeconds(
                              Math.floor(track.durationMs / 1000),
                            )}
                          </span>
                          {isHost ? (
                            <>
                              {!isCurrent ? (
                                <Button
                                  variant="ghost"
                                  onClick={() => {
                                    void handleHostControl({
                                      action: 'select_queue_index',
                                      index: idx,
                                      isPlaying: true,
                                    });
                                  }}
                                >
                                  Play
                                </Button>
                              ) : null}
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  void handleHostControl({
                                    action: 'remove_queue_index',
                                    index: idx,
                                  });
                                }}
                              >
                                ×
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Column 2: Listener Track Suggestions (4 cols) */}
          <section className="sn-card space-y-4 p-5 lg:col-span-4">
            <div>
              <h3 className="text-base font-bold">Track Suggestions</h3>
              <p className="sn-text-secondary text-xs">
                Listeners can suggest tracks for the host to approve into the
                shared queue.
              </p>
            </div>

            {catalogTracks.length > 0 ? (
              <div className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-3.5">
                <div>
                  <label className="sn-text-secondary mb-1 block text-xs font-medium">
                    Select Track from Library
                  </label>
                  <select
                    aria-label="Select Track to Suggest"
                    className="sn-input w-full text-sm"
                    value={selectedSuggestTrackId}
                    onChange={(e) => {
                      setSelectedSuggestTrackId(e.target.value);
                    }}
                  >
                    {catalogTracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>

                <Input
                  label="Note for Host (optional)"
                  placeholder="Fits the ambient mood..."
                  value={suggestNote}
                  onChange={(e) => {
                    setSuggestNote(e.target.value);
                  }}
                />

                <Button
                  variant="primary"
                  disabled={isSuggesting}
                  onClick={() => {
                    void handleSuggestTrack();
                  }}
                >
                  {isSuggesting ? 'Sending...' : 'Suggest Track'}
                </Button>
              </div>
            ) : (
              <p className="sn-text-secondary text-xs">
                No catalog tracks available to suggest.
              </p>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold tracking-wider uppercase opacity-80">
                Pending Suggestions ({String(pendingSuggestions.length)})
              </h4>
              {pendingSuggestions.length === 0 ? (
                <p className="sn-text-secondary text-xs">
                  No pending track suggestions.
                </p>
              ) : (
                <div className="space-y-2">
                  {pendingSuggestions.map((s) => (
                    <div
                      key={s.id}
                      className="space-y-2 rounded-lg border border-white/10 bg-white/5 p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{s.track.title}</p>
                          <p className="sn-text-secondary">
                            Suggested by{' '}
                            <span className="font-medium">{s.username}</span>
                          </p>
                          {s.note ? (
                            <p className="mt-1 italic opacity-85">“{s.note}”</p>
                          ) : null}
                        </div>
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                          PENDING
                        </span>
                      </div>

                      {isHost ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <Button
                            variant="primary"
                            onClick={() => {
                              void handleResolveSuggestion(
                                s.id,
                                'accept',
                                true,
                              );
                            }}
                          >
                            Play Next
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() => {
                              void handleResolveSuggestion(
                                s.id,
                                'accept',
                                false,
                              );
                            }}
                          >
                            Accept & Queue
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => {
                              void handleResolveSuggestion(
                                s.id,
                                'reject',
                                false,
                              );
                            }}
                          >
                            Decline
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {resolvedSuggestions.length > 0 ? (
                <div className="space-y-1.5 border-t border-white/10 pt-3">
                  <h4 className="text-xs font-semibold tracking-wider uppercase opacity-70">
                    Recent Decisions
                  </h4>
                  {resolvedSuggestions.slice(0, 5).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded bg-white/5 px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate">
                        {s.track.title} · by {s.username}
                      </span>
                      <span
                        className={`font-mono text-[10px] uppercase ${
                          s.status === 'accepted'
                            ? 'text-emerald-300'
                            : 'text-rose-300'
                        }`}
                      >
                        {s.status}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </section>

          {/* Column 3: Participants & Host Role Management (3 cols) */}
          <section className="sn-card space-y-4 p-5 lg:col-span-3">
            <div>
              <h3 className="text-base font-bold">
                Session Roster ({String(liveSession.participants.length)})
              </h3>
              <p className="sn-text-secondary text-xs">
                Connected listeners and host handoff controls.
              </p>
            </div>

            <div className="space-y-2">
              {liveSession.participants.map((p) => {
                const isParticipantHost = p.role === 'host';
                return (
                  <div
                    key={p.userId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            p.connected ? 'bg-emerald-400' : 'bg-zinc-500'
                          }`}
                        />
                        <span className="truncate font-semibold">
                          {p.username}
                        </span>
                        {p.userId === currentUser.id ? (
                          <span className="sn-text-secondary">(you)</span>
                        ) : null}
                      </div>
                      <p className="sn-text-secondary mt-0.5 font-mono text-[10px] uppercase">
                        {p.role} · {p.connected ? 'connected' : 'reconnecting'}
                      </p>
                    </div>

                    {isHost && !isParticipantHost ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          void handleTransferHost(p.userId);
                        }}
                      >
                        Make Host
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Render Jam Lobby
  const sessions = jamsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <section className="sn-card space-y-2 p-5">
        <h2 className="text-xl font-bold tracking-tight">
          Shared Listening Sessions (Jam)
        </h2>
        <p className="sn-text-secondary text-sm">
          Host a synchronized listening room with server-authoritative playback
          clock and automatic drift correction, or join a friend’s session via
          invite code.
        </p>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Create Jam Card */}
        <section className="sn-card space-y-4 p-5">
          <div>
            <h3 className="text-base font-bold">Start a Jam Session</h3>
            <p className="sn-text-secondary text-xs">
              You control playback and the shared queue as host; invited
              listeners hear every track in sync and can suggest songs.
            </p>
          </div>

          <Input
            label="Jam Room Name"
            placeholder="Late Night Listening Room"
            value={newJamName}
            onChange={(e) => {
              setNewJamName(e.target.value);
            }}
          />

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={seedWithCatalog}
              onChange={(e) => {
                setSeedWithCatalog(e.target.checked);
              }}
            />
            <span>
              Seed queue with current player queue or initial library tracks
            </span>
          </label>

          <Button
            variant="primary"
            disabled={isCreating}
            onClick={() => {
              void handleCreateJam();
            }}
          >
            {isCreating ? 'Creating Jam...' : 'Create Jam Session'}
          </Button>
        </section>

        {/* Join by Invite Code Card */}
        <section className="sn-card space-y-4 p-5">
          <div>
            <h3 className="text-base font-bold">Join with Invite Code</h3>
            <p className="sn-text-secondary text-xs">
              Enter the 8-character invite code shared by a Jam host to join
              their room and sync your player.
            </p>
          </div>

          <Input
            label="Invite Code"
            placeholder="Enter 8-character code"
            value={joinCodeInput}
            onChange={(e) => {
              setJoinCodeInput(e.target.value.toUpperCase());
            }}
          />

          <Button
            variant="secondary"
            disabled={isJoiningByCode}
            onClick={() => {
              void handleJoinByCode();
            }}
          >
            {isJoiningByCode ? 'Joining...' : 'Join with Invite Code'}
          </Button>
        </section>
      </div>

      {/* Active & Invited Sessions List */}
      <section className="sn-card space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold">
              Your Active & Invited Jam Sessions ({String(sessions.length)})
            </h3>
            <p className="sn-text-secondary text-xs">
              Sessions where you are the host, an active listener, or explicitly
              invited.
            </p>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              void jamsQuery.refetch();
            }}
          >
            Refresh
          </Button>
        </div>

        {jamsQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : sessions.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-black/20 p-6 text-center">
            <p className="font-semibold">No active Jam sessions</p>
            <p className="sn-text-secondary mt-1 text-xs">
              Create a new Jam session above or enter an invite code to listen
              together in real time.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {sessions.map((item) => {
              const isMember = item.myRole !== null;
              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-300">
                        {item.myRole ?? (item.isInvited ? 'INVITED' : 'MEMBER')}
                      </span>
                      <span className="sn-text-secondary font-mono text-xs">
                        {String(item.participantCount)} joined ·{' '}
                        {String(item.connectedCount)} live
                      </span>
                    </div>
                    <h4 className="font-bold">{item.name}</h4>
                    <p className="sn-text-secondary text-xs">
                      Host:{' '}
                      <span className="font-medium">{item.hostUsername}</span>
                      {item.currentTrack
                        ? ` · Playing: ${item.currentTrack.title}`
                        : ' · Idle'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      onClick={() => {
                        void handleEnterOrJoinSession(item.id, isMember);
                      }}
                    >
                      {isMember ? 'Open Jam Studio' : 'Accept Invite & Join'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
