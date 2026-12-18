import type { UpnpRendererProfile } from '@sonora/core';

export interface HardwareRemoteTheme {
  profile: UpnpRendererProfile;
  /** Neutraler Stilname (keine Herstellernamen in der Oberfläche). */
  styleName: string;
  /** Kurzbeschreibung des Looks. */
  tagline: string;
  /** Primary hardware accent color (buttons, active indicators, LEDs). */
  accent: string;
  /** Secondary metallic or display accent color. */
  accentSoft: string;
  /** Surface background for Cast drawers, mini-remotes, and pills. */
  surfaceBg: string;
  /** Elevated card / button background inside the themed surface. */
  cardBg: string;
  /** Primary border color. */
  borderColor: string;
  /** Primary text color on surfaceBg. */
  textPrimary: string;
  /** Secondary muted text color on surfaceBg. */
  textMuted: string;
  /** High-contrast text color for solid accent buttons. */
  onAccentText: string;
  /** Subtle ambient box-shadow glow for active Cast pills/drawers. */
  glowShadow: string;
  /** Optional font family override (e.g., monospace VFD for receiver styles). */
  displayFont: string;
  /** Subtle texture/material gradient for hardware authenticity. */
  surfaceGradient: string;
}

export const HARDWARE_REMOTE_THEMES: Record<
  UpnpRendererProfile,
  HardwareRemoteTheme
