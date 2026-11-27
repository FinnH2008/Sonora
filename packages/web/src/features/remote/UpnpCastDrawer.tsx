import { type FormEvent, useState } from 'react';
import {
  CloseIcon,
  PauseIcon,
  PlayIcon,
  RadioIcon,
  RefreshIcon,
  SkipBackIcon,
  SkipForwardIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
} from '../../components/StudioIcons.js';
import { getHardwareRemoteTheme } from './remoteThemes.js';
import { type PendingCastTarget, useUpnpCast } from './UpnpCastContext.js';

/**
 * Hardware-themed Cast icon button / pill that dynamically adopts the active
 * UPnP device's material, accent color, and glow (Devialet Gold, Teufel Red,
 * Yamaha Amber, WiiM Cyan, Denon Champagne, Sonos Stone).
 */
export function HardwareThemedCastButton({
  target,
  compact = false,
  label,
}: {
  target?: PendingCastTarget | null;
  compact?: boolean;
  label?: string;
}) {
  const { activeRenderer, activeTheme, status, openCastDrawer } = useUpnpCast();
  const isCasting = Boolean(
    activeRenderer && status?.transportState === 'PLAYING',
  );

  return (
    <button
      type="button"
      data-testid="hardware-themed-cast-button"
      onClick={(e) => {
        e.stopPropagation();
        openCastDrawer(target ?? null);
      }}
      title={
        activeRenderer
          ? `Auf ${activeRenderer.friendlyName} (${activeRenderer.profileLabel}) wiedergeben`
          : 'An UPnP / Hi-Fi Gerät senden'
      }
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '6px',
        minHeight: compact ? '40px' : '42px',
        minWidth: compact ? '40px' : undefined,
        padding: compact ? '8px 10px' : '8px 14px',
        borderRadius: '999px',
        border: activeRenderer
          ? `1px solid ${activeTheme.borderColor}`
          : '1px solid var(--border)',
        background: activeRenderer
          ? activeTheme.surfaceGradient
          : 'var(--surface-raised)',
        color: activeRenderer ? activeTheme.accent : 'var(--text)',
        boxShadow: isCasting ? activeTheme.glowShadow : 'none',
        fontSize: '0.8rem',
        fontWeight: 700,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      <RadioIcon />
      {!compact && (
        <span>
          {label ??
            (activeRenderer
              ? `${activeTheme.shortBrand} · ${activeRenderer.friendlyName}`
              : 'Auf Gerät')}
        </span>
      )}
    </button>
  );
}

/**
 * Hardware-themed Cast Drawer & Live Mini-Remote.
 * Dynamically transforms its entire visual skin to match the active UPnP device.
 */
