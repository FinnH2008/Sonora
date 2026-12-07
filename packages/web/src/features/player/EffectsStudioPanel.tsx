import {
  type AudioEffectPresetDefinition,
  BUILT_IN_AUDIO_PRESETS,
  BUILT_IN_TEN_BAND_EQ_PRESETS,
  type BuiltInAudioPresetId,
  clampNumberToRange,
  type CustomAudioPreset,
  getBuiltInAudioPresetEntry,
  TEN_BAND_EQ_FREQUENCIES,
  type TenBandEqState,
} from '@sonora/core';
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  ChevronDownIcon,
  EditIcon,
  HeadphonesIcon,
  SlidersIcon,
  TrashIcon,
  WaveIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  IconButton,
  Input,
  Slider,
  StatusBadge,
  Switch,
} from '../../design-system/components.js';
import {
  computeEqFrequencyResponseCurve,
  DEFAULT_TEN_BAND_EQ_STATE,
  type PlatformAudioCapabilities,
  type ResolvedAudioGraphSpec,
  resolveInteractiveEqNode,
} from '../../player/effects-engine.js';
import {
  formatPresetParameterValue,
  getLocalizedAudioPresetMeta,
  getLocalizedPresetParameterLabel,
} from '../../utils/i18n.js';
import type { EqPresetCategory } from './types.js';

export interface EffectsStudioPanelProps {
  trackId: string;
  isPlaying: boolean;
  activePreset: AudioEffectPresetDefinition;
  activeCustomPresetId: string | null;
  customPresets: readonly CustomAudioPreset[];
  effectIntensityPercent: number;
  isEffectBypassed: boolean;
  resolvedEffectSpec: ResolvedAudioGraphSpec;
  platformCaps: PlatformAudioCapabilities;
  sampleSpectrumBars: (barCount?: number) => Float32Array;
  tenBandEq?: TenBandEqState | undefined;
  onSetTenBandEq?:
    | ((
        next: TenBandEqState | ((prev: TenBandEqState) => TenBandEqState),
      ) => void)
    | undefined;
  onApplyTenBandEqPreset?: ((presetId: string) => void) | undefined;
  onSelectBuiltInPreset: (presetId: BuiltInAudioPresetId) => void;
  onSelectCustomPreset: (preset: CustomAudioPreset) => void;
  onUpdatePresetParameter: (key: string, value: number) => void;
  onNudgeEqNode: (deltaX: number, deltaY: number) => void;
  onApplyEqStageNorm: (normX: number, normY: number) => void;
  onResetPresetParameters: () => void;
  onSetEffectIntensityPercent: (percent: number) => void;
  onToggleEffectBypass: () => void;
  onCreateCustomPreset: (name: string) => Promise<void>;
  onUpdateCustomPreset: (id: string, name: string) => Promise<void>;
  onDeleteCustomPreset: (preset: CustomAudioPreset) => Promise<void>;
}

function formatEqBandFreqLabel(freqHz: number): string {
  if (freqHz >= 1000) {
    return `${String(freqHz / 1000)}k`;
  }
  return String(freqHz);
}

