import { ConfigError } from '@sonora/core';
import { motion } from 'motion/react';
import {
  type AriaAttributes,
  createContext,
  type InputHTMLAttributes,
  type KeyboardEvent,
  memo,
  type ReactNode,
  type SelectHTMLAttributes,
  type TouchEvent,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  HeartIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlusIcon,
} from '../components/StudioIcons.js';
import { loadUiPrefs, type TrackSwipeAction } from '../prefs.js';
import {
  clampElasticOffset,
  resolveSwipeAxis,
  shouldTriggerSwipe,
  type SwipeAxis,
  triggerHapticFeedback,
} from '../utils/gestures.js';
import {
  type ArtworkTintId,
  clampSliderValue,
  formatDurationSeconds,
} from './theme.js';

/* ==========================================================================
   1. Button
   ========================================================================== */
export interface ButtonProps extends AriaAttributes {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | undefined;
  fullWidth?: boolean | undefined;
  disabled?: boolean | undefined;
  type?: 'button' | 'submit' | 'reset' | undefined;
  onClick?: (() => void) | undefined;
  ariaLabel?: string | undefined;
  title?: string | undefined;
  className?: string | undefined;
}

export function Button({
  children,
  variant = 'primary',
  fullWidth = false,
  disabled = false,
  type = 'button',
  onClick,
  ariaLabel,
  title,
  className = '',
  ...ariaRest
}: ButtonProps) {
  const variantClass =
    variant === 'primary'
      ? 'sn-btn-primary'
      : variant === 'secondary'
        ? 'sn-btn-secondary'
        : variant === 'danger'
          ? 'sn-btn-danger'
          : 'sn-btn-ghost';

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      title={title}
      {...ariaRest}
      {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
      className={`sn-btn ${variantClass} ${fullWidth ? 'w-full' : ''} ${className}`.trim()}
    >
      {children}
    </button>
  );
}

/* ==========================================================================
   2. IconButton (>= 44x44px touch target + mandatory aria-label)
   ========================================================================== */
export interface IconButtonProps {
  label?: string | undefined;
  ariaLabel?: string | undefined;
  children: ReactNode;
  variant?: 'ghost' | 'surface' | undefined;
  active?: boolean | undefined;
  disabled?: boolean | undefined;
  onClick?: (() => void) | undefined;
  className?: string | undefined;
}

export function IconButton({
  label,
  ariaLabel,
  children,
  variant = 'ghost',
  active = false,
  disabled = false,
  onClick,
  className = '',
}: IconButtonProps) {
  const baseVariant =
    variant === 'surface' ? 'sn-icon-btn-surface' : 'sn-icon-btn-ghost';
  const activeClass = active ? 'sn-icon-btn-active' : '';
  const resolvedLabel = label ?? ariaLabel ?? 'Schaltfläche';

  return (
    <button
      type="button"
      aria-label={resolvedLabel}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`sn-icon-btn ${baseVariant} ${activeClass} ${className}`.trim()}
    >
      {children}
    </button>
  );
}

/* ==========================================================================
   3. Input
   ========================================================================== */
export interface InputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'className'
> {
  label: string;
  hint?: string | undefined;
  helperText?: string | undefined;
  error?: string | undefined;
  rightSlot?: ReactNode | undefined;
}

export function Input({
  label,
  hint,
  helperText,
  error,
  rightSlot,
  id: providedId,
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = providedId ?? generatedId;
  const descId = `${inputId}-desc`;
  const resolvedHint = hint ?? helperText;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="sn-text-secondary text-sm font-medium"
      >
        {label}
      </label>
      <div className="relative flex items-center gap-2">
        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          {...(resolvedHint || error ? { 'aria-describedby': descId } : {})}
          className="sn-input"
          {...rest}
        />
        {rightSlot}
      </div>
      {error ? (
        <p id={descId} role="alert" className="sn-text-danger text-xs">
          {error}
        </p>
      ) : resolvedHint ? (
        <p id={descId} className="sn-text-muted text-xs">
          {resolvedHint}
        </p>
      ) : null}
    </div>
  );
}

/* ==========================================================================
   4. Slider (Seek & Volume Scrubber with Tabular Readouts)
   ========================================================================== */
export interface SliderProps {
  label: string;
  value: number;
  min?: number | undefined;
  max: number;
  step?: number | undefined;
  onChange: (nextValue: number) => void;
  leadingLabel?: string | undefined;
  trailingLabel?: string | undefined;
  valueLabel?: string | undefined;
  valueText?: string | undefined;
  ariaValueText?: string | undefined;
}

export function Slider({
  label,
  value,
  min = 0,
  max,
  step = 1,
  onChange,
  leadingLabel,
  trailingLabel,
  valueLabel,
  valueText,
  ariaValueText,
}: SliderProps) {
  const sliderId = useId();
  const safeValue = clampSliderValue(value, min, max);
  const resolvedTrailing = trailingLabel ?? valueLabel;
  const resolvedValueText = valueText ?? ariaValueText;
  const pct = max > min ? ((safeValue - min) / (max - min)) * 100 : 0;

  return (
    <div className="flex w-full items-center gap-3">
      {leadingLabel !== undefined && (
        <span className="sn-tabular sn-text-secondary min-w-[3.25rem] text-right text-xs">
          {leadingLabel}
        </span>
      )}
      <input
        id={sliderId}
        type="range"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={safeValue}
        aria-valuetext={resolvedValueText}
        min={min}
        max={max}
        step={step}
        value={safeValue}
        onChange={(e) => {
          onChange(clampSliderValue(Number(e.target.value), min, max));
        }}
        style={{
          ['--sn-slider-pct' as string]: `${pct.toFixed(2)}%`,
        }}
        className="sn-slider flex-1"
      />
      {resolvedTrailing !== undefined && (
        <span className="sn-tabular sn-text-muted min-w-[3.25rem] text-xs">
          {resolvedTrailing}
        </span>
      )}
    </div>
  );
}

/* ==========================================================================
   5. Tabs (Segmented ARIA Tablist with Arrow-Key Navigation & Spring Pill)
   ========================================================================== */
export interface TabItem {
  id: string;
  label: string;
  badge?: string | undefined;
  icon?: ReactNode | undefined;
}

export interface TabsProps {
  ariaLabel: string;
  items: readonly TabItem[];
  activeId: string;
  onChange: (id: string) => void;
}

