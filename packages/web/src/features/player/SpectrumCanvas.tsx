import { useEffect, useRef, useState } from 'react';

export interface SpectrumCanvasProps {
  isPlaying: boolean;
  title: string;
  sampleSpectrumBars: (barCount?: number) => Float32Array;
  sampleWaveformData: (pointCount?: number) => Float32Array;
  accentHex?: string | undefined;
  secondaryHex?: string | undefined;
}

interface CanvasPaletteTokens {
  accent: string;
  secondary: string;
  waveStroke: string;
  gridLine: string;
  captionColor: string;
  surfaceTint: string;
}

function readThemePaletteTokens(
  host: HTMLElement | null,
  accentOverride?: string,
  secondaryOverride?: string,
): CanvasPaletteTokens {
  const fallback: CanvasPaletteTokens = {
    accent: accentOverride ?? '#fa243c',
    secondary: secondaryOverride ?? '#7928ca',
    waveStroke: 'rgba(245, 245, 247, 0.85)',
    gridLine: 'rgba(255, 255, 255, 0.08)',
    captionColor: 'rgba(161, 161, 170, 0.9)',
    surfaceTint: 'rgba(9, 9, 11, 0.35)',
  };

  if (typeof window === 'undefined' || !host) {
    return fallback;
  }

  const cs = window.getComputedStyle(host);
  const rootCs = window.getComputedStyle(document.documentElement);
  const isLight = document.documentElement.dataset.theme === 'light';

  const mesh1 =
    accentOverride ||
    cs.getPropertyValue('--sn-mesh-1').trim() ||
    rootCs.getPropertyValue('--sn-accent').trim() ||
    fallback.accent;
  const mesh2 =
    secondaryOverride ||
    cs.getPropertyValue('--sn-mesh-2').trim() ||
    fallback.secondary;
  const textPrimary =
    rootCs.getPropertyValue('--sn-text-primary').trim() ||
    (isLight ? '#1d1d1f' : '#f5f5f7');
  const textMuted =
    rootCs.getPropertyValue('--sn-text-muted').trim() ||
    (isLight ? '#6e6e73' : '#7e7e87');

  return {
    accent: mesh1,
    secondary: mesh2,
    waveStroke: textPrimary,
    gridLine: isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.08)',
    captionColor: textMuted,
    surfaceTint: isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(9, 9, 11, 0.56)',
  };
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x, y + height);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height);
  ctx.closePath();
  ctx.fill();
}

