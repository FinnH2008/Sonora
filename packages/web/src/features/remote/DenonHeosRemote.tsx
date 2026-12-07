import { useEffect, useRef, useState } from 'react';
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
import { getHardwareRemoteTheme } from './remoteThemes.js';
import { formatRemoteTime, type HardwareRemoteProps } from './types.js';

/**
 * Bespoke Denon / Marantz HEOS AVR & Network Player hardware interface:
 * Brushed champagne-graphite faceplate, crisp ice-blue AVR FL-display,
 * dB master volume readout (-80.0 dB to 0.0 dB), and HEOS Quick-Select presets.
 */
export function DenonHeosRemote({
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
  const theme = getHardwareRemoteTheme('denon-heos');
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const isPointerVolumeRangeRef = useRef(false);
  const isPlaying = status?.transportState === 'PLAYING';
  const volume = dragVolume ?? status?.volume ?? 52;
  const muted = status?.muted ?? false;
  const dbReadout = muted ? 'MUTE' : `${(volume * 0.8 - 80).toFixed(1)} dB`;
  const positionSec = status?.positionSec ?? 0;
  const durationSec = status?.durationSec ?? 0;

  useEffect(() => {
    if (!isPointerVolumeRangeRef.current) {
      setDragVolume(null);
    }
  }, [status?.volume]);

  const displayTitle =
    status?.currentTitle ?? activeSonoraMedia?.title ?? 'HEOS NETWORK';
  const displayArtist =
    status?.currentArtist ??
    activeSonoraMedia?.subtitle ??
    device.modelName ??
    'Denon / Marantz HEOS';

  return (
    <section
      data-theme="dark"
      data-testid="remote-skin-denon-heos"
      className="sn-hardware-chassis"
      style={{
        background: theme.surfaceGradient,
        border: `1px solid ${theme.borderColor}`,
        borderRadius: '18px',
        padding: 'clamp(18px, 3vw, 26px)',
        color: theme.textPrimary,
        boxShadow: theme.glowShadow,
        display: 'grid',
        gap: '18px',
      }}
    >
      {/* Brushed Faceplate Top Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          borderBottom: `1px solid ${theme.borderColor}`,
          paddingBottom: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div
            style={{
              fontSize: '0.72rem',
              letterSpacing: '0.26em',
              color: theme.accent,
              fontWeight: 700,
            }}
          >
            DENON · MARANTZ · HEOS
          </div>
          <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>
            {device.friendlyName}
          </div>
        </div>
        <div
          style={{
            fontFamily: theme.displayFont,
            fontSize: '0.76rem',
            color: '#9AD8FF',
            background: '#08121B',
            border: '1px solid rgba(154, 216, 255, 0.35)',
            borderRadius: '8px',
            padding: '5px 10px',
          }}
        >
          PURE DIRECT · {device.ipAddress}
        </div>
      </div>

      {/* Classic AVR Ice-Blue FL-Display Window */}
      <div
        style={{
          background: '#060C12',
          border: '2px solid #2A2622',
          borderRadius: '12px',
          padding: '16px 18px',
          fontFamily: theme.displayFont,
          color: '#A5E3FF',
          textShadow: '0 0 10px rgba(130, 214, 255, 0.45)',
          display: 'grid',
          gap: '8px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.72rem',
            opacity: 0.85,
          }}
        >
          <span>INPUT: SONORA UPnP</span>
          <span>VOL {dbReadout}</span>
        </div>
        <div
          style={{
            fontSize: '1.08rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {displayTitle.toUpperCase()}
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.8rem',
            opacity: 0.88,
          }}
        >
          <span
            style={{
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: '68%',
            }}
          >
            {displayArtist}
          </span>
          <span className="sn-tabular">
            {formatRemoteTime(positionSec)}
            {durationSec > 0
              ? ` / ${formatRemoteTime(durationSec)}`
              : ' · LIVE'}
          </span>
        </div>
      </div>

      {/* Master Volume + Transport Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '14px',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            aria-label="Zurück"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCommand({ command: 'previous' })}
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              border: `1px solid ${theme.borderColor}`,
              background: '#1E1C1B',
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
            onClick={() => onCommand({ command: isPlaying ? 'pause' : 'play' })}
            style={{
              width: '54px',
              height: '44px',
              borderRadius: '10px',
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
            aria-label="Stopp"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCommand({ command: 'stop' })}
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              border: `1px solid ${theme.borderColor}`,
              background: '#1E1C1B',
              color: theme.textPrimary,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <StopIcon />
          </button>
          <button
            type="button"
            aria-label="Weiter"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCommand({ command: 'next' })}
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              border: `1px solid ${theme.borderColor}`,
              background: '#1E1C1B',
              color: theme.textPrimary,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <SkipForwardIcon />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            aria-label={muted ? 'Stumm aufheben' : 'Stumm schalten'}
            disabled={isBusy || isPreviewMode}
            onClick={() => onCommand({ command: 'mute', muted: !muted })}
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '10px',
              border: `1px solid ${theme.borderColor}`,
              background: muted ? 'rgba(239,68,68,0.2)' : '#1E1C1B',
              color: muted ? '#F87171' : theme.accent,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            {muted ? <VolumeMutedIcon /> : <VolumeOnIcon />}
          </button>
          <input
            type="range"
            aria-label="Denon Master Volume"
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
            className="sn-glass-range flex-1 cursor-pointer touch-none"
            style={{ accentColor: theme.accent }}
          />
          <span
            className="sn-tabular"
            style={{
              fontFamily: theme.displayFont,
              fontSize: '0.8rem',
              color: theme.accent,
              minWidth: '58px',
              textAlign: 'right',
            }}
          >
            {dbReadout}
          </span>
        </div>
      </div>

      {/* Quick Select Strip */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {activeSonoraMedia?.kind === 'track' && (
          <button
            type="button"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCastTrack(activeSonoraMedia.id)}
            style={{
              minHeight: '40px',
              padding: '8px 14px',
              borderRadius: '8px',
              border: `1px solid ${theme.accent}`,
              background: theme.accentSoft,
              color: theme.accent,
              fontWeight: 700,
              fontSize: '0.78rem',
              cursor: 'pointer',
            }}
          >
            Sonora Titel auf HEOS spielen
          </button>
        )}
        {radioStations.slice(0, 4).map((station, idx) => (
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
              padding: '8px 12px',
              borderRadius: '8px',
              border: `1px solid ${theme.borderColor}`,
              background: '#1D1B1A',
              color: theme.textPrimary,
              fontSize: '0.76rem',
              cursor: 'pointer',
            }}
          >
            <RadioIcon />
            <span>
              QS {String(idx + 1)} · {station.name}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
