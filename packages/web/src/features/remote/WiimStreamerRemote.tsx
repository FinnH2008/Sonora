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
 * Bespoke WiiM Ultra / Pro / Mini Streamer hardware interface:
 * Space-gray anodized aluminum chassis, glowing cyan OLED circular display,
 * Hi-Res Audio badge, and tactile 4-dot capacitive preset strip.
 */
export function WiimStreamerRemote({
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
  const theme = getHardwareRemoteTheme('wiim-streamer');
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const isPointerVolumeRangeRef = useRef(false);
  const isPlaying = status?.transportState === 'PLAYING';
  const volume = dragVolume ?? status?.volume ?? 54;
  const muted = status?.muted ?? false;
  const positionSec = status?.positionSec ?? 0;
  const durationSec = status?.durationSec ?? 0;
  const progressPct =
    durationSec > 0 ? Math.min(100, (positionSec / durationSec) * 100) : 0;

  useEffect(() => {
    if (!isPointerVolumeRangeRef.current) {
      setDragVolume(null);
    }
  }, [status?.volume]);

  const displayTitle =
    status?.currentTitle ?? activeSonoraMedia?.title ?? 'Bereit für Hi-Res';
  const displayArtist =
    status?.currentArtist ??
    activeSonoraMedia?.subtitle ??
    device.modelName ??
    'WiiM Bit-Perfect Streamer';

  return (
    <section
      data-theme="dark"
      data-testid="remote-skin-wiim-streamer"
      className="sn-hardware-chassis"
      style={{
        background: theme.surfaceGradient,
        border: `1px solid ${theme.borderColor}`,
        borderRadius: '26px',
        padding: 'clamp(18px, 3vw, 28px)',
        color: theme.textPrimary,
        boxShadow: theme.glowShadow,
        display: 'grid',
        gap: '20px',
      }}
    >
      {/* Top Anodized Aluminum Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              width: '10px',
              height: '10px',
              borderRadius: '999px',
              background: isPlaying ? theme.accent : '#64748B',
              boxShadow: isPlaying ? `0 0 12px ${theme.accent}` : 'none',
            }}
          />
          <div>
            <div
              style={{
                fontSize: '0.7rem',
                letterSpacing: '0.2em',
                textTransform: 'uppercase',
                color: theme.accent,
                fontWeight: 700,
              }}
            >
              WiiM · BIT-PERFECT STREAMER
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>
              {device.friendlyName}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '0.68rem',
              fontWeight: 700,
              letterSpacing: '0.1em',
              padding: '4px 10px',
              borderRadius: '999px',
              border: `1px solid ${theme.borderColor}`,
              background: theme.accentSoft,
              color: theme.accent,
            }}
          >
            HI-RES 24-BIT / 192 kHz
          </span>
          <span
            style={{
              fontSize: '0.74rem',
              color: theme.textMuted,
              fontFamily: 'ui-monospace, monospace',
            }}
          >
            {device.ipAddress}
          </span>
        </div>
      </div>

      {/* Central WiiM Ultra OLED Glass Display + Tactile Knob */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '18px',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            background: '#05080D',
            border: `1px solid ${theme.borderColor}`,
            borderRadius: '20px',
            padding: '18px',
            display: 'grid',
            gap: '12px',
            boxShadow: 'inset 0 0 28px rgba(34,211,238,0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            {status?.currentArtUrl || activeSonoraMedia?.coverUrl ? (
              <img
                src={status?.currentArtUrl ?? activeSonoraMedia?.coverUrl ?? ''}
                alt=""
                style={{
                  width: '62px',
                  height: '62px',
                  borderRadius: '14px',
                  objectFit: 'cover',
                  border: `1px solid ${theme.borderColor}`,
                }}
              />
            ) : (
              <div
                style={{
                  width: '62px',
                  height: '62px',
                  borderRadius: '14px',
                  background: theme.accentSoft,
                  display: 'grid',
                  placeItems: 'center',
                  color: theme.accent,
                  fontWeight: 800,
                  fontSize: '1.1rem',
                }}
              >
                WiiM
              </div>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: '1rem',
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
                  fontSize: '0.84rem',
                  color: theme.textMuted,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {displayArtist}
              </div>
            </div>
          </div>

          {/* OLED Progress Bar */}
          <div style={{ display: 'grid', gap: '6px' }}>
            <div
              style={{
                height: '5px',
                borderRadius: '999px',
                background: 'rgba(148,178,194,0.2)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${String(progressPct)}%`,
                  height: '100%',
                  background: theme.accent,
                  boxShadow: `0 0 10px ${theme.accent}`,
                }}
              />
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.72rem',
                color: theme.textMuted,
                fontFamily: 'ui-monospace, monospace',
              }}
            >
              <span className="sn-tabular">
                {formatRemoteTime(positionSec)}
              </span>
              <span>{isPlaying ? 'WIEDERGABE' : 'BEREIT'}</span>
              <span className="sn-tabular">
                {durationSec > 0 ? formatRemoteTime(durationSec) : 'LIVE'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Cyan Volume Dial + Transport */}
        <div style={{ display: 'grid', gap: '14px' }}>
          <div
            style={{
              background: theme.cardBg,
              border: `1px solid ${theme.borderColor}`,
              borderRadius: '18px',
              padding: '14px 16px',
              display: 'grid',
              gap: '10px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span
                style={{
                  fontSize: '0.76rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.12em',
                  color: theme.textMuted,
                }}
              >
                Ausgangspegel
              </span>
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
                  background: 'transparent',
                  border: `1px solid ${theme.borderColor}`,
                  borderRadius: '999px',
                  padding: '6px 14px',
                  color: muted ? '#F87171' : theme.accent,
                  cursor: 'pointer',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                }}
              >
                {muted ? <VolumeMutedIcon /> : <VolumeOnIcon />}
                {muted ? 'STUMM' : `${String(volume)} %`}
              </button>
            </div>
            <input
              type="range"
              aria-label="WiiM Lautstärke"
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

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
            }}
          >
            <button
              type="button"
              aria-label="Vorheriger Titel"
              disabled={isBusy || isPreviewMode}
              onClick={() => onCommand({ command: 'previous' })}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '999px',
                border: `1px solid ${theme.borderColor}`,
                background: theme.cardBg,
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
                width: '56px',
                height: '56px',
                borderRadius: '999px',
                border: 'none',
                background: theme.accent,
                color: theme.onAccentText,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                boxShadow: `0 0 22px ${theme.accentSoft}`,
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
                borderRadius: '999px',
                border: `1px solid ${theme.borderColor}`,
                background: theme.cardBg,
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
              aria-label="Nächster Titel"
              disabled={isBusy || isPreviewMode}
              onClick={() => onCommand({ command: 'next' })}
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '999px',
                border: `1px solid ${theme.borderColor}`,
                background: theme.cardBg,
                color: theme.textPrimary,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
              }}
            >
              <SkipForwardIcon />
            </button>
          </div>
        </div>
      </div>

      {/* Quick Cast + 4-Dot WiiM Presets */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px',
          alignItems: 'center',
        }}
      >
        {activeSonoraMedia?.kind === 'track' && (
          <button
            type="button"
            disabled={isBusy || isPreviewMode}
            onClick={() => onCastTrack(activeSonoraMedia.id)}
            style={{
              minHeight: '40px',
              padding: '8px 16px',
              borderRadius: '999px',
              border: `1px solid ${theme.accent}`,
              background: theme.accentSoft,
              color: theme.accent,
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: 'pointer',
            }}
          >
            Aktuellen Titel an WiiM senden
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
            <span>
              P{String(idx + 1)} · {station.name}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
