import type { BuiltInAudioPresetId, InternetRadioStation } from '@sonora/core';
import { AnimatePresence, motion } from 'motion/react';
import {
  type CSSProperties,
  memo,
  type TouchEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { sonoraApi } from '../../client.js';
import { MorphPlayPauseIcon } from '../../components/MotionPrimitives.js';
import {
  HeartIcon,
  MoonIcon,
  MusicNoteIcon,
  PlayIcon,
  QueueListIcon,
  RadioIcon,
  RepeatIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersIcon,
  StopIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
  WaveIcon,
} from '../../components/StudioIcons.js';
import {
  Cover,
  formatTrackHiResBadge,
  IconButton,
  isTrackHiRes,
} from '../../design-system/components.js';
import {
  type ArtworkTintPreset,
  formatDurationSeconds,
} from '../../design-system/theme.js';
import type {
  QueueItem,
  QueueState,
  StreamFormatProfile,
} from '../../player/queue.js';
import {
  clampElasticOffset,
  resolveSwipeAxis,
  shouldTriggerSwipe,
  type SwipeAxis,
  triggerHapticFeedback,
} from '../../utils/gestures.js';
import { getLocalizedAudioPresetMeta } from '../../utils/i18n.js';
import type { FullscreenStageTab, SleepTimerMode } from './types.js';
import { HardwareThemedCastButton } from '../remote/UpnpCastDrawer.js';
import { WaveformSeekbar } from './WaveformSeekbar.js';

export interface MiniPlayerProps {
  currentItem: QueueItem | null;
  activeRadioStation?: InternetRadioStation | null | undefined;
  queue: QueueState;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
  volumePercent: number;
  isMuted: boolean;
  streamFormat: StreamFormatProfile;
  artworkTint: ArtworkTintPreset;
  isCurrentStarred: boolean;
  activePresetId: BuiltInAudioPresetId;
  activeCustomPresetName: string | null;
  isEffectBypassed: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  onOpenFullscreen: () => void;
  onOpenFullscreenAtTab?: ((tab: FullscreenStageTab) => void) | undefined;
  onOpenSignalPath: () => void;
  onToggleFavoriteTrack: (trackId: string) => void;
  onTogglePlayPause: () => void;
  onStopRadio?: (() => void) | undefined;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSeekToSeconds: (seconds: number) => void;
  onSetVolumePercent: (percent: number) => void;
  onToggleMute: () => void;
}

export const MiniPlayer = memo(function MiniPlayer({
  currentItem,
  activeRadioStation = null,
  queue,
  isPlaying,
  positionSec,
  durationSec,
  volumePercent,
  isMuted,
  streamFormat,
  artworkTint,
  isCurrentStarred,
  activePresetId,
  activeCustomPresetName,
  isEffectBypassed,
  sleepTimerMode,
  sleepTimerRemainingSec,
  onOpenFullscreen,
  onOpenFullscreenAtTab,
  onOpenSignalPath,
  onToggleFavoriteTrack,
  onTogglePlayPause,
  onStopRadio,
  onNextTrack,
  onPrevTrack,
  onToggleShuffle,
  onCycleRepeat,
  onSeekToSeconds,
  onSetVolumePercent,
  onToggleMute,
}: MiniPlayerProps) {
  const [radioFaviconFailed, setRadioFaviconFailed] = useState(false);

  useEffect(() => {
    setRadioFaviconFailed(false);
  }, [activeRadioStation?.id, activeRadioStation?.faviconUrl]);

  const sleepActive = sleepTimerMode !== 'off';
  const qualityPillLabel = currentItem
    ? activePresetId !== 'off' && !isEffectBypassed
      ? (activeCustomPresetName ??
        getLocalizedAudioPresetMeta(activePresetId).shortLabel)
      : streamFormat === 'raw' && isTrackHiRes(currentItem.track)
        ? formatTrackHiResBadge(currentItem.track)
        : streamFormat === 'raw'
          ? 'LOSSLESS'
          : streamFormat === 'opus'
            ? 'OPUS 512K'
            : `${streamFormat.toUpperCase()} 320K`
    : 'Lossless & Signal';

  const isHiResPlaying =
    Boolean(currentItem) &&
    !activeRadioStation &&
    isPlaying &&
    streamFormat === 'raw' &&
    Boolean(currentItem && isTrackHiRes(currentItem.track));

  const mobileProgressPct =
    durationSec > 0
      ? Math.max(0, Math.min(100, (positionSec / durationSec) * 100))
      : 0;

  const openTab = (tab: FullscreenStageTab) => {
    if (onOpenFullscreenAtTab) {
      onOpenFullscreenAtTab(tab);
    } else {
      onOpenFullscreen();
    }
  };

  const radioMetaLabel = activeRadioStation
    ? [activeRadioStation.genre, activeRadioStation.country]
        .filter((part): part is string =>
          Boolean(part && part.trim().length > 0),
        )
        .join(' · ') || 'Internet-Radio'
    : '';
  const radioCodecBadge = activeRadioStation
    ? `${activeRadioStation.codec === 'unknown' ? 'LIVE' : activeRadioStation.codec.toUpperCase()}${
        activeRadioStation.bitrateKbps
          ? ` · ${String(activeRadioStation.bitrateKbps)} kbps`
          : ''
      }`
    : '';
  const safeRadioFavicon =
    activeRadioStation?.faviconUrl?.startsWith('https://') &&
    !radioFaviconFailed
      ? activeRadioStation.faviconUrl
      : null;

  const hasActiveMedia = Boolean(activeRadioStation || currentItem);
  const [swipeDelta, setSwipeDelta] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const lastSwipeAtRef = useRef(0);
  const miniSwipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: SwipeAxis | null;
    dx: number;
    dy: number;
  } | null>(null);

  const handleMiniTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (!currentItem || activeRadioStation) return;
    const touch = e.touches[0];
    if (!touch) return;
    // Do not hijack range sliders inside MiniPlayer
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"]')) return;
    miniSwipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      dx: 0,
      dy: 0,
    };
  };

  const handleMiniTouchMove = (e: TouchEvent<HTMLElement>) => {
    const state = miniSwipeRef.current;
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
      const clampedX = clampElasticOffset(dx, 76, 0.72);
      state.dx = clampedX;
      state.dy = 0;
      setSwipeDelta({ x: clampedX, y: 0 });
    } else if (dy < 0) {
      // Only allow upward pull on MiniPlayer to open fullscreen player
      const clampedY = clampElasticOffset(dy, 48, 0.65);
      state.dx = 0;
      state.dy = clampedY;
      setSwipeDelta({ x: 0, y: clampedY });
    }
  };

  const handleMiniTouchEnd = () => {
    const state = miniSwipeRef.current;
    miniSwipeRef.current = null;
    setSwipeDelta({ x: 0, y: 0 });
    if (!state || !state.axis) return;
    if (Math.abs(state.dx) >= 12 || Math.abs(state.dy) >= 12) {
      lastSwipeAtRef.current = Date.now();
    }
    const elapsed = Date.now() - state.startTime;
    if (state.axis === 'horizontal') {
      if (shouldTriggerSwipe(state.dx, elapsed, 44)) {
        triggerHapticFeedback(12);
        if (state.dx < 0) {
          onNextTrack();
        } else {
          onPrevTrack();
        }
      }
    } else if (state.axis === 'vertical' && state.dy < 0) {
      if (shouldTriggerSwipe(state.dy, elapsed, 32)) {
        triggerHapticFeedback(10);
        onOpenFullscreen();
      }
    }
  };

  const handleMiniTouchCancel = () => {
    miniSwipeRef.current = null;
    setSwipeDelta({ x: 0, y: 0 });
  };

  return (
    <footer
      aria-label="Kompakt-Audioplayer"
      onTouchStart={handleMiniTouchStart}
      onTouchMove={handleMiniTouchMove}
      onTouchEnd={handleMiniTouchEnd}
      onTouchCancel={handleMiniTouchCancel}
      onClickCapture={(e) => {
        if (Date.now() - lastSwipeAtRef.current < 350) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      style={
        swipeDelta.x !== 0 || swipeDelta.y !== 0
          ? {
              transform: `translate3d(${String(swipeDelta.x)}px, ${String(swipeDelta.y)}px, 0)`,
              transition: 'none',
            }
          : undefined
      }
      className={`sn-mini-player px-3 sm:px-6 items-center justify-between gap-2 sm:gap-4 ${
        hasActiveMedia
          ? 'sn-mini-enter flex lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(21rem,1.35fr)_minmax(0,1fr)]'
          : 'hidden lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(21rem,1.35fr)_minmax(0,1fr)]'
      }`}
      data-art-tint={artworkTint}
    >
      {/* 2px Top-Edge Mobile Progress Hairline */}
      {currentItem && !activeRadioStation ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-[var(--sn-border-subtle)] sm:hidden overflow-hidden"
        >
          <div
            style={{ width: `${String(mobileProgressPct)}%` }}
            className="h-full bg-brand transition-[width] duration-150"
          />
        </div>
      ) : null}

      {activeRadioStation ? (
        <>
          {/* Left: Station Artwork, Pulsing LIVE Badge & Metadata */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:w-1/3 lg:w-full sm:flex-none">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-[10px] shrink-0 overflow-hidden bg-gradient-to-br from-brand/25 via-[var(--sn-bg-elevated)] to-amber-500/15 border border-[var(--sn-border-strong)] flex items-center justify-center shadow-md">
              {safeRadioFavicon ? (
                <img
                  src={safeRadioFavicon}
                  alt={activeRadioStation.name}
                  className="w-full h-full object-cover"
                  onError={() => {
                    setRadioFaviconFailed(true);
                  }}
                />
              ) : (
                <RadioIcon className="w-5 h-5 text-brand" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-brand/15 border border-brand/35 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand shrink-0">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full bg-brand ${
                      isPlaying ? 'animate-pulse' : 'opacity-50'
                    }`}
                  />
                  LIVE
                </span>
                <h4 className="font-semibold text-[var(--sn-text-primary)] text-[13px] truncate">
                  {activeRadioStation.name}
                </h4>
              </div>
              <p className="text-[12px] text-[var(--sn-text-muted)] truncate">
                {radioMetaLabel}
              </p>
            </div>
          </div>

          {/* Center: Live Play/Pause & Stop Controls (No Seekbar for Infinite Radio) */}
          <div className="flex items-center justify-center gap-2.5 sm:flex-1 lg:w-full px-1 sm:px-4">
            <button
              type="button"
              aria-label={
                isPlaying
                  ? `${activeRadioStation.name} pausieren`
                  : `${activeRadioStation.name} abspielen`
              }
              onClick={onTogglePlayPause}
              className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:scale-105 active:scale-95 transition-all duration-200 flex items-center justify-center shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)]"
            >
              <MorphPlayPauseIcon
                isPlaying={isPlaying}
                className="w-4 h-4"
                playOffsetClassName="ml-0.5"
              />
            </button>

            {onStopRadio ? (
              <IconButton label="Radio beenden" onClick={onStopRadio}>
                <StopIcon className="w-4 h-4" />
              </IconButton>
            ) : null}

            <span className="hidden md:inline-flex items-center text-[11px] font-medium text-[var(--sn-text-muted)]">
              {isPlaying ? 'Live-Stream aktiv' : 'Stream pausiert'}
            </span>
          </div>

          {/* Right: Codec/Bitrate Badge, Cast & Volume Control */}
          <div className="flex items-center justify-end gap-2 sm:w-1/3 lg:w-full shrink-0">
            <span
              className={`hidden md:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wide ${
                activeRadioStation.codec === 'flac'
                  ? 'sn-hires-badge sn-hires-badge--active'
                  : 'sn-hires-badge'
              }`}
            >
              <RadioIcon className="w-3.5 h-3.5" />
              <span>{radioCodecBadge}</span>
            </span>

            <HardwareThemedCastButton
              compact
              target={{
                kind: 'radio',
                stationId: activeRadioStation.id,
                label: activeRadioStation.name,
              }}
            />

            <div className="hidden lg:flex items-center gap-1.5">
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
                className="sn-slider w-20"
              />
            </div>
          </div>
        </>
      ) : currentItem ? (
        <>
          {/* Left: Artwork & Track Identity */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:w-1/4 lg:w-full sm:flex-none">
            <button
              type="button"
              onClick={onOpenFullscreen}
              className="sn-row-btn flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3 rounded-xl text-left cursor-pointer group"
              aria-label={`Vollbildplayer öffnen für ${currentItem.track.title}`}
            >
              <span className="sn-cover-ring relative shrink-0 inline-flex">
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
                  className="w-10 h-10 sm:w-12 sm:h-12 rounded-[10px] shrink-0 shadow-md group-hover:scale-[1.03] transition-transform"
                />
                <svg
                  aria-hidden="true"
                  viewBox="0 0 48 48"
                  className={`pointer-events-none absolute -inset-[3px] w-[calc(100%+6px)] h-[calc(100%+6px)] -rotate-90 ${isPlaying ? 'sn-ring-live' : ''}`}
                >
                  <rect
                    x="1.5"
                    y="1.5"
                    width="45"
                    height="45"
                    rx="13"
                    fill="none"
                    stroke="var(--sn-border)"
                    strokeWidth="1.5"
                  />
                  <rect
                    x="1.5"
                    y="1.5"
                    width="45"
                    height="45"
                    rx="13"
                    fill="none"
                    stroke="var(--sn-accent)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={100}
                    strokeDashoffset={100 - mobileProgressPct}
                    style={{ transition: 'stroke-dashoffset 0.9s linear' }}
                  />
                </svg>
              </span>

              <div className="min-w-0 flex-1 overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={currentItem.track.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      {isPlaying ? (
                        <span
                          className="inline-flex items-end gap-[2px] h-3 shrink-0"
                          aria-hidden="true"
                        >
                          <span className="w-0.5 bg-brand eq-bar-1 rounded-full" />
                          <span className="w-0.5 bg-brand eq-bar-2 rounded-full" />
                          <span className="w-0.5 bg-brand eq-bar-3 rounded-full" />
                          <span className="w-0.5 bg-brand eq-bar-4 rounded-full" />
                        </span>
                      ) : null}
                      <h4 className="font-semibold text-[var(--sn-text-primary)] text-[13px] truncate group-hover:text-brand transition-colors">
                        {currentItem.track.title}
                      </h4>
                    </div>
                    <p className="text-[12px] text-[var(--sn-text-muted)] truncate">
                      {currentItem.artistCredit ?? 'Unbekannter Künstler'}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </button>

            <div className="sn-hide-mobile shrink-0">
              <button
                type="button"
                aria-label={
                  isCurrentStarred
                    ? `${currentItem.track.title} aus den Favoriten entfernen`
                    : `${currentItem.track.title} zu den Favoriten hinzufügen`
                }
                aria-pressed={isCurrentStarred}
                onClick={() => {
                  onToggleFavoriteTrack(currentItem.track.id);
                }}
                className={`sn-icon-btn sn-icon-btn-ghost ${
                  isCurrentStarred
                    ? 'text-brand hover:bg-brand/10'
                    : 'text-studio-muted'
                }`}
              >
                <HeartIcon
                  filled={isCurrentStarred}
                  className={`w-4 h-4 ${isCurrentStarred ? 'sn-heart-pop' : ''}`}
                />
              </button>
            </div>
          </div>

          {/* Center: Transport & Interactive Waveform Seekbar */}
          <div className="flex flex-col items-center max-w-xl w-auto lg:w-full lg:mx-auto shrink-0 sm:flex-1 px-0.5 sm:px-4">
            <div className="flex items-center gap-1.5 sm:gap-3 mb-0 sm:mb-1">
              <div className="hidden sm:block">
                <IconButton
                  label="Zufallswiedergabe umschalten"
                  active={queue.shuffle}
                  onClick={onToggleShuffle}
                >
                  <ShuffleIcon className="w-4 h-4" />
                </IconButton>
              </div>

              <div className="hidden sm:block">
                <IconButton label="Vorheriger Titel" onClick={onPrevTrack}>
                  <SkipBackIcon className="w-5 h-5" />
                </IconButton>
              </div>

              <button
                type="button"
                aria-label={
                  isPlaying
                    ? `${currentItem.track.title} pausieren`
                    : `${currentItem.track.title} abspielen`
                }
                onClick={onTogglePlayPause}
                className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:scale-105 active:scale-95 transition-all duration-200 flex items-center justify-center shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)]"
              >
                <MorphPlayPauseIcon
                  isPlaying={isPlaying}
                  className="w-4 h-4"
                  playOffsetClassName="ml-0.5"
                />
              </button>

              <IconButton label="Nächster Titel" onClick={onNextTrack}>
                <SkipForwardIcon className="w-5 h-5" />
              </IconButton>

              <div className="hidden sm:block relative">
                <IconButton
                  label="Wiederholungsmodus wechseln"
                  active={queue.repeat !== 'off'}
                  onClick={onCycleRepeat}
                >
                  <RepeatIcon className="w-4 h-4" />
                </IconButton>
                {queue.repeat === 'one' ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-brand text-[var(--sn-accent-contrast)] text-[9px] font-bold flex items-center justify-center"
                  >
                    1
                  </span>
                ) : null}
              </div>
            </div>

            <div className="hidden sm:flex w-full items-center gap-2.5">
              <span className="text-[11px] font-medium sn-tabular text-[var(--sn-text-muted)] w-9 text-right">
                {formatDurationSeconds(positionSec)}
              </span>
              <WaveformSeekbar
                positionSec={positionSec}
                durationSec={durationSec}
                waveformPeaks={currentItem.track.waveformPeaks}
                onSeekToSeconds={onSeekToSeconds}
                compact
                className="flex-1"
              />
              <span className="text-[11px] font-medium sn-tabular text-[var(--sn-text-muted)] w-9">
                {formatDurationSeconds(durationSec)}
              </span>
            </div>
          </div>

          {/* Right: Signal Path Pill + Quick-Access Tabs (Songtext, Warteschlange, Audio FX) + Volume */}
          <div className="flex items-center justify-end gap-1.5 sm:gap-2 sm:w-1/4 lg:w-full shrink-0">
            <button
              type="button"
              onClick={onOpenSignalPath}
              title="Signalpfad, Qualität & Schlaf-Timer öffnen"
              aria-label={`Signalpfad und Qualität öffnen (${qualityPillLabel})`}
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[11px] font-bold tracking-wide transition cursor-pointer ${
                isHiResPlaying
                  ? 'sn-hires-badge--active sn-hires-active'
                  : 'sn-hires-badge'
              }`}
            >
              <WaveIcon
                className={`w-3.5 h-3.5 ${isHiResPlaying ? 'sn-hires-wave' : ''}`}
              />
              <span className="truncate max-w-[8rem]">{qualityPillLabel}</span>
              {sleepActive ? (
                <span className="inline-flex items-center gap-0.5 pl-1 border-l border-current/25 sn-tabular">
                  <MoonIcon className="w-3 h-3" />
                  {sleepTimerRemainingSec !== null
                    ? formatDurationSeconds(sleepTimerRemainingSec)
                    : 'Ende'}
                </span>
              ) : null}
            </button>

            <HardwareThemedCastButton
              compact
              target={{
                kind: 'track',
                trackId: currentItem.track.id,
                label: currentItem.track.title,
              }}
            />

            <div className="hidden sm:flex items-center gap-0.5">
              <IconButton
                label="Songtext öffnen"
                onClick={() => {
                  openTab('lyrics');
                }}
              >
                <MusicNoteIcon className="w-4 h-4" />
              </IconButton>

              <IconButton
                label="Warteschlange öffnen"
                onClick={() => {
                  openTab('queue');
                }}
              >
                <QueueListIcon className="w-4 h-4" />
              </IconButton>

              <IconButton
                label="Audio-Effekte & Equalizer öffnen"
                active={activePresetId !== 'off' && !isEffectBypassed}
                onClick={() => {
                  openTab('effects');
                }}
              >
                <SlidersIcon className="w-4 h-4" />
              </IconButton>
            </div>

            <div className="hidden lg:flex items-center gap-1.5">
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
                className="sn-slider w-20"
              />
            </div>
          </div>
        </>
      ) : (
        /* Calm Standby Player Bar when no track is loaded yet */
        <>
          <div className="flex items-center gap-2.5 sm:gap-3 flex-1 sm:w-1/3 lg:w-full min-w-0">
            <img
              src="/sonora-logo.png"
              alt=""
              className="w-9 h-9 sm:w-11 sm:h-11 rounded-[10px] object-cover shadow-md border border-[var(--sn-border-subtle)] shrink-0"
            />
            <div className="min-w-0">
              <h4 className="font-semibold text-[var(--sn-text-primary)] text-[12px] sm:text-[13px] truncate">
                Bereit für Wiedergabe
              </h4>
              <p className="text-[11px] sm:text-[12px] text-[var(--sn-text-muted)] truncate">
                Wähle ein Album oder einen Titel
              </p>
            </div>
          </div>

          <div
            aria-hidden="true"
            className="hidden sm:flex flex-col items-center max-w-xl w-full lg:mx-auto flex-1 px-4 opacity-40"
          >
            <div className="flex items-center gap-6 mb-1.5 text-[var(--sn-text-muted)]">
              <SkipBackIcon className="w-5 h-5" />
              <span className="w-9 h-9 rounded-full bg-[var(--sn-bg-interactive)] flex items-center justify-center">
                <PlayIcon className="w-4 h-4 ml-0.5" />
              </span>
              <SkipForwardIcon className="w-5 h-5" />
            </div>
            <div className="w-full flex items-center gap-2.5">
              <span className="text-[11px] sn-tabular text-[var(--sn-text-muted)] w-8 text-right">
                00:00
              </span>
              <div className="flex-1 h-1 bg-[var(--sn-border-subtle)] rounded-full overflow-hidden" />
              <span className="text-[11px] sn-tabular text-[var(--sn-text-muted)] w-8">
                00:00
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 sm:w-1/3 lg:w-full shrink-0">
            <button
              type="button"
              onClick={onOpenSignalPath}
              className="inline-flex items-center gap-1.5 rounded-full border sn-hires-badge px-2.5 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wide cursor-pointer"
            >
              <WaveIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {streamFormat === 'raw'
                  ? 'Lossless bereit'
                  : streamFormat === 'opus'
                    ? 'Opus 512K'
                    : `${streamFormat.toUpperCase()} 320K`}
              </span>
              <span className="sm:hidden">
                {streamFormat === 'raw'
                  ? 'Lossless'
                  : streamFormat.toUpperCase()}
              </span>
            </button>
          </div>
        </>
      )}
    </footer>
  );
});
