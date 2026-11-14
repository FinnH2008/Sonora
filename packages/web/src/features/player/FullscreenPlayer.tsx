import {
  type AudioEffectPresetDefinition,
  type BuiltInAudioPresetId,
  type CustomAudioPreset,
  type TrackLyrics,
} from '@sonora/core';
import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { sonoraApi } from '../../client.js';
import {
  ChevronDownIcon,
  HeartIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
  WaveIcon,
} from '../../components/StudioIcons.js';
import {
  Cover,
  IconButton,
  isTrackHiRes,
  Tabs,
} from '../../design-system/components.js';
import {
  type ArtworkTintPreset,
  clampSliderValue,
  formatDurationAccessible,
  formatDurationSeconds,
} from '../../design-system/theme.js';
import type {
  PlatformAudioCapabilities,
  ResolvedAudioGraphSpec,
} from '../../player/effects-engine.js';
import type {
  QueueItem,
  QueueState,
  StreamFormatProfile,
} from '../../player/queue.js';
import { getLocalizedAudioPresetMeta } from '../../utils/i18n.js';
import type { ExtractedCoverPalette } from './cover-colors.js';
import { EffectsStudioPanel } from './EffectsStudioPanel.js';
import { LyricsPanel } from './LyricsPanel.js';
import { QueuePanel } from './QueuePanel.js';
import { SpectrumCanvas } from './SpectrumCanvas.js';
import {
  type ArtworkStageViewMode,
  type FullscreenStageTab,
  resolveFullscreenStageLayout,
  type SleepTimerMode,
} from './types.js';
import { VinylTurntableStage } from './VinylTurntableStage.js';

