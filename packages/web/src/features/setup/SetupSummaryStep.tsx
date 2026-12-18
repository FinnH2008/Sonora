import type { Library } from '@sonora/core';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LaptopIcon,
  SmartphoneIcon,
} from '../../components/StudioIcons.js';
import { Button } from '../../design-system/components.js';
import { AUDIO_QUALITY_PROFILES } from './QualityProfileStep.js';

export interface SetupSummaryStepProps {
  brandName: string;
  adminUsername: string | null;
  libraries: Library[];
  defaultTranscodeFormat: 'opus' | 'mp3' | 'raw';
  defaultTranscodeBitrate: number;
  canInstallPwa: boolean;
  isFinishing: boolean;
  onInstallPwa: () => Promise<void>;
  onBack: () => void;
  onFinish: () => Promise<void>;
}

export function SetupSummaryStep({
  brandName,
  adminUsername,
  libraries,
  defaultTranscodeFormat,
  defaultTranscodeBitrate,
  canInstallPwa,
  isFinishing,
  onInstallPwa,
  onBack,
  onFinish,
}: SetupSummaryStepProps) {
  const profileTitle =
    AUDIO_QUALITY_PROFILES.find((p) => p.id === defaultTranscodeFormat)
      ?.title ?? 'Studio Lossless';

  return (
    <div className="space-y-5">
      <p className="text-sm sn-text-secondary leading-relaxed">
        <strong className="sn-text-primary">{brandName}</strong> ist fertig
        eingerichtet. Hier ist deine kompakte Übersicht — optional kannst du die
        Web-App direkt auf deinem Gerät installieren.
      </p>

      <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-grouped)] divide-y divide-[var(--sn-border-subtle)] text-xs">
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <span className="sn-text-muted font-medium">Administrator</span>
          <span className="font-semibold sn-text-primary flex items-center gap-1.5">
            <CheckIcon className="w-3.5 h-3.5 text-[var(--sn-success)]" />
            {adminUsername ?? 'Aktives Admin-Konto'}
          </span>
        </div>
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <span className="sn-text-muted font-medium">Musikordner</span>
          <span className="font-semibold sn-text-primary text-right">
            {libraries.length > 0
              ? `${String(libraries.length)} verbunden (${libraries
                  .slice(0, 2)
                  .map((l) => l.name)
                  .join(', ')})`
              : 'Später unter „Verwaltung“ einbinden'}
          </span>
        </div>
        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <span className="sn-text-muted font-medium">Klangprofil</span>
          <span className="font-semibold sn-text-primary sn-tabular">
            {profileTitle} · {String(defaultTranscodeBitrate)} kbps
          </span>
        </div>
      </div>

      <div className="divide-y divide-[var(--sn-border-subtle)] border-y border-[var(--sn-border-subtle)] text-xs">
        <div className="py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="font-semibold sn-text-primary inline-flex items-center gap-2">
            <SmartphoneIcon className="w-3.5 h-3.5 text-brand shrink-0" />
            iPhone &amp; iPad (Safari)
          </span>
          <span className="sn-text-muted">Teilen → Zum Home-Bildschirm</span>
        </div>
        <div className="py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="font-semibold sn-text-primary inline-flex items-center gap-2">
            <SmartphoneIcon className="w-3.5 h-3.5 text-brand shrink-0" />
            Android (Chrome)
          </span>
          <span className="sn-text-muted">Menü → App installieren</span>
        </div>
        <div className="py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="font-semibold sn-text-primary inline-flex items-center gap-2">
            <LaptopIcon className="w-3.5 h-3.5 text-brand shrink-0" />
            Mac &amp; PC
          </span>
          <span className="sn-text-muted">
            Installations-Symbol in der Adressleiste
          </span>
        </div>
      </div>

      {canInstallPwa ? (
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => {
            void onInstallPwa();
          }}
        >
          {brandName} jetzt als App installieren
        </Button>
      ) : null}

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ChevronLeftIcon className="w-4 h-4 shrink-0" />
          Zurück
        </Button>
        <Button
          variant="primary"
          disabled={isFinishing}
          onClick={() => {
            void onFinish();
          }}
        >
          {isFinishing ? 'Öffne Studio…' : `${brandName} öffnen`}
          <ChevronRightIcon className="w-4 h-4 shrink-0" />
        </Button>
      </div>
    </div>
  );
}