export function EffectsStudioPanel({
  isPlaying,
  activePreset,
  activeCustomPresetId,
  customPresets,
  effectIntensityPercent,
  isEffectBypassed,
  resolvedEffectSpec,
  platformCaps,
  sampleSpectrumBars,
  tenBandEq: externalTenBandEq,
  onSetTenBandEq,
  onApplyTenBandEqPreset,
  onSelectBuiltInPreset,
  onSelectCustomPreset,
  onUpdatePresetParameter,
  onNudgeEqNode,
  onApplyEqStageNorm,
  onResetPresetParameters,
  onSetEffectIntensityPercent,
  onToggleEffectBypass,
  onCreateCustomPreset,
  onUpdateCustomPreset,
  onDeleteCustomPreset,
}: EffectsStudioPanelProps) {
  const eqGradientId = useId().replace(/:/g, '');
  const eqStageRef = useRef<SVGSVGElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [eqCategory, setEqCategory] = useState<EqPresetCategory>('all');
  const [isDraggingEqNode, setIsDraggingEqNode] = useState(false);
  const [dragPointerNorm, setDragPointerNorm] = useState<{
    normX: number;
    normY: number;
  } | null>(null);
  const [localTenBandEq, setLocalTenBandEq] = useState<TenBandEqState>(
    DEFAULT_TEN_BAND_EQ_STATE,
  );
  const [customNameInput, setCustomNameInput] = useState('');
  const [isSavingCustom, setIsSavingCustom] = useState(false);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [editingCustomName, setEditingCustomName] = useState('');
  const [presetToDelete, setPresetToDelete] =
    useState<CustomAudioPreset | null>(null);
  const [isDeletingCustom, setIsDeletingCustom] = useState(false);

  const tenBandEq =
    externalTenBandEq ?? resolvedEffectSpec.tenBandEq ?? localTenBandEq;

  const updateTenBandEq = useCallback(
    (updater: TenBandEqState | ((prev: TenBandEqState) => TenBandEqState)) => {
      if (onSetTenBandEq) {
        onSetTenBandEq(updater);
      } else {
        setLocalTenBandEq(updater);
      }
    },
    [onSetTenBandEq],
  );

  const applyTenBandPreset = useCallback(
    (presetId: string) => {
      if (onApplyTenBandEqPreset) {
        onApplyTenBandEqPreset(presetId);
        return;
      }
      const preset = BUILT_IN_TEN_BAND_EQ_PRESETS.find(
        (p) => p.id === presetId,
      );
      if (!preset) return;
      updateTenBandEq({
        enabled: preset.id !== 'flat',
        preampDb: preset.preampDb,
        bands: [...preset.bands],
      });
    },
    [onApplyTenBandEqPreset, updateTenBandEq],
  );

  // Direct <canvas> ref drawing loop (zero React re-renders per frame!)
  useEffect(() => {
    if (!isStudioOpen) return;
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const barCount = 32;
    const padX = 24;
    const padY = 18;
    const plotW = 372;
    const plotH = 120;

    if (!isPlaying) {
      ctx.clearRect(0, 0, width, height);
      return;
    }

    const computedAccent =
      typeof window !== 'undefined'
        ? window.getComputedStyle(canvas).getPropertyValue('--sn-accent').trim()
        : '';
    const barColor = computedAccent || '#fa243c';

    let rafId = 0;
    let lastTick = 0;
    const drawFrame = (now: number) => {
      if (now - lastTick >= 42) {
        lastTick = now;
        const bars = sampleSpectrumBars(barCount);
        ctx.clearRect(0, 0, width, height);
        ctx.save();
        ctx.fillStyle = barColor;
        ctx.globalAlpha = 0.24;
        const barW = plotW / barCount;
        for (let idx = 0; idx < barCount; idx += 1) {
          const level = bars[idx] ?? 0;
          const bx = padX + idx * barW + 1.5;
          const barH = Math.max(2, Math.round(level * (plotH - 8)));
          const by = padY + plotH - barH;
          const w = Math.max(2, barW - 3);
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(bx, by, w, barH, 2);
          } else {
            ctx.rect(bx, by, w, barH);
          }
          ctx.fill();
        }
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, isStudioOpen, sampleSpectrumBars]);

  const applyPointer = useCallback(
    (clientX: number, clientY: number) => {
      const svg = eqStageRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const padX = 24;
      const padY = 18;
      const plotW = 372;
      const plotH = 120;

      let svgX = ((clientX - rect.left) / rect.width) * 420;
      let svgY = ((clientY - rect.top) / rect.height) * 156;
      const ctm = svg.getScreenCTM?.();
      if (ctm && ctm.a !== 0 && ctm.d !== 0) {
        const inv = ctm.inverse();
        svgX = clientX * inv.a + clientY * inv.c + inv.e;
        svgY = clientX * inv.b + clientY * inv.d + inv.f;
      }

      const normX = Math.max(0, Math.min(1, (svgX - padX) / plotW));
      const normY = Math.max(0, Math.min(1, (svgY - padY) / plotH));
      setDragPointerNorm({ normX, normY });
      onApplyEqStageNorm(normX, normY);
    },
    [onApplyEqStageNorm],
  );

  const handleEqKeyDown = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    const step = e.shiftKey ? 0.08 : 0.025;
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        onNudgeEqNode(-step, 0);
        break;
      case 'ArrowRight':
        e.preventDefault();
        onNudgeEqNode(step, 0);
        break;
      case 'ArrowUp':
        e.preventDefault();
        onNudgeEqNode(0, -step);
        break;
      case 'ArrowDown':
        e.preventDefault();
        onNudgeEqNode(0, step);
        break;
      case 'Home':
        e.preventDefault();
        onResetPresetParameters();
        break;
      default:
        break;
    }
  };

  const localizedActiveMeta = getLocalizedAudioPresetMeta(
    activePreset.presetId,
  );
  const activeCustomPreset = activeCustomPresetId
    ? customPresets.find((c) => c.id === activeCustomPresetId)
    : undefined;
  const activeTitle = activeCustomPreset
    ? activeCustomPreset.name
    : localizedActiveMeta.name;
  const activeSpecs = getBuiltInAudioPresetEntry(
    activePreset.presetId,
  ).parameterSpecs;

  const visiblePresets = BUILT_IN_AUDIO_PRESETS.filter(
    (entry) =>
      eqCategory === 'all' ||
      entry.presetId === 'off' ||
      getLocalizedAudioPresetMeta(entry.presetId).category === eqCategory,
  );

  const show8dRadar =
    !isEffectBypassed &&
    (activePreset.presetId === '8d-audio' ||
      resolvedEffectSpec.panDepth > 0.05);
  const orbitSec = Number(
    (1 / Math.max(0.05, resolvedEffectSpec.panRotationHz || 0.12)).toFixed(2),
  );

  const eqPoints = computeEqFrequencyResponseCurve(resolvedEffectSpec, 48);
  const nodeInfo = resolveInteractiveEqNode(activePreset, resolvedEffectSpec);
  const padX = 24;
  const padY = 18;
  const plotW = 372;
  const plotH = 120;
  const zeroY = padY + plotH / 2;
  const curveCoords = eqPoints.map((pt) => ({
    x: Number((padX + pt.normX * plotW).toFixed(1)),
    y: Number((padY + pt.normY * plotH).toFixed(1)),
  }));
  const linePath = curveCoords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${String(c.x)} ${String(c.y)}`)
    .join(' ');
  const areaPath = `${linePath} L ${String(padX + plotW)} ${String(zeroY)} L ${String(padX)} ${String(zeroY)} Z`;
  const effectiveNormX =
    isDraggingEqNode && dragPointerNorm
      ? dragPointerNorm.normX
      : nodeInfo.normX;
  const effectiveNormY =
    isDraggingEqNode && dragPointerNorm
      ? dragPointerNorm.normY
      : nodeInfo.normY;
  const nodeX = Number((padX + effectiveNormX * plotW).toFixed(1));
  const nodeY = Number((padY + effectiveNormY * plotH).toFixed(1));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sn-border-subtle)] pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-[var(--sn-text-primary)]">
              Klang &amp; EQ
            </h3>
            <StatusBadge tone="accent" className="max-w-[14rem] truncate">
              {activeTitle}
            </StatusBadge>
            {tenBandEq.enabled ? (
              <StatusBadge tone="accent">10-Band EQ</StatusBadge>
            ) : null}
          </div>
          <p className="text-xs text-[var(--sn-text-muted)] mt-0.5">
            {localizedActiveMeta.subtitle}
            {isEffectBypassed ? ' · A/B-Bypass aktiv' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={isEffectBypassed ? 'primary' : 'secondary'}
            onClick={onToggleEffectBypass}
          >
            {isEffectBypassed ? 'Bypass: Ein' : 'A/B-Vergleich'}
          </Button>
          <Button
            variant="ghost"
            disabled={
              activePreset.presetId === 'off' &&
              !activeCustomPresetId &&
              !tenBandEq.enabled
            }
            onClick={() => {
              onResetPresetParameters();
              applyTenBandPreset('flat');
            }}
          >
            Zurücksetzen
          </Button>
        </div>
      </div>

      {/* Contextual 8D Binaural Spatial Radar & Approximate Notice */}
      {show8dRadar ? (
        <div className="flex items-center gap-3 rounded-2xl border border-brand/30 bg-brand/10 px-3.5 py-2.5">
          <div
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-brand/40"
            aria-hidden="true"
          >
            <HeadphonesIcon className="w-4 h-4 text-brand" />
            <div
              className={`sn-radar-spin absolute inset-0 ${isPlaying ? '' : 'opacity-40'}`}
              style={
                {
                  '--sn-orbit-duration': `${String(orbitSec)}s`,
                  animationPlayState: isPlaying ? 'running' : 'paused',
                } as React.CSSProperties
              }
            >
              <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-brand shadow-sm" />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[var(--sn-text-primary)]">
              8D Raum-Radar aktiv ·{' '}
              <span className="sn-tabular text-brand">
                {resolvedEffectSpec.panRotationHz.toFixed(2)} Hz
              </span>{' '}
              ({String(Math.round(resolvedEffectSpec.panDepth * 100))} % Tiefe)
            </p>
            <p className="text-[11px] text-[var(--sn-text-secondary)]">
              Binauraler Panorama-Orbit — wirkt am deutlichsten mit Kopfhörern.
            </p>
          </div>
        </div>
      ) : null}

      {localizedActiveMeta.approximateLabel ? (
        <p className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3 py-2 text-[11px] text-[var(--sn-text-secondary)]">
          {localizedActiveMeta.approximateLabel}
        </p>
      ) : null}

      {platformCaps.backgroundAudioContextRisk &&
      platformCaps.backgroundNotice ? (
        <p className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3 py-2 text-[11px] text-[var(--sn-text-muted)]">
          {platformCaps.backgroundNotice}
        </p>
      ) : null}

      {/* EINFACH-MODUS: Calm Category Pills + Localized Preset Grid + Master Intensity */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--sn-text-muted)]">
            Klangprofil wählen
          </span>
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Klangkategorien"
          >
            {(
              [
                { id: 'all', label: 'Alle' },
                { id: 'atmosphere', label: 'Atmosphäre' },
                { id: 'energy', label: 'Energie' },
                { id: 'vintage', label: 'Vintage' },
              ] as const
            ).map((cat) => {
              const selected = eqCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setEqCategory(cat.id);
                  }}
                  className={`sn-filter-pill ${
                    selected ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          className="grid grid-cols-2 sm:grid-cols-3 gap-2"
          role="group"
          aria-label="Integrierte Klangprofile"
        >
          {visiblePresets.map((entry) => {
            const isSelected =
              activePreset.presetId === entry.presetId &&
              activeCustomPresetId === null;
            const meta = getLocalizedAudioPresetMeta(entry.presetId);
            return (
              <button
                key={entry.presetId}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  onSelectBuiltInPreset(entry.presetId);
                }}
                className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                  isSelected
                    ? 'border-brand bg-brand/15 text-[var(--sn-text-primary)] shadow-sm'
                    : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <p className="text-xs font-bold truncate">{meta.name}</p>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      isSelected
                        ? 'bg-brand text-[var(--sn-accent-contrast)]'
                        : 'bg-[var(--sn-bg-interactive)] text-[var(--sn-text-muted)]'
                    }`}
                  >
                    {meta.badge}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--sn-text-muted)] truncate mt-1">
                  {meta.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        {/* Single Clear Intensity Slider */}
        <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3.5 py-2.5 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--sn-text-primary)]">
              Effekt-Stärke
            </span>
            <span className="sn-tabular font-semibold text-brand">
              {String(effectIntensityPercent)} %
            </span>
          </div>
          <Slider
            label="Effekt-Stärke"
            value={effectIntensityPercent}
            min={0}
            max={100}
            step={1}
            ariaValueText={`${String(effectIntensityPercent)} Prozent`}
            onChange={onSetEffectIntensityPercent}
          />
        </div>
      </div>

      {/* Progressive Disclosure Trigger -> Studio-EQ */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          aria-expanded={isStudioOpen}
          onClick={() => {
            setIsStudioOpen((prev) => !prev);
          }}
          className="sn-btn sn-btn-secondary w-full justify-between"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersIcon className="w-4 h-4 text-brand" />
            <span>
              {isStudioOpen ? 'Studio-EQ schließen' : 'Studio-EQ öffnen'}
            </span>
          </span>
          <span className="inline-flex items-center gap-2 text-xs text-[var(--sn-text-muted)]">
            <span className="hidden sm:inline">
              {isStudioOpen
                ? 'Weniger anzeigen'
                : `10-Band EQ · Kurve · ${String(activeSpecs.length)} Regler · Eigene Profile`}
            </span>
            <ChevronDownIcon
              className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                isStudioOpen ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>
      </div>

      {/* STUDIO-EQ (EXPANDED ON DEMAND) */}
      {isStudioOpen ? (
        <div className="space-y-4 border-t border-[var(--sn-border-subtle)] pt-4">
          {/* Interactive Frequency Curve & Live Canvas FFT */}
          <div className="sn-eq-stage p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    !isEffectBypassed &&
                    (activePreset.presetId !== 'off' || tenBandEq.enabled)
                      ? 'bg-brand shadow-[0_0_8px_var(--sn-accent)]'
                      : 'bg-[var(--sn-text-muted)]'
                  }`}
                />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sn-text-muted)]">
                  Interaktive Frequenzkurve (Pfeiltasten / Ziehen)
                </span>
              </div>
              <span className="rounded-full border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--sn-text-primary)] sn-tabular">
                {nodeInfo.hudText}
              </span>
            </div>

            <div className="relative w-full h-36">
              <canvas
                ref={spectrumCanvasRef}
                width={420}
                height={156}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full rounded-lg"
              />
              <svg
                ref={eqStageRef}
                data-no-sheet-swipe="true"
                viewBox="0 0 420 156"
                preserveAspectRatio="none"
                tabIndex={0}
                role="application"
                aria-label={`Interaktive EQ-Frequenzkurve (${nodeInfo.xLabel} / ${nodeInfo.yLabel}) — mit Pfeiltasten oder Maus anpassen`}
                className="relative z-10 w-full h-full select-none touch-none cursor-crosshair focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] rounded-lg"
                onKeyDown={handleEqKeyDown}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setIsDraggingEqNode(true);
                  applyPointer(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!isDraggingEqNode) return;
                  applyPointer(e.clientX, e.clientY);
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  setIsDraggingEqNode(false);
                  setDragPointerNorm(null);
                }}
                onPointerCancel={() => {
                  setIsDraggingEqNode(false);
                  setDragPointerNorm(null);
                }}
              >
                <defs>
                  <linearGradient
                    id={`snEqFillGrad-${eqGradientId}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor="var(--sn-accent)"
                      stopOpacity="0.34"
                    />
                    <stop
                      offset="50%"
                      stopColor="var(--sn-accent)"
                      stopOpacity="0.06"
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--sn-text-secondary)"
                      stopOpacity="0.16"
                    />
                  </linearGradient>
                </defs>

                <line
                  x1={padX}
                  y1={padY}
                  x2={padX + plotW}
                  y2={padY}
                  stroke="var(--sn-border-subtle)"
                  strokeDasharray="3 3"
                />
                <line
                  x1={padX}
                  y1={zeroY}
                  x2={padX + plotW}
                  y2={zeroY}
                  stroke="var(--sn-border-strong)"
                />
                <line
                  x1={padX}
                  y1={padY + plotH}
                  x2={padX + plotW}
                  y2={padY + plotH}
                  stroke="var(--sn-border-subtle)"
                  strokeDasharray="3 3"
                />

                {[0, 0.233, 0.566, 0.9, 1].map((nx) => {
                  const gx = Number((padX + nx * plotW).toFixed(1));
                  return (
                    <line
                      key={nx}
                      x1={gx}
                      y1={padY}
                      x2={gx}
                      y2={padY + plotH}
                      stroke="var(--sn-border-subtle)"
                    />
                  );
                })}

                <path
                  d={areaPath}
                  fill={`url(#snEqFillGrad-${eqGradientId})`}
                />
                <path
                  d={linePath}
                  fill="none"
                  stroke="var(--sn-accent)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                <line
                  x1={nodeX}
                  y1={padY}
                  x2={nodeX}
                  y2={padY + plotH}
                  stroke="var(--sn-accent)"
                  strokeOpacity="0.32"
                  strokeDasharray="2 2"
                />
                <g className="sn-eq-node">
                  <circle
                    cx={nodeX}
                    cy={nodeY}
                    r={isDraggingEqNode ? 13 : 10}
                    fill="var(--sn-accent-soft)"
                  />
                  <circle
                    cx={nodeX}
                    cy={nodeY}
                    r={6}
                    fill="var(--sn-accent)"
                    stroke="var(--sn-bg-canvas)"
                    strokeWidth="2"
                  />
                </g>

                <text x={padX} y={151} fill="var(--sn-text-muted)" fontSize="9">
                  20 Hz
                </text>
                <text
                  x={padX + plotW * 0.233 - 12}
                  y={151}
                  fill="var(--sn-text-muted)"
                  fontSize="9"
                >
                  100 Hz
                </text>
                <text
                  x={padX + plotW * 0.566 - 10}
                  y={151}
                  fill="var(--sn-text-muted)"
                  fontSize="9"
                >
                  1 kHz
                </text>
                <text
                  x={padX + plotW * 0.9 - 14}
                  y={151}
                  fill="var(--sn-text-muted)"
                  fontSize="9"
                >
                  10 kHz
                </text>
                <text
                  x={padX + plotW - 24}
                  y={151}
                  fill="var(--sn-text-muted)"
                  fontSize="9"
                >
                  20 kHz
                </text>
              </svg>
            </div>

            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 border-t border-[var(--sn-border-subtle)] pt-2.5">
              <div className="rounded-lg bg-[var(--sn-bg-surface)] px-2.5 py-1.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--sn-text-muted)]">
                  Tempo / Pitch
                </p>
                <p className="text-xs font-bold text-[var(--sn-text-primary)] sn-tabular">
                  {String(Number(resolvedEffectSpec.playbackRate.toFixed(2)))}×{' '}
                  {resolvedEffectSpec.preservesPitch ? 'Stabil' : 'Band'}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--sn-bg-surface)] px-2.5 py-1.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--sn-text-muted)]">
                  Bass / Tiefpass
                </p>
                <p className="text-xs font-bold text-[var(--sn-text-primary)] sn-tabular">
                  {resolvedEffectSpec.lowShelfGainDb >= 0
                    ? `+${String(Number(resolvedEffectSpec.lowShelfGainDb.toFixed(1)))}`
                    : String(
                        Number(resolvedEffectSpec.lowShelfGainDb.toFixed(1)),
                      )}{' '}
                  dB ·{' '}
                  {resolvedEffectSpec.lowpassHz >= 1000
                    ? `${String(Number((resolvedEffectSpec.lowpassHz / 1000).toFixed(1)))} kHz`
                    : `${String(Math.round(resolvedEffectSpec.lowpassHz))} Hz`}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--sn-bg-surface)] px-2.5 py-1.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--sn-text-muted)]">
                  Raumhall
                </p>
                <p className="text-xs font-bold text-[var(--sn-text-primary)] sn-tabular">
                  {String(Math.round(resolvedEffectSpec.reverbWetMix * 100))}%
                  Mix ·{' '}
                  {String(Number(resolvedEffectSpec.reverbDecaySec.toFixed(1)))}
                  s
                </p>
              </div>
              <div className="rounded-lg bg-[var(--sn-bg-surface)] px-2.5 py-1.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--sn-text-muted)]">
                  Stereo / Orbit
                </p>
                <p className="text-xs font-bold text-[var(--sn-text-primary)] sn-tabular">
                  {resolvedEffectSpec.panDepth > 0
                    ? `${String(Math.round(resolvedEffectSpec.panDepth * 100))}% 8D`
                    : `${String(Math.round(resolvedEffectSpec.stereoWidth * 100))}% Weite`}
                </p>
              </div>
            </div>
          </div>

          {/* 10-Band Equalizer (32 Hz – 16 kHz) + Pre-Amp + 10 Built-In EQ Presets */}
          <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--sn-text-primary)]">
                  10-Band Studio-Equalizer (32 Hz – 16 kHz)
                </h4>
                <p className="text-[11px] text-[var(--sn-text-muted)]">
                  Parametrische Oktavbänder mit Vorverstärker (Pre-Amp)
                </p>
              </div>
              <Switch
                checked={tenBandEq.enabled}
                ariaLabel="10-Band Studio-Equalizer aktivieren"
                label={tenBandEq.enabled ? 'Aktiv' : 'Aus'}
                onChange={(checked) => {
                  updateTenBandEq((prev) => ({
                    ...prev,
                    enabled: checked,
                  }));
                }}
              />
            </div>

            {/* 10 Built-in EQ Preset Chips */}
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="10-Band Equalizer Vorlagen"
            >
              {BUILT_IN_TEN_BAND_EQ_PRESETS.map((preset) => {
                const isSelected =
                  (preset.id === 'flat' &&
                    !tenBandEq.enabled &&
                    tenBandEq.bands.every((b) => Math.abs(b) < 0.05)) ||
                  (tenBandEq.enabled &&
                    Math.abs(tenBandEq.preampDb - preset.preampDb) < 0.1 &&
                    preset.bands.every(
                      (b, idx) =>
                        Math.abs((tenBandEq.bands[idx] ?? 0) - b) < 0.1,
                    ));
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      applyTenBandPreset(preset.id);
                    }}
                    className={`sn-filter-pill ${
                      isSelected ? 'sn-filter-pill--active' : ''
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Pre-Amp Slider */}
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-3.5 py-2.5 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--sn-text-primary)]">
                  Vorverstärker (Pre-Amp)
                </span>
                <span className="sn-tabular font-semibold text-brand">
                  {tenBandEq.preampDb > 0 ? '+' : ''}
                  {tenBandEq.preampDb.toFixed(1)} dB
                </span>
              </div>
              <Slider
                label="Equalizer Vorverstärker (Pre-Amp)"
                value={tenBandEq.preampDb}
                min={-12}
                max={12}
                step={0.5}
                ariaValueText={`${tenBandEq.preampDb > 0 ? '+' : ''}${tenBandEq.preampDb.toFixed(1)} dB`}
                onChange={(val) => {
                  updateTenBandEq((prev) => ({
                    ...prev,
                    enabled: true,
                    preampDb: clampNumberToRange(val, -12, 12, 0),
                  }));
                }}
              />
            </div>

            {/* 10 Vertical Band Faders */}
            <div
              data-no-sheet-swipe="true"
              className="grid grid-cols-5 sm:grid-cols-10 gap-2 pt-1"
            >
              {TEN_BAND_EQ_FREQUENCIES.map((freqHz, bandIdx) => {
                const bandDb = tenBandEq.bands[bandIdx] ?? 0;
                const freqLabel = formatEqBandFreqLabel(freqHz);
                const bandPct = ((bandDb + 12) / 24) * 100;
                return (
                  <div
                    key={freqHz}
                    className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] py-2.5 px-1"
                  >
                    <span className="text-[10px] font-bold sn-tabular text-brand">
                      {bandDb > 0 ? `+${bandDb.toFixed(1)}` : bandDb.toFixed(1)}
                    </span>
                    <div className="relative h-24 w-7 flex items-center justify-center">
                      <input
                        type="range"
                        aria-label={`EQ-Band ${String(freqHz)} Hz`}
                        aria-valuemin={-12}
                        aria-valuemax={12}
                        aria-valuenow={bandDb}
                        aria-valuetext={`${String(freqHz)} Hz: ${bandDb > 0 ? '+' : ''}${bandDb.toFixed(1)} dB`}
                        min={-12}
                        max={12}
                        step={0.5}
                        value={bandDb}
                        onChange={(e) => {
                          const nextVal = clampNumberToRange(
                            Number(e.target.value),
                            -12,
                            12,
                            0,
                          );
                          updateTenBandEq((prev) => {
                            const nextBands = [...prev.bands];
                            nextBands[bandIdx] = nextVal;
                            return {
                              ...prev,
                              enabled: true,
                              bands: nextBands,
                            };
                          });
                        }}
                        style={
                          {
                            '--sn-slider-pct': `${String(bandPct)}%`,
                          } as CSSProperties
                        }
                        className="sn-slider w-20 -rotate-90 cursor-pointer"
                      />
                    </div>
                    <span className="text-[10px] font-semibold sn-tabular text-[var(--sn-text-muted)]">
                      {freqLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Individual Parameter Faders */}
          {activeSpecs.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--sn-text-muted)]">
                  Feinregler für {activeTitle}
                </span>
                <span className="text-[11px] text-[var(--sn-text-muted)]">
                  Direkt im Graphen ziehen oder präzise einstellen
                </span>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2">
                {activeSpecs.map((spec) => {
                  const rawVal =
                    activePreset.parameters[spec.key] ?? spec.defaultValue;
                  const localizedLabel = getLocalizedPresetParameterLabel(
                    spec.key,
                    spec.label,
                  );
                  const formattedVal = formatPresetParameterValue(
                    spec.unit,
                    rawVal,
                    spec.key,
                  );
                  return (
                    <div
                      key={`${activePreset.presetId}-${spec.key}`}
                      className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3 py-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[var(--sn-text-primary)] truncate">
                          {localizedLabel}
                        </span>
                        <span className="sn-tabular font-semibold text-brand shrink-0">
                          {formattedVal}
                        </span>
                      </div>
                      <Slider
                        label={localizedLabel}
                        value={rawVal}
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        ariaValueText={`${localizedLabel}: ${formattedVal}`}
                        onChange={(val) => {
                          onUpdatePresetParameter(spec.key, val);
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-4 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--sn-text-primary)]">
                Neutraler Studio-Modus aktiv
              </p>
              <p className="text-xs text-[var(--sn-text-muted)]">
                Ziehe den Punkt in der Frequenzkurve oder wähle ein Klangprofil,
                um Einzelregler freizuschalten.
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  onSelectBuiltInPreset('bass-boost');
                }}
              >
                <WaveIcon className="w-4 h-4" />
                <span>Bass-Boost aktivieren</span>
              </Button>
            </div>
          )}

          {/* Custom Presets Management */}
          <div className="space-y-3 border-t border-[var(--sn-border-subtle)] pt-3.5">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[180px] flex-1">
                <Input
                  label="Eigenes Klangprofil sichern"
                  placeholder={`z. B. Mein ${localizedActiveMeta.shortLabel}`}
                  value={customNameInput}
                  onChange={(e) => {
                    setCustomNameInput(e.target.value);
                  }}
                />
              </div>
              <Button
                variant="secondary"
                disabled={isSavingCustom}
                onClick={() => {
                  setIsSavingCustom(true);
                  const fallback = `${localizedActiveMeta.name} (Eigenes)`;
                  void onCreateCustomPreset(
                    customNameInput.trim() || fallback,
                  ).finally(() => {
                    setIsSavingCustom(false);
                    setCustomNameInput('');
                  });
                }}
              >
                {isSavingCustom ? 'Speichere…' : 'Profil sichern'}
              </Button>
            </div>

            {customPresets.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {customPresets.map((item) => {
                  const isSelected = activeCustomPresetId === item.id;
                  const isEditing = editingCustomId === item.id;
                  return isEditing ? (
                    <div
                      key={item.id}
                      className="flex w-full flex-wrap items-end gap-2 pt-1"
                    >
                      <div className="flex-1 min-w-[180px]">
                        <Input
                          label="Profil umbenennen"
                          value={editingCustomName}
                          onChange={(e) => {
                            setEditingCustomName(e.target.value);
                          }}
                        />
                      </div>
                      <Button
                        variant="primary"
                        onClick={() => {
                          const trimmed = editingCustomName.trim();
                          if (!trimmed) return;
                          void onUpdateCustomPreset(item.id, trimmed).then(
                            () => {
                              setEditingCustomId(null);
                              setEditingCustomName('');
                            },
                          );
                        }}
                      >
                        Speichern
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setEditingCustomId(null);
                          setEditingCustomName('');
                        }}
                      >
                        Abbrechen
                      </Button>
                    </div>
                  ) : (
                    <div
                      key={item.id}
                      className={`inline-flex items-center gap-1 rounded-full border pl-3 pr-1 py-0.5 text-xs ${
                        isSelected
                          ? 'border-brand bg-brand/15'
                          : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)]'
                      }`}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          onSelectCustomPreset(item);
                        }}
                        className={`font-semibold cursor-pointer px-1 ${
                          isSelected
                            ? 'text-brand'
                            : 'text-[var(--sn-text-primary)]'
                        }`}
                      >
                        {item.name}
                      </button>
                      <IconButton
                        label={`Klangprofil ${item.name} umbenennen`}
                        onClick={() => {
                          setEditingCustomId(item.id);
                          setEditingCustomName(item.name);
                        }}
                      >
                        <EditIcon className="w-3.5 h-3.5" />
                      </IconButton>
                      <IconButton
                        label={`Klangprofil ${item.name} löschen`}
                        onClick={() => {
                          setPresetToDelete(item);
                        }}
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(presetToDelete)}
        title="Eigenes Klangprofil löschen?"
        description={
          presetToDelete
            ? `Das gespeicherte Klangprofil „${presetToDelete.name}“ wird dauerhaft entfernt.`
            : ''
        }
        confirmLabel="Profil löschen"
        variant="danger"
        busy={isDeletingCustom}
        onConfirm={() => {
          if (!presetToDelete) return;
          setIsDeletingCustom(true);
          void onDeleteCustomPreset(presetToDelete).finally(() => {
            setIsDeletingCustom(false);
            setPresetToDelete(null);
          });
        }}
        onCancel={() => {
          if (!isDeletingCustom) {
            setPresetToDelete(null);
          }
        }}
      />
    </div>
  );
}
