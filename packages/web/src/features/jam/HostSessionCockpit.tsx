import {
  BUILT_IN_AUDIO_PRESETS,
  DEFAULT_PARTY_PERMISSIONS,
  type JamDriftCorrectionResult,
  type JamSession,
  type PartyPermissions,
  type Track,
} from '@sonora/core';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type PublicUserDto, sonoraApi } from '../../client.js';
import {
  MorphPlayPauseIcon,
  TabPanelTransition,
} from '../../components/MotionPrimitives.js';
import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  CopyIcon,
  PlayIcon,
  QrCodeIcon,
  QueueListIcon,
  RefreshIcon,
  SettingsIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersIcon,
  SmartphoneIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  Cover,
  EmptyState,
  Input,
  Slider,
  useToast,
} from '../../design-system/components.js';
import { QrCodeSvg } from '../../design-system/qrcode.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { copyTextToClipboard } from '../../utils/clipboard.js';
import { getLocalizedAudioPresetMeta } from '../../utils/i18n.js';
import { TrackPickerCard } from './TrackPickerCard.js';

export type CockpitTab = 'remote' | 'queue' | 'party_rules' | 'qr_guests';

export interface HostSessionCockpitProps {
  currentUser: PublicUserDto;
  isRemoteMode: boolean;
  liveSession: JamSession;
  activeTab: CockpitTab;
  onTabChange: (tab: CockpitTab) => void;
  sseConnected: boolean;
  onReconnectSse: () => void;
  lastDrift: JamDriftCorrectionResult | null;
  catalogTracks: Track[];
  metaByTrackId: Record<
    string,
    { artistCredit?: string | undefined; albumTitle?: string | undefined }
  >;
  inviteUsername: string;
  onInviteUsernameChange: (value: string) => void;
  isInviting: boolean;
  onInviteUser: () => Promise<void>;
  suggestNote: string;
  onSuggestNoteChange: (value: string) => void;
  isSuggesting: boolean;
  onSuggestTrack: (trackId: string) => Promise<void>;
  isSavingPermissions: boolean;
  onUpdatePartyPermissions: (patch: Partial<PartyPermissions>) => Promise<void>;
  onManageGuest: (
    guestId: string,
    action: 'reset_quota' | 'toggle_block' | 'remove',
  ) => Promise<void>;
  onResolveSuggestion: (
    suggestionId: string,
    decision: 'accept' | 'reject',
    playNext?: boolean,
  ) => Promise<void>;
  onHostControl: (
    control: Parameters<typeof sonoraApi.controlJamPlayback>[1],
  ) => Promise<void>;
  onTransferHost: (newHostUserId: string) => Promise<void>;
  onBackToLobby: () => void;
  onLeaveSession: () => Promise<void>;
  onCloseSession: () => Promise<void>;
  onOpenGuestPreview: (inviteCode: string) => void;
  onForceResync: () => void;
  lanBaseUrl?: string | null | undefined;
}

