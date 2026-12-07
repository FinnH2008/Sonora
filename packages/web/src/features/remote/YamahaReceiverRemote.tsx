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

function volumeToReceiverDb(volume: number, muted: boolean): string {
  if (muted || volume <= 0) return '---.- dB';
  // Maps 0..100% into classic Yamaha AVR attenuation range (-80.0 dB .. +0.0 dB)
  const db = -80 + (volume / 100) * 80;
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

/**
 * Bespoke Yamaha AV Receiver / MusicCast Hi-Fi faceplate:
 * Brushed black anodized aluminum, authentic 2-line cyan/amber VFD segment display
 * with dB attenuation readout, dual machined rotary knobs (INPUT left, VOLUME right),
 * and classic AVR transport strip.
 */
export function YamahaReceiverRemote({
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
  const volume = dragVolume ?? status?.volume ?? 52;
  const muted = status?.muted ?? false;
  const positionSec = status?.positionSec ?? 0;
  const durationSec = status?.durationSec ?? 0;

  useEffect(() => {
    if (!isPointerVolumeRangeRef.current) {
      setDragVolume(null);
    }
  }, [status?.volume]);

  const displayTitle =
    status?.currentTitle ?? activeSonoraMedia?.title ?? 'NET · SONORA SERVER';
  const displayArtist =
    status?.currentArtist ??
    activeSonoraMedia?.subtitle ??
    device.modelName ??
    'MUSICCAST RECEIVER';
  const dbLabel = volumeToReceiverDb(volume, muted);

  return (
    <div
      data-theme="dark"
      data-remote-profile="yamaha-avr"
      className="sn-hardware-chassis relative overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-b from-[#1a1d22] via-[#121418] to-[#0b0c0f] text-[#e5e7eb] shadow-[0_28px_80px_rgba(0,0,0,0.7)]"
    >
      {/* Brushed Aluminum Top Bevel */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-white/10 bg-white/[0.02]">
        <div className="flex items-center gap-3">
          <span className="font-serif text-base font-bold tracking-[0.26em] text-white/90">
            YAMAHA
          </span>
          <span className="h-3.5 w-px bg-white/20" aria-hidden="true" />
          <span className="text-[11px] uppercase tracking-[0.16em] text-amber-300/85 font-semibold">
            {device.modelName ?? 'AV RECEIVER'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono text-white/50">
          <span className="rounded border border-sky-400/35 bg-sky-400/10 px-2 py-0.5 text-sky-300">
            PURE DIRECT
          </span>
          <span className="hidden sm:inline">{device.friendlyName}</span>
        </div>
      </div>

      {/* Classic Dual-Knob AVR Frontplate: INPUT Knob | VFD Window | MASTER VOLUME Knob */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center px-5 sm:px-7 py-6">
        {/* Left Machined INPUT Selector */}
        <div className="lg:col-span-3 flex flex-col items-center gap-3 order-2 lg:order-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-white/45">
            INPUT · SOURCE
          </p>
          <div className="h-20 w-20 rounded-full border-2 border-white/20 bg-gradient-to-br from-[#353942] via-[#1f2228] to-[#0f1115] shadow-[0_10px_24px_rgba(0,0,0,0.7),inset_0_1px_1px_rgba(255,255,255,0.2)] flex items-center justify-center">
            <span className="text-[10px] font-mono font-bold tracking-widest text-sky-300">
              NET
            </span>
          </div>
          <div className="w-full space-y-1.5 max-w-[14rem]">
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
                className="w-full rounded border border-sky-400/40 bg-sky-400/12 hover:bg-sky-400/20 px-2.5 py-1.5 text-[11px] font-mono text-sky-200 truncate transition cursor-pointer disabled:opacity-40"
              >
                ▶ {activeSonoraMedia.title}
              </button>
            ) : null}
            {radioStations.slice(0, 2).map((st) => (
              <button
                key={st.id}
                type="button"
                disabled={isBusy || isPreviewMode}
                onClick={() => {
                  onCastRadio(st.id);
                }}
                className="w-full inline-flex items-center gap-1.5 rounded border border-white/10 bg-white/[0.03] hover:border-amber-300/50 px-2.5 py-1.5 text-[11px] font-mono text-white/75 truncate transition cursor-pointer disabled:opacity-40"
              >
                <RadioIcon className="w-3 h-3 text-amber-300 shrink-0" />
                <span className="truncate">{st.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Center: Authentic Recessed VFD Segment Display */}
        <div className="lg:col-span-6 order-1 lg:order-2 space-y-4">
          <div className="rounded-xl border-2 border-[#2a2f38] bg-[#04070b] p-4 sm:p-5 shadow-[inset_0_6px_28px_rgba(0,0,0,0.95)] font-mono">
            {/* VFD Indicator Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] tracking-[0.16em] pb-2 border-b border-sky-400/15">
              <div className="flex items-center gap-2">
                <span className="text-sky-300 font-bold">NET</span>
                <span className="text-amber-300/90">STRAIGHT</span>
                <span className="text-sky-300/75">
                  {isPlaying ? '▶ PLAY' : '■ STOP'}
                </span>
              </div>
              {muted ? (
                <span className="text-rose-400 font-bold animate-pulse">
                  MUTE ON
                </span>
              ) : (
                <span className="text-sky-200/70 sn-tabular">
                  {formatRemoteTime(positionSec)}
                  {durationSec > 0 ? ` / ${formatRemoteTime(durationSec)}` : ''}
                </span>
              )}
            </div>

            {/* VFD Main 2-Line Readout + dB Pegel */}
            <div className="flex items-end justify-between gap-3 pt-3">
              <div className="min-w-0 flex-1">
                <p className="text-base sm:text-xl font-bold tracking-wider text-sky-200 drop-shadow-[0_0_8px_rgba(56,189,248,0.45)] truncate uppercase">
                  {displayTitle}
                </p>
                <p className="text-xs tracking-wider text-amber-200/80 truncate mt-1 uppercase">
                  {displayArtist}
                </p>
              </div>
              <div className="text-right shrink-0 pl-2 border-l border-sky-400/15">
                <span className="block text-[9px] tracking-[0.2em] text-sky-300/60">
                  VOLUME
                </span>
                <span className="text-lg sm:text-2xl font-bold sn-tabular text-sky-100 drop-shadow-[0_0_8px_rgba(56,189,248,0.5)]">
                  {dbLabel}
                </span>
              </div>
            </div>

            {/* Dual-Channel L/R VFD Level Meter */}
            <div
              aria-hidden="true"
              className="mt-3 pt-2 border-t border-sky-400/10 space-y-1"
            >
              {(['L', 'R'] as const).map((ch, idx) => (
                <div key={ch} className="flex items-center gap-2">
                  <span className="text-[9px] text-sky-300/60 w-2">{ch}</span>
                  <div className="flex-1 grid grid-cols-16 gap-0.5">
                    {Array.from({ length: 16 }).map((_, seg) => {
                      const activeSegs = isPlaying
                        ? Math.max(
                            2,
                            Math.round(
                              ((muted ? 0 : volume) / 100) *
                                (idx === 0 ? 14 : 13),
                            ),
                          )
                        : 0;
                      const lit = seg < activeSegs;
                      const color =
                        seg >= 13
                          ? 'bg-rose-400'
                          : seg >= 10
                            ? 'bg-amber-300'
                            : 'bg-sky-400';
                      return (
                        <span
                          key={seg}
                          className={`h-1.5 rounded-[1px] transition-opacity ${
                            lit ? `${color} opacity-90` : 'bg-white/[0.06]'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Brushed-Metal AVR Transport Strip */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'previous' });
              }}
              aria-label="Vorheriger Titel"
              className="h-11 px-3.5 rounded border border-white/15 bg-white/[0.04] hover:border-sky-400/60 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <SkipBackIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'play' });
              }}
              aria-label="Wiedergabe"
              className={`h-11 px-4 rounded border flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
                isPlaying
                  ? 'border-sky-400 bg-sky-400/20 text-sky-200'
                  : 'border-white/15 bg-white/[0.06] hover:border-sky-400/60'
              }`}
            >
              <PlayIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'pause' });
              }}
              aria-label="Pause"
              className="h-11 px-3.5 rounded border border-white/15 bg-white/[0.04] hover:border-sky-400/60 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <PauseIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'stop' });
              }}
              aria-label="Stopp"
              className="h-11 px-3.5 rounded border border-white/15 bg-white/[0.04] hover:border-sky-400/60 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <StopIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'next' });
              }}
              aria-label="Nächster Titel"
              className="h-11 px-3.5 rounded border border-white/15 bg-white/[0.04] hover:border-sky-400/60 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
            >
              <SkipForwardIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({ command: 'mute', muted: !muted });
              }}
              aria-label={muted ? 'Stummschaltung aufheben' : 'Stummschalten'}
              className={`h-11 px-3.5 rounded border flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
                muted
                  ? 'border-rose-400 bg-rose-400/20 text-rose-300'
                  : 'border-white/15 bg-white/[0.04] hover:border-sky-400/60'
              }`}
            >
              {muted ? (
                <VolumeMutedIcon className="w-4 h-4" />
              ) : (
                <VolumeOnIcon className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Right: Large Machined MASTER VOLUME Knob */}
        <div className="lg:col-span-3 flex flex-col items-center gap-3 order-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-white/45">
            MASTER VOLUME
          </p>
          <div className="relative h-28 w-28 rounded-full border-2 border-white/25 bg-gradient-to-br from-[#3c414b] via-[#20232a] to-[#0e1014] shadow-[0_14px_30px_rgba(0,0,0,0.75),inset_0_1px_2px_rgba(255,255,255,0.22)] flex items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute inset-2 rounded-full border border-white/10"
              style={{
                transform: `rotate(${String(-135 + ((muted ? 0 : volume) / 100) * 270)}deg)`,
              }}
            >
              <span className="block mx-auto mt-1.5 h-3 w-1 rounded-full bg-sky-300 shadow-[0_0_6px_rgba(56,189,248,0.8)]" />
            </div>
            <span className="text-xs font-mono font-bold sn-tabular text-sky-200">
              {muted ? 'MUTE' : `${String(volume)}%`}
            </span>
          </div>
          <input
            type="range"
            aria-label="Yamaha Receiver Lautstärke"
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
            className="sn-glass-range w-full max-w-[12rem] cursor-pointer touch-none"
            style={{ accentColor: '#38bdf8' }}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({
                  command: 'volume',
                  volume: Math.max(0, volume - 3),
                });
              }}
              className="min-h-10 rounded border border-white/15 bg-white/[0.04] hover:border-sky-400/60 px-3 py-1.5 text-[11px] font-mono cursor-pointer disabled:opacity-40"
            >
              − dB
            </button>
            <button
              type="button"
              disabled={isBusy || isPreviewMode}
              onClick={() => {
                onCommand({
                  command: 'volume',
                  volume: Math.min(100, volume + 3),
                });
              }}
              className="min-h-10 rounded border border-white/15 bg-white/[0.04] hover:border-sky-400/60 px-3 py-1.5 text-[11px] font-mono cursor-pointer disabled:opacity-40"
            >
              + dB
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
