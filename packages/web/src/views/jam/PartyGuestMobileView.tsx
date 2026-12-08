import {
  DEFAULT_PARTY_PERMISSIONS,
  type JamSuggestion,
  type PartyGuestActionRequest,
} from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  MorphPlayPauseIcon,
  TabPanelTransition,
} from '../../components/MotionPrimitives.js';
import {
  CloseIcon,
  MusicNoteIcon,
  PlayIcon,
  PlusIcon,
  QueueListIcon,
  SearchIcon,
  SkipForwardIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  Cover,
  Input,
  Skeleton,
  useToast,
} from '../../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../../design-system/theme.js';
import { loadUiPrefs } from '../../prefs.js';

export interface PartyGuestMobileViewProps {
  inviteCode: string;
  onExitGuestMode?: (() => void) | undefined;
}

interface StoredPartyGuestIdentity {
  guestId: string;
  nickname: string;
}

type GuestActionInput =
  | { action: 'add_track'; trackId: string; note?: string | undefined }
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'next' }
  | { action: 'remove_queue_index'; index: number };

export function filterGuestSubmittedSuggestions(
  suggestions: readonly JamSuggestion[],
  guestNickname: string,
): JamSuggestion[] {
  const normalized = guestNickname.trim().toLocaleLowerCase('de-DE');
  if (!normalized) return [];
  const bracketPrefix = `[Party-Gast ${normalized}]`.toLocaleLowerCase('de-DE');
  const plainPrefix =
    `Vorgeschlagen von Party-Gast ${normalized}`.toLocaleLowerCase('de-DE');
  return suggestions.filter((s) => {
    const note = (s.note ?? '').trim().toLocaleLowerCase('de-DE');
    return (
      note === bracketPrefix ||
      note.startsWith(`${bracketPrefix} `) ||
      note === plainPrefix
    );
  });
}

function getGuestStorageKey(inviteCode: string): string {
  return `sonora_party_guest_${inviteCode.trim().toUpperCase()}`;
}