export function HostSessionCockpit({
  currentUser,
  isRemoteMode,
  liveSession,
  lanBaseUrl,
  activeTab,
  onTabChange,
  sseConnected,
  onReconnectSse,
  lastDrift,
  catalogTracks,
  metaByTrackId,
  inviteUsername,
  onInviteUsernameChange,
  isInviting,
  onInviteUser,
  suggestNote,
  onSuggestNoteChange,
  isSuggesting,
  onSuggestTrack,
  isSavingPermissions,
  onUpdatePartyPermissions,
  onManageGuest,
  onResolveSuggestion,
  onHostControl,
  onTransferHost,
  onBackToLobby,
  onLeaveSession,
  onCloseSession,
  onOpenGuestPreview,
  onForceResync,
}: HostSessionCockpitProps) {
  const { pushToast } = useToast();
  const player = usePlayer();
  const prefersReducedMotion = useReducedMotion();

  const [fullscreenQrOpen, setFullscreenQrOpen] = useState(false);
  const qrDialogRef = useRef<HTMLDivElement | null>(null);
  const qrPreviousFocusRef = useRef<HTMLElement | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [isClosingSession, setIsClosingSession] = useState(false);
  const [hostTransferTarget, setHostTransferTarget] = useState<{
    userId: string;
    username: string;
  } | null>(null);
  const [isTransferringHost, setIsTransferringHost] = useState(false);
  const [showFullQueue, setShowFullQueue] = useState(false);

  useEffect(() => {
    if (!fullscreenQrOpen) return;
    qrPreviousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (qrDialogRef.current) {
      const focusable = Array.from(
        qrDialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable[0]) focusable[0].focus();
      else qrDialogRef.current.focus();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFullscreenQrOpen(false);
        return;
      }
      if (e.key === 'Tab' && qrDialogRef.current) {
        const focusable = Array.from(
          qrDialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      qrPreviousFocusRef.current?.focus();
    };
  }, [fullscreenQrOpen]);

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

  const QUEUE_WINDOW_LIMIT = 100;
  const isQueueWindowed =
    !showFullQueue && liveSession.queueTracks.length > QUEUE_WINDOW_LIMIT;
  const queueWindowStart = isQueueWindowed
    ? Math.min(
        Math.max(0, liveSession.currentIndex - 10),
        Math.max(0, liveSession.queueTracks.length - QUEUE_WINDOW_LIMIT),
      )
    : 0;
  const queueWindowEnd = isQueueWindowed
    ? Math.min(
        liveSession.queueTracks.length,
        queueWindowStart + QUEUE_WINDOW_LIMIT,
      )
    : liveSession.queueTracks.length;
  const visibleQueueEntries = liveSession.queueTracks
    .slice(queueWindowStart, queueWindowEnd)
    .map((track, offset) => ({ track, idx: queueWindowStart + offset }));

  const partyOrigin = (lanBaseUrl?.trim() || window.location.origin).replace(
    /\/+$/,
    '',
  );
  const partyJoinUrl = `${partyOrigin}/?party=${liveSession.inviteCode}`;
  const durationSec = Math.max(
    1,
    Math.floor((liveSession.currentTrack?.durationMs ?? 180_000) / 1000),
  );
  const currentPosSec = Math.min(
    durationSec,
    Math.max(0, Math.floor(liveSession.currentPositionMs / 1000)),
  );
  const [seekDraftSec, setSeekDraftSec] = useState<number | null>(null);
  const seekDraftRef = useRef<number | null>(null);
  const commitSeekDraft = () => {
    const draft = seekDraftRef.current;
    if (draft === null) return;
    seekDraftRef.current = null;
    setSeekDraftSec(null);
    void onHostControl({
      action: 'seek',
      positionMs: draft * 1000,
    });
  };
  const activePresetLabel = player.activeCustomPresetId
    ? player.activePreset.name
    : getLocalizedAudioPresetMeta(player.activePreset.presetId).name;

  return (
    <div className="space-y-5 pb-16">
      {/* Einheitliche Cockpit-Kopfzeile */}
      <section className="sn-surface rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="sn-chip sn-chip--accent uppercase">
                {isHost
                  ? 'Party & Remote · Host'
                  : isRemoteMode
                    ? 'Synchronisierte Remote'
                    : 'Party-Teilnehmer'}
              </span>

              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold border ${
                  sseConnected
                    ? 'border-emerald-500/35 bg-emerald-500/15 sn-text-success'
                    : 'border-amber-500/40 bg-amber-500/15 sn-text-primary'
                }`}
              >
                {sseConnected ? 'Live-Sync aktiv' : 'Verbindung getrennt'}
              </span>

              {!sseConnected ? (
                <Button variant="secondary" onClick={onReconnectSse}>
                  <RefreshIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Neu verbinden</span>
                </Button>
              ) : null}

              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  perms.guestAccessEnabled
                    ? 'bg-[var(--sn-accent-soft)] sn-text-accent'
                    : 'bg-[var(--sn-bg-interactive)] sn-text-muted'
                }`}
              >
                {perms.guestAccessEnabled
                  ? `QR-Party aktiv (${String(partyGuests.length)} Gäste)`
                  : 'QR-Party pausiert'}
              </span>

              {lastDrift ? (
                <span className="sn-chip font-mono">
                  Abweichung {lastDrift.driftMs >= 0 ? '+' : ''}
                  {String(lastDrift.driftMs)} ms
                </span>
              ) : null}
            </div>

            <h2 className="text-xl sm:text-2xl font-bold tracking-tight truncate">
              {liveSession.name}
            </h2>
            <p className="sn-text-secondary text-xs">
              Host:{' '}
              <span className="font-semibold sn-text-primary">
                {liveSession.hostUsername}
              </span>{' '}
              · Warteschlange: {String(liveSession.queueTracks.length)} Titel ·
              Max. {String(perms.maxTracksPerGuest)} Lieder/Gast · DSP:{' '}
              {activePresetLabel}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-3 py-1">
              <span className="sn-text-secondary text-xs">
                {isRemoteMode ? 'Session-Code:' : 'Party-Code:'}
              </span>
              <code
                className="sn-text-accent font-mono text-sm font-bold tracking-wider"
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
                          ? 'Einladungscode kopiert'
                          : 'Kopieren fehlgeschlagen – Code bitte manuell markieren',
                        ok ? 'info' : 'danger',
                      );
                    },
                  );
                }}
              >
                <CopyIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Kopieren</span>
              </Button>
            </div>

            <Button variant="secondary" onClick={onBackToLobby}>
              Zur Lobby
            </Button>

            {isHost ? (
              <Button
                variant="danger"
                onClick={() => {
                  setConfirmCloseOpen(true);
                }}
              >
                Session beenden
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  void onLeaveSession();
                }}
              >
                Session verlassen
              </Button>
            )}
          </div>
        </div>

        {/* Einheitliche 4-Tab-Cockpit-Leiste (Pult · Warteschlange · Regeln · QR & Gäste) */}
        <div
          role="tablist"
          aria-label="Party- und Remote-Cockpit"
          className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-1.5 sm:grid-cols-4"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'remote'}
            onClick={() => {
              onTabChange('remote');
            }}
            className={`relative min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'remote'
                ? 'text-[var(--sn-accent-contrast)]'
                : 'sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            {activeTab === 'remote' ? (
              <motion.span
                layoutId="sn-jam-cockpit-pill"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-xl bg-[var(--sn-accent)] shadow-sm"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }
                }
              />
            ) : null}
            <span className="relative z-10 flex items-center justify-center gap-2">
              <SlidersIcon className="w-4 h-4 shrink-0" />
              <span>Pult</span>
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'queue'}
            onClick={() => {
              onTabChange('queue');
            }}
            className={`relative min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'queue'
                ? 'text-[var(--sn-accent-contrast)]'
                : 'sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            {activeTab === 'queue' ? (
              <motion.span
                layoutId="sn-jam-cockpit-pill"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-xl bg-[var(--sn-accent)] shadow-sm"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }
                }
              />
            ) : null}
            <span className="relative z-10 flex items-center justify-center gap-2">
              <QueueListIcon className="w-4 h-4 shrink-0" />
              <span>
                Warteschlange ({String(liveSession.queueTracks.length)})
              </span>
              {pendingSuggestions.length > 0 ? (
                <span className="rounded-full bg-amber-400 text-black px-1.5 py-0.5 text-[10px] font-extrabold sn-tabular">
                  {String(pendingSuggestions.length)}
                </span>
              ) : null}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'party_rules'}
            onClick={() => {
              onTabChange('party_rules');
            }}
            className={`relative min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'party_rules'
                ? 'text-[var(--sn-accent-contrast)]'
                : 'sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            {activeTab === 'party_rules' ? (
              <motion.span
                layoutId="sn-jam-cockpit-pill"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-xl bg-[var(--sn-accent)] shadow-sm"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }
                }
              />
            ) : null}
            <span className="relative z-10 flex items-center justify-center gap-2">
              <SettingsIcon className="w-4 h-4 shrink-0" />
              <span>Regeln</span>
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'qr_guests'}
            onClick={() => {
              onTabChange('qr_guests');
            }}
            className={`relative min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 ${
              activeTab === 'qr_guests'
                ? 'text-[var(--sn-accent-contrast)]'
                : 'sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            {activeTab === 'qr_guests' ? (
              <motion.span
                layoutId="sn-jam-cockpit-pill"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-xl bg-[var(--sn-accent)] shadow-sm"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }
                }
              />
            ) : null}
            <span className="relative z-10 flex items-center justify-center gap-2">
              <QrCodeIcon className="w-4 h-4 shrink-0" />
              <span>QR &amp; Gäste ({String(partyGuests.length)})</span>
            </span>
          </button>
        </div>
      </section>

      {/* Vollbild-QR-Modal (Portaled an document.body mit Focus-Trap & Escape) */}
      {typeof document !== 'undefined'
        ? createPortal(
            <AnimatePresence>
              {fullscreenQrOpen ? (
                <motion.div
                  key="jam-qr-backdrop"
                  role="dialog"
                  aria-modal="true"
                  aria-label={`QR-Code für ${liveSession.name}`}
                  initial={prefersReducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
                  transition={
                    prefersReducedMotion ? { duration: 0 } : { duration: 0.2 }
                  }
                  className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-2xl flex items-center justify-center p-4"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      setFullscreenQrOpen(false);
                    }
                  }}
                >
                  <motion.div
                    key="jam-qr-card"
                    ref={qrDialogRef}
                    tabIndex={-1}
                    initial={
                      prefersReducedMotion
                        ? false
                        : { opacity: 0, scale: 0.94, y: 10 }
                    }
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 0.96, y: 6 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 360, damping: 30 }
                    }
                    className="sn-surface max-w-md w-full rounded-3xl p-6 text-center space-y-5 shadow-2xl outline-none"
                  >
                    <div className="space-y-1.5">
                      <span className="sn-chip sn-chip--accent">
                        Mit Smartphone-Kamera scannen
                      </span>
                      <h3 className="text-2xl font-bold">{liveSession.name}</h3>
                      <p className="sn-text-secondary text-xs">
                        Kein Konto nötig · Max.{' '}
                        {String(perms.maxTracksPerGuest)} Lieder pro Gast
                        {perms.cooldownSeconds > 0
                          ? ` · ${String(perms.cooldownSeconds)}s Wartezeit`
                          : ''}
                      </p>
                    </div>
                    <div className="flex justify-center">
                      <QrCodeSvg value={partyJoinUrl} size={260} />
                    </div>
                    <div className="sn-text-accent rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3 font-mono text-lg font-bold tracking-widest">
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
                  </motion.div>
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}

      <TabPanelTransition activeKey={activeTab}>
        {/* TAB 1: PULT (MASTER REMOTE + SCHNELLÜBERSICHT) */}
        {activeTab === 'remote' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="sn-surface rounded-3xl p-5 sm:p-6 space-y-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="sn-headline">
                  Master-Wiedergabe &amp; Live-Monitor
                </h3>
                <Button variant="ghost" onClick={onForceResync}>
                  <RefreshIcon className="w-4 h-4 shrink-0" />
                  <span>Audio synchronisieren</span>
                </Button>
              </div>

              {liveSession.currentTrack ? (
                <div className="flex flex-col sm:flex-row items-center gap-5 rounded-3xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4">
                  <Cover
                    title={liveSession.currentTrack.title}
                    subtitle="Läuft gerade"
                    tint={resolveArtworkTintFromString(
                      liveSession.currentTrack.title,
                    )}
                    src={
                      liveSession.currentTrack.coverArtPath
                        ? sonoraApi.getCoverUrl(
                            liveSession.currentTrack.albumId ??
                              liveSession.currentTrack.id,
                            '512',
                          )
                        : undefined
                    }
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                    <span className="sn-chip sn-chip--accent">
                      {liveSession.isPlaying ? 'Live aktiv' : 'Pausiert'} · #
                      {String(liveSession.currentIndex + 1)} von{' '}
                      {String(liveSession.queueTracks.length)}
                    </span>
                    <h4 className="text-xl font-bold truncate">
                      {liveSession.currentTrack.title}
                    </h4>
                    <p className="sn-text-secondary font-mono text-xs">
                      {liveSession.currentTrack.codec.toUpperCase()} ·{' '}
                      {String(
                        Math.round(
                          (liveSession.currentTrack.sampleRateHz ?? 44100) /
                            1000,
                        ),
                      )}{' '}
                      kHz · {formatDurationSeconds(currentPosSec)} /{' '}
                      {formatDurationSeconds(durationSec)}
                    </p>
                  </div>
                </div>
              ) : (
                <EmptyState
                  title="Noch kein aktiver Titel"
                  description="Füge über den Tab „Warteschlange“ einen Titel hinzu."
                />
              )}

              {isHost && liveSession.currentTrack ? (
                <div className="flex w-full items-center gap-3">
                  <input
                    type="range"
                    aria-label="Position"
                    min={0}
                    max={durationSec}
                    step={1}
                    value={seekDraftSec ?? currentPosSec}
                    onChange={(e) => {
                      const next = Math.max(
                        0,
                        Math.min(durationSec, Number(e.target.value)),
                      );
                      seekDraftRef.current = next;
                      setSeekDraftSec(next);
                    }}
                    onPointerUp={commitSeekDraft}
                    onPointerCancel={commitSeekDraft}
                    onBlur={commitSeekDraft}
                    onKeyUp={commitSeekDraft}
                    className="sn-slider flex-1"
                  />
                  <span className="sn-tabular sn-text-muted min-w-[3.25rem] text-xs">
                    {formatDurationSeconds(seekDraftSec ?? currentPosSec)} /{' '}
                    {formatDurationSeconds(durationSec)}
                  </span>
                </div>
              ) : null}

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
                        void onHostControl({
                          action: 'seek',
                          positionMs: nextPos,
                        });
                      }}
                      className="min-h-[52px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 font-mono text-xs font-bold sn-text-primary cursor-pointer transition"
                    >
                      −10s
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onHostControl({ action: 'previous' });
                      }}
                      aria-label="Vorheriger Titel"
                      className="min-h-[52px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 text-xs font-bold sn-text-primary flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <SkipBackIcon className="w-4 h-4 shrink-0" />
                      <span>Zurück</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onHostControl({
                          action: liveSession.isPlaying ? 'pause' : 'play',
                        });
                      }}
                      className="col-span-4 sm:col-span-1 order-first sm:order-none min-h-[52px] rounded-2xl bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] text-xs font-extrabold shadow-md active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <MorphPlayPauseIcon
                        isPlaying={liveSession.isPlaying}
                        className="w-4 h-4"
                      />
                      <span>
                        {liveSession.isPlaying ? 'Pausieren' : 'Abspielen'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onHostControl({ action: 'next' });
                      }}
                      aria-label="Nächster Titel"
                      className="min-h-[52px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 text-xs font-bold sn-text-primary flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <span>Weiter</span>
                      <SkipForwardIcon className="w-4 h-4 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const maxMs = Math.max(0, durationSec * 1000);
                        const nextPos = Math.min(
                          maxMs,
                          liveSession.currentPositionMs + 10_000,
                        );
                        void onHostControl({
                          action: 'seek',
                          positionMs: nextPos,
                        });
                      }}
                      className="min-h-[52px] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)] active:scale-95 font-mono text-xs font-bold sn-text-primary cursor-pointer transition"
                    >
                      +10s
                    </button>
                  </div>

                  {/* Master-Lautstärke & DSP-Klangpreset */}
                  <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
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
                              : `${String(player.volumePercent)} %`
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
                        {player.isMuted ? (
                          <>
                            <VolumeMutedIcon className="w-4 h-4 shrink-0" />
                            <span>Ton an</span>
                          </>
                        ) : (
                          <>
                            <VolumeOnIcon className="w-4 h-4 shrink-0" />
                            <span>Stumm</span>
                          </>
                        )}
                      </Button>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[var(--sn-border-subtle)]">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold sn-text-secondary">
                          Klang-Preset (DSP)
                        </span>
                        <span className="sn-text-accent font-mono text-[11px]">
                          {activePresetLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {BUILT_IN_AUDIO_PRESETS.slice(0, 6).map((entry) => {
                          const isSelected =
                            !player.activeCustomPresetId &&
                            player.activePreset.presetId === entry.presetId;
                          const meta = getLocalizedAudioPresetMeta(
                            entry.presetId,
                          );
                          return (
                            <button
                              key={entry.presetId}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => {
                                player.selectBuiltInPreset(entry.presetId);
                              }}
                              className={`sn-filter-pill min-h-[44px] ${
                                isSelected ? 'sn-filter-pill--active' : ''
                              }`}
                            >
                              {meta.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Rechte Spalte: Kompakte Session-Übersicht & Schnellzugriff (ohne Duplikat der Warteschlange) */}
            <section className="sn-surface rounded-3xl p-5 sm:p-6 space-y-5 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="sn-text-success text-[11px] font-bold uppercase tracking-wider">
                    Session-Status
                  </span>
                  <h3 className="sn-headline mt-0.5">
                    Schnellübersicht &amp; Regie-Module
                  </h3>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    onTabChange('queue');
                  }}
                >
                  Warteschlange öffnen
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3.5 space-y-1">
                  <p className="sn-text-secondary text-[11px] font-semibold uppercase tracking-wider">
                    Warteschlange
                  </p>
                  <p className="font-mono text-xl font-bold sn-tabular">
                    {String(liveSession.queueTracks.length)} Titel
                  </p>
                </div>
                <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3.5 space-y-1">
                  <p className="sn-text-secondary text-[11px] font-semibold uppercase tracking-wider">
                    Offene Vorschläge
                  </p>
                  <p className="font-mono text-xl font-bold sn-tabular">
                    {String(pendingSuggestions.length)} Wünsche
                  </p>
                </div>
                <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3.5 space-y-1">
                  <p className="sn-text-secondary text-[11px] font-semibold uppercase tracking-wider">
                    Gast-Modus
                  </p>
                  <p className="text-sm font-bold truncate">
                    {perms.queueMode === 'direct'
                      ? 'Direkt in Warteschlange'
                      : 'Mit Host-Freigabe'}
                  </p>
                </div>
                <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3.5 space-y-1">
                  <p className="sn-text-secondary text-[11px] font-semibold uppercase tracking-wider">
                    Verbundene Gäste
                  </p>
                  <p className="font-mono text-xl font-bold sn-tabular">
                    {String(partyGuests.length)} QR ·{' '}
                    {String(liveSession.participants.length)} Konto
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
                <p className="text-xs sn-text-secondary">
                  Verwalte die Warteschlange und offene Titel-Vorschläge zentral
                  im Tab „Warteschlange“, oder teile den Party-QR-Code mit
                  deinen Gästen.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    onClick={() => {
                      onTabChange('queue');
                    }}
                  >
                    <QueueListIcon className="w-4 h-4 shrink-0" />
                    <span>
                      Warteschlange ({String(liveSession.queueTracks.length)})
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onTabChange('party_rules');
                    }}
                  >
                    <SettingsIcon className="w-4 h-4 shrink-0" />
                    <span>Party-Regeln</span>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onTabChange('qr_guests');
                    }}
                  >
                    <QrCodeIcon className="w-4 h-4 shrink-0" />
                    <span>QR &amp; Gäste</span>
                  </Button>
                </div>
              </div>
            </section>
          </div>
        ) : null}

        {/* TAB 2: WARTESCHLANGE & TITEL-VORSCHLÄGE */}
        {activeTab === 'queue' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Warteschlangen-Editor & durchsuchbarer Track-Picker (7 cols) */}
            <section className="sn-surface rounded-3xl p-5 space-y-4 lg:col-span-7">
              <div>
                <h3 className="text-base font-bold">
                  Zentrale Wiedergabe &amp; Warteschlange (
                  {String(liveSession.queueTracks.length)})
                </h3>
                <p className="sn-text-secondary text-xs">
                  Reihenfolge ändern, Titel direkt starten oder aus der
                  Mediathek einreihen.
                </p>
              </div>

              {isHost && catalogTracks.length > 0 ? (
                <TrackPickerCard
                  title="Titel aus der Mediathek einreihen"
                  description="Suche gezielt nach Titel, Künstler oder Album und reihe Songs mit einem Klick ein."
                  tracks={catalogTracks}
                  metaByTrackId={metaByTrackId}
                  secondaryActionLabel="Als Nächstes"
                  onSecondaryAction={(trackId) =>
                    onHostControl({
                      action: 'append_queue',
                      trackId,
                      playNext: true,
                    })
                  }
                  primaryActionLabel="In Warteschlange"
                  onPrimaryAction={(trackId) =>
                    onHostControl({
                      action: 'append_queue',
                      trackId,
                    })
                  }
                  searchAriaLabel="Titel aus Mediathek für Warteschlange suchen"
                />
              ) : null}

              {liveSession.queueTracks.length === 0 ? (
                <EmptyState
                  title="Warteschlange ist leer"
                  description="Wähle oben einen Titel aus der Mediathek aus."
                />
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {visibleQueueEntries.map(({ track, idx }) => {
                    const isCurrent = idx === liveSession.currentIndex;
                    return (
                      <div
                        key={`${track.id}-${String(idx)}`}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs ${
                          isCurrent
                            ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
                            : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-2.5">
                          <span className="sn-text-secondary font-mono sn-tabular min-w-[2.25rem] shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-sm">
                              {track.title}
                            </p>
                            <p className="sn-text-secondary font-mono text-[11px]">
                              {metaByTrackId[track.id]?.artistCredit ??
                                'Sonora Künstler'}{' '}
                              ·{' '}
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
                                void onHostControl({
                                  action: 'move_queue_item',
                                  fromIndex: idx,
                                  toIndex: idx - 1,
                                });
                              }}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] hover:bg-[var(--sn-bg-elevated)] disabled:opacity-30 cursor-pointer"
                              aria-label="Nach oben schieben"
                            >
                              <ChevronUpIcon className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={
                                idx === liveSession.queueTracks.length - 1
                              }
                              onClick={() => {
                                void onHostControl({
                                  action: 'move_queue_item',
                                  fromIndex: idx,
                                  toIndex: idx + 1,
                                });
                              }}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] hover:bg-[var(--sn-bg-elevated)] disabled:opacity-30 cursor-pointer"
                              aria-label="Nach unten schieben"
                            >
                              <ChevronDownIcon className="w-4 h-4" />
                            </button>
                            {!isCurrent ? (
                              <Button
                                variant="ghost"
                                ariaLabel={`${track.title} abspielen`}
                                onClick={() => {
                                  void onHostControl({
                                    action: 'select_queue_index',
                                    index: idx,
                                    isPlaying: true,
                                  });
                                }}
                              >
                                <PlayIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>Abspielen</span>
                              </Button>
                            ) : null}
                            <Button
                              variant="ghost"
                              ariaLabel="Aus Warteschlange entfernen"
                              onClick={() => {
                                void onHostControl({
                                  action: 'remove_queue_index',
                                  index: idx,
                                });
                              }}
                            >
                              <CloseIcon className="w-4 h-4" />
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                  {liveSession.queueTracks.length > QUEUE_WINDOW_LIMIT ? (
                    <div className="pt-1 text-center">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setShowFullQueue((prev) => !prev);
                        }}
                      >
                        {showFullQueue
                          ? 'Auf aktuellen Bereich fokussieren'
                          : `Alle ${String(liveSession.queueTracks.length)} Titel anzeigen`}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </section>

            {/* Titel-Vorschläge Panel (5 cols) — Hosts moderieren, nur Teilnehmer reichen Vorschläge ein */}
            <section className="sn-surface rounded-3xl p-5 space-y-4 lg:col-span-5">
              <div>
                <h3 className="text-base font-bold">Titel-Vorschläge</h3>
                <p className="sn-text-secondary text-xs">
                  {isHost
                    ? 'Wünsche von Party-Gästen und eingeladenen Hörern prüfen & freigeben.'
                    : 'Schlage dem Host einen Titel mit optionaler Nachricht vor.'}
                </p>
              </div>

              {!isHost && catalogTracks.length > 0 ? (
                <TrackPickerCard
                  title="Titel vorschlagen"
                  tracks={catalogTracks}
                  metaByTrackId={metaByTrackId}
                  noteInput={{
                    label: 'Notiz für den Host (optional)',
                    placeholder: 'Passt perfekt zur Stimmung…',
                    value: suggestNote,
                    onChange: onSuggestNoteChange,
                  }}
                  primaryActionLabel="Vorschlagen"
                  disabled={isSuggesting}
                  onPrimaryAction={(trackId) => onSuggestTrack(trackId)}
                  searchAriaLabel="Titel zum Vorschlagen suchen"
                />
              ) : null}

              <div className="space-y-2">
                <h4 className="text-xs font-semibold tracking-wider uppercase sn-text-secondary">
                  Offene Titel-Vorschläge ({String(pendingSuggestions.length)})
                </h4>
                {pendingSuggestions.length === 0 ? (
                  <EmptyState
                    title="Keine offenen Titel-Vorschläge"
                    description={
                      isHost
                        ? 'Sobald Gäste oder Teilnehmer Lieder wünschen, erscheinen sie hier zur Freigabe.'
                        : 'Aktuell warten keine weiteren Vorschläge auf Freigabe.'
                    }
                  />
                ) : (
                  <div className="space-y-2">
                    {pendingSuggestions.map((s) => (
                      <div
                        key={s.id}
                        className="space-y-2 rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold truncate">
                              {s.track.title}
                            </p>
                            <p className="sn-text-secondary">
                              Vorgeschlagen von{' '}
                              <span className="font-medium sn-text-primary">
                                {s.username}
                              </span>
                            </p>
                            {s.note ? (
                              <p className="mt-1 italic sn-text-secondary">
                                „{s.note}“
                              </p>
                            ) : null}
                          </div>
                          <span className="sn-hires-badge rounded border px-1.5 py-0.5 font-mono text-[10px]">
                            Offen
                          </span>
                        </div>

                        {isHost ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <Button
                              variant="primary"
                              onClick={() => {
                                void onResolveSuggestion(s.id, 'accept', true);
                              }}
                            >
                              Als Nächstes
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                void onResolveSuggestion(s.id, 'accept', false);
                              }}
                            >
                              Annehmen &amp; einreihen
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                void onResolveSuggestion(s.id, 'reject', false);
                              }}
                            >
                              Ablehnen
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}

                {resolvedSuggestions.length > 0 ? (
                  <div className="space-y-1.5 border-t border-[var(--sn-border-subtle)] pt-3">
                    <h4 className="text-xs font-semibold tracking-wider uppercase sn-text-secondary">
                      Letzte Entscheidungen
                    </h4>
                    {resolvedSuggestions.slice(0, 5).map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate">
                          {s.track.title} · von {s.username}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-semibold uppercase shrink-0 ${
                            s.status === 'accepted'
                              ? 'sn-text-success'
                              : 'sn-text-danger'
                          }`}
                        >
                          {s.status === 'accepted' ? 'Angenommen' : 'Abgelehnt'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        ) : null}

        {/* TAB 3: PARTY-REGELN, LIMITS & BEDIENRECHTE */}
        {activeTab === 'party_rules' ? (
          <section
            className="sn-surface rounded-3xl p-5 sm:p-6 space-y-6"
            data-testid="party-permissions-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="sn-headline">
                  Party-Regeln, Titel-Limits &amp; Wartezeiten einstellen
                </h3>
                <p className="sn-text-secondary text-xs">
                  Alle Änderungen gelten sofort live auf den Smartphones deiner
                  Party-Gäste.
                </p>
              </div>
              <Button
                variant={perms.guestAccessEnabled ? 'primary' : 'secondary'}
                disabled={!isHost || isSavingPermissions}
                aria-pressed={perms.guestAccessEnabled}
                onClick={() => {
                  void onUpdatePartyPermissions({
                    guestAccessEnabled: !perms.guestAccessEnabled,
                  });
                }}
              >
                {perms.guestAccessEnabled ? (
                  <>
                    <CheckCircleIcon className="w-4 h-4 shrink-0" />
                    <span>QR-Gastzugang Aktiv</span>
                  </>
                ) : (
                  <span>QR-Gastzugang Pausiert</span>
                )}
              </Button>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              {/* 1. Warteschlangen-Modus */}
              <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
                <div>
                  <h4 className="text-sm font-bold">
                    Warteschlangen-Modus für Gäste
                  </h4>
                  <p className="sn-text-secondary text-xs">
                    Sollen Gäste Lieder direkt einreihen dürfen oder erst zur
                    Freigabe vorschlagen?
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!isHost || isSavingPermissions}
                    aria-pressed={perms.queueMode === 'direct'}
                    onClick={() => {
                      void onUpdatePartyPermissions({ queueMode: 'direct' });
                    }}
                    className={`min-h-[46px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer border ${
                      perms.queueMode === 'direct'
                        ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] shadow-sm'
                        : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
                    }`}
                  >
                    Direkt in Warteschlange
                  </button>
                  <button
                    type="button"
                    disabled={!isHost || isSavingPermissions}
                    aria-pressed={perms.queueMode === 'approval'}
                    onClick={() => {
                      void onUpdatePartyPermissions({ queueMode: 'approval' });
                    }}
                    className={`min-h-[46px] rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer border ${
                      perms.queueMode === 'approval'
                        ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] shadow-sm'
                        : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
                    }`}
                  >
                    Nur mit Host-Freigabe
                  </button>
                </div>
              </div>

              {/* 2. Max. Lieder pro Gast */}
              <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold">
                      Max. Anzahl an Liedern pro Gast
                    </h4>
                    <p className="sn-text-secondary text-xs">
                      Wie viele Lieder darf jeder QR-Gast insgesamt hinzufügen?
                    </p>
                  </div>
                  <span className="sn-chip sn-chip--accent font-mono text-sm font-bold">
                    {String(perms.maxTracksPerGuest)} Lieder
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 5, 10, 15, 25, 50].map((limit) => {
                    const active = perms.maxTracksPerGuest === limit;
                    return (
                      <button
                        key={limit}
                        type="button"
                        disabled={!isHost || isSavingPermissions}
                        aria-pressed={active}
                        onClick={() => {
                          void onUpdatePartyPermissions({
                            maxTracksPerGuest: limit,
                          });
                        }}
                        className={`min-h-[44px] min-w-[46px] rounded-xl px-3 text-xs font-bold transition cursor-pointer border ${
                          active
                            ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)]'
                            : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
                        }`}
                      >
                        {String(limit)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Wartezeit zwischen Liedern */}
              <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold">
                      Wartezeit zwischen Liedern
                    </h4>
                    <p className="sn-text-secondary text-xs">
                      Verhindert Spamming: Gäste sehen einen Live-Countdown auf
                      dem Gerät.
                    </p>
                  </div>
                  <span className="sn-hires-badge rounded-xl border px-3 py-1 font-mono text-sm font-bold">
                    {perms.cooldownSeconds === 0
                      ? 'Aus'
                      : `${String(perms.cooldownSeconds)}s`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { sec: 0, label: 'Keine Wartezeit' },
                    { sec: 15, label: '15s' },
                    { sec: 30, label: '30s' },
                    { sec: 60, label: '1 Min.' },
                    { sec: 120, label: '2 Min.' },
                    { sec: 300, label: '5 Min.' },
                  ].map((item) => {
                    const active = perms.cooldownSeconds === item.sec;
                    return (
                      <button
                        key={item.sec}
                        type="button"
                        disabled={!isHost || isSavingPermissions}
                        aria-pressed={active}
                        onClick={() => {
                          void onUpdatePartyPermissions({
                            cooldownSeconds: item.sec,
                          });
                        }}
                        className={`min-h-[44px] rounded-xl px-3 text-xs font-bold transition cursor-pointer border ${
                          active
                            ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)]'
                            : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Party-Dauer (Session-Ablauf) */}
              <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold">
                      Party-Dauer (Session-Ablauf)
                    </h4>
                    <p className="sn-text-secondary text-xs">
                      Automatische Deaktivierung des QR-Gastzugangs nach Ablauf.
                    </p>
                  </div>
                  <span className="sn-chip font-mono font-bold">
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
                  ].map((item) => {
                    const active = perms.sessionTimeoutMinutes === item.min;
                    return (
                      <button
                        key={item.min}
                        type="button"
                        disabled={!isHost || isSavingPermissions}
                        aria-pressed={active}
                        onClick={() => {
                          void onUpdatePartyPermissions({
                            sessionTimeoutMinutes: item.min,
                          });
                        }}
                        className={`min-h-[44px] rounded-xl px-3 text-xs font-bold transition cursor-pointer border ${
                          active
                            ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)]'
                            : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-secondary hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 5. Zusätzliche Bedienrechte für QR-Gäste */}
            <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
              <h4 className="text-sm font-bold">
                Zusätzliche Bedienrechte für QR-Gäste
              </h4>
              <div className="grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={!isHost || isSavingPermissions}
                  aria-pressed={perms.allowGuestPlayPause}
                  onClick={() => {
                    void onUpdatePartyPermissions({
                      allowGuestPlayPause: !perms.allowGuestPlayPause,
                    });
                  }}
                  className={`min-h-[48px] rounded-xl px-4 py-2.5 text-left text-xs font-semibold border transition cursor-pointer flex items-center justify-between ${
                    perms.allowGuestPlayPause
                      ? 'border-emerald-500/50 bg-emerald-500/15 sn-text-primary'
                      : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-muted'
                  }`}
                >
                  <span>Wiedergeben / Pause erlauben</span>
                  <span
                    className={`font-mono font-bold ${
                      perms.allowGuestPlayPause
                        ? 'sn-text-success'
                        : 'sn-text-muted'
                    }`}
                  >
                    {perms.allowGuestPlayPause ? 'AN' : 'AUS'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isHost || isSavingPermissions}
                  aria-pressed={perms.allowGuestSkip}
                  onClick={() => {
                    void onUpdatePartyPermissions({
                      allowGuestSkip: !perms.allowGuestSkip,
                    });
                  }}
                  className={`min-h-[48px] rounded-xl px-4 py-2.5 text-left text-xs font-semibold border transition cursor-pointer flex items-center justify-between ${
                    perms.allowGuestSkip
                      ? 'border-emerald-500/50 bg-emerald-500/15 sn-text-primary'
                      : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-muted'
                  }`}
                >
                  <span>Titel überspringen</span>
                  <span
                    className={`font-mono font-bold ${
                      perms.allowGuestSkip ? 'sn-text-success' : 'sn-text-muted'
                    }`}
                  >
                    {perms.allowGuestSkip ? 'AN' : 'AUS'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isHost || isSavingPermissions}
                  aria-pressed={perms.allowGuestRemoveTrack}
                  onClick={() => {
                    void onUpdatePartyPermissions({
                      allowGuestRemoveTrack: !perms.allowGuestRemoveTrack,
                    });
                  }}
                  className={`min-h-[48px] rounded-xl px-4 py-2.5 text-left text-xs font-semibold border transition cursor-pointer flex items-center justify-between ${
                    perms.allowGuestRemoveTrack
                      ? 'border-emerald-500/50 bg-emerald-500/15 sn-text-primary'
                      : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] sn-text-muted'
                  }`}
                >
                  <span>Titel aus Warteschlange löschen</span>
                  <span
                    className={`font-mono font-bold ${
                      perms.allowGuestRemoveTrack
                        ? 'sn-text-success'
                        : 'sn-text-muted'
                    }`}
                  >
                    {perms.allowGuestRemoveTrack ? 'AN' : 'AUS'}
                  </span>
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {/* TAB 4: QR-CODE & VERBUNDENE GÄSTE */}
        {activeTab === 'qr_guests' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* QR-Code Karte (5 cols) */}
            <section className="sn-surface rounded-3xl p-6 space-y-4 lg:col-span-5 text-center">
              <span className="sn-chip sn-chip--accent">
                Smartphone Kamera QR-Scanner
              </span>
              <h3 className="text-xl font-bold">Party QR-Code</h3>
              <p className="sn-text-secondary text-xs">
                Lass deine Gäste diesen Code scannen – sie landen sofort in der
                mobiloptimierten Party-Warteschlange.
              </p>

              <div className="flex justify-center py-2">
                <QrCodeSvg value={partyJoinUrl} size={220} />
              </div>

              <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3 space-y-1">
                <p className="sn-text-secondary text-[11px]">Direkt-Link:</p>
                <p className="font-mono text-xs sn-text-primary break-all">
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
                  <QrCodeIcon className="w-4 h-4 shrink-0" />
                  <span>Vollbild-QR</span>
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
                  <CopyIcon className="w-4 h-4 shrink-0" />
                  <span>Link kopieren</span>
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    onOpenGuestPreview(liveSession.inviteCode);
                  }}
                >
                  <SmartphoneIcon className="w-4 h-4 shrink-0" />
                  <span>Gast-Ansicht öffnen</span>
                </Button>
              </div>
            </section>

            {/* Verbundene QR-Gäste & Server-Teilnehmer (7 cols) */}
            <section className="sn-surface rounded-3xl p-5 sm:p-6 space-y-5 lg:col-span-7">
              <div className="space-y-3">
                <div>
                  <h3 className="text-base font-bold">
                    Verbundene QR Party-Gäste ({String(partyGuests.length)})
                  </h3>
                  <p className="sn-text-secondary text-xs">
                    Kontingente zurücksetzen oder einzelne Gäste bei Bedarf
                    pausieren.
                  </p>
                </div>

                {partyGuests.length === 0 ? (
                  <EmptyState
                    title="Noch keine QR-Gäste beigetreten"
                    description="Scanne den QR-Code oder klicke auf „Gast-Ansicht öffnen“."
                  />
                ) : (
                  <div className="space-y-2">
                    {partyGuests.map((guest) => (
                      <div
                        key={guest.guestId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-4 py-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block w-2 h-2 rounded-full ${
                                guest.isBlocked
                                  ? 'bg-rose-500'
                                  : 'bg-emerald-500'
                              }`}
                            />
                            <span className="font-bold text-sm">
                              {guest.nickname}
                            </span>
                            {guest.isBlocked ? (
                              <span className="sn-text-danger rounded border border-[var(--sn-danger)]/40 bg-[var(--sn-danger)]/15 px-2 py-0.5 font-mono text-[10px] font-semibold">
                                Gesperrt
                              </span>
                            ) : null}
                          </div>
                          <p className="sn-text-secondary font-mono text-[11px]">
                            Hinzugefügt: {String(guest.tracksAddedCount)} /{' '}
                            {String(perms.maxTracksPerGuest)} Lieder
                          </p>
                        </div>

                        {isHost ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              variant="secondary"
                              onClick={() => {
                                void onManageGuest(
                                  guest.guestId,
                                  'reset_quota',
                                );
                              }}
                            >
                              Limit zurücksetzen
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                void onManageGuest(
                                  guest.guestId,
                                  'toggle_block',
                                );
                              }}
                            >
                              {guest.isBlocked ? 'Entsperren' : 'Sperren'}
                            </Button>
                            <Button
                              variant="ghost"
                              ariaLabel={`Gast ${guest.nickname} entfernen`}
                              onClick={() => {
                                void onManageGuest(guest.guestId, 'remove');
                              }}
                            >
                              <CloseIcon className="w-4 h-4" />
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Server-Benutzer Roster & Einladen */}
              <div className="space-y-3 border-t border-[var(--sn-border-subtle)] pt-4">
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
                          onInviteUsernameChange(e.target.value);
                        }}
                      />
                    </div>
                    <Button
                      variant="secondary"
                      disabled={isInviting}
                      onClick={() => {
                        void onInviteUser();
                      }}
                    >
                      {isInviting ? 'Lade ein…' : 'Einladung senden'}
                    </Button>
                  </div>
                ) : null}

                <div className="space-y-2">
                  {liveSession.participants.map((p) => {
                    const isParticipantHost = p.role === 'host';
                    const roleLabel = isParticipantHost ? 'Host' : 'Mitglied';
                    return (
                      <div
                        key={p.userId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              p.connected ? 'bg-emerald-500' : 'bg-zinc-500'
                            }`}
                          />
                          <span className="font-semibold">{p.username}</span>
                          <span className="font-mono text-[10px] uppercase sn-text-secondary">
                            ({roleLabel})
                          </span>
                        </div>
                        {isHost && !isParticipantHost ? (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setHostTransferTarget({
                                userId: p.userId,
                                username: p.username,
                              });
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
      </TabPanelTransition>

      {/* Bestätigungs-Dialog: Session beenden */}
      <ConfirmDialog
        open={confirmCloseOpen}
        title="Party- / Remote-Session beenden?"
        description={`Möchtest du „${liveSession.name}“ wirklich für alle Teilnehmer und QR-Gäste schließen?`}
        confirmLabel="Session beenden"
        variant="danger"
        busy={isClosingSession}
        onCancel={() => {
          setConfirmCloseOpen(false);
        }}
        onConfirm={() => {
          setIsClosingSession(true);
          void onCloseSession().finally(() => {
            setIsClosingSession(false);
            setConfirmCloseOpen(false);
          });
        }}
      />

      {/* Bestätigungs-Dialog: Host-Rolle übertragen */}
      <ConfirmDialog
        open={hostTransferTarget !== null}
        title="Host-Rolle übertragen?"
        description={
          hostTransferTarget
            ? `Soll „${hostTransferTarget.username}“ die volle Steuerung für Wiedergabe, Warteschlange und Party-Regeln übernehmen?`
            : ''
        }
        confirmLabel="Zum Host machen"
        variant="primary"
        busy={isTransferringHost}
        onCancel={() => {
          setHostTransferTarget(null);
        }}
        onConfirm={() => {
          if (!hostTransferTarget) return;
          setIsTransferringHost(true);
          void onTransferHost(hostTransferTarget.userId).finally(() => {
            setIsTransferringHost(false);
            setHostTransferTarget(null);
          });
        }}
      />
    </div>
  );
}
