import {
  DEFAULT_AI_LLM_MODEL,
  DEFAULT_AI_LLM_TIMEOUT_MS,
  type Setting,
} from '@sonora/core';
import { type FormEvent, useState } from 'react';
import {
  Button,
  Disclosure,
  ErrorState,
  Input,
  Skeleton,
} from '../../design-system/components.js';
import type {
  AdminTranscodeBitrate,
  AdminTranscodeFormat,
} from '../../utils/adminSettings.js';

export interface ServerSettingsSectionProps {
  settings: Setting[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string | undefined;
  onRetry: () => void;

  transcodeFormat: AdminTranscodeFormat;
  transcodeBitrate: AdminTranscodeBitrate;
  metadataLookup: boolean;
  preferEmbeddedArt: boolean;
  onChangeTranscodeFormat: (fmt: AdminTranscodeFormat) => void;
  onChangeTranscodeBitrate: (kbps: AdminTranscodeBitrate) => void;
  onChangePreferEmbeddedArt: (next: boolean) => void;
  onChangeMetadataLookup: (next: boolean) => void;
  onSaveCoreSettings: () => Promise<void>;

  aiEnabled: boolean;
  aiBaseUrl: string;
  aiModel: string;
  aiTimeoutMs: number;
  onChangeAiEnabled: (next: boolean) => void;
  onChangeAiBaseUrl: (next: string) => void;
  onChangeAiModel: (next: string) => void;
  onChangeAiTimeoutMs: (next: number) => void;
  onSaveAiSettings: () => Promise<void>;

  isRunningEnrichment?: boolean | undefined;
  isRunningLocalEnrichment?: boolean | undefined;
  onRunMissingCoverEnrichment?: (() => Promise<void>) | undefined;
  onRunLocalMetadataEnrichment?: (() => Promise<void>) | undefined;

  onSaveCustomSetting: (key: string, value: unknown) => Promise<void>;
}

export function ServerSettingsSection({
  settings,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  transcodeFormat,
  transcodeBitrate,
  metadataLookup,
  preferEmbeddedArt,
  onChangeTranscodeFormat,
  onChangeTranscodeBitrate,
  onChangePreferEmbeddedArt,
  onChangeMetadataLookup,
  onSaveCoreSettings,
  aiEnabled,
  aiBaseUrl,
  aiModel,
  aiTimeoutMs,
  onChangeAiEnabled,
  onChangeAiBaseUrl,
  onChangeAiModel,
  onChangeAiTimeoutMs,
  onSaveAiSettings,
  isRunningEnrichment = false,
  isRunningLocalEnrichment = false,
  onRunMissingCoverEnrichment,
  onRunLocalMetadataEnrichment,
  onSaveCustomSetting,
}: ServerSettingsSectionProps) {
  const [coreSettingsError, setCoreSettingsError] = useState<string | null>(
    null,
  );
  const [aiSettingsError, setAiSettingsError] = useState<string | null>(null);
  const [customSettingError, setCustomSettingError] = useState<string | null>(
    null,
  );
  const [customSettingKey, setCustomSettingKey] = useState('');
  const [customSettingValue, setCustomSettingValue] = useState('');

  async function handleSubmitCore(e: FormEvent) {
    e.preventDefault();
    setCoreSettingsError(null);
    try {
      await onSaveCoreSettings();
    } catch (err) {
      setCoreSettingsError(
        err instanceof Error
          ? err.message
          : 'Servereinstellungen konnten nicht gespeichert werden',
      );
    }
  }

  async function handleSubmitAi(e: FormEvent) {
    e.preventDefault();
    setAiSettingsError(null);
    if (!aiBaseUrl.trim() || !aiModel.trim()) {
      setAiSettingsError(
        'Lokale LLM-Endpunkt-URL und Modellname sind erforderlich.',
      );
      return;
    }
    try {
      await onSaveAiSettings();
    } catch (err) {
      setAiSettingsError(
        err instanceof Error
          ? err.message
          : 'KI-Einstellungen konnten nicht gespeichert werden',
      );
    }
  }

  async function handleSubmitCustom(e: FormEvent) {
    e.preventDefault();
    setCustomSettingError(null);
    const key = customSettingKey.trim();
    if (!key) {
      setCustomSettingError('Ein Einstellungs-Schlüssel ist erforderlich.');
      return;
    }
    if (key === 'setup.locked') {
      setCustomSettingError(
        'Der Schlüssel „setup.locked“ ist dauerhaft geschützt.',
      );
      return;
    }
    let parsedValue: unknown = customSettingValue.trim();
    if (parsedValue === 'true') parsedValue = true;
    else if (parsedValue === 'false') parsedValue = false;
    else if (
      typeof parsedValue === 'string' &&
      parsedValue.length > 0 &&
      !Number.isNaN(Number(parsedValue))
    ) {
      parsedValue = Number(parsedValue);
    }

    try {
      await onSaveCustomSetting(key, parsedValue);
      setCustomSettingKey('');
      setCustomSettingValue('');
    } catch (err) {
      setCustomSettingError(
        err instanceof Error
          ? err.message
          : 'Einstellung konnte nicht aktualisiert werden',
      );
    }
  }

  if (isLoading) {
    return <Skeleton variant="row" count={4} />;
  }

  if (isError) {
    return (
      <ErrorState
        title="Servereinstellungen konnten nicht geladen werden"
        message={errorMessage}
        onRetry={onRetry}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSubmitCore}
          className="sn-surface space-y-4 p-5"
          noValidate
        >
          <div>
            <h3 className="text-base font-bold sn-text-primary">
              Wiedergabe, Transcoding &amp; Cover
            </h3>
            <p className="sn-text-secondary text-xs">
              Konfiguriere Standard-Transkodierung (ffmpeg) und
              Metadaten-Optionen, die in SQLite gespeichert werden.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold sn-text-primary">
              Standard-Transkodierungsformat
            </p>
            <div className="flex flex-wrap gap-2">
              {(['raw', 'opus', 'mp3'] as const).map((fmt) => (
                <Button
                  key={fmt}
                  variant={transcodeFormat === fmt ? 'primary' : 'secondary'}
                  onClick={() => {
                    onChangeTranscodeFormat(fmt);
                    if (fmt === 'raw' && transcodeBitrate < 1411) {
                      onChangeTranscodeBitrate(9216);
                    } else if (fmt === 'opus' && transcodeBitrate >= 1411) {
                      onChangeTranscodeBitrate(512);
                    } else if (fmt === 'mp3' && transcodeBitrate >= 512) {
                      onChangeTranscodeBitrate(320);
                    }
                  }}
                >
                  {fmt === 'raw' ? 'LOSSLESS (RAW)' : fmt.toUpperCase()}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold sn-text-primary">
              Audio-Auflösung &amp; Bitrate (kbps / Hi-Res)
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { kbps: 256, label: '256 kbps', fmt: 'opus' as const },
                  { kbps: 320, label: '320 kbps', fmt: 'mp3' as const },
                  {
                    kbps: 512,
                    label: '512 kbps (Opus Max)',
                    fmt: 'opus' as const,
                  },
                  {
                    kbps: 1411,
                    label: '1.411 kbps (CD Lossless)',
                    fmt: 'raw' as const,
                  },
                  {
                    kbps: 4608,
                    label: '4.608 kbps (Hi-Res 96 kHz)',
                    fmt: 'raw' as const,
                  },
                  {
                    kbps: 9216,
                    label: '9.216 kbps (Hi-Res 192 kHz)',
                    fmt: 'raw' as const,
                  },
                ] as const
              ).map((item) => (
                <Button
                  key={item.kbps}
                  variant={
                    transcodeBitrate === item.kbps ? 'primary' : 'secondary'
                  }
                  onClick={() => {
                    onChangeTranscodeBitrate(item.kbps);
                    if (item.kbps >= 1411) {
                      onChangeTranscodeFormat('raw');
                    } else if (item.kbps === 512) {
                      onChangeTranscodeFormat('opus');
                    } else if (transcodeFormat === 'raw') {
                      onChangeTranscodeFormat(item.fmt);
                    }
                  }}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>

          <label className="sn-surface-interactive flex cursor-pointer items-center gap-3 p-3 text-xs">
            <input
              type="checkbox"
              checked={preferEmbeddedArt}
              onChange={(e) => {
                onChangePreferEmbeddedArt(e.target.checked);
              }}
              className="h-4 w-4 accent-[var(--sn-accent)]"
            />
            <span>Eingebettete Cover gegenüber Ordner-Covern bevorzugen</span>
          </label>

          <label className="sn-surface-interactive flex cursor-pointer items-center gap-3 p-3 text-xs">
            <input
              type="checkbox"
              checked={metadataLookup}
              onChange={(e) => {
                onChangeMetadataLookup(e.target.checked);
              }}
              className="h-4 w-4 accent-[var(--sn-accent)]"
            />
            <span>
              Online-Metadaten &amp; Cover nachladen (MusicBrainz &amp; Cover
              Art Archive – bei fehlenden lokalen Tags/Covern; lädt beim
              Aktivieren automatisch fehlende Cover und frei lizenzierte
              Künstlerbilder von Wikimedia Commons nach)
            </span>
          </label>

          {coreSettingsError ? (
            <p
              role="alert"
              className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
            >
              {coreSettingsError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary">
              Server-Standardwerte speichern
            </Button>
            {onRunLocalMetadataEnrichment ? (
              <Button
                type="button"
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
                type="button"
                variant="secondary"
                disabled={isRunningEnrichment || isRunningLocalEnrichment}
                onClick={() => {
                  void onRunMissingCoverEnrichment();
                }}
              >
                {isRunningEnrichment
                  ? 'Suche fehlende Cover…'
                  : 'Fehlende Cover & Künstlerbilder jetzt nachladen'}
              </Button>
            ) : null}
          </div>
        </form>

        <form
          onSubmit={handleSubmitAi}
          className="sn-surface space-y-4 p-5"
          noValidate
        >
          <div>
            <h3 className="text-base font-bold sn-text-primary">
              Lokale KI-Playlists (Ollama / OpenAI-kompatibel)
            </h3>
            <p className="sn-text-secondary text-xs">
              Standardmäßig deaktiviert. Verbindet sich mit einem lokalen
              OpenAI-kompatiblen Endpunkt, um natürlichsprachliche Prompts in
              geprüfte Smart-Playlist-Regeln umzuwandeln (niemals rohe
              Dateipfade oder SQL).
            </p>
          </div>

          <label className="sn-surface-interactive flex cursor-pointer items-center gap-3 p-3 text-xs">
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => {
                onChangeAiEnabled(e.target.checked);
              }}
              className="h-4 w-4 accent-[var(--sn-accent)]"
            />
            <span>
              Natürlichsprachliche KI-Playlists aktivieren (
              <code>ai.enabled</code>)
            </span>
          </label>

          <Input
            label="OpenAI-kompatible Endpunkt-URL (ai.base_url)"
            placeholder="http://127.0.0.1:11434/v1"
            value={aiBaseUrl}
            onChange={(e) => {
              onChangeAiBaseUrl(e.target.value);
            }}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Modellname (ai.model)"
              placeholder={DEFAULT_AI_LLM_MODEL}
              value={aiModel}
              onChange={(e) => {
                onChangeAiModel(e.target.value);
              }}
            />
            <Input
              label="Anfrage-Timeout (ms)"
              type="number"
              value={String(aiTimeoutMs)}
              onChange={(e) => {
                onChangeAiTimeoutMs(
                  Number(e.target.value) || DEFAULT_AI_LLM_TIMEOUT_MS,
                );
              }}
            />
          </div>

          {aiSettingsError ? (
            <p
              role="alert"
              className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
            >
              {aiSettingsError}
            </p>
          ) : null}

          <Button type="submit" variant="primary">
            Lokale LLM-Einstellungen speichern
          </Button>
        </form>
      </div>

      <Disclosure
        title="Erweitert (SQLite-Rohwerte & Spezialschlüssel)"
        summary={`${String(settings.length)} gespeicherte Schlüssel · Nur für direkte Systemkonfiguration`}
      >
        <div className="space-y-5">
          <p className="rounded-xl border border-[var(--sn-border-strong)] bg-[var(--sn-bg-elevated)] px-3.5 py-2.5 text-xs sn-text-secondary">
            <strong className="sn-text-primary">Hinweis:</strong> Direkte
            Änderungen an internen Schlüsseln wirken sofort auf laufende Server-
            Dienste. Geschützte Sicherheitsschlüssel wie{' '}
            <code>setup.locked</code> können hier nicht überschrieben werden.
          </p>

          <form
            onSubmit={handleSubmitCustom}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end"
            noValidate
          >
            <Input
              label="Schlüssel"
              placeholder="scan.schedule_interval_minutes"
              value={customSettingKey}
              onChange={(e) => {
                setCustomSettingKey(e.target.value);
              }}
            />
            <Input
              label="Wert"
              placeholder="60"
              value={customSettingValue}
              onChange={(e) => {
                setCustomSettingValue(e.target.value);
              }}
            />
            <Button type="submit" variant="secondary">
              Schlüssel speichern
            </Button>
          </form>

          {customSettingError ? (
            <p
              role="alert"
              className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
            >
              {customSettingError}
            </p>
          ) : null}

          <div className="space-y-2">
            <p className="text-xs font-semibold sn-text-primary">
              Aktive SQLite-Einstellungen ({String(settings.length)})
            </p>
            <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)] text-xs">
              {settings.map((s) => (
                <li
                  key={s.key}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div>
                    <p className="sn-tabular font-semibold sn-text-primary">
                      {s.key}
                    </p>
                    <p className="sn-text-secondary">
                      Aktualisiert am{' '}
                      {new Date(s.updatedAt).toLocaleString('de-DE')}
                    </p>
                  </div>
                  <code className="sn-tabular rounded bg-[var(--sn-bg-elevated)] px-2.5 py-1 font-semibold">
                    {JSON.stringify(s.value)}
                  </code>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Disclosure>
    </div>
  );
}
