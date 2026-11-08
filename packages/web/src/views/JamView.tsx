import {
  BUILT_IN_AUDIO_PRESETS,
  DEFAULT_PARTY_PERMISSIONS,
  type JamDriftCorrectionResult,
  type JamEventPayload,
  JamEventPayloadSchema,
  type JamSession,
  type PartyGuestActionRequest,
  type PartyPermissions,
  type Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type PublicUserDto, sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  Slider,
  useToast,
} from '../design-system/components.js';
import { QrCodeSvg } from '../design-system/qrcode.js';
import { formatDurationSeconds } from '../design-system/theme.js';
import { usePlayer } from '../player/PlayerContext.js';

export interface JamViewProps {
  currentUser: PublicUserDto;
  mode?: 'party' | 'remote';
}

export interface PartyGuestMobileViewProps {
  inviteCode: string;
  onExitGuestMode?: () => void;
}

interface StoredPartyGuestIdentity {
  guestId: string;
  nickname: string;
}

type GuestActionInput =
  | { action: 'add_track'; trackId: string; note?: string }
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'next' }
  | { action: 'remove_queue_index'; index: number };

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
 * iPhone-optimized Apple Music Liquid Glass view for Party Guests who scan the QR code (`/?party=CODE`).
 * Works without requiring a Sonora user account and enforces Admin-configured limits & cooldowns live.
 */
