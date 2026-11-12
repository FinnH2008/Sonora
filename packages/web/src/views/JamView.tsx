import {
  BUILT_IN_AUDIO_PRESETS,
  DEFAULT_PARTY_PERMISSIONS,
  type JamDriftCorrectionResult,
  type JamEventPayload,
  JamEventPayloadSchema,
  type JamSession,
  type PartyPermissions,
  type Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type PublicUserDto, sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  Input,
  Slider,
  useToast,
} from '../design-system/components.js';
import { QrCodeSvg } from '../design-system/qrcode.js';
import { formatDurationSeconds } from '../design-system/theme.js';
import { usePlayer } from '../player/PlayerContext.js';
import { copyTextToClipboard } from '../utils/clipboard.js';
import { fetchAllPaginated } from '../utils/pagination.js';
import { JamLobby } from './jam/JamLobby.js';

export interface JamViewProps {
  currentUser: PublicUserDto;
  mode?: 'party' | 'remote';
}

export { PartyGuestMobileView } from './jam/PartyGuestMobileView.js';
export type { PartyGuestMobileViewProps } from './jam/PartyGuestMobileView.js';
import { PartyGuestMobileView } from './jam/PartyGuestMobileView.js';

type AdminRemoteTab = 'remote' | 'queue' | 'party_rules' | 'qr_guests';

