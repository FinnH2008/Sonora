import type { RoleName } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { type FsMountRoot, type PublicUserDto, sonoraApi } from '../client.js';
import { Button, Input, Tabs, useToast } from '../design-system/components.js';
import {
  type AdminTranscodeBitrate,
  type AdminTranscodeFormat,
  DEFAULT_ADMIN_SETTINGS_FORM,
  extractAdminSettingsDefaults,
} from '../utils/adminSettings.js';
import { copyTextToClipboard } from '../utils/clipboard.js';
import { evaluatePasswordStrength } from './AuthSetupView.js';

export function ApiKeysAccountView({ user }: { user: PublicUserDto }) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{
    rawKey: string;
    label: string;
  } | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const keysQuery = useQuery({
    queryKey: ['account', 'api-keys'],
    queryFn: () => sonoraApi.listApiKeys(),
  });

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

  async function handleRevokeKey(id: string, keyLabel: string) {
    try {
      await sonoraApi.revokeApiKey(id);
      await queryClient.invalidateQueries({
        queryKey: ['account', 'api-keys'],
      });
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'api-keys'],
      });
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

  const keys = keysQuery.data?.apiKeys ?? [];

  return (
    <div className="space-y-6">
      <section className="sn-surface flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
            Angemeldetes Studio-Profil
          </p>
          <h2 className="mt-1 text-2xl font-bold">{user.username}</h2>
          <p className="sn-text-secondary text-xs">
            Rolle:{' '}
            <span className="font-semibold uppercase">
              {user.roleName === 'admin' ? 'Administrator' : 'Mitglied'}
            </span>{' '}
            · Mitglied seit{' '}
            {new Date(user.createdAt).toLocaleDateString('de-DE')}
          </p>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <form
          onSubmit={handleCreateKey}
          className="sn-surface space-y-4 p-6"
          noValidate
        >
          <div>
            <h3 className="text-lg font-bold">
              OpenSubsonic / REST API-Schlüssel erstellen
            </h3>
            <p className="sn-text-secondary mt-1 text-xs">
              Schlüssel werden per SHA-256 gehasht in SQLite gespeichert (ADR
              0003). Nutzbar in Amperfy, Symfonium, Feishin oder curl via{' '}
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
              <p className="text-xs font-semibold">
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
          <h3 className="text-lg font-bold">
            Deine API-Schlüssel ({String(keys.length)})
          </h3>
          {keys.length === 0 ? (
            <p className="sn-text-secondary text-sm">
              Noch keine API-Schlüssel erstellt.
            </p>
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
                      <p className="text-sm font-semibold">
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
                          void handleRevokeKey(k.id, k.label);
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
    </div>
  );
}

export type AdminSectionTab =
  'libraries' | 'users' | 'apikeys' | 'settings' | 'audit';

export function AdminConsoleView() {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [adminTab, setAdminTab] = useState<AdminSectionTab>('libraries');

  // Library & folder browser state
  const [libName, setLibName] = useState('');
  const [libPath, setLibPath] = useState('');
  const [libFormError, setLibFormError] = useState<string | null>(null);
  const [createAutoScan, setCreateAutoScan] = useState(true);
  const [connectingMountId, setConnectingMountId] = useState<string | null>(
    null,
  );
  const [showFolderBrowser, setShowFolderBrowser] = useState(false);
  const [browseRootId, setBrowseRootId] = useState<string>('media_root');
  const [browseSubpath, setBrowseSubpath] = useState('');
  const [editingLibId, setEditingLibId] = useState<string | null>(null);
  const [editingLibName, setEditingLibName] = useState('');
  const [confirmDeleteLibId, setConfirmDeleteLibId] = useState<string | null>(
    null,
  );
  const [expandedScanRunId, setExpandedScanRunId] = useState<string | null>(
    null,
  );

  // User & invite form state
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<RoleName>('user');
  const [userFormError, setUserFormError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<RoleName>('user');
  const [generatedInvite, setGeneratedInvite] = useState<{
    token: string;
    roleName: RoleName;
    expiresAt: string;
  } | null>(null);

  // API keys per user filter
  const [apiKeyUserFilter, setApiKeyUserFilter] = useState<string>('all');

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
  const [customSettingKey, setCustomSettingKey] = useState('');
  const [customSettingValue, setCustomSettingValue] = useState('');
  const [settingFormError, setSettingFormError] = useState<string | null>(null);

  // Audit log filter
  const [auditSearch, setAuditSearch] = useState('');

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
    enabled: showFolderBrowser,
  });

  const scansQuery = useQuery({
    queryKey: ['admin', 'scans'],
    queryFn: () => sonoraApi.adminListScans(),
    refetchInterval: (query) => (query.state.status === 'error' ? false : 4000),
  });

  const analysisQuery = useQuery({
    queryKey: ['admin', 'analysis'],
    queryFn: () => sonoraApi.adminGetAnalysisStatus(),
    refetchInterval: (query) => (query.state.status === 'error' ? false : 4000),
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => sonoraApi.adminListUsers(),
  });

  const invitationsQuery = useQuery({
    queryKey: ['admin', 'invitations'],
    queryFn: () => sonoraApi.adminListInvitations(),
  });

  const adminApiKeysQuery = useQuery({
    queryKey: ['admin', 'api-keys'],
    queryFn: () => sonoraApi.adminListAllApiKeys(),
  });

  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: () => sonoraApi.adminListSettings(),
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
  });

  const newUserPasswordStrength = useMemo(
    () => evaluatePasswordStrength(newPassword),
    [newPassword],
  );

  async function handleConnectMountRoot(root: FsMountRoot) {
    setConnectingMountId(root.id);
    try {
      const libRes = await sonoraApi.adminCreateLibrary({
        name: root.label,
        rootPath: root.path,
        isEnabled: true,
      });
      const scanRes = await sonoraApi.adminTriggerScan(libRes.library.id, true);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      const added = scanRes.scanRun?.tracksAdded ?? 0;
      const scanned = scanRes.scanRun?.filesScanned ?? 0;
      pushToast(
        scanned > 0
          ? `„${libRes.library.name}“ gescannt (${scanned} Dateien geprüft, +${added} neu)`
          : `„${libRes.library.name}“ verbunden (${libRes.library.rootPath})`,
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

  async function handleRenameLibrary(libraryId: string) {
    const cleanName = editingLibName.trim();
    if (!cleanName) {
      pushToast('Bitte einen gültigen Mediathek-Namen angeben', 'danger');
      return;
    }
    try {
      await sonoraApi.adminUpdateLibrary(libraryId, { name: cleanName });
      setEditingLibId(null);
      setEditingLibName('');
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

  async function handleDeleteLibrary(libraryId: string, libraryName: string) {
    try {
      await sonoraApi.adminDeleteLibrary(libraryId);
      setConfirmDeleteLibId(null);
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

  async function handleCreateLibrary(e: FormEvent) {
    e.preventDefault();
    setLibFormError(null);
    if (!libName.trim() || !libPath.trim()) {
      setLibFormError(
        'Sowohl Anzeigename als auch Ordnerpfad sind erforderlich.',
      );
      pushToast('Name und Ordnerpfad sind erforderlich', 'danger');
      return;
    }
    try {
      await sonoraApi.adminCreateLibrary({
        name: libName.trim(),
        rootPath: libPath.trim(),
        isEnabled: true,
        autoScan: createAutoScan,
      });
      setLibName('');
      setLibPath('');
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast(
        createAutoScan
          ? 'Mediathek hinzugefügt & Hintergrund-Scan gestartet'
          : 'Mediathek hinzugefügt',
        'success',
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Mediathek konnte nicht erstellt werden';
      setLibFormError(message);
      pushToast(message, 'danger');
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

  async function handleTriggerScan(libraryId: string) {
    try {
      await sonoraApi.adminTriggerScan(libraryId, true);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'scans'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'analysis'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast('Inkrementeller Mediathek-Scan abgeschlossen', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Mediathek-Scan fehlgeschlagen',
        'danger',
      );
    }
  }

  async function handleStartAnalysis() {
    try {
      const res = await sonoraApi.adminStartAnalysis({
        waitForCompletion: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'analysis'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast(
        `Audioanalyse bereit (${String(res.status.analyzedTracks)} / ${String(res.status.totalTracks)} Titel analysiert)`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Audioanalyse konnte nicht gestartet werden',
        'danger',
      );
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

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setUserFormError(null);
    if (newUsername.trim().length < 3 || newPassword.length < 8) {
      const msg =
        'Benutzername (mindestens 3 Zeichen) und Passwort (mindestens 8 Zeichen) sind erforderlich.';
      setUserFormError(msg);
      pushToast(msg, 'danger');
      return;
    }
    try {
      const created = await sonoraApi.adminCreateUser({
        username: newUsername.trim(),
        password: newPassword,
        roleName: newRole,
      });
      setNewUsername('');
      setNewPassword('');
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      pushToast(`Benutzer „${created.user.username}“ erstellt`, 'success');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Benutzer konnte nicht erstellt werden';
      setUserFormError(message);
      pushToast(message, 'danger');
    }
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

  async function handleCreateInvite() {
    try {
      const res = await sonoraApi.adminCreateInvitation({
        roleName: inviteRole,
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

  async function handleSaveCoreSettings(e: FormEvent) {
    e.preventDefault();
    setSettingFormError(null);
    try {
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
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast('Servereinstellungen gespeichert', 'success');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Servereinstellungen konnten nicht gespeichert werden';
      setSettingFormError(message);
      pushToast(message, 'danger');
    }
  }

  async function handleSaveAiSettings(e: FormEvent) {
    e.preventDefault();
    setSettingFormError(null);
    if (!aiBaseUrl.trim() || !aiModel.trim()) {
      const msg = 'Lokale LLM-Endpunkt-URL und Modellname sind erforderlich.';
      setSettingFormError(msg);
      pushToast(msg, 'danger');
      return;
    }
    try {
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
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'KI-Einstellungen konnten nicht gespeichert werden';
      setSettingFormError(message);
      pushToast(message, 'danger');
    }
  }

  async function handleSaveCustomSetting(e: FormEvent) {
    e.preventDefault();
    setSettingFormError(null);
    const key = customSettingKey.trim();
    if (!key) {
      setSettingFormError('Ein Einstellungs-Schlüssel ist erforderlich.');
      return;
    }
    if (key === 'setup.locked') {
      setSettingFormError(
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
      await sonoraApi.adminSetSetting(key, parsedValue);
      setCustomSettingKey('');
      setCustomSettingValue('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast(`Einstellung „${key}“ aktualisiert`, 'success');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Einstellung konnte nicht aktualisiert werden';
      setSettingFormError(message);
      pushToast(message, 'danger');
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
  const settings = settingsQuery.data?.settings ?? [];
  const auditLog = auditQuery.data?.auditLog ?? [];

  const filteredApiKeys =
    apiKeyUserFilter === 'all'
      ? allApiKeys
      : allApiKeys.filter((k) => k.username === apiKeyUserFilter);

  const filteredAuditLog = auditSearch.trim()
    ? auditLog.filter((entry) => {
        const q = auditSearch.trim().toLowerCase();
        return (
          entry.action.toLowerCase().includes(q) ||
          (entry.targetType ?? '').toLowerCase().includes(q) ||
          (entry.ipAddress ?? '').toLowerCase().includes(q)
        );
      })
    : auditLog;

  const browseData = browseQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Serververwaltung</h2>
          <p className="sn-text-secondary text-xs">
            Verwalte gemountete Volumes, Mediathek-Ordner, Auto-Sync-Scanner,
            Benutzer, API-Schlüssel, Servereinstellungen und Audit-Logs
          </p>
        </div>

        <Tabs
          ariaLabel="Bereiche der Serververwaltung"
          activeId={adminTab}
          onChange={(id) => {
            setAdminTab(id as AdminSectionTab);
          }}
          items={[
            {
              id: 'libraries',
              label: 'Mediatheken & Scanner',
              badge: String(libraries.length),
            },
            {
              id: 'users',
              label: 'Benutzer & Einladungen',
              badge: String(users.length),
            },
            {
              id: 'apikeys',
              label: 'API-Schlüssel',
              badge: String(allApiKeys.length),
            },
            {
              id: 'settings',
              label: 'Servereinstellungen',
              badge: String(settings.length),
            },
            {
              id: 'audit',
              label: 'Sicherheits-Audit-Log',
              badge: String(auditLog.length),
            },
          ]}
        />
      </div>

      {adminTab === 'libraries' ? (
        <div className="space-y-6">
          <section className="sn-surface-tinted space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-bold">
                  Erkannte Volumes &amp; Mount-Punkte ({String(fsRoots.length)})
                </h3>
                <p className="sn-text-secondary text-xs max-w-2xl">
                  Automatisch geprüfte Pfade aus{' '}
                  <code className="font-mono">MEDIA_ROOT</code>,{' '}
                  <code className="font-mono">EXTRA_MEDIA_ROOTS</code>,{' '}
                  <code className="font-mono">/media</code> und{' '}
                  <code className="font-mono">/mnt</code>. Mounte Musikordner in
                  Docker bevorzugt mit <code className="font-mono">:ro</code>{' '}
                  (Read-Only).
                </p>
              </div>
              <Button
                variant="secondary"
                onClick={() => {
                  void fsRootsQuery.refetch();
                }}
              >
                {fsRootsQuery.isFetching ? 'Prüfe…' : 'Volumes neu prüfen'}
              </Button>
            </div>

            {fsRoots.length === 0 ? (
              <p className="sn-text-secondary text-xs">
                {fsRootsQuery.isLoading
                  ? 'Suche nach gemounteten Volumes…'
                  : 'Keine zusätzlichen Mount-Kandidaten gefunden. Prüfe MEDIA_ROOT oder EXTRA_MEDIA_ROOTS.'}
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {fsRoots.map((root) => {
                  const isConnected = Boolean(root.alreadyRegisteredLibraryId);
                  const isBusy = connectingMountId === root.id;
                  const sourceLabel =
                    root.source === 'media_root'
                      ? 'Haupt-Volume'
                      : root.source === 'extra_media_root'
                        ? 'Zusatz-Mount'
                        : 'System-Mount';
                  return (
                    <div
                      key={root.id}
                      className="sn-surface flex flex-col justify-between gap-3 p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold">
                            {root.label}
                          </span>
                          <span className="sn-chip">{sourceLabel}</span>
                        </div>
                        <p className="sn-text-muted sn-tabular text-xs break-all">
                          {root.path}
                        </p>
                        {!root.exists ? (
                          <p className="sn-text-danger text-xs">
                            Pfad existiert im Container nicht — prüfe dein
                            Docker Volume-Mapping (z. B.{' '}
                            <code>-v /dein/pfad:{root.path}:ro</code>).
                          </p>
                        ) : !root.readable ? (
                          <p className="sn-text-danger text-xs">
                            Kein Lesezugriff ({root.errorCode ?? 'EACCES'}) —
                            prüfe <code className="font-mono">PUID</code>/
                            <code className="font-mono">PGID</code> oder
                            Dateirechte auf dem Host.
                          </p>
                        ) : (
                          <p className="sn-text-secondary sn-tabular text-xs">
                            Lesbar ·{' '}
                            <strong className="sn-text-primary">
                              {String(root.audioFileCount)}
                            </strong>{' '}
                            Audiodateien erkannt
                            {root.directAudioFileCount > 0
                              ? ` (${String(root.directAudioFileCount)} direkt hier)`
                              : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {root.exists && root.readable ? (
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setBrowseRootId(root.id);
                              setBrowseSubpath('');
                              setShowFolderBrowser(true);
                            }}
                          >
                            Ordner öffnen
                          </Button>
                        ) : (
                          <span />
                        )}

                        {isConnected ? (
                          <span className="sn-text-success text-xs font-semibold">
                            ✓ Bereits als Mediathek verbunden
                          </span>
                        ) : (
                          <Button
                            variant="primary"
                            disabled={!root.exists || !root.readable || isBusy}
                            onClick={() => {
                              void handleConnectMountRoot(root);
                            }}
                          >
                            {isBusy
                              ? 'Verbinde & scanne…'
                              : 'Verbinden & Scannen'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="space-y-4">
              <form
                onSubmit={handleCreateLibrary}
                className="sn-surface space-y-4 p-5"
                noValidate
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold">
                    Mediathek-Ordner registrieren
                  </h3>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setShowFolderBrowser((prev) => !prev);
                    }}
                  >
                    {showFolderBrowser
                      ? 'Ordnerbrowser ausblenden'
                      : 'Server-Ordner durchsuchen'}
                  </Button>
                </div>

                {showFolderBrowser ? (
                  <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3.5 text-xs space-y-3">
                    {fsRoots.some((r) => r.exists && r.readable) ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="sn-text-muted text-[11px] uppercase mr-1">
                          Basis-Volume:
                        </span>
                        {fsRoots
                          .filter((r) => r.exists && r.readable)
                          .map((r) => (
                            <Button
                              key={r.id}
                              variant={
                                browseRootId === r.id ? 'primary' : 'secondary'
                              }
                              onClick={() => {
                                setBrowseRootId(r.id);
                                setBrowseSubpath('');
                              }}
                            >
                              {r.label}
                            </Button>
                          ))}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                      <div className="min-w-0">
                        <p className="sn-text-muted text-[11px] uppercase">
                          Aktuelles Verzeichnis
                        </p>
                        <p className="sn-tabular truncate font-semibold">
                          {browseData?.currentPath ?? 'Wird geladen…'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {browseData?.parentRelativePath !== null &&
                        browseData?.parentRelativePath !== undefined ? (
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setBrowseSubpath(
                                browseData.parentRelativePath ?? '',
                              );
                            }}
                          >
                            Nach oben
                          </Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (browseData) {
                              setLibPath(browseData.currentPath);
                              if (!libName.trim()) {
                                setLibName(
                                  browseData.relativePath
                                    ? (browseData.relativePath
                                        .split('/')
                                        .pop() ?? 'Mediathek')
                                    : 'Hauptmediathek',
                                );
                              }
                            }
                          }}
                        >
                          Aktuellen übernehmen
                        </Button>
                      </div>
                    </div>

                    {browseData && browseData.directories.length > 0 ? (
                      <ul className="max-h-44 divide-y divide-[var(--sn-border-subtle)] overflow-y-auto border-t border-[var(--sn-border-subtle)] pt-2">
                        {browseData.directories.map((dir) => (
                          <li
                            key={dir.relativePath}
                            className="flex items-center justify-between gap-2 py-1.5"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold">{dir.name}</span>
                              <span className="sn-text-muted sn-tabular ml-2 text-[11px]">
                                ({String(dir.audioFileCount)} Audiodateien)
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  setBrowseSubpath(dir.relativePath);
                                }}
                              >
                                Öffnen
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  setLibPath(dir.fullPath);
                                  setLibName(dir.name);
                                }}
                              >
                                Auswählen
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="sn-text-secondary border-t border-[var(--sn-border-subtle)] pt-2">
                        Keine Unterordner in diesem Verzeichnis (
                        {String(browseData?.audioFileCount ?? 0)} Audiodateien).
                      </p>
                    )}
                  </div>
                ) : null}

                <Input
                  label="Anzeigename der Mediathek"
                  placeholder="Lossless FLAC Archiv"
                  value={libName}
                  onChange={(e) => {
                    setLibName(e.target.value);
                  }}
                />
                <Input
                  label="Ordnerpfad auf dem Server"
                  placeholder={browseData?.mediaRoot ?? '/music'}
                  value={libPath}
                  onChange={(e) => {
                    setLibPath(e.target.value);
                  }}
                />

                <label className="sn-surface-interactive flex cursor-pointer items-center gap-3 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={createAutoScan}
                    onChange={(e) => {
                      setCreateAutoScan(e.target.checked);
                    }}
                    className="h-4 w-4 accent-[var(--sn-accent)]"
                  />
                  <span>Direkt nach dem Verbinden im Hintergrund scannen</span>
                </label>

                {libFormError ? (
                  <p
                    role="alert"
                    className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                  >
                    {libFormError}
                  </p>
                ) : null}

                <Button type="submit" variant="secondary">
                  Mediathek-Ordner registrieren
                </Button>
              </form>

              <section className="sn-surface space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold">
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
                  <span>
                    Echtzeit-Ordnerüberwachung (Auto-Sync bei neuen Dateien)
                  </span>
                  <input
                    type="checkbox"
                    checked={scanWatcherEnabled}
                    onChange={(e) => {
                      setScanWatcherEnabled(e.target.checked);
                    }}
                    className="h-4 w-4 accent-[var(--sn-accent)]"
                  />
                </label>

                <div className="space-y-2">
                  <p className="text-xs font-semibold">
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
                          setScanScheduleIntervalMinutes(preset.minutes);
                        }}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                </div>

                {syncStatus ? (
                  <p className="sn-text-muted sn-tabular text-[11px]">
                    Überwachte Ordner:{' '}
                    {String(syncStatus.watchedDirectoryCount)} · Aktuelles
                    Intervall:{' '}
                    {syncStatus.scheduleIntervalMinutes > 0
                      ? `${String(syncStatus.scheduleIntervalMinutes)} Min.`
                      : 'Deaktiviert'}
                  </p>
                ) : null}

                <Button
                  variant="primary"
                  disabled={isSavingSyncSettings}
                  onClick={() => {
                    void handleSaveSyncSettings(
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
            </div>

            <section className="sn-surface space-y-4 p-5">
              <h3 className="text-base font-bold">
                Konfigurierte Mediatheken ({String(libraries.length)})
              </h3>
              {libraries.length === 0 ? (
                <p className="sn-text-secondary text-sm">
                  Noch keine Mediatheken registriert. Verbinde oben ein
                  erkanntes Volume oder durchsuche den Server.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                  {libraries.map((lib) => {
                    const liveSnap = activeProgress[lib.id];
                    const isEditingName = editingLibId === lib.id;
                    const isConfirmingDelete = confirmDeleteLibId === lib.id;
                    return (
                      <li key={lib.id} className="space-y-2.5 px-4 py-3.5">
                        {isEditingName ? (
                          <div className="flex flex-wrap items-end gap-2">
                            <div className="min-w-[180px] flex-1">
                              <Input
                                label="Neuer Mediathek-Name"
                                value={editingLibName}
                                onChange={(e) => {
                                  setEditingLibName(e.target.value);
                                }}
                              />
                            </div>
                            <Button
                              variant="primary"
                              onClick={() => {
                                void handleRenameLibrary(lib.id);
                              }}
                            >
                              Speichern
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setEditingLibId(null);
                                setEditingLibName('');
                              }}
                            >
                              Abbrechen
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold">
                                {lib.name}{' '}
                                {!lib.isEnabled ? (
                                  <span className="sn-text-muted text-xs uppercase">
                                    (Deaktiviert)
                                  </span>
                                ) : null}
                              </p>
                              <p className="sn-text-muted sn-tabular truncate text-xs">
                                {lib.rootPath}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  setEditingLibId(lib.id);
                                  setEditingLibName(lib.name);
                                }}
                              >
                                Umbenennen
                              </Button>
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  void handleToggleLibraryEnabled(
                                    lib.id,
                                    !lib.isEnabled,
                                  );
                                }}
                              >
                                {lib.isEnabled ? 'Deaktivieren' : 'Aktivieren'}
                              </Button>
                              {isConfirmingDelete ? (
                                <>
                                  <Button
                                    variant="danger"
                                    onClick={() => {
                                      void handleDeleteLibrary(
                                        lib.id,
                                        lib.name,
                                      );
                                    }}
                                  >
                                    Wirklich entfernen?
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    onClick={() => {
                                      setConfirmDeleteLibId(null);
                                    }}
                                  >
                                    Abbrechen
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  variant="ghost"
                                  onClick={() => {
                                    setConfirmDeleteLibId(lib.id);
                                  }}
                                >
                                  Entfernen
                                </Button>
                              )}
                              <Button
                                variant="primary"
                                disabled={!lib.isEnabled}
                                onClick={() => {
                                  void handleTriggerScan(lib.id);
                                }}
                              >
                                Jetzt scannen
                              </Button>
                            </div>
                          </div>
                        )}
                        {liveSnap ? (
                          <p className="sn-text-accent sn-tabular text-xs font-medium">
                            {liveSnap.status === 'running'
                              ? 'Aktiver Scan'
                              : 'Letzter Scan'}
                            : {String(liveSnap.filesScanned)} /{' '}
                            {String(liveSnap.totalFilesDiscovered)} Dateien
                            geprüft ({liveSnap.status})
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <section className="sn-surface space-y-3 p-5">
            <h3 className="text-base font-bold">
              Letzte Scanner-Läufe & Dateifehler-Inspektor (
              {String(scanRuns.length)})
            </h3>
            {scanRuns.length === 0 ? (
              <p className="sn-text-secondary text-sm">
                Noch keine Scanner-Läufe protokolliert.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="overflow-x-auto">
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
                      {scanRuns.slice(0, 10).map((run) => {
                        const isExpanded = expandedScanRunId === run.id;
                        return (
                          <tr key={run.id} className="sn-tabular">
                            <td className="py-2.5 pr-3 font-semibold uppercase">
                              {run.status}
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
                                  ? 'Fehler ausblenden'
                                  : `Fehlerliste (${String(run.errors.length)})`}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {expandedScanRunId ? (
                  <div
                    role="region"
                    aria-label="Fehlerdiagnose des Scan-Laufs"
                    className="rounded-xl border border-[var(--sn-border-subtle)] p-4 text-xs"
                  >
                    {(() => {
                      const targetRun = scanRuns.find(
                        (r) => r.id === expandedScanRunId,
                      );
                      if (!targetRun) return null;
                      if (targetRun.errors.length === 0) {
                        return (
                          <p className="sn-text-secondary">
                            0 Dateifehler für Scan-Lauf{' '}
                            <code className="sn-tabular">
                              {targetRun.id.slice(0, 8)}
                            </code>
                            . Alle Audiodateien wurden sauber eingelesen.
                          </p>
                        );
                      }
                      return (
                        <div className="space-y-2">
                          <p className="font-semibold">
                            Dateifehler ({String(targetRun.errors.length)})
                          </p>
                          <ul className="divide-y divide-[var(--sn-border-subtle)]">
                            {targetRun.errors.map((errItem, idx) => (
                              <li key={idx} className="py-2">
                                <p className="sn-tabular font-semibold">
                                  {errItem.filePath}
                                </p>
                                <p className="sn-text-danger mt-0.5">
                                  {errItem.error}
                                </p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })()}
                  </div>
                ) : null}
              </div>
            )}
          </section>

          <section className="sn-surface space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  Hintergrund-Audioanalyse & Ähnlichkeits-Vektoren
                </h3>
                <p className="sn-text-secondary text-xs">
                  Extrahiert BPM, Tonart & Skala, Lautheit (LUFS),
                  Stimmungsdeskriptoren und 24-dimensionale L2-Embeddings in
                  einem isolierten Worker-Prozess.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => {
                    void handleStartAnalysis();
                  }}
                >
                  Jetzt analysieren / fortsetzen
                </Button>
                <Button
                  variant="secondary"
                  disabled={!analysisQuery.data?.status.running}
                  onClick={() => {
                    void handlePauseAnalysis();
                  }}
                >
                  Pausieren
                </Button>
              </div>
            </div>

            {analysisQuery.data ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">Status</p>
                  <p className="sn-tabular text-sm font-bold uppercase">
                    {analysisQuery.data.status.running
                      ? 'Läuft'
                      : analysisQuery.data.status.paused
                        ? 'Pausiert'
                        : analysisQuery.data.status.enabled
                          ? 'Bereit'
                          : 'Deaktiviert'}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">
                    Analysierte Titel
                  </p>
                  <p className="sn-tabular text-sm font-bold">
                    {String(analysisQuery.data.status.analyzedTracks)} /{' '}
                    {String(analysisQuery.data.status.totalTracks)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">
                    Ausstehend
                  </p>
                  <p className="sn-tabular text-sm font-bold">
                    {String(analysisQuery.data.status.pendingTracks)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">
                    Fehlgeschlagen
                  </p>
                  <p className="sn-tabular text-sm font-bold">
                    {String(analysisQuery.data.status.failedTracks)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">Pause</p>
                  <p className="sn-tabular text-sm font-bold">
                    {String(analysisQuery.data.status.throttleMs)} ms
                  </p>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : adminTab === 'users' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <form
              onSubmit={handleCreateUser}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <h3 className="text-base font-bold">Benutzerkonto erstellen</h3>
              <Input
                label="Benutzername"
                placeholder="listener"
                value={newUsername}
                onChange={(e) => {
                  setNewUsername(e.target.value);
                }}
              />
              <div className="space-y-1">
                <Input
                  label="Initial-Passwort"
                  type="password"
                  placeholder="Mindestens 8 Zeichen"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                  }}
                />
                {newPassword.length > 0 ? (
                  <p className="sn-text-secondary text-xs">
                    Passwortstärke:{' '}
                    <span className="font-semibold">
                      {newUserPasswordStrength.label}
                    </span>
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant={newRole === 'user' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setNewRole('user');
                  }}
                >
                  Rolle: Mitglied
                </Button>
                <Button
                  variant={newRole === 'admin' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setNewRole('admin');
                  }}
                >
                  Rolle: Admin
                </Button>
              </div>

              {userFormError ? (
                <p
                  role="alert"
                  className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                >
                  {userFormError}
                </p>
              ) : null}

              <Button type="submit" variant="primary">
                Benutzer anlegen
              </Button>
            </form>

            <section className="sn-surface space-y-4 p-5">
              <h3 className="text-base font-bold">
                Einmal-Einladungscodes ({String(invitations.length)})
              </h3>
              <p className="sn-text-secondary text-xs">
                Erstelle einen 72 Stunden gültigen Einmal-Code, den Freunde oder
                Mitglieder auf dem Anmeldebildschirm einlösen können.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={inviteRole === 'user' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setInviteRole('user');
                  }}
                >
                  Als Mitglied einladen
                </Button>
                <Button
                  variant={inviteRole === 'admin' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setInviteRole('admin');
                  }}
                >
                  Als Admin einladen
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    void handleCreateInvite();
                  }}
                >
                  Einladungscode erzeugen
                </Button>
              </div>

              {generatedInvite ? (
                <div className="sn-surface-tinted space-y-2 p-4">
                  <p className="text-xs font-semibold">
                    Einmal-Einladungscode ({generatedInvite.roleName}):
                  </p>
                  <code className="sn-tabular block break-all rounded bg-[var(--sn-bg-canvas)] p-2 text-xs font-semibold">
                    {generatedInvite.token}
                  </code>
                </div>
              ) : null}

              {invitations.length > 0 ? (
                <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)] text-xs">
                  {invitations.slice(0, 8).map((inv) => (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div>
                        <span className="font-semibold uppercase">
                          {inv.roleName}
                        </span>
                        <span className="sn-text-secondary ml-2">
                          Läuft ab:{' '}
                          {new Date(inv.expiresAt).toLocaleDateString('de-DE')}
                        </span>
                      </div>
                      <span className="sn-tabular font-semibold uppercase">
                        {inv.status}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </div>

          <section className="sn-surface space-y-4 p-5">
            <h3 className="text-base font-bold">
              Registrierte Benutzer ({String(users.length)})
            </h3>
            <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
              {users.map((u) => (
                <li
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      {u.username}{' '}
                      {!u.isActive ? (
                        <span className="sn-text-danger text-xs uppercase">
                          (Gesperrt)
                        </span>
                      ) : null}
                    </p>
                    <p className="sn-text-secondary text-xs">
                      Erstellt am{' '}
                      {new Date(u.createdAt).toLocaleDateString('de-DE')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="sn-tabular rounded border border-[var(--sn-border-strong)] px-2.5 py-1 text-xs font-semibold uppercase">
                      {u.roleName}
                    </span>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        void handleToggleUserActive(
                          u.id,
                          u.username,
                          !u.isActive,
                        );
                      }}
                    >
                      {u.isActive ? 'Sperren' : 'Aktivieren'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : adminTab === 'apikeys' ? (
        <section className="sn-surface space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold">
                API-Schlüssel aller Benutzer ({String(filteredApiKeys.length)})
              </h3>
              <p className="sn-text-secondary text-xs">
                Prüfe und widerrufe OpenSubsonic- und REST-API-Schlüssel aller
                Konten auf diesem Server.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant={apiKeyUserFilter === 'all' ? 'primary' : 'secondary'}
                onClick={() => {
                  setApiKeyUserFilter('all');
                }}
              >
                Alle Benutzer
              </Button>
              {users.map((u) => (
                <Button
                  key={u.id}
                  variant={
                    apiKeyUserFilter === u.username ? 'primary' : 'secondary'
                  }
                  onClick={() => {
                    setApiKeyUserFilter(u.username);
                  }}
                >
                  {u.username}
                </Button>
              ))}
            </div>
          </div>

          {filteredApiKeys.length === 0 ? (
            <p className="sn-text-secondary text-sm">
              Keine API-Schlüssel für den ausgewählten Benutzerfilter gefunden.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="sn-hairline-b sn-text-muted uppercase">
                    <th className="py-2 pr-3">Benutzer</th>
                    <th className="py-2 pr-3">Gerät / Label</th>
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
                        <td className="py-2.5 pr-3 font-semibold">
                          {k.username}{' '}
                          <span className="sn-text-muted uppercase">
                            ({k.userRole})
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">{k.label}</td>
                        <td className="py-2.5 pr-3">{k.keyPrefix}…</td>
                        <td className="py-2.5 pr-3">
                          {k.lastUsedAt
                            ? new Date(k.lastUsedAt).toLocaleString('de-DE')
                            : 'Nie'}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold uppercase">
                          {isRevoked ? 'Widerrufen' : 'Aktiv'}
                        </td>
                        <td className="py-2.5">
                          {isRevoked ? (
                            <span className="sn-text-muted">—</span>
                          ) : (
                            <Button
                              variant="danger"
                              onClick={() => {
                                void handleAdminRevokeApiKey(k.id, k.label);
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
        </section>
      ) : adminTab === 'settings' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <form
              onSubmit={handleSaveCoreSettings}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <div>
                <h3 className="text-base font-bold">
                  Streaming & Metadaten-Standardwerte
                </h3>
                <p className="sn-text-secondary text-xs">
                  Konfiguriere Standard-Transkodierung (ffmpeg) und
                  Metadaten-Optionen, die in SQLite gespeichert werden.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold">
                  Standard-Transkodierungsformat
                </p>
                <div className="flex flex-wrap gap-2">
                  {(['opus', 'mp3', 'raw'] as const).map((fmt) => (
                    <Button
                      key={fmt}
                      variant={
                        transcodeFormat === fmt ? 'primary' : 'secondary'
                      }
                      onClick={() => {
                        setTranscodeFormat(fmt);
                      }}
                    >
                      {fmt.toUpperCase()}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold">
                  Audio-Auflösung &amp; Bitrate (kbps / Hi-Res)
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { kbps: 256, label: '256 kbps' },
                      { kbps: 320, label: '320 kbps' },
                      { kbps: 512, label: '512 kbps (Opus Max)' },
                      { kbps: 1411, label: '1.411 kbps (CD Lossless)' },
                      { kbps: 4608, label: '4.608 kbps (Hi-Res 96 kHz)' },
                      { kbps: 9216, label: '9.216 kbps (Hi-Res 192 kHz)' },
                    ] as const
                  ).map((item) => (
                    <Button
                      key={item.kbps}
                      variant={
                        transcodeBitrate === item.kbps ? 'primary' : 'secondary'
                      }
                      onClick={() => {
                        setTranscodeBitrate(item.kbps);
                        if (item.kbps >= 1411) {
                          setTranscodeFormat('raw');
                        } else if (item.kbps === 512) {
                          setTranscodeFormat('opus');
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
                    setPreferEmbeddedArt(e.target.checked);
                  }}
                  className="h-4 w-4 accent-[var(--sn-accent)]"
                />
                <span>
                  Eingebettete Cover gegenüber Ordner-Covern bevorzugen
                </span>
              </label>

              <label className="sn-surface-interactive flex cursor-pointer items-center gap-3 p-3 text-xs">
                <input
                  type="checkbox"
                  checked={metadataLookup}
                  onChange={(e) => {
                    setMetadataLookup(e.target.checked);
                  }}
                  className="h-4 w-4 accent-[var(--sn-accent)]"
                />
                <span>Externe MusicBrainz-Metadatenabfrage aktivieren</span>
              </label>

              <Button type="submit" variant="primary">
                Server-Standardwerte speichern
              </Button>
            </form>

            <form
              onSubmit={handleSaveAiSettings}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <div>
                <h3 className="text-base font-bold">
                  Lokale KI-Playlists (Ollama / OpenAI-kompatibel)
                </h3>
                <p className="sn-text-secondary text-xs">
                  Standardmäßig deaktiviert. Verbindet sich mit einem lokalen
                  OpenAI-kompatiblen Endpunkt, um natürlichsprachliche Prompts
                  in geprüfte Smart-Playlist-Regeln umzuwandeln (niemals rohe
                  Dateipfade oder SQL).
                </p>
              </div>

              <label className="sn-surface-interactive flex cursor-pointer items-center gap-3 p-3 text-xs">
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  onChange={(e) => {
                    setAiEnabled(e.target.checked);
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
                  setAiBaseUrl(e.target.value);
                }}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Modellname (ai.model)"
                  placeholder="llama3.2"
                  value={aiModel}
                  onChange={(e) => {
                    setAiModel(e.target.value);
                  }}
                />
                <Input
                  label="Anfrage-Timeout (ms)"
                  type="number"
                  value={String(aiTimeoutMs)}
                  onChange={(e) => {
                    setAiTimeoutMs(Number(e.target.value) || 15000);
                  }}
                />
              </div>

              <Button type="submit" variant="primary">
                Lokale LLM-Einstellungen speichern
              </Button>
            </form>

            <form
              onSubmit={handleSaveCustomSetting}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <h3 className="text-base font-bold">
                Erweiterten Einstellungsschlüssel setzen
              </h3>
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
              {settingFormError ? (
                <p
                  role="alert"
                  className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                >
                  {settingFormError}
                </p>
              ) : null}
              <Button type="submit" variant="secondary">
                Schlüssel speichern
              </Button>
            </form>
          </div>

          <section className="sn-surface space-y-4 p-5">
            <h3 className="text-base font-bold">
              Aktive SQLite-Einstellungen ({String(settings.length)})
            </h3>
            <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)] text-xs">
              {settings.map((s) => (
                <li
                  key={s.key}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div>
                    <p className="sn-tabular font-semibold">{s.key}</p>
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
          </section>
        </div>
      ) : (
        <section className="sn-surface space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold">
              Sicherheits-Audit-Log ({String(filteredAuditLog.length)})
            </h3>
            <div className="w-full sm:w-64">
              <Input
                label="Audit-Ereignisse filtern"
                placeholder="setup, apikey, admin..."
                value={auditSearch}
                onChange={(e) => {
                  setAuditSearch(e.target.value);
                }}
              />
            </div>
          </div>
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
                    <td className="py-2.5 pr-3 font-semibold">
                      {entry.action}
                    </td>
                    <td className="py-2.5 pr-3">
                      {entry.targetType}
                      {entry.targetId
                        ? ` (${entry.targetId.slice(0, 8)}…)`
                        : ''}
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
        </section>
      )}
    </div>
  );
}
