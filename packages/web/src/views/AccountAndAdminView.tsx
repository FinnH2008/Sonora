import type { RoleName } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useMemo, useState } from 'react';
import { type PublicUserDto, sonoraApi } from '../client.js';
import { Button, Input, Tabs, useToast } from '../design-system/components.js';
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
      setFormError('Provide a descriptive device label for the API key.');
      pushToast('Provide a label for the API key', 'danger');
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
      pushToast('API key generated (copy it now — shown once)', 'success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to create API key';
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
      pushToast(`Revoked API key "${keyLabel}"`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to revoke API key',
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
            Authenticated Studio Profile
          </p>
          <h2 className="mt-1 text-2xl font-bold">{user.username}</h2>
          <p className="sn-text-secondary text-xs">
            Role:{' '}
            <span className="font-semibold uppercase">{user.roleName}</span> ·
            Member since {new Date(user.createdAt).toLocaleDateString()}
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
              Generate OpenSubsonic / REST API Key
            </h3>
            <p className="sn-text-secondary mt-1 text-xs">
              Keys are hashed with SHA-256 in SQLite (ADR 0003). Use with
              Amperfy, Symfonium, Feishin, or curl via{' '}
              <code className="sn-tabular">?apiKey=snr_key_...</code> or{' '}
              <code className="sn-tabular">
                Authorization: Bearer snr_key_...
              </code>
              .
            </p>
          </div>

          <Input
            label="Client Device Label"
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
            {isCreating ? 'Generating…' : 'Create API Key'}
          </Button>

          {newlyCreatedKey ? (
            <div
              role="region"
              aria-label="Newly created API key secret"
              className="sn-surface-tinted space-y-2 p-4"
            >
              <p className="text-xs font-semibold">
                Save your key for &ldquo;{newlyCreatedKey.label}&rdquo; — it
                will never be shown again:
              </p>
              <code className="sn-tabular block break-all rounded bg-[var(--sn-bg-canvas)] p-2.5 text-xs font-semibold">
                {newlyCreatedKey.rawKey}
              </code>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(
                        newlyCreatedKey.rawKey,
                      );
                      pushToast('Copied API key to clipboard', 'success');
                    }
                  }}
                >
                  Copy Key
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setNewlyCreatedKey(null);
                  }}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ) : null}
        </form>

        <section className="sn-surface space-y-4 p-6">
          <h3 className="text-lg font-bold">
            Your API Keys ({String(keys.length)})
          </h3>
          {keys.length === 0 ? (
            <p className="sn-text-secondary text-sm">
              No API keys created yet.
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
                          ? `Revoked on ${new Date(k.revokedAt ?? '').toLocaleDateString()}`
                          : k.lastUsedAt
                            ? `Last used ${new Date(k.lastUsedAt).toLocaleTimeString()}`
                            : 'Never used yet'}
                      </p>
                    </div>
                    {isRevoked ? (
                      <span className="sn-text-danger text-xs font-semibold uppercase">
                        Revoked
                      </span>
                    ) : (
                      <Button
                        variant="danger"
                        onClick={() => {
                          void handleRevokeKey(k.id, k.label);
                        }}
                      >
                        Revoke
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
  const [isSeedingDemo, setIsSeedingDemo] = useState(false);
  const [showFolderBrowser, setShowFolderBrowser] = useState(false);
  const [browseSubpath, setBrowseSubpath] = useState('');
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

  // Server settings form state
  const [transcodeFormat, setTranscodeFormat] = useState<
    'opus' | 'mp3' | 'raw'
  >('raw');
  const [transcodeBitrate, setTranscodeBitrate] = useState<
    256 | 320 | 512 | 1411 | 4608 | 9216
  >(9216);
  const [metadataLookup, setMetadataLookup] = useState(false);
  const [preferEmbeddedArt, setPreferEmbeddedArt] = useState(true);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiBaseUrl, setAiBaseUrl] = useState('http://127.0.0.1:11434/v1');
  const [aiModel, setAiModel] = useState('llama3.2');
  const [aiTimeoutMs, setAiTimeoutMs] = useState(15000);
  const [customSettingKey, setCustomSettingKey] = useState('');
  const [customSettingValue, setCustomSettingValue] = useState('');
  const [settingFormError, setSettingFormError] = useState<string | null>(null);

  // Audit log filter
  const [auditSearch, setAuditSearch] = useState('');

  const librariesQuery = useQuery({
    queryKey: ['admin', 'libraries'],
    queryFn: () => sonoraApi.adminListLibraries(),
  });

  const browseQuery = useQuery({
    queryKey: ['admin', 'fs-browse', browseSubpath],
    queryFn: () => sonoraApi.adminBrowseFs(browseSubpath),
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

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit'],
    queryFn: () => sonoraApi.adminListAuditLog(),
  });

  const newUserPasswordStrength = useMemo(
    () => evaluatePasswordStrength(newPassword),
    [newPassword],
  );

  async function handleConnectAndScanRoot() {
    setIsSeedingDemo(true);
    try {
      const libRes = await sonoraApi.adminCreateLibrary({
        name: 'Hauptmediathek',
        rootPath: '.',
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
          : `„${libRes.library.name}“ verbunden – lege Audiodateien in ${libRes.library.rootPath} ab`,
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
      setIsSeedingDemo(false);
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

  async function handleCreateLibrary(e: FormEvent) {
    e.preventDefault();
    setLibFormError(null);
    if (!libName.trim() || !libPath.trim()) {
      setLibFormError('Both library display name and root path are required.');
      pushToast('Both library name and root path are required', 'danger');
      return;
    }
    try {
      await sonoraApi.adminCreateLibrary({
        name: libName.trim(),
        rootPath: libPath.trim(),
        isEnabled: true,
      });
      setLibName('');
      setLibPath('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'libraries'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast('Library added', 'success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to create library';
      setLibFormError(message);
      pushToast(message, 'danger');
    }
  }

  async function handleToggleLibraryEnabled(
    libraryId: string,
    nextEnabled: boolean,
  ) {
    try {
      await sonoraApi.adminUpdateLibrary(libraryId, nextEnabled);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'libraries'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      pushToast(nextEnabled ? 'Library enabled' : 'Library disabled', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to update library',
        'danger',
      );
    }
  }

  async function handleTriggerScan(libraryId: string) {
    try {
      await sonoraApi.adminTriggerScan(libraryId, true);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'scans'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'analysis'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      pushToast('Incremental library scan completed', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to scan library',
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
        `Audio analysis ready (${String(res.status.analyzedTracks)} / ${String(res.status.totalTracks)} tracks analyzed)`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to start audio analysis',
        'danger',
      );
    }
  }

  async function handlePauseAnalysis() {
    try {
      await sonoraApi.adminPauseAnalysis();
      await queryClient.invalidateQueries({ queryKey: ['admin', 'analysis'] });
      pushToast('Paused background audio analysis', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to pause audio analysis',
        'danger',
      );
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setUserFormError(null);
    if (newUsername.trim().length < 3 || newPassword.length < 8) {
      const msg =
        'Username (minimum 3 characters) and password (minimum 8 characters) are required.';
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
      pushToast(`Created user "${created.user.username}"`, 'success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to create user';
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
        `${nextActive ? 'Activated' : 'Suspended'} user "${username}"`,
        'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to update user status',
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
      pushToast('Generated single-use invitation token', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to create invitation',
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
      pushToast(`Revoked API key "${keyLabel}"`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to revoke API key',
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
      pushToast('Server settings saved', 'success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to save server settings';
      setSettingFormError(message);
      pushToast(message, 'danger');
    }
  }

  async function handleSaveAiSettings(e: FormEvent) {
    e.preventDefault();
    setSettingFormError(null);
    if (!aiBaseUrl.trim() || !aiModel.trim()) {
      const msg = 'Local LLM Base URL and Model Name are required.';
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
        `Saved Local LLM settings (${aiEnabled ? 'Enabled' : 'Disabled'})`,
        'success',
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to save AI settings';
      setSettingFormError(message);
      pushToast(message, 'danger');
    }
  }

  async function handleSaveCustomSetting(e: FormEvent) {
    e.preventDefault();
    setSettingFormError(null);
    const key = customSettingKey.trim();
    if (!key) {
      setSettingFormError('Setting key is required.');
      return;
    }
    if (key === 'setup.locked') {
      setSettingFormError("Setting 'setup.locked' is permanently protected.");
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
      pushToast(`Updated setting "${key}"`, 'success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to update setting';
      setSettingFormError(message);
      pushToast(message, 'danger');
    }
  }

  const libraries = librariesQuery.data?.libraries ?? [];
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
          <h2 className="text-xl font-bold">Server Administration</h2>
          <p className="sn-text-secondary text-xs">
            Manage audio library roots, incremental scanner runs, users,
            invitations, API keys, server settings, and security audit logs
          </p>
        </div>

        <Tabs
          ariaLabel="Admin console sections"
          activeId={adminTab}
          onChange={(id) => {
            setAdminTab(id as AdminSectionTab);
          }}
          items={[
            {
              id: 'libraries',
              label: 'Libraries & Scanner',
              badge: String(libraries.length),
            },
            {
              id: 'users',
              label: 'Users & Invitations',
              badge: String(users.length),
            },
            {
              id: 'apikeys',
              label: 'API Keys per User',
              badge: String(allApiKeys.length),
            },
            {
              id: 'settings',
              label: 'Server Settings',
              badge: String(settings.length),
            },
            {
              id: 'audit',
              label: 'Security Audit Log',
              badge: String(auditLog.length),
            },
          ]}
        />
      </div>

      {adminTab === 'libraries' ? (
        <div className="space-y-6">
          <section className="sn-surface-tinted flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="space-y-1">
              <h3 className="text-base font-bold">
                Docker & Musikordner Schnellstart (
                {browseData?.mediaRoot ?? '/music'})
              </h3>
              <p className="sn-text-secondary text-xs max-w-2xl">
                Mounte deinen lokalen Musikordner per Docker nach{' '}
                <code className="font-mono text-white">/music</code> (über{' '}
                <code className="font-mono text-white">MUSIC_HOST_PATH</code> in{' '}
                <code className="font-mono text-white">.env</code> oder{' '}
                <code className="font-mono text-white">./music</code>). Aktuell
                erkannte Audiodateien im Hauptordner:{' '}
                <strong className="text-white sn-tabular">
                  {String(browseData?.audioFileCount ?? 0)}
                </strong>
                .
              </p>
            </div>
            <Button
              variant="primary"
              disabled={isSeedingDemo}
              onClick={() => {
                void handleConnectAndScanRoot();
              }}
            >
              {isSeedingDemo
                ? 'Scanne Musikordner…'
                : 'Hauptordner (/music) verbinden & scannen'}
            </Button>
          </section>

          <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="space-y-4">
              <form
                onSubmit={handleCreateLibrary}
                className="sn-surface space-y-4 p-5"
                noValidate
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold">Register Library Root</h3>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setShowFolderBrowser((prev) => !prev);
                    }}
                  >
                    {showFolderBrowser
                      ? 'Hide Mounted Volume Browser'
                      : 'Browse Mounted Volume'}
                  </Button>
                </div>

                {showFolderBrowser ? (
                  <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                      <div className="min-w-0">
                        <p className="sn-text-muted text-[11px] uppercase">
                          MEDIA_ROOT Browser
                        </p>
                        <p className="sn-tabular truncate font-semibold">
                          {browseData?.currentPath ?? 'Loading…'}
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
                            Up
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
                                        .pop() ?? 'Library')
                                    : 'Main Audio Library',
                                );
                              }
                            }
                          }}
                        >
                          Use Current
                        </Button>
                      </div>
                    </div>

                    {browseData && browseData.directories.length > 0 ? (
                      <ul className="max-h-40 divide-y divide-[var(--sn-border-subtle)] overflow-y-auto border-t border-[var(--sn-border-subtle)] pt-2">
                        {browseData.directories.map((dir) => (
                          <li
                            key={dir.relativePath}
                            className="flex items-center justify-between gap-2 py-1.5"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold">{dir.name}</span>
                              <span className="sn-text-muted sn-tabular ml-2 text-[11px]">
                                ({String(dir.audioFileCount)} audio files)
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  setBrowseSubpath(dir.relativePath);
                                }}
                              >
                                Open
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  setLibPath(dir.fullPath);
                                  setLibName(dir.name);
                                }}
                              >
                                Select
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="sn-text-secondary border-t border-[var(--sn-border-subtle)] pt-2">
                        No subdirectories in this folder (
                        {String(browseData?.audioFileCount ?? 0)} direct audio
                        files).
                      </p>
                    )}
                  </div>
                ) : null}

                <Input
                  label="Library Display Name"
                  placeholder="Lossless FLAC Archive"
                  value={libName}
                  onChange={(e) => {
                    setLibName(e.target.value);
                  }}
                />
                <Input
                  label="Server Filesystem Path"
                  placeholder="/data/music"
                  value={libPath}
                  onChange={(e) => {
                    setLibPath(e.target.value);
                  }}
                />

                {libFormError ? (
                  <p
                    role="alert"
                    className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                  >
                    {libFormError}
                  </p>
                ) : null}

                <Button type="submit" variant="secondary">
                  Register Library Folder
                </Button>
              </form>
            </div>

            <section className="sn-surface space-y-4 p-5">
              <h3 className="text-base font-bold">
                Configured Libraries ({String(libraries.length)})
              </h3>
              {libraries.length === 0 ? (
                <p className="sn-text-secondary text-sm">
                  No libraries registered yet.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                  {libraries.map((lib) => {
                    const liveSnap = activeProgress[lib.id];
                    return (
                      <li key={lib.id} className="space-y-2 px-4 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold">
                              {lib.name}{' '}
                              {!lib.isEnabled ? (
                                <span className="sn-text-muted text-xs uppercase">
                                  (Disabled)
                                </span>
                              ) : null}
                            </p>
                            <p className="sn-text-muted sn-tabular truncate text-xs">
                              {lib.rootPath}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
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
                            <Button
                              variant="ghost"
                              onClick={() => {
                                void handleDeleteLibrary(lib.id, lib.name);
                              }}
                            >
                              Entfernen
                            </Button>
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
                        {liveSnap ? (
                          <p className="sn-text-accent sn-tabular text-xs font-medium">
                            {liveSnap.status === 'running'
                              ? 'Active Scan'
                              : 'Latest Scan'}
                            : {String(liveSnap.filesScanned)} /{' '}
                            {String(liveSnap.totalFilesDiscovered)} files
                            examined ({liveSnap.status})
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
              Recent Scanner Runs & Per-File Error Inspector (
              {String(scanRuns.length)})
            </h3>
            {scanRuns.length === 0 ? (
              <p className="sn-text-secondary text-sm">
                No scanner runs recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="sn-hairline-b sn-text-muted uppercase">
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Examined</th>
                        <th className="py-2 pr-3">Added</th>
                        <th className="py-2 pr-3">Updated</th>
                        <th className="py-2 pr-3">Soft-Deleted</th>
                        <th className="py-2 pr-3">Errors</th>
                        <th className="py-2 pr-3">Started</th>
                        <th className="py-2">Diagnostics</th>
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
                              {new Date(run.startedAt).toLocaleTimeString()}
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
                                  ? 'Hide Errors'
                                  : `Error List (${String(run.errors.length)})`}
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
                    aria-label="Scan run error diagnostics"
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
                            0 file errors recorded for scan run{' '}
                            <code className="sn-tabular">
                              {targetRun.id.slice(0, 8)}
                            </code>
                            . All audio files parsed cleanly.
                          </p>
                        );
                      }
                      return (
                        <div className="space-y-2">
                          <p className="font-semibold">
                            File Errors ({String(targetRun.errors.length)})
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
                  Background Audio Feature & Embedding Analysis
                </h3>
                <p className="sn-text-secondary text-xs">
                  Extracts BPM, musical key & scale, loudness (LUFS),
                  danceability/mood descriptors, and 24-dimensional unit L2
                  similarity embeddings in an isolated worker process.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => {
                    void handleStartAnalysis();
                  }}
                >
                  Analyze / Resume Now
                </Button>
                <Button
                  variant="secondary"
                  disabled={!analysisQuery.data?.status.running}
                  onClick={() => {
                    void handlePauseAnalysis();
                  }}
                >
                  Pause
                </Button>
              </div>
            </div>

            {analysisQuery.data ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">Status</p>
                  <p className="sn-tabular text-sm font-bold uppercase">
                    {analysisQuery.data.status.running
                      ? 'Running'
                      : analysisQuery.data.status.paused
                        ? 'Paused'
                        : analysisQuery.data.status.enabled
                          ? 'Idle / Ready'
                          : 'Disabled'}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">
                    Analyzed Tracks
                  </p>
                  <p className="sn-tabular text-sm font-bold">
                    {String(analysisQuery.data.status.analyzedTracks)} /{' '}
                    {String(analysisQuery.data.status.totalTracks)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">Pending</p>
                  <p className="sn-tabular text-sm font-bold">
                    {String(analysisQuery.data.status.pendingTracks)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">Failed</p>
                  <p className="sn-tabular text-sm font-bold">
                    {String(analysisQuery.data.status.failedTracks)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--sn-border-subtle)] p-3">
                  <p className="sn-text-muted text-[11px] uppercase">
                    Throttle
                  </p>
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
              <h3 className="text-base font-bold">Create User Account</h3>
              <Input
                label="Username"
                placeholder="listener"
                value={newUsername}
                onChange={(e) => {
                  setNewUsername(e.target.value);
                }}
              />
              <div className="space-y-1">
                <Input
                  label="Initial Password"
                  type="password"
                  placeholder="Minimum 8 characters"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                  }}
                />
                {newPassword.length > 0 ? (
                  <p className="sn-text-secondary text-xs">
                    Strength:{' '}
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
                  Role: User
                </Button>
                <Button
                  variant={newRole === 'admin' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setNewRole('admin');
                  }}
                >
                  Role: Admin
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
                Create User
              </Button>
            </form>

            <section className="sn-surface space-y-4 p-5">
              <h3 className="text-base font-bold">
                Single-Use Invitation Tokens ({String(invitations.length)})
              </h3>
              <p className="sn-text-secondary text-xs">
                Generate a single-use token valid for 72 hours that a friend or
                bandmate can redeem on the Sign-In screen.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={inviteRole === 'user' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setInviteRole('user');
                  }}
                >
                  Invite as User
                </Button>
                <Button
                  variant={inviteRole === 'admin' ? 'primary' : 'secondary'}
                  onClick={() => {
                    setInviteRole('admin');
                  }}
                >
                  Invite as Admin
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    void handleCreateInvite();
                  }}
                >
                  Generate Invite Token
                </Button>
              </div>

              {generatedInvite ? (
                <div className="sn-surface-tinted space-y-2 p-4">
                  <p className="text-xs font-semibold">
                    Single-Use Invitation Token ({generatedInvite.roleName}):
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
                          Expires {new Date(inv.expiresAt).toLocaleDateString()}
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
              Registered Users ({String(users.length)})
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
                          (Suspended)
                        </span>
                      ) : null}
                    </p>
                    <p className="sn-text-secondary text-xs">
                      Created {new Date(u.createdAt).toLocaleDateString()}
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
                      {u.isActive ? 'Suspend' : 'Activate'}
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
                API Keys Across Users ({String(filteredApiKeys.length)})
              </h3>
              <p className="sn-text-secondary text-xs">
                Inspect and revoke OpenSubsonic / REST API keys issued by any
                user on the server.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant={apiKeyUserFilter === 'all' ? 'primary' : 'secondary'}
                onClick={() => {
                  setApiKeyUserFilter('all');
                }}
              >
                All Users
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
              No API keys found for the selected user filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="sn-hairline-b sn-text-muted uppercase">
                    <th className="py-2 pr-3">User</th>
                    <th className="py-2 pr-3">Device Label</th>
                    <th className="py-2 pr-3">Key Prefix</th>
                    <th className="py-2 pr-3">Last Used</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Action</th>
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
                            ? new Date(k.lastUsedAt).toLocaleString()
                            : 'Never'}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold uppercase">
                          {isRevoked ? 'Revoked' : 'Active'}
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
                              Revoke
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
                  Streaming & Metadata Server Defaults
                </h3>
                <p className="sn-text-secondary text-xs">
                  Configure default ffmpeg transcoding parameters and metadata
                  enrichment flags stored in SQLite.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold">
                  Default Transcode Format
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
                  Audio Resolution &amp; Bitrate (kbps / Hi-Res)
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
                <span>Prefer embedded track artwork over directory covers</span>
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
                <span>Enable external MusicBrainz metadata lookup</span>
              </label>

              <Button type="submit" variant="primary">
                Save Server Defaults
              </Button>
            </form>

            <form
              onSubmit={handleSaveAiSettings}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <div>
                <h3 className="text-base font-bold">
                  Local LLM Playlists (Ollama / OpenAI-Compatible)
                </h3>
                <p className="sn-text-secondary text-xs">
                  Off by default. Connects to a local OpenAI-compatible endpoint
                  to translate natural-language requests into validated Smart
                  Playlist rules or ranked library queries (never raw file paths
                  or SQL).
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
                  Enable Natural-Language AI Playlists (<code>ai.enabled</code>)
                </span>
              </label>

              <Input
                label="OpenAI-Compatible Endpoint URL (ai.base_url)"
                placeholder="http://127.0.0.1:11434/v1"
                value={aiBaseUrl}
                onChange={(e) => {
                  setAiBaseUrl(e.target.value);
                }}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Model Name (ai.model)"
                  placeholder="llama3.2"
                  value={aiModel}
                  onChange={(e) => {
                    setAiModel(e.target.value);
                  }}
                />
                <Input
                  label="Request Timeout (ms)"
                  type="number"
                  value={String(aiTimeoutMs)}
                  onChange={(e) => {
                    setAiTimeoutMs(Number(e.target.value) || 15000);
                  }}
                />
              </div>

              <Button type="submit" variant="primary">
                Save Local LLM Settings
              </Button>
            </form>

            <form
              onSubmit={handleSaveCustomSetting}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <h3 className="text-base font-bold">
                Update Advanced Setting Key
              </h3>
              <Input
                label="Setting Key"
                placeholder="scan.schedule_interval_minutes"
                value={customSettingKey}
                onChange={(e) => {
                  setCustomSettingKey(e.target.value);
                }}
              />
              <Input
                label="Setting Value"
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
                Save Setting Key
              </Button>
            </form>
          </div>

          <section className="sn-surface space-y-4 p-5">
            <h3 className="text-base font-bold">
              Active SQLite Settings ({String(settings.length)})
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
                      Updated {new Date(s.updatedAt).toLocaleString()}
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
              Security Audit Log ({String(filteredAuditLog.length)})
            </h3>
            <div className="w-full sm:w-64">
              <Input
                label="Filter Audit Events"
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
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2 pr-3">IP Address</th>
                  <th className="py-2 pr-3">Metadata</th>
                  <th className="py-2">Timestamp</th>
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
                      {new Date(entry.createdAt).toLocaleString()}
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
