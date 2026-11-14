import type { AdminAnalysisStatus } from '@sonora/core';
import {
  Button,
  ErrorState,
  Skeleton,
} from '../../design-system/components.js';

export interface AudioAnalysisSectionProps {
  status: AdminAnalysisStatus | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  isStarting: boolean;
  onRetry: () => void;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
}

export function computeAnalysisProgressPct(
  status:
    Pick<AdminAnalysisStatus, 'analyzedTracks' | 'totalTracks'> | undefined,
): number {
  if (!status || status.totalTracks <= 0) return 0;
  return Math.max(
    0,
    Math.min(
      100,
      Math.round((status.analyzedTracks / status.totalTracks) * 100),
    ),
  );
}

export function AudioAnalysisSection({
  status,
  isLoading,
  isError,
  errorMessage,
  isStarting,
  onRetry,
  onStart,
  onPause,
}: AudioAnalysisSectionProps) {
  const progressPct = computeAnalysisProgressPct(status);

  return (
    <section className="sn-surface space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold sn-text-primary">
            Hintergrund-Audioanalyse &amp; Ähnlichkeits-Vektoren
          </h3>
          <p className="sn-text-secondary text-xs max-w-2xl">
            Extrahiert BPM, Tonart &amp; Modus, Lautheit (LUFS),
            Stimmungsdeskriptoren und 24-dimensionale L2-Embeddings
            nicht-blockierend in einem isolierten Worker-Prozess.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            disabled={isStarting || Boolean(status?.running)}
            onClick={() => {
              void onStart();
            }}
          >
            {isStarting
              ? 'Starte…'
              : status?.running
                ? 'Analyse läuft…'
                : 'Jetzt analysieren / fortsetzen'}
          </Button>
          <Button
            variant="secondary"
            disabled={!status?.running}
            onClick={() => {
              void onPause();
            }}
          >
            Pausieren
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Skeleton variant="line" count={3} />
      ) : isError ? (
        <ErrorState
          title="Audioanalyse-Status konnte nicht geladen werden"
          message={errorMessage}
          onRetry={onRetry}
        />
      ) : status ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs sn-text-secondary">
              <span>Analyse-Fortschritt</span>
              <span className="sn-tabular font-semibold sn-text-primary">
                {String(progressPct)} % ({String(status.analyzedTracks)} /{' '}
                {String(status.totalTracks)} Titel)
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--sn-border-subtle)] overflow-hidden">
              <div
                className="h-full bg-brand transition-all duration-300"
                style={{ width: `${String(progressPct)}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
              <p className="sn-text-muted text-[11px] uppercase">Status</p>
              <p className="sn-tabular text-sm font-bold uppercase sn-text-primary">
                {status.running
                  ? 'Läuft'
                  : status.paused
                    ? 'Pausiert'
                    : status.enabled
                      ? 'Bereit'
                      : 'Deaktiviert'}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
              <p className="sn-text-muted text-[11px] uppercase">
                Analysierte Titel
              </p>
              <p className="sn-tabular text-sm font-bold sn-text-primary">
                {String(status.analyzedTracks)} / {String(status.totalTracks)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
              <p className="sn-text-muted text-[11px] uppercase">Ausstehend</p>
              <p className="sn-tabular text-sm font-bold sn-text-primary">
                {String(status.pendingTracks)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
              <p className="sn-text-muted text-[11px] uppercase">
                Fehlgeschlagen
              </p>
              <p className="sn-tabular text-sm font-bold sn-text-primary">
                {String(status.failedTracks)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
              <p className="sn-text-muted text-[11px] uppercase">Pause</p>
              <p className="sn-tabular text-sm font-bold sn-text-primary">
                {String(status.throttleMs)} ms
              </p>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
