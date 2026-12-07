import { useEffect, useRef, useState } from 'react';
import {
  PauseIcon,
  PlayIcon,
  RadioIcon,
  SkipBackIcon,
  SkipForwardIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
} from '../../components/StudioIcons.js';
import { getHardwareRemoteTheme } from './remoteThemes.js';
import { formatRemoteTime, type HardwareRemoteProps } from './types.js';

/**
 * Bespoke Sonos Era / Five / Port architectural hardware interface:
 * Nordic matte stone surface, perforated acoustic grille accent,
 * and capacitive slide-bar volume control.
 */
export function SonosSpeakerRemote({
  device,
  status,
  isBusy,
  isPreviewMode,
  activeSonoraMedia,
  radioStations,
  onCommand,
  onCastTrack,
  onCastRadio,
}: HardwareRemoteProps) {
  const theme = getHardwareRemoteTheme('sonos-speaker');
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const isPointerVolumeRangeRef = useRef(false);
  const isPlaying = status?.transportState === 'PLAYING';
  const volume = dragVolume ?? status?.volume ?? 42;
  const muted = status?.muted ?? false;
  const positionSec = status?.positionSec ?? 0;
  const durationSec = status?.durationSec ?? 0;

  useEffect(() => {
    if (!isPointerVolumeRangeRef.current) {
      setDragVolume(null);
    }
  }, [status?.volume]);

  const displayTitle =
    status?.currentTitle ?? activeSonoraMedia?.title ?? 'Bereit im Raum';
  const displayArtist =
    status?.currentArtist ??
    activeSonoraMedia?.subtitle ??
    device.modelName ??
    'Sonos Wireless Audio';

  return (
    <section
      data-theme="dark"
      data-testid="remote-skin-sonos-speaker"
      className="sn-hardware-chassis"
      style={{
        background: theme.surfaceGradient,
        border: `1px solid ${theme.borderColor}`,
        borderRadius: '28px',
        padding: 'clamp(20px, 3vw, 30px)',
        color: theme.textPrimary,
        boxShadow: theme.glowShadow,
        display: 'grid',
        gap: '20px',
      }}
    >
      {/* Minimalist Architectural Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div
            style={{
              fontSize: '0.78rem',
              letterSpacing: '0.34em',
              fontWeight: 800,
              color: theme.accent,
            }}
          >
            SONOS
          </div>
          <div style={{ fontSize: '1.18rem', fontWeight: 700, marginTop: 2 }}>
            {device.friendlyName}
          </div>
        </div>
        <span
          style={{
            fontSize: '0.72rem',
            letterSpacing: '0.08em',
            padding: '5px 12px',
            borderRadius: '999px',
            background: theme.cardBg,
            border: `1px solid ${theme.borderColor}`,
            color: theme.textMuted,
          }}
        >
          {isPlaying ? '● AKTIV' : '○ STANDBY'} · {device.ipAddress}
        </span>
      </div>

      {/* Perforated Acoustic Grille Card + Track Info */}
      <div
        style={{
          borderRadius: '20px',
          padding: '18px',
          border: `1px solid ${theme.borderColor}`,
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)',
          backgroundSize: '8px 8px',
          backgroundColor: '#131311',
          display: 'flex',
          alignItems: 'center',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        {status?.currentArtUrl || activeSonoraMedia?.coverUrl ? (
          <img
            src={status?.currentArtUrl ?? activeSonoraMedia?.coverUrl ?? ''}
            alt=""
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '14px',
              objectFit: 'cover',
            }}
          />
        ) : (
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '14px',
              background: 'rgba(244,244,240,0.08)',
              display: 'grid',
              placeItems: 'center',
              fontSize: '0.78rem',
              letterSpacing: '0.2em',
              fontWeight: 700,
            }}
          >
            S
          </div>
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontSize: '1.1rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {displayTitle}
          </div>
          <div
            style={{
              fontSize: '0.88rem',
              color: theme.textMuted,
              marginTop: '3px',
            }}
          >
            {displayArtist}
          </div>
          <div
            className="sn-tabular"
            style={{
              fontSize: '0.74rem',
              color: theme.textMuted,
              marginTop: '6px',
              fontFamily: 'ui-monospace, monospace',
            }}
          >
            {formatRemoteTime(positionSec)}
            {durationSec > 0
              ? ` / ${formatRemoteTime(durationSec)}`
              : ' · LIVE'}
          </div>
        </div>
      </div>

      {/* Capacitive Touch Groove (Sonos Era style) */}
      <div
        style={{
          display: 'grid',
          gap: '14px',
          background: theme.cardBg,
          borderRadius: '20px',
          padding: '16px 18px',
          border: `1px solid ${theme.borderColor}`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              aria-label="Zurück"
              disabled={isBusy || isPreviewMode}
              onClick={() => onCommand({ command: 'previous' })}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '999px',
                border: `1px solid ${theme.borderColor}`,
                background: 'transparent',
                color: theme.textPrimary,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
              }}
            >
              <SkipBackIcon />
            </button>
            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
              disabled={isBusy || isPreviewMode}
              onClick={() =>
                onCommand({ command: isPlaying ? 'pause' : 'play' })
              }
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '999px',
                border: 'none',
                background: theme.accent,
                color: theme.onAccentText,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
              }}
            >
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button
              type="button"
              aria-label="Weiter"
              disabled={isBusy || isPreviewMode}
              onClick={() => onCommand({ command: 'next' })}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '999px',
                border: `1px solid ${theme.borderColor}`,
                background: 'transparent',
                color: theme.textPrimary,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
              }}
            >
              <SkipForwardIcon />
            </button>
          </div>

          <button
            type="button"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCommand({ command: 'mute', muted: !muted })}
            className="sn-tabular"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              minHeight: '40px',
              padding: '6px 14px',
              borderRadius: '999px',
              border: `1px solid ${theme.borderColor}`,
              background: 'transparent',
              color: muted ? '#F87171' : theme.textPrimary,
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
            }}
          >
            {muted ? <VolumeMutedIcon /> : <VolumeOnIcon />}
            {muted ? 'Stumm' : `${String(volume)} %`}
          </button>
        </div>

        <input
          type="range"
          aria-label="Sonos Lautstärke"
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
          className="sn-glass-range w-full cursor-pointer touch-none"
          style={{ accentColor: theme.accent }}
        />
      </div>

      {/* Room Cast Actions */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {activeSonoraMedia?.kind === 'track' && (
          <button
            type="button"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCastTrack(activeSonoraMedia.id)}
            style={{
              minHeight: '40px',
              padding: '8px 16px',
              borderRadius: '999px',
              border: 'none',
              background: theme.accent,
              color: theme.onAccentText,
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: 'pointer',
            }}
          >
            Auf Sonos abspielen
          </button>
        )}
        {radioStations.slice(0, 4).map((station) => (
          <button
            key={station.id}
            type="button"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCastRadio(station.id)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              minHeight: '40px',
              padding: '8px 14px',
              borderRadius: '999px',
              border: `1px solid ${theme.borderColor}`,
              background: theme.cardBg,
              color: theme.textPrimary,
              fontSize: '0.78rem',
              cursor: 'pointer',
            }}
          >
            <RadioIcon />
            <span>{station.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
