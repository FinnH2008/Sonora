import { useMemo, useState } from 'react';
import type { AdminApiKeyDto, PublicUserDto } from '../../client.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
} from '../../design-system/components.js';
import { translateUserRole } from '../../utils/i18n.js';

export interface AdminApiKeysSectionProps {
  apiKeys: AdminApiKeyDto[];
  users: PublicUserDto[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  onRetry: () => void;
  onRevokeKey: (id: string, keyLabel: string) => Promise<void>;
}

export function AdminApiKeysSection({
  apiKeys,
  users,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onRevokeKey,
}: AdminApiKeysSectionProps) {
  const [selectedUsername, setSelectedUsername] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<AdminApiKeyDto | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);

  const filteredApiKeys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return apiKeys.filter((k) => {
      if (selectedUsername !== 'all' && k.username !== selectedUsername) {
        return false;
      }
      if (!q) return true;
      return (
        k.username.toLowerCase().includes(q) ||
        k.label.toLowerCase().includes(q) ||
        k.keyPrefix.toLowerCase().includes(q)
      );
    });
  }, [apiKeys, selectedUsername, searchQuery]);

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setIsRevoking(true);
    try {
      await onRevokeKey(revokeTarget.id, revokeTarget.label);
      setRevokeTarget(null);
    } finally {
      setIsRevoking(false);
    }
  }

  return (
    <section className="sn-surface space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 className="text-base font-bold sn-text-primary">
            API-Schlüssel aller Benutzer ({String(filteredApiKeys.length)})
          </h3>
          <p className="sn-text-secondary text-xs">
            Prüfe und widerrufe OpenSubsonic- und REST-API-Schlüssel aller
            Konten auf diesem Server.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5 w-full sm:w-auto">
          <div className="w-full sm:w-52">
            <Input
              label="Suchen"
              placeholder="Gerät, Präfix oder Benutzer…"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5 w-full sm:w-44">
            <label
              htmlFor="admin-apikey-user-select"
              className="sn-text-secondary text-sm font-medium"
            >
              Benutzerfilter
            </label>
            <select
              id="admin-apikey-user-select"
              value={selectedUsername}
              onChange={(e) => {
                setSelectedUsername(e.target.value);
              }}
              className="sn-input"
            >
              <option value="all">Alle Benutzer</option>
              {users.map((u) => (
                <option key={u.id} value={u.username}>
                  {u.username}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {isLoading ? (
        <Skeleton variant="row" count={4} />
      ) : isError ? (
        <ErrorState
          title="API-Schlüssel konnten nicht geladen werden"
          message={errorMessage}
          onRetry={onRetry}
        />
      ) : filteredApiKeys.length === 0 ? (
        <EmptyState
          title="Keine passenden API-Schlüssel gefunden"
          description="Passe die Suche oder den Benutzerfilter an."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="sn-hairline-b sn-text-muted uppercase">
                <th className="py-2 pr-3">Benutzer</th>
                <th className="py-2 pr-3">Gerät / Bezeichnung</th>
                <th className="py-2 pr-3">Präfix</th>
                <th className="py-2 pr-3">Zuletzt genutzt</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Aktion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--sn-border-subtle)]">
              {filteredApiKeys.map((k) => {
                const isRevoked = Boolean(k.revokedAt);
                return (
                  <tr key={k.id} className="sn-tabular">
                    <td className="py-2.5 pr-3 font-semibold sn-text-primary">
                      {k.username}{' '}
                      <span className="sn-text-muted font-normal">
                        ({translateUserRole(k.userRole)})
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">{k.label}</td>
                    <td className="py-2.5 pr-3">{k.keyPrefix}…</td>
                    <td className="py-2.5 pr-3">
                      {k.lastUsedAt
                        ? new Date(k.lastUsedAt).toLocaleString('de-DE')
                        : 'Nie'}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold">
                      {isRevoked ? (
                        <span className="sn-text-danger">Widerrufen</span>
                      ) : (
                        <span className="sn-text-success">Aktiv</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      {isRevoked ? (
                        <span className="sn-text-muted">—</span>
                      ) : (
                        <Button
                          variant="danger"
                          onClick={() => {
                            setRevokeTarget(k);
                          }}
                        >
                          Widerrufen
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={revokeTarget !== null}
        title="API-Schlüssel widerrufen?"
        description={
          revokeTarget
            ? `Der API-Schlüssel „${revokeTarget.label}“ (${revokeTarget.keyPrefix}…) von Benutzer „${revokeTarget.username}“ wird sofort ungültig. Verbundene Subsonic- oder REST-Clients müssen sich danach neu authentifizieren.`
            : ''
        }
        confirmLabel="Schlüssel widerrufen"
        busy={isRevoking}
        onCancel={() => {
          setRevokeTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmRevoke();
        }}
      />
    </section>
  );
}
