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
import { PlayerLinkText, resolvePlayerLinkHandlers } from './PlayerLinkText.js';
import {
  launchCoverFlight,
  PLAYER_COVER_FLIGHT,
} from '../../components/CoverFlight.js';
import { PlayPauseIcon } from '../../components/MotionPrimitives.js';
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
} from '../../components/StudioIcons.js';
import {
  Cover,
  formatTrackHiResBadge,
  IconButton,
  isTrackHiRes,
} from '../../design-system/components.js';
import { formatDurationSeconds } from '../../design-system/theme.js';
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
  isCurrentStarred: boolean;
  activePresetId: BuiltInAudioPresetId;
  activeCustomPresetName: string | null;
  isEffectBypassed: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  onOpenFullscreen: () => void;
  onOpenFullscreenAtTab?: ((tab: FullscreenStageTab) => void) | undefined;
  onOpenSignalPath: () => void;
  /** Jump to the album page of the current track (desktop bar title). */
  onOpenAlbum?: ((albumId: string) => void) | undefined;
  /** Jump to the artist page of the current track (desktop bar artist). */
  onOpenArtist?: ((artistId: string) => void) | undefined;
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
  onOpenAlbum,
  onOpenArtist,
}: MiniPlayerProps) {
  const [radioFaviconFailed, setRadioFaviconFailed] = useState(false);

  useEffect(() => {
    setRadioFaviconFailed(false);
  }, [activeRadioStation?.id, activeRadioStation?.faviconUrl]);

  const sleepActive = sleepTimerMode !== 'off';
  const links = currentItem
    ? resolvePlayerLinkHandlers(currentItem.track, onOpenAlbum, onOpenArtist)
    : { openAlbum: undefined, openArtist: undefined };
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
    >
      {/* 2px Top-Edge Mobile Progress Hairline */}
      {currentItem && !activeRadioStation ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-[var(--sn-border-subtle)] lg:hidden overflow-hidden"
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
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-md shrink-0 overflow-hidden bg-[var(--sn-bg-interactive)] flex items-center justify-center">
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
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand shrink-0">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full bg-brand ${
                      isPlaying ? '' : 'opacity-50'
                    }`}
                  />
                  Live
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
              className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:opacity-90 transition-opacity flex items-center justify-center cursor-pointer"
            >
              <PlayPauseIcon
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
            <span className="sn-chip hidden md:inline-flex">
              {radioCodecBadge}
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
              onClick={(event) => {
                launchCoverFlight(PLAYER_COVER_FLIGHT, event.currentTarget);
                onOpenFullscreen();
              }}
              className="sn-row-btn flex min-w-0 flex-1 lg:flex-none items-center gap-2.5 sm:gap-3 rounded-xl text-left cursor-pointer group"
              aria-label={`Vollbildplayer öffnen für ${currentItem.track.title}`}
            >
              <Cover
                title={currentItem.track.title}
                subtitle={currentItem.artistCredit ?? 'Unbekannter Künstler'}
                src={
                  currentItem.track.coverArtPath
                    ? sonoraApi.getCoverUrl(currentItem.track.id, '128')
                    : null
                }
                size="sm"
                className="w-10 h-10 sm:w-12 sm:h-12 rounded-md shrink-0"
              />

              <div className="min-w-0 flex-1 overflow-hidden lg:hidden">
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
                      <h4 className="font-semibold text-[var(--sn-text-primary)] text-[13px] truncate">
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

            <div className="hidden lg:block min-w-0 flex-1 overflow-hidden">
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
                    <h4 className="min-w-0 font-semibold text-[var(--sn-text-primary)] text-[13px]">
                      <PlayerLinkText
                        onClick={links.openAlbum}
                        label={`Zum Album ${currentItem.albumTitle ?? currentItem.track.title}`}
                      >
                        {currentItem.track.title}
                      </PlayerLinkText>
                    </h4>
                  </div>
                  <div className="text-[12px] text-[var(--sn-text-muted)]">
                    <PlayerLinkText
                      onClick={links.openArtist}
                      label={`Zum Künstler ${currentItem.artistCredit ?? 'Unbekannter Künstler'}`}
                    >
                      {currentItem.artistCredit ?? 'Unbekannter Künstler'}
                    </PlayerLinkText>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>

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
                className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:opacity-90 transition-opacity flex items-center justify-center cursor-pointer"
              >
                <PlayPauseIcon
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
              className="hidden md:inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-[11px] font-medium text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-hover)] transition-colors cursor-pointer"
            >
              {isHiResPlaying ? (
                <span
                  aria-hidden="true"
                  className="sn-hires-dot w-1.5 h-1.5 rounded-full"
                />
              ) : null}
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
        /* Ruhezustand, solange nichts geladen ist (nur Desktop sichtbar) */
        <>
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="w-12 h-12 rounded-md shrink-0 bg-[var(--sn-bg-interactive)] flex items-center justify-center text-[var(--sn-text-muted)]"
            >
              <MusicNoteIcon className="w-5 h-5" />
            </span>
            <p className="text-[13px] text-[var(--sn-text-muted)] truncate">
              Nichts in Wiedergabe
            </p>
          </div>

          <div
            aria-hidden="true"
            className="flex items-center justify-center gap-5 text-[var(--sn-text-muted)] opacity-40"
          >
            <SkipBackIcon className="w-5 h-5" />
            <span className="w-9 h-9 rounded-full bg-[var(--sn-bg-interactive)] flex items-center justify-center">
              <PlayIcon className="w-4 h-4 ml-0.5" />
            </span>
            <SkipForwardIcon className="w-5 h-5" />
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={onOpenSignalPath}
              title="Wiedergabequalität"
              className="inline-flex items-center h-7 px-2 rounded-md text-[11px] font-medium text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-hover)] transition-colors cursor-pointer"
            >
              {streamFormat === 'raw'
                ? 'Original'
                : streamFormat === 'opus'
                  ? 'Opus'
                  : streamFormat.toUpperCase()}
            </button>
          </div>
        </>
      )}
    </footer>
  );
});
