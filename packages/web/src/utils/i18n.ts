import type { BuiltInAudioPresetId } from '@sonora/core';

export interface LocalizedAudioPresetMeta {
  name: string;
  shortLabel: string;
  description: string;
  subtitle: string;
  badge: string;
  category: 'atmosphere' | 'energy' | 'vintage';
  approximateLabel?: string | undefined;
}

const PRESET_META_DE: Record<BuiltInAudioPresetId, LocalizedAudioPresetMeta> = {
  off: {
    name: 'Direkt Studio (Aus)',
    shortLabel: 'Aus',
    description:
      'Unverfälschtes Studiosignal mit ReplayGain-Lautstärkeabgleich und Limiter-Schutz.',
    subtitle: 'Bit-Perfect Studio-Signal',
    badge: 'Direkt',
    category: 'atmosphere',
  },
  'slowed-reverb': {
    name: 'Slowed + Reverb',
    shortLabel: 'Slowed + Hall',
    description:
      'Analoge Bandverlangsamung mit tiefem, generiertem Raumhall und warmer Höhenabsenkung.',
    subtitle: 'Verlangsamt & weiter Hall',
    badge: 'Tape',
    category: 'atmosphere',
  },
  nightcore: {
    name: 'Nightcore',
    shortLabel: 'Nightcore',
    description:
      'Beschleunigte Wiedergabe (1,10×–1,35×) mit natürlicher Tonhöhenanhebung und frischer Brillanz.',
    subtitle: 'Schneller, höher & klarer',
    badge: 'Speed',
    category: 'energy',
  },
  lofi: {
    name: 'Lo-Fi Kassette',
    shortLabel: 'Lo-Fi',
    description:
      'Bandbegrenzte Wärme (3–5 kHz), Bit-Reduktion, sanftes Tape-Jaulen, Röhrensättigung und Vinyl-Knistern.',
    subtitle: 'Wärme, Vinyl & Sättigung',
    badge: 'Retro',
    category: 'vintage',
  },
  '8d-audio': {
    name: '8D Raumklang',
    shortLabel: '8D Audio',
    description:
      'Langsam kreisendes binaurales Stereo-Panorama mit subtiler Raumreflexion (ideal für Kopfhörer).',
    subtitle: '360°-Panorama-Rotation',
    badge: '3D',
    category: 'atmosphere',
  },
  'bass-boost': {
    name: 'Bass-Boost',
    shortLabel: 'Bass-Boost',
    description:
      'Kräftiger Subbass-Schub mit weicher Kompressions-Anpassung und Spitzenwert-Schutz.',
    subtitle: 'Tiefbass & Druck',
    badge: 'Bass',
    category: 'energy',
  },
  vaporwave: {
    name: 'Vaporwave / Mallsoft',
    shortLabel: 'Vaporwave',
    description:
      'Verlangsamte Bandwiedergabe mit schwebendem Stereo-Chorus und warmem Tiefpassfilter.',
    subtitle: '80s-Tape & Schwebung',
    badge: 'Chill',
    category: 'vintage',
  },
  underwater: {
    name: 'Unterwasser',
    shortLabel: 'Unterwasser',
    description:
      'Tiefer Tiefpassfilter mit langsamer LFO-Welle und eingetauchtem Hall.',
    subtitle: 'Dumpf-fließende Tiefe',
    badge: 'Welle',
    category: 'atmosphere',
  },
  'telephone-radio': {
    name: 'Telefon / AM-Radio',
    shortLabel: 'Radio',
    description:
      'Schmales Sprach-Frequenzband mit analoger Röhren- und Dioden-Sättigung.',
    subtitle: 'Schmales Vintage-Band',
    badge: 'Voice',
    category: 'vintage',
  },
  'concert-hall': {
    name: 'Konzertsaal / Kathedrale',
    shortLabel: 'Konzertsaal',
    description:
      'Großer Stereo-Impulshall mit einstellbarem Pre-Delay, Nachhallzeit und Höhendämpfung.',
    subtitle: 'Große Raumakustik',
    badge: 'Hall',
    category: 'atmosphere',
  },
  'mono-karaoke': {
    name: 'Mono & Karaoke-Light',
    shortLabel: 'Karaoke',
    description:
      'Umschaltbarer Mono-Downmix oder Center-Gesangsabsenkung mit stabilem Subbass-Anker.',
    subtitle: 'Mono oder Gesangs-Filter',
    badge: 'Fokus',
    category: 'energy',
    approximateLabel:
      'Hinweis: Karaoke-Light dämpft zentrierten Gesang über Mid/Side-Auslöschung und behält tiefe Bässe stabil.',
  },
  'manual-speed-pitch': {
    name: 'Tempo & Tonhöhe frei',
    shortLabel: 'Tempo & Pitch',
    description:
      'Manuelle Geschwindigkeit (0,50×–2,00×) und Halbton-Transponierung (−12 bis +12 HT).',
    subtitle: 'Eigene Geschwindigkeit',
    badge: 'Pro',
    category: 'energy',
  },
};

