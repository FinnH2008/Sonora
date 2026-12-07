import { type CSSProperties, useEffect, useRef, useState } from 'react';
import {
  PauseIcon,
  PlayIcon,
  RadioIcon,
  SkipBackIcon,
  SkipForwardIcon,
  StopIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  Cover,
  IconButton,
  StatusBadge,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { formatRemoteTime, type HardwareRemoteProps } from './types.js';

function translateTransportStateDe(state: string | undefined): string {
  switch (state) {
    case 'PLAYING':
      return 'Wiedergabe aktiv';
    case 'PAUSED_PLAYBACK':
      return 'Pausiert';
    case 'STOPPED':
      return 'Gestoppt';
    case 'TRANSITIONING':
      return 'Verbinde…';
    case 'NO_MEDIA_PRESENT':
      return 'Kein Medium';
    default:
      return state ?? 'Bereit';
  }
}

/**
 * Clean Sonora Studio Deck remote UI for generic UPnP/DLNA MediaRenderers
 * (WiiM, Sonos, Denon HEOS, VLC, KEF, Naim, etc.).
 */
export function GenericHiFiRemote({
  device,
  status,
  isBusy,
  isPreviewMode,
  radioStations,
  activeSonoraMedia,
  onCommand,
  onCastTrack,
  onCastRadio,
}: HardwareRemoteProps) {
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const isPointerVolumeRangeRef = useRef(false);
  const isPlaying = status?.transportState === 'PLAYING';
  const volume = dragVolume ?? status?.volume ?? 50;
  const muted = status?.muted ?? false;
  const positionSec = status?.positionSec ?? 0;
  const durationSec = status?.durationSec ?? 0;

  useEffect(() => {
    if (!isPointerVolumeRangeRef.current) {
      setDragVolume(null);
    }
  }, [status?.volume]);

  const displayTitle =
    status?.currentTitle ?? activeSonoraMedia?.title ?? 'Bereit für Wiedergabe';
  const displayArtist =
    status?.currentArtist ??
    activeSonoraMedia?.subtitle ??
    device.modelName ??
    'UPnP MediaRenderer';

  return (
    <div
      data-remote-profile="generic-hifi"
      className="sn-surface rounded-3xl p-5 sm:p-7 space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sn-border-subtle)] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand">
            {device.manufacturer ?? 'UPnP / DLNA'}
          </p>
          <h2 className="text-lg sm:text-xl font-bold sn-text-primary">
            {device.friendlyName}
          </h2>
          <p className="text-xs sn-text-muted">
            {device.modelName ? `${device.modelName} · ` : ''}
            {device.ipAddress}
          </p>
        </div>
        <StatusBadge tone={isPlaying ? 'accent' : 'neutral'} dot={isPlaying}>
          {translateTransportStateDe(status?.transportState)}
        </StatusBadge>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5">
        <Cover
          title={displayTitle}
          subtitle={displayArtist}
          src={status?.currentArtUrl ?? activeSonoraMedia?.coverUrl ?? null}
          tint={resolveArtworkTintFromString(displayTitle)}
          size="md"
          className="w-24 h-24 rounded-2xl shrink-0"
        />
        <div className="min-w-0 flex-1 text-center sm:text-left space-y-1">
          <h3 className="text-lg font-bold sn-text-primary truncate">
            {displayTitle}
          </h3>
          <p className="text-sm sn-text-secondary truncate">{displayArtist}</p>
          {durationSec > 0 ? (
            <p className="text-xs sn-text-muted sn-tabular">
              {formatRemoteTime(positionSec)} / {formatRemoteTime(durationSec)}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex items-center justify-center gap-3">
        <IconButton
          label="Vorheriger Titel"
          disabled={isBusy || isPreviewMode}
          onClick={() => {
            onCommand({ command: 'previous' });
          }}
        >
          <SkipBackIcon className="w-6 h-6" />
        </IconButton>
        <button
          type="button"
          disabled={isBusy || isPreviewMode}
          aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
          onClick={() => {
            onCommand({ command: isPlaying ? 'pause' : 'play' });
          }}
          className="h-14 w-14 rounded-full bg-brand text-[var(--sn-accent-contrast)] flex items-center justify-center shadow-lg cursor-pointer disabled:opacity-40"
        >
          {isPlaying ? (
            <PauseIcon className="w-6 h-6" />
          ) : (
            <PlayIcon className="w-6 h-6 ml-0.5" />
          )}
        </button>
        <IconButton
          label="Stopp"
          disabled={isBusy || isPreviewMode}
          onClick={() => {
            onCommand({ command: 'stop' });
          }}
        >
          <StopIcon className="w-5 h-5" />
        </IconButton>
        <IconButton
          label="Nächster Titel"
          disabled={isBusy || isPreviewMode}
          onClick={() => {
            onCommand({ command: 'next' });
          }}
        >
          <SkipForwardIcon className="w-6 h-6" />
        </IconButton>
      </div>

      <div className="flex items-center gap-3">
        <IconButton
          label={muted ? 'Ton einschalten' : 'Stummschalten'}
          active={muted}
          disabled={isBusy || isPreviewMode}
          onClick={() => {
            onCommand({ command: 'mute', muted: !muted });
          }}
        >
          {muted ? (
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
          value={muted ? 0 : volume}
          disabled={isBusy || isPreviewMode}
          onPointerDown={() => {
            isPointerVolumeRangeRef.current = true;
          }}
          onPointerUp={() => {
            isPointerVolumeRangeRef.current = false;
            onCommand({ command: 'volume', volume });
          }}
          onPointerCancel={() => {
            isPointerVolumeRangeRef.current = false;
            setDragVolume(null);
          }}
          onChange={(e) => {
            const nextVal = Number(e.target.value);
            setDragVolume(nextVal);
            if (!isPointerVolumeRangeRef.current) {
              onCommand({ command: 'volume', volume: nextVal });
            }
          }}
          style={
            {
              '--sn-slider-pct': `${String(muted ? 0 : volume)}%`,
            } as CSSProperties
          }
          className="sn-slider flex-1 touch-none"
        />
        <span className="text-xs font-medium sn-tabular sn-text-muted w-10 text-right">
          {muted ? '0%' : `${String(volume)}%`}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--sn-border-subtle)]">
        {activeSonoraMedia ? (
          <Button
            variant="primary"
            disabled={isBusy || isPreviewMode}
            onClick={() => {
              if (activeSonoraMedia.kind === 'track') {
                onCastTrack(activeSonoraMedia.id);
              } else {
                onCastRadio(activeSonoraMedia.id);
              }
            }}
          >
            <PlayIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate max-w-[14rem]">
              Übertragen: {activeSonoraMedia.title}
            </span>
          </Button>
        ) : null}

        {radioStations.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {radioStations.slice(0, 3).map((st) => (
              <button
                key={st.id}
                type="button"
                disabled={isBusy || isPreviewMode}
                onClick={() => {
                  onCastRadio(st.id);
                }}
                className="sn-filter-pill text-xs disabled:opacity-40"
              >
                <RadioIcon className="w-3 h-3 text-brand" />
                <span className="truncate max-w-[8rem]">{st.name}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
