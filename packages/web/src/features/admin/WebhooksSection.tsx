import type {
  CreateWebhookRequest,
  WebhookEventType,
  WebhookPublic,
} from '@sonora/core';
import { type FormEvent, useState } from 'react';
import { PlusIcon, TrashIcon } from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
} from '../../design-system/components.js';

const WEBHOOK_EVENT_OPTIONS: ReadonlyArray<{
  id: WebhookEventType;
  label: string;
}> = [
  { id: 'scan.completed', label: 'Mediathek-Scan abgeschlossen' },
  { id: 'track.play', label: 'Wiedergabe gestartet' },
  { id: 'track.scrobble', label: 'Scrobble erfasst' },
];

export interface WebhooksSectionProps {
  webhooks: WebhookPublic[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  onRetry: () => void;
  onCreate: (input: CreateWebhookRequest) => Promise<void>;
  onToggleEnabled: (id: string, isEnabled: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function WebhooksSection({
  webhooks,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onCreate,
  onToggleEnabled,
  onDelete,
}: WebhooksSectionProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [events, setEvents] = useState<WebhookEventType[]>(['scan.completed']);
  const [formError, setFormError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WebhookPublic | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  function toggleEvent(eventId: WebhookEventType) {
    setEvents((prev) =>
      prev.includes(eventId)
        ? prev.filter((e) => e !== eventId)
        : [...prev, eventId],
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    const trimmedUrl = url.trim();
    if (!trimmedName || !trimmedUrl) {
      setFormError('Bitte Bezeichnung und Ziel-URL angeben.');
      return;
    }
    if (events.length === 0) {
      setFormError('Mindestens ein Webhook-Ereignis muss ausgewählt sein.');
      return;
    }

    setIsCreating(true);
    try {
      const payload: CreateWebhookRequest = {
        name: trimmedName,
        url: trimmedUrl,
        events,
        isEnabled: true,
        ...(secret.trim() ? { secret: secret.trim() } : {}),
      };
      await onCreate(payload);
      setName('');
      setUrl('');
      setSecret('');
      setEvents(['scan.completed']);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Webhook konnte nicht erstellt werden',
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await onDelete(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
      <form
        onSubmit={handleSubmit}
        className="sn-surface space-y-4 p-5"
        noValidate
      >
        <div>
          <h3 className="text-base font-bold sn-text-primary">
            Ausgehenden Webhook anlegen
          </h3>
          <p className="sn-text-secondary mt-0.5 text-xs">
            SSRF-geschützte HTTP(S)-Benachrichtigungen für Automationen, Home
            Assistant oder Discord/Matrix-Bridges.
          </p>
        </div>

        <Input
          label="Bezeichnung"
          placeholder="Home Assistant Studio-Bridge"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Input
          label="Ziel-URL (HTTPS/HTTP)"
          placeholder="https://hooks.beispiel.de/sonora"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
          }}
        />
        <Input
          label="Signatur-Secret (optional, min. 8 Zeichen)"
          type="password"
          placeholder="Für X-Sonora-Signature HMAC-SHA256"
          value={secret}
          onChange={(e) => {
            setSecret(e.target.value);
          }}
        />

        <div className="space-y-2">
          <p className="text-xs font-semibold sn-text-primary">Ereignisse</p>
          <div className="space-y-1.5">
            {WEBHOOK_EVENT_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                className="sn-surface-interactive flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <span>{opt.label}</span>
                <input
                  type="checkbox"
                  checked={events.includes(opt.id)}
                  onChange={() => {
                    toggleEvent(opt.id);
                  }}
                  className="h-4 w-4 accent-[var(--sn-accent)]"
                />
              </label>
            ))}
          </div>
        </div>

        {formError ? (
          <p
            role="alert"
            className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
          >
            {formError}
          </p>
        ) : null}

        <Button type="submit" variant="primary" disabled={isCreating}>
          <PlusIcon className="h-3.5 w-3.5" />
          <span>{isCreating ? 'Speichere…' : 'Webhook anlegen'}</span>
        </Button>
      </form>

      <section className="sn-surface space-y-3 p-5">
        <h3 className="text-base font-bold sn-text-primary">
          Konfigurierte Webhooks ({String(webhooks.length)})
        </h3>

        {isLoading ? (
          <Skeleton variant="row" count={3} />
        ) : isError ? (
          <ErrorState
            title="Webhooks konnten nicht geladen werden"
            message={errorMessage}
            onRetry={onRetry}
          />
        ) : webhooks.length === 0 ? (
          <EmptyState
            title="Noch keine Webhooks angelegt"
            description="Erstelle links einen ausgehenden Webhook für Scan- oder Wiedergabe-Ereignisse."
          />
        ) : (
          <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
            {webhooks.map((hook) => (
              <li
                key={hook.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold sn-text-primary">
                      {hook.name}
                    </span>
                    <span className="sn-chip">
                      {hook.isEnabled ? 'Aktiv' : 'Pausiert'}
                    </span>
                    {hook.hasSecret ? (
                      <span className="sn-chip">HMAC signiert</span>
                    ) : null}
                  </div>
                  <p className="sn-text-secondary truncate">{hook.url}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {hook.events.map((ev) => (
                      <code
                        key={ev}
                        className="sn-tabular rounded bg-[var(--sn-bg-elevated)] px-1.5 py-0.5 text-[11px] sn-text-secondary"
                      >
                        {ev}
                      </code>
                    ))}
                  </div>
                  {hook.lastError ? (
                    <p className="sn-text-danger text-[11px]">
                      Letzter Fehler: {hook.lastError}
                    </p>
                  ) : hook.lastDeliveredAt ? (
                    <p className="sn-text-muted text-[11px]">
                      Zuletzt zugestellt (HTTP{' '}
                      {String(hook.lastStatusCode ?? 200)}):{' '}
                      {new Date(hook.lastDeliveredAt).toLocaleString('de-DE')}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void onToggleEnabled(hook.id, !hook.isEnabled);
                    }}
                  >
                    {hook.isEnabled ? 'Pausieren' : 'Aktivieren'}
                  </Button>
                  <Button
                    variant="danger"
                    aria-label={`Webhook ${hook.name} löschen`}
                    onClick={() => {
                      setDeleteTarget(hook);
                    }}
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Webhook löschen?"
        description={
          deleteTarget
            ? `Der Webhook „${deleteTarget.name}“ (${deleteTarget.url}) wird dauerhaft entfernt.`
            : ''
        }
        confirmLabel="Webhook löschen"
        busy={isDeleting}
        onCancel={() => {
          setDeleteTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
      />
    </div>
  );
}
