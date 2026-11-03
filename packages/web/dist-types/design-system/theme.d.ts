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
export declare const COLOR_TOKENS_SPEC: readonly ColorTokenSpec[];
export declare const TYPE_SCALE_SPEC: readonly ScaleTokenSpec[];
export declare const SPACING_AND_RADII_SPEC: readonly ScaleTokenSpec[];
/**
 * Formats a duration in seconds as tabular `MM:SS` or `H:MM:SS`.
 */
export declare function formatDurationSeconds(rawSeconds: number): string;
/**
 * Formats seconds into human-readable spoken text for screen readers (`aria-valuetext`).
 */
export declare function formatDurationAccessible(rawSeconds: number): string;
export declare function clampSliderValue(value: number, min: number, max: number): number;
export declare function stepSliderValue(current: number, delta: number, min: number, max: number): number;
/**
 * Deterministically maps an album/track title or ID to a restrained artwork tint preset.
 */
export declare function resolveArtworkTintFromString(seed: string): ArtworkTintId;
//# sourceMappingURL=theme.d.ts.map