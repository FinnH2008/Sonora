import {
  type AudioEffectPresetDefinition,
  type BuiltInAudioPresetId,
  type CustomAudioPreset,
  type TenBandEqState,
  type TrackLyrics,
} from '@sonora/core';
import {
  AnimatePresence,
  motion,
  type MotionStyle,
  useReducedMotion,
} from 'motion/react';
import {
  type CSSProperties,
  type RefObject,
  type TouchEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { sonoraApi } from '../../client.js';
import { PlayPauseIcon } from '../../components/MotionPrimitives.js';
import {
  clampElasticOffset,
  resolveSwipeAxis,
  shouldTriggerSwipe,
  type SwipeAxis,
  triggerHapticFeedback,
} from '../../utils/gestures.js';
import { HardwareThemedCastButton } from '../remote/UpnpCastDrawer.js';
import {
  ChevronDownIcon,
  DiscIcon,
  HeartIcon,
  MoonIcon,
  MusicNoteIcon,
  QueueListIcon,
  RepeatIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
  WaveIcon,
} from '../../components/StudioIcons.js';
import {
  Cover,
  IconButton,
  isTrackHiRes,
} from '../../design-system/components.js';
import {
  type ArtworkTintPreset,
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
import { loadUiPrefs } from '../../prefs.js';
import { resolveAdaptiveDeviceTheme } from '../remote/remoteThemes.js';
import { useUpnpCast } from '../remote/UpnpCastContext.js';
import type { ExtractedCoverPalette } from './cover-colors.js';
import { EffectsStudioPanel } from './EffectsStudioPanel.js';
import { HardwareBrandPlayerStage } from './HardwareBrandPlayerStage.js';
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
import { WaveformSeekbar } from './WaveformSeekbar.js';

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
  lyricsOffsetMs?: number | undefined;
  onAdjustLyricsOffset?: ((deltaMs: number | 'reset') => void) | undefined;
  activePreset: AudioEffectPresetDefinition;
  activeCustomPresetId: string | null;
  customPresets: readonly CustomAudioPreset[];
  effectIntensityPercent: number;
  isEffectBypassed: boolean;
  resolvedEffectSpec: ResolvedAudioGraphSpec;
  platformCaps: PlatformAudioCapabilities;
  sampleSpectrumBars: (barCount?: number) => Float32Array;
  sampleWaveformData: (pointCount?: number) => Float32Array;
  tenBandEq?: TenBandEqState | undefined;
  onSetTenBandEq?:
    | ((
        next: TenBandEqState | ((prev: TenBandEqState) => TenBandEqState),
      ) => void)
    | undefined;
  onApplyTenBandEqPreset?: ((presetId: string) => void) | undefined;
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
  lyricsOffsetMs = 0,
  onAdjustLyricsOffset,
  activePreset,
  activeCustomPresetId,
  customPresets,
  effectIntensityPercent,
  isEffectBypassed,
  resolvedEffectSpec,
  platformCaps,
  sampleSpectrumBars,
  sampleWaveformData,
  tenBandEq,
  onSetTenBandEq,
  onApplyTenBandEqPreset,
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
  const remainingSec = Math.max(0, durationSec - positionSec);

  // Focus Trap, Escape Handling & Focus Restoration
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusTimer = window.setTimeout(() => {
      dialogRef.current?.focus();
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

  const upnpCast = useUpnpCast();
  const [adaptiveDeviceUi, setAdaptiveDeviceUi] = useState(
    () => loadUiPrefs().adaptiveDeviceUi,
  );
  const [deviceThemePref, setDeviceThemePref] = useState(
    () => loadUiPrefs().deviceTheme,
  );
  useEffect(() => {
    const sync = () => {
      const next = loadUiPrefs();
      setAdaptiveDeviceUi(next.adaptiveDeviceUi);
      setDeviceThemePref(next.deviceTheme);
    };
    window.addEventListener('sonora:ui-prefs-changed', sync);
    return () => {
      window.removeEventListener('sonora:ui-prefs-changed', sync);
    };
  }, []);

  const prefersReducedMotion = useReducedMotion();
  const [trackDirection, setTrackDirection] = useState<1 | -1>(1);
  const [sheetPullY, setSheetPullY] = useState(0);
  const [coverSwipeX, setCoverSwipeX] = useState(0);
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const lastCoverTapRef = useRef(0);
  const heartBurstTimerRef = useRef<number | null>(null);
  const sheetSwipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: SwipeAxis | null;
    dy: number;
  } | null>(null);
  const coverSwipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: SwipeAxis | null;
    dx: number;
    dy: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (heartBurstTimerRef.current !== null) {
        window.clearTimeout(heartBurstTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const handlePrevTrack = () => {
    setTrackDirection(-1);
    onPrevTrack();
  };
  const handleNextTrack = () => {
    setTrackDirection(1);
    onNextTrack();
  };

  const stage = resolveFullscreenStageLayout(sheetTab);
  const isHiResPlaying =
    isPlaying && streamFormat === 'raw' && isTrackHiRes(currentItem.track);
  const activeEffectBadge =
    activePreset.presetId !== 'off'
      ? isEffectBypassed
        ? 'Aus'
        : getLocalizedAudioPresetMeta(activePreset.presetId).shortLabel
      : tenBandEq?.enabled
        ? 'EQ'
        : undefined;
  const sleepActive = sleepTimerMode !== 'off';
  const coverSrc512 = currentItem.track.coverArtPath
    ? sonoraApi.getCoverUrl(currentItem.track.id, '512')
    : null;

  const brandTheme = resolveAdaptiveDeviceTheme(
    upnpCast.activeRenderer?.profile,
    adaptiveDeviceUi,
    deviceThemePref,
  );
  const isUpnpActivelyCasting = Boolean(
    upnpCast.activeRenderer &&
    (upnpCast.status?.transportState === 'PLAYING' ||
      upnpCast.status?.transportState === 'PAUSED_PLAYBACK' ||
      upnpCast.status?.transportState === 'TRANSITIONING'),
  );

  const beatDurationSec = '0.526';

  const dynamicMeshStyle: MotionStyle = {
    ...(coverPalette?.fromCanvas
      ? {
          '--sn-mesh-1': coverPalette.mesh1Hex,
          '--sn-mesh-2': coverPalette.mesh2Hex,
          '--sn-mesh-3': coverPalette.mesh3Hex,
          '--sn-art-tint': `color-mix(in srgb, ${coverPalette.accentHex} 20%, transparent)`,
          '--sn-art-border': `color-mix(in srgb, ${coverPalette.accentHex} 38%, transparent)`,
        }
      : {}),
    '--sn-beat-dur': `${beatDurationSec}s`,
  } as MotionStyle;

  const nextStageViewMode: ArtworkStageViewMode =
    stageViewMode === 'cover'
      ? 'turntable'
      : stageViewMode === 'turntable'
        ? 'spectrum'
        : 'cover';
  const stageViewLabel =
    stageViewMode === 'cover'
      ? 'Cover'
      : stageViewMode === 'turntable'
        ? 'Plattenspieler'
        : 'Spektrum';
  const togglePanelTab = (panel: 'lyrics' | 'queue' | 'effects') => {
    onChangeSheetTab(sheetTab === panel ? 'now-playing' : panel);
  };
  const showVolumeControl = !platformCaps.backgroundAudioContextRisk;

  const handleSheetTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'input[type="range"], [role="slider"], [role="application"], [data-no-sheet-swipe="true"], [data-cover-swipe-zone="true"], .sn-lyrics-viewport',
      )
    ) {
      return;
    }
    const scrollableParent = target?.closest<HTMLElement>('.overflow-y-auto');
    if (scrollableParent && scrollableParent.scrollTop > 4) {
      return;
    }
    sheetSwipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      dy: 0,
    };
  };

  const handleSheetTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const state = sheetSwipeRef.current;
    const touch = e.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (!state.axis) {
      const nextAxis = resolveSwipeAxis(dx, dy, 12);
      if (!nextAxis) return;
      state.axis = nextAxis;
    }
    if (state.axis !== 'vertical' || dy <= 0) {
      return;
    }
    const clampedY = clampElasticOffset(dy, 220, 0.78);
    state.dy = clampedY;
    setSheetPullY(clampedY);
  };

  const handleSheetTouchEnd = () => {
    const state = sheetSwipeRef.current;
    sheetSwipeRef.current = null;
    setSheetPullY(0);
    if (!state || state.axis !== 'vertical' || state.dy <= 0) return;
    if (shouldTriggerSwipe(state.dy, Date.now() - state.startTime, 92, 0.55)) {
      triggerHapticFeedback(10);
      onClose();
    }
  };

  const handleSheetTouchCancel = () => {
    sheetSwipeRef.current = null;
    setSheetPullY(0);
  };

  const handleCoverTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    coverSwipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      dx: 0,
      dy: 0,
    };
  };

  const handleCoverTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const state = coverSwipeRef.current;
    const touch = e.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (!state.axis) {
      const nextAxis = resolveSwipeAxis(dx, dy, 10);
      if (!nextAxis) return;
      state.axis = nextAxis;
    }
    if (state.axis === 'horizontal') {
      const clampedX = clampElasticOffset(dx, 96, 0.8);
      state.dx = clampedX;
      state.dy = 0;
      setCoverSwipeX(clampedX);
    } else {
      state.dx = 0;
      state.dy = dy;
      if (dy > 0) {
        setSheetPullY(clampElasticOffset(dy, 220, 0.78));
      }
    }
  };

  const handleCoverTouchEnd = () => {
    const state = coverSwipeRef.current;
    coverSwipeRef.current = null;
    setCoverSwipeX(0);
    setSheetPullY(0);
    if (!state) return;
    const elapsed = Date.now() - state.startTime;
    if (!state.axis) {
      // Quick double-tap on cover toggles favorite with heart burst feedback
      const now = Date.now();
      if (now - lastCoverTapRef.current <= 300) {
        lastCoverTapRef.current = 0;
        triggerHapticFeedback(14);
        onToggleFavoriteTrack(currentItem.track.id);
        setShowHeartBurst(true);
        if (heartBurstTimerRef.current !== null) {
          window.clearTimeout(heartBurstTimerRef.current);
        }
        heartBurstTimerRef.current = window.setTimeout(() => {
          setShowHeartBurst(false);
        }, 550);
      } else {
        lastCoverTapRef.current = now;
      }
      return;
    }
    if (state.axis === 'horizontal') {
      if (shouldTriggerSwipe(state.dx, elapsed, 48)) {
        triggerHapticFeedback(12);
        if (state.dx < 0) {
          handleNextTrack();
        } else {
          handlePrevTrack();
        }
      }
    } else if (state.axis === 'vertical') {
      if (state.dy > 0 && shouldTriggerSwipe(state.dy, elapsed, 92, 0.55)) {
        triggerHapticFeedback(10);
        onClose();
      } else if (
        state.dy < 0 &&
        !stage.hasSidePanel &&
        shouldTriggerSwipe(state.dy, elapsed, 56, 0.5)
      ) {
        triggerHapticFeedback(10);
        onChangeSheetTab('queue');
      }
    }
  };

  const handleCoverTouchCancel = () => {
    coverSwipeRef.current = null;
    setCoverSwipeX(0);
    setSheetPullY(0);
  };

  return (
    <motion.div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${currentItem.track.title} — Wiedergabe`}
      tabIndex={-1}
      data-art-tint={artworkTint}
      data-device-theme={brandTheme}
      onTouchStart={handleSheetTouchStart}
      onTouchMove={handleSheetTouchMove}
      onTouchEnd={handleSheetTouchEnd}
      onTouchCancel={handleSheetTouchCancel}
      style={dynamicMeshStyle}
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: '8%', scale: 0.96, borderRadius: 32 }
      }
      animate={
        prefersReducedMotion
          ? { opacity: 1 }
          : sheetPullY > 0
            ? {
                opacity: Math.max(0.6, 1 - sheetPullY / 420),
                y: sheetPullY,
                scale: Math.max(0.94, 1 - sheetPullY / 2400),
                borderRadius: 24,
              }
            : { opacity: 1, y: 0, scale: 1, borderRadius: 0 }
      }
      exit={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: '10%', scale: 0.95, borderRadius: 32 }
      }
      transition={
        sheetPullY > 0
          ? { duration: 0 }
          : prefersReducedMotion
            ? { duration: 0.15 }
            : { type: 'spring', stiffness: 320, damping: 32, mass: 0.85 }
      }
      className="sn-fullscreen-shell fixed inset-0 z-[70] flex flex-col overflow-hidden focus:outline-none"
    >
      {/* Cover-Adaptive Beat-Pulsing 3-Orb Ambient Mesh Backdrop */}
      <div
        aria-hidden="true"
        className={`sn-beat-bg ${isPlaying ? 'is-playing' : ''} pointer-events-none absolute inset-0 overflow-hidden z-0`}
      >
        {coverSrc512 ? (
          <img
            src={coverSrc512}
            alt=""
            className="absolute inset-0 h-full w-full scale-125 object-cover blur-3xl opacity-30 saturate-150 transition-opacity duration-700"
          />
        ) : null}
        <div
          className="sn-beat-orb sn-beat-orb-1 -top-24 -left-20 w-[34rem] h-[34rem]"
          style={{
            background:
              'radial-gradient(circle, var(--sn-mesh-1) 0%, transparent 70%)',
          }}
        />
        <div
          className="sn-beat-orb sn-beat-orb-2 -bottom-24 -right-20 w-[34rem] h-[34rem]"
          style={{
            background:
              'radial-gradient(circle, var(--sn-mesh-2) 0%, transparent 70%)',
          }}
        />
        <div
          className="sn-beat-orb sn-beat-orb-3 top-1/3 left-1/4 w-[24rem] h-[24rem]"
          style={{
            background:
              'radial-gradient(circle, var(--sn-mesh-3) 0%, transparent 74%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, color-mix(in srgb, var(--sn-bg-canvas) 54%, transparent) 0%, color-mix(in srgb, var(--sn-bg-canvas) 76%, transparent) 58%, color-mix(in srgb, var(--sn-bg-canvas) 94%, transparent) 100%)',
          }}
        />
      </div>

      {/* Minimal, Calm Top Bar */}
      <header className="relative z-10 flex flex-col gap-1.5 px-4 sm:px-8 pt-2 pb-2 sm:py-3 shrink-0">
        <div
          aria-hidden="true"
          className="sm:hidden mx-auto w-9 h-1 rounded-full bg-[var(--sn-border-strong)]"
        />
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            aria-label="Vollbild minimieren"
            onClick={onClose}
            className="sn-surface-interactive inline-flex items-center justify-center sm:gap-1.5 min-h-10 min-w-10 sm:px-3.5 sm:py-2 rounded-full hover:bg-[var(--sn-bg-interactive)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 active:scale-95 text-xs font-semibold text-[var(--sn-text-primary)] transition-all cursor-pointer shrink-0"
          >
            <ChevronDownIcon className="w-5 h-5 text-[var(--sn-text-primary)]" />
            <span className="hidden sm:inline">Minimieren</span>
          </button>

          <div className="min-w-0 flex-1 text-center px-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--sn-text-muted)]">
              Aktuelle Wiedergabe
            </p>
            <p className="text-xs font-medium text-[var(--sn-text-secondary)] truncate">
              {currentItem.albumTitle ??
                currentItem.artistCredit ??
                'Unbekannter Künstler'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <HardwareThemedCastButton
              compact
              target={{
                kind: 'track',
                trackId: currentItem.track.id,
                label: currentItem.track.title,
              }}
            />
            <button
              type="button"
              onClick={onOpenSignalPath}
              aria-label="Signalpfad, Qualität und Schlaf-Timer öffnen"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-semibold tracking-wide transition-all cursor-pointer shrink-0 ${
                isHiResPlaying
                  ? 'sn-hires-active sn-hires-badge--active'
                  : 'sn-surface-interactive text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)]'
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
                {streamFormat === 'raw'
                  ? 'Lossless'
                  : streamFormat.toUpperCase()}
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
        </div>
      </header>

      {/* Compact Mobile Transport Bar when side panel is active on <lg screens */}
      {stage.hasSidePanel ? (
        <div className="relative z-10 flex lg:hidden items-center justify-between gap-3 px-4 py-2 border-y border-[var(--sn-border-subtle)] bg-[var(--sn-bg-glass)]">
          <button
            type="button"
            onClick={() => {
              onChangeSheetTab('now-playing');
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            aria-label="Zurück zur Cover-Ansicht"
          >
            <Cover
              title={currentItem.track.title}
              subtitle={currentItem.artistCredit ?? 'Unbekannter Künstler'}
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
                {currentItem.artistCredit ?? 'Unbekannter Künstler'}
              </p>
            </div>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <IconButton label="Vorheriger Titel" onClick={handlePrevTrack}>
              <SkipBackIcon className="w-5 h-5" />
            </IconButton>
            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
              onClick={onTogglePlayPause}
              className="min-h-10 min-w-10 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] flex items-center justify-center shadow cursor-pointer"
            >
              <PlayPauseIcon
                isPlaying={isPlaying}
                className="w-4 h-4"
                playOffsetClassName="ml-0.5"
              />
            </button>
            <IconButton label="Nächster Titel" onClick={handleNextTrack}>
              <SkipForwardIcon className="w-5 h-5" />
            </IconButton>
          </div>
        </div>
      ) : null}

      {/* Main Split-Stage Viewport */}
      <div className="relative z-10 flex-1 overflow-y-auto px-5 sm:px-10 py-2 sm:py-5 flex flex-col">
        {brandTheme !== 'sonora' && !stage.hasSidePanel ? (
          <HardwareBrandPlayerStage
            brand={brandTheme}
            title={
              isUpnpActivelyCasting && upnpCast.status?.currentTitle
                ? upnpCast.status.currentTitle
                : currentItem.track.title
            }
            subtitle={
              isUpnpActivelyCasting && upnpCast.status?.currentArtist
                ? upnpCast.status.currentAlbum
                  ? `${upnpCast.status.currentArtist} — ${upnpCast.status.currentAlbum}`
                  : upnpCast.status.currentArtist
                : currentItem.albumTitle
                  ? `${currentItem.artistCredit ?? 'Unbekannter Künstler'} — ${currentItem.albumTitle}`
                  : (currentItem.artistCredit ?? 'Unbekannter Künstler')
            }
            coverFallbackText={
              currentItem.artistCredit ?? 'Unbekannter Künstler'
            }
            coverUrl={
              isUpnpActivelyCasting && upnpCast.status?.currentArtUrl
                ? upnpCast.status.currentArtUrl
                : coverSrc512
            }
            isPlaying={
              isUpnpActivelyCasting
                ? upnpCast.status?.transportState === 'PLAYING'
                : isPlaying
            }
            isFavorite={isCurrentStarred}
            onToggleFavorite={() => onToggleFavoriteTrack(currentItem.track.id)}
            qualityLabel={
              streamFormat === 'raw' ? 'Lossless' : streamFormat.toUpperCase()
            }
            onOpenSignalPath={onOpenSignalPath}
            currentTimeSec={
              isUpnpActivelyCasting
                ? (upnpCast.status?.positionSec ?? 0)
                : positionSec
            }
            durationSec={
              isUpnpActivelyCasting
                ? upnpCast.status?.durationSec || durationSec
                : durationSec
            }
            onSeekSeconds={(sec) => {
              if (isUpnpActivelyCasting) {
                void upnpCast.sendCommand({
                  command: 'seek',
                  positionSec: Math.round(sec),
                });
              } else {
                onSeekToSeconds(sec);
              }
            }}
            volumePercent={
              isUpnpActivelyCasting
                ? (upnpCast.status?.volume ?? volumePercent)
                : volumePercent
            }
            isMuted={
              isUpnpActivelyCasting
                ? (upnpCast.status?.muted ?? isMuted)
                : isMuted
            }
            onSetVolumePercent={(pct) => {
              if (isUpnpActivelyCasting) {
                void upnpCast.sendCommand({
                  command: 'volume',
                  volume: pct,
                });
              } else {
                onSetVolumePercent(pct);
              }
            }}
            onToggleMute={() => {
              if (isUpnpActivelyCasting) {
                const nextMuted = !(upnpCast.status?.muted ?? isMuted);
                void upnpCast.sendCommand({
                  command: 'mute',
                  muted: nextMuted,
                });
              } else {
                onToggleMute();
              }
            }}
            onTogglePlay={() => {
              if (isUpnpActivelyCasting) {
                void upnpCast.sendCommand({
                  command:
                    upnpCast.status?.transportState === 'PLAYING'
                      ? 'pause'
                      : 'play',
                });
              } else {
                onTogglePlayPause();
              }
            }}
            onPrevious={() => {
              if (isUpnpActivelyCasting) {
                void upnpCast.sendCommand({ command: 'previous' });
              } else {
                handlePrevTrack();
              }
            }}
            onNext={() => {
              if (isUpnpActivelyCasting) {
                void upnpCast.sendCommand({ command: 'next' });
              } else {
                handleNextTrack();
              }
            }}
            onStop={() => {
              if (isUpnpActivelyCasting) {
                void upnpCast.sendCommand({ command: 'stop' });
              } else if (isPlaying) {
                onTogglePlayPause();
              }
            }}
          />
        ) : (
          <div
            className={`mx-auto w-full flex-1 flex ${
              stage.hasSidePanel
                ? 'max-w-6xl lg:grid lg:grid-cols-12 lg:gap-12 items-stretch lg:items-center'
                : 'max-w-[26rem] sm:max-w-[29rem] flex-col justify-center'
            }`}
          >
            {/* LEFT / CENTER STAGE: Artwork & Main Transport */}
            <div
              className={`${
                stage.hasSidePanel
                  ? 'hidden lg:flex lg:col-span-5'
                  : 'flex w-full'
              } flex-col justify-center space-y-4 sm:space-y-6`}
            >
              {/* Switchable Artwork / Vinyl Turntable / Live Spectrum Stage */}
              <div className="flex flex-col items-center justify-center">
                <div
                  data-cover-swipe-zone="true"
                  onTouchStart={handleCoverTouchStart}
                  onTouchMove={handleCoverTouchMove}
                  onTouchEnd={handleCoverTouchEnd}
                  onTouchCancel={handleCoverTouchCancel}
                  style={
                    coverSwipeX !== 0
                      ? {
                          transform: `translate3d(${String(coverSwipeX)}px, 0, 0) rotate(${String(coverSwipeX * 0.04)}deg)`,
                          transition: 'none',
                        }
                      : undefined
                  }
                  className={`relative group ${
                    stage.hasSidePanel
                      ? 'w-64 h-64 xl:w-80 xl:h-80'
                      : 'w-[min(68vw,17.25rem)] h-[min(68vw,17.25rem)] sm:w-80 sm:h-80 lg:w-[22rem] lg:h-[22rem]'
                  } rounded-[22px] sm:rounded-[26px] overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.52)] ring-1 ring-[var(--sn-border-strong)] transition-transform duration-500 ease-out ${
                    stageViewMode === 'cover' && !isPlaying
                      ? 'scale-[0.94]'
                      : 'scale-100'
                  }`}
                >
                  {showHeartBurst ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/20"
                    >
                      <span className="sn-heart-ring absolute w-24 h-24 rounded-full border-2 border-[var(--sn-accent)]" />
                      <HeartIcon
                        filled
                        className="sn-heart-burst relative w-16 h-16 text-brand drop-shadow-[0_8px_20px_rgba(0,0,0,0.45)]"
                      />
                    </div>
                  ) : null}

                  <AnimatePresence
                    mode="popLayout"
                    initial={false}
                    custom={trackDirection}
                  >
                    <motion.div
                      key={`${stageViewMode}-${currentItem.track.id}`}
                      custom={trackDirection}
                      variants={
                        prefersReducedMotion
                          ? {
                              enter: { opacity: 0 },
                              center: { opacity: 1 },
                              exit: { opacity: 0 },
                            }
                          : {
                              enter: (dir: number) => ({
                                opacity: 0,
                                x: dir * 56,
                                rotate: dir * 2.5,
                                scale: 0.94,
                              }),
                              center: { opacity: 1, x: 0, rotate: 0, scale: 1 },
                              exit: (dir: number) => ({
                                opacity: 0,
                                x: -dir * 56,
                                rotate: -dir * 2.5,
                                scale: 0.94,
                              }),
                            }
                      }
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.15 }
                          : {
                              type: 'spring',
                              stiffness: 340,
                              damping: 30,
                              mass: 0.85,
                            }
                      }
                      className="w-full h-full"
                    >
                      {stageViewMode === 'cover' ? (
                        <Cover
                          title={currentItem.track.title}
                          subtitle={
                            currentItem.artistCredit ?? 'Unbekannter Künstler'
                          }
                          src={coverSrc512}
                          tint={artworkTint}
                          size="fill"
                          className="border-0 rounded-none"
                        />
                      ) : stageViewMode === 'turntable' ? (
                        <VinylTurntableStage
                          title={currentItem.track.title}
                          subtitle={
                            currentItem.artistCredit ?? 'Unbekannter Künstler'
                          }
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
                    </motion.div>
                  </AnimatePresence>

                  <button
                    type="button"
                    onClick={() => {
                      setStageViewMode(nextStageViewMode);
                    }}
                    aria-label={`Bühnendarstellung wechseln (aktuell: ${stageViewLabel})`}
                    title={`Darstellung: ${stageViewLabel} — tippen zum Wechseln`}
                    className="absolute bottom-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 min-h-9 px-3 py-1.5 text-xs font-medium text-white/90 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)]"
                  >
                    <DiscIcon className="w-3.5 h-3.5 text-brand" />
                    <span>{stageViewLabel}</span>
                  </button>
                </div>
              </div>

              {/* Track Identity & Favorite */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 overflow-hidden">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={currentItem.track.id}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: 10 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: -8 }
                      }
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <h2 className="text-xl sm:text-2xl font-bold text-[var(--sn-text-primary)] tracking-tight truncate">
                        {currentItem.track.title}
                      </h2>
                      <p className="text-sm sm:text-base font-medium text-[var(--sn-text-secondary)] truncate mt-0.5">
                        {currentItem.artistCredit ?? 'Unbekannter Künstler'}
                      </p>
                    </motion.div>
                  </AnimatePresence>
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
                  className={`min-h-11 min-w-11 rounded-full transition shrink-0 flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] ${
                    isCurrentStarred
                      ? 'bg-brand text-[var(--sn-accent-contrast)] shadow-lg shadow-brand/30'
                      : 'sn-surface-interactive text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)]'
                  }`}
                >
                  <HeartIcon
                    filled={isCurrentStarred}
                    className={`w-5 h-5 ${isCurrentStarred ? 'sn-heart-pop' : ''}`}
                  />
                </button>
              </div>

              {/* Interactive 64-Bin Waveform Seekbar */}
              <div className="space-y-1.5">
                <WaveformSeekbar
                  positionSec={positionSec}
                  durationSec={durationSec}
                  waveformPeaks={currentItem.track.waveformPeaks}
                  onSeekToSeconds={onSeekToSeconds}
                />
                <div className="flex items-center justify-between text-[11px] font-medium sn-tabular text-[var(--sn-text-muted)]">
                  <span>{formatDurationSeconds(positionSec)}</span>
                  <span>−{formatDurationSeconds(remainingSec)}</span>
                </div>
              </div>

              {/* 5-Button Transport Row */}
              <div className="flex items-center justify-between px-1">
                <IconButton
                  label="Zufallswiedergabe umschalten"
                  active={queue.shuffle}
                  onClick={onToggleShuffle}
                >
                  <ShuffleIcon className="w-5 h-5" />
                </IconButton>

                <IconButton label="Vorheriger Titel" onClick={handlePrevTrack}>
                  <SkipBackIcon className="w-7 h-7 sm:w-8 sm:h-8" />
                </IconButton>

                <motion.button
                  type="button"
                  aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
                  onClick={onTogglePlayPause}
                  {...(prefersReducedMotion
                    ? {}
                    : {
                        whileHover: { scale: 1.06 },
                        whileTap: { scale: 0.91 },
                      })}
                  className="w-16 h-16 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] transition-colors flex items-center justify-center shadow-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)]"
                >
                  <PlayPauseIcon
                    isPlaying={isPlaying}
                    className="w-7 h-7"
                    playOffsetClassName="ml-0.5"
                  />
                </motion.button>

                <IconButton label="Nächster Titel" onClick={handleNextTrack}>
                  <SkipForwardIcon className="w-7 h-7 sm:w-8 sm:h-8" />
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

              {/* Sleek Volume Bar (hidden on iOS where hardware buttons control volume) */}
              {showVolumeControl ? (
                <div className="flex items-center gap-2.5 sm:gap-3 pt-1">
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
                    style={
                      {
                        '--sn-slider-pct': `${String(isMuted ? 0 : volumePercent)}%`,
                      } as CSSProperties
                    }
                    onChange={(e) => {
                      onSetVolumePercent(Number(e.target.value));
                    }}
                    className="sn-slider flex-1"
                  />
                  <span className="text-xs font-medium sn-tabular text-[var(--sn-text-muted)] w-9 text-right">
                    {isMuted ? '0%' : `${String(volumePercent)}%`}
                  </span>
                </div>
              ) : null}
            </div>

            {/* RIGHT STAGE: Contextual Side Panel */}
            <AnimatePresence mode="wait">
              {stage.hasSidePanel ? (
                <motion.div
                  key={stage.activePanel}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: 20, scale: 0.98 }
                  }
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: -12, scale: 0.98 }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.14 }
                      : {
                          type: 'spring',
                          stiffness: 360,
                          damping: 32,
                          mass: 0.8,
                        }
                  }
                  className={`w-full lg:col-span-7 ${
                    stage.activePanel === 'lyrics'
                      ? 'relative flex flex-col max-h-[calc(100dvh-10.5rem)]'
                      : 'sn-fullscreen-panel p-4 sm:p-6 max-h-[calc(100dvh-10.5rem)] overflow-y-auto'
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
                      lyricsOffsetMs={lyricsOffsetMs}
                      onAdjustLyricsOffset={onAdjustLyricsOffset}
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
                      tenBandEq={tenBandEq}
                      onSetTenBandEq={onSetTenBandEq}
                      onApplyTenBandEqPreset={onApplyTenBandEqPreset}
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
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Bottom Action Dock: Songtext · Warteschlange · Klang & EQ */}
      <footer
        className="relative z-10 shrink-0 px-3 sm:px-8 pt-2 sm:py-3 border-t border-[var(--sn-border-subtle)] bg-[color-mix(in_srgb,var(--sn-bg-canvas)_55%,transparent)] backdrop-blur-xl"
        style={{
          paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div className="mx-auto max-w-md grid grid-cols-3 gap-1.5 sm:gap-2">
          <button
            type="button"
            aria-pressed={sheetTab === 'lyrics'}
            onClick={() => {
              togglePanelTab('lyrics');
            }}
            className={`inline-flex items-center justify-center gap-1.5 min-h-11 min-w-0 rounded-2xl px-2 sm:px-3 text-[11px] sm:text-xs font-semibold transition cursor-pointer overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] ${
              sheetTab === 'lyrics'
                ? 'bg-brand text-[var(--sn-accent-contrast)] shadow-md shadow-brand/25'
                : 'bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] text-[var(--sn-text-secondary)] hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            <MusicNoteIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Songtext</span>
          </button>

          <button
            type="button"
            aria-label={`Warteschlange (${String(queue.items.length)})`}
            aria-pressed={sheetTab === 'queue'}
            onClick={() => {
              togglePanelTab('queue');
            }}
            className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 min-h-11 min-w-0 rounded-2xl px-2 sm:px-3 text-[11px] sm:text-xs font-semibold transition cursor-pointer overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] ${
              sheetTab === 'queue'
                ? 'bg-brand text-[var(--sn-accent-contrast)] shadow-md shadow-brand/25'
                : 'bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] text-[var(--sn-text-secondary)] hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            <QueueListIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden truncate">Nächste</span>
            <span className="hidden sm:inline truncate">Warteschlange</span>
            {queue.items.length > 0 ? (
              <span
                className={`sn-tabular rounded-full px-1.5 py-0.5 text-[10px] leading-none opacity-90 shrink-0 ${
                  sheetTab === 'queue'
                    ? 'bg-black/20 text-[var(--sn-accent-contrast)]'
                    : 'bg-[var(--sn-bg-surface)] text-studio-muted'
                }`}
              >
                {String(queue.items.length)}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            aria-pressed={sheetTab === 'effects'}
            onClick={() => {
              togglePanelTab('effects');
            }}
            className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 min-h-11 min-w-0 rounded-2xl px-2 sm:px-3 text-[11px] sm:text-xs font-semibold transition cursor-pointer overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] ${
              sheetTab === 'effects'
                ? 'bg-brand text-[var(--sn-accent-contrast)] shadow-md shadow-brand/25'
                : activeEffectBadge
                  ? 'bg-brand/15 text-brand border border-brand/35 hover:bg-brand/25'
                  : 'bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] text-[var(--sn-text-secondary)] hover:bg-[var(--sn-bg-elevated)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            <SlidersIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Klang &amp; EQ</span>
          </button>
        </div>
      </footer>
    </motion.div>
  );
}
