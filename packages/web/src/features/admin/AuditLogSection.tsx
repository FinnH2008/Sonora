import type { AuditLogEntry } from '@sonora/core';
import { useMemo, useState } from 'react';
import {
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
} from '../../design-system/components.js';

export interface AuditLogSectionProps {
  auditLog: AuditLogEntry[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  onRetry: () => void;
}

export function AuditLogSection({
  auditLog,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: AuditLogSectionProps) {
  const [auditSearch, setAuditSearch] = useState('');

  const filteredAuditLog = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLog;
    return auditLog.filter(
      (entry) =>
        entry.action.toLowerCase().includes(q) ||
        (entry.targetType ?? '').toLowerCase().includes(q) ||
        (entry.ipAddress ?? '').toLowerCase().includes(q),
    );
  }, [auditLog, auditSearch]);

  return (
    <section className="sn-surface space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-bold sn-text-primary">
          Sicherheits-Audit-Log ({String(filteredAuditLog.length)})
        </h3>
        <div className="w-full sm:w-64">
          <Input
            label="Audit-Ereignisse filtern"
            placeholder="setup, apikey, admin…"
            value={auditSearch}
            onChange={(e) => {
              setAuditSearch(e.target.value);
            }}
          />
        </div>
      </div>

      {isLoading ? (
        <Skeleton variant="row" count={5} />
      ) : isError ? (
        <ErrorState
          title="Audit-Log konnte nicht geladen werden"
          message={errorMessage}
          onRetry={onRetry}
        />
      ) : filteredAuditLog.length === 0 ? (
        <EmptyState
          title="Keine Audit-Ereignisse gefunden"
          description="Für den aktuellen Suchfilter liegen keine Einträge vor."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="sn-hairline-b sn-text-muted uppercase">
                <th className="py-2 pr-3">Aktion</th>
                <th className="py-2 pr-3">Ziel</th>
                <th className="py-2 pr-3">IP-Adresse</th>
                <th className="py-2 pr-3">Metadaten</th>
                <th className="py-2">Zeitstempel</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--sn-border-subtle)]">
              {filteredAuditLog.slice(0, 50).map((entry) => (
                <tr key={entry.id} className="sn-tabular">
                  <td className="py-2.5 pr-3 font-semibold sn-text-primary">
                    {entry.action}
                  </td>
                  <td className="py-2.5 pr-3">
                    {entry.targetType}
                    {entry.targetId ? ` (${entry.targetId.slice(0, 8)}…)` : ''}
                  </td>
                  <td className="py-2.5 pr-3">{entry.ipAddress ?? '—'}</td>
                  <td className="sn-text-secondary max-w-xs truncate py-2.5 pr-3">
                    {JSON.stringify(entry.metadata)}
                  </td>
                  <td className="py-2.5">
                    {new Date(entry.createdAt).toLocaleString('de-DE')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
