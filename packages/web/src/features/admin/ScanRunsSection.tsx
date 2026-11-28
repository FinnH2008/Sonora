import type { EnrichmentStatusResponse, ScanRun } from '@sonora/core';
import { Fragment, useState } from 'react';
import type { AdminSyncStatusDto } from '../../client.js';
import {
  Button,
  EmptyState,
  ErrorState,
  Skeleton,
} from '../../design-system/components.js';
import { translateScanStatus } from '../../utils/i18n.js';

export interface ScanRunsSectionProps {
  scanRuns: ScanRun[];
  syncStatus: AdminSyncStatusDto | null;
  enrichmentStatus?: EnrichmentStatusResponse | undefined;
  scanWatcherEnabled: boolean;
  scanScheduleIntervalMinutes: number;
  isSavingSyncSettings: boolean;
  isRunningEnrichment?: boolean | undefined;
  isRunningLocalEnrichment?: boolean | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  onRetry: () => void;
  onChangeWatcherEnabled: (next: boolean) => void;
  onChangeScheduleInterval: (minutes: number) => void;
  onSaveSyncSettings: (
    nextWatcherEnabled: boolean,
    nextIntervalMinutes: number,
  ) => Promise<void>;
  onRunMissingCoverEnrichment?: (() => Promise<void>) | undefined;
  onRunLocalMetadataEnrichment?: (() => Promise<void>) | undefined;
}

