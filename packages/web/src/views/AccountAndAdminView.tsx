import type {
  CreateWebhookRequest,
  RoleName,
  UpdateDlnaSettingsRequest,
  UpdateUserLibraryAccessRequest,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { type FormEvent, useEffect, useState } from 'react';
import {
  type FsMountRoot,
  type PublicApiKeyDto,
  type PublicUserDto,
  sonoraApi,
} from '../client.js';
import { TabPanelTransition } from '../components/MotionPrimitives.js';
import { CopyIcon } from '../components/StudioIcons.js';
import { ACCENT_PRESETS } from '../design-system/accent.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  Tabs,
  useToast,
} from '../design-system/components.js';
import { AdminApiKeysSection } from '../features/admin/AdminApiKeysSection.js';
import { AudioAnalysisSection } from '../features/admin/AudioAnalysisSection.js';
import { AuditLogSection } from '../features/admin/AuditLogSection.js';
import { DlnaSection } from '../features/admin/DlnaSection.js';
import { LibraryInspectorSection } from '../features/admin/LibraryInspectorSection.js';
import { ScanRunsSection } from '../features/admin/ScanRunsSection.js';
import { ServerSettingsSection } from '../features/admin/ServerSettingsSection.js';
import { UsersAndInvitesSection } from '../features/admin/UsersAndInvitesSection.js';
import { VolumesAndLibrariesSection } from '../features/admin/VolumesAndLibrariesSection.js';
import { WebhooksSection } from '../features/admin/WebhooksSection.js';
import {
  type DeviceThemePreference,
  loadUiPrefs,
  saveUiPrefs,
  type TrackSwipeAction,
} from '../prefs.js';
import {
  type AdminTranscodeBitrate,
  type AdminTranscodeFormat,
  DEFAULT_ADMIN_SETTINGS_FORM,
  extractAdminSettingsDefaults,
} from '../utils/adminSettings.js';
import { copyTextToClipboard } from '../utils/clipboard.js';
import { translateUserRole } from '../utils/i18n.js';

