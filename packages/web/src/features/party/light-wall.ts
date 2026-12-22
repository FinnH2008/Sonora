/** Rechenteil der Lichtwand, ohne Canvas, damit er prüfbar bleibt. */

/** Ruhezone um den Code, von allen Scannern verlangt. */
export const QUIET_ZONE = 4;
/** Größe der Wand, solange noch kein Code feststeht. */
export const DEFAULT_GRID = 37;
export const MORPH_MS = 1150;
const MORPH_CELL_SHARE = 0.42;

export type Rgb = readonly [number, number, number];

/** Code samt Ruhezone als Raster: `true` heißt dunkles Feld. */
export function codeGrid(matrix: readonly (readonly boolean[])[]): {
  size: number;
  dark: Uint8Array;
} {
  const size = matrix.length + QUIET_ZONE * 2;
  const dark = new Uint8Array(size * size);
  matrix.forEach((row, y) => {
    row.forEach((cell, x) => {
      if (cell) dark[(y + QUIET_ZONE) * size + x + QUIET_ZONE] = 1;
    });
  });
  return { size, dark };
}

/** Fester Zufallswert 0–1 je Lichtpunkt. */
export function cellNoise(index: number): number {
  const value = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Fortschritt eines Lichtpunkts beim Umbau, 0–1. Der Umbau läuft von der
 * Mitte nach außen; am Ende (`progress` 1) sind alle Punkte fertig.
 */
export function cellProgress(
  progress: number,
  distance: number,
  noise: number,
): number {
  const delay =
    (1 - MORPH_CELL_SHARE) * (0.78 * Math.min(1, distance) + 0.22 * noise);
  const t = Math.min(1, Math.max(0, (progress - delay) / MORPH_CELL_SHARE));
  return t * t * (3 - 2 * t);
}

/** Farbverlauf für die Wand, wenn es kein Cover gibt. */
export function gradientGrid(size: number, from: Rgb, to: Rgb): Uint8Array {
  const out = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const t = (x + y) / (2 * (size - 1));
      const at = (y * size + x) * 3;
      for (let c = 0; c < 3; c += 1) {
        const a = from[c] ?? 0;
        const b = to[c] ?? 0;
        out[at + c] = Math.round(a + (b - a) * t);
      }
    }
  }
  return out;
}

/**
 * Hellt ein dunkles Bild so weit auf, dass seine hellsten Stellen leuchten,
 * und kräftigt die Farben. Lichtpunkte auf Schwarz wirken sonst stumpf.
 */
export function lightUp(rgb: Uint8Array): Uint8Array {
  const peaks: number[] = [];
  for (let i = 0; i < rgb.length; i += 3) {
    peaks.push(Math.max(rgb[i] ?? 0, rgb[i + 1] ?? 0, rgb[i + 2] ?? 0));
  }
  peaks.sort((a, b) => a - b);
  const bright = peaks[Math.floor(peaks.length * 0.94)] ?? 255;
  const gain = Math.min(3.2, Math.max(1, 240 / Math.max(1, bright)));
  const out = new Uint8Array(rgb.length);
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i] ?? 0;
    const g = rgb[i + 1] ?? 0;
    const b = rgb[i + 2] ?? 0;
    const grey = (r + g + b) / 3;
    [r, g, b].forEach((value, c) => {
      const vivid = grey + (value - grey) * 1.35;
      out[i + c] = Math.max(0, Math.min(255, Math.round(vivid * gain)));
    });
  }
  return out;
}

export function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  if (!Number.isFinite(value)) return [255, 106, 77];
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
