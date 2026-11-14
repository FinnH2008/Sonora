import type { Library, ScanRun } from '@sonora/core';
import type { ScanProgressDto } from '../../client.js';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  RefreshIcon,
} from '../../components/StudioIcons.js';
import { Button, Disclosure } from '../../design-system/components.js';
import { translateScanStatus } from '../../utils/i18n.js';

export interface ScanProgressStepProps {
  libraries: Library[];
  scanRuns: ScanRun[];
  activeProgress: Record<string, ScanProgressDto>;
  isScanning: boolean;
  scanError: string | null;
  watcherEnabled: boolean;
  scheduleIntervalMinutes: number;
  isSavingSync: boolean;
  onToggleWatcher: () => void;
  onChangeScheduleInterval: (minutes: number) => void;
  onStartScan: () => Promise<void>;
  onBack: () => void;
  onContinue: () => Promise<void>;
}

const SYNC_SCHEDULE_PRESETS: ReadonlyArray<{
  minutes: number;
  label: string;
}> = [
  { minutes: 0, label: 'Aus' },
  { minutes: 15, label: 'Alle 15 Min.' },
  { minutes: 60, label: 'Stündlich' },
  { minutes: 360, label: 'Alle 6 Std.' },
];

export function ScanProgressStep({
  libraries,
  scanRuns,
  activeProgress,
  isScanning,
  scanError,
  watcherEnabled,
  scheduleIntervalMinutes,
  isSavingSync,
  onToggleWatcher,
  onChangeScheduleInterval,
  onStartScan,
  onBack,
  onContinue,
}: ScanProgressStepProps) {
  const progressList = Object.values(activeProgress);
  const runningScans = progressList.filter(
    (p) => p.status === 'running' || p.status === 'queued',
  );
  const hasRunningScan = runningScans.length > 0;

  const currentScheduleLabel =
    SYNC_SCHEDULE_PRESETS.find((p) => p.minutes === scheduleIntervalMinutes)
      ?.label ?? 'Benutzerdefiniert';

  return (
    <div className="space-y-4">
      <p className="text-xs sm:text-sm sn-text-secondary leading-relaxed">
        Liest Künstler-, Album- und ReplayGain-Tags nicht-blockierend ein,
        erzeugt Cover-Vorschauen und überwacht neue Musikdateien automatisch.
      </p>

      <div className="rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold sn-text-primary">
            {libraries.length > 0
              ? `${String(libraries.length)} Musikordner verbunden`
              : 'Noch kein Musikordner verbunden'}
          </p>
          <p className="text-xs sn-text-secondary mt-0.5">
            {hasRunningScan
              ? 'Indizierung läuft gerade im Hintergrund'
              : libraries.length > 0
                ? 'Bereit für die Katalog-Indizierung'
                : 'Du kannst Ordner später im Admin Studio ergänzen'}
          </p>
        </div>
        <Button
          variant="primary"
          disabled={isScanning || hasRunningScan || libraries.length === 0}
          onClick={() => {
            void onStartScan();
          }}
        >
          <RefreshIcon
            className={`w-3.5 h-3.5 mr-1.5 ${hasRunningScan || isScanning ? 'animate-spin' : ''}`}
          />
          {hasRunningScan || isScanning
            ? 'Scan läuft…'
            : scanRuns.length > 0
              ? 'Erneut scannen'
              : 'Jetzt scannen'}
        </Button>
      </div>

      {progressList.length > 0 ? (
        <div className="space-y-2.5 rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-3.5 text-xs">
          {progressList.map((snap) => {
            const total = Math.max(
              snap.totalFilesDiscovered,
              snap.filesScanned,
            );
            const pct =
              total > 0
                ? Math.min(100, Math.round((snap.filesScanned / total) * 100))
                : snap.status === 'completed'
                  ? 100
                  : 0;
            const libName =
              libraries.find((l) => l.id === snap.libraryId)?.name ??
              'Mediathek';
            return (
              <div key={snap.scanRunId} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold sn-text-primary truncate">
                    {libName} · {translateScanStatus(snap.status)}
                  </span>
                  <span className="sn-text-secondary sn-tabular shrink-0">
                    {String(snap.filesScanned)} / {String(total)} Dateien · +
                    {String(snap.tracksAdded)} neu
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--sn-border-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-brand transition-all duration-300"
                    style={{ width: `${String(pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : scanRuns.length > 0 ? (
        <div className="space-y-2 rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-3.5 text-xs">
          {scanRuns.slice(0, 3).map((run) => (
            <div
              key={run.id}
              className="flex items-center justify-between gap-2"
            >
              <span className="font-semibold inline-flex items-center gap-1.5 sn-text-primary">
                <CheckIcon className="w-3.5 h-3.5 text-[var(--sn-success)] shrink-0" />
                {translateScanStatus(run.status)}
              </span>
              <span className="sn-text-secondary sn-tabular">
                {String(run.filesScanned)} Dateien · +{String(run.tracksAdded)}{' '}
                neu
                {run.errorCount > 0
                  ? ` · ${String(run.errorCount)} Fehler`
                  : ''}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <Disclosure
        title="Synchronisation anpassen"
        summary={`Ordner-Überwachung: ${watcherEnabled ? 'Aktiv' : 'Aus'} · Abgleich: ${currentScheduleLabel}`}
      >
        <div className="space-y-3 text-xs">
          <button
            type="button"
            aria-pressed={watcherEnabled}
            onClick={onToggleWatcher}
            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div>
              <p className="font-semibold sn-text-primary">
                Ordner-Überwachung (Auto-Sync)
              </p>
              <p className="text-[11px] sn-text-muted">
                Erkennt neue oder geänderte Audiodateien automatisch im
                Hintergrund.
              </p>
            </div>
            <span
              className={`font-semibold shrink-0 ${
                watcherEnabled ? 'sn-text-accent' : 'sn-text-muted'
              }`}
            >
              {watcherEnabled ? 'Aktiv' : 'Aus'}
            </span>
          </button>

          <div className="pt-2 border-t border-[var(--sn-border-subtle)] space-y-1.5">
            <p className="font-semibold sn-text-primary">
              Periodischer Abgleich
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SYNC_SCHEDULE_PRESETS.map((preset) => {
                const isSelected = scheduleIntervalMinutes === preset.minutes;
                return (
                  <button
                    key={preset.minutes}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      onChangeScheduleInterval(preset.minutes);
                    }}
                    className={`px-3 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                      isSelected
                        ? 'bg-brand border-brand text-[var(--sn-accent-contrast)]'
                        : 'bg-[var(--sn-bg-interactive)] border-[var(--sn-border-subtle)] sn-text-primary hover:opacity-90'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Disclosure>

      {scanError ? (
        <p
          role="alert"
          className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
        >
          {scanError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ChevronLeftIcon className="w-4 h-4 mr-1" />
          Zurück
        </Button>
        <Button
          variant="primary"
          disabled={isSavingSync}
          onClick={() => {
            void onContinue();
          }}
        >
          {isSavingSync
            ? 'Speichere…'
            : hasRunningScan
              ? 'Im Hintergrund fortsetzen'
              : 'Weiter'}
          <ChevronRightIcon className="w-4 h-4 ml-1" />
        </Button>
      </div>
    </div>
  );
}
