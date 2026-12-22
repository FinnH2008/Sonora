import type {
  CreateWebhookRequest,
  RoleName,
  UpdateDlnaSettingsRequest,
  UpdateUserLibraryAccessRequest,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { type FsMountRoot, sonoraApi } from '../client.js';
import { TabPanelTransition } from '../components/MotionPrimitives.js';
import { Tabs, useToast } from '../design-system/components.js';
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
  type AdminTranscodeBitrate,
  type AdminTranscodeFormat,
  DEFAULT_ADMIN_SETTINGS_FORM,
  extractAdminSettingsDefaults,
} from '../utils/adminSettings.js';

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
          <h1 className="sn-title-lg">Verwaltung</h1>
          <p className="sn-text-secondary text-xs mt-0.5">
            Verwalte gemountete Volumes, Mediathek-Ordner, Auto-Sync, DLNA,
            Webhooks, Benutzer und Systemvorgaben.
          </p>
        </div>

        <Tabs
          ariaLabel="Bereiche der Verwaltung"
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
