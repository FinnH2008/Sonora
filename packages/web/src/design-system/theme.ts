export type ThemeMode = 'dark' | 'light';

export type ArtworkTintId = 'amber' | 'cobalt' | 'emerald' | 'rose' | 'slate';
export type ArtworkTintPreset = ArtworkTintId;

export interface ColorTokenSpec {
  variable: string;
  role: string;
  darkValue: string;
  lightValue: string;
  darkContrastRatio: number;
  lightContrastRatio: number;
}

export interface ScaleTokenSpec {
  variable: string;
  value: string;
  usage: string;
}

export const COLOR_TOKENS_SPEC: readonly ColorTokenSpec[] = [
  {
    variable: '--sn-bg-canvas',
    role: 'Primary viewport canvas (60% budget)',
    darkValue: '#111315',
    lightValue: '#f7f6f2',
    darkContrastRatio: 1.0,
    lightContrastRatio: 1.0,
  },
  {
    variable: '--sn-bg-elevated',
    role: 'Elevated surface / player sheet (30% budget)',
    darkValue: '#181b1e',
    lightValue: '#ffffff',
    darkContrastRatio: 1.15,
    lightContrastRatio: 1.08,
  },
  {
    variable: '--sn-text-primary',
    role: 'Primary titles, track names, active controls',
    darkValue: '#edf0f3',
    lightValue: '#141518',
    darkContrastRatio: 16.2,
    lightContrastRatio: 16.4,
  },
  {
    variable: '--sn-text-secondary',
    role: 'Artist names, album subtitles, navigation',
    darkValue: '#a3abb6',
    lightValue: '#4e525c',
    darkContrastRatio: 7.8,
    lightContrastRatio: 7.4,
  },
  {
    variable: '--sn-text-muted',
    role: 'Durations, codecs, secondary metadata',
    darkValue: '#7e8691',
    lightValue: '#666b76',
    darkContrastRatio: 4.8,
    lightContrastRatio: 4.8,
  },
  {
    variable: '--sn-accent',
    role: 'Primary play CTA, active scrubber thumb (10% budget)',
    darkValue: '#e5a93c',
    lightValue: '#b86b14',
    darkContrastRatio: 8.9,
    lightContrastRatio: 4.7,
  },
] as const;

export const TYPE_SCALE_SPEC: readonly ScaleTokenSpec[] = [
  {
    variable: '--sn-text-xs',
    value: '0.75rem (12px)',
    usage: 'Codec metadata, timestamps, tabular counters',
  },
  {
    variable: '--sn-text-sm',
    value: '0.875rem (14px)',
    usage: 'Artist/album subtitles, buttons, tabs',
  },
  {
    variable: '--sn-text-base',
    value: '0.9375rem (15px)',
    usage: 'Track row titles, form inputs, body prose',
  },
  {
    variable: '--sn-text-lg',
    value: '1.125rem (18px)',
    usage: 'Section headings, sheet headers',
  },
  {
    variable: '--sn-text-xl',
    value: '1.375rem (22px)',
    usage: 'Full-screen player track title',
  },
  {
    variable: '--sn-text-2xl',
    value: 'clamp(1.5rem, 2.5vw, 2.125rem)',
    usage: 'Album / artist hero display heading',
  },
] as const;

export const SPACING_AND_RADII_SPEC: readonly ScaleTokenSpec[] = [
  {
    variable: '--sn-touch-min',
    value: '2.75rem (44px)',
    usage: 'Mandatory minimum touch target for all buttons & sliders',
  },
  {
    variable: '--sn-space-4',
    value: '1rem (16px)',
    usage: 'Minimum container padding & row horizontal rhythm',
  },
  {
    variable: '--sn-radius-md',
    value: '0.625rem (10px)',
    usage: 'Buttons, inputs, album cover sleeves',
  },
  {
    variable: '--sn-radius-lg',
    value: '0.875rem (14px)',
    usage: 'Elevated panels & gallery sections',
  },
  {
    variable: '--sn-radius-xl',
    value: '1.25rem (20px)',
    usage: 'Expandable bottom player sheet',
  },
] as const;

/**
 * Formats a duration in seconds as tabular `MM:SS` or `H:MM:SS`.
 */
export function formatDurationSeconds(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) {
    return '00:00';
  }
  const totalSeconds = Math.floor(rawSeconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const paddedMinutes = String(minutes).padStart(2, '0');
  const paddedSeconds = String(seconds).padStart(2, '0');

  if (hours > 0) {
    return `${String(hours)}:${paddedMinutes}:${paddedSeconds}`;
  }
  return `${paddedMinutes}:${paddedSeconds}`;
}

/**
 * Formats seconds into human-readable spoken text for screen readers (`aria-valuetext`).
 */
export function formatDurationAccessible(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) {
    return '0 seconds';
  }
  const totalSeconds = Math.floor(rawSeconds);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes === 0) {
    return `${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  return `${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'} ${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`;
}

export function clampSliderValue(
  value: number,
  min: number,
  max: number,
): number {
  if (!Number.isFinite(value)) return min;
  if (max <= min) return min;
  return Math.min(Math.max(value, min), max);
}

export function stepSliderValue(
  current: number,
  delta: number,
  min: number,
  max: number,
): number {
  return clampSliderValue(current + delta, min, max);
}

const ARTWORK_TINTS: readonly ArtworkTintId[] = [
  'amber',
  'cobalt',
  'emerald',
  'rose',
  'slate',
];

/**
 * Deterministically maps an album/track title or ID to a restrained artwork tint preset.
 */
export function resolveArtworkTintFromString(seed: string): ArtworkTintId {
  const clean = seed.trim();
  if (!clean) return 'amber';
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return ARTWORK_TINTS[hash % ARTWORK_TINTS.length] ?? 'amber';
}
