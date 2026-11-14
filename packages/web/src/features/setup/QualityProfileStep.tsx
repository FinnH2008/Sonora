import type { FormEvent } from 'react';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '../../components/StudioIcons.js';
import { Button, Disclosure } from '../../design-system/components.js';
import type { AudioResolutionKbps } from '../../views/AuthSetupView.js';

export interface QualityProfilePreset {
  id: 'raw' | 'opus' | 'mp3';
  title: string;
  subtitle: string;
  detail: string;
  defaultKbps: AudioResolutionKbps;
}

export const AUDIO_QUALITY_PROFILES: ReadonlyArray<QualityProfilePreset> = [
  {
    id: 'raw',
    title: 'Studio Lossless',
    subtitle: 'Bis 24-Bit / 192 kHz · 9.216 kbps',
    detail:
      'Überträgt FLAC, WAV und ALAC bit-perfekt 1:1 ohne Transcoding an DAC & Endgerät.',
    defaultKbps: 9216,
  },
  {
    id: 'opus',
    title: 'Balanced Opus',
    subtitle: 'iPhone & WLAN · bis 512 kbps',
    detail:
      'Transparente Studio-Klangqualität bis 512 kbps bei minimaler Latenz.',
    defaultKbps: 512,
  },
  {
    id: 'mp3',
    title: 'Kompakt MP3',
    subtitle: 'Maximale Kompatibilität · 320 kbps',
    detail: 'Klassisches Streaming für ältere Receiver, Autoradios & Browser.',
    defaultKbps: 320,
  },
];

const RESOLUTION_OPTIONS: ReadonlyArray<{
  kbps: AudioResolutionKbps;
  format: 'raw' | 'opus' | 'mp3';
  label: string;
  spec: string;
}> = [
  {
    kbps: 256,
    format: 'opus',
    label: '256 kbps Opus',
    spec: 'Sparsam unterwegs',
  },
  {
    kbps: 320,
    format: 'mp3',
    label: '320 kbps MP3',
    spec: 'Universeller Standard',
  },
  {
    kbps: 512,
    format: 'opus',
    label: '512 kbps Opus',
    spec: 'Studio Opus Max',
  },
  {
    kbps: 1411,
    format: 'raw',
    label: '1.411 kbps Lossless',
    spec: 'CD 16-Bit / 44,1 kHz',
  },
  {
    kbps: 4608,
    format: 'raw',
    label: '4.608 kbps Hi-Res',
    spec: 'Studio 24-Bit / 96 kHz',
  },
  {
    kbps: 9216,
    format: 'raw',
    label: '9.216 kbps Master',
    spec: 'Hi-Res 24-Bit / 192 kHz',
  },
];

export interface QualityProfileStepProps {
  defaultTranscodeFormat: 'opus' | 'mp3' | 'raw';
  defaultTranscodeBitrate: AudioResolutionKbps;
  metadataLookupEnabled: boolean;
  preferEmbeddedArt: boolean;
  isSavingSettings: boolean;
  onSelectProfile: (
    format: 'opus' | 'mp3' | 'raw',
    kbps: AudioResolutionKbps,
  ) => void;
  onTogglePreferEmbeddedArt: () => void;
  onToggleMetadataLookup: () => void;
  onBack: () => void;
  onSkip: () => void;
  onSubmit: (e: FormEvent) => Promise<void>;
}

