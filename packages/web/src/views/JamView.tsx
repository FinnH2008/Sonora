import {
  type JamDriftCorrectionResult,
  type JamEventPayload,
  JamEventPayloadSchema,
  type JamSession,
  MAX_JAM_QUEUE_ITEMS,
  type PartyPermissions,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type PublicUserDto, sonoraApi } from '../client.js';
import { useToast } from '../design-system/components.js';
import { useCatalogLookup } from '../features/catalog/useCatalogLookup.js';
import {
  type CockpitTab,
  HostSessionCockpit,
} from '../features/jam/HostSessionCockpit.js';
import { usePlayer } from '../player/PlayerContext.js';
import { JamLobby } from './jam/JamLobby.js';
import { PartyGuestMobileView } from './jam/PartyGuestMobileView.js';

export interface JamViewProps {
  currentUser: PublicUserDto;
  mode?: 'party' | 'remote';
}

export interface InitialJamQueueSelection {
  initialTrackIds: string[];
  currentTrackId: string | null;
  isPlaying: boolean;
  positionMs: number;
  wasTruncated: boolean;
}

/**
 * Computes the bounded initial Jam/Party queue payload while honoring `seedWithCatalog`
 * and keeping the user's active player track inside the window when the player queue
 * exceeds `MAX_JAM_QUEUE_ITEMS`.
 */
export function buildInitialJamQueue(params: {
  seedWithCatalog: boolean;
  playerQueueIds: readonly string[];
  currentIndex: number;
  currentTrackId: string | null;
  isPlaying: boolean;
  positionMs: number;
  catalogTrackIds: readonly string[];
  maxItems?: number;
}): InitialJamQueueSelection {
  const maxItems = params.maxItems ?? MAX_JAM_QUEUE_ITEMS;
  if (!params.seedWithCatalog) {
    return {
      initialTrackIds: [],
      currentTrackId: null,
      isPlaying: false,
      positionMs: 0,
      wasTruncated: false,
    };
  }

  if (params.playerQueueIds.length > 0) {
    const safeCurrentIndex = Math.min(
      Math.max(0, params.currentIndex),
      params.playerQueueIds.length - 1,
    );
    const wasTruncated = params.playerQueueIds.length > maxItems;
    const startIdx = wasTruncated
      ? Math.min(
          safeCurrentIndex,
          Math.max(0, params.playerQueueIds.length - maxItems),
        )
      : 0;
    const initialTrackIds = params.playerQueueIds.slice(
      startIdx,
      startIdx + maxItems,
    );
    const activeTrackId =
      params.currentTrackId && initialTrackIds.includes(params.currentTrackId)
        ? params.currentTrackId
        : (initialTrackIds[0] ?? null);
    return {
      initialTrackIds,
      currentTrackId: activeTrackId,
      isPlaying: params.isPlaying && Boolean(activeTrackId),
      positionMs: Math.max(0, Math.round(params.positionMs)),
      wasTruncated,
    };
  }

  const catalogSeedIds = params.catalogTrackIds.slice(0, 8);
  return {
    initialTrackIds: catalogSeedIds,
    currentTrackId: catalogSeedIds[0] ?? null,
    isPlaying: false,
    positionMs: 0,
    wasTruncated: false,
  };
}

export { PartyGuestMobileView } from './jam/PartyGuestMobileView.js';
export type { PartyGuestMobileViewProps } from './jam/PartyGuestMobileView.js';

