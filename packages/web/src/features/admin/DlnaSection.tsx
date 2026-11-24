import type {
  DlnaStatusResponse,
  UpdateDlnaSettingsRequest,
} from '@sonora/core';
import { type FormEvent, useEffect, useState } from 'react';
import {
  CheckCircleIcon,
  CopyIcon,
  RadioIcon,
  RefreshIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  useToast,
} from '../../design-system/components.js';
import { copyTextToClipboard } from '../../utils/clipboard.js';

export interface DlnaSectionProps {
  status: DlnaStatusResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  isSaving: boolean;
  onRetry: () => void;
  onSave: (input: UpdateDlnaSettingsRequest) => Promise<void>;
}

export function DlnaSection({
  status,
  isLoading,
  isError,
  errorMessage,
  isSaving,
  onRetry,
  onSave,
}: DlnaSectionProps) {
  const { pushToast } = useToast();
  const [enabled, setEnabled] = useState(false);
  const [lanOnly, setLanOnly] = useState(true);
  const [friendlyName, setFriendlyName] = useState('Sonora');
  const [advertiseHost, setAdvertiseHost] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!status) return;
    setEnabled(status.enabled);
    setLanOnly(status.lanOnly);
    setFriendlyName(status.friendlyName);
    setAdvertiseHost(status.advertiseHost);
  }, [status]);

  async function handleCopyDeviceUrl() {
    if (!status?.deviceDescriptionUrl) return;
    const copied = await copyTextToClipboard(status.deviceDescriptionUrl);
    pushToast(
      copied
        ? 'Geräte-XML-URL kopiert'
        : 'Zwischenablage nicht verfügbar – bitte URL manuell markieren',
      copied ? 'success' : 'info',
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmedName = friendlyName.trim();
    if (!trimmedName) {
      setFormError('Bitte einen Gerätenamen für das Heimnetzwerk angeben.');
      return;
    }

    try {
      await onSave({
        enabled,
        lanOnly,
        friendlyName: trimmedName,
        advertiseHost: advertiseHost.trim(),
      });
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'DLNA-Einstellungen konnten nicht gespeichert werden',
      );
    }
  }

  if (isLoading && !status) {
    return <Skeleton variant="row" count={4} />;
  }

  if (isError && !status) {
    return (
      <ErrorState
        title="DLNA-Status konnte nicht geladen werden"
        message={errorMessage}
        onRetry={onRetry}
      />
    );
  }

  if (!status) {
    return null;
  }

  return (
    <div className="space-y-6">
      <section className="sn-surface space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 rounded-lg bg-[var(--sn-bg-elevated)] p-2 sn-text-accent">
              <RadioIcon className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold sn-text-primary">
                DLNA / UPnP MediaServer
              </h3>
              <p className="sn-text-secondary mt-0.5 text-xs">
                Stellt deine Mediathek verlustfrei für Hi-Fi-Receiver, Smart-TVs
                und DLNA-Clients im Heimnetzwerk bereit – inklusive direkter
                Dateityp-Ordner unter „Nach Dateityp“.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="sn-chip inline-flex items-center gap-1.5">
              <CheckCircleIcon
                className={`h-3.5 w-3.5 ${
                  status.enabled ? 'sn-text-accent' : 'sn-text-muted'
                }`}
              />
              <span>{status.enabled ? 'DLNA aktiv' : 'DLNA deaktiviert'}</span>
            </span>
            <span className="sn-chip">
              {status.ssdpActive ? 'SSDP-Erkennung aktiv' : 'SSDP inaktiv'}
            </span>
            <Button variant="secondary" onClick={onRetry}>
              <RefreshIcon className="h-3.5 w-3.5" />
              <span>Aktualisieren</span>
            </Button>
          </div>
        </div>

        {status.ssdpError ? (
          <div
            role="status"
            className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-3.5 py-2.5 text-xs sn-text-secondary"
          >
            SSDP-Multicast konnte nicht gebunden werden ({status.ssdpError}).
            Direkter UPnP/HTTP-Abruf über die Geräte-XML-URL bleibt aktiv.
          </div>
        ) : null}

        <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="sn-text-muted font-medium">
                UPnP-Gerätebeschreibung (MediaServer:1)
              </p>
              <code className="sn-tabular sn-text-primary mt-0.5 block truncate">
                {status.deviceDescriptionUrl}
              </code>
              <p className="sn-text-muted sn-tabular mt-1 text-[11px]">
                UDN: {status.udn}
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                void handleCopyDeviceUrl();
              }}
            >
              <CopyIcon className="h-3.5 w-3.5" />
              <span>URL kopieren</span>
            </Button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="sn-surface-interactive flex cursor-pointer items-center justify-between gap-3 p-3 text-xs">
              <div>
                <span className="font-semibold sn-text-primary">
                  DLNA MediaServer aktivieren
                </span>
                <p className="sn-text-secondary mt-0.5">
                  Schaltet /dlna/*-Endpunkte und SSDP-Ankündigungen frei.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => {
                  setEnabled(e.target.checked);
                }}
                className="h-4 w-4 accent-[var(--sn-accent)]"
              />
            </label>

            <label className="sn-surface-interactive flex cursor-pointer items-center justify-between gap-3 p-3 text-xs">
              <div>
                <span className="font-semibold sn-text-primary">
                  Nur lokales Netzwerk (LAN) erlauben
                </span>
                <p className="sn-text-secondary mt-0.5">
                  Blockiert Zugriffe von öffentlichen IP-Adressen außerhalb des
                  Heimnetzes.
                </p>
              </div>
              <input
                type="checkbox"
                checked={lanOnly}
                onChange={(e) => {
                  setLanOnly(e.target.checked);
                }}
                className="h-4 w-4 accent-[var(--sn-accent)]"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Gerätename im Netzwerk"
              placeholder="Sonora Studio"
              value={friendlyName}
              onChange={(e) => {
                setFriendlyName(e.target.value);
              }}
            />
            <Input
              label="Angekündigte Host-IP / URL (optional)"
              placeholder="192.168.178.20:3000"
              value={advertiseHost}
              onChange={(e) => {
                setAdvertiseHost(e.target.value);
              }}
            />
          </div>

          {formError ? (
            <p
              role="alert"
              className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
            >
              {formError}
            </p>
          ) : null}

          <Button type="submit" variant="primary" disabled={isSaving}>
            {isSaving ? 'Speichere DLNA…' : 'DLNA-Einstellungen speichern'}
          </Button>
        </form>
      </section>

      <section className="sn-surface space-y-3 p-5">
        <div>
          <h3 className="text-base font-bold sn-text-primary">
            Verfügbare Dateityp-Filter im DLNA-Verzeichnis
          </h3>
          <p className="sn-text-secondary mt-0.5 text-xs">
            DLNA-Geräte sehen direkt im Hauptordner den Zweig{' '}
            <strong>„Nach Dateityp“</strong> und können dort gezielt nach
            Audioformaten (Titel, Alben &amp; Künstler je Codec) filtern oder
            per UPnP-Suche über{' '}
            <code className="sn-tabular">res@protocolInfo</code> abfragen.
          </p>
        </div>

        {status.codecSummaries.length === 0 ? (
          <EmptyState
            title="Noch keine Dateiformate indexiert"
            description="Sobald Titel gescannt wurden, erscheinen hier die per DLNA filterbaren Codecs (z. B. FLAC, WAV, MP3)."
          />
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {status.codecSummaries.map((item) => (
              <div
                key={item.codec}
                className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold sn-text-primary uppercase">
                    {item.label}
                  </span>
                  <code className="sn-tabular sn-text-muted text-[11px]">
                    format:{item.codec}
                  </code>
                </div>
                <p className="sn-text-secondary sn-tabular mt-1">
                  {String(item.trackCount)} Titel · {String(item.albumCount)}{' '}
                  Alben
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