export function Tabs({ ariaLabel, items, activeId, onChange }: TabsProps) {
  const tablistId = useId();
  const resolvedTabs = items;

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (resolvedTabs.length === 0) return;
    const currentIndex = resolvedTabs.findIndex((t) => t.id === activeId);
    if (currentIndex === -1) return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = resolvedTabs[(currentIndex + 1) % resolvedTabs.length];
      if (next) onChange(next.id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev =
        resolvedTabs[
          (currentIndex - 1 + resolvedTabs.length) % resolvedTabs.length
        ];
      if (prev) onChange(prev.id);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const first = resolvedTabs[0];
      if (first) onChange(first.id);
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = resolvedTabs[resolvedTabs.length - 1];
      if (last) onChange(last.id);
    }
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className="sn-tablist"
    >
      {resolvedTabs.map((tab) => {
        const selected = tab.id === activeId;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onChange(tab.id);
            }}
            className="sn-tab relative inline-flex items-center gap-1.5"
          >
            {selected ? (
              <motion.span
                layoutId={`sn-tab-pill-${tablistId}`}
                aria-hidden="true"
                className="sn-tab-active-pill pointer-events-none absolute inset-0 rounded-[0.55rem]"
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 32,
                  mass: 0.75,
                }}
              />
            ) : null}
            {tab.icon ? (
              <span className="relative z-10 flex items-center shrink-0">
                {tab.icon}
              </span>
            ) : null}
            <span className="relative z-10">{tab.label}</span>
            {tab.badge ? (
              <span className="sn-tabular relative z-10 ml-1 opacity-80">
                ({tab.badge})
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   6. Cover (1:1 Apple Music Editorial Mesh Artwork Frame)
   ========================================================================== */
export interface CoverProps {
  title: string;
  subtitle?: string | undefined;
  tint?: ArtworkTintId | undefined;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'fill' | undefined;
  src?: string | null | undefined;
  className?: string | undefined;
}

const EDITORIAL_PRINT_PALETTES: ReadonlyArray<{
  bg: string;
  surface: string;
  accent: string;
  ink: string;
}> = [
  {
    // Terracotta & Espresso
    bg: '#24130d',
    surface: '#9a3412',
    accent: '#fed7aa',
    ink: 'rgba(254, 215, 170, 0.24)',
  },
  {
    // Cobalt & Paper
    bg: '#0f1b33',
    surface: '#1d4ed8',
    accent: '#dbeafe',
    ink: 'rgba(219, 234, 254, 0.24)',
  },
  {
    // Pine & Sage
    bg: '#0d211d',
    surface: '#0f766e',
    accent: '#ccfbf1',
    ink: 'rgba(204, 251, 241, 0.24)',
  },
  {
    // Ochre & Charcoal
    bg: '#1c1711',
    surface: '#b45309',
    accent: '#fef3c7',
    ink: 'rgba(254, 243, 199, 0.24)',
  },
  {
    // Carmine & Slate
    bg: '#1e1018',
    surface: '#be123c',
    accent: '#ffe4e6',
    ink: 'rgba(255, 228, 230, 0.24)',
  },
  {
    // Violet & Sand
    bg: '#171226',
    surface: '#6d28d9',
    accent: '#ede9fe',
    ink: 'rgba(237, 233, 254, 0.24)',
  },
];

function computeTitleHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export const Cover = memo(function Cover({
  title,
  subtitle,
  tint = 'amber',
  size = 'md',
  src,
  className = '',
}: CoverProps) {
  const displayTitle =
    title.trim().toLowerCase() === 'unknown album'
      ? 'Unbekanntes Album'
      : title.trim().toLowerCase() === 'unknown artist'
        ? 'Unbekannter Künstler'
        : title;
  const displaySubtitle =
    subtitle?.trim().toLowerCase() === 'unknown artist'
      ? 'Unbekannter Künstler'
      : subtitle?.trim().toLowerCase() === 'unknown album'
        ? 'Unbekanntes Album'
        : subtitle;
  const sizeClasses =
    size === 'sm'
      ? 'w-10 h-10 rounded-lg'
      : size === 'md'
        ? 'w-16 h-16 rounded-xl'
        : size === 'lg'
          ? 'w-36 h-36 rounded-2xl'
          : size === 'fill'
            ? 'w-full h-full rounded-xl'
            : 'w-64 h-64 sm:w-72 sm:h-72 rounded-3xl';

  const seed = computeTitleHash(
    `${displayTitle}:${displaySubtitle ?? ''}:${tint}`,
  );
  const palette = EDITORIAL_PRINT_PALETTES[
    seed % EDITORIAL_PRINT_PALETTES.length
  ] ?? {
    bg: '#1e1018',
    surface: '#be123c',
    accent: '#ffe4e6',
    ink: 'rgba(255, 228, 230, 0.24)',
  };
  const variant = (seed >>> 4) % 6;
  const initialChar = (displayTitle.trim()[0] ?? 'S').toUpperCase();
  const catalogIndex = String(1 + (seed % 98)).padStart(2, '0');
  const isCircular = className.includes('rounded-full');
  const showEditorialText =
    !isCircular && (size === 'lg' || size === 'xl' || size === 'fill');

  const resolvedSrc = src ? src : undefined;
  const [useFallbackSvg, setUseFallbackSvg] = useState(false);

  useEffect(() => {
    setUseFallbackSvg(false);
  }, [resolvedSrc]);

  return (
    <div
      className={`sn-cover relative shrink-0 select-none overflow-hidden ring-1 ring-white/10 bg-studio-elevated ${sizeClasses} ${className}`.trim()}
      aria-label={
        displaySubtitle
          ? `${displayTitle} von ${displaySubtitle} Cover`
          : `${displayTitle} Cover`
      }
      role="img"
      data-cover-src={resolvedSrc}
    >
      {resolvedSrc && !useFallbackSvg ? (
        <img
          src={resolvedSrc}
          alt={displayTitle}
          className="h-full w-full object-cover"
          loading="lazy"
          decoding="async"
          onError={() => {
            setUseFallbackSvg(true);
          }}
        />
      ) : (
        <div className="sn-cover-fallback relative h-full w-full overflow-hidden">
          <svg
            viewBox="0 0 120 120"
            className="block h-full w-full"
            aria-hidden="true"
            preserveAspectRatio="xMidYMid slice"
          >
            <rect width="120" height="120" fill={palette.bg} />
            {variant === 0 ? (
              <>
                <polygon
                  points="0,0 120,0 120,74 0,42"
                  fill={palette.surface}
                />
                <line
                  x1="0"
                  y1="42"
                  x2="120"
                  y2="74"
                  stroke={palette.ink}
                  strokeWidth="1.2"
                />
                <line
                  x1="78"
                  y1="0"
                  x2="78"
                  y2="120"
                  stroke={palette.ink}
                  strokeWidth="0.75"
                />
              </>
            ) : variant === 1 ? (
              <>
                <rect
                  x="0"
                  y="0"
                  width="64"
                  height="120"
                  fill={palette.surface}
                  fillOpacity="0.45"
                />
                <circle
                  cx="108"
                  cy="24"
                  r="34"
                  fill="none"
                  stroke={palette.ink}
                  strokeWidth="1.4"
                />
                <circle
                  cx="108"
                  cy="24"
                  r="52"
                  fill="none"
                  stroke={palette.ink}
                  strokeWidth="1.2"
                />
                <circle
                  cx="108"
                  cy="24"
                  r="72"
                  fill="none"
                  stroke={palette.ink}
                  strokeWidth="0.9"
                />
              </>
            ) : variant === 2 ? (
              <>
                <rect
                  x="0"
                  y="0"
                  width="120"
                  height="52"
                  fill={palette.surface}
                  fillOpacity="0.55"
                />
                <text
                  x="96"
                  y="84"
                  textAnchor="middle"
                  fill={palette.accent}
                  fillOpacity="0.2"
                  fontSize="106"
                  fontWeight="800"
                >
                  {initialChar}
                </text>
                <line
                  x1="0"
                  y1="52"
                  x2="120"
                  y2="52"
                  stroke={palette.ink}
                  strokeWidth="1"
                />
              </>
            ) : variant === 3 ? (
              <>
                <rect
                  x="16"
                  y="24"
                  width="14"
                  height="54"
                  rx="2"
                  fill={palette.surface}
                />
                <rect
                  x="36"
                  y="14"
                  width="14"
                  height="64"
                  rx="2"
                  fill={palette.surface}
                  fillOpacity="0.82"
                />
                <rect
                  x="56"
                  y="32"
                  width="14"
                  height="46"
                  rx="2"
                  fill={palette.surface}
                  fillOpacity="0.64"
                />
                <rect
                  x="76"
                  y="18"
                  width="14"
                  height="60"
                  rx="2"
                  fill={palette.accent}
                  fillOpacity="0.3"
                />
                <rect
                  x="96"
                  y="28"
                  width="8"
                  height="50"
                  rx="2"
                  fill={palette.accent}
                  fillOpacity="0.2"
                />
              </>
            ) : variant === 4 ? (
              <>
                <rect
                  x="60"
                  y="0"
                  width="60"
                  height="120"
                  fill={palette.surface}
                  fillOpacity="0.72"
                />
                <circle
                  cx="60"
                  cy="54"
                  r="34"
                  fill={palette.accent}
                  fillOpacity="0.16"
                  stroke={palette.ink}
                  strokeWidth="1"
                />
              </>
            ) : (
              <>
                <line
                  x1="-10"
                  y1="80"
                  x2="70"
                  y2="0"
                  stroke={palette.surface}
                  strokeWidth="18"
                />
                <line
                  x1="24"
                  y1="96"
                  x2="104"
                  y2="16"
                  stroke={palette.surface}
                  strokeOpacity="0.75"
                  strokeWidth="14"
                />
                <line
                  x1="56"
                  y1="112"
                  x2="132"
                  y2="36"
                  stroke={palette.ink}
                  strokeWidth="6"
                />
              </>
            )}
          </svg>

          {showEditorialText ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3.5 sm:p-4 bg-gradient-to-t from-black/60 via-black/10 to-transparent"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[10px] font-semibold tracking-tight text-white/80">
                  {displaySubtitle
                    ? displaySubtitle.slice(0, 24)
                    : 'Sonora Musik'}
                </span>
                <span className="sn-tabular text-[10px] font-mono font-semibold text-white/55">
                  {catalogIndex}
                </span>
              </div>
              <div className={size === 'fill' ? 'pr-11' : ''}>
                <p className="line-clamp-2 text-xs sm:text-sm font-bold leading-tight tracking-tight text-white">
                  {displayTitle}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
});

/* ==========================================================================
   7. List & TrackRow (Apple Music Track Row with Hover Play & Clean Rhythm)
   ========================================================================== */
export interface TrackQualityInput {
  codec?: string | null | undefined;
  sampleRateHz?: number | null | undefined;
  bitsPerSample?: number | null | undefined;
  bitrateKbps?: number | null | undefined;
}

export function isTrackHiRes(input: TrackQualityInput): boolean {
  const normalizedCodec = (input.codec ?? '').trim().toLowerCase();
  const isLosslessCodec =
    normalizedCodec === 'flac' ||
    normalizedCodec === 'wav' ||
    normalizedCodec === 'alac' ||
    normalizedCodec.includes('hi-res') ||
    normalizedCodec.includes('hires') ||
    normalizedCodec.includes('lossless');

  if (
    (input.sampleRateHz !== null &&
      input.sampleRateHz !== undefined &&
      input.sampleRateHz >= 48000) ||
    (input.bitsPerSample !== null &&
      input.bitsPerSample !== undefined &&
      input.bitsPerSample >= 24) ||
    (input.bitrateKbps !== null &&
      input.bitrateKbps !== undefined &&
      input.bitrateKbps >= 1411)
  ) {
    return true;
  }

  return isLosslessCodec;
}

export function formatTrackHiResBadge(input: TrackQualityInput): string {
  const codecUpper = (input.codec ?? 'WAV').trim().toUpperCase();
  if (!isTrackHiRes(input)) {
    return codecUpper;
  }
  if (
    input.sampleRateHz !== null &&
    input.sampleRateHz !== undefined &&
    input.sampleRateHz >= 44100
  ) {
    const khz = Math.round(input.sampleRateHz / 100) / 10;
    return `HI-RES · ${String(khz)} kHz`;
  }
  return `HI-RES · ${codecUpper}`;
}

export function HiResBadge({
  active = false,
  label = 'HI-RES',
  detail,
}: {
  active?: boolean | undefined;
  label?: string | undefined;
  detail?: string | undefined;
}) {
  return (
    <span
      title={
        detail ??
        'Hi-Res Lossless Audio (unkomprimierter Bit-Perfect Studio-Stream)'
      }
      className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider sn-tabular shrink-0 border transition-all duration-300 ${
        active ? 'sn-hires-active sn-hires-badge--active' : 'sn-hires-badge'
      }`}
    >
      {active ? (
        <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
          <span className="sn-hires-dot animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" />
          <span className="sn-hires-dot relative inline-flex rounded-full h-1.5 w-1.5" />
        </span>
      ) : null}
      <svg
        className={`w-2.5 h-2.5 shrink-0 ${active ? 'sn-hires-wave' : ''}`}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2 12c2.5-4 5.5-4 8 0s5.5 4 8 0 4-4 4-4"
        />
      </svg>
      <span>{label}</span>
    </span>
  );
}

export interface TrackRowProps {
  index?: number | undefined;
  title: string;
  artist: string;
  album?: string | undefined;
  coverSrc?: string | null | undefined;
  codec?: string | undefined;
  isHiRes?: boolean | undefined;
  sampleRateHz?: number | null | undefined;
  bitsPerSample?: number | null | undefined;
  bitrateKbps?: number | null | undefined;
  showInlineQualityBadge?: boolean | undefined;
  showFormatChip?: boolean | undefined;
  variant?: 'default' | 'album' | undefined;
  subtitleSlot?: ReactNode | undefined;
  badgeSlot?: ReactNode | undefined;
  durationSeconds: number;
  tint?: ArtworkTintId | undefined;
  isPlaying?: boolean | undefined;
  isFavorite?: boolean | undefined;
  onPlay?: (() => void) | undefined;
  onToggleFavorite?: (() => void) | undefined;
  onAddToQueue?: (() => void) | undefined;
  onPlayNext?: (() => void) | undefined;
  onOpenMenu?: (() => void) | undefined;
  menuLabel?: string | undefined;
  trailingSlot?: ReactNode | undefined;
  className?: string | undefined;
}

export const TrackRow = memo(function TrackRow({
  index,
  title,
  artist,
  album,
  coverSrc,
  codec,
  isHiRes,
  sampleRateHz,
  bitsPerSample,
  bitrateKbps,
  showInlineQualityBadge = false,
  showFormatChip = false,
  variant = 'default',
  subtitleSlot,
  badgeSlot,
  durationSeconds,
  tint = 'amber',
  isPlaying = false,
  isFavorite = false,
  onPlay,
  onToggleFavorite,
  onAddToQueue,
  onPlayNext,
  onOpenMenu,
  menuLabel,
  trailingSlot,
  className = '',
}: TrackRowProps) {
  const isAlbumVariant = variant === 'album';
  const resolvedNum = index ?? 1;
  const resolvedQualityChip =
    showFormatChip && codec
      ? sampleRateHz && sampleRateHz > 0
        ? `${codec.toUpperCase()} · ${String(Math.round(sampleRateHz / 1000))} kHz`
        : codec.toUpperCase()
      : null;
  const resolvedHiRes =
    isHiRes ??
    isTrackHiRes({
      codec,
      sampleRateHz,
      bitsPerSample,
      bitrateKbps,
    });

  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const lastSwipeAtRef = useRef(0);
  const swipeTouchRef = useRef<{
    startX: number;
    startY: number;
    locked: 'horizontal' | 'vertical' | null;
    rightAction: TrackSwipeAction;
    leftAction: TrackSwipeAction;
    offset: number;
  } | null>(null);

  const canRunSwipeAction = (action: TrackSwipeAction): boolean => {
    if (action === 'off') return false;
    if (action === 'favorite') return Boolean(onToggleFavorite);
    if (action === 'playlist') return Boolean(onOpenMenu);
    if (action === 'queue_next') {
      return Boolean(onPlayNext || onAddToQueue || onOpenMenu);
    }
    return Boolean(onAddToQueue || onOpenMenu);
  };

  const runSwipeAction = (action: TrackSwipeAction) => {
    if (action === 'favorite') {
      onToggleFavorite?.();
    } else if (action === 'playlist') {
      onOpenMenu?.();
    } else if (action === 'queue_next') {
      if (onPlayNext) {
        onPlayNext();
      } else if (onAddToQueue) {
        onAddToQueue();
      } else {
        onOpenMenu?.();
      }
    } else if (action === 'queue_end') {
      if (onAddToQueue) {
        onAddToQueue();
      } else {
        onOpenMenu?.();
      }
    }
  };

  const getSwipeHintLabel = (action: TrackSwipeAction): string => {
    if (action === 'favorite') return isFavorite ? 'Entfernen' : 'Favorit';
    if (action === 'queue_next') return 'Als Nächstes';
    if (action === 'queue_end') return 'Warteschlange';
    if (action === 'playlist') return 'Playlist';
    return '';
  };

  const handleTouchStart = (e: TouchEvent<HTMLLIElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const prefs = loadUiPrefs();
    if (
      !canRunSwipeAction(prefs.swipeRightAction) &&
      !canRunSwipeAction(prefs.swipeLeftAction)
    ) {
      swipeTouchRef.current = null;
      return;
    }
    swipeTouchRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      locked: null,
      rightAction: prefs.swipeRightAction,
      leftAction: prefs.swipeLeftAction,
      offset: 0,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLLIElement>) => {
    const state = swipeTouchRef.current;
    const touch = e.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (state.locked === null) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        state.locked = 'vertical';
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        state.locked = 'horizontal';
      } else {
        return;
      }
    }
    if (state.locked !== 'horizontal') return;
    const activeAction = dx > 0 ? state.rightAction : state.leftAction;
    if (!canRunSwipeAction(activeAction)) {
      state.offset = 0;
      setSwipeOffsetX(0);
      return;
    }
    const clamped = Math.max(-92, Math.min(92, dx * 0.85));
    state.offset = clamped;
    setSwipeOffsetX(clamped);
  };

  const handleTouchEnd = () => {
    const state = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (!state) return;
    if (state.locked === 'horizontal' && Math.abs(state.offset) >= 12) {
      lastSwipeAtRef.current = Date.now();
    }
    if (Math.abs(state.offset) >= 56) {
      const action = state.offset > 0 ? state.rightAction : state.leftAction;
      triggerHapticFeedback(12);
      runSwipeAction(action);
    }
    setSwipeOffsetX(0);
  };

  const handleTouchCancel = () => {
    swipeTouchRef.current = null;
    setSwipeOffsetX(0);
  };

  const activeSwipeHint =
    swipeOffsetX > 14
      ? getSwipeHintLabel(
          swipeTouchRef.current?.rightAction ?? loadUiPrefs().swipeRightAction,
        )
      : swipeOffsetX < -14
        ? getSwipeHintLabel(
            swipeTouchRef.current?.leftAction ?? loadUiPrefs().swipeLeftAction,
          )
        : '';

  return (
    <li
      data-track-row="true"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onClickCapture={(e) => {
        if (Date.now() - lastSwipeAtRef.current < 350) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      className={`relative overflow-hidden group rounded-xl transition-colors ${
        isPlaying
          ? 'bg-[var(--sn-accent-soft)]'
          : 'hover:bg-[var(--sn-bg-interactive)]/65 even:bg-[var(--sn-bg-surface)]/45'
      } ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-[var(--sn-accent)] origin-center transition-transform duration-300 ${
          isPlaying ? 'scale-y-100' : 'scale-y-0'
        }`}
      />
      {swipeOffsetX !== 0 && activeSwipeHint ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 flex items-center px-4 text-[11px] font-bold uppercase tracking-wider text-brand ${
            swipeOffsetX > 0 ? 'justify-start' : 'justify-end'
          }`}
          style={{
            background: 'color-mix(in srgb, var(--sn-accent) 16%, transparent)',
          }}
        >
          <span>{activeSwipeHint}</span>
        </div>
      ) : null}
      <div
        className="relative flex items-center justify-between gap-2 sm:gap-3 px-2 sm:px-3 py-1.5 sm:py-2 text-[13px]"
        style={{
          transform:
            swipeOffsetX !== 0
              ? `translate3d(${String(swipeOffsetX)}px, 0, 0)`
              : undefined,
          transition:
            swipeOffsetX === 0
              ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
              : undefined,
        }}
      >
        <button
          type="button"
          onClick={onPlay}
          aria-label={isPlaying ? `${title} pausieren` : `${title} abspielen`}
          className="sn-row-btn flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 sm:gap-3 rounded-lg py-0.5 text-left"
        >
          <span
            className={`sn-tabular w-6 shrink-0 text-center text-xs text-studio-muted ${
              isAlbumVariant
                ? 'inline-block align-middle'
                : 'hidden sm:inline-block align-middle'
            }`}
          >
            {isPlaying ? (
              <span
                className="inline-flex h-3.5 items-end gap-[2px]"
                aria-hidden="true"
              >
                <span className="eq-bar-1 w-[2.5px] rounded-full bg-brand" />
                <span className="eq-bar-2 w-[2.5px] rounded-full bg-brand" />
                <span className="eq-bar-3 w-[2.5px] rounded-full bg-brand" />
                <span className="eq-bar-4 w-[2.5px] rounded-full bg-brand" />
              </span>
            ) : (
              <>
                <span className="group-hover:hidden">
                  {String(resolvedNum)}
                </span>
                <span
                  className="hidden group-hover:inline-flex items-center justify-center text-[var(--sn-text-primary)]"
                  aria-hidden="true"
                >
                  <PlayIcon className="w-3.5 h-3.5" />
                </span>
              </>
            )}
          </span>

          {!isAlbumVariant ? (
            <Cover
              title={album ?? title}
              subtitle={artist}
              src={coverSrc ?? null}
              tint={tint}
              size="sm"
            />
          ) : null}

          <div
            className={`min-w-0 flex-1 grid grid-cols-1 items-center gap-0.5 sm:gap-2 ${
              isAlbumVariant
                ? 'sm:grid-cols-[1.6fr_1fr]'
                : 'sm:grid-cols-[1.5fr_1fr_1fr]'
            }`}
          >
            <div className="min-w-0 flex items-center gap-1.5 sm:gap-2">
              <p
                className={`truncate font-medium transition-colors ${
                  isPlaying
                    ? 'text-brand font-semibold'
                    : 'text-[var(--sn-text-primary)]'
                }`}
              >
                {title}
              </p>
              {badgeSlot}
              {showInlineQualityBadge && resolvedHiRes ? (
                <HiResBadge
                  active={isPlaying}
                  label={isPlaying ? 'HI-RES AKTIV' : 'HI-RES'}
                  detail={
                    codec ? `Hi-Res Lossless (${codec})` : 'Hi-Res Lossless'
                  }
                />
              ) : null}
            </div>
            <p className="truncate text-studio-muted text-xs sm:text-[13px]">
              {artist}
              {subtitleSlot ? (
                <span className="ml-1.5 text-[11px] sn-text-muted sm:hidden">
                  {subtitleSlot}
                </span>
              ) : null}
            </p>
            {!isAlbumVariant ? (
              <p className="hidden truncate text-studio-muted sm:block">
                {album ?? '—'}
              </p>
            ) : null}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {resolvedQualityChip ? (
            <span
              className={`sn-chip hidden sm:inline-flex ${
                resolvedHiRes ? 'sn-chip--accent' : ''
              }`}
            >
              {resolvedQualityChip}
            </span>
          ) : null}

          {onToggleFavorite ? (
            <button
              type="button"
              aria-label={
                isFavorite
                  ? `${title} aus Favoriten entfernen`
                  : `${title} favorisieren`
              }
              aria-pressed={isFavorite}
              onClick={onToggleFavorite}
              className={`sn-icon-btn sn-icon-btn-ghost ${
                onOpenMenu ? 'hidden sm:inline-flex ' : ''
              }${
                isFavorite
                  ? 'text-brand hover:bg-brand/10'
                  : 'sn-hover-reveal text-studio-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
              }`}
            >
              <HeartIcon
                filled={isFavorite}
                className={`w-4 h-4 ${isFavorite ? 'sn-heart-pop' : ''}`}
              />
            </button>
          ) : null}

          <span className="sn-tabular w-9 sm:w-11 text-right text-[11px] sm:text-xs text-studio-muted">
            {formatDurationSeconds(durationSeconds)}
          </span>

          {onAddToQueue ? (
            <IconButton
              label={`${title} in die Warteschlange`}
              onClick={onAddToQueue}
              className={onOpenMenu ? 'hidden sm:inline-flex' : ''}
            >
              <PlusIcon className="w-3.5 h-3.5" />
            </IconButton>
          ) : null}

          {onOpenMenu ? (
            <IconButton
              label={menuLabel ?? `Optionen für ${title}`}
              onClick={onOpenMenu}
            >
              <MoreHorizontalIcon className="w-4 h-4" />
            </IconButton>
          ) : null}

          {trailingSlot}
        </div>
      </div>
    </li>
  );
});

export function List({
  ariaLabel,
  children,
}: {
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <ul aria-label={ariaLabel} className="space-y-0.5">
      {children}
    </ul>
  );
}

/* ==========================================================================
   8. Sheet (Accessible Bottom Sheet with Focus Trap, Eyebrow & Escape Key)
   ========================================================================== */
function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string | null | undefined;
  tint?: ArtworkTintId | undefined;
  children: ReactNode;
}

export function Sheet({
  open,
  onClose,
  title,
  eyebrow = 'Aktuelle Wiedergabe',
  tint = 'amber',
  children,
}: SheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    sheetRef.current?.focus();

    function onKeyDown(e: globalThis.KeyboardEvent) {
      const modals = document.querySelectorAll('[aria-modal="true"]');
      if (modals.length > 0 && modals[modals.length - 1] !== sheetRef.current) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const focusable = getFocusableElements(sheetRef.current);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  const [sheetPullY, setSheetPullY] = useState(0);
  const sheetSwipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: SwipeAxis | null;
    dy: number;
  } | null>(null);

  if (!open) return null;

  const handleHeaderTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    sheetSwipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      dy: 0,
    };
  };

  const handleHeaderTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const state = sheetSwipeRef.current;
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
    setSheetPullY(clampedY);
  };

  const handleHeaderTouchEnd = () => {
    const state = sheetSwipeRef.current;
    sheetSwipeRef.current = null;
    setSheetPullY(0);
    if (!state || state.axis !== 'vertical' || state.dy <= 0) return;
    if (shouldTriggerSwipe(state.dy, Date.now() - state.startTime, 72, 0.5)) {
      triggerHapticFeedback(10);
      onClose();
    }
  };

  const handleHeaderTouchCancel = () => {
    sheetSwipeRef.current = null;
    setSheetPullY(0);
  };

  const sheetNode = (
    <div
      className="sn-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-art-tint={tint}
        style={
          sheetPullY > 0
            ? {
                transform: `translate3d(0, ${String(sheetPullY)}px, 0)`,
                transition: 'none',
              }
            : undefined
        }
        className="sn-sheet sn-dialog-enter flex flex-col overflow-hidden focus:outline-none"
      >
        <div
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
          onTouchCancel={handleHeaderTouchCancel}
          className="sn-hairline-b shrink-0 flex flex-col gap-2 px-5 pt-2.5 pb-3.5 sm:px-7 sm:pt-4 sm:pb-4"
        >
          <span
            aria-hidden="true"
            className="mx-auto block h-1 w-9 rounded-full bg-white/25 sm:hidden"
          />
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              {eyebrow ? (
                <p className="sn-text-muted text-xs truncate">{eyebrow}</p>
              ) : null}
              <h2 className="sn-text-primary text-base font-semibold truncate">
                {title}
              </h2>
            </div>
            <Button
              variant="secondary"
              onClick={onClose}
              ariaLabel={`${title} schließen`}
            >
              Schließen
            </Button>
          </div>
        </div>
        <div
          className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 sm:px-7 sm:pt-5"
          style={{
            paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(sheetNode, document.body)
    : sheetNode;
}

/* ==========================================================================
   9. Toast (Accessible Polite Live Region Notifications)
   ========================================================================== */
export type ToastTone = 'info' | 'success' | 'danger';

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string | undefined;
  tone: ToastTone;
}

export interface ToastActionsContextValue {
  pushToast: (title: string, detailOrTone?: string) => void;
  dismissToast: (id: string) => void;
}

export const ToastActionsContext =
  createContext<ToastActionsContextValue | null>(null);
export const ToastStateContext = createContext<readonly ToastMessage[]>([]);

function isToastTone(value: string | undefined): value is ToastTone {
  return value === 'info' || value === 'success' || value === 'danger';
}

function ToastViewport({
  dismissToast,
}: {
  dismissToast: (id: string) => void;
}) {
  const toasts = useContext(ToastStateContext);

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label="Benachrichtigungen"
      className="pointer-events-none fixed left-1/2 -translate-x-1/2 z-[95] flex w-full max-w-md flex-col gap-2 px-4"
      style={{ top: 'calc(0.75rem + var(--sn-safe-top))' }}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'danger' ? 'alert' : 'status'}
          className={`pointer-events-auto sn-dialog-surface sn-dialog-enter flex items-start justify-between gap-3 rounded-2xl p-3.5 ${
            t.tone === 'danger'
              ? 'border-[var(--sn-danger)]'
              : t.tone === 'success'
                ? 'border-[var(--sn-success)]/45'
                : ''
          }`}
        >
          <div className="min-w-0">
            <p
              className={`text-sm font-semibold ${
                t.tone === 'danger' ? 'sn-text-danger' : 'sn-text-primary'
              }`}
            >
              {t.title}
            </p>
            {t.detail && (
              <p className="sn-text-secondary mt-0.5 text-xs">{t.detail}</p>
            )}
          </div>
          <IconButton
            label={`Benachrichtigung ${t.title} schließen`}
            onClick={() => {
              dismissToast(t.id);
            }}
          >
            <CloseIcon className="w-3.5 h-3.5" />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((title: string, detailOrTone?: string) => {
    const id = `${String(Date.now())}-${String(Math.random()).slice(2, 7)}`;
    const tone: ToastTone = isToastTone(detailOrTone) ? detailOrTone : 'info';
    const detail = isToastTone(detailOrTone) ? undefined : detailOrTone;

    setToasts((prev) => {
      const next: ToastMessage = detail
        ? { id, title, detail, tone }
        : { id, title, tone };
      return [...prev.slice(-2), next];
    });

    if (tone !== 'danger') {
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    }
  }, []);

  const actionsValue = useMemo<ToastActionsContextValue>(
    () => ({ pushToast, dismissToast }),
    [pushToast, dismissToast],
  );

  return (
    <ToastActionsContext.Provider value={actionsValue}>
      <ToastStateContext.Provider value={toasts}>
        {children}
        <ToastViewport dismissToast={dismissToast} />
      </ToastStateContext.Provider>
    </ToastActionsContext.Provider>
  );
}