export function PartyGuestMobileView({
  inviteCode,
  onExitGuestMode,
}: PartyGuestMobileViewProps) {
  const normalizedCode = inviteCode.trim().toUpperCase();
  const { pushToast } = useToast();

  const [identity, setIdentity] = useState<StoredPartyGuestIdentity | null>(
    () => readStoredGuestIdentity(normalizedCode),
  );
  const [nicknameInput, setNicknameInput] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [guestTab, setGuestTab] = useState<'add' | 'queue'>('add');
  const [isSubmittingTrackId, setIsSubmittingTrackId] = useState<string | null>(
    null,
  );
  const [localCooldownSec, setLocalCooldownSec] = useState(0);

  const guestStateQuery = useQuery({
    queryKey: [
      'party-guest',
      normalizedCode,
      identity?.guestId ?? 'anon',
      searchQuery,
    ],
    queryFn: () =>
      sonoraApi.getPartyGuestState(normalizedCode, {
        ...(identity?.guestId ? { guestId: identity.guestId } : {}),
        ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
      }),
    refetchInterval: 2500,
    retry: false,
  });

  const serverCooldown = guestStateQuery.data?.cooldownRemainingSec ?? 0;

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
      pushToast(`Willkommen bei "${joined.session.name}"!`, 'success');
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
            ? 'Song als Wunsch an den Admin gesendet!'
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

  const state = guestStateQuery.data;
  const session = state?.session;
  const perms = session?.partyPermissions ?? DEFAULT_PARTY_PERMISSIONS;
  const remainingQuota = state?.remainingQuota ?? perms.maxTracksPerGuest;
  const isBlocked = state?.guest?.isBlocked ?? false;
  const canAddSong =
    Boolean(identity) &&
    perms.guestAccessEnabled &&
    !isBlocked &&
    remainingQuota > 0 &&
    localCooldownSec <= 0;

  return (
    <div
      className="sn-app-shell min-h-[100dvh] w-full flex flex-col justify-between bg-[#08080c] text-white select-none overflow-x-hidden"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
      data-testid="party-guest-mobile-view"
    >
      {/* Ambient Apple Music Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-orb-float absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-brand/20 blur-[110px]" />
        <div className="sn-orb-float-slow absolute bottom-12 right-0 w-72 h-72 rounded-full bg-indigo-500/10 blur-[110px]" />
      </div>

      {/* Main iPhone Centered Column */}
      <div className="relative z-10 mx-auto w-full max-w-md px-4 space-y-4 flex-1 flex flex-col">
        {/* Top iPhone Pill Bar */}
        <header className="sn-apple-glass rounded-2xl border border-white/10 px-4 py-3 flex items-center justify-between gap-2 shadow-lg">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand to-brand-light flex items-center justify-center text-white shadow-md shadow-brand/30 shrink-0">
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-brand-light">
                  Party-Modus · Live
                </span>
              </div>
              <h1 className="text-sm font-bold truncate">
                {session?.name ?? `Party #${normalizedCode}`}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="rounded-lg bg-white/[0.08] px-2.5 py-1 font-mono text-xs font-bold text-white/90">
              {normalizedCode}
            </span>
            {onExitGuestMode ? (
              <button
                type="button"
                onClick={onExitGuestMode}
                className="rounded-xl bg-white/10 hover:bg-white/15 active:scale-95 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer transition"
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
          <div className="sn-apple-glass rounded-3xl border border-rose-500/30 p-6 text-center space-y-3 my-auto">
            <p className="text-base font-bold text-rose-300">
              Party nicht erreichbar oder abgelaufen
            </p>
            <p className="text-xs text-studio-muted">
              Der QR-Code ({normalizedCode}) ist entweder abgelaufen oder der
              Host hat den Party-Modus beendet.
            </p>
            {onExitGuestMode ? (
              <Button variant="secondary" onClick={onExitGuestMode}>
                Zurück zur Admin-Remote
              </Button>
            ) : null}
          </div>
        ) : !identity || !state.guest ? (
          /* Step 1: Quick iPhone Guest Onboarding Card */
          <section className="sn-apple-glass rounded-3xl border border-white/10 p-6 space-y-4 shadow-2xl my-auto">
            <div className="space-y-1 text-center">
              <span className="inline-block rounded-full bg-brand/20 px-3 py-1 text-[11px] font-semibold text-brand-light">
                Gast-Zugang per QR-Code
              </span>
              <h2 className="text-xl font-bold tracking-tight pt-1">
                {session.name}
              </h2>
              <p className="text-xs text-studio-muted">
                Host:{' '}
                <strong className="text-white">{session.hostUsername}</strong> ·
                Gib kurz deinen Namen ein, um Lieder in die Warteschlange zu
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
              className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-white font-bold text-sm shadow-lg shadow-brand/30 active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
            >
              {isJoining
                ? 'Verbinde mit Party…'
                : 'Party beitreten & Songs wählen'}
            </button>
          </section>
        ) : (
          /* Step 2: Connected iPhone Party Guest Interface */
          <>
            {/* Live Now Playing Card */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-4 space-y-3 shadow-xl">
              <div className="flex items-center gap-3.5">
                <Cover
                  title={session.currentTrack?.title ?? 'Party'}
                  subtitle={session.name}
                  src={
                    session.currentTrack?.coverArtPath
                      ? sonoraApi.getCoverUrl(session.currentTrack.id, '256')
                      : undefined
                  }
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand-light">
                      {session.isPlaying ? 'Jetzt läuft' : 'Pausiert'}
                    </span>
                    <span className="text-[11px] text-studio-muted truncate">
                      · Hallo {state.guest.nickname}
                    </span>
                  </div>
                  <p className="text-base font-bold truncate">
                    {session.currentTrack?.title ?? 'Noch kein Song gestartet'}
                  </p>
                  {session.currentTrack ? (
                    <div className="space-y-1 pt-0.5">
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-brand to-[#ff6b81] transition-all duration-500"
                          style={{
                            width: `${String(
                              Math.min(
                                100,
                                Math.max(
                                  0,
                                  (session.currentPositionMs /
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
                      <div className="flex justify-between font-mono text-[10px] text-studio-muted">
                        <span>
                          {formatDurationSeconds(
                            Math.floor(session.currentPositionMs / 1000),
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

              {/* Optional Guest Transport Controls (only shown if Admin enabled them) */}
              {perms.allowGuestPlayPause || perms.allowGuestSkip ? (
                <div className="flex items-center gap-2 pt-1 border-t border-white/[0.07]">
                  {perms.allowGuestPlayPause ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleGuestAction({
                          action: session.isPlaying ? 'pause' : 'play',
                        });
                      }}
                      className="flex-1 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 active:scale-95 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <span>
                        {session.isPlaying ? '⏸ Pause' : '▶ Abspielen'}
                      </span>
                    </button>
                  ) : null}
                  {perms.allowGuestSkip ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleGuestAction({ action: 'next' });
                      }}
                      className="flex-1 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 active:scale-95 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <span>⏭ Überspringen</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </section>

            {/* Live Admin Rules, Quota & Cooldown Status Pill Bar */}
            <section
              className="sn-apple-glass rounded-2xl border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              data-testid="party-guest-quota-banner"
            >
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    canAddSong ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span className="font-semibold">
                  {isBlocked
                    ? 'Vom Host pausiert'
                    : `Noch ${String(remainingQuota)} von ${String(perms.maxTracksPerGuest)} Liedern frei`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {localCooldownSec > 0 ? (
                  <span
                    className="rounded-lg bg-amber-500/20 border border-amber-400/30 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-300"
                    data-testid="party-guest-cooldown"
                  >
                    Timeout: {formatDurationSeconds(localCooldownSec)}
                  </span>
                ) : (
                  <span className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-studio-muted">
                    {perms.queueMode === 'direct'
                      ? 'Direkt in Warteschlange'
                      : 'Mit Admin-Freigabe'}
                  </span>
                )}
              </div>
            </section>

            {/* Main Content Area: Add Songs or View Queue */}
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-4 flex-1 flex flex-col space-y-3 min-h-[320px]">
              {guestTab === 'add' ? (
                <>
                  <div className="relative">
                    <input
                      type="text"
                      aria-label="Songs für die Party suchen"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                      }}
                      placeholder="Titel in der Mediathek suchen…"
                      className="w-full min-h-[44px] pl-4 pr-9 rounded-2xl bg-white/[0.07] border border-white/10 text-sm text-white placeholder-studio-muted focus:outline-none focus:border-brand"
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-studio-muted hover:text-white"
                      >
                        ✕
                      </button>
                    ) : null}
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 max-h-[46vh]">
                    {state.catalogTracks.length === 0 ? (
                      <p className="text-center text-xs text-studio-muted py-8">
                        Keine passenden Titel gefunden.
                      </p>
                    ) : (
                      state.catalogTracks.map((track) => {
                        const isBusy = isSubmittingTrackId === track.id;
                        return (
                          <div
                            key={track.id}
                            className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-3 py-2.5"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <Cover
                                title={track.title}
                                subtitle="Track"
                                src={
                                  track.coverArtPath
                                    ? sonoraApi.getCoverUrl(track.id, '256')
                                    : undefined
                                }
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold truncate">
                                  {track.title}
                                </p>
                                <p className="text-[11px] font-mono text-studio-muted">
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
                              className="min-h-[42px] px-3.5 rounded-xl bg-gradient-to-r from-brand to-brand-strong text-white text-xs font-bold shadow-sm active:scale-95 transition cursor-pointer disabled:opacity-40 shrink-0"
                            >
                              {isBusy
                                ? '…'
                                : localCooldownSec > 0
                                  ? `${String(localCooldownSec)}s`
                                  : perms.queueMode === 'approval'
                                    ? '+ Wunsch'
                                    : '+ Queue'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 max-h-[52vh]">
                  <div className="flex items-center justify-between pb-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-studio-muted">
                      Aktuelle Warteschlange (
                      {String(session.queueTracks.length)})
                    </h3>
                  </div>

                  {session.queueTracks.length === 0 ? (
                    <p className="text-center text-xs text-studio-muted py-8">
                      Die Warteschlange ist noch leer. Füge den ersten Song
                      hinzu!
                    </p>
                  ) : (
                    session.queueTracks.map((track, idx) => {
                      const isCurrent = idx === session.currentIndex;
                      return (
                        <div
                          key={`${track.id}-${String(idx)}`}
                          className={`flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-xs ${
                            isCurrent
                              ? 'border border-brand/50 bg-brand/15'
                              : 'border border-white/[0.05] bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span className="font-mono text-[11px] text-studio-muted w-5">
                              {isCurrent
                                ? '▶'
                                : String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-sm truncate">
                                {track.title}
                              </p>
                              <p className="font-mono text-[10px] text-studio-muted">
                                {formatDurationSeconds(
                                  Math.floor(track.durationMs / 1000),
                                )}
                              </p>
                            </div>
                          </div>

                          {perms.allowGuestRemoveTrack && !isCurrent ? (
                            <button
                              type="button"
                              onClick={() => {
                                void handleGuestAction({
                                  action: 'remove_queue_index',
                                  index: idx,
                                });
                              }}
                              className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-rose-500/20 text-rose-300 font-bold text-xs cursor-pointer"
                              aria-label="Aus Warteschlange entfernen"
                            >
                              ✕
                            </button>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </section>

            {/* Bottom iPhone Thumb Navigation Bar */}
            <nav
              aria-label="Party Gast Navigation"
              className="sn-apple-glass rounded-2xl border border-white/10 p-1.5 grid grid-cols-2 gap-1.5 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => {
                  setGuestTab('add');
                }}
                className={`min-h-[46px] rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                  guestTab === 'add'
                    ? 'bg-brand text-white shadow-md shadow-brand/30'
                    : 'text-studio-muted hover:text-white'
                }`}
              >
                <span>＋ Lied hinzufügen</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuestTab('queue');
                }}
                className={`min-h-[46px] rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 ${
                  guestTab === 'queue'
                    ? 'bg-brand text-white shadow-md shadow-brand/30'
                    : 'text-studio-muted hover:text-white'
                }`}
              >
                <span>
                  ☰ Warteschlange ({String(session.queueTracks.length)})
                </span>
              </button>
            </nav>
          </>
        )}
      </div>
    </div>
  );
}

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

  // Live position for the direct-control scrubber (Admin Remote lobby)
  const [localPosSec, setLocalPosSec] = useState(0);
  const getPositionSecRef = useRef(player.getPositionSec);
  useEffect(() => {
    getPositionSecRef.current = player.getPositionSec;
  }, [player.getPositionSec]);
  useEffect(() => {
    if (!isRemoteMode) return;
    setLocalPosSec(Math.floor(getPositionSecRef.current()));
    const timer = window.setInterval(() => {
      setLocalPosSec(Math.floor(getPositionSecRef.current()));
    }, 500);
    return () => {
      window.clearInterval(timer);
    };
  }, [isRemoteMode]);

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
    queryFn: () => sonoraApi.listTracks({ limit: 100 }),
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
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(
                        liveSession.inviteCode,
                      );
                      pushToast('Code kopiert', 'info');
                    }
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
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(partyJoinUrl);
                      pushToast('Party-Link in Zwischenablage kopiert', 'info');
                    }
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
  const sessions = jamsQuery.data?.items ?? [];
  const localCurrentTrack = player.currentItem?.track ?? null;

  return (
    <div className="space-y-6 pb-16">
      {isRemoteMode ? (
        <>
          {/* Hero Card: Dedicated Admin Remote */}
          <section className="sn-apple-glass rounded-3xl border border-white/10 p-6 sm:p-8 shadow-2xl relative overflow-hidden">
            <div className="max-w-2xl space-y-3">
              <span className="inline-block rounded-full bg-brand/20 border border-brand/40 px-3 py-1 text-xs font-bold text-brand-light">
                Studio-Fernbedienung · Anlage, Lautstärke &amp; DSP
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Admin Remote
              </h2>
              <p className="sn-text-secondary text-sm leading-relaxed">
                Steuere Wiedergabe, Master-Lautstärke, DSP-Klangprofile und die
                Warteschlange deiner Anlage direkt oder starte eine
                geräteübergreifende Remote-Session für dein iPhone.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => {
                    void handleCreateJam('remote');
                  }}
                  className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-white font-bold text-sm shadow-lg shadow-brand/30 active:scale-95 transition cursor-pointer"
                >
                  {isCreating
                    ? 'Starte Admin Remote…'
                    : '🎛️ Neue Remote-Session starten'}
                </button>
              </div>
            </div>
          </section>

          {/* Direct Local Studio Remote Control Deck */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="sn-apple-glass rounded-3xl border border-white/10 p-5 sm:p-6 space-y-5 lg:col-span-7 shadow-xl">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-brand-light">
                    Direkt-Steuerung
                  </span>
                  <h3 className="text-lg font-bold">
                    Aktiver Studio-Player &amp; Master-Pegel
                  </h3>
                </div>
                <span className="rounded-full bg-white/[0.06] px-2.5 py-1 font-mono text-[11px] text-studio-muted">
                  DSP: {player.activePreset.name}
                </span>
              </div>

              {localCurrentTrack ? (
                <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/30 p-3.5">
                  <Cover
                    title={localCurrentTrack.title}
                    subtitle="Studio Player"
                    src={
                      localCurrentTrack.coverArtPath
                        ? sonoraApi.getCoverUrl(localCurrentTrack.id, '256')
                        : undefined
                    }
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="inline-block rounded-full bg-brand/20 px-2 py-0.5 font-mono text-[10px] font-bold text-brand-light">
                      {player.isPlaying ? 'SPIELT' : 'PAUSIERT'}
                    </span>
                    <h4 className="font-bold text-base truncate">
                      {localCurrentTrack.title}
                    </h4>
                    <p className="text-xs text-studio-muted font-mono">
                      {localCurrentTrack.codec.toUpperCase()} ·{' '}
                      {String(
                        Math.round(
                          (localCurrentTrack.sampleRateHz ?? 44100) / 1000,
                        ),
                      )}{' '}
                      kHz
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-white/10 bg-black/25 p-5 text-center text-xs text-studio-muted">
                  Kein aktiver Titel geladen. Wähle rechts einen Titel oder
                  starte eine Remote-Session.
                </div>
              )}

              {localCurrentTrack ? (
                <Slider
                  label="Position"
                  min={0}
                  max={Math.max(
                    1,
                    Math.floor(localCurrentTrack.durationMs / 1000),
                  )}
                  value={Math.min(
                    localPosSec,
                    Math.max(
                      1,
                      Math.floor(localCurrentTrack.durationMs / 1000),
                    ),
                  )}
                  valueLabel={`${formatDurationSeconds(localPosSec)} / ${formatDurationSeconds(
                    Math.floor(localCurrentTrack.durationMs / 1000),
                  )}`}
                  onChange={(nextSec) => {
                    setLocalPosSec(nextSec);
                    player.seekToSeconds(nextSec);
                  }}
                />
              ) : null}

              <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                <button
                  type="button"
                  onClick={() => {
                    player.seekToSeconds(
                      Math.max(0, player.getPositionSec() - 10),
                    );
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] active:scale-95 font-mono text-xs font-bold text-white cursor-pointer transition"
                >
                  -10s
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.prevTrack();
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.09] hover:bg-white/[0.15] active:scale-95 text-xs font-bold text-white cursor-pointer transition"
                >
                  ⏮ Prev
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.togglePlayPause();
                  }}
                  className="col-span-4 sm:col-span-1 order-first sm:order-none min-h-[48px] rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-white text-xs font-extrabold shadow-lg shadow-brand/30 active:scale-95 cursor-pointer transition"
                >
                  {player.isPlaying ? '⏸ Pause' : '▶ Play'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.nextTrack();
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.09] hover:bg-white/[0.15] active:scale-95 text-xs font-bold text-white cursor-pointer transition"
                >
                  Next ⏭
                </button>
                <button
                  type="button"
                  onClick={() => {
                    player.seekToSeconds(player.getPositionSec() + 10);
                  }}
                  className="min-h-[48px] rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] active:scale-95 font-mono text-xs font-bold text-white cursor-pointer transition"
                >
                  +10s
                </button>
              </div>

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

                <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-studio-muted">
                      Klang-Preset (DSP Schnellwahl)
                    </span>
                    <span className="font-mono text-[11px] text-brand-light">
                      {player.activePreset.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {BUILT_IN_AUDIO_PRESETS.slice(0, 6).map((entry) => {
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
            </section>

            {/* Right: Create or Connect Remote Session */}
            <div className="space-y-6 lg:col-span-5">
              <section className="sn-card space-y-4 p-5">
                <div>
                  <h3 className="text-base font-bold">Jam-Session starten</h3>
                  <p className="sn-text-secondary text-xs">
                    Starte eine synchronisierte Remote-Session für mehrere
                    Geräte.
                  </p>
                </div>

                <Input
                  label="Raumname"
                  placeholder="Studio Admin Remote"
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
                    Aktuelle Player-Warteschlange oder Mediathek-Songs
                    übernehmen
                  </span>
                </label>

                <Button
                  variant="primary"
                  disabled={isCreating}
                  onClick={() => {
                    void handleCreateJam('remote');
                  }}
                >
                  {isCreating ? 'Erstelle Session…' : 'Session erstellen'}
                </Button>
              </section>

              <section className="sn-card space-y-4 p-5">
                <div>
                  <h3 className="text-base font-bold">
                    Mit Einladungscode beitreten
                  </h3>
                  <p className="sn-text-secondary text-xs">
                    Verbinde dich über einen 8-stelligen Session-Code mit einer
                    laufenden Anlage.
                  </p>
                </div>

                <Input
                  label="Einladungscode"
                  placeholder="8-stelligen Code eingeben"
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
                  {isJoiningByCode ? 'Trete bei…' : 'Mit Code beitreten'}
                </Button>
              </section>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Hero Card: Dedicated Party-Modus (QR Guests & Rules) */}
          <section className="sn-apple-glass rounded-3xl border border-white/10 p-6 sm:p-8 shadow-2xl relative overflow-hidden">
            <div className="max-w-2xl space-y-3">
              <span className="inline-block rounded-full bg-brand/20 border border-brand/40 px-3 py-1 text-xs font-bold text-brand-light">
                QR-Code Gästeliste · Song-Wünsche &amp; Limits
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Party-Modus
              </h2>
              <p className="sn-text-secondary text-sm leading-relaxed">
                Starte eine interaktive Live-Party mit scannbarem QR-Code für
                deine Gäste. Lege genau fest, wie viele Songs jeder Gast
                einreihen darf, aktiviere Cooldown-Timeouts und moderiere
                Musikwünsche in Echtzeit.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => {
                    void handleCreateJam('qr_guests');
                  }}
                  className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-brand to-brand-strong text-white font-bold text-sm shadow-lg shadow-brand/30 active:scale-95 transition cursor-pointer"
                >
                  {isCreating
                    ? 'Starte Live-Party…'
                    : '📱 Live-Party mit QR-Code starten'}
                </button>
              </div>
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Create Party Room Card */}
            <section className="sn-card space-y-4 p-5">
              <div>
                <h3 className="text-base font-bold">Jam-Session starten</h3>
                <p className="sn-text-secondary text-xs">
                  Eigener Raumname für deine QR-Party mit Gäste-Warteschlange.
                </p>
              </div>

              <Input
                label="Raumname"
                placeholder="Live QR-Party"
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
                  Aktuelle Player-Warteschlange oder Mediathek-Songs übernehmen
                </span>
              </label>

              <Button
                variant="primary"
                disabled={isCreating}
                onClick={() => {
                  void handleCreateJam('qr_guests');
                }}
              >
                {isCreating ? 'Erstelle Session…' : 'Session erstellen'}
              </Button>
            </section>

            {/* Join by Invite Code Card */}
            <section className="sn-card space-y-4 p-5">
              <div>
                <h3 className="text-base font-bold">
                  Mit Einladungscode beitreten
                </h3>
                <p className="sn-text-secondary text-xs">
                  Gib einen 8-stelligen Party-Code ein oder öffne direkt die
                  iPhone-Gastansicht.
                </p>
              </div>

              <Input
                label="Einladungscode"
                placeholder="8-stelligen Code eingeben"
                value={joinCodeInput}
                onChange={(e) => {
                  setJoinCodeInput(e.target.value.toUpperCase());
                }}
              />

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={isJoiningByCode}
                  onClick={() => {
                    void handleJoinByCode();
                  }}
                >
                  {isJoiningByCode ? 'Trete bei…' : 'Mit Code beitreten'}
                </Button>
                {joinCodeInput.trim().length >= 4 ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setPreviewGuestInviteCode(
                        joinCodeInput.trim().toUpperCase(),
                      );
                    }}
                  >
                    Als QR-Gast öffnen
                  </Button>
                ) : null}
              </div>
            </section>
          </div>
        </>
      )}

      {/* Active & Invited Sessions List */}
      <section className="sn-card space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold">
              Deine aktiven &amp; eingeladenen Sessions (
              {String(sessions.length)})
            </h3>
            <p className="sn-text-secondary text-xs">
              {isRemoteMode
                ? 'Verfügbare Remote-Sessions für deine Anlage.'
                : 'Offene Party-Räume für QR-Code Gäste.'}
            </p>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              void jamsQuery.refetch();
            }}
          >
            Aktualisieren
          </Button>
        </div>

        {jamsQuery.isError ? (
          <ErrorState
            message={
              jamsQuery.error instanceof Error
                ? jamsQuery.error.message
                : undefined
            }
            onRetry={() => {
              void jamsQuery.refetch();
            }}
          />
        ) : jamsQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : sessions.length === 0 ? (
          <EmptyState
            title="Keine aktiven Sessions"
            description={
              isRemoteMode
                ? 'Starte oben eine neue Remote-Session oder nutze die Direkt-Steuerung.'
                : 'Starte oben eine Live-Party mit QR-Code oder gib einen Party-Code ein.'
            }
          />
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
                      <span className="rounded bg-brand/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-brand-light">
                        {item.myRole ?? (item.isInvited ? 'INVITED' : 'MEMBER')}
                      </span>
                    </div>
                    <h4 className="font-bold">{item.name}</h4>
                    <p className="sn-text-secondary text-xs">
                      Host: {item.hostUsername} ·{' '}
                      {String(item.participantCount)} Teilnehmer ·{' '}
                      {item.isPlaying ? 'Spielt' : 'Pausiert'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      onClick={() => {
                        void handleEnterOrJoinSession(item.id, isMember);
                      }}
                    >
                      {isMember
                        ? isRemoteMode
                          ? 'Admin Remote öffnen'
                          : 'Party-Raum öffnen'
                        : 'Annehmen & beitreten'}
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
