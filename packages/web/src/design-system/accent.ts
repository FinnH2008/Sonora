import { useEffect, useState } from 'react';
import { loadUiPrefs, type AccentColorId, type AccentMode } from '../prefs.js';

export interface AccentPreset {
  id: AccentColorId;
  label: string;
  hex: string;
}

/** Selectable fixed accent colours (German labels for the settings UI). */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'rose', label: 'Rot', hex: '#fa243c' },
  { id: 'amber', label: 'Bernstein', hex: '#f59e0b' },
  { id: 'cobalt', label: 'Blau', hex: '#3b82f6' },
  { id: 'emerald', label: 'Grün', hex: '#10b981' },
  { id: 'violet', label: 'Violett', hex: '#8b5cf6' },
];

const ACCENT_VARIABLES = [
  '--sn-user-accent',
  '--sn-user-accent-hover',
  '--sn-user-accent-soft',
  '--sn-user-accent-border',
  '--sn-user-accent-contrast',
] as const;

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const digits = match?.[1];
  if (!digits) return null;
  return [
    parseInt(digits.slice(0, 2), 16),
    parseInt(digits.slice(2, 4), 16),
    parseInt(digits.slice(4, 6), 16),
  ];
}

function toHex(rgb: readonly [number, number, number]): string {
  return `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** WCAG relative luminance (0..1) of an sRGB colour. */
export function relativeLuminance(rgb: readonly [number, number, number]) {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function mix(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Nudges an accent towards white (dark theme) or black (light theme) until it
 * reaches ≥ 4.5:1 contrast against the theme canvas, so cover-derived colours
 * never produce unreadable text or controls.
 */
export function ensureAccentContrast(
  hex: string,
  theme: 'dark' | 'light',
): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const canvasLum = theme === 'dark' ? 0 : 1;
  const target: [number, number, number] =
    theme === 'dark' ? [255, 255, 255] : [0, 0, 0];
  let current: [number, number, number] = [rgb[0], rgb[1], rgb[2]];
  for (let step = 0; step <= 20; step += 1) {
    const lum = relativeLuminance(current);
    const ratio =
      (Math.max(lum, canvasLum) + 0.05) / (Math.min(lum, canvasLum) + 0.05);
    if (ratio >= 4.5) break;
    current = mix(rgb, target, (step + 1) * 0.05);
  }
  return toHex(current);
}

/**
 * Builds the CSS custom properties for the active accent, or `null` when the
 * stylesheet defaults should apply (no usable colour available).
 */
export function resolveAccentVariables(options: {
  mode: AccentMode;
  colorId: AccentColorId;
  coverHex: string | null;
  theme: 'dark' | 'light';
}): Record<(typeof ACCENT_VARIABLES)[number], string> | null {
  const preset =
    ACCENT_PRESETS.find((p) => p.id === options.colorId) ?? ACCENT_PRESETS[0];
  const source =
    options.mode === 'cover' && options.coverHex
      ? options.coverHex
      : (preset?.hex ?? null);
  if (!source) return null;
  const base = ensureAccentContrast(source, options.theme);
  const rgb = parseHex(base);
  if (!rgb) return null;
  const hover = toHex(
    mix(rgb, options.theme === 'dark' ? [255, 255, 255] : [0, 0, 0], 0.14),
  );
  const onAccent = relativeLuminance(rgb) > 0.4 ? '#12100b' : '#ffffff';
  const rStr = String(Math.round(rgb[0]));
  const gStr = String(Math.round(rgb[1]));
  const bStr = String(Math.round(rgb[2]));
  return {
    '--sn-user-accent': base,
    '--sn-user-accent-hover': hover,
    '--sn-user-accent-soft': `rgba(${rStr}, ${gStr}, ${bStr}, ${options.theme === 'dark' ? '0.16' : '0.11'})`,
    '--sn-user-accent-border': `rgba(${rStr}, ${gStr}, ${bStr}, ${options.theme === 'dark' ? '0.38' : '0.3'})`,
    '--sn-user-accent-contrast': onAccent,
  };
}

/**
 * Applies the user's accent choice to `:root`. The accent crossfades smoothly
 * when the track cover or chosen accent changes.
 */
export function useAccentTheme(
  theme: 'dark' | 'light',
  coverHex: string | null,
): void {
  const [prefs, setPrefs] = useState(() => loadUiPrefs());
  useEffect(() => {
    const sync = () => {
      setPrefs(loadUiPrefs());
    };
    window.addEventListener('sonora:ui-prefs-changed', sync);
    return () => {
      window.removeEventListener('sonora:ui-prefs-changed', sync);
    };
  }, []);

  const { accentMode, accentColor } = prefs;
  useEffect(() => {
    const root = document.documentElement;
    const vars = resolveAccentVariables({
      mode: accentMode,
      colorId: accentColor,
      coverHex,
      theme,
    });
    // Rose is the stylesheet default when in fixed mode (or cover mode with no active cover):
    // removing overrides restores the exact contrast-tuned dark (#fa243c) / light (#d70015) defaults.
    const useDefaults =
      vars === null ||
      (accentColor === 'rose' && (accentMode === 'fixed' || coverHex === null));
    for (const name of ACCENT_VARIABLES) {
      if (useDefaults || !vars) {
        root.style.removeProperty(name);
      } else {
        root.style.setProperty(name, vars[name]);
      }
    }
    root.dataset.accentMode = accentMode;
  }, [accentMode, accentColor, coverHex, theme]);
}