function readStoredGuestIdentity(
  inviteCode: string,
): StoredPartyGuestIdentity | null {
  try {
    const raw = window.localStorage.getItem(getGuestStorageKey(inviteCode));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPartyGuestIdentity>;
    if (
      typeof parsed.guestId === 'string' &&
      parsed.guestId.length > 0 &&
      typeof parsed.nickname === 'string' &&
      parsed.nickname.length > 0
    ) {
      return { guestId: parsed.guestId, nickname: parsed.nickname };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredGuestIdentity(
  inviteCode: string,
  identity: StoredPartyGuestIdentity,
): void {
  try {
    window.localStorage.setItem(
      getGuestStorageKey(inviteCode),
      JSON.stringify(identity),
    );
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

/**
 * Mobile-optimized Apple Music Liquid Glass view for Party Guests scanning a QR code (`/?party=CODE`).
 * Works without a Sonora user account and enforces Admin-configured limits & cooldowns live.
 */
export function PartyGuestMobileView({
  inviteCode,
  onExitGuestMode,
}: PartyGuestMobileViewProps) {
  const normalizedCode = inviteCode.trim().toUpperCase();
  const { pushToast } = useToast();
  const prefersReducedMotion = useReducedMotion();
  const guestTheme =
    typeof window !== 'undefined' ? loadUiPrefs().theme : 'dark';

  const [identity, setIdentity] = useState<StoredPartyGuestIdentity | null>(
    () => readStoredGuestIdentity(normalizedCode),
  );
  const [nicknameInput, setNicknameInput] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [guestTab, setGuestTab] = useState<'add' | 'queue'>('add');
  const [isSubmittingTrackId, setIsSubmittingTrackId] = useState<string | null>(
    null,
  );
  const [localCooldownSec, setLocalCooldownSec] = useState(0);
  const [displayPositionMs, setDisplayPositionMs] = useState(0);
  const [showFullQueue, setShowFullQueue] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery.trim());
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const guestStateQuery = useQuery({
    queryKey: [
      'party-guest',
      normalizedCode,
      identity?.guestId ?? 'anon',
      debouncedSearchQuery,
    ],
    queryFn: () =>
      sonoraApi.getPartyGuestState(normalizedCode, {
        ...(identity?.guestId ? { guestId: identity.guestId } : {}),
        ...(debouncedSearchQuery ? { q: debouncedSearchQuery } : {}),
      }),
    refetchInterval: 2500,
    retry: false,
  });

  const serverCooldown = guestStateQuery.data?.cooldownRemainingSec ?? 0;
  const state = guestStateQuery.data;
  const session = state?.session;

  useEffect(() => {
    setLocalCooldownSec(serverCooldown);
  }, [serverCooldown, guestStateQuery.dataUpdatedAt]);

  useEffect(() => {
    if (localCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setLocalCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [localCooldownSec]);

  // Smooth local 1s playback position ticker between 2.5s polls
  const serverPositionMs = session?.currentPositionMs ?? 0;
  const trackDurationMs = session?.currentTrack?.durationMs ?? 0;
  const isTrackPlaying = Boolean(session?.isPlaying && session?.currentTrack);

  useEffect(() => {
    setDisplayPositionMs(serverPositionMs);
  }, [
    serverPositionMs,
    session?.currentTrack?.id,
    guestStateQuery.dataUpdatedAt,
  ]);

  useEffect(() => {
    if (!isTrackPlaying) return;
    const timer = window.setInterval(() => {
      setDisplayPositionMs((prev) => {
        const next = prev + 1000;
        return trackDurationMs > 0 ? Math.min(next, trackDurationMs) : next;
      });
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isTrackPlaying, trackDurationMs]);

  async function handleJoinParty() {
    const trimmed = nicknameInput.trim();
    if (!trimmed) {
      pushToast('Bitte gib deinen Namen für die Party ein', 'danger');
      return;
    }
    setIsJoining(true);
    try {
      const joined = await sonoraApi.joinPartyGuest(normalizedCode, {
        nickname: trimmed,
        ...(identity?.guestId ? { guestId: identity.guestId } : {}),
      });
      const nextIdentity: StoredPartyGuestIdentity = {
        guestId: joined.guest.guestId,
        nickname: joined.guest.nickname,
      };
      setIdentity(nextIdentity);
      writeStoredGuestIdentity(normalizedCode, nextIdentity);
      await guestStateQuery.refetch();
      pushToast(`Willkommen bei „${joined.session.name}“!`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Party-Beitritt fehlgeschlagen oder geschlossen',
        'danger',
      );
    } finally {
      setIsJoining(false);
    }
  }

  async function handleGuestAction(payload: GuestActionInput) {
    if (!identity) {
      pushToast('Bitte gib zuerst deinen Namen ein', 'info');
      return;
    }
    if (payload.action === 'add_track') {
      setIsSubmittingTrackId(payload.trackId);
    }
    try {
      let reqBody: PartyGuestActionRequest;
      switch (payload.action) {
        case 'add_track':
          reqBody = {
            action: 'add_track',
            guestId: identity.guestId,
            trackId: payload.trackId,
            ...(payload.note ? { note: payload.note } : {}),
          };
          break;
        case 'play':
          reqBody = { action: 'play', guestId: identity.guestId };
          break;
        case 'pause':
          reqBody = { action: 'pause', guestId: identity.guestId };
          break;
        case 'next':
          reqBody = { action: 'next', guestId: identity.guestId };
          break;
        case 'remove_queue_index':
          reqBody = {
            action: 'remove_queue_index',
            guestId: identity.guestId,
            index: payload.index,
          };
          break;
      }

      const updated = await sonoraApi.applyPartyGuestAction(
        normalizedCode,
        reqBody,
      );
      setLocalCooldownSec(updated.cooldownRemainingSec);
      await guestStateQuery.refetch();
      if (payload.action === 'add_track') {
        const mode =
          updated.session.partyPermissions?.queueMode ??
          DEFAULT_PARTY_PERMISSIONS.queueMode;
        pushToast(
          mode === 'approval'
            ? 'Song als Wunsch an den Host gesendet!'
            : 'Song zur Party-Warteschlange hinzugefügt!',
          'success',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Aktion nicht erlaubt',
        'danger',
      );
    } finally {
      setIsSubmittingTrackId(null);
    }
  }

  const perms = session?.partyPermissions ?? DEFAULT_PARTY_PERMISSIONS;
  const remainingQuota = state?.remainingQuota ?? perms.maxTracksPerGuest;
  const isBlocked = state?.guest?.isBlocked ?? false;
  const canAddSong =
    Boolean(identity) &&
    perms.guestAccessEnabled &&
    !isBlocked &&
    remainingQuota > 0 &&
    localCooldownSec <= 0;

  const activeGuestNickname =
    state?.guest?.nickname ?? identity?.nickname ?? '';
  const mySuggestions = useMemo(
    () =>
      session && activeGuestNickname
        ? filterGuestSubmittedSuggestions(
            session.suggestions,
            activeGuestNickname,
          )
        : [],
    [session, activeGuestNickname],
  );

  return (
    <div
      data-theme={guestTheme}
      className="sn-app-shell min-h-[100dvh] w-full flex flex-col justify-between bg-[var(--sn-bg-canvas)] sn-text-primary select-none overflow-x-hidden"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
      data-testid="party-guest-mobile-view"
    >
      {/* Zero-Filter Radial Ambient Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-ambient-orb-primary sn-orb-float absolute -top-24 left-1/2 -translate-x-1/2 w-[26rem] h-[26rem] rounded-full" />
        <div className="sn-ambient-orb-secondary sn-orb-float-slow absolute bottom-12 right-0 w-[22rem] h-[22rem] rounded-full" />
      </div>

      {/* Main Mobile Centered Column */}
      <div className="relative z-10 mx-auto w-full max-w-md px-4 space-y-4 flex-1 flex flex-col">
        {/* Top Mobile Pill Bar */}
        <header className="sn-liquid-glass rounded-2xl border border-[var(--sn-border-subtle)] px-4 py-3 flex items-center justify-between gap-2 shadow-lg">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] flex items-center justify-center shadow-md shrink-0">
              <MusicNoteIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-[10px] font-bold uppercase tracking-wider sn-text-accent">
                  Party-Modus · Live
                </span>
              </div>
              <h1 className="text-sm font-bold truncate sn-text-primary">
                {session?.name ?? `Party #${normalizedCode}`}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-2.5 py-1 font-mono text-xs font-bold sn-text-primary">
              {normalizedCode}
            </span>
            {onExitGuestMode ? (
              <button
                type="button"
                onClick={onExitGuestMode}
                className="min-h-[44px] rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 px-3 py-1.5 text-xs font-semibold sn-text-primary cursor-pointer transition"
              >
                Zurück
              </button>
            ) : null}
          </div>
        </header>

        {guestStateQuery.isLoading ? (
          <div className="space-y-3 py-6">
            <Skeleton className="h-28 w-full rounded-3xl" />
            <Skeleton className="h-48 w-full rounded-3xl" />
          </div>
        ) : guestStateQuery.isError || !state || !session ? (
          <div className="sn-liquid-glass rounded-3xl border border-[var(--sn-border-subtle)] p-6 text-center space-y-3 my-auto">
            <p className="text-base font-bold sn-text-danger">
              Party nicht erreichbar oder abgelaufen
            </p>
            <p className="text-xs sn-text-muted">
              Der QR-Code ({normalizedCode}) ist entweder abgelaufen oder der
              Host hat den Party-Modus beendet.
            </p>
            {onExitGuestMode ? (
              <Button variant="secondary" onClick={onExitGuestMode}>
                Zurück zu Party &amp; Remote
              </Button>
            ) : null}
          </div>
        ) : !identity || !state.guest ? (
          /* Step 1: Quick Mobile Guest Onboarding Card */
          <section className="sn-liquid-glass rounded-3xl border border-[var(--sn-border-subtle)] p-6 space-y-4 shadow-2xl my-auto">
            <div className="space-y-1 text-center">
              <span className="inline-block rounded-full bg-[var(--sn-accent-soft)] px-3 py-1 text-[11px] font-semibold sn-text-accent">
                Gast-Zugang per QR-Code
              </span>
              <h2 className="text-xl font-bold tracking-tight pt-1 sn-text-primary">
                {session.name}
              </h2>
              <p className="text-xs sn-text-secondary">
                Host:{' '}
                <strong className="sn-text-primary">
                  {session.hostUsername}
                </strong>{' '}
                · Gib kurz deinen Namen ein, um Lieder in die Warteschlange zu
                legen.
              </p>
            </div>

            <Input
              label="Dein Name auf der Party"
              placeholder="z. B. Max, Sarah..."
              value={nicknameInput}
              onChange={(e) => {
                setNicknameInput(e.target.value);
              }}
            />

            <button
              type="button"
              disabled={isJoining}
              onClick={() => {
                void handleJoinParty();
              }}
              className="w-full min-h-[48px] rounded-2xl bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] font-bold text-sm shadow-lg active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
            >
              {isJoining
                ? 'Verbinde mit Party…'
                : 'Party beitreten & Songs wählen'}
            </button>
          </section>
        ) : (
          /* Step 2: Connected Mobile Party Guest Interface */
          <>
            {/* Live Now Playing Card */}
            <section className="sn-liquid-glass rounded-3xl border border-[var(--sn-border-subtle)] p-4 space-y-3 shadow-xl">
              <div className="flex items-center gap-3.5">
                <Cover
                  title={session.currentTrack?.title ?? 'Party'}
                  subtitle={session.name}
                  tint={resolveArtworkTintFromString(
                    session.currentTrack?.title ?? session.name,
                  )}
                  src={
                    session.currentTrack?.coverArtPath
                      ? sonoraApi.getPartyCoverUrl(
                          normalizedCode,
                          session.currentTrack.id,
                          '256',
                        )
                      : undefined
                  }
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider sn-text-accent">
                      {session.isPlaying ? 'Jetzt läuft' : 'Pausiert'}
                    </span>
                    <span className="text-[11px] sn-text-muted truncate">
                      · Hallo {state.guest.nickname}
                    </span>
                  </div>
                  <p className="text-base font-bold truncate sn-text-primary">
                    {session.currentTrack?.title ?? 'Noch kein Song gestartet'}
                  </p>
                  {session.currentTrack ? (
                    <div className="space-y-1 pt-0.5">
                      <div className="h-1.5 w-full rounded-full bg-[var(--sn-bg-interactive)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--sn-accent)] transition-all duration-500"
                          style={{
                            width: `${String(
                              Math.min(
                                100,
                                Math.max(
                                  0,
                                  (displayPositionMs /
                                    Math.max(
                                      1,
                                      session.currentTrack.durationMs,
                                    )) *
                                    100,
                                ),
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                      <div className="flex justify-between font-mono text-[10px] sn-text-muted">
                        <span>
                          {formatDurationSeconds(
                            Math.floor(displayPositionMs / 1000),
                          )}
                        </span>
                        <span>
                          {formatDurationSeconds(
                            Math.floor(session.currentTrack.durationMs / 1000),
                          )}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Optional Guest Transport Controls (only if Host enabled them) */}
              {perms.allowGuestPlayPause || perms.allowGuestSkip ? (
                <div className="flex items-center gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
                  {perms.allowGuestPlayPause ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleGuestAction({
                          action: session.isPlaying ? 'pause' : 'play',
                        });
                      }}
                      className="flex-1 min-h-[44px] rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 text-xs font-semibold sn-text-primary flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <MorphPlayPauseIcon
                        isPlaying={session.isPlaying}
                        className="w-4 h-4"
                      />
                      <span>{session.isPlaying ? 'Pause' : 'Abspielen'}</span>
                    </button>
                  ) : null}
                  {perms.allowGuestSkip ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleGuestAction({ action: 'next' });
                      }}
                      className="flex-1 min-h-[44px] rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 text-xs font-semibold sn-text-primary flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <SkipForwardIcon className="w-4 h-4 shrink-0" />
                      <span>Überspringen</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </section>

            {/* Live Admin Rules, Quota & Cooldown Status Pill Bar */}
            <section
              className="sn-liquid-glass rounded-2xl border border-[var(--sn-border-subtle)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              data-testid="party-guest-quota-banner"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    canAddSong ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span className="font-semibold sn-text-primary">
                  {isBlocked
                    ? 'Vom Host pausiert'
                    : `Noch ${String(remainingQuota)} von ${String(perms.maxTracksPerGuest)} Liedern frei`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {localCooldownSec > 0 ? (
                  <span
                    className="sn-badge-warning rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold"
                    data-testid="party-guest-cooldown"
                  >
                    Wartezeit: {formatDurationSeconds(localCooldownSec)}
                  </span>
                ) : (
                  <span className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-2.5 py-1 text-[11px] sn-text-secondary">
                    {perms.queueMode === 'direct'
                      ? 'Direkt in Warteschlange'
                      : 'Mit Host-Freigabe'}
                  </span>
                )}
              </div>
            </section>

            {/* Main Content Area: Add Songs or View Queue & Wishes */}
            <section className="sn-liquid-glass rounded-3xl border border-[var(--sn-border-subtle)] p-4 flex-1 flex flex-col space-y-3 min-h-[320px]">
              <TabPanelTransition
                activeKey={guestTab}
                className="flex-1 flex flex-col space-y-3"
              >
                {guestTab === 'add' ? (
                  <>
                    <div className="relative">
                      <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        aria-label="Songs für die Party suchen"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                        }}
                        placeholder="Titel in der Mediathek suchen…"
                        className="sn-input w-full min-h-[44px] pl-10 pr-11 rounded-2xl text-sm [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                      />
                      {searchQuery ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                          }}
                          aria-label="Suche leeren"
                          className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl sn-text-muted hover:text-[var(--sn-text-primary)] cursor-pointer transition"
                        >
                          <CloseIcon className="w-4 h-4" />
                        </button>
                      ) : null}
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 max-h-[46vh]">
                      {state.catalogTracks.length === 0 ? (
                        <p className="text-center text-xs sn-text-muted py-8">
                          Keine passenden Titel gefunden.
                        </p>
                      ) : (
                        state.catalogTracks.map((track) => {
                          const isBusy = isSubmittingTrackId === track.id;
                          return (
                            <div
                              key={track.id}
                              className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-3 py-2.5"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <Cover
                                  title={track.title}
                                  subtitle="Titel"
                                  tint={resolveArtworkTintFromString(
                                    track.title,
                                  )}
                                  src={
                                    track.coverArtPath
                                      ? sonoraApi.getPartyCoverUrl(
                                          normalizedCode,
                                          track.id,
                                          '256',
                                        )
                                      : undefined
                                  }
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold truncate sn-text-primary">
                                    {track.title}
                                  </p>
                                  <p className="text-[11px] font-mono sn-text-muted">
                                    {formatDurationSeconds(
                                      Math.floor(track.durationMs / 1000),
                                    )}
                                  </p>
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={!canAddSong || isBusy}
                                onClick={() => {
                                  void handleGuestAction({
                                    action: 'add_track',
                                    trackId: track.id,
                                  });
                                }}
                                className="min-h-[44px] px-3.5 rounded-xl bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] text-xs font-bold shadow-sm active:scale-95 transition cursor-pointer disabled:opacity-40 shrink-0"
                              >
                                {isBusy
                                  ? '…'
                                  : localCooldownSec > 0
                                    ? `${String(localCooldownSec)}s`
                                    : perms.queueMode === 'approval'
                                      ? '+ Wunsch'
                                      : '+ Einreihen'}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 overflow-y-auto space-y-4 pr-0.5 max-h-[52vh]">
                    {/* Eigene Song-Wünsche & Freigabestatus */}
                    {mySuggestions.length > 0 ? (
                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider sn-text-accent">
                          Deine Song-Wünsche ({String(mySuggestions.length)})
                        </h3>
                        <div className="space-y-1.5">
                          {mySuggestions.map((wish) => {
                            const statusLabel =
                              wish.status === 'accepted'
                                ? 'Angenommen'
                                : wish.status === 'rejected'
                                  ? 'Abgelehnt'
                                  : 'Offen';
                            const statusTone =
                              wish.status === 'accepted'
                                ? 'sn-badge-success'
                                : wish.status === 'rejected'
                                  ? 'sn-badge-danger'
                                  : 'sn-badge-warning';
                            return (
                              <div
                                key={wish.id}
                                className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-3.5 py-2.5 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold text-sm truncate sn-text-primary">
                                    {wish.track.title}
                                  </p>
                                  <p className="font-mono text-[10px] sn-text-muted">
                                    {formatDurationSeconds(
                                      Math.floor(wish.track.durationMs / 1000),
                                    )}
                                  </p>
                                </div>
                                <span
                                  className={`rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase shrink-0 ${statusTone}`}
                                >
                                  {statusLabel}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between pb-1">
                        <h3 className="text-xs font-bold uppercase tracking-wider sn-text-muted">
                          Aktuelle Warteschlange (
                          {String(session.queueTracks.length)})
                        </h3>
                      </div>

                      {session.queueTracks.length === 0 ? (
                        <p className="text-center text-xs sn-text-muted py-6">
                          Die Warteschlange ist noch leer. Füge den ersten Song
                          hinzu!
                        </p>
                      ) : (
                        (() => {
                          const GUEST_QUEUE_LIMIT = 100;
                          const isWindowed =
                            !showFullQueue &&
                            session.queueTracks.length > GUEST_QUEUE_LIMIT;
                          const startIdx = isWindowed
                            ? Math.min(
                                Math.max(0, session.currentIndex - 10),
                                Math.max(
                                  0,
                                  session.queueTracks.length -
                                    GUEST_QUEUE_LIMIT,
                                ),
                              )
                            : 0;
                          const endIdx = isWindowed
                            ? Math.min(
                                session.queueTracks.length,
                                startIdx + GUEST_QUEUE_LIMIT,
                              )
                            : session.queueTracks.length;
                          return (
                            <>
                              {session.queueTracks
                                .slice(startIdx, endIdx)
                                .map((track, offset) => {
                                  const idx = startIdx + offset;
                                  const isCurrent =
                                    idx === session.currentIndex;
                                  return (
                                    <div
                                      key={`${track.id}-${String(idx)}`}
                                      className={`flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-xs border ${
                                        isCurrent
                                          ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
                                          : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)]'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        <span className="font-mono sn-tabular text-[11px] sn-text-muted min-w-[2rem] flex items-center justify-center shrink-0">
                                          {isCurrent ? (
                                            <PlayIcon className="w-3.5 h-3.5 sn-text-accent" />
                                          ) : (
                                            String(idx + 1).padStart(2, '0')
                                          )}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <p className="font-semibold text-sm truncate sn-text-primary">
                                            {track.title}
                                          </p>
                                          <p className="font-mono text-[10px] sn-text-muted">
                                            {formatDurationSeconds(
                                              Math.floor(
                                                track.durationMs / 1000,
                                              ),
                                            )}
                                          </p>
                                        </div>
                                      </div>

                                      {perms.allowGuestRemoveTrack &&
                                      !isCurrent ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            void handleGuestAction({
                                              action: 'remove_queue_index',
                                              index: idx,
                                            });
                                          }}
                                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl sn-badge-danger hover:opacity-90 cursor-pointer shrink-0 transition"
                                          aria-label="Aus Warteschlange entfernen"
                                        >
                                          <CloseIcon className="w-4 h-4" />
                                        </button>
                                      ) : null}
                                    </div>
                                  );
                                })}
                              {session.queueTracks.length >
                              GUEST_QUEUE_LIMIT ? (
                                <div className="pt-1 text-center">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShowFullQueue((prev) => !prev);
                                    }}
                                    className="min-h-[44px] rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] px-3 py-1.5 text-xs font-semibold sn-text-primary cursor-pointer transition"
                                  >
                                    {showFullQueue
                                      ? 'Nur aktuellen Bereich zeigen'
                                      : `Alle ${String(session.queueTracks.length)} Titel anzeigen`}
                                  </button>
                                </div>
                              ) : null}
                            </>
                          );
                        })()
                      )}
                    </div>
                  </div>
                )}
              </TabPanelTransition>
            </section>

            {/* Bottom Mobile Thumb Navigation Bar */}
            <nav
              aria-label="Party Gast Navigation"
              className="sn-liquid-glass rounded-2xl border border-[var(--sn-border-subtle)] p-1.5 grid grid-cols-2 gap-1.5 shadow-2xl"
            >
              <button
                type="button"
                aria-pressed={guestTab === 'add'}
                onClick={() => {
                  setGuestTab('add');
                }}
                className={`relative min-h-[46px] rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                  guestTab === 'add'
                    ? 'text-[var(--sn-accent-contrast)]'
                    : 'sn-text-secondary hover:text-[var(--sn-text-primary)]'
                }`}
              >
                {guestTab === 'add' ? (
                  <motion.span
                    layoutId="sn-party-guest-tab"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-xl bg-[var(--sn-accent)] shadow-md"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : {
                            type: 'spring',
                            stiffness: 420,
                            damping: 32,
                            mass: 0.7,
                          }
                    }
                  />
                ) : null}
                <span className="relative z-10 flex items-center justify-center gap-2">
                  <PlusIcon className="w-4 h-4 shrink-0" />
                  <span>Lied hinzufügen</span>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={guestTab === 'queue'}
                onClick={() => {
                  setGuestTab('queue');
                }}
                className={`relative min-h-[46px] rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                  guestTab === 'queue'
                    ? 'text-[var(--sn-accent-contrast)]'
                    : 'sn-text-secondary hover:text-[var(--sn-text-primary)]'
                }`}
              >
                {guestTab === 'queue' ? (
                  <motion.span
                    layoutId="sn-party-guest-tab"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-xl bg-[var(--sn-accent)] shadow-md"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : {
                            type: 'spring',
                            stiffness: 420,
                            damping: 32,
                            mass: 0.7,
                          }
                    }
                  />
                ) : null}
                <span className="relative z-10 flex items-center justify-center gap-2">
                  <QueueListIcon className="w-4 h-4 shrink-0" />
                  <span>
                    Warteschlange (
                    {String(session.queueTracks.length + mySuggestions.length)})
                  </span>
                </span>
              </button>
            </nav>
          </>
        )}
      </div>
    </div>
  );
}