export function JamView({ currentUser, mode = 'party' }: JamViewProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const isRemoteMode = mode === 'remote';

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [liveSession, setLiveSession] = useState<JamSession | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [sseRetryKey, setSseRetryKey] = useState(0);
  const [lastDrift, setLastDrift] = useState<JamDriftCorrectionResult | null>(
    null,
  );
  const [activeTab, setActiveTab] = useState<CockpitTab>(() =>
    mode === 'remote' ? 'remote' : 'qr_guests',
  );
  const [previewGuestInviteCode, setPreviewGuestInviteCode] = useState<
    string | null
  >(null);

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
  const [suggestNote, setSuggestNote] = useState('');
  const [isSuggesting, setIsSuggesting] = useState(false);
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

  const { tracks: catalogTracks, metaByTrackId } = useCatalogLookup();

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
              `Jam-Host an ${payload.newHostUsername} übertragen`,
              'info',
            );
            break;
          }
          case 'jam:closed': {
            pushToast('Jam-Session wurde beendet', 'info');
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
  }, [activeSessionId, sseRetryKey, applySessionSync, pushToast, queryClient]);

  async function handleCreateJam(openTab?: CockpitTab) {
    const trimmed =
      newJamName.trim() ||
      (isRemoteMode ? 'Studio Admin Remote' : 'Live QR-Party');
    setIsCreating(true);
    try {
      const seed = buildInitialJamQueue({
        seedWithCatalog,
        playerQueueIds: player.queue.items.map((i) => i.track.id),
        currentIndex: player.queue.currentIndex,
        currentTrackId: player.currentItem?.track.id ?? null,
        isPlaying: player.isPlaying,
        positionMs: Math.round(player.getPositionSec() * 1000),
        catalogTrackIds: catalogTracks.map((t) => t.id),
      });

      const { session } = await sonoraApi.createJamSession({
        name: trimmed,
        initialTrackIds: seed.initialTrackIds,
        currentTrackId: seed.currentTrackId,
        isPlaying: seed.isPlaying,
        positionMs: seed.positionMs,
      });

      await queryClient.invalidateQueries({ queryKey: ['jams'] });
      setLiveSession(session);
      setActiveSessionId(session.id);
      setActiveTab(openTab ?? (isRemoteMode ? 'remote' : 'qr_guests'));
      if (seed.wasTruncated) {
        pushToast(
          `Warteschlange wurde auf ${String(MAX_JAM_QUEUE_ITEMS)} Titel im Bereich des aktuellen Songs begrenzt`,
          'info',
        );
      }
      pushToast(
        isRemoteMode
          ? `Admin Remote „${session.name}“ gestartet`
          : `Party-Modus „${session.name}“ gestartet`,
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
      pushToast(`Beigetreten: „${session.name}“`, 'success');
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
        err instanceof Error
          ? err.message
          : 'Jam-Session konnte nicht geöffnet werden',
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
      pushToast('Jam-Session verlassen', 'info');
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
        err instanceof Error
          ? err.message
          : 'Jam-Session konnte nicht beendet werden',
        'danger',
      );
    }
  }

  async function handleInviteUser() {
    if (!activeSessionId) return;
    const username = inviteUsername.trim();
    if (!username) {
      pushToast('Bitte einen Benutzernamen zum Einladen eingeben', 'danger');
      return;
    }
    setIsInviting(true);
    try {
      const { session } = await sonoraApi.inviteJamUser(activeSessionId, {
        username,
      });
      setLiveSession(session);
      setInviteUsername('');
      pushToast(`${username} zu dieser Jam-Session eingeladen`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Benutzer konnte nicht eingeladen werden',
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
        err instanceof Error
          ? err.message
          : 'Jam-Wiedergabe konnte nicht aktualisiert werden',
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

  async function handleSuggestTrack(trackId: string) {
    if (!activeSessionId || !trackId) return;
    setIsSuggesting(true);
    try {
      await sonoraApi.suggestJamTrack(activeSessionId, {
        trackId,
        note: suggestNote.trim() || null,
      });
      setSuggestNote('');
      const { session } = await sonoraApi.getJamSession(activeSessionId);
      setLiveSession(session);
      pushToast('Titel-Vorschlag an den Host gesendet', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel konnte nicht vorgeschlagen werden',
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
          ? 'Vorschlag in die Jam-Warteschlange aufgenommen'
          : 'Vorschlag abgelehnt',
        'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Vorschlag konnte nicht verarbeitet werden',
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
      pushToast(`Host-Rolle an ${session.hostUsername} übertragen`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Host-Übergabe fehlgeschlagen',
        'danger',
      );
    }
  }

  // Vorschau für die mobile Gast-Ansicht per QR/Einladungscode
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

  // Aktives Live-Jam-Studio (Party-Modus & Admin Remote vereint)
  if (activeSessionId && liveSession) {
    return (
      <HostSessionCockpit
        currentUser={currentUser}
        isRemoteMode={isRemoteMode}
        liveSession={liveSession}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        sseConnected={sseConnected}
        onReconnectSse={() => {
          setSseRetryKey((n) => n + 1);
          pushToast('Live-Verbindung wird neu aufgebaut…', 'info');
        }}
        lastDrift={lastDrift}
        catalogTracks={catalogTracks}
        metaByTrackId={metaByTrackId}
        inviteUsername={inviteUsername}
        onInviteUsernameChange={setInviteUsername}
        isInviting={isInviting}
        onInviteUser={handleInviteUser}
        suggestNote={suggestNote}
        onSuggestNoteChange={setSuggestNote}
        isSuggesting={isSuggesting}
        onSuggestTrack={handleSuggestTrack}
        isSavingPermissions={isSavingPermissions}
        onUpdatePartyPermissions={handleUpdatePartyPermissions}
        onManageGuest={handleManageGuest}
        onResolveSuggestion={handleResolveSuggestion}
        onHostControl={handleHostControl}
        onTransferHost={handleTransferHost}
        onBackToLobby={() => {
          setActiveSessionId(null);
          void queryClient.invalidateQueries({ queryKey: ['jams'] });
        }}
        onLeaveSession={handleLeaveSession}
        onCloseSession={handleCloseSession}
        onOpenGuestPreview={setPreviewGuestInviteCode}
        onForceResync={() => {
          applySessionSync(liveSession, true);
          pushToast('Audio-Position auf Serverstand synchronisiert', 'info');
        }}
      />
    );
  }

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
