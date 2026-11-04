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
    role: 'Primary viewport canvas (Apple Music OLED Obsidian / Alabaster)',
    darkValue: '#09090b',
    lightValue: '#f5f5f7',
    darkContrastRatio: 1.0,
    lightContrastRatio: 1.0,
  },
  {
    variable: '--sn-bg-elevated',
    role: 'Elevated surface / Liquid Glass sheet (30% budget)',
    darkValue: '#1c1c21',
    lightValue: '#ffffff',
    darkContrastRatio: 1.18,
    lightContrastRatio: 1.06,
  },
  {
    variable: '--sn-text-primary',
    role: 'Primary titles, track names, active controls',
    darkValue: '#f5f5f7',
    lightValue: '#1d1d1f',
    darkContrastRatio: 17.4,
    lightContrastRatio: 16.8,
  },
  {
    variable: '--sn-text-secondary',
    role: 'Artist names, album subtitles, navigation',
    darkValue: '#a1a1aa',
    lightValue: '#515154',
    darkContrastRatio: 7.6,
    lightContrastRatio: 7.5,
  },
  {
    variable: '--sn-text-muted',
    role: 'Durations, secondary metadata',
    darkValue: '#7e7e87',
    lightValue: '#6e6e73',
    darkContrastRatio: 4.8,
    lightContrastRatio: 4.8,
  },
  {
    variable: '--sn-accent',
    role: 'Primary Apple Music Crimson CTA & active highlight (10% budget)',
    darkValue: '#fa243c',
    lightValue: '#d70015',
    darkContrastRatio: 5.4,
    lightContrastRatio: 5.3,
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