export function UpnpCastDrawer({
  currentTrackId,
  currentTrackTitle,
  currentQueueTrackIds,
  onOpenFullRemote,
}: {
  currentTrackId: string | null;
  currentTrackTitle: string | null;
  currentQueueTrackIds: string[];
  onOpenFullRemote: () => void;
}) {
  const {
    renderers,
    activeRenderer,
    activeTheme,
    status,
    isDrawerOpen,
    pendingTarget,
    isBusy,
    isScanning,
    feedback,
    closeCastDrawer,
    selectRenderer,
    discoverRenderers,
    registerRenderer,
    castTrack,
    castRadio,
    castQueue,
    sendCommand,
  } = useUpnpCast();

  const [manualUrl, setManualUrl] = useState('');

  if (!isDrawerOpen) return null;

  const isPlaying = status?.transportState === 'PLAYING';
  const volume = status?.volume ?? 50;
  const muted = status?.muted ?? false;

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = manualUrl.trim();
    if (!trimmed) return;
    await registerRenderer(trimmed);
    setManualUrl('');
  }

  async function handleExecutePending(rendererId: string) {
    if (!pendingTarget) return;
    if (pendingTarget.kind === 'track') {
      await castTrack(pendingTarget.trackId, rendererId);
    } else if (pendingTarget.kind === 'radio') {
      await castRadio(pendingTarget.stationId, rendererId);
    } else if (pendingTarget.kind === 'queue') {
      await castQueue(
        pendingTarget.trackIds,
        pendingTarget.startIndex ?? 0,
        rendererId,
      );
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="UPnP Hi-Fi Wiedergabe & Fernbedienung"
      data-testid="upnp-cast-drawer"
      data-profile={activeTheme.profile}
      onClick={closeCastDrawer}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'rgba(5, 7, 10, 0.72)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        justifyContent: 'flex-end',
        alignItems: 'flex-end',
        padding: '12px 10px calc(12px + env(safe-area-inset-bottom, 0px)) 10px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(440px, 100%)',
          maxHeight: '88dvh',
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          borderRadius: '24px',
          background: activeTheme.surfaceGradient,
          border: `1px solid ${activeTheme.borderColor}`,
          boxShadow: activeTheme.glowShadow,
          color: activeTheme.textPrimary,
          padding: '14px 18px calc(20px + env(safe-area-inset-bottom, 0px))',
          display: 'grid',
          gap: '16px',
        }}
      >
        {/* Mobile Bottom-Sheet Drag Pill */}
        <div
          aria-hidden="true"
          style={{
            width: '40px',
            height: '4px',
            borderRadius: '999px',
            background: activeTheme.borderColor,
            justifySelf: 'center',
          }}
        />

        {/* Hardware-Themed Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: '0.7rem',
                letterSpacing: '0.2em',
                textTransform: 'uppercase',
                color: activeTheme.accent,
                fontWeight: 800,
                fontFamily: activeTheme.displayFont,
              }}
            >
              {activeRenderer
                ? `${activeTheme.shortBrand} · ${activeTheme.tagline}`
                : 'UPnP / DLNA HI-FI CAST'}
            </div>
            <h3
              style={{
                margin: '2px 0 0',
                fontSize: '1.12rem',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {activeRenderer
                ? activeRenderer.friendlyName
                : 'Wiedergabegerät wählen'}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Schließen"
            onClick={closeCastDrawer}
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '999px',
              border: `1px solid ${activeTheme.borderColor}`,
              background: activeTheme.cardBg,
              color: activeTheme.textPrimary,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <CloseIcon />
          </button>
        </div>

        {/* Pending Cast Banner */}
        {pendingTarget && activeRenderer && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '14px',
              background: activeTheme.accentSoft,
              border: `1px solid ${activeTheme.borderColor}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '0.72rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: activeTheme.accent,
                  fontWeight: 700,
                }}
              >
                Bereit zum Senden
              </div>
              <div
                style={{
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {pendingTarget.label}
              </div>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleExecutePending(activeRenderer.id)}
              style={{
                padding: '8px 14px',
                borderRadius: '999px',
                border: 'none',
                background: activeTheme.accent,
                color: activeTheme.onAccentText,
                fontWeight: 800,
                fontSize: '0.8rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Jetzt senden
            </button>
          </div>
        )}

        {/* Discovered Devices List (Each Device Card Individually Hardware-Themed!) */}
        <div style={{ display: 'grid', gap: '8px' }}>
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
                color: activeTheme.textMuted,
              }}
            >
              Gefundene Geräte ({String(renderers.length)})
            </span>
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void discoverRenderers()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 10px',
                borderRadius: '999px',
                border: `1px solid ${activeTheme.borderColor}`,
                background: activeTheme.cardBg,
                color: activeTheme.accent,
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <RefreshIcon />
              {isScanning ? 'Suche…' : 'Netzwerk scannen'}
            </button>
          </div>

          {renderers.length === 0 ? (
            <div
              style={{
                padding: '14px',
                borderRadius: '14px',
                background: activeTheme.cardBg,
                border: `1px solid ${activeTheme.borderColor}`,
                fontSize: '0.84rem',
                color: activeTheme.textMuted,
              }}
            >
              Noch keine UPnP-Lautsprecher erkannt. Starte einen Scan oder trage
              unten die LAN-Geräte-URL ein.
            </div>
          ) : (
            renderers.map((device) => {
              const deviceTheme = getHardwareRemoteTheme(device.profile);
              const isSelected = activeRenderer?.id === device.id;
              return (
                <button
                  key={device.id}
                  type="button"
                  onClick={() => selectRenderer(device.id)}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: '16px',
                    background: isSelected
                      ? deviceTheme.surfaceGradient
                      : deviceTheme.cardBg,
                    border: isSelected
                      ? `2px solid ${deviceTheme.accent}`
                      : `1px solid ${deviceTheme.borderColor}`,
                    color: deviceTheme.textPrimary,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '0.68rem',
                        letterSpacing: '0.16em',
                        color: deviceTheme.accent,
                        fontWeight: 800,
                        fontFamily: deviceTheme.displayFont,
                      }}
                    >
                      {deviceTheme.shortBrand} · {device.profileLabel}
                    </div>
                    <div
                      style={{
                        fontSize: '0.95rem',
                        fontWeight: 700,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {device.friendlyName}
                    </div>
                    <div
                      style={{
                        fontSize: '0.72rem',
                        color: deviceTheme.textMuted,
                      }}
                    >
                      {device.ipAddress}
                    </div>
                  </div>
                  <span
                    style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '999px',
                      background: isSelected
                        ? deviceTheme.accent
                        : 'transparent',
                      border: `2px solid ${deviceTheme.accent}`,
                      flexShrink: 0,
                    }}
                  />
                </button>
              );
            })
          )}
        </div>

        {/* Live Hardware-Themed Mini-Remote for Active Device */}
        {activeRenderer && (
          <div
            style={{
              padding: '14px',
              borderRadius: '18px',
              background: activeTheme.cardBg,
              border: `1px solid ${activeTheme.borderColor}`,
              display: 'grid',
              gap: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    fontFamily: activeTheme.displayFont,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {status?.currentTitle ?? 'Bereit auf Gerät'}
                </div>
                <div
                  style={{
                    fontSize: '0.76rem',
                    color: activeTheme.textMuted,
                  }}
                >
                  {status?.currentArtist ?? activeRenderer.profileLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  closeCastDrawer();
                  onOpenFullRemote();
                }}
                style={{
                  padding: '6px 10px',
                  borderRadius: '999px',
                  border: `1px solid ${activeTheme.borderColor}`,
                  background: activeTheme.accentSoft,
                  color: activeTheme.accent,
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Voll-Remote
              </button>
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
                aria-label="Zurück"
                disabled={isBusy}
                onClick={() => void sendCommand({ command: 'previous' })}
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '999px',
                  border: `1px solid ${activeTheme.borderColor}`,
                  background: 'transparent',
                  color: activeTheme.textPrimary,
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                }}
              >
                <SkipBackIcon />
              </button>
              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                disabled={isBusy}
                onClick={() =>
                  void sendCommand({ command: isPlaying ? 'pause' : 'play' })
                }
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '999px',
                  border: 'none',
                  background: activeTheme.accent,
                  color: activeTheme.onAccentText,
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
                disabled={isBusy}
                onClick={() => void sendCommand({ command: 'next' })}
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '999px',
                  border: `1px solid ${activeTheme.borderColor}`,
                  background: 'transparent',
                  color: activeTheme.textPrimary,
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                }}
              >
                <SkipForwardIcon />
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                aria-label={muted ? 'Stumm aufheben' : 'Stumm'}
                disabled={isBusy}
                onClick={() =>
                  void sendCommand({ command: 'mute', muted: !muted })
                }
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: muted ? '#F87171' : activeTheme.accent,
                  cursor: 'pointer',
                }}
              >
                {muted ? <VolumeMutedIcon /> : <VolumeOnIcon />}
              </button>
              <input
                type="range"
                aria-label="Geräte-Lautstärke"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                disabled={isBusy}
                onChange={(e) =>
                  void sendCommand({
                    command: 'volume',
                    volume: Number(e.target.value),
                  })
                }
                style={{ flex: 1, accentColor: activeTheme.accent }}
              />
              <span
                style={{
                  fontSize: '0.76rem',
                  fontFamily: activeTheme.displayFont,
                  color: activeTheme.accent,
                  minWidth: '34px',
                  textAlign: 'right',
                }}
              >
                {String(volume)}%
              </span>
            </div>

            {/* Quick Cast Current Track or Queue */}
            {(currentTrackId || currentQueueTrackIds.length > 0) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {currentTrackId && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void castTrack(currentTrackId)}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: `1px solid ${activeTheme.accent}`,
                      background: activeTheme.accentSoft,
                      color: activeTheme.accent,
                      fontWeight: 700,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                    }}
                  >
                    Aktuellen Titel senden
                    {currentTrackTitle
                      ? `: ${currentTrackTitle.slice(0, 18)}`
                      : ''}
                  </button>
                )}
                {currentQueueTrackIds.length > 1 && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void castQueue(currentQueueTrackIds, 0)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: `1px solid ${activeTheme.borderColor}`,
                      background: 'transparent',
                      color: activeTheme.textPrimary,
                      fontWeight: 600,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                    }}
                  >
                    Warteschlange ({String(currentQueueTrackIds.length)})
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Manual LAN Device Registration (for Docker Bridge / VLAN setups) */}
        <form
          onSubmit={(e) => void handleManualSubmit(e)}
          style={{ display: 'grid', gap: '6px' }}
        >
          <label
            htmlFor="upnp-manual-url"
            style={{
              fontSize: '0.72rem',
              color: activeTheme.textMuted,
              textTransform: 'uppercase',
              letterSpacing: '0.1em',
            }}
          >
            Manuelle LAN-Geräte-URL (Docker / VLAN)
          </label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              id="upnp-manual-url"
              type="url"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="http://192.168.178.50:1400/xml/device_description.xml"
              style={{
                flex: '1 1 200px',
                minWidth: 0,
                minHeight: '44px',
                padding: '10px 12px',
                borderRadius: '12px',
                border: `1px solid ${activeTheme.borderColor}`,
                background: 'rgba(0,0,0,0.32)',
                color: activeTheme.textPrimary,
                fontSize: '16px',
              }}
            />
            <button
              type="submit"
              disabled={isBusy || manualUrl.trim().length === 0}
              style={{
                minHeight: '44px',
                padding: '10px 16px',
                borderRadius: '12px',
                border: 'none',
                background: activeTheme.accent,
                color: activeTheme.onAccentText,
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer',
              }}
            >
              Verbinden
            </button>
          </div>
        </form>

        {feedback && (
          <div
            style={{
              fontSize: '0.8rem',
              color: activeTheme.accent,
              background: activeTheme.accentSoft,
              borderRadius: '10px',
              padding: '8px 12px',
            }}
          >
            {feedback}
          </div>
        )}
      </div>
    </div>
  );
}
