import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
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
import { formatRemoteTime, type HardwareRemoteProps } from './types.js';

/**
 * Bespoke Devialet Phantom I / II sculptural hardware interface:
 * Obsidian + champagne-gold aesthetic, animated HBI bass-dome silhouette,
 * and an interactive circular Touch-Wheel volume ring.
 */
export function DevialetPhantomRemote({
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
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const wheelDraggingRef = useRef(false);
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const isPlaying = status?.transportState === 'PLAYING';
  const volume = dragVolume ?? status?.volume ?? 48;
  const muted = status?.muted ?? false;
  const positionSec = status?.positionSec ?? 0;
  const durationSec = status?.durationSec ?? 0;
  const progressPct =
    durationSec > 0 ? Math.min(100, (positionSec / durationSec) * 100) : 0;

  useEffect(() => {
    setDragVolume(null);
  }, [status?.volume]);

  const displayTitle =
    status?.currentTitle ?? activeSonoraMedia?.title ?? 'Bereit für Wiedergabe';
  const displayArtist =
    status?.currentArtist ??
    activeSonoraMedia?.subtitle ??
    device.modelName ??
    'Devialet DOS 2';

  // Circular SVG Touch-Wheel geometry (270-degree sweep from bottom-left to bottom-right)
  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 0.75;
  const arcLength = circumference * arcFraction;
  const filledLength = arcLength * ((muted ? 0 : volume) / 100);

  function computeVolumeFromPointer(
    e: ReactPointerEvent<HTMLDivElement>,
  ): number | null {
    if (!wheelRef.current) return null;
    const rect = wheelRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    // Angle in degrees where bottom-left (-135 deg from top) is 0% and bottom-right (+135 deg) is 100%
    const degFromTop = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const clamped = Math.max(-135, Math.min(135, degFromTop));
    return Math.round(((clamped + 135) / 270) * 100);
  }

  function handleWheelPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (isPreviewMode || isBusy) return;
    wheelDraggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events without pointer capture support
    }
    const nextVol = computeVolumeFromPointer(e);
    if (nextVol !== null) {
      setDragVolume(nextVol);
    }
  }

  function handleWheelPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!wheelDraggingRef.current || isPreviewMode) return;
    const nextVol = computeVolumeFromPointer(e);
    if (nextVol !== null) {
      setDragVolume(nextVol);
    }
  }

  function handleWheelPointerEnd(e: ReactPointerEvent<HTMLDivElement>) {
    if (!wheelDraggingRef.current) return;
    wheelDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if not captured
    }
    const nextVol = computeVolumeFromPointer(e) ?? dragVolume;
    if (nextVol !== null && !isPreviewMode && !isBusy) {
      setDragVolume(nextVol);
      onCommand({ command: 'volume', volume: nextVol });
    }
  }

  return (
    <div
      data-theme="dark"
      data-remote-profile="devialet-phantom"
      className="sn-hardware-chassis relative overflow-hidden rounded-[2rem] border border-[#d4af7a]/25 bg-gradient-to-b from-[#17161a] via-[#0e0d11] to-[#08080a] text-[#f5efe6] shadow-[0_32px_90px_rgba(0,0,0,0.65)]"
    >
      {/* Subtle Champagne-Gold Architectural Halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-72 w-72 rounded-full opacity-25 blur-3xl"
        style={{
          background:
            'radial-gradient(circle, rgba(212,175,122,0.55) 0%, transparent 70%)',
        }}
      />

      {/* Top Sculptural Header */}
      <div className="relative z-10 flex items-center justify-between px-6 sm:px-8 pt-6 pb-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#d4af7a]">
            DEVIALET · PHANTOM
          </p>
          <h2 className="text-lg sm:text-xl font-light tracking-wide text-[#f5efe6] mt-0.5">
            {device.friendlyName}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${
              isPlaying
                ? 'border-[#d4af7a]/60 bg-[#d4af7a]/15 text-[#f2d6a7]'
                : 'border-white/10 bg-white/[0.04] text-white/55'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isPlaying ? 'bg-[#d4af7a] animate-pulse' : 'bg-white/35'
              }`}
            />
            {isPlaying ? 'Aktiv' : 'Standby'}
          </span>
        </div>
      </div>

      {/* Main Sculptural Stage: Phantom HBI Silhouette + Touch-Wheel */}
      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center px-6 sm:px-10 py-6">
        {/* Left: Animated Devialet Phantom Silhouette & Now Playing */}
        <div className="lg:col-span-5 flex flex-col items-center text-center space-y-5">
          {/* Sculptural Phantom Speaker SVG with pulsing HBI side bass domes */}
          <div className="relative w-52 h-36 flex items-center justify-center">
            <svg
              viewBox="0 0 240 160"
              className="w-full h-full drop-shadow-[0_16px_32px_rgba(0,0,0,0.75)]"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="phantomBody" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f7f4ee" />
                  <stop offset="55%" stopColor="#e3ddd3" />
                  <stop offset="100%" stopColor="#b8b0a4" />
                </linearGradient>
                <linearGradient id="phantomGold" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#f3d9a8" />
                  <stop offset="50%" stopColor="#c99c5b" />
                  <stop offset="100%" stopColor="#8d6834" />
                </linearGradient>
              </defs>
              {/* Left HBI Woofer Dome */}
              <ellipse
                cx="38"
                cy="80"
                rx={isPlaying ? '19' : '15'}
                ry="44"
                fill="url(#phantomGold)"
                className={isPlaying ? 'animate-pulse' : ''}
              />
              {/* Right HBI Woofer Dome */}
              <ellipse
                cx="202"
                cy="80"
                rx={isPlaying ? '19' : '15'}
                ry="44"
                fill="url(#phantomGold)"
                className={isPlaying ? 'animate-pulse' : ''}
              />
              {/* Main Sculptural Shell */}
              <rect
                x="44"
                y="24"
                width="152"
                height="112"
                rx="56"
                fill="url(#phantomBody)"
              />
              {/* Gold Side Trim Rings */}
              <rect
                x="44"
                y="32"
                width="8"
                height="96"
                rx="4"
                fill="url(#phantomGold)"
                opacity="0.85"
              />
              <rect
                x="188"
                y="32"
                width="8"
                height="96"
                rx="4"
                fill="url(#phantomGold)"
                opacity="0.85"
              />
              {/* Central Concentric Tweeter Lens */}
              <circle cx="120" cy="80" r="30" fill="#18171b" />
              <circle
                cx="120"
                cy="80"
                r="22"
                fill="none"
                stroke="#d4af7a"
                strokeWidth="1.5"
                opacity="0.7"
              />
              <circle cx="120" cy="80" r="9" fill="#2c2a31" />
            </svg>
          </div>

          <div className="space-y-1 max-w-xs">
            <p className="text-base sm:text-lg font-medium tracking-tight text-[#f5efe6] truncate">
              {displayTitle}
            </p>
            <p className="text-xs tracking-wide text-[#f5efe6]/60 truncate">
              {displayArtist}
            </p>
          </div>

          {durationSec > 0 ? (
            <div className="w-full max-w-xs space-y-1.5">
              <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#c99c5b] to-[#f3d9a8] transition-[width] duration-300"
                  style={{ width: `${String(progressPct)}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] sn-tabular text-white/45">
                <span>{formatRemoteTime(positionSec)}</span>
                <span>{formatRemoteTime(durationSec)}</span>
              </div>
            </div>
          ) : null}
        </div>

        {/* Center/Right: Iconic Circular Touch-Wheel Volume Ring */}
        <div className="lg:col-span-7 flex flex-col items-center space-y-6">
          <div
            ref={wheelRef}
            role="slider"
            tabIndex={0}
            aria-label="Devialet Phantom Lautstärkerad"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={muted ? 0 : volume}
            aria-valuetext={`${String(muted ? 0 : volume)} Prozent`}
            onPointerDown={handleWheelPointerDown}
            onPointerMove={handleWheelPointerMove}
            onPointerUp={handleWheelPointerEnd}
            onPointerCancel={handleWheelPointerEnd}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                onCommand({
                  command: 'volume',
                  volume: Math.min(100, volume + 2),
                });
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                onCommand({
                  command: 'volume',
                  volume: Math.max(0, volume - 2),
                });
              }
            }}
            className="relative w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center rounded-full select-none cursor-grab active:cursor-grabbing touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af7a]"
          >
            <svg
              viewBox="0 0 220 220"
              className="w-full h-full -rotate-[225deg]"
              aria-hidden="true"
            >
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${String(arcLength)} ${String(circumference)}`}
              />
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="#d4af7a"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${String(filledLength)} ${String(circumference)}`}
                className="transition-[stroke-dasharray] duration-200"
              />
            </svg>

            {/* Center Obsidian Glass Core */}
            <div className="pointer-events-none absolute inset-7 rounded-full border border-white/10 bg-gradient-to-b from-[#1e1d23] to-[#111015] shadow-inner flex flex-col items-center justify-center">
              <span className="text-[10px] uppercase tracking-[0.22em] text-[#d4af7a]/80">
                {muted ? 'STUMM' : 'PEGEL'}
              </span>
              <span className="text-5xl font-extralight sn-tabular tracking-tight text-[#f5efe6] mt-0.5">
                {muted ? '0' : String(volume)}
              </span>
              <span className="text-[10px] tracking-[0.2em] text-white/40 mt-0.5">
                % MAX
              </span>
            </div>
          </div>

          {/* Fine Volume & Mute Bar */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({
                  command: 'volume',
                  volume: Math.max(0, volume - 5),
                });
              }}
              className="min-h-11 min-w-11 h-11 w-11 rounded-full border border-white/12 bg-white/[0.04] hover:border-[#d4af7a]/60 text-lg font-light transition cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af7a]"
              aria-label="Leiser"
            >
              −
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'mute', muted: !muted });
              }}
              className={`inline-flex items-center gap-1.5 min-h-11 h-11 px-4 rounded-full border text-xs font-medium tracking-wide transition cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af7a] ${
                muted
                  ? 'border-[#d4af7a] bg-[#d4af7a]/20 text-[#f3d9a8]'
                  : 'border-white/12 bg-white/[0.04] text-white/75 hover:border-[#d4af7a]/50'
              }`}
            >
              {muted ? (
                <VolumeMutedIcon className="w-4 h-4" />
              ) : (
                <VolumeOnIcon className="w-4 h-4" />
              )}
              <span>{muted ? 'Stumm' : 'Ton'}</span>
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({
                  command: 'volume',
                  volume: Math.min(100, volume + 5),
                });
              }}
              className="min-h-11 min-w-11 h-11 w-11 rounded-full border border-white/12 bg-white/[0.04] hover:border-[#d4af7a]/60 text-lg font-light transition cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af7a]"
              aria-label="Lauter"
            >
              +
            </button>
          </div>

          {/* Minimalist Sculptural Transport */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'previous' });
              }}
              aria-label="Vorheriger Titel"
              className="h-11 w-11 rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <SkipBackIcon className="w-5 h-5" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: isPlaying ? 'pause' : 'play' });
              }}
              aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
              className="h-14 w-14 rounded-full bg-gradient-to-b from-[#f5efe6] to-[#d9cfc0] text-[#0c0b0e] hover:scale-105 active:scale-95 flex items-center justify-center shadow-[0_12px_32px_rgba(212,175,122,0.3)] transition cursor-pointer disabled:opacity-40"
            >
              {isPlaying ? (
                <PauseIcon className="w-6 h-6" />
              ) : (
                <PlayIcon className="w-6 h-6 ml-0.5" />
              )}
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'stop' });
              }}
              aria-label="Stopp"
              className="h-11 w-11 rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <StopIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'next' });
              }}
              aria-label="Nächster Titel"
              className="h-11 w-11 rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <SkipForwardIcon className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Quick-Cast Strip */}
      <div className="relative z-10 border-t border-white/10 bg-black/30 px-6 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
        {activeSonoraMedia ? (
          <button
            type="button"
            disabled={isBusy || isPreviewMode}
            onClick={() => {
              if (activeSonoraMedia.kind === 'track') {
                onCastTrack(activeSonoraMedia.id);
              } else {
                onCastRadio(activeSonoraMedia.id);
              }
            }}
            className="inline-flex items-center gap-2 rounded-full border border-[#d4af7a]/50 bg-[#d4af7a]/15 hover:bg-[#d4af7a]/25 px-4 py-2 text-xs font-medium text-[#f3d9a8] transition cursor-pointer disabled:opacity-40"
          >
            <PlayIcon className="w-3.5 h-3.5" />
            <span className="truncate max-w-[16rem]">
              Auf Phantom senden: {activeSonoraMedia.title}
            </span>
          </button>
        ) : (
          <span className="text-xs text-white/45">
            Wähle in Sonora einen Titel oder Sender zum direkten Übertragen.
          </span>
        )}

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
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:border-[#d4af7a]/50 px-3 py-1.5 text-[11px] text-white/80 transition cursor-pointer disabled:opacity-40"
              >
                <RadioIcon className="w-3 h-3 text-[#d4af7a]" />
                <span className="truncate max-w-[8rem]">{st.name}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