export function QualityProfileStep({
  defaultTranscodeFormat,
  defaultTranscodeBitrate,
  metadataLookupEnabled,
  preferEmbeddedArt,
  isSavingSettings,
  onSelectProfile,
  onTogglePreferEmbeddedArt,
  onToggleMetadataLookup,
  onBack,
  onSkip,
  onSubmit,
}: QualityProfileStepProps) {
  const activeProfileTitle =
    AUDIO_QUALITY_PROFILES.find((p) => p.id === defaultTranscodeFormat)
      ?.title ?? 'Studio Lossless';

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {AUDIO_QUALITY_PROFILES.map((tier) => {
          const selected = defaultTranscodeFormat === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                onSelectProfile(tier.id, tier.defaultKbps);
              }}
              className={`text-left rounded-2xl p-3.5 border transition cursor-pointer flex flex-col justify-between gap-2 ${
                selected
                  ? 'bg-brand/12 border-brand sn-text-primary shadow-sm'
                  : 'bg-[var(--sn-bg-elevated)] border-[var(--sn-border-subtle)] sn-text-secondary hover:border-[var(--sn-border-strong)]'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <p className="text-xs font-bold sn-text-primary">
                    {tier.title}
                  </p>
                  {selected ? (
                    <CheckIcon className="w-3.5 h-3.5 text-brand shrink-0" />
                  ) : null}
                </div>
                <p className="text-[11px] font-medium sn-text-accent">
                  {tier.subtitle}
                </p>
              </div>
              <p className="text-[11px] sn-text-muted leading-relaxed">
                {tier.detail}
              </p>
            </button>
          );
        })}
      </div>

      <Disclosure
        title="Feinjustierung (Bitrate & Cover-Metadaten)"
        summary={`${activeProfileTitle} · ${String(defaultTranscodeBitrate)} kbps · Cover: ${preferEmbeddedArt ? 'Eingebettet' : 'Ordner'}`}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {RESOLUTION_OPTIONS.map((res) => {
              const isSelected = defaultTranscodeBitrate === res.kbps;
              return (
                <button
                  key={res.kbps}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelectProfile(res.format, res.kbps);
                  }}
                  className={`rounded-xl px-3 py-2 border text-left transition cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? 'bg-brand border-brand text-[var(--sn-accent-contrast)] shadow-sm'
                      : 'bg-[var(--sn-bg-elevated)] border-[var(--sn-border-subtle)] sn-text-primary hover:border-[var(--sn-border-strong)]'
                  }`}
                >
                  <span className="text-xs font-bold sn-tabular">
                    {res.label}
                  </span>
                  <span
                    className={`text-[10px] mt-0.5 truncate ${
                      isSelected
                        ? 'text-[var(--sn-accent-contrast)]/90 font-medium'
                        : 'sn-text-muted'
                    }`}
                  >
                    {res.spec}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              aria-pressed={preferEmbeddedArt}
              onClick={onTogglePreferEmbeddedArt}
              className="w-full rounded-xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] hover:border-[var(--sn-border-strong)] flex items-center justify-between px-3.5 py-2.5 text-left text-xs sn-text-primary transition cursor-pointer"
            >
              <span>Eingebettete Cover-Art bevorzugen</span>
              <span
                className={`font-semibold ${
                  preferEmbeddedArt ? 'sn-text-accent' : 'sn-text-muted'
                }`}
              >
                {preferEmbeddedArt ? 'Aktiv' : 'Aus'}
              </span>
            </button>

            <button
              type="button"
              aria-pressed={metadataLookupEnabled}
              onClick={onToggleMetadataLookup}
              className="w-full rounded-xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] hover:border-[var(--sn-border-strong)] flex items-center justify-between px-3.5 py-2.5 text-left text-xs sn-text-primary transition cursor-pointer"
            >
              <span>MusicBrainz-Metadaten ergänzen</span>
              <span
                className={`font-semibold ${
                  metadataLookupEnabled ? 'sn-text-accent' : 'sn-text-muted'
                }`}
              >
                {metadataLookupEnabled ? 'Aktiv' : 'Aus'}
              </span>
            </button>
          </div>
        </div>
      </Disclosure>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ChevronLeftIcon className="w-4 h-4 mr-1" />
          Zurück
        </Button>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" onClick={onSkip}>
            Überspringen
          </Button>
          <Button type="submit" variant="primary" disabled={isSavingSettings}>
            {isSavingSettings ? 'Speichere…' : 'Weiter'}
            <ChevronRightIcon className="w-4 h-4 ml-1" />
          </Button>
        </div>
      </div>
    </form>
  );
}