export function useToast(): ToastActionsContextValue {
  const ctx = useContext(ToastActionsContext);
  if (!ctx) {
    throw new ConfigError('useToast must be used within a ToastProvider');
  }
  return ctx;
}

/* ==========================================================================
   10. Skeleton (Calm Loading Placeholders)
   ========================================================================== */
export interface SkeletonProps {
  variant?: 'line' | 'title' | 'cover' | 'row' | undefined;
  count?: number | undefined;
  className?: string | undefined;
}

export function Skeleton({
  variant = 'row',
  count = 3,
  className,
}: SkeletonProps) {
  if (className) {
    return (
      <div
        aria-busy="true"
        aria-label="Inhalt wird geladen"
        className={`sn-skeleton ${className}`}
      />
    );
  }

  const items = Array.from({ length: Math.max(1, count) }, (_, i) => i);

  if (variant === 'cover') {
    return (
      <div
        aria-busy="true"
        aria-label="Cover wird geladen"
        className="sn-skeleton h-36 w-36 rounded-xl"
      />
    );
  }

  if (variant === 'title') {
    return (
      <div
        aria-busy="true"
        aria-label="Überschrift wird geladen"
        className="sn-skeleton h-7 w-48"
      />
    );
  }

  if (variant === 'line') {
    return (
      <div
        aria-busy="true"
        aria-label="Text wird geladen"
        className="space-y-2"
      >
        {items.map((idx) => (
          <div key={idx} className="sn-skeleton h-4 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      aria-label="Titelliste wird geladen"
      className="space-y-2.5"
    >
      {items.map((idx) => (
        <div
          key={idx}
          className="sn-surface-interactive flex items-center gap-3 px-3 py-2"
        >
          <div className="sn-skeleton h-11 w-11 shrink-0 rounded-md" />
          <div className="flex-1 space-y-2">
            <div className="sn-skeleton h-3.5 w-2/5" />
            <div className="sn-skeleton h-3 w-3/5" />
          </div>
          <div className="sn-skeleton h-3.5 w-10" />
        </div>
      ))}
    </div>
  );
}

/* ==========================================================================
   11. EmptyState & ErrorState (Consistent Zero-Data and Failure Panels)
   ========================================================================== */
export interface StateAction {
  label: string;
  onClick: () => void;
}

export interface EmptyStateProps {
  title: string;
  description?: string | undefined;
  icon?: ReactNode | undefined;
  action?: StateAction | undefined;
  className?: string | undefined;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={`sn-surface rounded-2xl flex flex-col items-center gap-2.5 p-8 text-center ${className ?? ''}`.trim()}
    >
      {icon ? (
        <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
          {icon}
        </div>
      ) : null}
      <p className="text-sm font-semibold">{title}</p>
      {description ? (
        <p className="sn-text-secondary max-w-md text-xs leading-relaxed">
          {description}
        </p>
      ) : null}
      {action ? (
        <div className="pt-2">
          <Button variant="secondary" onClick={action.onClick}>
            {action.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string | undefined;
  message?: string | undefined;
  onRetry?: (() => void) | undefined;
  className?: string | undefined;
}

export function ErrorState({
  title = 'Etwas ist schiefgelaufen',
  message,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-center gap-2 rounded-2xl border border-[var(--sn-danger)]/35 bg-[var(--sn-danger)]/10 p-8 text-center ${className ?? ''}`}
    >
      <p className="sn-text-danger text-sm font-semibold">{title}</p>
      {message ? (
        <p className="sn-text-secondary max-w-md text-xs leading-relaxed">
          {message}
        </p>
      ) : null}
      {onRetry ? (
        <div className="pt-2">
          <Button variant="secondary" onClick={onRetry}>
            Erneut versuchen
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/* ==========================================================================
   12. SectionHeader (Apple-Music-style title with optional "Alle anzeigen")
   ========================================================================== */
export interface SectionHeaderProps {
  title: string;
  eyebrow?: string | undefined;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  level?: 'title' | 'headline' | undefined;
}

export function SectionHeader({
  title,
  eyebrow,
  actionLabel = 'Alle anzeigen',
  onAction,
  level = 'title',
}: SectionHeaderProps) {
  const Heading = level === 'title' ? 'h2' : 'h3';
  return (
    <div className="sn-section-header">
      <div className="min-w-0 space-y-1">
        {eyebrow ? <p className="sn-eyebrow">{eyebrow}</p> : null}
        <Heading className={level === 'title' ? 'sn-title' : 'sn-headline'}>
          {title}
        </Heading>
      </div>
      {onAction ? (
        <button type="button" className="sn-section-link" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

/* ==========================================================================
   13. ConfirmDialog (Accessible Destructive & Confirmation Modal)
   ========================================================================== */
export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string | undefined;
  cancelLabel?: string | undefined;
  variant?: 'danger' | 'primary' | undefined;
  busy?: boolean | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Bestätigen',
  cancelLabel = 'Abbrechen',
  variant = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (dialogRef.current) {
      const focusable = getFocusableElements(dialogRef.current);
      if (focusable[0]) focusable[0].focus();
      else dialogRef.current.focus();
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape' && !busyRef.current) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCancelRef.current();
      } else if (e.key === 'Tab' && dialogRef.current) {
        const focusable = getFocusableElements(dialogRef.current);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  const dialogNode = (
    <div
      className="fixed inset-0 z-[88] flex items-center justify-center bg-black/65 backdrop-blur-md p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="w-full max-w-md sn-dialog-surface sn-dialog-enter p-5 sm:p-6 space-y-4 focus:outline-none"
      >
        <div className="space-y-1.5">
          <h2
            id={titleId}
            className="text-base font-bold text-[var(--sn-text-primary)]"
          >
            {title}
          </h2>
          <p id={descId} className="text-xs leading-relaxed text-studio-muted">
            {description}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={variant} disabled={busy} onClick={onConfirm}>
            {busy ? 'Bitte warten…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(dialogNode, document.body)
    : dialogNode;
}

/* ==========================================================================
   14. Disclosure (Progressive Disclosure Accordion for Studio & Onboarding)
   ========================================================================== */
export interface DisclosureProps {
  title: string;
  summary?: string | undefined;
  defaultOpen?: boolean | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  children: ReactNode;
  className?: string | undefined;
}

export function Disclosure({
  title,
  summary,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  children,
  className = '',
}: DisclosureProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const contentId = useId();

  function toggle() {
    const next = !isOpen;
    if (!isControlled) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  }

  return (
    <div
      className={`rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] overflow-hidden ${className}`.trim()}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={toggle}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.04] transition cursor-pointer"
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--sn-text-primary)] truncate">
            {title}
          </p>
          {summary ? (
            <p className="text-[11px] text-studio-muted truncate mt-0.5">
              {summary}
            </p>
          ) : null}
        </div>
        <ChevronDownIcon
          className={`w-4 h-4 shrink-0 text-studio-muted transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[var(--sn-text-primary)]' : ''
          }`}
        />
      </button>
      {isOpen ? (
        <div
          id={contentId}
          className="border-t border-[var(--sn-border-subtle)] p-4 space-y-3"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function TrackListHeader({
  showAlbumColumn = true,
  showCoverSpacer = true,
  className = '',
}: {
  showAlbumColumn?: boolean;
  showCoverSpacer?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`hidden md:flex items-center justify-between gap-3 px-3 py-2 border-b border-[var(--sn-border-subtle)] text-[11px] font-semibold uppercase tracking-[0.08em] text-studio-muted ${className}`.trim()}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span className="w-6 text-center shrink-0">#</span>
        {showCoverSpacer ? <span className="w-10 shrink-0" /> : null}
        <span className="min-w-0 flex-1 truncate">Titel</span>
        {showAlbumColumn ? (
          <span className="hidden lg:block w-48 xl:w-64 shrink-0 truncate">
            Album
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-3 shrink-0 pr-1">
        <span>Dauer</span>
      </div>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  ariaLabel,
  className = '',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const id = useId();
  const handleToggle = () => {
    if (!disabled) {
      onChange(!checked);
    }
  };

  const control = (
    <button
      id={label ? id : undefined}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel ?? label}
      disabled={disabled}
      onClick={handleToggle}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed ${
        checked
          ? 'bg-[var(--sn-accent)] border-transparent'
          : 'bg-[var(--sn-bg-interactive)] border-[var(--sn-border-strong)]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );

  if (!label && !description) {
    return (
      <div className={`inline-flex items-center ${className}`.trim()}>
        {control}
      </div>
    );
  }

  return (
    <div
      className={`flex items-center justify-between gap-3 ${className}`.trim()}
    >
      <label
        htmlFor={label ? id : undefined}
        className={`min-w-0 flex-1 space-y-0.5 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}
      >
        {label ? (
          <span className="block text-sm font-medium text-[var(--sn-text-primary)]">
            {label}
          </span>
        ) : null}
        {description ? (
          <span className="block text-xs text-studio-muted leading-snug">
            {description}
          </span>
        ) : null}
      </label>
      {control}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'children'
> {
  label?: string;
  hint?: string;
  error?: string;
  rightSlot?: ReactNode;
  options?: readonly SelectOption[];
  children?: ReactNode;
}

export function Select({
  label,
  hint,
  error,
  rightSlot,
  options,
  children,
  id: providedId,
  className = '',
  ...rest
}: SelectProps) {
  const autoId = useId();
  const selectId = providedId ?? autoId;
  const hintId = hint ? `${selectId}-hint` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="space-y-1.5 w-full">
      {label || rightSlot ? (
        <div className="flex items-center justify-between gap-2">
          {label ? (
            <label
              htmlFor={selectId}
              className="text-xs font-semibold text-studio-muted tracking-wide"
            >
              {label}
            </label>
          ) : (
            <span />
          )}
          {rightSlot}
        </div>
      ) : null}
      <select
        id={selectId}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`sn-input w-full ${
          error ? 'border-[var(--sn-danger)]' : ''
        } ${className}`.trim()}
        {...rest}
      >
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
      {error ? (
        <p id={errorId} role="alert" className="text-xs sn-text-danger">
          {error}
        </p>
      ) : null}
      {hint && !error ? (
        <p id={hintId} className="text-xs text-studio-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface SegmentedControlOption<T extends string = string> {
  value: T;
  label: string;
  badge?: string | number;
  icon?: ReactNode;
  disabled?: boolean;
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  onChange,
  options,
  size = 'md',
  fullWidth = false,
  className = '',
}: {
  ariaLabel: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedControlOption<T>[];
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}) {
  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const enabledOptions = options.filter((o) => !o.disabled);
    if (enabledOptions.length === 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % options.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + options.length) % options.length;
    }
    if (nextIdx >= 0) {
      const target = options[nextIdx];
      if (target && !target.disabled) {
        e.preventDefault();
        onChange(target.value);
      }
    }
  };

  const sizeClass =
    size === 'sm'
      ? 'min-h-9 px-3 py-1.5 text-xs'
      : 'min-h-10 px-3.5 py-2 text-[13px]';

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 rounded-xl p-1 bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] ${
        fullWidth ? 'w-full' : ''
      } ${className}`.trim()}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={opt.disabled}
            onClick={() => {
              onChange(opt.value);
            }}
            onKeyDown={(e) => {
              handleKeyDown(e, idx);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] disabled:opacity-45 disabled:cursor-not-allowed ${sizeClass} ${
              fullWidth ? 'flex-1' : ''
            } ${
              selected
                ? 'bg-[var(--sn-bg-elevated)] text-[var(--sn-text-primary)] font-semibold shadow-sm border border-[var(--sn-border-strong)]'
                : 'text-studio-muted hover:text-[var(--sn-text-primary)] border border-transparent'
            }`}
          >
            {opt.icon}
            <span className="truncate">{opt.label}</span>
            {opt.badge !== undefined ? (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--sn-bg-interactive)] text-studio-muted">
                {opt.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export type StatusBadgeTone =
  'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'hires';

const STATUS_BADGE_TONE_CLASSES: Record<StatusBadgeTone, string> = {
  neutral: 'sn-badge-neutral',
  accent: 'sn-badge-accent',
  success: 'sn-badge-success',
  warning: 'sn-badge-warning',
  danger: 'sn-badge-danger',
  hires: 'sn-badge-warning tracking-wider uppercase',
};

export function StatusBadge({
  tone = 'neutral',
  dot = false,
  children,
  className = '',
}: {
  tone?: StatusBadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 ${STATUS_BADGE_TONE_CLASSES[tone]} ${className}`.trim()}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full bg-current shrink-0"
        />
      ) : null}
      {children}
    </span>
  );
}

export function SettingsGroup({
  title,
  description,
  children,
  className = '',
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`space-y-1.5 ${className}`.trim()}>
      {title ? (
        <h3 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-studio-muted">
          {title}
        </h3>
      ) : null}
      <div className="sn-settings-group divide-y divide-[var(--sn-border-subtle)]">
        {children}
      </div>
      {description ? (
        <p className="px-2 text-xs text-studio-muted leading-relaxed">
          {description}
        </p>
      ) : null}
    </section>
  );
}

export function SettingsRow({
  label,
  description,
  icon,
  trailing,
  onClick,
  disabled = false,
  tone = 'default',
  className = '',
}: {
  label: string;
  description?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  className?: string;
}) {
  const labelColorClass =
    tone === 'danger' ? 'sn-text-danger' : 'text-[var(--sn-text-primary)]';

  const content = (
    <>
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {icon ? (
          <span
            aria-hidden="true"
            className={`shrink-0 flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--sn-bg-interactive)] ${
              tone === 'danger' ? 'sn-text-danger' : 'text-studio-muted'
            }`}
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className={`text-sm font-medium truncate ${labelColorClass}`}>
            {label}
          </div>
          {description ? (
            <div className="text-xs text-studio-muted leading-snug line-clamp-2">
              {description}
            </div>
          ) : null}
        </div>
      </div>
      <div className="shrink-0 flex items-center gap-2">
        {trailing}
        {onClick && trailing === undefined ? (
          <ChevronRightIcon className="w-4 h-4 text-studio-muted shrink-0" />
        ) : null}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={`sn-settings-row w-full text-left flex items-center justify-between gap-3 transition-colors hover:bg-[var(--sn-bg-interactive)] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sn-focus-ring)] ${className}`.trim()}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={`sn-settings-row flex items-center justify-between gap-3 ${className}`.trim()}
    >
      {content}
    </div>
  );
}

const FORM_ALERT_CLASSES = {
  danger: 'sn-badge-danger',
  warning: 'sn-badge-warning',
  success: 'sn-badge-success',
  info: 'sn-badge-accent',
} as const;

export function FormAlert({
  tone = 'danger',
  title,
  message,
  className = '',
}: {
  tone?: 'danger' | 'warning' | 'success' | 'info';
  title?: string;
  message: string;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${FORM_ALERT_CLASSES[tone]} ${className}`.trim()}
    >
      {title ? <p className="font-semibold mb-0.5">{title}</p> : null}
      <p className="font-medium">{message}</p>
    </div>
  );
}