export function SpectrumCanvas({
  isPlaying,
  title,
  sampleSpectrumBars,
  sampleWaveformData,
  accentHex,
  secondaryHex,
}: SpectrumCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef<Float32Array>(new Float32Array(48));
  const [hasSignal, setHasSignal] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setPrefersReducedMotion(mq.matches);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => {
      mq.removeEventListener('change', sync);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || typeof window === 'undefined') return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = Math.max(200, container.clientWidth);
    let height = Math.max(200, container.clientHeight);
    let tokens = readThemePaletteTokens(container, accentHex, secondaryHex);

    const resizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(200, container.clientWidth);
      height = Math.max(200, container.clientHeight);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${String(width)}px`;
      canvas.style.height = `${String(height)}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      tokens = readThemePaletteTokens(container, accentHex, secondaryHex);
    };

    resizeCanvas();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resizeCanvas();
          })
        : null;
    resizeObserver?.observe(container);

    const themeObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            tokens = readThemePaletteTokens(container, accentHex, secondaryHex);
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    const barCount = 48;
    const peaks = peakHoldRef.current;
    let rafId = 0;
    let lastDrawAt = 0;
    let signalObserved = false;

    const drawFrame = (timestamp: number) => {
      const minIntervalMs = prefersReducedMotion ? 220 : isPlaying ? 16 : 90;
      if (timestamp - lastDrawAt < minIntervalMs) {
        rafId = window.requestAnimationFrame(drawFrame);
        return;
      }
      lastDrawAt = timestamp;

      const bars = sampleSpectrumBars(barCount);
      const wave = sampleWaveformData(128);

      let maxBar = 0;
      for (let i = 0; i < bars.length; i += 1) {
        const val = bars[i] ?? 0;
        if (val > maxBar) maxBar = val;
      }
      const nextSignalObserved = isPlaying && maxBar > 0.012;
      if (nextSignalObserved !== signalObserved) {
        signalObserved = nextSignalObserved;
        setHasSignal(nextSignalObserved);
      }

      ctx.clearRect(0, 0, width, height);

      const padX = 18;
      const topPad = 24;
      const bottomPad = 42;
      const plotW = Math.max(60, width - padX * 2);
      const plotH = Math.max(80, height - topPad - bottomPad);
      const waveCenterY = topPad + plotH * 0.28;
      const waveAmp = plotH * 0.16;
      const spectrumBottomY = topPad + plotH;
      const spectrumMaxH = plotH * 0.62;

      // Subtle reference horizontal guides
      ctx.strokeStyle = tokens.gridLine;
      ctx.lineWidth = 1;
      for (const ratio of [0.28, 0.65, 1]) {
        const y = Math.round(topPad + plotH * ratio) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(width - padX, y);
        ctx.stroke();
      }

      // Live oscilloscope waveform (smooth idle breath when signal isn't active)
      ctx.save();
      ctx.beginPath();
      const waveLen = Math.max(2, wave.length);
      for (let i = 0; i < waveLen; i += 1) {
        const normX = i / (waveLen - 1);
        const x = padX + normX * plotW;
        const rawSample = wave[i] ?? 0;
        const idleBreath =
          Math.sin(normX * Math.PI * 3 + timestamp * 0.0022) *
          (isPlaying ? 0.07 : 0.025);
        const sample = nextSignalObserved ? rawSample : idleBreath;
        const y = waveCenterY + sample * waveAmp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = tokens.waveStroke;
      ctx.globalAlpha = nextSignalObserved ? 0.86 : 0.42;
      ctx.lineWidth = 1.75;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      // Vertical spectrum gradient from extracted secondary to primary hue
      const barGrad = ctx.createLinearGradient(
        0,
        spectrumBottomY - spectrumMaxH,
        0,
        spectrumBottomY,
      );
      barGrad.addColorStop(0, tokens.accent);
      barGrad.addColorStop(1, tokens.secondary);

      const gap = Math.max(2, Math.floor(plotW / (barCount * 3.8)));
      const totalGap = gap * (barCount - 1);
      const barW = Math.max(2, (plotW - totalGap) / barCount);

      for (let i = 0; i < barCount; i += 1) {
        const measured = bars[i] ?? 0;
        const idleFallback = isPlaying
          ? 0.08 +
            0.06 *
              Math.abs(Math.sin(timestamp * 0.0028 + i * 0.34)) *
              Math.sin((i / (barCount - 1)) * Math.PI)
          : 0.035;
        const level = nextSignalObserved ? measured : idleFallback;
        const prevPeak = peaks[i] ?? 0;
        const decayedPeak = Math.max(level, prevPeak - 0.014);
        peaks[i] = decayedPeak;

        const barH = Math.max(3, level * spectrumMaxH);
        const x = padX + i * (barW + gap);
        const y = spectrumBottomY - barH;

        ctx.fillStyle = barGrad;
        ctx.globalAlpha = nextSignalObserved ? 0.92 : 0.38;
        drawRoundedBar(ctx, x, y, barW, barH, 3);

        // Peak-hold cap
        if (nextSignalObserved && decayedPeak > 0.04) {
          const capY = Math.max(
            topPad + 6,
            spectrumBottomY - decayedPeak * spectrumMaxH - 3,
          );
          ctx.fillStyle = tokens.waveStroke;
          ctx.globalAlpha = 0.78;
          ctx.fillRect(x, capY, barW, 2);
        }
      }
      ctx.globalAlpha = 1;

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
    };
  }, [
    accentHex,
    isPlaying,
    prefersReducedMotion,
    sampleSpectrumBars,
    sampleWaveformData,
    secondaryHex,
  ]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`Live-Spektrum und Oszilloskop für ${title}`}
      className="relative h-full w-full overflow-hidden rounded-[28px] border border-[var(--sn-border-strong)] bg-[var(--sn-bg-surface)]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          background:
            'radial-gradient(circle at 30% 25%, var(--sn-art-tint) 0%, transparent 65%), radial-gradient(circle at 75% 80%, color-mix(in srgb, var(--sn-mesh-2) 18%, transparent) 0%, transparent 65%)',
        }}
      />
      <canvas ref={canvasRef} className="relative z-10 block h-full w-full" />
      <div className="pointer-events-none absolute bottom-3 inset-x-4 z-20 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--sn-text-muted)]">
        <span className="truncate">
          {!isPlaying
            ? 'Wiedergabe pausiert'
            : hasSignal
              ? 'Live-Spektrum · 48 Bänder'
              : 'Studio-Oszilloskop aktiv'}
        </span>
        <span className="sn-tabular shrink-0 text-[var(--sn-text-secondary)]">
          FFT 512
        </span>
      </div>
    </div>
  );
}