export function ScanRunsSection({
  scanRuns,
  syncStatus,
  enrichmentStatus,
  scanWatcherEnabled,
  scanScheduleIntervalMinutes,
  isSavingSyncSettings,
  isRunningEnrichment = false,
  isRunningLocalEnrichment = false,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onChangeWatcherEnabled,
  onChangeScheduleInterval,
  onSaveSyncSettings,
  onRunMissingCoverEnrichment,
  onRunLocalMetadataEnrichment,
}: ScanRunsSectionProps) {
  const [expandedScanRunId, setExpandedScanRunId] = useState<string | null>(
    null,
  );

  return (
    <div className="space-y-6">
      <section className="sn-surface space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold sn-text-primary">
              Auto-Sync &amp; Ordner-Überwachung
            </h3>
            <p className="sn-text-secondary text-xs">
              Erkennt neue oder verschobene Alben automatisch per
              Dateisystem-Watcher und/oder festem Zeitplan.
            </p>
          </div>
          {syncStatus ? (
            <span className="sn-chip sn-tabular">
              {syncStatus.watcherEnabled
                ? `Watcher aktiv · ${String(syncStatus.watchedLibrariesCount)} Mediathek(en)`
                : 'Watcher aus'}
            </span>
          ) : null}
        </div>

        <label className="sn-surface-interactive flex cursor-pointer items-center justify-between gap-3 p-3 text-xs">
          <span>Echtzeit-Ordnerüberwachung (Auto-Sync bei neuen Dateien)</span>
          <input
            type="checkbox"
            checked={scanWatcherEnabled}
            onChange={(e) => {
              onChangeWatcherEnabled(e.target.checked);
            }}
            className="h-4 w-4 accent-[var(--sn-accent)]"
          />
        </label>

        <div className="space-y-2">
          <p className="text-xs font-semibold sn-text-primary">
            Periodischer Hintergrund-Abgleich
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { minutes: 0, label: 'Aus' },
                { minutes: 15, label: 'Alle 15 Min.' },
                { minutes: 60, label: 'Stündlich' },
                { minutes: 360, label: 'Alle 6 Std.' },
                { minutes: 1440, label: 'Täglich' },
              ] as const
            ).map((preset) => (
              <Button
                key={preset.minutes}
                variant={
                  scanScheduleIntervalMinutes === preset.minutes
                    ? 'primary'
                    : 'secondary'
                }
                onClick={() => {
                  onChangeScheduleInterval(preset.minutes);
                }}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>

        {syncStatus ? (
          <p className="sn-text-muted sn-tabular text-[11px]">
            Überwachte Ordner: {String(syncStatus.watchedDirectoryCount)} ·
            Aktuelles Intervall:{' '}
            {syncStatus.scheduleIntervalMinutes > 0
              ? `${String(syncStatus.scheduleIntervalMinutes)} Min.`
              : 'Deaktiviert'}
          </p>
        ) : null}

        <Button
          variant="primary"
          disabled={isSavingSyncSettings}
          onClick={() => {
            void onSaveSyncSettings(
              scanWatcherEnabled,
              scanScheduleIntervalMinutes,
            );
          }}
        >
          {isSavingSyncSettings
            ? 'Speichere Auto-Sync…'
            : 'Auto-Sync-Einstellungen speichern'}
        </Button>
      </section>

      {enrichmentStatus ? (
        <section className="sn-surface space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold sn-text-primary">
                Phase-2 Metadaten- &amp; Cover-Anreicherung
              </h3>
              <p className="sn-text-secondary text-xs">
                Importierte Titel sind sofort abspielbar; fehlende Cover,
                Sidecars und Wellenformen werden im Hintergrund vervollständigt.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="sn-chip sn-tabular">
                {enrichmentStatus.running
                  ? 'Läuft im Hintergrund'
                  : enrichmentStatus.discoveredCount > 0
                    ? 'Warteschlange offen'
                    : 'Vollständig angereichert'}
              </span>
              {onRunLocalMetadataEnrichment ? (
                <Button
                  variant="secondary"
                  disabled={isRunningLocalEnrichment || isRunningEnrichment}
                  onClick={() => {
                    void onRunLocalMetadataEnrichment();
                  }}
                >
                  {isRunningLocalEnrichment
                    ? 'Lese lokale Metadaten ein…'
                    : 'Lokale Metadaten einlesen'}
                </Button>
              ) : null}
              {onRunMissingCoverEnrichment ? (
                <Button
                  variant="secondary"
                  disabled={isRunningEnrichment || isRunningLocalEnrichment}
                  onClick={() => {
                    void onRunMissingCoverEnrichment();
                  }}
                >
                  {isRunningEnrichment
                    ? 'Suche fehlende Cover & Künstlerbilder…'
                    : 'Fehlende Cover & Künstlerbilder nachladen'}
                </Button>
              ) : null}
            </div>
          </div>
          <div className="grid gap-2.5 text-xs sm:grid-cols-4">
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-3 py-2">
              <span className="sn-text-muted block">Gesamt aktiv</span>
              <span className="sn-tabular text-sm font-bold sn-text-primary">
                {String(enrichmentStatus.totalActiveTracks)}
              </span>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-3 py-2">
              <span className="sn-text-muted block">Angereichert</span>
              <span className="sn-tabular text-sm font-bold sn-text-primary">
                {String(enrichmentStatus.enrichedCount)}
              </span>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-3 py-2">
              <span className="sn-text-muted block">Offen (Phase 2)</span>
              <span className="sn-tabular text-sm font-bold sn-text-primary">
                {String(enrichmentStatus.discoveredCount)}
              </span>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-3 py-2">
              <span className="sn-text-muted block">Fehler</span>
              <span className="sn-tabular text-sm font-bold sn-text-primary">
                {String(enrichmentStatus.failedCount)}
              </span>
            </div>
          </div>
          {enrichmentStatus.currentTrackTitle ? (
            <p className="sn-text-muted text-xs">
              Aktueller Titel: {enrichmentStatus.currentTrackTitle}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="sn-surface space-y-3 p-5">
        <h3 className="text-base font-bold sn-text-primary">
          Letzte Scanner-Läufe &amp; Dateifehler-Inspektor (
          {String(scanRuns.length)})
        </h3>

        {isLoading ? (
          <Skeleton variant="row" count={4} />
        ) : isError ? (
          <ErrorState
            title="Scanner-Verlauf konnte nicht geladen werden"
            message={errorMessage}
            onRetry={onRetry}
          />
        ) : scanRuns.length === 0 ? (
          <EmptyState
            title="Noch keine Scanner-Läufe protokolliert"
            description="Sobald du unter „Volumes & Ordner“ einen Scan startest, erscheinen hier Status und Diagnose."
          />
        ) : (
          <>
            {/* Mobile Card List (<768px) — zero horizontal clipping */}
            <div className="space-y-2.5 md:hidden">
              {scanRuns.slice(0, 12).map((run) => {
                const isExpanded = expandedScanRunId === run.id;
                return (
                  <div
                    key={run.id}
                    className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5 text-xs space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-semibold ${
                          run.status === 'failed'
                            ? 'sn-text-danger'
                            : run.status === 'running'
                              ? 'sn-text-accent'
                              : 'sn-text-primary'
                        }`}
                      >
                        {translateScanStatus(run.status)}
                      </span>
                      <span className="sn-tabular sn-text-muted">
                        {new Date(run.startedAt).toLocaleTimeString('de-DE')}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 sn-tabular">
                      <div>
                        <span className="sn-text-muted block text-[11px]">
                          Geprüft
                        </span>
                        <span className="font-semibold sn-text-primary">
                          {String(run.filesScanned)}
                        </span>
                      </div>
                      <div>
                        <span className="sn-text-muted block text-[11px]">
                          Neu / Akt.
                        </span>
                        <span className="font-semibold sn-text-primary">
                          +{String(run.tracksAdded)} /{' '}
                          {String(run.tracksUpdated)}
                        </span>
                      </div>
                      <div>
                        <span className="sn-text-muted block text-[11px]">
                          Entf. / Fehler
                        </span>
                        <span
                          className={`font-semibold ${
                            run.errorCount > 0
                              ? 'sn-text-danger'
                              : 'sn-text-primary'
                          }`}
                        >
                          {String(run.tracksSoftDeleted)} /{' '}
                          {String(run.errorCount)}
                        </span>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setExpandedScanRunId(isExpanded ? null : run.id);
                        }}
                      >
                        {isExpanded
                          ? 'Ausblenden'
                          : `Fehlerliste (${String(run.errors.length)})`}
                      </Button>
                    </div>
                    {isExpanded ? (
                      <div
                        role="region"
                        aria-label="Fehlerdiagnose des Scan-Laufs"
                        className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] p-3 text-xs"
                      >
                        {run.errors.length === 0 ? (
                          <p className="sn-text-secondary">
                            0 Dateifehler für Scan-Lauf{' '}
                            <code className="sn-tabular">
                              {run.id.slice(0, 8)}
                            </code>
                            . Alle Audiodateien wurden sauber eingelesen.
                          </p>
                        ) : (
                          <ul className="divide-y divide-[var(--sn-border-subtle)]">
                            {run.errors.map((errItem, idx) => (
                              <li key={idx} className="py-2">
                                <p className="sn-tabular font-semibold sn-text-primary break-all">
                                  {errItem.filePath}
                                </p>
                                <p className="sn-text-danger mt-0.5">
                                  {errItem.error}
                                </p>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>=768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="sn-hairline-b sn-text-muted uppercase">
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Geprüft</th>
                    <th className="py-2 pr-3">Neu</th>
                    <th className="py-2 pr-3">Aktualisiert</th>
                    <th className="py-2 pr-3">Entfernt</th>
                    <th className="py-2 pr-3">Fehler</th>
                    <th className="py-2 pr-3">Gestartet</th>
                    <th className="py-2">Diagnose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--sn-border-subtle)]">
                  {scanRuns.slice(0, 12).map((run) => {
                    const isExpanded = expandedScanRunId === run.id;
                    return (
                      <Fragment key={run.id}>
                        <tr className="sn-tabular">
                          <td
                            className={`py-2.5 pr-3 font-semibold ${
                              run.status === 'failed'
                                ? 'sn-text-danger'
                                : run.status === 'running'
                                  ? 'sn-text-accent'
                                  : 'sn-text-primary'
                            }`}
                          >
                            {translateScanStatus(run.status)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {String(run.filesScanned)}
                          </td>
                          <td className="py-2.5 pr-3">
                            +{String(run.tracksAdded)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {String(run.tracksUpdated)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {String(run.tracksSoftDeleted)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {String(run.errorCount)}
                          </td>
                          <td className="py-2.5 pr-3">
                            {new Date(run.startedAt).toLocaleTimeString(
                              'de-DE',
                            )}
                          </td>
                          <td className="py-2.5">
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setExpandedScanRunId(
                                  isExpanded ? null : run.id,
                                );
                              }}
                            >
                              {isExpanded
                                ? 'Ausblenden'
                                : `Fehlerliste (${String(run.errors.length)})`}
                            </Button>
                          </td>
                        </tr>
                        {isExpanded ? (
                          <tr>
                            <td colSpan={8} className="py-3 px-2">
                              <div
                                role="region"
                                aria-label="Fehlerdiagnose des Scan-Laufs"
                                className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5 text-xs"
                              >
                                {run.errors.length === 0 ? (
                                  <p className="sn-text-secondary">
                                    0 Dateifehler für Scan-Lauf{' '}
                                    <code className="sn-tabular">
                                      {run.id.slice(0, 8)}
                                    </code>
                                    . Alle Audiodateien wurden sauber
                                    eingelesen.
                                  </p>
                                ) : (
                                  <div className="space-y-2">
                                    <p className="font-semibold sn-text-primary">
                                      Dateifehler ({String(run.errors.length)})
                                    </p>
                                    <ul className="divide-y divide-[var(--sn-border-subtle)]">
                                      {run.errors.map((errItem, idx) => (
                                        <li key={idx} className="py-2">
                                          <p className="sn-tabular font-semibold sn-text-primary break-all">
                                            {errItem.filePath}
                                          </p>
                                          <p className="sn-text-danger mt-0.5">
                                            {errItem.error}
                                          </p>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
