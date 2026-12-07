import { type PointerEvent, useRef, useState } from 'react';
import {
  HeartIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  StopIcon,
  WaveIcon,
} from '../../components/StudioIcons.js';
import { Cover } from '../../design-system/components.js';
import { formatDurationSeconds } from '../../design-system/theme.js';
import type { AdaptiveDeviceTheme } from '../remote/remoteThemes.js';

export interface HardwareBrandPlayerStageProps {
  brand: Exclude<AdaptiveDeviceTheme, 'sonora'>;
  title: string;
  subtitle: string;
  coverFallbackText: string;
  coverUrl?: string | null | undefined;
  isPlaying: boolean;
  isFavorite: boolean;
  onToggleFavorite?: (() => void) | undefined;
  qualityLabel: string;
  onOpenSignalPath: () => void;
  currentTimeSec: number;
  durationSec: number;
  onSeekSeconds: (seconds: number) => void;
  volumePercent: number;
  isMuted: boolean;
  onSetVolumePercent: (percent: number) => void;
  onToggleMute: () => void;
  onTogglePlay: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onStop: () => void;
}

export function HardwareBrandPlayerStage({
  brand,
  title,
  subtitle,
  coverFallbackText,
  coverUrl,
  isPlaying,
  isFavorite,
  onToggleFavorite,
  qualityLabel,
  onOpenSignalPath,
  currentTimeSec,
  durationSec,
  onSeekSeconds,
  volumePercent,
  isMuted,
  onSetVolumePercent,
  onToggleMute,
  onTogglePlay,
  onPrevious,
  onNext,
  onStop,
}: HardwareBrandPlayerStageProps) {
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const [dragSeekSec, setDragSeekSec] = useState<number | null>(null);
  const dragVolumeRef = useRef<number | null>(null);
  const dragSeekRef = useRef<number | null>(null);
  const isPointerVolumeRangeRef = useRef(false);
  const isPointerSeekRangeRef = useRef(false);
  const lastRingVolRef = useRef<number>(volumePercent);
  const ringRectRef = useRef<DOMRect | null>(null);
  const pillarRectRef = useRef<DOMRect | null>(null);

  const safeDuration = Math.max(1, durationSec);

  const updateDragVolume = (nextVol: number, immediateIfTap = false) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    dragVolumeRef.current = clamped;
    setDragVolume(clamped);
    if (immediateIfTap && !isPointerVolumeRangeRef.current) {
      dragVolumeRef.current = null;
      setDragVolume(null);
      onSetVolumePercent(clamped);
    }
  };

  const commitDragVolume = (explicitVal?: number) => {
    isPointerVolumeRangeRef.current = false;
    const pending = explicitVal ?? dragVolumeRef.current;
    if (pending === null) return;
    const clamped = Math.max(0, Math.min(100, Math.round(pending)));
    dragVolumeRef.current = null;
    setDragVolume(null);
    onSetVolumePercent(clamped);
  };

  const updateDragSeek = (nextSec: number, immediateIfTap = false) => {
    const clamped = Math.max(0, Math.min(safeDuration, nextSec));
    dragSeekRef.current = clamped;
    setDragSeekSec(clamped);
    if (immediateIfTap && !isPointerSeekRangeRef.current) {
      dragSeekRef.current = null;
      setDragSeekSec(null);
      onSeekSeconds(clamped);
    }
  };

  const commitDragSeek = (explicitVal?: number) => {
    isPointerSeekRangeRef.current = false;
    const pending = explicitVal ?? dragSeekRef.current;
    if (pending === null) return;
    const clamped = Math.max(0, Math.min(safeDuration, pending));
    dragSeekRef.current = null;
    setDragSeekSec(null);
    onSeekSeconds(clamped);
  };

  const effectiveVol = isMuted ? 0 : (dragVolume ?? volumePercent);
  const effectiveTime = dragSeekSec ?? currentTimeSec;
  const elapsedLabel = formatDurationSeconds(effectiveTime);
  const remainLabel = `-${formatDurationSeconds(Math.max(0, safeDuration - effectiveTime))}`;

  const renderArtwork = (className: string) => (
    <Cover
      title={title}
      subtitle={subtitle || coverFallbackText}
      src={coverUrl ?? null}
      size="lg"
      className={`w-full h-full ${className}`}
    />
  );

  // ── 1. DEVIALET PHANTOM II — Directly Draggable 360° Gold Rotary Volume Ring (0%/100% End-Stops)
  if (brand === 'devialet') {
    const cx = 132;
    const cy = 132;
    const r = 114;
    const circ = 2 * Math.PI * r;
    const dashOffset = circ * (1 - effectiveVol / 100);
    const angleRad = ((effectiveVol / 100) * 360 - 90) * (Math.PI / 180);
    const kx = cx + r * Math.cos(angleRad);
    const ky = cy + r * Math.sin(angleRad);

    const computeAngleVol = (
      clientX: number,
      clientY: number,
      isInitial: boolean,
    ) => {
      const rect = ringRectRef.current;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      if (deg < 0) deg += 360;
      let nextVol = Math.max(0, Math.min(100, Math.round((deg / 360) * 100)));
      if (!isInitial) {
        if (lastRingVolRef.current >= 80 && nextVol <= 20) nextVol = 100;
        else if (lastRingVolRef.current <= 20 && nextVol >= 80) nextVol = 0;
      }
      lastRingVolRef.current = nextVol;
      updateDragVolume(nextVol);
    };

    const handleRingDown = (e: PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      isPointerVolumeRangeRef.current = true;
      ringRectRef.current = e.currentTarget.getBoundingClientRect();
      lastRingVolRef.current = effectiveVol;
      e.currentTarget.setPointerCapture(e.pointerId);
      computeAngleVol(e.clientX, e.clientY, true);
    };

    const handleRingMove = (e: PointerEvent<HTMLDivElement>) => {
      if (dragVolumeRef.current === null) return;
      e.stopPropagation();
      computeAngleVol(e.clientX, e.clientY, false);
    };

    const handleRingUp = (e: PointerEvent<HTMLDivElement>) => {
      if (dragVolumeRef.current === null) return;
      e.stopPropagation();
      commitDragVolume();
    };

    const handleRingCancel = (e: PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      isPointerVolumeRangeRef.current = false;
      dragVolumeRef.current = null;
      setDragVolume(null);
    };

    return (
      <div
        data-theme="dark"
        className="sn-hardware-chassis flex-1 min-h-0 max-w-md lg:max-w-4xl w-full mx-auto rounded-[2rem] border border-[#d4af37]/30 bg-gradient-to-b from-[#17161a] via-[#0e0d11] to-[#08080a] p-5 sm:p-7 text-[#f5efe6] shadow-[0_24px_70px_rgba(0,0,0,0.6)] flex flex-col justify-between gap-4 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-center"
      >
        <div className="flex flex-col items-center justify-center min-h-0 gap-2">
          <div className="text-center shrink-0">
            <span
              className="text-[10px] font-semibold uppercase tracking-[0.26em]"
              style={{ color: '#d4af37' }}
            >
              DEVIALET · PHANTOM II
            </span>
          </div>

          <div
            data-no-sheet-swipe="true"
            role="slider"
            tabIndex={0}
            aria-label="Devialet Lautstärkering"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={effectiveVol}
            aria-valuetext={`${String(effectiveVol)} Prozent`}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault();
                onSetVolumePercent(Math.min(100, effectiveVol + 2));
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault();
                onSetVolumePercent(Math.max(0, effectiveVol - 2));
              } else if (e.key === 'PageUp') {
                e.preventDefault();
                onSetVolumePercent(Math.min(100, effectiveVol + 10));
              } else if (e.key === 'PageDown') {
                e.preventDefault();
                onSetVolumePercent(Math.max(0, effectiveVol - 10));
              }
            }}
            onPointerDown={handleRingDown}
            onPointerMove={handleRingMove}
            onPointerUp={handleRingUp}
            onPointerCancel={handleRingCancel}
            className="relative w-[224px] h-[224px] sm:w-[252px] sm:h-[252px] lg:w-[280px] lg:h-[280px] shrink-0 flex items-center justify-center rounded-full touch-none select-none cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]"
          >
            {isPlaying ? (
              <div
                className="sn-devialet-ripple absolute inset-3 rounded-full pointer-events-none"
                style={{ border: '1.5px solid rgba(212,175,55,0.4)' }}
              />
            ) : null}
            <svg
              className="absolute inset-0 w-full h-full"
              viewBox="0 0 264 264"
            >
              <circle
                cx={cx}
                cy={cy}
                r={126}
                fill="none"
                stroke="rgba(212,175,55,0.22)"
                strokeWidth="1"
                strokeDasharray="1.5 6.5"
              />
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke="rgba(212,175,55,0.14)"
                strokeWidth="10"
              />
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke="#d4af37"
                strokeWidth="6.5"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${String(cx)} ${String(cy)})`}
                style={{ filter: 'drop-shadow(0 0 6px rgba(212,175,55,0.55))' }}
              />
              <circle cx={kx} cy={ky} r={13} fill="rgba(212,175,55,0.22)" />
              <circle
                cx={kx}
                cy={ky}
                r={7.5}
                fill="#faf6ee"
                stroke="#d4af37"
                strokeWidth="2.5"
              />
            </svg>
            <div
              className="w-[154px] h-[154px] sm:w-[176px] sm:h-[176px] lg:w-[194px] lg:h-[194px] rounded-full overflow-hidden shadow-2xl pointer-events-none transition-transform duration-500"
              style={{
                transform: `scale(${isPlaying ? 1 : 0.9})`,
                boxShadow:
                  '0 0 0 1px rgba(212,175,55,0.45), 0 20px 50px rgba(0,0,0,0.75)',
              }}
            >
              {renderArtwork('rounded-full')}
            </div>
          </div>

          <div className="mt-1 flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onSetVolumePercent(Math.max(0, effectiveVol - 5))}
              className="min-h-11 min-w-11 w-11 h-11 rounded-full text-sm font-semibold active:scale-90 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]"
              style={{
                border: '1px solid rgba(212,175,55,0.3)',
                color: '#d4af37',
              }}
              aria-label="Leiser"
            >
              −
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="min-h-11 px-3 rounded-full text-[11px] uppercase tracking-[0.2em] tabular-nums min-w-[116px] text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]"
              style={{ color: '#d4af37' }}
            >
              {isMuted ? 'STUMM' : `PEGEL · ${String(effectiveVol)} %`}
            </button>
            <button
              type="button"
              onClick={() =>
                onSetVolumePercent(Math.min(100, effectiveVol + 5))
              }
              className="min-h-11 min-w-11 w-11 h-11 rounded-full text-sm font-semibold active:scale-90 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]"
              style={{
                border: '1px solid rgba(212,175,55,0.3)',
                color: '#d4af37',
              }}
              aria-label="Lauter"
            >
              +
            </button>
          </div>
        </div>

        <div className="space-y-4 shrink-0 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div
                className="text-[22px] lg:text-[26px] leading-tight truncate"
                style={{
                  fontFamily: "'Didot', 'Bodoni MT', Georgia, serif",
                  color: '#faf6ee',
                }}
              >
                {title}
              </div>
              <div
                className="text-xs lg:text-sm mt-0.5 truncate"
                style={{ color: 'rgba(235,224,204,0.68)' }}
              >
                {subtitle}
              </div>
            </div>
            {onToggleFavorite ? (
              <button
                type="button"
                onClick={onToggleFavorite}
                className="min-h-10 min-w-10 w-10 h-10 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]"
                style={{
                  border: '1px solid rgba(212,175,55,0.3)',
                  color: isFavorite ? '#d4af37' : 'rgba(235,224,204,0.5)',
                }}
                aria-label="Favorit umschalten"
              >
                <HeartIcon className="w-4 h-4" filled={isFavorite} />
              </button>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={safeDuration}
              value={Math.min(safeDuration, Math.round(effectiveTime))}
              onPointerDown={() => {
                isPointerSeekRangeRef.current = true;
              }}
              onChange={(e) => updateDragSeek(Number(e.target.value), true)}
              onPointerUp={(e) => commitDragSeek(Number(e.currentTarget.value))}
              onPointerCancel={() => {
                isPointerSeekRangeRef.current = false;
                dragSeekRef.current = null;
                setDragSeekSec(null);
              }}
              onBlur={() => commitDragSeek()}
              onKeyUp={(e) => commitDragSeek(Number(e.currentTarget.value))}
              aria-label="Wiedergabeposition"
              className="sn-glass-range w-full cursor-pointer touch-none"
            />
            <div
              className="flex items-center justify-between text-[10.5px] tabular-nums"
              style={{ color: 'rgba(235,224,204,0.62)' }}
            >
              <span>{elapsedLabel}</span>
              <button
                type="button"
                onClick={onOpenSignalPath}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold active:scale-95 transition cursor-pointer"
                style={{
                  border: '1px solid rgba(212,175,55,0.4)',
                  background: 'rgba(212,175,55,0.1)',
                  color: '#d4af37',
                }}
              >
                <WaveIcon className="w-3 h-3" />
                <span>{qualityLabel}</span>
              </button>
              <span>{remainLabel}</span>
            </div>
          </div>

          <div className="flex items-center justify-center gap-7">
            <button
              type="button"
              onClick={onPrevious}
              className="w-11 h-11 rounded-full flex items-center justify-center active:scale-90 transition cursor-pointer"
              style={{
                border: '1px solid rgba(212,175,55,0.3)',
                color: '#faf6ee',
              }}
              aria-label="Vorheriger Titel"
            >
              <SkipBackIcon className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="w-14 h-14 rounded-full flex items-center justify-center active:scale-90 transition cursor-pointer"
              style={{
                background: '#d4af37',
                color: '#0b0a09',
                boxShadow: '0 0 28px rgba(212,175,55,0.35)',
              }}
              aria-label={isPlaying ? 'Pause' : 'Abspielen'}
            >
              {isPlaying ? (
                <PauseIcon className="w-6 h-6" />
              ) : (
                <PlayIcon className="w-6 h-6" />
              )}
            </button>
            <button
              type="button"
              onClick={onNext}
              className="w-11 h-11 rounded-full flex items-center justify-center active:scale-90 transition cursor-pointer"
              style={{
                border: '1px solid rgba(212,175,55,0.3)',
                color: '#faf6ee',
              }}
              aria-label="Nächster Titel"
            >
              <SkipForwardIcon className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 2. YAMAHA RX-V477 — Amber VFD Fluorescence Display + Brushed Aluminum Rotary Volume Dial
  if (brand === 'yamaha') {
    const dbVal = (-60 + effectiveVol * 0.6).toFixed(1);
    const rotDeg = -135 + (effectiveVol / 100) * 270;

    return (
      <div
        data-theme="dark"
        className="sn-hardware-chassis flex-1 min-h-0 max-w-md lg:max-w-4xl w-full mx-auto rounded-2xl border border-white/15 bg-gradient-to-b from-[#1a1d22] via-[#121418] to-[#0b0c0f] p-4 sm:p-6 text-[#e5e7eb] shadow-[0_24px_70px_rgba(0,0,0,0.65)] flex flex-col justify-between gap-4 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-center"
      >
        <div
          className="rounded-[6px] p-3.5 sm:p-4 space-y-2.5 shrink-0 min-w-0"
          style={{
            background: '#060708',
            border: '1px solid rgba(255,255,255,0.14)',
            boxShadow: 'inset 0 2px 12px rgba(0,0,0,0.9)',
          }}
        >
          <div
            className="flex items-center justify-between text-[10px] font-mono tracking-widest"
            style={{ color: '#f59e0b' }}
          >
            <span>UPnP · NET AUDIO</span>
            <button
              type="button"
              onClick={onOpenSignalPath}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[9.5px] font-bold active:scale-95 transition cursor-pointer"
              style={{
                border: '1px solid rgba(245,158,11,0.45)',
                background: 'rgba(245,158,11,0.12)',
                color: '#fbbf24',
              }}
            >
              <WaveIcon className="w-3 h-3" />
              <span>{qualityLabel.toUpperCase()}</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-[4px] overflow-hidden shrink-0"
              style={{ border: '1px solid rgba(245,158,11,0.35)' }}
            >
              {renderArtwork('rounded-[3px]')}
            </div>
            <div className="min-w-0 flex-1 font-mono">
              <div
                className="text-[15px] font-bold truncate"
                style={{
                  color: '#fbbf24',
                  textShadow: '0 0 10px rgba(245,158,11,0.45)',
                }}
              >
                {title.toUpperCase()}
              </div>
              <div
                className="text-[11px] truncate mt-0.5"
                style={{ color: 'rgba(245,158,11,0.72)' }}
              >
                {subtitle}
              </div>
              <div
                className="text-[10px] mt-1 flex items-center justify-between"
                style={{ color: 'rgba(245,158,11,0.62)' }}
              >
                <span>
                  {elapsedLabel} / {remainLabel}
                </span>
                <span>{isPlaying ? '▶ PLAY' : '❚❚ PAUSE'}</span>
              </div>
            </div>
          </div>

          <div
            className="space-y-1 pt-0.5 font-mono text-[8px]"
            style={{ color: 'rgba(245,158,11,0.55)' }}
          >
            <div className="flex items-center gap-2">
              <span>L</span>
              <div
                className="flex-1 h-1 rounded-full overflow-hidden"
                style={{ background: 'rgba(245,158,11,0.14)' }}
              >
                <div
                  className={`h-full rounded-full ${isPlaying ? 'sn-vfd-meter-bar' : ''}`}
                  style={{
                    width: isPlaying ? '84%' : '8%',
                    background: 'linear-gradient(90deg, #f59e0b, #fde047)',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span>R</span>
              <div
                className="flex-1 h-1 rounded-full overflow-hidden"
                style={{ background: 'rgba(245,158,11,0.14)' }}
              >
                <div
                  className={`h-full rounded-full ${isPlaying ? 'sn-vfd-meter-bar' : ''}`}
                  style={{
                    width: isPlaying ? '78%' : '8%',
                    animationDelay: '240ms',
                    background: 'linear-gradient(90deg, #f59e0b, #fde047)',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 min-w-0">
          <div className="flex flex-col items-center justify-center py-1 min-h-0">
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() =>
                  onSetVolumePercent(Math.max(0, effectiveVol - 5))
                }
                className="w-11 h-11 rounded-[6px] font-mono text-lg font-bold active:scale-95 transition cursor-pointer"
                style={{
                  background: '#1c2026',
                  border: '1px solid rgba(255,255,255,0.14)',
                }}
                aria-label="Leiser"
              >
                −
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                className="relative w-32 h-32 rounded-full flex items-center justify-center active:scale-95 transition cursor-pointer"
                style={{
                  background:
                    'radial-gradient(circle at 35% 30%, #323740, #14171b 72%)',
                  boxShadow:
                    'inset 0 2px 4px rgba(255,255,255,0.2), 0 14px 34px rgba(0,0,0,0.75)',
                  border: '2px solid rgba(255,255,255,0.1)',
                }}
                title="Stummschalten"
              >
                <div
                  className="absolute inset-2 rounded-full"
                  style={{
                    transform: `rotate(${String(rotDeg)}deg)`,
                    transition: 'transform 0.08s linear',
                  }}
                >
                  <span
                    className="block w-1.5 h-3.5 rounded-full mx-auto mt-1"
                    style={{
                      background: '#f59e0b',
                      boxShadow: '0 0 8px #f59e0b',
                    }}
                  />
                </div>
                <div className="text-center font-mono">
                  <div
                    className="text-[16px] font-bold tabular-nums"
                    style={{ color: '#fbbf24' }}
                  >
                    {isMuted ? 'MUTE' : `${dbVal} dB`}
                  </div>
                  <div
                    className="text-[9px] tracking-widest mt-0.5"
                    style={{ color: 'rgba(255,255,255,0.45)' }}
                  >
                    {effectiveVol} %
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetVolumePercent(Math.min(100, effectiveVol + 5))
                }
                className="w-11 h-11 rounded-[6px] font-mono text-lg font-bold active:scale-95 transition cursor-pointer"
                style={{
                  background: '#1c2026',
                  border: '1px solid rgba(255,255,255,0.14)',
                }}
                aria-label="Lauter"
              >
                +
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={effectiveVol}
              onPointerDown={() => {
                isPointerVolumeRangeRef.current = true;
              }}
              onChange={(e) => updateDragVolume(Number(e.target.value), true)}
              onPointerUp={(e) =>
                commitDragVolume(Number(e.currentTarget.value))
              }
              onPointerCancel={() => {
                isPointerVolumeRangeRef.current = false;
                dragVolumeRef.current = null;
                setDragVolume(null);
              }}
              onBlur={() => commitDragVolume()}
              onKeyUp={(e) => commitDragVolume(Number(e.currentTarget.value))}
              aria-label="Yamaha Lautstärke"
              className="sn-glass-range w-56 mt-3.5 cursor-pointer touch-none"
            />
          </div>

          <div className="space-y-2.5 shrink-0">
            <div
              className="flex items-center gap-2.5 font-mono text-[10px]"
              style={{ color: 'rgba(245,158,11,0.75)' }}
            >
              <span>{elapsedLabel}</span>
              <input
                type="range"
                min={0}
                max={safeDuration}
                value={Math.min(safeDuration, Math.round(effectiveTime))}
                onPointerDown={() => {
                  isPointerSeekRangeRef.current = true;
                }}
                onChange={(e) => updateDragSeek(Number(e.target.value), true)}
                onPointerUp={(e) =>
                  commitDragSeek(Number(e.currentTarget.value))
                }
                onPointerCancel={() => {
                  isPointerSeekRangeRef.current = false;
                  dragSeekRef.current = null;
                  setDragSeekSec(null);
                }}
                onBlur={() => commitDragSeek()}
                onKeyUp={(e) => commitDragSeek(Number(e.currentTarget.value))}
                aria-label="Wiedergabeposition"
                className="sn-glass-range flex-1 cursor-pointer touch-none"
              />
              <span>{remainLabel}</span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              <button
                type="button"
                onClick={onPrevious}
                className="py-3 rounded-[5px] flex items-center justify-center active:scale-95 transition cursor-pointer"
                style={{
                  background: '#1a1e24',
                  border: '1px solid rgba(255,255,255,0.12)',
                }}
                aria-label="Vorheriger Titel"
              >
                <SkipBackIcon className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className="py-3 rounded-[5px] flex items-center justify-center active:scale-95 transition cursor-pointer"
                style={{ background: '#f59e0b', color: '#090a0c' }}
                aria-label={isPlaying ? 'Pause' : 'Abspielen'}
              >
                {isPlaying ? (
                  <PauseIcon className="w-5 h-5" />
                ) : (
                  <PlayIcon className="w-5 h-5" />
                )}
              </button>
              <button
                type="button"
                onClick={onStop}
                className="py-3 rounded-[5px] flex items-center justify-center active:scale-95 transition cursor-pointer"
                style={{
                  background: '#1a1e24',
                  border: '1px solid rgba(255,255,255,0.12)',
                }}
                aria-label="Stopp"
              >
                <StopIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onNext}
                className="py-3 rounded-[5px] flex items-center justify-center active:scale-95 transition cursor-pointer"
                style={{
                  background: '#1a1e24',
                  border: '1px solid rgba(255,255,255,0.12)',
                }}
                aria-label="Nächster Titel"
              >
                <SkipForwardIcon className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={onToggleFavorite}
                className="py-3 rounded-[5px] flex items-center justify-center active:scale-95 transition cursor-pointer"
                style={{
                  background: '#1a1e24',
                  border: '1px solid rgba(255,255,255,0.12)',
                  color: isFavorite ? '#f59e0b' : 'rgba(255,255,255,0.5)',
                }}
                aria-label="Favorit umschalten"
              >
                <HeartIcon className="w-4 h-4" filled={isFavorite} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── 3. TEUFEL 3SIXTY — Asymmetric Berlin-Industrial Perforated Grille + Directly Draggable 16-Segment Vertical Red LED Pillar
  const ledSegments = 16;
  const litCount = isMuted ? 0 : Math.round((effectiveVol / 100) * ledSegments);

  const applyPillarY = (clientY: number) => {
    const rect = pillarRectRef.current;
    if (!rect || rect.height <= 0) return;
    const ratio = Math.max(
      0,
      Math.min(1, 1 - (clientY - rect.top) / rect.height),
    );
    updateDragVolume(Math.round(ratio * 100));
  };

  const handlePillarDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    isPointerVolumeRangeRef.current = true;
    pillarRectRef.current = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    applyPillarY(e.clientY);
  };

  const handlePillarMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragVolumeRef.current === null) return;
    e.stopPropagation();
    applyPillarY(e.clientY);
  };

  const handlePillarUp = (e: PointerEvent<HTMLDivElement>) => {
    if (dragVolumeRef.current === null) return;
    e.stopPropagation();
    commitDragVolume();
  };

  const handlePillarCancel = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    isPointerVolumeRangeRef.current = false;
    dragVolumeRef.current = null;
    setDragVolume(null);
  };

  return (
    <div
      data-theme="dark"
      className="sn-hardware-chassis flex-1 min-h-0 max-w-md lg:max-w-4xl w-full mx-auto rounded-3xl border border-[#e30613]/35 bg-[#111215] p-4 sm:p-6 text-[#f4f4f5] shadow-[0_24px_70px_rgba(0,0,0,0.65)] flex flex-col justify-between gap-4"
    >
      <div className="flex items-center justify-between shrink-0">
        <div className="inline-flex items-center gap-2">
          <span
            className="px-2 py-0.5 rounded-[4px] text-[10px] font-black uppercase tracking-[0.18em] text-white"
            style={{ background: '#e30613' }}
          >
            TEUFEL
          </span>
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--sn-text-secondary)]">
            3SIXTY · BERLIN
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenSignalPath}
          className="inline-flex items-center gap-1 text-[10px] px-2.5 py-0.5 rounded-[4px] font-extrabold active:scale-95 transition cursor-pointer"
          style={{
            border: '1px solid rgba(227,6,19,0.45)',
            background: 'rgba(227,6,19,0.16)',
            color: '#ff4d57',
          }}
        >
          <WaveIcon className="w-3 h-3" />
          <span>{qualityLabel}</span>
        </button>
      </div>

      <div className="flex-1 flex flex-col lg:grid lg:grid-cols-2 lg:gap-8 lg:items-center gap-3 min-h-0">
        <div className="flex-1 flex items-stretch gap-3.5 py-1 min-h-0">
          <div
            className={`flex-1 flex flex-col justify-between rounded-[14px] p-3 min-w-0 ${
              isPlaying ? 'sn-teufel-pulse' : ''
            }`}
            style={{
              background:
                'radial-gradient(rgba(255,255,255,0.065) 1px, transparent 1px), #131518',
              backgroundSize: '6px 6px',
              border: '1px solid rgba(255,255,255,0.09)',
              borderTop: '2px solid #e30613',
            }}
          >
            <div className="flex-1 flex items-center justify-center min-h-0 py-1">
              <div
                className="w-full max-w-[186px] aspect-square rounded-[10px] overflow-hidden shadow-2xl transition-transform duration-500"
                style={{
                  transform: `scale(${isPlaying ? 1 : 0.93})`,
                  boxShadow:
                    '0 0 0 1px rgba(227,6,19,0.35), 0 18px 40px rgba(0,0,0,0.7)',
                }}
              >
                {renderArtwork('rounded-[10px]')}
              </div>
            </div>
            <div className="pt-2 flex items-end justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-[17px] font-black uppercase tracking-tight leading-tight truncate text-white">
                  {title}
                </div>
                <div className="text-[11.5px] truncate mt-0.5 text-white/65">
                  {subtitle}
                </div>
              </div>
              {onToggleFavorite ? (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  className="w-8 h-8 rounded-[6px] flex items-center justify-center shrink-0 active:scale-90 transition cursor-pointer"
                  style={{
                    background: '#202328',
                    color: isFavorite ? '#e30613' : 'rgba(255,255,255,0.45)',
                  }}
                  aria-label="Favorit umschalten"
                >
                  <HeartIcon className="w-4 h-4" filled={isFavorite} />
                </button>
              ) : null}
            </div>
          </div>

          <div
            className="w-[68px] shrink-0 rounded-[14px] p-2.5 flex flex-col items-center justify-between"
            style={{
              background: '#131518',
              border: '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <div
              className="text-[11px] font-black font-mono tabular-nums"
              style={{ color: '#e30613' }}
            >
              {isMuted ? 'MUTE' : `${String(effectiveVol)}%`}
            </div>
            <div
              data-no-sheet-swipe="true"
              role="slider"
              tabIndex={0}
              aria-label="Teufel Lautstärkeregler"
              aria-orientation="vertical"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={effectiveVol}
              aria-valuetext={`${String(effectiveVol)} Prozent`}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                  e.preventDefault();
                  onSetVolumePercent(Math.min(100, effectiveVol + 2));
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  onSetVolumePercent(Math.max(0, effectiveVol - 2));
                } else if (e.key === 'PageUp') {
                  e.preventDefault();
                  onSetVolumePercent(Math.min(100, effectiveVol + 10));
                } else if (e.key === 'PageDown') {
                  e.preventDefault();
                  onSetVolumePercent(Math.max(0, effectiveVol - 10));
                }
              }}
              onPointerDown={handlePillarDown}
              onPointerMove={handlePillarMove}
              onPointerUp={handlePillarUp}
              onPointerCancel={handlePillarCancel}
              className="flex-1 w-full my-2 flex flex-col justify-between gap-[3px] cursor-ns-resize touch-none select-none py-0.5 min-h-[11rem] rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e30613]"
              title="Hoch/runter ziehen für Lautstärke"
            >
              {Array.from({ length: ledSegments }).map((_, i) => {
                const segIdx = ledSegments - 1 - i;
                const lit = segIdx < litCount;
                const hot = segIdx >= 13;
                return (
                  <div
                    key={segIdx}
                    className="w-full flex-1 rounded-[2px] transition-colors duration-75"
                    style={{
                      background: lit
                        ? hot
                          ? '#ff4d57'
                          : '#e30613'
                        : 'rgba(255,255,255,0.08)',
                      boxShadow: lit ? '0 0 8px rgba(227,6,19,0.55)' : 'none',
                    }}
                  />
                );
              })}
            </div>
            <button
              type="button"
              onClick={onToggleMute}
              className="w-full py-1 rounded-[5px] text-[9px] font-extrabold uppercase tracking-wider active:scale-95 transition cursor-pointer"
              style={{
                background: isMuted ? '#e30613' : '#23262b',
                color: '#ffffff',
              }}
            >
              {isMuted ? 'AN' : 'MUTE'}
            </button>
          </div>
        </div>

        <div className="space-y-4 shrink-0 min-w-0">
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={safeDuration}
              value={Math.min(safeDuration, Math.round(effectiveTime))}
              onPointerDown={() => {
                isPointerSeekRangeRef.current = true;
              }}
              onChange={(e) => updateDragSeek(Number(e.target.value), true)}
              onPointerUp={(e) => commitDragSeek(Number(e.currentTarget.value))}
              onPointerCancel={() => {
                isPointerSeekRangeRef.current = false;
                dragSeekRef.current = null;
                setDragSeekSec(null);
              }}
              onBlur={() => commitDragSeek()}
              onKeyUp={(e) => commitDragSeek(Number(e.currentTarget.value))}
              aria-label="Wiedergabeposition"
              className="sn-glass-range w-full cursor-pointer touch-none"
            />
            <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[var(--sn-text-secondary)]">
              <span>{elapsedLabel}</span>
              <span>{remainLabel}</span>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={onPrevious}
              className="py-3 rounded-[8px] flex items-center justify-center active:scale-95 transition cursor-pointer"
              style={{
                background: '#1c1f24',
                border: '1px solid rgba(255,255,255,0.1)',
              }}
              aria-label="Vorheriger Titel"
            >
              <SkipBackIcon className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="col-span-2 py-3 rounded-[8px] flex items-center justify-center text-white active:scale-95 transition cursor-pointer"
              style={{
                background: '#e30613',
                boxShadow: '0 0 20px rgba(227,6,19,0.35)',
              }}
              aria-label={isPlaying ? 'Pause' : 'Abspielen'}
            >
              {isPlaying ? (
                <PauseIcon className="w-6 h-6" />
              ) : (
                <PlayIcon className="w-6 h-6" />
              )}
            </button>
            <button
              type="button"
              onClick={onStop}
              className="py-3 rounded-[8px] flex items-center justify-center active:scale-95 transition cursor-pointer"
              style={{
                background: '#1c1f24',
                border: '1px solid rgba(255,255,255,0.1)',
              }}
              aria-label="Stopp"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="6" width="12" height="12" rx="1.5" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onNext}
              className="py-3 rounded-[8px] flex items-center justify-center active:scale-95 transition cursor-pointer"
              style={{
                background: '#1c1f24',
                border: '1px solid rgba(255,255,255,0.1)',
              }}
              aria-label="Nächster Titel"
            >
              <SkipForwardIcon className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
