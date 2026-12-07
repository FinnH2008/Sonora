import {
  type FormEvent,
  type TouchEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AirPlayAudioIcon,
  CloseIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  SkipBackIcon,
  SkipForwardIcon,
  VolumeMutedIcon,
  VolumeOnIcon,
} from '../../components/StudioIcons.js';
import {
  clampElasticOffset,
  resolveSwipeAxis,
  shouldTriggerSwipe,
  type SwipeAxis,
  triggerHapticFeedback,
} from '../../utils/gestures.js';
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
        maxWidth: compact ? undefined : '13rem',
        padding: compact ? '8px 10px' : '8px 14px',
        borderRadius: '999px',
        border: activeRenderer
          ? `1px solid ${activeTheme.borderColor}`
          : '1px solid var(--sn-border-strong)',
        background: activeRenderer
          ? activeTheme.surfaceGradient
          : 'var(--sn-bg-elevated)',
        color: activeRenderer ? activeTheme.accent : 'var(--sn-text-primary)',
        boxShadow: isCasting ? activeTheme.glowShadow : 'none',
        fontSize: '0.8rem',
        fontWeight: 700,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
      }}
    >
      <AirPlayAudioIcon className="w-4 h-4 shrink-0" />
      {!compact && (
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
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
 * Rendered via Portal with a permanently pinned header + Close button and a
 * smoothly scrollable body so mobile screens never clip the header or devices.
 */
export function UpnpCastDrawer({
  currentTrackId,
  currentTrackTitle,
  currentQueueTrackIds,
  currentQueueIndex = 0,
  onOpenFullRemote,
}: {
  currentTrackId: string | null;
  currentTrackTitle: string | null;
  currentQueueTrackIds: string[];
  currentQueueIndex?: number | undefined;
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
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const volumeDebounceRef = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef(closeCastDrawer);
  closeRef.current = closeCastDrawer;

  useEffect(() => {
    setVolumeDraft(null);
  }, [activeRenderer?.id, status?.volume]);

  useEffect(() => {
    return () => {
      if (volumeDebounceRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(volumeDebounceRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isDrawerOpen || typeof window === 'undefined') return;
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const focusTimer = window.setTimeout(() => {
      dialogRef.current?.focus();
    }, 0);
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        const modals = document.querySelectorAll('[aria-modal="true"]');
        if (
          modals.length > 0 &&
          modals[modals.length - 1] !== dialogRef.current
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeRef.current();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown, true);
      prevFocusRef.current?.focus();
    };
  }, [isDrawerOpen]);

  const [drawerPullY, setDrawerPullY] = useState(0);
  const drawerSwipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: SwipeAxis | null;
    dy: number;
  } | null>(null);

  if (!isDrawerOpen) return null;

  const isPlaying = status?.transportState === 'PLAYING';
  const hasLoadedMedia = Boolean(status?.currentTitle || status?.currentUri);
  const volume = volumeDraft ?? status?.volume ?? 50;
  const muted = status?.muted ?? false;

  function handleVolumeSliderChange(nextVal: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVal)));
    setVolumeDraft(clamped);
    if (typeof window === 'undefined') return;
    if (volumeDebounceRef.current !== null) {
      window.clearTimeout(volumeDebounceRef.current);
    }
    volumeDebounceRef.current = window.setTimeout(() => {
      volumeDebounceRef.current = null;
      void sendCommand({ command: 'volume', volume: clamped });
    }, 180);
  }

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

  async function handleSmartPlayPause() {
    if (isPlaying) {
      await sendCommand({ command: 'pause' });
      return;
    }
    // If renderer has no media loaded yet, cast the current Sonora track directly
    // instead of sending a bare UPnP Play that fails with "Transition not available"
    if (!hasLoadedMedia && currentTrackId) {
      await castTrack(currentTrackId);
      return;
    }
    await sendCommand({ command: 'play' });
  }

  const miniRemoteSection = activeRenderer ? (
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
              fontSize: '0.75rem',
              color: activeTheme.textMuted,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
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
            minHeight: '40px',
            padding: '8px 14px',
            borderRadius: '999px',
            border: `1px solid ${activeTheme.borderColor}`,
            background: activeTheme.accentSoft,
            color: activeTheme.accent,
            fontSize: '0.75rem',
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          Fernbedienung
        </button>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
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
          aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
          disabled={isBusy}
          onClick={() => void handleSmartPlayPause()}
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
          onClick={() => void sendCommand({ command: 'mute', muted: !muted })}
          style={{
            minWidth: '40px',
            minHeight: '40px',
            background: 'transparent',
            border: 'none',
            color: muted ? '#F87171' : activeTheme.accent,
            display: 'grid',
            placeItems: 'center',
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
          onChange={(e) => handleVolumeSliderChange(Number(e.target.value))}
          className="sn-glass-range flex-1 cursor-pointer touch-none"
          style={{ accentColor: activeTheme.accent }}
        />
        <span
          className="sn-tabular"
          style={{
            fontSize: '0.76rem',
            fontFamily: activeTheme.displayFont,
            color: activeTheme.accent,
            minWidth: '36px',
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
                flex: '1 1 160px',
                minHeight: '42px',
                padding: '8px 12px',
                borderRadius: '12px',
                border: `1px solid ${activeTheme.accent}`,
                background: activeTheme.accentSoft,
                color: activeTheme.accent,
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              {currentTrackTitle
                ? `Senden: ${currentTrackTitle.slice(0, 22)}`
                : 'Aktuellen Titel senden'}
            </button>
          )}
          {currentQueueTrackIds.length > 1 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                void castQueue(
                  currentQueueTrackIds,
                  Math.max(
                    0,
                    Math.min(
                      currentQueueIndex,
                      currentQueueTrackIds.length - 1,
                    ),
                  ),
                )
              }
              style={{
                minHeight: '42px',
                padding: '8px 12px',
                borderRadius: '12px',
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
  ) : null;

  const devicesListSection = (
    <div style={{ display: 'grid', gap: '8px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <span
          style={{
            fontSize: '0.74rem',
            textTransform: 'uppercase',
            letterSpacing: '0.12em',
            color: activeTheme.textMuted,
          }}
        >
          Geräte im Heimnetz ({String(renderers.length)})
        </span>
        <button
          type="button"
          disabled={isScanning}
          onClick={() => void discoverRenderers()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            minHeight: '40px',
            padding: '8px 14px',
            borderRadius: '999px',
            border: `1px solid ${activeTheme.borderColor}`,
            background: activeTheme.cardBg,
            color: activeTheme.accent,
            fontSize: '0.75rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <RefreshIcon
            className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`}
          />
          {isScanning ? 'Suche…' : 'Scannen'}
        </button>
      </div>

      {renderers.length === 0 ? (
        <div
          style={{
            padding: '13px',
            borderRadius: '14px',
            background: activeTheme.cardBg,
            border: `1px solid ${activeTheme.borderColor}`,
            fontSize: '0.82rem',
            color: activeTheme.textMuted,
          }}
        >
          Noch keine UPnP-Lautsprecher erkannt. Tippe auf „Scannen“ oder trage
          unten eine LAN-Geräte-URL ein.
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
                padding: '11px 14px',
                borderRadius: '16px',
                backgroundColor: deviceTheme.surfaceBg,
                backgroundImage: isSelected
                  ? deviceTheme.surfaceGradient
                  : undefined,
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
                    fontSize: '0.66rem',
                    letterSpacing: '0.15em',
                    color: deviceTheme.accent,
                    fontWeight: 800,
                    fontFamily: deviceTheme.displayFont,
                  }}
                >
                  {deviceTheme.shortBrand} · {device.profileLabel}
                </div>
                <div
                  style={{
                    fontSize: '0.92rem',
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
                  width: '12px',
                  height: '12px',
                  borderRadius: '999px',
                  background: isSelected ? deviceTheme.accent : 'transparent',
                  border: `2px solid ${deviceTheme.accent}`,
                  flexShrink: 0,
                }}
              />
            </button>
          );
        })
      )}
    </div>
  );

  const handleDrawerHeaderTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    drawerSwipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      dy: 0,
    };
  };

  const handleDrawerHeaderTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const state = drawerSwipeRef.current;
    const touch = e.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (!state.axis) {
      const nextAxis = resolveSwipeAxis(dx, dy, 10);
      if (!nextAxis) return;
      state.axis = nextAxis;
    }
    if (state.axis !== 'vertical' || dy <= 0) return;
    const clampedY = clampElasticOffset(dy, 200, 0.82);
    state.dy = clampedY;
    setDrawerPullY(clampedY);
  };

  const handleDrawerHeaderTouchEnd = () => {
    const state = drawerSwipeRef.current;
    drawerSwipeRef.current = null;
    setDrawerPullY(0);
    if (!state || state.axis !== 'vertical' || state.dy <= 0) return;
    if (shouldTriggerSwipe(state.dy, Date.now() - state.startTime, 72, 0.5)) {
      triggerHapticFeedback(10);
      closeCastDrawer();
    }
  };

  const handleDrawerHeaderTouchCancel = () => {
    drawerSwipeRef.current = null;
    setDrawerPullY(0);
  };

  const drawerNode = (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="UPnP Hi-Fi Wiedergabe & Fernbedienung"
      tabIndex={-1}
      data-testid="upnp-cast-drawer"
      data-profile={activeTheme.profile}
      data-theme={activeTheme.profile !== 'generic-hifi' ? 'dark' : undefined}
      onClick={closeCastDrawer}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 85,
        background: 'rgba(5, 7, 10, 0.78)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-end',
        padding:
          'max(12px, env(safe-area-inset-top, 0px)) 10px calc(10px + env(safe-area-inset-bottom, 0px)) 10px',
      }}
    >
      <div
        className="sn-dialog-enter"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(460px, 100%)',
          maxHeight: '84dvh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: '24px',
          backgroundColor: activeTheme.surfaceBg,
          backgroundImage: activeTheme.surfaceGradient,
          border: `1px solid ${activeTheme.borderColor}`,
          boxShadow: activeTheme.glowShadow,
          color: activeTheme.textPrimary,
          ...(drawerPullY > 0
            ? {
                transform: `translate3d(0, ${String(drawerPullY)}px, 0)`,
                transition: 'none',
              }
            : {}),
        }}
      >
        {/* Pinned Top Header (Never scrolls off-screen on mobile) */}
        <div
          onTouchStart={handleDrawerHeaderTouchStart}
          onTouchMove={handleDrawerHeaderTouchMove}
          onTouchEnd={handleDrawerHeaderTouchEnd}
          onTouchCancel={handleDrawerHeaderTouchCancel}
          style={{
            flexShrink: 0,
            padding: '12px 16px 12px',
            borderBottom: `1px solid ${activeTheme.borderColor}`,
            display: 'grid',
            gap: '10px',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: '38px',
              height: '4px',
              borderRadius: '999px',
              background: activeTheme.borderColor,
              justifySelf: 'center',
            }}
          />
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
                  fontSize: '0.68rem',
                  letterSpacing: '0.18em',
                  textTransform: 'uppercase',
                  color: activeTheme.accent,
                  fontWeight: 800,
                  fontFamily: activeTheme.displayFont,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {activeRenderer
                  ? `${activeTheme.shortBrand} · ${activeRenderer.profileLabel}`
                  : 'UPnP / DLNA HI-FI CAST'}
              </div>
              <h3
                style={{
                  margin: '2px 0 0',
                  fontSize: '1.05rem',
                  fontWeight: 700,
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
        </div>

        {/* Scrollable Drawer Body (block overflowY + inner flex-col avoids WebKit grid scroll clipping) */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
            padding: '14px 16px 18px',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            {/* Feedback Banner */}
            {feedback && (
              <div
                style={{
                  fontSize: '0.8rem',
                  color: activeTheme.accent,
                  background: activeTheme.accentSoft,
                  border: `1px solid ${activeTheme.borderColor}`,
                  borderRadius: '12px',
                  padding: '9px 12px',
                }}
              >
                {feedback}
              </div>
            )}

            {/* Pending Cast Banner */}
            {pendingTarget && activeRenderer && (
              <div
                style={{
                  padding: '11px 13px',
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
                      fontSize: '0.68rem',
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
                      fontSize: '0.86rem',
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
                    minHeight: '40px',
                    padding: '8px 14px',
                    borderRadius: '999px',
                    border: 'none',
                    background: activeTheme.accent,
                    color: activeTheme.onAccentText,
                    fontWeight: 800,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  Jetzt senden
                </button>
              </div>
            )}

            {/* Show Discovered Speakers FIRST unless activeRenderer is actively playing */}
            {isPlaying ? (
              <>
                {miniRemoteSection}
                {devicesListSection}
              </>
            ) : (
              <>
                {devicesListSection}
                {miniRemoteSection}
              </>
            )}

            {/* Collapsible Manual LAN Device Registration (saves mobile vertical space) */}
            <details
              style={{
                borderRadius: '14px',
                border: `1px solid ${activeTheme.borderColor}`,
                background: activeTheme.cardBg,
                padding: '10px 12px',
              }}
            >
              <summary
                style={{
                  fontSize: '0.76rem',
                  color: activeTheme.textMuted,
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Gerät manuell per LAN-URL verbinden (Docker / VLAN)
              </summary>
              <form
                onSubmit={(e) => void handleManualSubmit(e)}
                style={{
                  display: 'flex',
                  gap: '8px',
                  flexWrap: 'wrap',
                  marginTop: '10px',
                }}
              >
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
                    background:
                      activeTheme.profile === 'generic-hifi'
                        ? 'var(--sn-bg-surface)'
                        : 'rgba(0,0,0,0.42)',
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
              </form>
            </details>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode;
}