> = {
  'devialet-phantom': {
    profile: 'devialet-phantom',
    styleName: 'Kugel',
    tagline: 'Obsidian und Champagnergold, runder Lautstärkering',
    accent: '#D8B77A',
    accentSoft: 'rgba(216, 183, 122, 0.16)',
    surfaceBg: '#0B0A09',
    cardBg: 'rgba(255, 250, 240, 0.05)',
    borderColor: 'rgba(216, 183, 122, 0.34)',
    textPrimary: '#F7F2E8',
    textMuted: '#B8AC96',
    onAccentText: '#14110B',
    glowShadow: '0 10px 30px rgba(216, 183, 122, 0.22)',
    displayFont: 'var(--sn-font-display)',
    surfaceGradient:
      'radial-gradient(circle at 20% 0%, rgba(216,183,122,0.18), rgba(11,10,9,0.98) 60%)',
  },
  'teufel-radio': {
    profile: 'teufel-radio',
    styleName: 'Tischradio',
    tagline: 'Warmes Holz, Lautsprechergitter, rote Pegelsäule',
    accent: '#E03E2D',
    accentSoft: 'rgba(224, 62, 45, 0.18)',
    surfaceBg: '#191411',
    cardBg: 'rgba(255, 240, 224, 0.06)',
    borderColor: 'rgba(224, 62, 45, 0.38)',
    textPrimary: '#FBF4EC',
    textMuted: '#C7B6A5',
    onAccentText: '#FFFFFF',
    glowShadow: '0 10px 28px rgba(224, 62, 45, 0.24)',
    displayFont: 'var(--sn-font-display)',
    surfaceGradient:
      'linear-gradient(155deg, rgba(64,42,30,0.92) 0%, rgba(22,17,14,0.98) 65%)',
  },
  'yamaha-avr': {
    profile: 'yamaha-avr',
    styleName: 'Receiver',
    tagline: 'Gebürstetes Aluminium, bernsteinfarbenes Display',
    accent: '#FFB020',
    accentSoft: 'rgba(255, 176, 32, 0.16)',
    surfaceBg: '#121519',
    cardBg: 'rgba(255, 176, 32, 0.06)',
    borderColor: 'rgba(255, 176, 32, 0.36)',
    textPrimary: '#FFF2D6',
    textMuted: '#9AA8B8',
    onAccentText: '#14120A',
    glowShadow: '0 10px 28px rgba(255, 176, 32, 0.2)',
    displayFont: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    surfaceGradient:
      'linear-gradient(180deg, #1E232A 0%, #101317 55%, #0C0E12 100%)',
  },
  'wiim-streamer': {
    profile: 'wiim-streamer',
    styleName: 'Streamer',
    tagline: 'Dunkelgraues Aluminium, cyanfarbenes Display',
    accent: '#22D3EE',
    accentSoft: 'rgba(34, 211, 238, 0.16)',
    surfaceBg: '#0E131A',
    cardBg: 'rgba(34, 211, 238, 0.07)',
    borderColor: 'rgba(34, 211, 238, 0.36)',
    textPrimary: '#ECFEFF',
    textMuted: '#94B2C2',
    onAccentText: '#061A20',
    glowShadow: '0 10px 30px rgba(34, 211, 238, 0.24)',
    displayFont: 'var(--sn-font-display)',
    surfaceGradient:
      'radial-gradient(circle at 80% 0%, rgba(34,211,238,0.18), rgba(14,19,26,0.98) 62%)',
  },
  'denon-heos': {
    profile: 'denon-heos',
    styleName: 'Graphit',
    tagline: 'Champagner auf Graphit, blaues Display',
    accent: '#C9A46B',
    accentSoft: 'rgba(201, 164, 107, 0.18)',
    surfaceBg: '#131214',
    cardBg: 'rgba(136, 206, 250, 0.06)',
    borderColor: 'rgba(201, 164, 107, 0.38)',
    textPrimary: '#F5EFE6',
    textMuted: '#ABA396',
    onAccentText: '#14110C',
    glowShadow: '0 10px 28px rgba(201, 164, 107, 0.22)',
    displayFont: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    surfaceGradient:
      'linear-gradient(160deg, #252220 0%, #141315 58%, #0E0D0F 100%)',
  },
  'sonos-speaker': {
    profile: 'sonos-speaker',
    styleName: 'Stein',
    tagline: 'Helle Steinoptik, reduziert',
    accent: '#F4F4F0',
    accentSoft: 'rgba(244, 244, 240, 0.14)',
    surfaceBg: '#181816',
    cardBg: 'rgba(255, 255, 252, 0.07)',
    borderColor: 'rgba(244, 244, 240, 0.26)',
    textPrimary: '#FAF9F5',
    textMuted: '#B0AFA8',
    onAccentText: '#121210',
    glowShadow: '0 10px 28px rgba(244, 244, 240, 0.14)',
    displayFont: 'var(--sn-font-display)',
    surfaceGradient:
      'linear-gradient(170deg, #262623 0%, #171715 65%, #121210 100%)',
  },
  'generic-hifi': {
    profile: 'generic-hifi',
    styleName: 'Standard',
    tagline: 'Sonora-Design für alle UPnP-Geräte',
    accent: 'var(--sn-accent)',
    accentSoft: 'var(--sn-accent-soft)',
    surfaceBg: 'var(--sn-bg-elevated)',
    cardBg: 'var(--sn-bg-interactive)',
    borderColor: 'var(--sn-border-strong)',
    textPrimary: 'var(--sn-text-primary)',
    textMuted: 'var(--sn-text-muted)',
    onAccentText: 'var(--sn-accent-contrast)',
    glowShadow: '0 10px 26px rgba(0, 0, 0, 0.34)',
    displayFont: 'var(--sn-font-display)',
    surfaceGradient:
      'linear-gradient(160deg, var(--sn-bg-elevated) 0%, var(--sn-bg-canvas) 100%)',
  },
};

export function getHardwareRemoteTheme(
  profile: UpnpRendererProfile | null | undefined,
): HardwareRemoteTheme {
  if (!profile) return HARDWARE_REMOTE_THEMES['generic-hifi'];
  return (
    HARDWARE_REMOTE_THEMES[profile] ?? HARDWARE_REMOTE_THEMES['generic-hifi']
  );
}

export type AdaptiveDeviceTheme =
  'sonora' | 'kugel' | 'receiver' | 'tischradio';

export function resolveAdaptiveDeviceTheme(
  profile: UpnpRendererProfile | null | undefined,
  enabled: boolean,
  manualPreference: 'auto' | AdaptiveDeviceTheme = 'auto',
): AdaptiveDeviceTheme {
  if (manualPreference !== 'auto') {
    return manualPreference;
  }
  if (!enabled || !profile) return 'sonora';
  if (profile === 'devialet-phantom') return 'kugel';
  if (profile === 'yamaha-avr') return 'receiver';
  if (profile === 'teufel-radio') return 'tischradio';
  return 'sonora';
}
