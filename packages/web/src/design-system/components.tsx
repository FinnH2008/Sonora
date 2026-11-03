import {
  createContext,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
} from 'react';
import {
  type ArtworkTintId,
  clampSliderValue,
  formatDurationSeconds,
} from './theme.js';

/* ==========================================================================
   1. Button
   ========================================================================== */
export interface ButtonProps {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | undefined;
  fullWidth?: boolean | undefined;
  disabled?: boolean | undefined;
  type?: 'button' | 'submit' | 'reset' | undefined;
  onClick?: (() => void) | undefined;
  ariaLabel?: string | undefined;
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
  className = '',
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
  const resolvedLabel = label ?? ariaLabel ?? 'Button';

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
   5. Tabs (Segmented ARIA Tablist with Arrow-Key Navigation)
   ========================================================================== */
export interface TabItem {
  id: string;
  label: string;
  badge?: string | undefined;
}

export interface TabsProps {
  ariaLabel: string;
  tabs?: readonly TabItem[] | undefined;
  items?: readonly TabItem[] | undefined;
  activeId: string;
  onChange: (id: string) => void;
}

export function Tabs({
  ariaLabel,
  tabs,
  items,
  activeId,
  onChange,
}: TabsProps) {
  const resolvedTabs = tabs ?? items ?? [];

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
            className="sn-tab"
          >
            {tab.label}
            {tab.badge ? (
              <span className="sn-tabular ml-1.5 opacity-80">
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
   6. Cover (1:1 Album Art Frame with Restrained Palette SVG Sleeve)
   ========================================================================== */
export interface CoverProps {
  title: string;
  subtitle?: string | undefined;
  tint?: ArtworkTintId | undefined;
  size?: 'sm' | 'md' | 'lg' | 'xl' | undefined;
  imageUrl?: string | null | undefined;
  src?: string | null | undefined;
}

const TINT_PALETTES: Record<
  ArtworkTintId,
  { bgStart: string; bgEnd: string; ring: string; center: string }
> = {
  amber: {
    bgStart: '#2b1810',
    bgEnd: '#141115',
    ring: '#e07a3c',
    center: '#f4c095',
  },
  cobalt: {
    bgStart: '#101d33',
    bgEnd: '#0f131c',
    ring: '#4484e4',
    center: '#9dc0f5',
  },
  emerald: {
    bgStart: '#0f2920',
    bgEnd: '#0e1514',
    ring: '#3ea87a',
    center: '#9be0c2',
  },
  rose: {
    bgStart: '#2d141d',
    bgEnd: '#151116',
    ring: '#d65c76',
    center: '#f2a7b8',
  },
  slate: {
    bgStart: '#1d222b',
    bgEnd: '#111318',
    ring: '#8a94a6',
    center: '#d0d5df',
  },
};

export function Cover({
  title,
  subtitle,
  tint = 'amber',
  size = 'md',
  imageUrl,
  src,
}: CoverProps) {
  const sizeClasses =
    size === 'sm'
      ? 'w-11 h-11 rounded-md'
      : size === 'md'
        ? 'w-16 h-16 rounded-lg'
        : size === 'lg'
          ? 'w-36 h-36 rounded-xl'
          : 'w-64 h-64 sm:w-72 sm:h-72 rounded-2xl';

  const palette = TINT_PALETTES[tint];
  const resolvedSrc =
    imageUrl && !imageUrl.startsWith('/api/v1/cover/') ? imageUrl : undefined;
  const [useFallbackSvg, setUseFallbackSvg] = useState(false);

  return (
    <div
      className={`relative shrink-0 select-none overflow-hidden border border-white/10 ${sizeClasses}`}
      aria-label={
        subtitle ? `${title} by ${subtitle} cover art` : `${title} cover art`
      }
      role="img"
      data-cover-src={src ?? imageUrl ?? undefined}
    >
      {resolvedSrc && !useFallbackSvg ? (
        <img
          src={resolvedSrc}
          alt={title}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => {
            setUseFallbackSvg(true);
          }}
        />
      ) : (
        <svg
          viewBox="0 0 120 120"
          className="block h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={`grad-${tint}`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor={palette.bgStart} />
              <stop offset="100%" stopColor={palette.bgEnd} />
            </linearGradient>
          </defs>
          <rect width="120" height="120" fill={`url(#grad-${tint})`} />
          <circle
            cx="60"
            cy="60"
            r="42"
            fill="none"
            stroke={palette.ring}
            strokeOpacity="0.28"
            strokeWidth="1.25"
          />
          <circle
            cx="60"
            cy="60"
            r="28"
            fill="none"
            stroke={palette.ring}
            strokeOpacity="0.45"
            strokeWidth="1"
          />
          <circle
            cx="60"
            cy="60"
            r="11"
            fill={palette.ring}
            fillOpacity="0.85"
          />
          <circle cx="60" cy="60" r="3.5" fill={palette.center} />
        </svg>
      )}
    </div>
  );
}

/* ==========================================================================
   7. List & TrackRow (Media List with Unboxed Metadata & >=44px Actions)
   ========================================================================== */
export interface TrackRowProps {
  trackNumber?: number | undefined;
  index?: number | undefined;
  title: string;
  artist: string;
  album?: string | undefined;
  codec?: string | undefined;
  codecBadge?: string | undefined;
  durationSeconds: number;
  tint?: ArtworkTintId | undefined;
  isPlaying?: boolean | undefined;
  isStarred?: boolean | undefined;
  isFavorite?: boolean | undefined;
  onPlayToggle?: (() => void) | undefined;
  onPlay?: (() => void) | undefined;
  onStarToggle?: (() => void) | undefined;
  onToggleFavorite?: (() => void) | undefined;
  onAddToQueue?: (() => void) | undefined;
  trailingSlot?: ReactNode | undefined;
}

export function TrackRow({
  trackNumber,
  index,
  title,
  artist,
  album = 'Studio Master',
  codec,
  codecBadge,
  durationSeconds,
  tint = 'amber',
  isPlaying = false,
  isStarred,
  isFavorite,
  onPlayToggle,
  onPlay,
  onStarToggle,
  onToggleFavorite,
  onAddToQueue,
  trailingSlot,
}: TrackRowProps) {
  const resolvedNum = trackNumber ?? index ?? 1;
  const resolvedCodec = codec ?? codecBadge ?? 'AUDIO';
  const resolvedStarred = isStarred ?? isFavorite ?? false;
  const handlePlay = onPlayToggle ?? onPlay;
  const handleStar = onStarToggle ?? onToggleFavorite;

  return (
    <li className="sn-hairline-b flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 transition-colors last:border-b-0 hover:bg-white/[0.03]">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="sn-tabular sn-text-muted w-6 shrink-0 text-right text-xs">
          {String(resolvedNum).padStart(2, '0')}
        </span>

        <button
          type="button"
          onClick={handlePlay}
          aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
          className="sn-row-btn flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md py-1 text-left"
        >
          <Cover title={album} subtitle={artist} tint={tint} size="sm" />
          <div className="min-w-0 flex-1">
            <p
              className={`truncate text-sm font-semibold ${
                isPlaying ? 'sn-text-accent' : 'sn-text-primary'
              }`}
            >
              {title}
            </p>
            <p className="sn-text-secondary mt-0.5 truncate text-xs">
              <span>{artist}</span>
              <span aria-hidden="true"> · </span>
              <span>{album}</span>
              <span aria-hidden="true"> · </span>
              <span className="sn-tabular sn-text-muted">{resolvedCodec}</span>
            </p>
          </div>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <span className="sn-tabular sn-text-muted mr-2 hidden text-xs sm:inline">
          {formatDurationSeconds(durationSeconds)}
        </span>

        {handleStar ? (
          <IconButton
            label={
              resolvedStarred
                ? `Remove ${title} from favorites`
                : `Favorite ${title}`
            }
            active={resolvedStarred}
            onClick={handleStar}
          >
            <span aria-hidden="true" className="text-base leading-none">
              {resolvedStarred ? '♥' : '♡'}
            </span>
          </IconButton>
        ) : null}

        {onAddToQueue && (
          <IconButton label={`Queue ${title}`} onClick={onAddToQueue}>
            <span aria-hidden="true" className="font-mono text-sm">
              +Q
            </span>
          </IconButton>
        )}

        {trailingSlot}
      </div>
    </li>
  );
}

export function List({
  ariaLabel,
  children,
}: {
  ariaLabel: string;
  children: ReactNode;
}) {
  return (
    <ul aria-label={ariaLabel} className="divide-y divide-transparent">
      {children}
    </ul>
  );
}

/* ==========================================================================
   8. Sheet (Accessible Bottom Sheet with Safe-Area Padding & Escape Key)
   ========================================================================== */
export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  tint?: ArtworkTintId | undefined;
  children: ReactNode;
}

export function Sheet({
  open,
  onClose,
  title,
  tint = 'amber',
  children,
}: SheetProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="sn-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-art-tint={tint}
        className="sn-sheet p-5 sm:p-7"
      >
        <div className="sn-hairline-b flex items-center justify-between gap-4 pb-4">
          <div>
            <p className="sn-text-muted text-xs">Now Playing Sheet</p>
            <h2 className="sn-text-primary text-base font-semibold">{title}</h2>
          </div>
          <Button
            variant="secondary"
            onClick={onClose}
            ariaLabel="Collapse player sheet"
          >
            Collapse
          </Button>
        </div>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}

/* ==========================================================================
   9. Toast (Accessible Polite Live Region Notifications)
   ========================================================================== */
export interface ToastMessage {
  id: string;
  title: string;
  detail?: string | undefined;
}

interface ToastContextValue {
  pushToast: (title: string, detail?: string) => void;
  dismissToast: (id: string) => void;
  toasts: readonly ToastMessage[];
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((title: string, detail?: string) => {
    const id = `${String(Date.now())}-${String(Math.random()).slice(2, 7)}`;
    setToasts((prev) => {
      const next: ToastMessage = detail ? { id, title, detail } : { id, title };
      return [...prev.slice(-2), next];
    });
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast, toasts }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="pointer-events-none fixed top-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="sn-surface pointer-events-auto flex items-start justify-between gap-3 p-3.5 shadow-lg"
          >
            <div className="min-w-0">
              <p className="sn-text-primary text-sm font-semibold">{t.title}</p>
              {t.detail && (
                <p className="sn-text-secondary mt-0.5 text-xs">{t.detail}</p>
              )}
            </div>
            <IconButton
              label={`Dismiss notification ${t.title}`}
              onClick={() => {
                dismissToast(t.id);
              }}
            >
              <span aria-hidden="true" className="text-xs">
                ✕
              </span>
            </IconButton>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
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
        aria-label="Loading content"
        className={`sn-skeleton ${className}`}
      />
    );
  }

  const items = Array.from({ length: Math.max(1, count) }, (_, i) => i);

  if (variant === 'cover') {
    return (
      <div
        aria-busy="true"
        aria-label="Loading album cover"
        className="sn-skeleton h-36 w-36 rounded-xl"
      />
    );
  }

  if (variant === 'title') {
    return (
      <div
        aria-busy="true"
        aria-label="Loading heading"
        className="sn-skeleton h-7 w-48"
      />
    );
  }

  if (variant === 'line') {
    return (
      <div aria-busy="true" aria-label="Loading text" className="space-y-2">
        {items.map((idx) => (
          <div key={idx} className="sn-skeleton h-4 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      aria-label="Loading track list"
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
