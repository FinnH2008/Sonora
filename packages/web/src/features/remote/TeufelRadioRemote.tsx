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
import { formatRemoteTime, type HardwareRemoteProps } from './types.js';

/**
 * Bespoke Teufel Radio (3sixty / Radio One / Raumfeld) tabletop hardware UI:
 * Matte charcoal speaker-grille housing, Teufel Red accents, high-contrast
 * OLED dot-matrix display, and 5 physical station preset keys (1–5).
 */
export function TeufelRadioRemote({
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
  const volume = dragVolume ?? status?.volume ?? 40;
  const muted = status?.muted ?? false;
  const positionSec = status?.positionSec ?? 0;

  useEffect(() => {
    if (!isPointerVolumeRangeRef.current) {
      setDragVolume(null);
    }
  }, [status?.volume]);

  const displayTitle =
    status?.currentTitle ?? activeSonoraMedia?.title ?? 'TEUFEL RADIO BEREIT';
  const displaySub =
    status?.currentArtist ??
    activeSonoraMedia?.subtitle ??
    'Wähle eine Stationstaste 1–5';

  const presetSlots = [0, 1, 2, 3, 4].map((idx) => radioStations[idx] ?? null);

  return (
    <div
      data-theme="dark"
      data-remote-profile="teufel-radio"
      className="sn-hardware-chassis relative overflow-hidden rounded-3xl border border-[#e11d48]/35 bg-[#151619] text-[#f4f4f5] shadow-[0_28px_70px_rgba(0,0,0,0.6)]"
    >
      {/* Subtle Acoustic Grille Top Strip */}
      <div
        aria-hidden="true"
        className="h-3 w-full opacity-45"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.22) 1px, transparent 1px)',
          backgroundSize: '6px 6px',
        }}
      />

      {/* Brand Plate */}
      <div className="flex items-center justify-between px-6 pt-4 pb-3 border-b border-white/[0.07]">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#dc2626] font-black text-sm tracking-tighter text-white shadow-md shadow-red-600/30">
            T
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#f43f5e]">
              TEUFEL AUDIO · BERLIN
            </p>
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
              {device.friendlyName}
            </h2>
          </div>
        </div>
        <span className="text-[11px] font-mono text-white/45">
          {device.ipAddress}
        </span>
      </div>

      {/* Main Tabletop Frontplate: OLED Display + Rotary Dial */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 items-center">
        {/* Left/Center: Recessed OLED Dot-Matrix Display */}
        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-2xl border-2 border-[#27272a] bg-[#060709] p-4 sm:p-5 shadow-[inset_0_4px_24px_rgba(0,0,0,0.9)] font-mono">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[#f43f5e] mb-2">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isPlaying ? 'bg-[#ef4444] animate-pulse' : 'bg-white/25'
                  }`}
                />
                {isPlaying ? 'ON AIR · STREAMING' : 'BEREIT'}
              </span>
              <span className="text-white/60 sn-tabular">
                VOL {muted ? 'MUTE' : `${String(volume)}%`}
              </span>
            </div>

            <p className="text-lg sm:text-2xl font-bold tracking-tight text-white truncate">
              {displayTitle}
            </p>
            <div className="flex items-center justify-between gap-2 mt-1.5 text-xs text-white/65">
              <span className="truncate">{displaySub}</span>
              <span className="sn-tabular shrink-0 text-white/45">
                {formatRemoteTime(positionSec)}
              </span>
            </div>
          </div>

          {/* 5 Physical Station Preset Buttons (1–5) */}
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/45">
              Stationstasten 1 – 5 (Sonora Radio)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {presetSlots.map((station, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={!station || isBusy || isPreviewMode}
                  onClick={() => {
                    if (station) onCastRadio(station.id);
                  }}
                  title={
                    station ? station.name : `Taste ${String(idx + 1)} frei`
                  }
                  className={`group min-h-12 flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                    station
                      ? 'border-white/12 bg-[#1f2025] hover:border-[#ef4444]/70 hover:bg-[#27171b] active:translate-y-0.5 shadow-sm'
                      : 'border-white/[0.06] bg-white/[0.02]'
                  }`}
                >
                  <span className="text-sm font-black sn-tabular text-[#f43f5e]">
                    {String(idx + 1)}
                  </span>
                  <span className="text-[10px] text-white/75 truncate w-full mt-0.5">
                    {station ? station.name : 'Frei'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Tactile Rotary Volume Knob & Recessed Transport Keys */}
        <div className="lg:col-span-4 flex flex-col items-center justify-center gap-5 border-t lg:border-t-0 lg:border-l border-white/[0.08] pt-5 lg:pt-0 lg:pl-6">
          {/* Rotary Dial Visual + Slider */}
          <div className="flex flex-col items-center gap-3 w-full">
            <div className="relative h-28 w-28 rounded-full border-4 border-[#27272a] bg-gradient-to-br from-[#2d2e34] via-[#1c1d22] to-[#111215] shadow-[0_12px_28px_rgba(0,0,0,0.65)] flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute inset-2 rounded-full border border-white/10"
                style={{
                  transform: `rotate(${String(-135 + ((muted ? 0 : volume) / 100) * 270)}deg)`,
                }}
              >
                <span className="block mx-auto mt-1 h-2.5 w-1 rounded-full bg-[#ef4444]" />
              </div>
              <span className="text-xl font-bold sn-tabular text-white">
                {muted ? '0' : String(volume)}
              </span>
            </div>

            <div className="flex items-center gap-2 w-full max-w-[14rem]">
              <button
                type="button"
                disabled={isBusy || isPreviewMode}
                onClick={() => {
                  onCommand({ command: 'mute', muted: !muted });
                }}
                aria-label={muted ? 'Ton einschalten' : 'Stummschalten'}
                className={`min-h-11 min-w-11 h-11 w-11 rounded-lg border flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-40 ${
                  muted
                    ? 'border-[#ef4444] bg-[#ef4444]/20 text-[#fca5a5]'
                    : 'border-white/12 bg-white/[0.04] text-white/75'
                }`}
              >
                {muted ? (
                  <VolumeMutedIcon className="w-4 h-4" />
                ) : (
                  <VolumeOnIcon className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="Teufel Radio Lautstärke"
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
                style={{ accentColor: '#ef4444' }}
              />
            </div>
          </div>

          {/* Hardware Transport Keys */}
          <div className="grid grid-cols-4 gap-2 w-full max-w-[14rem]">
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'previous' });
              }}
              aria-label="Zurück"
              className="min-h-11 h-11 rounded-lg border border-white/12 bg-[#1f2025] hover:border-[#ef4444]/60 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <SkipBackIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: isPlaying ? 'pause' : 'play' });
              }}
              aria-label={isPlaying ? 'Pause' : 'Abspielen'}
              className="min-h-11 h-11 rounded-lg bg-[#dc2626] hover:bg-[#ef4444] text-white flex items-center justify-center shadow-md shadow-red-600/30 transition cursor-pointer disabled:opacity-40"
            >
              {isPlaying ? (
                <PauseIcon className="w-4 h-4" />
              ) : (
                <PlayIcon className="w-4 h-4 ml-0.5" />
              )}
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'stop' });
              }}
              aria-label="Stopp"
              className="min-h-11 h-11 rounded-lg border border-white/12 bg-[#1f2025] hover:border-[#ef4444]/60 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <StopIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'next' });
              }}
              aria-label="Weiter"
              className="min-h-11 h-11 rounded-lg border border-white/12 bg-[#1f2025] hover:border-[#ef4444]/60 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <SkipForwardIcon className="w-4 h-4" />
            </button>
          </div>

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
              className="w-full max-w-[14rem] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#ef4444]/50 bg-[#ef4444]/12 hover:bg-[#ef4444]/20 px-3 py-2 text-[11px] font-semibold text-[#fda4af] transition cursor-pointer disabled:opacity-40"
            >
              <RadioIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Aktuellen Inhalt senden</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
