import type { BuiltInAudioPresetId } from '@sonora/core';
import { useCallback, useRef, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  HeartIcon,
  MaximizeIcon,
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
  formatTrackHiResBadge,
  IconButton,
  isTrackHiRes,
} from '../../design-system/components.js';
import {
  type ArtworkTintPreset,
  clampSliderValue,
  formatDurationSeconds,
} from '../../design-system/theme.js';
import type {
  QueueItem,
  QueueState,
  StreamFormatProfile,
} from '../../player/queue.js';
import { getLocalizedAudioPresetMeta } from '../../utils/i18n.js';
import type { SleepTimerMode } from './types.js';

export interface MiniPlayerProps {
  currentItem: QueueItem | null;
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
  onOpenSignalPath: () => void;
  onToggleFavoriteTrack: (trackId: string) => void;
  onTogglePlayPause: () => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSeekToSeconds: (seconds: number) => void;
  onSetVolumePercent: (percent: number) => void;
  onToggleMute: () => void;
}

export function MiniPlayer({
  currentItem,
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
  onOpenSignalPath,
  onToggleFavoriteTrack,
  onTogglePlayPause,
  onNextTrack,
  onPrevTrack,
  onToggleShuffle,
  onCycleRepeat,
  onSeekToSeconds,
  onSetVolumePercent,
  onToggleMute,
}: MiniPlayerProps) {
  const [draftSeekSec, setDraftSeekSec] = useState<number | null>(null);
  const draggingSeekRef = useRef(false);

  const displayedPosSec = draftSeekSec ?? positionSec;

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
    isPlaying &&
    streamFormat === 'raw' &&
    Boolean(currentItem && isTrackHiRes(currentItem.track));

  return (
    <footer
      aria-label="Kompakt-Audioplayer"
      className="sn-mini-player fixed bottom-0 left-0 right-0 min-h-20 z-50 px-3 sm:px-6 flex items-center justify-between gap-3 sm:gap-4"
      data-art-tint={artworkTint}
    >
      {currentItem ? (
        <>
          {/* Left: Artwork & Track Identity */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:w-1/4 sm:flex-none">
            <button
              type="button"
              onClick={onOpenFullscreen}
              className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left cursor-pointer group"
              aria-label={`Vollbildplayer öffnen für ${currentItem.track.title}`}
            >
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
                className="w-12 h-12 rounded-[10px] shrink-0 shadow-md group-hover:scale-[1.03] transition-transform"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {isPlaying ? (
                    <span
                      className="inline-flex items-end gap-0.5 h-3 shrink-0"
                      aria-hidden="true"
                    >
                      <span className="w-0.5 bg-brand eq-bar-1 rounded-full" />
                      <span className="w-0.5 bg-brand eq-bar-2 rounded-full" />
                      <span className="w-0.5 bg-brand eq-bar-3 rounded-full" />
                    </span>
                  ) : null}
                  <h4 className="font-semibold text-[var(--sn-text-primary)] text-[13px] truncate group-hover:text-brand transition-colors">
                    {currentItem.track.title}
                  </h4>
                </div>
                <p className="text-[12px] text-[var(--sn-text-muted)] truncate">
                  {currentItem.artistCredit ?? 'Künstler'}
                </p>
              </div>
            </button>

            <div className="sn-hide-mobile shrink-0">
              <IconButton
                label={
                  isCurrentStarred
                    ? `${currentItem.track.title} aus den Favoriten entfernen`
                    : `${currentItem.track.title} zu den Favoriten hinzufügen`
                }
                active={isCurrentStarred}
                onClick={() => {
                  onToggleFavoriteTrack(currentItem.track.id);
                }}
              >
                <HeartIcon filled={isCurrentStarred} className="w-4 h-4" />
              </IconButton>
            </div>
          </div>

          {/* Center: Transport & Draggable Scrubber */}
          <div className="flex flex-col items-center max-w-xl shrink-0 sm:flex-1 px-0.5 sm:px-4">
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
                className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:scale-105 active:scale-95 transition-all duration-200 flex items-center justify-center shadow-md cursor-pointer"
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
                {formatDurationSeconds(displayedPosSec)}
              </span>
              <div className="relative flex-1 flex items-center">
                <input
                  type="range"
                  aria-label="Wiedergabeposition"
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
              </div>
              <span className="text-[11px] font-medium sn-tabular text-[var(--sn-text-muted)] w-9">
                {formatDurationSeconds(durationSec)}
              </span>
            </div>
          </div>

          {/* Right: Interactive Signal Pill + Volume + Fullscreen */}
          <div className="flex items-center justify-end gap-2 sm:gap-3 sm:w-1/4 shrink-0">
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
                onChange={(e) => {
                  onSetVolumePercent(Number(e.target.value));
                }}
                className="sn-slider w-20"
              />
            </div>

            <button
              type="button"
              aria-label="Vollbild-Player öffnen"
              onClick={onOpenFullscreen}
              className="sn-btn sn-btn-secondary min-h-11 min-w-11 sm:min-h-9 px-3"
              title="Vollbild-Player öffnen"
            >
              <MaximizeIcon className="w-4 h-4 text-brand" />
              <span className="hidden sm:inline text-xs">Vollbild</span>
            </button>
          </div>
        </>
      ) : (
        /* Calm Standby Player Bar when no track is loaded yet */
        <>
          <div className="flex items-center gap-3 flex-1 sm:w-1/3 min-w-0">
            <img
              src="/sonora-logo.png"
              alt=""
              className="w-11 h-11 rounded-[10px] object-cover shadow-md border border-[var(--sn-border-subtle)] shrink-0"
            />
            <div className="min-w-0">
              <h4 className="font-semibold text-[var(--sn-text-primary)] text-[13px] truncate">
                Bereit für Wiedergabe
              </h4>
              <p className="text-[12px] text-[var(--sn-text-muted)] truncate">
                Wähle ein Album oder einen Titel zum Abspielen
              </p>
            </div>
          </div>

          <div
            aria-hidden="true"
            className="hidden sm:flex flex-col items-center max-w-xl flex-1 px-4 opacity-40"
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

          <div className="flex items-center justify-end gap-2 sm:w-1/3">
            <button
              type="button"
              onClick={onOpenSignalPath}
              className="inline-flex items-center gap-1.5 rounded-full border sn-hires-badge px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide cursor-pointer"
            >
              <WaveIcon className="w-3.5 h-3.5" />
              <span>
                {streamFormat === 'raw'
                  ? 'Lossless bereit'
                  : streamFormat === 'opus'
                    ? 'Opus 512K'
                    : `${streamFormat.toUpperCase()} 320K`}
              </span>
            </button>
          </div>
        </>
      )}
    </footer>
  );
}