export function JamView({ currentUser, mode = 'party' }: JamViewProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const isRemoteMode = mode === 'remote';

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [liveSession, setLiveSession] = useState<JamSession | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastDrift, setLastDrift] = useState<JamDriftCorrectionResult | null>(
    null,
  );
  const [activeTab, setActiveTab] = useState<AdminRemoteTab>(() =>
    mode === 'remote' ? 'remote' : 'qr_guests',
  );
  const [previewGuestInviteCode, setPreviewGuestInviteCode] = useState<
    string | null
  >(null);
  const [fullscreenQrOpen, setFullscreenQrOpen] = useState(false);

  // Lobby form state
  const [newJamName, setNewJamName] = useState(() =>
    mode === 'remote' ? 'Studio Admin Remote' : 'Live QR-Party',
  );
  const [seedWithCatalog, setSeedWithCatalog] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [isJoiningByCode, setIsJoiningByCode] = useState(false);

  useEffect(() => {
    setActiveTab(mode === 'remote' ? 'remote' : 'qr_guests');
    setNewJamName((prev) => {
      if (
        prev === 'Apple Music Party & Remote' ||
        prev === 'Live QR-Party' ||
        prev === 'Studio Admin Remote'
      ) {
        return mode === 'remote' ? 'Studio Admin Remote' : 'Live QR-Party';
      }
      return prev;
    });
  }, [mode]);

  // Active Jam studio form state
  const [inviteUsername, setInviteUsername] = useState('');
  const [isInviting, setIsInviting] = useState(false);
  const [selectedSuggestTrackId, setSelectedSuggestTrackId] = useState('');
  const [suggestNote, setSuggestNote] = useState('');
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [selectedHostQueueTrackId, setSelectedHostQueueTrackId] = useState('');
  const [queueSearchFilter, setQueueSearchFilter] = useState('');
  const [isSavingPermissions, setIsSavingPermissions] = useState(false);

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
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listTracks({ limit: 100, cursor }),
      ),
  });

  const catalogTracks: Track[] = tracksQuery.data?.items ?? [];

  const filteredCatalogTracks = useMemo(() => {
    const q = queueSearchFilter.trim().toLowerCase();
    if (!q) return catalogTracks;
    return catalogTracks.filter((t) => t.title.toLowerCase().includes(q));
  }, [catalogTracks, queueSearchFilter]);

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

  async function handleCreateJam(openTab?: AdminRemoteTab) {
    const trimmed =
      newJamName.trim() ||
      (isRemoteMode ? 'Studio Admin Remote' : 'Live QR-Party');
    setIsCreating(true);
    try {
      const playerQueueIds = player.queue.items.map((i) => i.track.id);
      const initialTrackIds =
        playerQueueIds.length > 0
          ? playerQueueIds
          : seedWithCatalog
            ? catalogTracks.slice(0, 8).map((t) => t.id)
            : [];
      const currentTrackId =
        player.currentItem?.track.id ?? initialTrackIds[0] ?? null;

      const { session } = await sonoraApi.createJamSession({
        name: trimmed,
        initialTrackIds,
        currentTrackId,
        isPlaying: player.isPlaying,
        positionMs: Math.round(player.getPositionSec() * 1000),
      });

      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      setLiveSession(session);
      setActiveSessionId(session.id);
      if (openTab) {
        setActiveTab(openTab);
      } else {
        setActiveTab(isRemoteMode ? 'remote' : 'qr_guests');
      }
      pushToast(
        isRemoteMode
          ? `Admin Remote "${session.name}" gestartet`
          : `Party-Modus "${session.name}" gestartet`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Jam-Session konnte nicht erstellt werden',
        'danger',
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleJoinByCode() {
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) {
      pushToast('Bitte einen Einladungscode eingeben', 'danger');
      return;
    }
    setIsJoiningByCode(true);
    try {
      const { session } = await sonoraApi.joinJamByCode(code);
      setJoinCodeInput('');
      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      setLiveSession(session);
      setActiveSessionId(session.id);
      setActiveTab(isRemoteMode ? 'remote' : 'qr_guests');
      pushToast(`Joined "${session.name}"`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Ungültiger oder abgelaufener Einladungscode',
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
      setActiveTab(isRemoteMode ? 'remote' : 'qr_guests');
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
        err instanceof Error
          ? err.message
          : 'Session konnte nicht verlassen werden',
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
      pushToast('Session für alle Teilnehmer beendet', 'info');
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

  async function handleUpdatePartyPermissions(
    patch: Partial<PartyPermissions>,
  ) {
    if (!activeSessionId) return;
    setIsSavingPermissions(true);
    try {
      const { session } = await sonoraApi.updatePartyPermissions(
        activeSessionId,
        patch,
      );
      setLiveSession(session);
      pushToast('Party-Regeln live aktualisiert', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Konnte Party-Regeln nicht speichern',
        'danger',
      );
    } finally {
      setIsSavingPermissions(false);
    }
  }

  async function handleManageGuest(
    guestId: string,
    action: 'reset_quota' | 'toggle_block' | 'remove',
  ) {
    if (!activeSessionId) return;
    try {
      const { session } = await sonoraApi.managePartyGuest(
        activeSessionId,
        guestId,
        { action },
      );
      setLiveSession(session);
      pushToast(
        action === 'reset_quota'
          ? 'Lieder-Limit für Gast zurückgesetzt'
          : action === 'toggle_block'
            ? 'Gast-Status aktualisiert'
            : 'Gast aus Party entfernt',
        'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Gast-Aktion fehlgeschlagen',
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

  // If the admin clicked "iPhone Gast-Ansicht testen", render the exact QR Guest view inline
  if (previewGuestInviteCode) {
    return (
      <PartyGuestMobileView
        inviteCode={previewGuestInviteCode}
        onExitGuestMode={() => {
          setPreviewGuestInviteCode(null);
        }}
      />
    );
  }

  // Render Live Jam Studio + iPhone Admin Remote & Party Mode when inside an active session
  if (activeSessionId && liveSession) {
    const isHost =
      liveSession.hostUserId === currentUser.id ||
      currentUser.roleName === 'admin';
    const perms: PartyPermissions =
      liveSession.partyPermissions ?? DEFAULT_PARTY_PERMISSIONS;
    const partyGuests = liveSession.partyGuests ?? [];
    const pendingSuggestions = liveSession.suggestions.filter(
      (s) => s.status === 'pending',
    );
    const resolvedSuggestions = liveSession.suggestions.filter(
      (s) => s.status !== 'pending',
    );
    const partyJoinUrl = `${window.location.origin}/?party=${liveSession.inviteCode}`;
    const durationSec = Math.max(
      1,
      Math.floor((liveSession.currentTrack?.durationMs ?? 180_000) / 1000),
    );
    const currentPosSec = Math.min(
      durationSec,
      Math.max(0, Math.floor(liveSession.currentPositionMs / 1000)),
    );

    return (
      <div className="space-y-5 pb-16">
        {/* Top Apple Music Studio Banner */}
        <section className="sn-apple-glass rounded-3xl border border-white/10 p-4 sm:p-5 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-brand/20 border border-brand/40 px-2.5 py-0.5 text-[11px] font-bold text-brand-light">
                  {isRemoteMode
                    ? isHost
                      ? 'ADMIN REMOTE HOST'
                      : 'SYNCED REMOTE'
                    : isHost
                      ? 'PARTY-MODUS HOST'
                      : 'PARTY GAST / LISTENER'}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                    sseConnected
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {sseConnected ? 'LIVE SSE SYNC' : 'RECONNECTING...'}
                </span>
                {!isRemoteMode ? (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      perms.guestAccessEnabled
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'bg-white/10 text-studio-muted'
                    }`}
                  >
                    {perms.guestAccessEnabled
                      ? `QR Party Aktiv (${String(partyGuests.length)} Gäste)`
                      : 'QR Party Pausiert'}
                  </span>
                ) : null}
                {lastDrift ? (
                  <span className="sn-text-secondary rounded-full bg-white/5 px-2.5 py-0.5 font-mono text-[11px]">
                    Δ {lastDrift.driftMs >= 0 ? '+' : ''}
                    {String(lastDrift.driftMs)}ms
                  </span>
                ) : null}
              </div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                {liveSession.name}
              </h2>
              <p className="sn-text-secondary text-xs">
                Host:{' '}
                <span className="font-semibold text-white">
                  {liveSession.hostUsername}
                </span>
                {isRemoteMode ? (
                  <>
                    {' '}
                    · Warteschlange: {String(
                      liveSession.queueTracks.length,
                    )}{' '}
                    Titel · DSP: {player.activePreset.name}
                  </>
                ) : (
                  <>
                    {' '}
                    · Max. {String(perms.maxTracksPerGuest)} Lieder/Gast ·
                    Timeout:{' '}
                    {perms.cooldownSeconds > 0
                      ? `${String(perms.cooldownSeconds)}s`
                      : 'Aus'}
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-1.5">
                <span className="sn-text-secondary text-xs">
                  {isRemoteMode ? 'Session-Code:' : 'Party-Code:'}
                </span>
                <code
                  className="font-mono text-sm font-bold tracking-wider text-brand-light"
                  data-testid="jam-invite-code"
                >
                  {liveSession.inviteCode}
                </code>
                <Button
                  variant="ghost"
                  onClick={() => {
                    void copyTextToClipboard(liveSession.inviteCode).then(
                      (ok) => {
                        pushToast(
                          ok
                            ? 'Code kopiert'
                            : 'Kopieren fehlgeschlagen – Code bitte manuell markieren',
                          ok ? 'info' : 'danger',
                        );
                      },
                    );
                  }}
                >
                  Kopieren
                </Button>
              </div>

              {!isRemoteMode ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreviewGuestInviteCode(liveSession.inviteCode);
                  }}
                >
                  iPhone Gast-Ansicht
                </Button>
              ) : null}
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
                Session verlassen
              </Button>
              {isHost ? (
                <Button
                  variant="danger"
                  onClick={() => {
                    void handleCloseSession();
                  }}
                >
                  Session beenden
                </Button>
              ) : null}
            </div>
          </div>

          {/* Dedicated Segmented Mode Switcher (Separated by Mode) */}
          <div
            role="tablist"
            aria-label={
              isRemoteMode ? 'Admin Remote Bereiche' : 'Party-Modus Bereiche'
            }
            className={`grid gap-1.5 rounded-2xl bg-black/40 p-1.5 border border-white/[0.07] ${
              isRemoteMode ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'
            }`}
          >
            {isRemoteMode ? (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'remote'}
                  onClick={() => {
                    setActiveTab('remote');
                  }}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                    activeTab === 'remote'
                      ? 'bg-brand text-white shadow-md shadow-brand/30'
                      : 'text-studio-muted hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span>🎛️ Admin Remote</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'queue'}
                  onClick={() => {
                    setActiveTab('queue');
                  }}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                    activeTab === 'queue'
                      ? 'bg-brand text-white shadow-md shadow-brand/30'
                      : 'text-studio-muted hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span>
                    🎵 Warteschlange ({String(liveSession.queueTracks.length)})
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'qr_guests'}
                  onClick={() => {
                    setActiveTab('qr_guests');
                  }}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                    activeTab === 'qr_guests'
                      ? 'bg-brand text-white shadow-md shadow-brand/30'
                      : 'text-studio-muted hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span>
                    📱 QR-Code &amp; Gäste ({String(partyGuests.length)})
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'party_rules'}
                  onClick={() => {
                    setActiveTab('party_rules');
                  }}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                    activeTab === 'party_rules'
                      ? 'bg-brand text-white shadow-md shadow-brand/30'
                      : 'text-studio-muted hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span>⚙️ Party-Regeln &amp; Limits</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'queue'}
                  onClick={() => {
                    setActiveTab('queue');
                  }}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                    activeTab === 'queue'
                      ? 'bg-brand text-white shadow-md shadow-brand/30'
                      : 'text-studio-muted hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span>
                    🎵 Party-Warteschlange (
                    {String(liveSession.queueTracks.length)})
                  </span>
                  {pendingSuggestions.length > 0 ? (
                    <span className="rounded-full bg-amber-400 text-black px-1.5 py-0.2 text-[10px] font-extrabold">
                      {String(pendingSuggestions.length)}
                    </span>
                  ) : null}
                </button>
              </>
            )}
          </div>
        </section>

        {/* Fullscreen QR Modal for holding up iPhone or displaying on TV/iPad */}
        {fullscreenQrOpen ? (
          <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-2xl flex items-center justify-center p-4">
            <div className="sn-apple-glass max-w-md w-full rounded-3xl border border-white/15 p-6 text-center space-y-5 shadow-2xl">
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-widest text-brand-light">
                  Mit iPhone Kamera scannen
                </span>
                <h3 className="text-2xl font-bold">{liveSession.name}</h3>
                <p className="text-xs text-studio-muted">
                  Kein Account nötig · Max. {String(perms.maxTracksPerGuest)}{' '}
                  Songs pro Gast
                  {perms.cooldownSeconds > 0
                    ? ` · ${String(perms.cooldownSeconds)}s Timeout`
                    : ''}
                </p>
              </div>
              <div className="flex justify-center">
                <QrCodeSvg value={partyJoinUrl} size={260} />
              </div>
              <div className="rounded-2xl bg-white/[0.06] p-3 font-mono text-lg font-bold tracking-widest text-brand-light">
                Code: {liveSession.inviteCode}
              </div>
              <Button
                variant="primary"
                onClick={() => {
                  setFullscreenQrOpen(false);
                }}
              >
                Schließen
              </Button>
            </div>
          </div>
        ) : null}

        {/* TAB 1: FULL-FEATURED IPHONE ADMIN REMOTE */}
        {activeTab === 'remote' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* iPhone Pro Admin Remote Deck (6 cols) */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-5 sm:p-6 space-y-5 lg:col-span-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-brand-light">
                    iPhone Admin Remote
                  </span>
                  <h3 className="text-lg font-bold">
                    Master-Wiedergabe &amp; Live-Monitor
                  </h3>
                </div>
                <Button
                  variant="ghost"
                  onClick={() => {
                    applySessionSync(liveSession, true);
                    pushToast(
                      'Resynchronized player to server position',
                      'info',
                    );
                  }}
                >
                  Audio neu synchronisieren
                </Button>
              </div>

              {/* Large Apple Music Artwork + Track Info */}
              {liveSession.currentTrack ? (
                <div className="flex flex-col sm:flex-row items-center gap-5 rounded-3xl border border-white/10 bg-black/30 p-4">
                  <Cover
                    title={liveSession.currentTrack.title}
                    subtitle="Läuft gerade"
                    src={
                      liveSession.currentTrack.coverArtPath
                        ? sonoraApi.getCoverUrl(
                            liveSession.currentTrack.id,
                            '512',
                          )
                        : undefined
                    }
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                    <span className="inline-block rounded-full bg-brand/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-brand-light">
                      {liveSession.isPlaying ? 'LIVE ABSPIELEN' : 'PAUSIERT'} ·
                      #{String(liveSession.currentIndex + 1)} of{' '}
                      {String(liveSession.queueTracks.length)}
                    </span>
                    <h4 className="text-xl font-bold truncate">
                      {liveSession.currentTrack.title}
                    </h4>
                    <p className="text-xs text-studio-muted font-mono">
                      {liveSession.currentTrack.codec.toUpperCase()} ·{' '}
                      {String(
                        Math.round(
                          (liveSession.currentTrack.sampleRateHz ?? 44100) /
                            1000,
                        ),
                      )}{' '}
                      kHz ·{' '}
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
                <div className="rounded-3xl border border-white/10 bg-black/30 p-6 text-center">
                  <p className="text-sm text-studio-muted">
                    Noch kein aktiver Titel in der Warteschlange.
                  </p>
                </div>
              )}

              {/* Interactive Scrubber */}
              {isHost && liveSession.currentTrack ? (
                <div className="space-y-1.5">
                  <Slider
                    label="Position"
                    min={0}
                    max={durationSec}
                    value={currentPosSec}
                    valueLabel={`${formatDurationSeconds(currentPosSec)} / ${formatDurationSeconds(durationSec)}`}
                    onChange={(nextSec) => {
                      void handleHostControl({
                        action: 'seek',
                        positionMs: nextSec * 1000,
                      });
                    }}
                  />
                </div>
              ) : null}

              {/* Large iPhone Thumb-Friendly Transport Controls */}
              {isHost ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                    <button
                      type="button"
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
                      className="min-h-[52px] rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] active:scale-95 font-mono text-xs font-bold text-white cursor-pointer transition"
                    >
                      -10s
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void handleHostControl({ action: 'previous' });
                      }}
                      className="min-h-[52px] rounded-2xl bg-white/[0.09] hover:bg-white/[0.15] active:scale-95 text-xs font-bold text-white cursor-pointer transition"
                    >
                      ⏮ Prev
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void handleHostControl({
                          action: liveSession.isPlaying ? 'pause' : 'play',
                        });
                      }}
                      className="col-span-4 sm:col-span-1 order-first sm:order-none min-h-[52px] rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-white text-xs font-extrabold shadow-lg shadow-brand/30 active:scale-95 cursor-pointer transition"
                    >
                      {liveSession.isPlaying
                        ? '⏸ Jam pausieren'
                        : '▶ Jam abspielen'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void handleHostControl({ action: 'next' });
                      }}
                      className="min-h-[52px] rounded-2xl bg-white/[0.09] hover:bg-white/[0.15] active:scale-95 text-xs font-bold text-white cursor-pointer transition"
                    >
                      Next ⏭
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextPos = liveSession.currentPositionMs + 10_000;
                        void handleHostControl({
                          action: 'seek',
                          positionMs: nextPos,
                        });
                      }}
                      className="min-h-[52px] rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] active:scale-95 font-mono text-xs font-bold text-white cursor-pointer transition"
                    >
                      +10s
                    </button>
                  </div>

                  {/* Master Volume & Quick DSP Sound Preset */}
                  <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1">
                        <Slider
                          label="Master-Lautstärke"
                          min={0}
                          max={100}
                          value={player.isMuted ? 0 : player.volumePercent}
                          valueLabel={
                            player.isMuted
                              ? 'Stumm'
                              : `${String(player.volumePercent)}%`
                          }
                          onChange={(val) => {
                            player.setVolumePercent(val);
                          }}
                        />
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          player.toggleMute();
                        }}
                      >
                        {player.isMuted ? 'Ton an' : 'Stumm'}
                      </Button>
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-studio-muted">
                          Klang-Preset (DSP)
                        </span>
                        <span className="font-mono text-[11px] text-brand-light">
                          {player.activePreset.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {BUILT_IN_AUDIO_PRESETS.slice(0, 5).map((entry) => {
                          const isSelected =
                            !player.activeCustomPresetId &&
                            player.activePreset.presetId === entry.presetId;
                          return (
                            <button
                              key={entry.presetId}
                              type="button"
                              onClick={() => {
                                player.selectBuiltInPreset(entry.presetId);
                              }}
                              className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                                isSelected
                                  ? 'bg-brand text-white'
                                  : 'bg-white/[0.06] text-studio-muted hover:text-white'
                              }`}
                            >
                              {entry.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Right Column: Live Remote Queue & Track Selector (6 cols) */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-5 sm:p-6 space-y-5 lg:col-span-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    Studio-Steuerung
                  </span>
                  <h3 className="text-lg font-bold">
                    Warteschlange &amp; Direktwahl
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('queue');
                  }}
                  className="text-xs font-semibold text-brand-light hover:underline cursor-pointer"
                >
                  Warteschlange bearbeiten →
                </button>
              </div>

              {/* Pending Suggestions Quick Approval */}
              {pendingSuggestions.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Offene Titel-Vorschläge ({String(pendingSuggestions.length)}
                    )
                  </h4>
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {pendingSuggestions.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-bold truncate">{s.track.title}</p>
                          <p className="text-[11px] text-studio-muted truncate">
                            Von {s.username}
                            {s.note ? ` · "${s.note}"` : ''}
                          </p>
                        </div>
                        {isHost ? (
                          <div className="flex items-center gap-1.5 shrink-0">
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
                              Als Nächstes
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
                              ✕
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Up Next Queue Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-studio-muted">
                    Aktuelle Warteschlange (
                    {String(liveSession.queueTracks.length)})
                  </h4>
                </div>
                <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                  {liveSession.queueTracks.map((track, idx) => {
                    const isCurrent = idx === liveSession.currentIndex;
                    return (
                      <div
                        key={`${track.id}-${String(idx)}`}
                        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs ${
                          isCurrent
                            ? 'border border-brand/50 bg-brand/15'
                            : 'bg-white/[0.04]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-2">
                          <span className="font-mono text-studio-muted w-5">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="truncate font-semibold">
                            {track.title}
                          </span>
                        </div>
                        {isHost ? (
                          <div className="flex items-center gap-1 shrink-0">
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
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        ) : null}

        {/* TAB 2: FULL QUEUE MANAGEMENT & TRACK SUGGESTIONS */}
        {activeTab === 'queue' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Queue Editor & Library Picker (7 cols) */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-5 space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold">
                    Authoritative Playback &amp; Queue (
                    {String(liveSession.queueTracks.length)})
                  </h3>
                  <p className="text-xs text-studio-muted">
                    Reihenfolge ändern, Titel direkt starten oder aus der
                    Mediathek einreihen.
                  </p>
                </div>
              </div>

              {isHost && catalogTracks.length > 0 ? (
                <div className="rounded-2xl border border-white/10 bg-black/25 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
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
                        {filteredCatalogTracks.map((t) => (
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
                          playNext: true,
                        });
                      }}
                    >
                      Als Nächstes
                    </Button>
                    <Button
                      variant="primary"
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

                  <input
                    type="text"
                    value={queueSearchFilter}
                    onChange={(e) => {
                      setQueueSearchFilter(e.target.value);
                    }}
                    placeholder="Mediathek-Auswahl filtern…"
                    className="w-full rounded-xl bg-white/[0.06] border border-white/10 px-3 py-1.5 text-xs text-white placeholder-studio-muted focus:outline-none"
                  />
                </div>
              ) : null}

              {liveSession.queueTracks.length === 0 ? (
                <p className="sn-text-secondary text-xs py-6 text-center">
                  Queue is empty.
                </p>
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {liveSession.queueTracks.map((track, idx) => {
                    const isCurrent = idx === liveSession.currentIndex;
                    return (
                      <div
                        key={`${track.id}-${String(idx)}`}
                        className={`flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs ${
                          isCurrent
                            ? 'border border-brand/50 bg-brand/15'
                            : 'border border-white/[0.05] bg-white/[0.04]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-2.5">
                          <span className="sn-text-secondary font-mono w-5">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-sm">
                              {track.title}
                            </p>
                            <p className="font-mono text-[10px] text-studio-muted">
                              {formatDurationSeconds(
                                Math.floor(track.durationMs / 1000),
                              )}
                            </p>
                          </div>
                        </div>

                        {isHost ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => {
                                void handleHostControl({
                                  action: 'move_queue_item',
                                  fromIndex: idx,
                                  toIndex: idx - 1,
                                });
                              }}
                              className="min-h-[36px] min-w-[34px] rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 text-xs font-bold cursor-pointer"
                              aria-label="Nach oben schieben"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              disabled={
                                idx === liveSession.queueTracks.length - 1
                              }
                              onClick={() => {
                                void handleHostControl({
                                  action: 'move_queue_item',
                                  fromIndex: idx,
                                  toIndex: idx + 1,
                                });
                              }}
                              className="min-h-[36px] min-w-[34px] rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 text-xs font-bold cursor-pointer"
                              aria-label="Nach unten schieben"
                            >
                              ↓
                            </button>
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
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Suggestions & Requests Panel (5 cols) */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-5 space-y-4 lg:col-span-5">
              <div>
                <h3 className="text-base font-bold">Track Suggestions</h3>
                <p className="sn-text-secondary text-xs">
                  Wünsche von Party-Gästen und eingeladenen Hörern verwalten.
                </p>
              </div>

              {catalogTracks.length > 0 ? (
                <div className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-3.5">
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
              ) : null}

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
                        className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold">{s.track.title}</p>
                            <p className="sn-text-secondary">
                              Suggested by{' '}
                              <span className="font-medium">{s.username}</span>
                            </p>
                            {s.note ? (
                              <p className="mt-1 italic opacity-85">
                                “{s.note}”
                              </p>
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
                              Als Nächstes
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
                              Accept &amp; Queue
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
          </div>
        ) : null}

        {/* TAB 3: GRANULAR ADMIN PARTY MODE PERMISSIONS & TIMEOUTS */}
        {activeTab === 'party_rules' ? (
          <section
            className="sn-apple-glass rounded-3xl border border-white/10 p-5 sm:p-6 space-y-6 shadow-2xl"
            data-testid="party-permissions-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-brand-light">
                  Admin-Kontrolle für QR-Code Gäste
                </span>
                <h3 className="text-lg font-bold">
                  Party-Regeln, Song-Limits &amp; Timeouts einstellen
                </h3>
                <p className="text-xs text-studio-muted">
                  Alle Änderungen gelten sofort live auf den iPhones deiner
                  Party-Gäste.
                </p>
              </div>
              <Button
                variant={perms.guestAccessEnabled ? 'primary' : 'secondary'}
                disabled={!isHost || isSavingPermissions}
                onClick={() => {
                  void handleUpdatePartyPermissions({
                    guestAccessEnabled: !perms.guestAccessEnabled,
                  });
                }}
              >
                {perms.guestAccessEnabled
                  ? '✓ QR-Gastzugang Aktiv'
                  : 'QR-Gastzugang Pausiert'}
              </Button>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              {/* 1. Queue Mode (Direct vs Approval) */}
              <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-3">
                <div>
                  <h4 className="text-sm font-bold">
                    Warteschlangen-Modus für Gäste
                  </h4>
                  <p className="text-xs text-studio-muted">
                    Sollen Gäste Lieder direkt einreihen dürfen oder erst zur
                    Freigabe vorschlagen?
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!isHost || isSavingPermissions}
                    onClick={() => {
                      void handleUpdatePartyPermissions({
                        queueMode: 'direct',
                      });
                    }}
                    className={`min-h-[46px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                      perms.queueMode === 'direct'
                        ? 'bg-brand text-white shadow-md shadow-brand/25'
                        : 'bg-white/[0.06] text-studio-muted hover:text-white'
                    }`}
                  >
                    Direkt in Warteschlange
                  </button>
                  <button
                    type="button"
                    disabled={!isHost || isSavingPermissions}
                    onClick={() => {
                      void handleUpdatePartyPermissions({
                        queueMode: 'approval',
                      });
                    }}
                    className={`min-h-[46px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                      perms.queueMode === 'approval'
                        ? 'bg-brand text-white shadow-md shadow-brand/25'
                        : 'bg-white/[0.06] text-studio-muted hover:text-white'
                    }`}
                  >
                    Nur mit Admin-Freigabe
                  </button>
                </div>
              </div>

              {/* 2. Max Tracks per Guest */}
              <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold">
                      Max. Anzahl an Liedern pro Gast
                    </h4>
                    <p className="text-xs text-studio-muted">
                      Wie viele Songs darf jeder QR-Gast insgesamt hinzufügen?
                    </p>
                  </div>
                  <span className="rounded-xl bg-brand/20 px-3 py-1 font-mono text-sm font-bold text-brand-light">
                    {String(perms.maxTracksPerGuest)} Songs
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 5, 10, 15, 25, 50].map((limit) => (
                    <button
                      key={limit}
                      type="button"
                      disabled={!isHost || isSavingPermissions}
                      onClick={() => {
                        void handleUpdatePartyPermissions({
                          maxTracksPerGuest: limit,
                        });
                      }}
                      className={`min-h-[40px] min-w-[46px] rounded-xl px-3 text-xs font-bold transition cursor-pointer ${
                        perms.maxTracksPerGuest === limit
                          ? 'bg-brand text-white'
                          : 'bg-white/[0.06] text-studio-muted hover:text-white'
                      }`}
                    >
                      {String(limit)}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Cooldown / Timeout between Songs */}
              <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold">
                      Timeout / Wartezeit zwischen Liedern
                    </h4>
                    <p className="text-xs text-studio-muted">
                      Verhindert Spamming: Gäste sehen einen Live-Countdown auf
                      dem iPhone.
                    </p>
                  </div>
                  <span className="rounded-xl bg-amber-500/20 px-3 py-1 font-mono text-sm font-bold text-amber-300">
                    {perms.cooldownSeconds === 0
                      ? 'Aus'
                      : `${String(perms.cooldownSeconds)}s`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { sec: 0, label: 'Kein Timeout' },
                    { sec: 15, label: '15s' },
                    { sec: 30, label: '30s' },
                    { sec: 60, label: '1 Min.' },
                    { sec: 120, label: '2 Min.' },
                    { sec: 300, label: '5 Min.' },
                  ].map((item) => (
                    <button
                      key={item.sec}
                      type="button"
                      disabled={!isHost || isSavingPermissions}
                      onClick={() => {
                        void handleUpdatePartyPermissions({
                          cooldownSeconds: item.sec,
                        });
                      }}
                      className={`min-h-[40px] rounded-xl px-3 text-xs font-bold transition cursor-pointer ${
                        perms.cooldownSeconds === item.sec
                          ? 'bg-brand text-white'
                          : 'bg-white/[0.06] text-studio-muted hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Party Session Auto-Timeout */}
              <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold">
                      Party-Dauer (Session-Ablauf)
                    </h4>
                    <p className="text-xs text-studio-muted">
                      Automatische Deaktivierung des QR-Gastzugangs nach Ablauf.
                    </p>
                  </div>
                  <span className="rounded-xl bg-white/10 px-3 py-1 font-mono text-xs font-bold">
                    {perms.sessionTimeoutMinutes === 0
                      ? 'Unbegrenzt'
                      : `${String(perms.sessionTimeoutMinutes)} Min.`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { min: 0, label: 'Unbegrenzt' },
                    { min: 30, label: '30 Min.' },
                    { min: 60, label: '1 Std.' },
                    { min: 120, label: '2 Std.' },
                    { min: 240, label: '4 Std.' },
                    { min: 480, label: '8 Std.' },
                  ].map((item) => (
                    <button
                      key={item.min}
                      type="button"
                      disabled={!isHost || isSavingPermissions}
                      onClick={() => {
                        void handleUpdatePartyPermissions({
                          sessionTimeoutMinutes: item.min,
                        });
                      }}
                      className={`min-h-[40px] rounded-xl px-3 text-xs font-bold transition cursor-pointer ${
                        perms.sessionTimeoutMinutes === item.min
                          ? 'bg-brand text-white'
                          : 'bg-white/[0.06] text-studio-muted hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 5. Granular Transport Capabilities for Guests */}
            <div className="rounded-2xl border border-white/10 bg-black/25 p-4 space-y-3">
              <h4 className="text-sm font-bold">
                Zusätzliche Bedienrechte für QR-Gäste
              </h4>
              <div className="grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={!isHost || isSavingPermissions}
                  onClick={() => {
                    void handleUpdatePartyPermissions({
                      allowGuestPlayPause: !perms.allowGuestPlayPause,
                    });
                  }}
                  className={`min-h-[48px] rounded-xl px-4 py-2.5 text-left text-xs font-semibold border transition cursor-pointer flex items-center justify-between ${
                    perms.allowGuestPlayPause
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-white'
                      : 'border-white/10 bg-white/[0.04] text-studio-muted'
                  }`}
                >
                  <span>Play / Pause erlauben</span>
                  <span className="font-mono font-bold">
                    {perms.allowGuestPlayPause ? 'AN' : 'AUS'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isHost || isSavingPermissions}
                  onClick={() => {
                    void handleUpdatePartyPermissions({
                      allowGuestSkip: !perms.allowGuestSkip,
                    });
                  }}
                  className={`min-h-[48px] rounded-xl px-4 py-2.5 text-left text-xs font-semibold border transition cursor-pointer flex items-center justify-between ${
                    perms.allowGuestSkip
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-white'
                      : 'border-white/10 bg-white/[0.04] text-studio-muted'
                  }`}
                >
                  <span>Titel überspringen (Skip)</span>
                  <span className="font-mono font-bold">
                    {perms.allowGuestSkip ? 'AN' : 'AUS'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isHost || isSavingPermissions}
                  onClick={() => {
                    void handleUpdatePartyPermissions({
                      allowGuestRemoveTrack: !perms.allowGuestRemoveTrack,
                    });
                  }}
                  className={`min-h-[48px] rounded-xl px-4 py-2.5 text-left text-xs font-semibold border transition cursor-pointer flex items-center justify-between ${
                    perms.allowGuestRemoveTrack
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-white'
                      : 'border-white/10 bg-white/[0.04] text-studio-muted'
                  }`}
                >
                  <span>Songs aus Queue löschen</span>
                  <span className="font-mono font-bold">
                    {perms.allowGuestRemoveTrack ? 'AN' : 'AUS'}
                  </span>
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {/* TAB 4: SCANNABLE QR CODE & CONNECTED PARTY GUESTS ROSTER */}
        {activeTab === 'qr_guests' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* QR Code Display Card (5 cols) */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-6 space-y-4 lg:col-span-5 text-center">
              <span className="inline-block rounded-full bg-brand/20 px-3 py-1 text-[11px] font-bold text-brand-light">
                iPhone Kamera QR-Scanner
              </span>
              <h3 className="text-xl font-bold">Party QR-Code</h3>
              <p className="text-xs text-studio-muted">
                Lass deine Gäste diesen Code scannen – sie landen sofort in der
                iPhone-optimierten Party-Warteschlange.
              </p>

              <div className="flex justify-center py-2">
                <QrCodeSvg value={partyJoinUrl} size={220} />
              </div>

              <div className="rounded-2xl border border-white/10 bg-black/30 p-3 space-y-1">
                <p className="text-[11px] text-studio-muted">Direkt-Link:</p>
                <p className="font-mono text-xs text-white break-all">
                  {partyJoinUrl}
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => {
                    setFullscreenQrOpen(true);
                  }}
                >
                  Vollbild-QR
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    void copyTextToClipboard(partyJoinUrl).then((ok) => {
                      pushToast(
                        ok
                          ? 'Party-Link in Zwischenablage kopiert'
                          : 'Kopieren fehlgeschlagen – Link bitte manuell kopieren',
                        ok ? 'info' : 'danger',
                      );
                    });
                  }}
                >
                  Link kopieren
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreviewGuestInviteCode(liveSession.inviteCode);
                  }}
                >
                  Gast-Ansicht öffnen
                </Button>
              </div>
            </section>

            {/* Connected Party Guests & Server Participants (7 cols) */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-5 sm:p-6 space-y-5 lg:col-span-7">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold">
                      Verbundene QR Party-Gäste ({String(partyGuests.length)})
                    </h3>
                    <p className="text-xs text-studio-muted">
                      Kontingente zurücksetzen oder einzelne Gäste bei Bedarf
                      pausieren.
                    </p>
                  </div>
                </div>

                {partyGuests.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-black/20 p-5 text-center text-xs text-studio-muted">
                    Noch keine QR-Gäste beigetreten. Scanne den QR-Code oder
                    klicke auf „Gast-Ansicht öffnen“.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {partyGuests.map((guest) => (
                      <div
                        key={guest.guestId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block w-2 h-2 rounded-full ${
                                guest.isBlocked
                                  ? 'bg-rose-400'
                                  : 'bg-emerald-400'
                              }`}
                            />
                            <span className="font-bold text-sm">
                              {guest.nickname}
                            </span>
                            {guest.isBlocked ? (
                              <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] text-rose-300">
                                GESPERRT
                              </span>
                            ) : null}
                          </div>
                          <p className="text-studio-muted font-mono text-[11px]">
                            Hinzugefügt: {String(guest.tracksAddedCount)} /{' '}
                            {String(perms.maxTracksPerGuest)} Lieder
                          </p>
                        </div>

                        {isHost ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              variant="secondary"
                              onClick={() => {
                                void handleManageGuest(
                                  guest.guestId,
                                  'reset_quota',
                                );
                              }}
                            >
                              Limit Reset
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                void handleManageGuest(
                                  guest.guestId,
                                  'toggle_block',
                                );
                              }}
                            >
                              {guest.isBlocked ? 'Entsperren' : 'Sperren'}
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                void handleManageGuest(guest.guestId, 'remove');
                              }}
                            >
                              ✕
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Server Users Roster & Invite */}
              <div className="space-y-3 border-t border-white/10 pt-4">
                <h4 className="text-sm font-bold">
                  Teilnehmer ({String(liveSession.participants.length)})
                </h4>

                {isHost ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[200px] flex-1">
                      <Input
                        label="Server-Benutzer per Benutzername einladen"
                        placeholder="Benutzername eingeben (z. B. listener2)"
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
                      {isInviting ? 'Lade ein…' : 'Einladung senden'}
                    </Button>
                  </div>
                ) : null}

                <div className="space-y-2">
                  {liveSession.participants.map((p) => {
                    const isParticipantHost = p.role === 'host';
                    return (
                      <div
                        key={p.userId}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              p.connected ? 'bg-emerald-400' : 'bg-zinc-500'
                            }`}
                          />
                          <span className="font-semibold">{p.username}</span>
                          <span className="font-mono text-[10px] uppercase text-studio-muted">
                            ({p.role})
                          </span>
                        </div>
                        {isHost && !isParticipantHost ? (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              void handleTransferHost(p.userId);
                            }}
                          >
                            Zum Host machen
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        ) : null}
      </div>
    );
  }

  // Render Separated Lobby: Party-Modus vs. Admin Remote
  return (
    <JamLobby
      isRemoteMode={isRemoteMode}
      isCreating={isCreating}
      newJamName={newJamName}
      onNewJamNameChange={setNewJamName}
      seedWithCatalog={seedWithCatalog}
      onSeedWithCatalogChange={setSeedWithCatalog}
      joinCodeInput={joinCodeInput}
      onJoinCodeInputChange={setJoinCodeInput}
      isJoiningByCode={isJoiningByCode}
      sessions={jamsQuery.data?.items ?? []}
      isLoading={jamsQuery.isLoading}
      isError={jamsQuery.isError}
      error={jamsQuery.error instanceof Error ? jamsQuery.error : null}
      onRefresh={() => {
        void jamsQuery.refetch();
      }}
      onCreate={handleCreateJam}
      onJoinByCode={handleJoinByCode}
      onEnterSession={handleEnterOrJoinSession}
      onPreviewGuest={setPreviewGuestInviteCode}
    />
  );
}