export interface FullscreenPlayerProps {
  open: boolean;
  onClose: () => void;
  sheetTab: FullscreenStageTab;
  onChangeSheetTab: (tab: FullscreenStageTab) => void;
  onOpenSignalPath: () => void;
  currentItem: QueueItem;
  nextItem: QueueItem | null;
  queue: QueueState;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
  volumePercent: number;
  isMuted: boolean;
  streamFormat: StreamFormatProfile;
  artworkTint: ArtworkTintPreset;
  coverPalette?: ExtractedCoverPalette | undefined;
  isCurrentStarred: boolean;
  crossfadeSeconds: number;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  trackLyrics: TrackLyrics | null;
  isLoadingLyrics: boolean;
  activeLyricIndex: number;
  activeLyricLineRef: RefObject<HTMLButtonElement | null>;
  activePreset: AudioEffectPresetDefinition;
  activeCustomPresetId: string | null;
  customPresets: readonly CustomAudioPreset[];
  effectIntensityPercent: number;
  isEffectBypassed: boolean;
  resolvedEffectSpec: ResolvedAudioGraphSpec;
  platformCaps: PlatformAudioCapabilities;
  sampleSpectrumBars: (barCount?: number) => Float32Array;
  sampleWaveformData: (pointCount?: number) => Float32Array;
  onToggleFavoriteTrack: (trackId: string) => void;
  onTogglePlayPause: () => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSeekToSeconds: (seconds: number) => void;
  onSetVolumePercent: (percent: number) => void;
  onToggleMute: () => void;
  onRefreshLyrics: () => void;
  onSelectQueueIndex: (index: number) => void;
  onMoveQueueItem: (fromIndex: number, toIndex: number) => void;
  onRemoveQueueItem: (queueItemId: string) => void;
  onClearQueue: () => void;
  onSelectBuiltInPreset: (presetId: BuiltInAudioPresetId) => void;
  onSelectCustomPreset: (preset: CustomAudioPreset) => void;
  onUpdatePresetParameter: (key: string, value: number) => void;
  onNudgeEqNode: (deltaX: number, deltaY: number) => void;
  onApplyEqStageNorm: (normX: number, normY: number) => void;
  onResetPresetParameters: () => void;
  onSetEffectIntensityPercent: (percent: number) => void;
  onToggleEffectBypass: () => void;
  onCreateCustomPreset: (name: string) => Promise<void>;
  onUpdateCustomPreset: (id: string, name: string) => Promise<void>;
  onDeleteCustomPreset: (preset: CustomAudioPreset) => Promise<void>;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

export function FullscreenPlayer({
  open,
  onClose,
  sheetTab,
  onChangeSheetTab,
  onOpenSignalPath,
  currentItem,
  nextItem,
  queue,
  isPlaying,
  positionSec,
  durationSec,
  volumePercent,
  isMuted,
  streamFormat,
  artworkTint,
  coverPalette,
  isCurrentStarred,
  crossfadeSeconds,
  sleepTimerMode,
  sleepTimerRemainingSec,
  trackLyrics,
  isLoadingLyrics,
  activeLyricIndex,
  activeLyricLineRef,
  activePreset,
  activeCustomPresetId,
  customPresets,
  effectIntensityPercent,
  isEffectBypassed,
  resolvedEffectSpec,
  platformCaps,
  sampleSpectrumBars,
  sampleWaveformData,
  onToggleFavoriteTrack,
  onTogglePlayPause,
  onNextTrack,
  onPrevTrack,
  onToggleShuffle,
  onCycleRepeat,
  onSeekToSeconds,
  onSetVolumePercent,
  onToggleMute,
  onRefreshLyrics,
  onSelectQueueIndex,
  onMoveQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onSelectBuiltInPreset,
  onSelectCustomPreset,
  onUpdatePresetParameter,
  onNudgeEqNode,
  onApplyEqStageNorm,
  onResetPresetParameters,
  onSetEffectIntensityPercent,
  onToggleEffectBypass,
  onCreateCustomPreset,
  onUpdateCustomPreset,
  onDeleteCustomPreset,
}: FullscreenPlayerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [stageViewMode, setStageViewMode] =
    useState<ArtworkStageViewMode>('cover');
  const [draftSeekSec, setDraftSeekSec] = useState<number | null>(null);
  const draggingSeekRef = useRef(false);
  const displayedPosSec = draftSeekSec ?? positionSec;
  const remainingSec = Math.max(0, durationSec - displayedPosSec);

  const commitSeek = useCallback(
    (overrideValue?: number) => {
      const target = overrideValue ?? draftSeekSec;
      draggingSeekRef.current = false;
      setDraftSeekSec(null);
      if (target !== null) {
        onSeekToSeconds(target);
      }
    },
    [draftSeekSec, onSeekToSeconds],
  );

  // Focus Trap, Escape Handling & Focus Restoration
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusTimer = window.setTimeout(() => {
      const panel = dialogRef.current;
      if (!panel) return;
      const focusable = getFocusableElements(panel);
      if (focusable[0]) {
        focusable[0].focus();
      } else {
        panel.focus();
      }
    }, 0);

    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      const hasOverlayModal = Array.from(
        document.querySelectorAll('[aria-modal="true"]'),
      ).some((el) => el !== dialogRef.current);
      if (hasOverlayModal) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = getFocusableElements(dialogRef.current);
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
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  const stage = resolveFullscreenStageLayout(sheetTab);
  const isHiResPlaying =
    isPlaying && streamFormat === 'raw' && isTrackHiRes(currentItem.track);
  const activeEffectBadge =
    activePreset.presetId !== 'off'
      ? isEffectBypassed
        ? 'Aus'
        : getLocalizedAudioPresetMeta(activePreset.presetId).shortLabel
      : undefined;
  const activeCustomName = activeCustomPresetId
    ? (customPresets.find((c) => c.id === activeCustomPresetId)?.name ?? null)
    : null;
  const sleepActive = sleepTimerMode !== 'off';
  const coverSrc512 = currentItem.track.coverArtPath
    ? sonoraApi.getCoverUrl(currentItem.track.id, '512')
    : null;
  const dynamicMeshStyle: CSSProperties | undefined = coverPalette?.fromCanvas
    ? ({
        '--sn-mesh-1': coverPalette.mesh1Hex,
        '--sn-mesh-2': coverPalette.mesh2Hex,
        '--sn-mesh-3': coverPalette.mesh3Hex,
        '--sn-art-tint': `color-mix(in srgb, ${coverPalette.accentHex} 20%, transparent)`,
        '--sn-art-border': `color-mix(in srgb, ${coverPalette.accentHex} 38%, transparent)`,
      } as CSSProperties)
    : undefined;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${currentItem.track.title} — Wiedergabe`}
      tabIndex={-1}
      data-art-tint={artworkTint}
      style={dynamicMeshStyle}
      className="sn-fullscreen-enter sn-fullscreen-shell fixed inset-0 z-[70] flex flex-col overflow-hidden focus:outline-none"
    >
      {/* Zero-Filter GPU-Light Dynamic Mesh Ambient Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden z-0"
      >
        <div
          className="sn-orb-float absolute -top-24 -left-16 w-[44rem] h-[44rem] opacity-25"
          style={{
            background:
              'radial-gradient(circle, var(--sn-mesh-1) 0%, transparent 65%)',
          }}
        />
        <div
          className="sn-orb-float-slow absolute -bottom-28 -right-16 w-[42rem] h-[42rem] opacity-22"
          style={{
            background:
              'radial-gradient(circle, var(--sn-mesh-2) 0%, transparent 66%)',
          }}
        />
        <div
          className="sn-orb-float absolute top-1/3 left-1/3 w-[32rem] h-[32rem] opacity-15"
          style={{
            background:
              'radial-gradient(circle, var(--sn-mesh-3) 0%, transparent 68%)',
          }}
        />
      </div>

      {/* Unified Glass Top Header with Single Navigation Control */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-10 py-2.5 sm:h-16 shrink-0 border-b border-[var(--sn-border-subtle)]">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Vollbild minimieren"
            onClick={onClose}
            className="sn-topbar-dock inline-flex items-center gap-2 px-3.5 py-2 rounded-full hover:bg-white/[0.12] active:scale-95 text-xs font-semibold text-[var(--sn-text-primary)] transition-all cursor-pointer"
          >
            <ChevronDownIcon className="w-4 h-4 text-[var(--sn-text-muted)]" />
            <span>Minimieren</span>
          </button>

          <button
            type="button"
            onClick={onOpenSignalPath}
            aria-label="Signalpfad, Qualität und Schlaf-Timer öffnen"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-semibold tracking-wide transition-all cursor-pointer ${
              isHiResPlaying
                ? 'sn-hires-active sn-hires-badge--active'
                : 'sn-topbar-dock text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            <WaveIcon
              className={`w-3.5 h-3.5 ${isHiResPlaying ? 'sn-hires-wave' : 'text-brand'}`}
            />
            <span className="hidden md:inline">
              {streamFormat === 'raw'
                ? `Lossless · ${currentItem.track.codec.toUpperCase()} ${
                    currentItem.track.sampleRateHz
                      ? `${String(Math.round(currentItem.track.sampleRateHz / 100) / 10)} kHz`
                      : '24-Bit'
                  }`
                : streamFormat === 'opus'
                  ? 'Studio Opus · 512 kbps'
                  : `${streamFormat.toUpperCase()} · 320 kbps`}
            </span>
            <span className="md:hidden">
              {streamFormat === 'raw' ? 'Lossless' : streamFormat.toUpperCase()}
            </span>
            {sleepActive ? (
              <span className="inline-flex items-center gap-1 pl-1.5 border-l border-current/25 sn-tabular text-brand">
                <MoonIcon className="w-3 h-3" />
                {sleepTimerRemainingSec !== null
                  ? formatDurationSeconds(sleepTimerRemainingSec)
                  : 'Ende'}
              </span>
            ) : null}
          </button>
        </div>

        <Tabs
          ariaLabel="Vollbild-Ansicht"
          activeId={sheetTab}
          onChange={(id) => {
            onChangeSheetTab(id as FullscreenStageTab);
          }}
          items={[
            { id: 'now-playing', label: 'Cover' },
            {
              id: 'lyrics',
              label: 'Lyrics',
              badge:
                trackLyrics && trackLyrics.source !== 'none'
                  ? trackLyrics.isSynced
                    ? 'Live'
                    : 'Text'
                  : undefined,
            },
            {
              id: 'queue',
              label: 'Als Nächstes',
              badge: String(queue.items.length),
            },
            {
              id: 'effects',
              label: 'Klang & EQ',
              badge: activeEffectBadge,
            },
          ]}
        />
      </header>

      {/* Compact Mobile Transport Bar when side panel is active on <lg screens */}
      {stage.hasSidePanel ? (
        <div className="relative z-10 flex lg:hidden items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--sn-border-subtle)] bg-[var(--sn-bg-glass)]">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Cover
              title={currentItem.track.title}
              subtitle={currentItem.artistCredit ?? 'Sonora Studio'}
              src={
                currentItem.track.coverArtPath
                  ? sonoraApi.getCoverUrl(currentItem.track.id, '128')
                  : null
              }
              tint={artworkTint}
              size="sm"
              className="w-10 h-10 rounded-lg shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[var(--sn-text-primary)] truncate">
                {currentItem.track.title}
              </p>
              <p className="text-[11px] text-[var(--sn-text-muted)] truncate">
                {currentItem.artistCredit ?? 'Künstler'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <IconButton label="Vorheriger Titel" onClick={onPrevTrack}>
              <SkipBackIcon className="w-5 h-5" />
            </IconButton>
            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
              onClick={onTogglePlayPause}
              className="min-h-11 min-w-11 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] flex items-center justify-center shadow cursor-pointer"
            >
              {isPlaying ? (
                <PauseIcon className="w-4 h-4" />
              ) : (
                <PlayIcon className="w-4 h-4 ml-0.5" />
              )}
            </button>
            <IconButton label="Nächster Titel" onClick={onNextTrack}>
              <SkipForwardIcon className="w-5 h-5" />
            </IconButton>
          </div>
        </div>
      ) : null}

      {/* Main Split-Stage Viewport */}
      <div className="relative z-10 flex-1 overflow-y-auto px-5 sm:px-10 py-6 sm:py-8">
        <div
          className={`mx-auto w-full max-w-6xl min-h-[calc(100dvh-8.5rem)] items-center ${
            stage.hasSidePanel
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12'
              : 'flex flex-col justify-center max-w-xl'
          }`}
        >
          {/* LEFT STAGE: Artwork & Main Transport */}
          <div
            className={`${
              stage.hasSidePanel
                ? 'hidden lg:flex lg:col-span-5'
                : 'flex w-full'
            } flex-col justify-center space-y-5`}
          >
            {/* Switchable Artwork / Vinyl Turntable / Live Spectrum Stage */}
            <div className="flex flex-col items-center justify-center gap-3">
              <div
                className={`relative ${
                  stage.hasSidePanel
                    ? 'w-64 h-64 xl:w-80 xl:h-80'
                    : 'w-64 h-64 sm:w-80 sm:h-80 lg:w-96 lg:h-96'
                } rounded-[28px] overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.48)] ring-1 ring-[var(--sn-border-strong)] transition-all duration-500 ease-out ${
                  stageViewMode === 'cover' && !isPlaying
                    ? 'scale-[0.94] opacity-85'
                    : 'scale-100'
                }`}
              >
                {stageViewMode === 'cover' ? (
                  <Cover
                    title={currentItem.track.title}
                    subtitle={currentItem.artistCredit ?? 'Sonora Studio'}
                    src={coverSrc512}
                    tint={artworkTint}
                    size="fill"
                    className="border-0 rounded-none"
                  />
                ) : stageViewMode === 'turntable' ? (
                  <VinylTurntableStage
                    title={currentItem.track.title}
                    subtitle={currentItem.artistCredit ?? 'Sonora Studio'}
                    coverSrc={coverSrc512}
                    tint={artworkTint}
                    isPlaying={isPlaying}
                    accentHex={coverPalette?.accentHex}
                  />
                ) : (
                  <SpectrumCanvas
                    isPlaying={isPlaying}
                    title={currentItem.track.title}
                    sampleSpectrumBars={sampleSpectrumBars}
                    sampleWaveformData={sampleWaveformData}
                    accentHex={coverPalette?.mesh1Hex}
                    secondaryHex={coverPalette?.mesh2Hex}
                  />
                )}
              </div>

              <Tabs
                ariaLabel="Bühnendarstellung"
                activeId={stageViewMode}
                onChange={(id) => {
                  setStageViewMode(id as ArtworkStageViewMode);
                }}
                items={[
                  { id: 'cover', label: 'Cover' },
                  { id: 'turntable', label: 'Plattenspieler' },
                  { id: 'spectrum', label: 'Live-Spektrum' },
                ]}
              />
            </div>

            {/* Track Identity & Favorite */}
            <div className="flex items-start justify-between gap-4 pt-1">
              <div className="min-w-0 flex-1">
                <h2 className="text-2xl sm:text-3xl font-bold text-[var(--sn-text-primary)] tracking-tight truncate">
                  {currentItem.track.title}
                </h2>
                <p className="text-base sm:text-lg font-medium text-[var(--sn-text-secondary)] truncate mt-0.5">
                  {currentItem.artistCredit ?? 'Künstler'}
                  {currentItem.albumTitle ? ` — ${currentItem.albumTitle}` : ''}
                </p>
              </div>

              <button
                type="button"
                aria-label={
                  isCurrentStarred
                    ? 'Aus Favoriten entfernen'
                    : 'Zu Favoriten hinzufügen'
                }
                aria-pressed={isCurrentStarred}
                onClick={() => {
                  onToggleFavoriteTrack(currentItem.track.id);
                }}
                className={`min-h-11 min-w-11 p-2.5 rounded-full transition shrink-0 flex items-center justify-center cursor-pointer ${
                  isCurrentStarred
                    ? 'bg-brand text-[var(--sn-accent-contrast)] shadow-lg shadow-brand/30'
                    : 'sn-topbar-dock text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)]'
                }`}
              >
                <HeartIcon filled={isCurrentStarred} className="w-5 h-5" />
              </button>
            </div>

            {/* Scrubber with Drag Lock + Interactive Signal Pill */}
            <div className="space-y-1.5">
              <input
                type="range"
                aria-label="Wiedergabeposition"
                aria-valuetext={`${formatDurationAccessible(displayedPosSec)} von ${formatDurationAccessible(durationSec)}`}
                min={0}
                max={Math.max(1, durationSec)}
                step={1}
                value={clampSliderValue(
                  displayedPosSec,
                  0,
                  Math.max(1, durationSec),
                )}
                onPointerDown={() => {
                  draggingSeekRef.current = true;
                  setDraftSeekSec(positionSec);
                }}
                onChange={(e) => {
                  const nextVal = Number(e.target.value);
                  if (draggingSeekRef.current) {
                    setDraftSeekSec(nextVal);
                  } else {
                    onSeekToSeconds(nextVal);
                  }
                }}
                onPointerUp={(e) => {
                  if (draggingSeekRef.current) {
                    commitSeek(Number(e.currentTarget.value));
                  }
                }}
                onPointerCancel={() => {
                  draggingSeekRef.current = false;
                  setDraftSeekSec(null);
                }}
                onBlur={() => {
                  if (draggingSeekRef.current) {
                    commitSeek();
                  }
                }}
                className="sn-slider"
              />
              <div className="flex items-center justify-between text-[11px] font-medium sn-tabular text-[var(--sn-text-muted)]">
                <span>{formatDurationSeconds(displayedPosSec)}</span>
                <button
                  type="button"
                  onClick={onOpenSignalPath}
                  aria-label="Signalpfad und Audio-DNA öffnen"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] text-[10px] font-semibold uppercase tracking-wider text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] transition cursor-pointer"
                >
                  <span>
                    {currentItem.track.codec.toUpperCase()}
                    {currentItem.track.sampleRateHz
                      ? ` · ${String(Math.round(currentItem.track.sampleRateHz / 100) / 10)} kHz`
                      : ''}
                    {activePreset.presetId !== 'off' && !isEffectBypassed
                      ? ` · ${activeCustomName ?? getLocalizedAudioPresetMeta(activePreset.presetId).shortLabel}`
                      : ''}
                  </span>
                </button>
                <span>−{formatDurationSeconds(remainingSec)}</span>
              </div>
            </div>

            {/* 5-Button Transport Row */}
            <div className="flex items-center justify-between px-2">
              <IconButton
                label="Zufallswiedergabe umschalten"
                active={queue.shuffle}
                onClick={onToggleShuffle}
              >
                <ShuffleIcon className="w-5 h-5" />
              </IconButton>

              <IconButton label="Vorheriger Titel" onClick={onPrevTrack}>
                <SkipBackIcon className="w-8 h-8" />
              </IconButton>

              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
                onClick={onTogglePlayPause}
                className="w-16 h-16 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:scale-105 active:scale-95 transition flex items-center justify-center shadow-2xl cursor-pointer"
              >
                {isPlaying ? (
                  <PauseIcon className="w-7 h-7" />
                ) : (
                  <PlayIcon className="w-7 h-7 ml-0.5" />
                )}
              </button>

              <IconButton label="Nächster Titel" onClick={onNextTrack}>
                <SkipForwardIcon className="w-8 h-8" />
              </IconButton>

              <div className="relative">
                <IconButton
                  label="Wiederholungsmodus wechseln"
                  active={queue.repeat !== 'off'}
                  onClick={onCycleRepeat}
                >
                  <RepeatIcon className="w-5 h-5" />
                </IconButton>
                {queue.repeat === 'one' ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-brand text-[var(--sn-accent-contrast)] text-[9px] font-bold flex items-center justify-center"
                  >
                    1
                  </span>
                ) : null}
              </div>
            </div>

            {/* Sleek Volume Bar */}
            <div className="flex items-center gap-3">
              <IconButton
                label={isMuted ? 'Ton einschalten' : 'Stummschalten'}
                active={isMuted}
                onClick={onToggleMute}
              >
                {isMuted || volumePercent === 0 ? (
                  <VolumeMutedIcon className="w-4 h-4" />
                ) : (
                  <VolumeOnIcon className="w-4 h-4" />
                )}
              </IconButton>
              <input
                type="range"
                aria-label="Lautstärke"
                min={0}
                max={100}
                step={1}
                value={isMuted ? 0 : volumePercent}
                onChange={(e) => {
                  onSetVolumePercent(Number(e.target.value));
                }}
                className="sn-slider flex-1"
              />
              <span className="text-xs font-medium sn-tabular text-[var(--sn-text-muted)] w-9 text-right">
                {isMuted ? '0%' : `${String(volumePercent)}%`}
              </span>
            </div>
          </div>

          {/* RIGHT STAGE: Contextual Side Panel */}
          {stage.hasSidePanel ? (
            <div
              key={stage.activePanel}
              className={`sn-page-enter lg:col-span-7 ${
                stage.activePanel === 'lyrics'
                  ? 'relative flex flex-col max-h-[calc(100dvh-8.5rem)]'
                  : 'sn-fullscreen-panel p-5 sm:p-7 max-h-[calc(100dvh-8.5rem)] overflow-y-auto'
              }`}
            >
              {stage.activePanel === 'lyrics' ? (
                <LyricsPanel
                  trackId={currentItem.track.id}
                  trackTitle={currentItem.track.title}
                  trackLyrics={trackLyrics}
                  isLoadingLyrics={isLoadingLyrics}
                  activeLyricIndex={activeLyricIndex}
                  activeLyricLineRef={activeLyricLineRef}
                  onRefreshLyrics={onRefreshLyrics}
                  onSeekToSeconds={onSeekToSeconds}
                />
              ) : stage.activePanel === 'queue' ? (
                <QueuePanel
                  queue={queue}
                  nextItem={nextItem}
                  crossfadeSeconds={crossfadeSeconds}
                  onSelectIndex={onSelectQueueIndex}
                  onMoveItem={onMoveQueueItem}
                  onRemoveItem={onRemoveQueueItem}
                  onClearQueue={onClearQueue}
                  onToggleShuffle={onToggleShuffle}
                  onCycleRepeat={onCycleRepeat}
                />
              ) : (
                <EffectsStudioPanel
                  trackId={currentItem.track.id}
                  isPlaying={isPlaying}
                  activePreset={activePreset}
                  activeCustomPresetId={activeCustomPresetId}
                  customPresets={customPresets}
                  effectIntensityPercent={effectIntensityPercent}
                  isEffectBypassed={isEffectBypassed}
                  resolvedEffectSpec={resolvedEffectSpec}
                  platformCaps={platformCaps}
                  sampleSpectrumBars={sampleSpectrumBars}
                  onSelectBuiltInPreset={onSelectBuiltInPreset}
                  onSelectCustomPreset={onSelectCustomPreset}
                  onUpdatePresetParameter={onUpdatePresetParameter}
                  onNudgeEqNode={onNudgeEqNode}
                  onApplyEqStageNorm={onApplyEqStageNorm}
                  onResetPresetParameters={onResetPresetParameters}
                  onSetEffectIntensityPercent={onSetEffectIntensityPercent}
                  onToggleEffectBypass={onToggleEffectBypass}
                  onCreateCustomPreset={onCreateCustomPreset}
                  onUpdateCustomPreset={onUpdateCustomPreset}
                  onDeleteCustomPreset={onDeleteCustomPreset}
                />
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
