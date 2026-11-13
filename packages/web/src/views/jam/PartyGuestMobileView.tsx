import {
  DEFAULT_PARTY_PERMISSIONS,
  type PartyGuestActionRequest,
} from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  Button,
  Cover,
  Input,
  Skeleton,
  useToast,
} from '../../design-system/components.js';
import { formatDurationSeconds } from '../../design-system/theme.js';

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
      data-theme="dark"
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
                        aria-label="Suche leeren"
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
                                subtitle="Titel"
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
                                    : '+ Einreihen'}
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