export function ApiKeysAccountView({ user }: { user: PublicUserDto }) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const prefersReducedMotion = useReducedMotion();
  const [label, setLabel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    rawKey: string;
    label: string;
  } | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<PublicApiKeyDto | null>(
    null,
  );
  const [isRevoking, setIsRevoking] = useState(false);

  const keysQuery = useQuery({
    queryKey: ['account', 'api-keys'],
    queryFn: () => sonoraApi.listApiKeys(),
  });

  const [revealedSubsonicPassword, setRevealedSubsonicPassword] = useState<
    string | null
  >(null);
  const [isUpdatingSubsonicPassword, setIsUpdatingSubsonicPassword] =
    useState(false);

  const subsonicAppPasswordQuery = useQuery({
    queryKey: ['account', 'subsonic-app-password'],
    queryFn: () => sonoraApi.getSubsonicAppPasswordStatus(),
  });

  async function handleGenerateSubsonicAppPassword() {
    setIsUpdatingSubsonicPassword(true);
    try {
      const res = await sonoraApi.generateSubsonicAppPassword();
      setRevealedSubsonicPassword(res.appPassword);
      await queryClient.invalidateQueries({
        queryKey: ['account', 'subsonic-app-password'],
      });
      pushToast(
        'Subsonic App-Passwort generiert – jetzt kopieren (wird nur einmal angezeigt)',
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Subsonic App-Passwort konnte nicht erstellt werden',
        'danger',
      );
    } finally {
      setIsUpdatingSubsonicPassword(false);
    }
  }

  async function handleRevokeSubsonicAppPassword() {
    setIsUpdatingSubsonicPassword(true);
    try {
      await sonoraApi.revokeSubsonicAppPassword();
      setRevealedSubsonicPassword(null);
      await queryClient.invalidateQueries({
        queryKey: ['account', 'subsonic-app-password'],
      });
      pushToast('Subsonic App-Passwort widerrufen', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Subsonic App-Passwort konnte nicht widerrufen werden',
        'danger',
      );
    } finally {
      setIsUpdatingSubsonicPassword(false);
    }
  }

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmed = label.trim();
    if (!trimmed) {
      setFormError(
        'Bitte gib einen aussagekräftigen Gerätenamen für den API-Schlüssel an.',
      );
      pushToast(
        'Bitte einen Gerätenamen für den API-Schlüssel angeben',
        'danger',
      );
      return;
    }
    setIsCreating(true);
    try {
      const created = await sonoraApi.createApiKey(trimmed);
      setLabel('');
      setNewlyCreatedKey({
        rawKey: created.apiKey,
        label: created.record.label,
      });
      await queryClient.invalidateQueries({
        queryKey: ['account', 'api-keys'],
      });
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'api-keys'],
      });
      pushToast(
        'API-Schlüssel erstellt (jetzt kopieren – wird nur einmal angezeigt)',
        'success',
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'API-Schlüssel konnte nicht erstellt werden';
      setFormError(message);
      pushToast(message, 'danger');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleConfirmRevokeKey() {
    if (!revokeTarget) return;
    setIsRevoking(true);
    try {
      await sonoraApi.revokeApiKey(revokeTarget.id);
      await queryClient.invalidateQueries({
        queryKey: ['account', 'api-keys'],
      });
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'api-keys'],
      });
      pushToast(`API-Schlüssel „${revokeTarget.label}“ widerrufen`, 'info');
      setRevokeTarget(null);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'API-Schlüssel konnte nicht widerrufen werden',
        'danger',
      );
    } finally {
      setIsRevoking(false);
    }
  }

  const keys = keysQuery.data?.apiKeys ?? [];

  const [uiPrefs, setUiPrefs] = useState(() => loadUiPrefs());
  useEffect(() => {
    const sync = () => {
      setUiPrefs(loadUiPrefs());
    };
    window.addEventListener('sonora:ui-prefs-changed', sync);
    return () => {
      window.removeEventListener('sonora:ui-prefs-changed', sync);
    };
  }, []);

  const swipeActionOptions: readonly {
    value: TrackSwipeAction;
    label: string;
  }[] = [
    { value: 'queue_next', label: 'Als Nächstes abspielen' },
    { value: 'queue_end', label: 'Ans Ende der Warteschlange' },
    { value: 'favorite', label: 'Favorit umschalten' },
    { value: 'playlist', label: 'Zu Playlist hinzufügen' },
    { value: 'off', label: 'Aus' },
  ];

  function updateUiPref<K extends keyof typeof uiPrefs>(
    key: K,
    value: (typeof uiPrefs)[K],
  ) {
    saveUiPrefs({ [key]: value });
    setUiPrefs((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5">
        <h1 className="sn-title-lg">Konto &amp; Einstellungen</h1>
        <p className="sn-text-secondary text-xs mt-0.5">
          Profilinformationen, Erscheinungsbild, Wischgesten, OpenSubsonic und
          persönliche API-Schlüssel
        </p>
      </div>

      <section className="sn-hero relative overflow-hidden flex flex-wrap items-center justify-between gap-4 p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 right-0 h-48 w-48 rounded-full bg-[var(--sn-accent-glow)] blur-3xl opacity-70"
        />
        <div className="relative z-10 flex items-center gap-4 min-w-0">
          <div
            aria-hidden="true"
            className="w-14 h-14 rounded-2xl bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] font-bold text-lg flex items-center justify-center shadow-lg shrink-0"
          >
            {user.username.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-bold sn-text-primary truncate">
                {user.username}
              </h2>
              <span className="sn-chip sn-chip--accent">
                {translateUserRole(user.roleName)}
              </span>
            </div>
            <p className="sn-text-secondary text-xs">
              Mitglied seit{' '}
              {new Date(user.createdAt).toLocaleDateString('de-DE')}
            </p>
          </div>
        </div>
      </section>

      <section className="sn-surface space-y-5 p-6">
        <div>
          <h3 className="text-lg font-bold sn-text-primary">
            Erscheinungsbild &amp; Wischgesten
          </h3>
          <p className="sn-text-secondary mt-1 text-xs">
            Passe das Vollbild-UI für UPnP-Lautsprecher und deine persönlichen
            Song-Wischgesten an.
          </p>
        </div>

        <div
          className="rounded-2xl p-4 space-y-3"
          style={{
            background: 'var(--sn-bg-elevated)',
            border: '0.5px solid var(--sn-border)',
          }}
        >
          <div className="min-w-0">
            <span className="text-sm font-semibold sn-text-primary">
              Akzentfarbe
            </span>
            <p className="mt-0.5 text-xs sn-text-secondary">
              Entweder passt sich die Farbe live dem laufenden Cover an oder du
              nutzt dauerhaft eine feste Farbe.
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label="Akzentfarbe-Modus"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: 'cover', label: 'Aus dem Cover' },
                { id: 'fixed', label: 'Feste Farbe' },
              ] as const
            ).map((opt) => {
              const selected = uiPrefs.accentMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    updateUiPref('accentMode', opt.id);
                    pushToast(
                      opt.id === 'cover'
                        ? 'Akzentfarbe folgt jetzt live dem Cover'
                        : 'Feste Akzentfarbe aktiviert',
                      'info',
                    );
                  }}
                  className={`sn-filter-pill min-h-10 ${
                    selected ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div
            role="radiogroup"
            aria-label="Feste Akzentfarbe"
            className={`flex flex-wrap gap-3 transition-opacity ${
              uiPrefs.accentMode === 'cover'
                ? 'opacity-55 hover:opacity-100'
                : ''
            }`}
          >
            {ACCENT_PRESETS.map((preset) => {
              const selected = uiPrefs.accentColor === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={selected && uiPrefs.accentMode === 'fixed'}
                  aria-label={preset.label}
                  title={preset.label}
                  onClick={() => {
                    saveUiPrefs({
                      accentMode: 'fixed',
                      accentColor: preset.id,
                    });
                    setUiPrefs((prev) => ({
                      ...prev,
                      accentMode: 'fixed',
                      accentColor: preset.id,
                    }));
                    pushToast(
                      `Feste Akzentfarbe „${preset.label}“ aktiviert`,
                      'success',
                    );
                  }}
                  className="h-11 w-11 rounded-full border-2 transition-transform duration-300 hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] cursor-pointer"
                  style={{
                    background: preset.hex,
                    borderColor:
                      selected && uiPrefs.accentMode === 'fixed'
                        ? 'var(--sn-text-primary)'
                        : 'transparent',
                    transform:
                      selected && uiPrefs.accentMode === 'fixed'
                        ? 'scale(1.1)'
                        : undefined,
                  }}
                />
              );
            })}
          </div>
        </div>

        <div
          className="rounded-2xl p-4 space-y-3"
          style={{
            background: 'var(--sn-bg-elevated)',
            border: '0.5px solid var(--sn-border)',
          }}
        >
          <div className="min-w-0">
            <span className="text-sm font-semibold sn-text-primary">
              Studio-Design &amp; Player-Look
            </span>
            <p className="mt-0.5 text-xs sn-text-secondary">
              Wähle dauerhaft ein Hi-Fi-Design (inkl. Menü-Akzente und
              Vollbild-Player) oder überlasse es automatisch deinem UPnP-Gerät.
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label="Studio-Design auswählen"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                {
                  id: 'auto',
                  label: 'Automatisch (UPnP)',
                  dot: 'var(--sn-accent)',
                },
                { id: 'sonora', label: 'Sonora', dot: '#fa243c' },
                { id: 'devialet', label: 'Devialet', dot: '#d4af37' },
                { id: 'yamaha', label: 'Yamaha', dot: '#f59e0b' },
                { id: 'teufel', label: 'Teufel', dot: '#e30613' },
              ] as const satisfies readonly {
                id: DeviceThemePreference;
                label: string;
                dot: string;
              }[]
            ).map((opt) => {
              const selected = uiPrefs.deviceTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    updateUiPref('deviceTheme', opt.id);
                    pushToast(
                      opt.id === 'auto'
                        ? 'Studio-Design auf Automatisch (UPnP) gestellt'
                        : `Studio-Design „${opt.label}“ aktiviert`,
                      'success',
                    );
                  }}
                  className={`sn-filter-pill inline-flex items-center gap-2 ${
                    selected ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: opt.dot }}
                  />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          className="flex items-center justify-between gap-4 rounded-2xl p-4"
          style={{
            background: 'var(--sn-bg-elevated)',
            border: '0.5px solid var(--sn-border)',
          }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold sn-text-primary">
                UI an UPnP-Gerät anpassen
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  background: 'var(--sn-accent-soft)',
                  color: 'var(--sn-accent)',
                }}
              >
                Automatisch
              </span>
            </div>
            <p className="mt-0.5 text-xs sn-text-secondary">
              Wenn „Automatisch (UPnP)“ gewählt ist, passen sich Menüs und
              Vollbild-Player automatisch an Devialet, Yamaha und Teufel an.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={uiPrefs.adaptiveDeviceUi}
            aria-label="UI an UPnP-Gerät anpassen"
            onClick={() => {
              const next = !uiPrefs.adaptiveDeviceUi;
              updateUiPref('adaptiveDeviceUi', next);
              pushToast(
                next
                  ? 'Adaptive UPnP-Geräte-UIs aktiviert'
                  : 'Standard Sonora-UI aktiviert',
                'info',
              );
            }}
            className={`w-12 h-7 rounded-full p-0.5 transition shrink-0 flex items-center cursor-pointer ${
              uiPrefs.adaptiveDeviceUi ? 'justify-end' : 'justify-start'
            }`}
            style={{
              background: uiPrefs.adaptiveDeviceUi
                ? 'var(--sn-accent)'
                : 'var(--sn-border-strong)',
            }}
          >
            <motion.span
              layout
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 520, damping: 32 }
              }
              className="sn-force-white w-6 h-6 rounded-full bg-white shadow"
            />
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label
            className="flex flex-col gap-1.5 rounded-2xl p-4"
            style={{
              background: 'var(--sn-bg-elevated)',
              border: '0.5px solid var(--sn-border)',
            }}
          >
            <span className="text-xs font-semibold sn-text-secondary">
              Nach rechts wischen (→) auf jedem Song
            </span>
            <select
              value={uiPrefs.swipeRightAction}
              onChange={(e) => {
                const next = e.target.value as TrackSwipeAction;
                updateUiPref('swipeRightAction', next);
                pushToast('Rechts-Wischgeste gespeichert', 'success');
              }}
              className="sn-input rounded-xl px-3 py-2 text-sm font-medium outline-none"
            >
              {swipeActionOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label
            className="flex flex-col gap-1.5 rounded-2xl p-4"
            style={{
              background: 'var(--sn-bg-elevated)',
              border: '0.5px solid var(--sn-border)',
            }}
          >
            <span className="text-xs font-semibold sn-text-secondary">
              Nach links wischen (←) auf jedem Song
            </span>
            <select
              value={uiPrefs.swipeLeftAction}
              onChange={(e) => {
                const next = e.target.value as TrackSwipeAction;
                updateUiPref('swipeLeftAction', next);
                pushToast('Links-Wischgeste gespeichert', 'success');
              }}
              className="sn-input rounded-xl px-3 py-2 text-sm font-medium outline-none"
            >
              {swipeActionOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="sn-surface space-y-4 p-6">
        <div>
          <h3 className="text-lg font-bold sn-text-primary">
            Native Apps &amp; DLNA verbinden
          </h3>
          <p className="sn-text-secondary mt-1 text-xs">
            Verbinde kompatible Apps wie{' '}
            <span className="font-semibold">Symfonium</span> (Android),{' '}
            <span className="font-semibold">Amperfy</span> (iOS),{' '}
            <span className="font-semibold">Feishin</span> oder{' '}
            <span className="font-semibold">Supersonic</span> über OpenSubsonic
            mit Benutzername + Passwort oder einem persönlichen API-Schlüssel (
            <code className="sn-tabular">snr_key_...</code>).
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="sn-surface-tinted sn-card-lift space-y-2 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider sn-text-muted">
                OpenSubsonic-Server-URL
              </span>
              <Button
                variant="secondary"
                onClick={() => {
                  const serverUrl =
                    typeof window !== 'undefined' ? window.location.origin : '';
                  void copyTextToClipboard(serverUrl).then((ok) => {
                    pushToast(
                      ok
                        ? 'OpenSubsonic-Server-URL kopiert'
                        : 'Kopieren fehlgeschlagen – URL bitte manuell kopieren',
                      ok ? 'success' : 'danger',
                    );
                  });
                }}
              >
                <CopyIcon className="w-3.5 h-3.5 mr-1.5" />
                URL kopieren
              </Button>
            </div>
            <code className="sn-tabular block break-all rounded bg-[var(--sn-bg-canvas)] px-2.5 py-2 text-xs font-semibold">
              {typeof window !== 'undefined' ? window.location.origin : ''}
            </code>
          </div>

          <div className="sn-surface-tinted sn-card-lift space-y-2 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider sn-text-muted">
                DLNA / UPnP Geräte-URL
              </span>
              <Button
                variant="secondary"
                onClick={() => {
                  const origin =
                    typeof window !== 'undefined' ? window.location.origin : '';
                  const dlnaUrl = origin
                    ? `${origin}/dlna/device.xml`
                    : '/dlna/device.xml';
                  void copyTextToClipboard(dlnaUrl).then((ok) => {
                    pushToast(
                      ok
                        ? 'DLNA-Geräte-URL kopiert'
                        : 'Kopieren fehlgeschlagen – URL bitte manuell kopieren',
                      ok ? 'success' : 'danger',
                    );
                  });
                }}
              >
                <CopyIcon className="w-3.5 h-3.5 mr-1.5" />
                URL kopieren
              </Button>
            </div>
            <code className="sn-tabular block break-all rounded bg-[var(--sn-bg-canvas)] px-2.5 py-2 text-xs font-semibold">
              {typeof window !== 'undefined'
                ? `${window.location.origin}/dlna/device.xml`
                : '/dlna/device.xml'}
            </code>
            <p className="sn-text-secondary text-[11px]">
              Hi-Fi-Receiver, Smart-TVs &amp; DLNA-Apps finden den Server im
              Heimnetz (SSDP) und können direkt unter{' '}
              <span className="font-semibold">„Nach Dateityp“</span> (FLAC, WAV,
              MP3, AAC, Opus) filtern.
            </p>
          </div>
        </div>
      </section>

      <section className="sn-surface space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold sn-text-primary">
                Subsonic App-Passwort (z. B. für Arpeggi)
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  subsonicAppPasswordQuery.data?.configured
                    ? 'sn-badge-success'
                    : 'border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] sn-text-muted'
                }`}
              >
                {subsonicAppPasswordQuery.data?.configured
                  ? 'Aktiviert'
                  : 'Nicht aktiviert'}
              </span>
            </div>
            <p className="sn-text-secondary text-xs max-w-2xl">
              Ein separates, zufälliges App-Passwort nur für iOS-/Subsonic-Apps
              wie <span className="font-semibold">Arpeggi</span>, die
              ausschließlich MD5-Token-Auth (<code>t + s</code>) unterstützen.
              Dein echtes Argon2id-Login-Passwort bleibt unberührt und kann
              jederzeit unabhängig genutzt werden.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="primary"
              disabled={isUpdatingSubsonicPassword}
              onClick={() => {
                void handleGenerateSubsonicAppPassword();
              }}
            >
              {subsonicAppPasswordQuery.data?.configured
                ? 'Neu generieren'
                : 'App-Passwort generieren'}
            </Button>
            {subsonicAppPasswordQuery.data?.configured ? (
              <Button
                variant="danger"
                disabled={isUpdatingSubsonicPassword}
                onClick={() => {
                  void handleRevokeSubsonicAppPassword();
                }}
              >
                Widerrufen
              </Button>
            ) : null}
          </div>
        </div>

        {revealedSubsonicPassword ? (
          <div className="sn-surface-tinted rounded-xl p-4 space-y-2 border border-brand/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-brand">
                Einmalige Anzeige – jetzt in Arpeggi als Passwort einfügen
              </span>
              <Button
                variant="secondary"
                onClick={() => {
                  void copyTextToClipboard(revealedSubsonicPassword).then(
                    (ok) => {
                      pushToast(
                        ok
                          ? 'Subsonic App-Passwort kopiert'
                          : 'Kopieren fehlgeschlagen – bitte manuell markieren',
                        ok ? 'success' : 'danger',
                      );
                    },
                  );
                }}
              >
                <CopyIcon className="w-3.5 h-3.5 mr-1.5" />
                Kopieren
              </Button>
            </div>
            <code className="sn-tabular block break-all rounded bg-[var(--sn-bg-canvas)] px-3 py-2 text-sm font-bold tracking-wide">
              {revealedSubsonicPassword}
            </code>
            <p className="sn-text-secondary text-[11px]">
              In Arpeggi eingeben: Server{' '}
              <span className="font-semibold">
                {typeof window !== 'undefined' ? window.location.origin : ''}
              </span>{' '}
              · Benutzername{' '}
              <span className="font-semibold">{user.username}</span> · Passwort{' '}
              <span className="font-semibold">(oben)</span>.
            </p>
          </div>
        ) : subsonicAppPasswordQuery.data?.configured ? (
          <p className="sn-text-muted text-xs">
            Erstellt am{' '}
            {subsonicAppPasswordQuery.data.createdAt
              ? new Date(
                  subsonicAppPasswordQuery.data.createdAt,
                ).toLocaleString('de-DE')
              : '–'}
            {subsonicAppPasswordQuery.data.lastUsedAt
              ? ` · Zuletzt genutzt: ${new Date(subsonicAppPasswordQuery.data.lastUsedAt).toLocaleString('de-DE')}`
              : ' · Noch nicht verwendet'}
          </p>
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <form
          onSubmit={handleCreateKey}
          className="sn-surface space-y-4 p-6"
          noValidate
        >
          <div>
            <h3 className="text-lg font-bold sn-text-primary">
              OpenSubsonic / REST API-Schlüssel erstellen
            </h3>
            <p className="sn-text-secondary mt-1 text-xs">
              Schlüssel werden per SHA-256 gehasht in SQLite gespeichert.
              Nutzbar in Amperfy, Symfonium, Feishin oder curl via{' '}
              <code className="sn-tabular">?apiKey=snr_key_...</code> oder{' '}
              <code className="sn-tabular">
                Authorization: Bearer snr_key_...
              </code>
              .
            </p>
          </div>

          <Input
            label="Geräte- oder Client-Bezeichnung"
            placeholder="Amperfy iOS / Symfonium Android"
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
            }}
          />

          {formError ? (
            <p
              role="alert"
              className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
            >
              {formError}
            </p>
          ) : null}

          <Button type="submit" variant="primary" disabled={isCreating}>
            {isCreating ? 'Wird erstellt…' : 'API-Schlüssel erstellen'}
          </Button>

          {newlyCreatedKey ? (
            <div
              role="region"
              aria-label="Neu erstellter API-Schlüssel"
              className="sn-surface-tinted space-y-2 p-4"
            >
              <p className="text-xs font-semibold sn-text-primary">
                Schlüssel für „{newlyCreatedKey.label}“ jetzt sichern – er wird
                nicht erneut angezeigt:
              </p>
              <code className="sn-tabular block break-all rounded bg-[var(--sn-bg-canvas)] p-2.5 text-xs font-semibold">
                {newlyCreatedKey.rawKey}
              </code>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  variant="secondary"
                  onClick={() => {
                    void copyTextToClipboard(newlyCreatedKey.rawKey).then(
                      (ok) => {
                        pushToast(
                          ok
                            ? 'API-Schlüssel in die Zwischenablage kopiert'
                            : 'Kopieren fehlgeschlagen – bitte Schlüssel manuell kopieren',
                          ok ? 'success' : 'danger',
                        );
                      },
                    );
                  }}
                >
                  <CopyIcon className="w-3.5 h-3.5 mr-1.5" />
                  Schlüssel kopieren
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setNewlyCreatedKey(null);
                  }}
                >
                  Schließen
                </Button>
              </div>
            </div>
          ) : null}
        </form>

        <section className="sn-surface space-y-4 p-6">
          <h3 className="text-lg font-bold sn-text-primary">
            Deine API-Schlüssel ({String(keys.length)})
          </h3>
          {keysQuery.isLoading ? (
            <Skeleton variant="row" count={3} />
          ) : keysQuery.isError ? (
            <ErrorState
              title="API-Schlüssel konnten nicht geladen werden"
              message={
                keysQuery.error instanceof Error
                  ? keysQuery.error.message
                  : undefined
              }
              onRetry={() => {
                void keysQuery.refetch();
              }}
            />
          ) : keys.length === 0 ? (
            <EmptyState
              title="Noch keine API-Schlüssel erstellt"
              description="Erstelle links einen gerätespezifischen Schlüssel für externe Musik-Apps."
            />
          ) : (
            <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
              {keys.map((k) => {
                const isRevoked = Boolean(k.revokedAt);
                return (
                  <li
                    key={k.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold sn-text-primary">
                        {k.label}{' '}
                        <span className="sn-tabular sn-text-muted text-xs">
                          ({k.keyPrefix}…)
                        </span>
                      </p>
                      <p className="sn-text-secondary text-xs">
                        {isRevoked
                          ? `Widerrufen am ${new Date(k.revokedAt ?? '').toLocaleDateString('de-DE')}`
                          : k.lastUsedAt
                            ? `Zuletzt genutzt: ${new Date(k.lastUsedAt).toLocaleString('de-DE')}`
                            : 'Noch nie genutzt'}
                      </p>
                    </div>
                    {isRevoked ? (
                      <span className="sn-text-danger text-xs font-semibold uppercase">
                        Widerrufen
                      </span>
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
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={revokeTarget !== null}
        title="API-Schlüssel widerrufen?"
        description={
          revokeTarget
            ? `Der Schlüssel „${revokeTarget.label}“ (${revokeTarget.keyPrefix}…) wird sofort deaktiviert.`
            : ''
        }
        confirmLabel="Schlüssel widerrufen"
        busy={isRevoking}
        onCancel={() => {
          setRevokeTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmRevokeKey();
        }}
      />
    </div>
  );
}

export type AdminSectionTab =
  | 'libraries'
  | 'users'
  | 'apikeys'
  | 'dlna'
  | 'webhooks'
  | 'settings'
  | 'audit';

type LibrariesSubTab = 'volumes' | 'scans' | 'analysis';

export function AdminConsoleView() {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [adminTab, setAdminTab] = useState<AdminSectionTab>('libraries');
  const [librariesSubTab, setLibrariesSubTab] =
    useState<LibrariesSubTab>('volumes');

  // Drawer & folder browser state
  const [isFolderDrawerOpen, setIsFolderDrawerOpen] = useState(false);
  const [browseRootId, setBrowseRootId] = useState<string>('media_root');
  const [browseSubpath, setBrowseSubpath] = useState('');
  const [connectingMountId, setConnectingMountId] = useState<string | null>(
    null,
  );
  const [isStartingAnalysis, setIsStartingAnalysis] = useState(false);

  // Invites generated output
  const [generatedInvite, setGeneratedInvite] = useState<{
    token: string;
    roleName: RoleName;
    expiresAt: string;
  } | null>(null);

  // Server settings form state (hydrated from SQLite via settingsQuery)
  const [transcodeFormat, setTranscodeFormat] = useState<AdminTranscodeFormat>(
    DEFAULT_ADMIN_SETTINGS_FORM.transcodeFormat,
  );
  const [transcodeBitrate, setTranscodeBitrate] =
    useState<AdminTranscodeBitrate>(
      DEFAULT_ADMIN_SETTINGS_FORM.transcodeBitrate,
    );
  const [metadataLookup, setMetadataLookup] = useState(
    DEFAULT_ADMIN_SETTINGS_FORM.metadataLookup,
  );
  const [preferEmbeddedArt, setPreferEmbeddedArt] = useState(
    DEFAULT_ADMIN_SETTINGS_FORM.preferEmbeddedArt,
  );
  const [scanWatcherEnabled, setScanWatcherEnabled] = useState(
    DEFAULT_ADMIN_SETTINGS_FORM.scanWatcherEnabled,
  );
  const [scanScheduleIntervalMinutes, setScanScheduleIntervalMinutes] =
    useState(DEFAULT_ADMIN_SETTINGS_FORM.scanScheduleIntervalMinutes);
  const [isSavingSyncSettings, setIsSavingSyncSettings] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(
    DEFAULT_ADMIN_SETTINGS_FORM.aiEnabled,
  );
  const [aiBaseUrl, setAiBaseUrl] = useState(
    DEFAULT_ADMIN_SETTINGS_FORM.aiBaseUrl,
  );
  const [aiModel, setAiModel] = useState(DEFAULT_ADMIN_SETTINGS_FORM.aiModel);
  const [aiTimeoutMs, setAiTimeoutMs] = useState(
    DEFAULT_ADMIN_SETTINGS_FORM.aiTimeoutMs,
  );
  const [isSavingDlna, setIsSavingDlna] = useState(false);
  const [isRunningEnrichment, setIsRunningEnrichment] = useState(false);
  const [isRunningLocalEnrichment, setIsRunningLocalEnrichment] =
    useState(false);

  const librariesQuery = useQuery({
    queryKey: ['admin', 'libraries'],
    queryFn: () => sonoraApi.adminListLibraries(),
  });

  const fsRootsQuery = useQuery({
    queryKey: ['admin', 'fs-roots'],
    queryFn: () => sonoraApi.adminDiscoverFsRoots(),
  });

  const browseQuery = useQuery({
    queryKey: ['admin', 'fs-browse', browseRootId, browseSubpath],
    queryFn: () => sonoraApi.adminBrowseFs(browseSubpath, browseRootId),
    enabled: isFolderDrawerOpen,
  });

  const scansQuery = useQuery({
    queryKey: ['admin', 'scans'],
    queryFn: () => sonoraApi.adminListScans(),
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const active = Object.values(query.state.data?.activeProgress ?? {});
      const anyRunning = active.some(
        (p) => p.status === 'running' || p.status === 'queued',
      );
      return anyRunning ? 1500 : 5000;
    },
  });

  const enrichmentQuery = useQuery({
    queryKey: ['admin', 'enrichment'],
    queryFn: () => sonoraApi.getEnrichmentStatus(),
    enabled: adminTab === 'libraries' && librariesSubTab === 'scans',
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const data = query.state.data;
      if (data && (data.running || data.discoveredCount > 0)) {
        return 2000;
      }
      return 10_000;
    },
  });

  const enrichmentSignature = enrichmentQuery.data
    ? `${String(enrichmentQuery.data.running)}:${String(Math.floor(enrichmentQuery.data.enrichedCount / 25))}:${String(enrichmentQuery.data.discoveredCount === 0)}`
    : '';

  useEffect(() => {
    if (!enrichmentSignature) return;
    void queryClient.invalidateQueries({ queryKey: ['catalog'] });
  }, [queryClient, enrichmentSignature]);

  const scanCatalogSyncSignature = Object.values(
    scansQuery.data?.activeProgress ?? {},
  )
    .map(
      (p) =>
        `${p.libraryId}:${p.status}:${String(Math.floor(p.filesScanned / 50))}:${String(Math.floor(p.tracksAdded / 25))}:${String(Math.floor(p.tracksUpdated / 25))}`,
    )
    .join('|');

  useEffect(() => {
    if (!scanCatalogSyncSignature) return;
    void queryClient.invalidateQueries({ queryKey: ['catalog'] });
  }, [queryClient, scanCatalogSyncSignature]);

  const analysisQuery = useQuery({
    queryKey: ['admin', 'analysis'],
    queryFn: () => sonoraApi.adminGetAnalysisStatus(),
    enabled: adminTab === 'libraries' && librariesSubTab === 'analysis',
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      return query.state.data?.status.running ? 1500 : 5000;
    },
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => sonoraApi.adminListUsers(),
    enabled: adminTab === 'users' || adminTab === 'apikeys',
  });

  const invitationsQuery = useQuery({
    queryKey: ['admin', 'invitations'],
    queryFn: () => sonoraApi.adminListInvitations(),
    enabled: adminTab === 'users',
  });

  const adminApiKeysQuery = useQuery({
    queryKey: ['admin', 'api-keys'],
    queryFn: () => sonoraApi.adminListAllApiKeys(),
    enabled: adminTab === 'apikeys',
  });

  const dlnaStatusQuery = useQuery({
    queryKey: ['admin', 'dlna'],
    queryFn: () => sonoraApi.adminGetDlnaStatus(),
    enabled: adminTab === 'dlna',
  });

  const webhooksQuery = useQuery({
    queryKey: ['admin', 'webhooks'],
    queryFn: () => sonoraApi.listWebhooks(),
    enabled: adminTab === 'webhooks',
  });

  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: () => sonoraApi.adminListSettings(),
    enabled: adminTab === 'settings' || adminTab === 'libraries',
  });

  useEffect(() => {
    const persisted = settingsQuery.data?.settings;
    if (!persisted) return;
    const hydrated = extractAdminSettingsDefaults(persisted);
    setTranscodeFormat(hydrated.transcodeFormat);
    setTranscodeBitrate(hydrated.transcodeBitrate);
    setMetadataLookup(hydrated.metadataLookup);
    setPreferEmbeddedArt(hydrated.preferEmbeddedArt);
    setScanWatcherEnabled(hydrated.scanWatcherEnabled);
    setScanScheduleIntervalMinutes(hydrated.scanScheduleIntervalMinutes);
    setAiEnabled(hydrated.aiEnabled);
    setAiBaseUrl(hydrated.aiBaseUrl);
    setAiModel(hydrated.aiModel);
    setAiTimeoutMs(hydrated.aiTimeoutMs);
  }, [settingsQuery.data?.settings]);

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit'],
    queryFn: () => sonoraApi.adminListAuditLog(),
    enabled: adminTab === 'audit',
  });

  async function handleConnectMountRoot(root: FsMountRoot) {
    setConnectingMountId(root.id);
    try {
      const libRes = await sonoraApi.adminCreateLibrary({
        name: root.label,
        rootPath: root.path,
        isEnabled: true,
        autoScan: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast(
        `„${libRes.library.name}“ (${libRes.library.rootPath}) verbunden & Hintergrund-Scan gestartet`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Musikordner konnte nicht verbunden werden',
        'danger',
      );
    } finally {
      setConnectingMountId(null);
    }
  }

  async function handleCreateLibrary(input: {
    name: string;
    rootPath: string;
    autoScan: boolean;
  }) {
    await sonoraApi.adminCreateLibrary({
      name: input.name,
      rootPath: input.rootPath,
      isEnabled: true,
      autoScan: input.autoScan,
    });
    await queryClient.invalidateQueries({ queryKey: ['admin'] });
    await queryClient.invalidateQueries({ queryKey: ['catalog'] });
    pushToast(
      input.autoScan
        ? 'Mediathek hinzugefügt & Hintergrund-Scan gestartet'
        : 'Mediathek hinzugefügt',
      'success',
    );
  }

  async function handleRenameLibrary(libraryId: string, nextName: string) {
    const cleanName = nextName.trim();
    if (!cleanName) {
      pushToast('Bitte einen gültigen Mediathek-Namen angeben', 'danger');
      return;
    }
    try {
      await sonoraApi.adminUpdateLibrary(libraryId, { name: cleanName });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'libraries'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'fs-roots'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      await queryClient.invalidateQueries({
        queryKey: ['catalog', 'libraries'],
      });
      pushToast(`Mediathek in „${cleanName}“ umbenannt`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Mediathek konnte nicht umbenannt werden',
        'danger',
      );
    }
  }

  async function handleToggleLibraryEnabled(
    libraryId: string,
    nextEnabled: boolean,
  ) {
    try {
      await sonoraApi.adminUpdateLibrary(libraryId, { isEnabled: nextEnabled });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'libraries'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'scans'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast(
        nextEnabled ? 'Mediathek aktiviert' : 'Mediathek deaktiviert',
        'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Mediathek konnte nicht aktualisiert werden',
        'danger',
      );
    }
  }

  async function handleDeleteLibrary(libraryId: string, libraryName: string) {
    try {
      await sonoraApi.adminDeleteLibrary(libraryId);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast(`Mediathek „${libraryName}“ entfernt`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Mediathek konnte nicht entfernt werden',
        'danger',
      );
    }
  }

  async function handleTriggerScan(libraryId: string, forceRescan = false) {
    try {
      await sonoraApi.adminTriggerScan(libraryId, false, forceRescan);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'scans'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'analysis'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast(
        forceRescan
          ? 'Vollständiger Metadaten- & Cover-Scan gestartet'
          : 'Mediathek-Scan gestartet',
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Mediathek-Scan fehlgeschlagen',
        'danger',
      );
    }
  }

  async function handleSaveSyncSettings(
    nextWatcherEnabled: boolean,
    nextIntervalMinutes: number,
  ) {
    setIsSavingSyncSettings(true);
    const clampedMinutes = Math.max(
      0,
      Math.min(10080, Math.round(nextIntervalMinutes)),
    );
    try {
      await Promise.all([
        sonoraApi.adminSetSetting('scan.watcher_enabled', nextWatcherEnabled),
        sonoraApi.adminSetSetting(
          'scan.schedule_interval_minutes',
          clampedMinutes,
        ),
      ]);
      setScanWatcherEnabled(nextWatcherEnabled);
      setScanScheduleIntervalMinutes(clampedMinutes);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'scans'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast('Auto-Sync & Ordner-Überwachung aktualisiert', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Auto-Sync-Einstellungen konnten nicht gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingSyncSettings(false);
    }
  }

  async function handleStartAnalysis() {
    setIsStartingAnalysis(true);
    try {
      await sonoraApi.adminStartAnalysis({ waitForCompletion: false });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'analysis'] });
      pushToast('Hintergrund-Audioanalyse gestartet', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Audioanalyse konnte nicht gestartet werden',
        'danger',
      );
    } finally {
      setIsStartingAnalysis(false);
    }
  }

  async function handlePauseAnalysis() {
    try {
      await sonoraApi.adminPauseAnalysis();
      await queryClient.invalidateQueries({ queryKey: ['admin', 'analysis'] });
      pushToast('Hintergrund-Audioanalyse pausiert', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Audioanalyse konnte nicht pausiert werden',
        'danger',
      );
    }
  }

  async function handleCreateUser(input: {
    username: string;
    password: string;
    roleName: RoleName;
  }) {
    const created = await sonoraApi.adminCreateUser(input);
    await queryClient.invalidateQueries({ queryKey: ['admin'] });
    pushToast(`Benutzer „${created.user.username}“ erstellt`, 'success');
  }

  async function handleToggleUserActive(
    userId: string,
    username: string,
    nextActive: boolean,
  ) {
    try {
      await sonoraApi.adminUpdateUser(userId, { isActive: nextActive });
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      pushToast(
        nextActive
          ? `Benutzer „${username}“ aktiviert`
          : `Benutzer „${username}“ gesperrt`,
        'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Benutzerstatus konnte nicht aktualisiert werden',
        'danger',
      );
    }
  }

  async function handleUpdateUserLibraries(
    userId: string,
    username: string,
    body: UpdateUserLibraryAccessRequest,
  ) {
    try {
      await sonoraApi.adminUpdateUserLibraries(userId, body);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] }),
        queryClient.invalidateQueries({ queryKey: ['catalog'] }),
      ]);
      pushToast(
        body.mode === 'all'
          ? `Mediathek-Zugriff für „${username}“ auf alle Mediatheken gesetzt`
          : `Mediathek-Auswahl für „${username}“ gespeichert (${String(body.libraryIds?.length ?? 0)})`,
        'success',
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Mediathek-Zugriff konnte nicht aktualisiert werden';
      pushToast(msg, 'danger');
      throw err;
    }
  }

  async function handleCreateInvite(roleName: RoleName) {
    try {
      const res = await sonoraApi.adminCreateInvitation({
        roleName,
        expiresInHours: 72,
      });
      setGeneratedInvite({
        token: res.invitationToken,
        roleName: res.invitation.roleName,
        expiresAt: res.invitation.expiresAt,
      });
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'invitations'],
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast('Einmal-Einladungscode erstellt', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Einladung konnte nicht erstellt werden',
        'danger',
      );
    }
  }

  async function handleAdminRevokeApiKey(id: string, keyLabel: string) {
    try {
      await sonoraApi.adminRevokeApiKey(id);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'api-keys'] });
      await queryClient.invalidateQueries({
        queryKey: ['account', 'api-keys'],
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast(`API-Schlüssel „${keyLabel}“ widerrufen`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'API-Schlüssel konnte nicht widerrufen werden',
        'danger',
      );
    }
  }

  async function handleSaveCoreSettings() {
    await Promise.all([
      sonoraApi.adminSetSetting('transcode.default_format', transcodeFormat),
      sonoraApi.adminSetSetting(
        'transcode.default_bitrate_kbps',
        transcodeBitrate,
      ),
      sonoraApi.adminSetSetting('metadata.lookup_enabled', metadataLookup),
      sonoraApi.adminSetSetting(
        'metadata.prefer_embedded_art',
        preferEmbeddedArt,
      ),
    ]);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
    await queryClient.invalidateQueries({ queryKey: ['admin', 'enrichment'] });
    await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    pushToast('Servereinstellungen gespeichert', 'success');
  }

  async function runEnrichmentAction(params: {
    localOnly: boolean;
    setBusy: (busy: boolean) => void;
    errorFallback: string;
  }) {
    params.setBusy(true);
    try {
      const res = await sonoraApi.adminRunEnrichment({
        missingCoversOnly: !params.localOnly,
        localOnly: params.localOnly,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'enrichment'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] }),
        queryClient.invalidateQueries({ queryKey: ['catalog'] }),
      ]);
      if (params.localOnly) {
        pushToast(
          res.requeuedCount > 0
            ? `Lokale Metadaten für ${String(res.requeuedCount)} Titel werden neu eingelesen (Tags, eingebettete Cover & Sidecars)`
            : 'Lokale Metadaten-Prüfung im Hintergrund gestartet',
          'success',
        );
      } else {
        pushToast(
          res.requeuedCount > 0
            ? `${String(res.requeuedCount)} Titel ohne Cover zur Suche eingereiht`
            : 'Cover- & Metadaten-Prüfung im Hintergrund gestartet',
          'success',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : params.errorFallback,
        'danger',
      );
    } finally {
      params.setBusy(false);
    }
  }

  async function handleRunMissingCoverEnrichment() {
    await runEnrichmentAction({
      localOnly: false,
      setBusy: setIsRunningEnrichment,
      errorFallback: 'Cover-Nachladung konnte nicht gestartet werden',
    });
  }

  async function handleRunLocalMetadataEnrichment() {
    await runEnrichmentAction({
      localOnly: true,
      setBusy: setIsRunningLocalEnrichment,
      errorFallback: 'Lokale Metadaten konnten nicht eingelesen werden',
    });
  }

  async function handleSaveAiSettings() {
    await Promise.all([
      sonoraApi.adminSetSetting('ai.enabled', aiEnabled),
      sonoraApi.adminSetSetting('ai.base_url', aiBaseUrl.trim()),
      sonoraApi.adminSetSetting('ai.model', aiModel.trim()),
      sonoraApi.adminSetSetting(
        'ai.timeout_ms',
        Math.max(500, Math.min(120000, aiTimeoutMs)),
      ),
    ]);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
    await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    await queryClient.invalidateQueries({
      queryKey: ['ai-playlists', 'status'],
    });
    pushToast(
      `Lokale LLM-Einstellungen gespeichert (${aiEnabled ? 'Aktiviert' : 'Deaktiviert'})`,
      'success',
    );
  }

  async function handleSaveCustomSetting(key: string, value: unknown) {
    await sonoraApi.adminSetSetting(key, value);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
    await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    pushToast(`Einstellung „${key}“ aktualisiert`, 'success');
  }

  async function handleSaveDlnaSettings(input: UpdateDlnaSettingsRequest) {
    setIsSavingDlna(true);
    try {
      await sonoraApi.adminUpdateDlnaSettings(input);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'dlna'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast('DLNA / UPnP-Einstellungen gespeichert', 'success');
    } finally {
      setIsSavingDlna(false);
    }
  }

  async function handleCreateWebhook(input: CreateWebhookRequest) {
    await sonoraApi.createWebhook(input);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'webhooks'] });
    await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    pushToast(`Webhook „${input.name}“ erstellt`, 'success');
  }

  async function handleToggleWebhookEnabled(id: string, isEnabled: boolean) {
    try {
      await sonoraApi.updateWebhook(id, { isEnabled });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'webhooks'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast(isEnabled ? 'Webhook aktiviert' : 'Webhook pausiert', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Webhook-Status konnte nicht aktualisiert werden',
        'danger',
      );
    }
  }

  async function handleDeleteWebhook(id: string) {
    try {
      await sonoraApi.deleteWebhook(id);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'webhooks'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast('Webhook gelöscht', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Webhook konnte nicht gelöscht werden',
        'danger',
      );
    }
  }

  const libraries = librariesQuery.data?.libraries ?? [];
  const fsRoots = fsRootsQuery.data?.roots ?? [];
  const syncStatus = scansQuery.data?.syncStatus ?? null;
  const scanRuns = scansQuery.data?.scanRuns ?? [];
  const activeProgress = scansQuery.data?.activeProgress ?? {};
  const users = usersQuery.data?.users ?? [];
  const invitations = invitationsQuery.data?.invitations ?? [];
  const allApiKeys = adminApiKeysQuery.data?.apiKeys ?? [];
  const webhooks = webhooksQuery.data?.webhooks ?? [];
  const settings = settingsQuery.data?.settings ?? [];
  const auditLog = auditQuery.data?.auditLog ?? [];

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-title-lg">Admin Studio</h1>
          <p className="sn-text-secondary text-xs mt-0.5">
            Verwalte gemountete Volumes, Mediathek-Ordner, Auto-Sync, DLNA,
            Webhooks, Benutzer und Systemvorgaben.
          </p>
        </div>

        <Tabs
          ariaLabel="Bereiche des Admin Studio"
          activeId={adminTab}
          onChange={(id) => {
            setAdminTab(id as AdminSectionTab);
          }}
          items={[
            {
              id: 'libraries',
              label: 'Mediatheken',
              badge: String(libraries.length),
            },
            {
              id: 'users',
              label: 'Benutzer & Einladungen',
              badge: usersQuery.data ? String(users.length) : undefined,
            },
            {
              id: 'apikeys',
              label: 'API-Schlüssel',
              badge: adminApiKeysQuery.data
                ? String(allApiKeys.length)
                : undefined,
            },
            {
              id: 'dlna',
              label: 'DLNA / UPnP',
              badge: dlnaStatusQuery.data?.enabled ? 'Aktiv' : undefined,
            },
            {
              id: 'webhooks',
              label: 'Webhooks',
              badge: webhooksQuery.data ? String(webhooks.length) : undefined,
            },
            {
              id: 'settings',
              label: 'Einstellungen',
              badge: settingsQuery.data ? String(settings.length) : undefined,
            },
            {
              id: 'audit',
              label: 'Audit-Log',
              badge: auditQuery.data ? String(auditLog.length) : undefined,
            },
          ]}
        />
      </div>

      <TabPanelTransition activeKey={adminTab}>
        {adminTab === 'libraries' ? (
          <div className="space-y-5">
            <Tabs
              ariaLabel="Unterbereiche der Mediathek-Verwaltung"
              activeId={librariesSubTab}
              onChange={(id) => {
                setLibrariesSubTab(id as LibrariesSubTab);
              }}
              items={[
                {
                  id: 'volumes',
                  label: 'Volumes & Ordner',
                  badge: String(libraries.length),
                },
                {
                  id: 'scans',
                  label: 'Scanner & Verlauf',
                  badge: String(scanRuns.length),
                },
                {
                  id: 'analysis',
                  label: 'Audioanalyse',
                  badge: analysisQuery.data?.status.running
                    ? 'Aktiv'
                    : undefined,
                },
              ]}
            />

            <TabPanelTransition activeKey={librariesSubTab}>
              {librariesSubTab === 'volumes' ? (
                <VolumesAndLibrariesSection
                  fsRoots={fsRoots}
                  isLoadingRoots={fsRootsQuery.isLoading}
                  isFetchingRoots={fsRootsQuery.isFetching}
                  isErrorRoots={fsRootsQuery.isError}
                  rootsErrorMessage={
                    fsRootsQuery.error instanceof Error
                      ? fsRootsQuery.error.message
                      : undefined
                  }
                  onRefetchRoots={() => {
                    void fsRootsQuery.refetch();
                  }}
                  libraries={libraries}
                  isLoadingLibraries={librariesQuery.isLoading}
                  isErrorLibraries={librariesQuery.isError}
                  librariesErrorMessage={
                    librariesQuery.error instanceof Error
                      ? librariesQuery.error.message
                      : undefined
                  }
                  onRefetchLibraries={() => {
                    void librariesQuery.refetch();
                  }}
                  activeProgress={activeProgress}
                  connectingMountId={connectingMountId}
                  onConnectMountRoot={handleConnectMountRoot}
                  onCreateLibrary={handleCreateLibrary}
                  onRenameLibrary={handleRenameLibrary}
                  onToggleLibraryEnabled={handleToggleLibraryEnabled}
                  onDeleteLibrary={handleDeleteLibrary}
                  onTriggerScan={handleTriggerScan}
                  isRunningLocalEnrichment={isRunningLocalEnrichment}
                  onRunLocalMetadataEnrichment={
                    handleRunLocalMetadataEnrichment
                  }
                  browseRootId={browseRootId}
                  browseSubpath={browseSubpath}
                  browseData={browseQuery.data}
                  isLoadingBrowse={browseQuery.isLoading}
                  onChangeBrowseRoot={setBrowseRootId}
                  onChangeBrowseSubpath={setBrowseSubpath}
                  isDrawerOpen={isFolderDrawerOpen}
                  onSetDrawerOpen={setIsFolderDrawerOpen}
                />
              ) : librariesSubTab === 'scans' ? (
                <ScanRunsSection
                  scanRuns={scanRuns}
                  syncStatus={syncStatus}
                  enrichmentStatus={enrichmentQuery.data}
                  scanWatcherEnabled={scanWatcherEnabled}
                  scanScheduleIntervalMinutes={scanScheduleIntervalMinutes}
                  isSavingSyncSettings={isSavingSyncSettings}
                  isRunningEnrichment={isRunningEnrichment}
                  isRunningLocalEnrichment={isRunningLocalEnrichment}
                  isLoading={scansQuery.isLoading}
                  isError={scansQuery.isError}
                  errorMessage={
                    scansQuery.error instanceof Error
                      ? scansQuery.error.message
                      : undefined
                  }
                  onRetry={() => {
                    void scansQuery.refetch();
                  }}
                  onChangeWatcherEnabled={setScanWatcherEnabled}
                  onChangeScheduleInterval={setScanScheduleIntervalMinutes}
                  onSaveSyncSettings={handleSaveSyncSettings}
                  onRunMissingCoverEnrichment={handleRunMissingCoverEnrichment}
                  onRunLocalMetadataEnrichment={
                    handleRunLocalMetadataEnrichment
                  }
                />
              ) : (
                <AudioAnalysisSection
                  status={analysisQuery.data?.status}
                  isLoading={analysisQuery.isLoading}
                  isError={analysisQuery.isError}
                  errorMessage={
                    analysisQuery.error instanceof Error
                      ? analysisQuery.error.message
                      : undefined
                  }
                  isStarting={isStartingAnalysis}
                  onRetry={() => {
                    void analysisQuery.refetch();
                  }}
                  onStart={handleStartAnalysis}
                  onPause={handlePauseAnalysis}
                />
              )}
            </TabPanelTransition>
            <LibraryInspectorSection />
          </div>
        ) : adminTab === 'users' ? (
          <UsersAndInvitesSection
            users={users}
            libraries={libraries}
            invitations={invitations}
            isLoadingUsers={usersQuery.isLoading}
            isErrorUsers={usersQuery.isError}
            usersErrorMessage={
              usersQuery.error instanceof Error
                ? usersQuery.error.message
                : undefined
            }
            onRetryUsers={() => {
              void usersQuery.refetch();
            }}
            generatedInvite={generatedInvite}
            onCreateUser={handleCreateUser}
            onToggleUserActive={handleToggleUserActive}
            onUpdateUserLibraries={handleUpdateUserLibraries}
            onCreateInvite={handleCreateInvite}
          />
        ) : adminTab === 'apikeys' ? (
          <AdminApiKeysSection
            apiKeys={allApiKeys}
            users={users}
            isLoading={adminApiKeysQuery.isLoading}
            isError={adminApiKeysQuery.isError}
            errorMessage={
              adminApiKeysQuery.error instanceof Error
                ? adminApiKeysQuery.error.message
                : undefined
            }
            onRetry={() => {
              void adminApiKeysQuery.refetch();
            }}
            onRevokeKey={handleAdminRevokeApiKey}
          />
        ) : adminTab === 'dlna' ? (
          <DlnaSection
            status={dlnaStatusQuery.data}
            isLoading={dlnaStatusQuery.isLoading}
            isError={dlnaStatusQuery.isError}
            errorMessage={
              dlnaStatusQuery.error instanceof Error
                ? dlnaStatusQuery.error.message
                : undefined
            }
            isSaving={isSavingDlna}
            onRetry={() => {
              void dlnaStatusQuery.refetch();
            }}
            onSave={handleSaveDlnaSettings}
          />
        ) : adminTab === 'webhooks' ? (
          <WebhooksSection
            webhooks={webhooks}
            isLoading={webhooksQuery.isLoading}
            isError={webhooksQuery.isError}
            errorMessage={
              webhooksQuery.error instanceof Error
                ? webhooksQuery.error.message
                : undefined
            }
            onRetry={() => {
              void webhooksQuery.refetch();
            }}
            onCreate={handleCreateWebhook}
            onToggleEnabled={handleToggleWebhookEnabled}
            onDelete={handleDeleteWebhook}
          />
        ) : adminTab === 'settings' ? (
          <ServerSettingsSection
            settings={settings}
            isLoading={settingsQuery.isLoading}
            isError={settingsQuery.isError}
            errorMessage={
              settingsQuery.error instanceof Error
                ? settingsQuery.error.message
                : undefined
            }
            onRetry={() => {
              void settingsQuery.refetch();
            }}
            transcodeFormat={transcodeFormat}
            transcodeBitrate={transcodeBitrate}
            metadataLookup={metadataLookup}
            preferEmbeddedArt={preferEmbeddedArt}
            onChangeTranscodeFormat={setTranscodeFormat}
            onChangeTranscodeBitrate={setTranscodeBitrate}
            onChangePreferEmbeddedArt={setPreferEmbeddedArt}
            onChangeMetadataLookup={setMetadataLookup}
            onSaveCoreSettings={handleSaveCoreSettings}
            aiEnabled={aiEnabled}
            aiBaseUrl={aiBaseUrl}
            aiModel={aiModel}
            aiTimeoutMs={aiTimeoutMs}
            onChangeAiEnabled={setAiEnabled}
            onChangeAiBaseUrl={setAiBaseUrl}
            onChangeAiModel={setAiModel}
            onChangeAiTimeoutMs={setAiTimeoutMs}
            onSaveAiSettings={handleSaveAiSettings}
            isRunningEnrichment={isRunningEnrichment}
            isRunningLocalEnrichment={isRunningLocalEnrichment}
            onRunMissingCoverEnrichment={handleRunMissingCoverEnrichment}
            onRunLocalMetadataEnrichment={handleRunLocalMetadataEnrichment}
            onSaveCustomSetting={handleSaveCustomSetting}
          />
        ) : (
          <AuditLogSection
            auditLog={auditLog}
            isLoading={auditQuery.isLoading}
            isError={auditQuery.isError}
            errorMessage={
              auditQuery.error instanceof Error
                ? auditQuery.error.message
                : undefined
            }
            onRetry={() => {
              void auditQuery.refetch();
            }}
          />
        )}
      </TabPanelTransition>
    </div>
  );
}