const EDITORIAL_HERO_TINTS: Record<ArtworkTintId, string> = {
  amber: 'rgba(245, 158, 11, 0.22)',
  cobalt: 'rgba(59, 130, 246, 0.22)',
  emerald: 'rgba(16, 185, 129, 0.22)',
  rose: 'rgba(250, 45, 72, 0.22)',
  slate: 'rgba(148, 163, 184, 0.18)',
};

export function EditorialHero({
  eyebrow,
  title,
  subtitle,
  meta,
  artwork,
  backdropImageUrl,
  tint = 'rose',
  actions,
  topBar,
  className = '',
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  meta?: ReactNode;
  artwork: ReactNode;
  backdropImageUrl?: string | null;
  tint?: ArtworkTintId;
  actions?: ReactNode;
  topBar?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`relative overflow-hidden rounded-3xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-5 sm:p-7 ${className}`.trim()}
    >
      {backdropImageUrl ? (
        <img
          src={backdropImageUrl}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-20 blur-3xl saturate-150"
        />
      ) : null}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 18% 20%, ${EDITORIAL_HERO_TINTS[tint]}, transparent 64%)`,
        }}
      />
      <div className="relative z-10 space-y-5">
        {topBar ? <div>{topBar}</div> : null}
        <div className="flex flex-col sm:flex-row sm:items-end gap-5 sm:gap-7">
          <div className="shrink-0 self-start sm:self-end">{artwork}</div>
          <div className="min-w-0 flex-1 space-y-2.5">
            {eyebrow ? (
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand">
                {eyebrow}
              </p>
            ) : null}
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[var(--sn-text-primary)] leading-tight break-words">
              {title}
            </h1>
            {subtitle ? (
              <p className="text-sm sm:text-base text-[var(--sn-text-secondary)] max-w-2xl leading-relaxed">
                {subtitle}
              </p>
            ) : null}
            {meta ? (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-studio-muted">
                {meta}
              </div>
            ) : null}
            {actions ? (
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                {actions}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

export function CoverCardSkeleton({
  count = 6,
  round = false,
  className = '',
}: {
  count?: number;
  round?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 ${className}`.trim()}
    >
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className="space-y-2.5">
          <Skeleton
            className={`aspect-square w-full ${
              round ? 'rounded-full' : 'rounded-2xl'
            }`}
          />
          <Skeleton className="h-3.5 w-4/5 rounded-md" />
          <Skeleton className="h-3 w-3/5 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function HeroSkeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-3xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-5 sm:p-7 ${className}`.trim()}
    >
      <div className="flex flex-col sm:flex-row sm:items-end gap-5 sm:gap-7">
        <Skeleton className="w-40 h-40 sm:w-48 sm:h-48 rounded-2xl shrink-0" />
        <div className="flex-1 space-y-3 min-w-0">
          <Skeleton className="h-3 w-24 rounded-full" />
          <Skeleton className="h-8 w-3/4 max-w-md rounded-xl" />
          <Skeleton className="h-4 w-2/3 max-w-lg rounded-lg" />
          <div className="flex gap-2.5 pt-2">
            <Skeleton className="h-10 w-32 rounded-xl" />
            <Skeleton className="h-10 w-28 rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