export function getLocalizedAudioPresetMeta(
  presetId: BuiltInAudioPresetId,
): LocalizedAudioPresetMeta {
  return PRESET_META_DE[presetId];
}

const PARAMETER_LABELS_DE: Record<string, string> = {
  playbackRate: 'Wiedergabetempo',
  wetMix: 'Hallanteil (Nass/Trocken)',
  reverbDecaySec: 'Ausklangzeit',
  lowpassHz: 'Tiefpass-Grenze',
  highShelfGainDb: 'Höhen-Brillanz',
  highpassHz: 'Hochpass-Grenze',
  bitDepth: 'Bittiefe (AudioWorklet)',
  downsampleFactor: 'Abtastraten-Reduktion',
  wowDepthMs: 'Gleichlaufschwankung (Tiefe)',
  wowRateHz: 'Gleichlaufschwankung (Tempo)',
  drive: 'Röhren-/Band-Sättigung',
  crackleLevel: 'Vinyl-Knistern',
  stereoWidth: 'Stereo-Weite',
  rotationHz: 'Orbit-Geschwindigkeit',
  panDepth: 'Panorama-Tiefe',
  lowShelfHz: 'Subbass-Einsatzfrequenz',
  lowShelfGainDb: 'Subbass-Anhebung',
  thresholdDb: 'Kompressor-Schwelle',
  ratio: 'Kompressor-Verhältnis',
  chorusRateHz: 'Chorus-Tempo',
  chorusDepthMs: 'Chorus-Verstimmung',
  chorusMix: 'Chorus-Anteil',
  lfoRateHz: 'Filter-Wellen-Tempo',
  lfoDepthHz: 'Filter-Wellen-Tiefe',
  dampingHz: 'Höhendämpfung',
  preDelayMs: 'Akustisches Pre-Delay',
  vocalReduction: 'Gesangs-Absenkung (0 = Mono)',
  bassAnchorHz: 'Mono-Bass-Anker',
  pitchSemitones: 'Tonhöhen-Verschiebung',
  lockPitchToSpeed: 'Tonhöhe an Tempo koppeln',
};

export function getLocalizedPresetParameterLabel(
  key: string,
  fallback: string,
): string {
  return PARAMETER_LABELS_DE[key] ?? fallback;
}

export function formatPresetParameterValue(
  unit: string,
  value: number,
  key?: string,
): string {
  if (key === 'lockPitchToSpeed') {
    return value >= 0.5 ? 'Gekoppelt (Band)' : 'Unabhängig';
  }
  if (unit === '%') {
    return `${String(Math.round(value * 100))} %`;
  }
  if (unit === 'Hz' || unit === 'ms') {
    return `${String(Math.round(value))} ${unit}`;
  }
  if (unit === 'st') {
    const rounded = Number(value.toFixed(1));
    return `${rounded > 0 ? '+' : ''}${String(rounded)} HT`;
  }
  if (unit === 'x') {
    return `${value.toFixed(2)}×`;
  }
  if (unit.length === 0) {
    return String(Number(value.toFixed(2)));
  }
  return `${String(Number(value.toFixed(2)))} ${unit}`;
}

export function translateScanStatus(status: string): string {
  switch (status.toLowerCase()) {
    case 'queued':
      return 'In Warteschlange';
    case 'running':
      return 'Läuft';
    case 'completed':
      return 'Abgeschlossen';
    case 'failed':
      return 'Fehlgeschlagen';
    case 'cancelled':
      return 'Abgebrochen';
    default:
      return status;
  }
}

export function translateInviteStatus(status: string): string {
  switch (status.toLowerCase()) {
    case 'pending':
      return 'Offen';
    case 'redeemed':
      return 'Eingelöst';
    case 'revoked':
      return 'Widerrufen';
    case 'expired':
      return 'Abgelaufen';
    default:
      return status;
  }
}

export function translateScrobbleStatus(status: string): string {
  switch (status.toLowerCase()) {
    case 'pending':
      return 'Ausstehend';
    case 'sent':
      return 'Übertragen';
    case 'failed':
      return 'Fehlgeschlagen';
    case 'skipped':
      return 'Übersprungen';
    default:
      return status;
  }
}

export function translateUserRole(role: string): string {
  switch (role.toLowerCase()) {
    case 'admin':
      return 'Administrator';
    case 'user':
      return 'Mitglied';
    default:
      return role;
  }
}

export function translateMusicalKeyDe(
  musicalKey: string | null | undefined,
  musicalScale: string | null | undefined,
): string | null {
  if (!musicalKey) return null;
  if (musicalScale === 'major') return `${musicalKey}-Dur`;
  if (musicalScale === 'minor') return `${musicalKey}-Moll`;
  return musicalKey;
}

export function localizeCatalogLabel(value: string): string {
  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'unknown artist') return 'Unbekannter Künstler';
  if (lower === 'unknown album') return 'Unbekanntes Album';
  if (lower === 'unknown track') return 'Unbekannter Titel';
  return value;
}
