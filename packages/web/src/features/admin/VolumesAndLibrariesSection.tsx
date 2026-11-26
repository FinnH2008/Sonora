import type { FsMountRoot, Library } from '@sonora/core';
import { type FormEvent, useState } from 'react';
import type {
  AdminBrowseFsResponseDto,
  ScanProgressDto,
} from '../../client.js';
import {
  CheckIcon,
  ChevronUpIcon,
  EditIcon,
  FolderIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  Sheet,
  Skeleton,
} from '../../design-system/components.js';
import { translateScanStatus } from '../../utils/i18n.js';

export interface VolumesAndLibrariesSectionProps {
  fsRoots: FsMountRoot[];
  isLoadingRoots: boolean;
  isFetchingRoots: boolean;
  isErrorRoots: boolean;
  rootsErrorMessage?: string | undefined;
  onRefetchRoots: () => void;

  libraries: Library[];
  isLoadingLibraries: boolean;
  isErrorLibraries: boolean;
  librariesErrorMessage?: string | undefined;
  onRefetchLibraries: () => void;

  activeProgress: Record<string, ScanProgressDto>;
  connectingMountId: string | null;
  onConnectMountRoot: (root: FsMountRoot) => Promise<void>;
  onCreateLibrary: (input: {
    name: string;
    rootPath: string;
    autoScan: boolean;
  }) => Promise<void>;
  onRenameLibrary: (libraryId: string, nextName: string) => Promise<void>;
  onToggleLibraryEnabled: (
    libraryId: string,
    nextEnabled: boolean,
  ) => Promise<void>;
  onDeleteLibrary: (libraryId: string, libraryName: string) => Promise<void>;
  onTriggerScan: (libraryId: string, forceRescan?: boolean) => Promise<void>;
  isRunningLocalEnrichment?: boolean | undefined;
  onRunLocalMetadataEnrichment?: (() => Promise<void>) | undefined;

  browseRootId: string;
  browseSubpath: string;
  browseData: AdminBrowseFsResponseDto | undefined;
  isLoadingBrowse: boolean;
  onChangeBrowseRoot: (rootId: string) => void;
  onChangeBrowseSubpath: (subpath: string) => void;
  isDrawerOpen: boolean;
  onSetDrawerOpen: (open: boolean) => void;
}

export function VolumesAndLibrariesSection({
  fsRoots,
  isLoadingRoots,
  isFetchingRoots,
  isErrorRoots,
  rootsErrorMessage,
  onRefetchRoots,
  libraries,
  isLoadingLibraries,
  isErrorLibraries,
  librariesErrorMessage,
  onRefetchLibraries,
  activeProgress,
  connectingMountId,
  onConnectMountRoot,
  onCreateLibrary,
  onRenameLibrary,
  onToggleLibraryEnabled,
  onDeleteLibrary,
  onTriggerScan,
  isRunningLocalEnrichment = false,
  onRunLocalMetadataEnrichment,
  browseRootId,
  browseData,
  isLoadingBrowse,
  onChangeBrowseRoot,
  onChangeBrowseSubpath,
  isDrawerOpen,
  onSetDrawerOpen,
}: VolumesAndLibrariesSectionProps) {
  const [libName, setLibName] = useState('');
  const [libPath, setLibPath] = useState('');
  const [createAutoScan, setCreateAutoScan] = useState(true);
  const [libFormError, setLibFormError] = useState<string | null>(null);
  const [isCreatingLib, setIsCreatingLib] = useState(false);

  const [editingLibId, setEditingLibId] = useState<string | null>(null);
  const [editingLibName, setEditingLibName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Library | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  async function handleSubmitManualLibrary(e: FormEvent) {
    e.preventDefault();
    setLibFormError(null);
    if (!libName.trim() || !libPath.trim()) {
      setLibFormError(
        'Sowohl Anzeigename als auch Ordnerpfad sind erforderlich.',
      );
      return;
    }
    setIsCreatingLib(true);
    try {
      await onCreateLibrary({
        name: libName.trim(),
        rootPath: libPath.trim(),
        autoScan: createAutoScan,
      });
      setLibName('');
      setLibPath('');
      onSetDrawerOpen(false);
    } catch (err) {
      setLibFormError(
        err instanceof Error
          ? err.message
          : 'Mediathek konnte nicht erstellt werden',
      );
    } finally {
      setIsCreatingLib(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await onDeleteLibrary(deleteTarget.id, deleteTarget.name);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Detected Docker Volumes */}
      <section className="sn-surface-tinted space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base font-bold sn-text-primary">
              Erkannte Volumes &amp; Mount-Punkte ({String(fsRoots.length)})
            </h3>
            <p className="sn-text-secondary text-xs max-w-2xl">
              Automatisch geprüfte Pfade aus{' '}
              <code className="font-mono">MEDIA_ROOT</code>,{' '}
              <code className="font-mono">EXTRA_MEDIA_ROOTS</code>,{' '}
              <code className="font-mono">/media</code> und{' '}
              <code className="font-mono">/mnt</code>. Empfohlen als Read-Only (
              <code className="font-mono">:ro</code>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={onRefetchRoots}>
              <RefreshIcon
                className={`w-3.5 h-3.5 mr-1.5 ${isFetchingRoots ? 'animate-spin' : ''}`}
              />
              {isFetchingRoots ? 'Prüfe…' : 'Volumes prüfen'}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onSetDrawerOpen(true);
              }}
            >
              <PlusIcon className="w-3.5 h-3.5 mr-1.5" />
              Ordner einbinden
            </Button>
          </div>
        </div>

        {isLoadingRoots ? (
          <Skeleton variant="row" count={2} />
        ) : isErrorRoots ? (
          <ErrorState
            title="Volumes konnten nicht geladen werden"
            message={rootsErrorMessage}
            onRetry={onRefetchRoots}
          />
        ) : fsRoots.length === 0 ? (
          <EmptyState
            title="Keine automatischen Mount-Kandidaten gefunden"
            description="Prüfe MEDIA_ROOT oder EXTRA_MEDIA_ROOTS im Container oder wähle manuell ein Unterverzeichnis."
            action={{
              label: 'Server-Ordner durchsuchen',
              onClick: () => {
                onSetDrawerOpen(true);
              },
            }}
          />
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
                      <span className="text-sm font-bold sn-text-primary">
                        {root.label}
                      </span>
                      <span className="sn-chip">{sourceLabel}</span>
                    </div>
                    <p className="sn-text-muted sn-tabular text-xs break-all">
                      {root.path}
                    </p>
                    {!root.exists ? (
                      <p className="sn-text-danger text-xs">
                        Pfad existiert im Container nicht — prüfe dein Docker
                        Volume-Mapping (z. B.{' '}
                        <code>-v /dein/pfad:{root.path}:ro</code>).
                      </p>
                    ) : !root.readable ? (
                      <p className="sn-text-danger text-xs">
                        Kein Lesezugriff ({root.errorCode ?? 'EACCES'}) — prüfe{' '}
                        <code className="font-mono">PUID</code>/
                        <code className="font-mono">PGID</code> oder
                        Dateirechte.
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
                          onChangeBrowseRoot(root.id);
                          onChangeBrowseSubpath('');
                          onSetDrawerOpen(true);
                        }}
                      >
                        <FolderIcon className="w-3.5 h-3.5 mr-1.5" />
                        Ordner öffnen
                      </Button>
                    ) : (
                      <span />
                    )}

                    {isConnected ? (
                      <span className="sn-text-success text-xs font-semibold inline-flex items-center gap-1">
                        <CheckIcon className="w-3.5 h-3.5" />
                        Bereits verbunden
                      </span>
                    ) : (
                      <Button
                        variant="primary"
                        disabled={!root.exists || !root.readable || isBusy}
                        onClick={() => {
                          void onConnectMountRoot(root);
                        }}
                      >
                        {isBusy ? 'Verbinde & scanne…' : 'Verbinden & Scannen'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Configured Libraries */}
      <section className="sn-surface space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-bold sn-text-primary">
              Konfigurierte Mediatheken ({String(libraries.length)})
            </h3>
            <p className="sn-text-secondary text-xs">
              Liest Audio-Tags sowie vorhandene Ordner-Metadaten (
              <code className="font-mono">.nfo</code>,{' '}
              <code className="font-mono">.cue</code>,{' '}
              <code className="font-mono">.json</code>,{' '}
              <code className="font-mono">.lrc</code>) und Cover-Bilder im
              Verzeichnis.
            </p>
          </div>
          {libraries.length > 0 && onRunLocalMetadataEnrichment ? (
            <Button
              variant="secondary"
              disabled={isRunningLocalEnrichment}
              onClick={() => {
                void onRunLocalMetadataEnrichment();
              }}
            >
              <RefreshIcon
                className={`w-3.5 h-3.5 mr-1.5 ${isRunningLocalEnrichment ? 'animate-spin' : ''}`}
              />
              {isRunningLocalEnrichment
                ? 'Lese lokale Metadaten ein…'
                : 'Lokale Metadaten einlesen'}
            </Button>
          ) : null}
        </div>

        {isLoadingLibraries ? (
          <Skeleton variant="row" count={3} />
        ) : isErrorLibraries ? (
          <ErrorState
            title="Mediatheken konnten nicht geladen werden"
            message={librariesErrorMessage}
            onRetry={onRefetchLibraries}
          />
        ) : libraries.length === 0 ? (
          <EmptyState
            title="Noch keine Mediatheken registriert"
            description="Verbinde oben ein erkanntes Volume oder füge einen Ordner über den Server-Dateibrowser hinzu."
            action={{
              label: 'Ordner einbinden',
              onClick: () => {
                onSetDrawerOpen(true);
              },
            }}
          />
        ) : (
          <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
            {libraries.map((lib) => {
              const liveSnap = activeProgress[lib.id];
              const isScanRunning = liveSnap?.status === 'running';
              const isEditingName = editingLibId === lib.id;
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
                          void onRenameLibrary(lib.id, editingLibName).then(
                            () => {
                              setEditingLibId(null);
                              setEditingLibName('');
                            },
                          );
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
                        <p className="text-sm font-semibold sn-text-primary">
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
                          ariaLabel={`Mediathek ${lib.name} umbenennen`}
                          onClick={() => {
                            setEditingLibId(lib.id);
                            setEditingLibName(lib.name);
                          }}
                        >
                          <EditIcon className="w-3.5 h-3.5 mr-1" />
                          Umbenennen
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => {
                            void onToggleLibraryEnabled(lib.id, !lib.isEnabled);
                          }}
                        >
                          {lib.isEnabled ? 'Deaktivieren' : 'Aktivieren'}
                        </Button>
                        <Button
                          variant="ghost"
                          ariaLabel={`Mediathek ${lib.name} entfernen`}
                          onClick={() => {
                            setDeleteTarget(lib);
                          }}
                        >
                          <TrashIcon className="w-3.5 h-3.5 mr-1" />
                          Entfernen
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={!lib.isEnabled || isScanRunning}
                          onClick={() => {
                            void onTriggerScan(lib.id, true);
                          }}
                        >
                          <RefreshIcon
                            className={`w-3.5 h-3.5 mr-1 ${isScanRunning ? 'animate-spin' : ''}`}
                          />
                          Metadaten &amp; Cover neu einlesen
                        </Button>
                        <Button
                          variant="primary"
                          disabled={!lib.isEnabled || isScanRunning}
                          onClick={() => {
                            void onTriggerScan(lib.id, false);
                          }}
                        >
                          <RefreshIcon
                            className={`w-3.5 h-3.5 mr-1 ${isScanRunning ? 'animate-spin' : ''}`}
                          />
                          {isScanRunning ? 'Scannt…' : 'Jetzt scannen'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {liveSnap ? (
                    <div className="space-y-1">
                      <p className="sn-text-accent sn-tabular text-xs font-medium">
                        {liveSnap.status === 'running'
                          ? 'Aktiver Scan'
                          : 'Letzter Scan'}
                        : {String(liveSnap.filesScanned)} /{' '}
                        {String(liveSnap.totalFilesDiscovered)} Dateien geprüft
                        ({translateScanStatus(liveSnap.status)}
                        {liveSnap.tracksAdded > 0
                          ? ` · +${String(liveSnap.tracksAdded)} Titel importiert`
                          : ''}
                        {liveSnap.tracksUpdated > 0
                          ? ` · ${String(liveSnap.tracksUpdated)} aktualisiert`
                          : ''}
                        )
                      </p>
                      {liveSnap.status === 'failed' &&
                      liveSnap.errors &&
                      liveSnap.errors.length > 0 ? (
                        <p className="sn-text-danger text-xs">
                          {liveSnap.errors[0]?.error}
                        </p>
                      ) : liveSnap.errors && liveSnap.errors.length > 0 ? (
                        <p className="sn-text-secondary text-xs">
                          {String(liveSnap.errors.length)} nicht lesbare Datei
                          {liveSnap.errors.length === 1 ? '' : 'en'}{' '}
                          übersprungen (Details unter „Scanner &amp; Verlauf“).
                        </p>
                      ) : liveSnap.status === 'completed' &&
                        liveSnap.totalFilesDiscovered === 0 ? (
                        <p className="sn-text-danger text-xs">
                          Keine Audiodateien unter „{lib.rootPath}“ gefunden.
                          Falls Sonora in Docker läuft, nutze den Container-Pfad{' '}
                          <code className="font-mono">/music</code> (oder mounte{' '}
                          <code className="font-mono">
                            -v &quot;{lib.rootPath}:{lib.rootPath}:ro&quot;
                          </code>
                          ).
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Folder Browser & Registration Sheet Drawer */}
      <Sheet
        open={isDrawerOpen}
        onClose={() => {
          onSetDrawerOpen(false);
        }}
        title="Mediathek-Ordner verbinden"
        eyebrow="Admin Studio · Server-Verzeichnisse"
      >
        <form
          onSubmit={handleSubmitManualLibrary}
          className="space-y-4"
          noValidate
        >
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
                      variant={browseRootId === r.id ? 'primary' : 'secondary'}
                      onClick={() => {
                        onChangeBrowseRoot(r.id);
                        onChangeBrowseSubpath('');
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
                <p className="sn-tabular truncate font-semibold sn-text-primary">
                  {browseData?.currentPath ??
                    (isLoadingBrowse ? 'Wird geladen…' : '—')}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {browseData?.parentRelativePath !== null &&
                browseData?.parentRelativePath !== undefined ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      onChangeBrowseSubpath(
                        browseData.parentRelativePath ?? '',
                      );
                    }}
                  >
                    <ChevronUpIcon className="w-3.5 h-3.5 mr-1" />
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
                            ? (browseData.relativePath.split('/').pop() ??
                                'Mediathek')
                            : 'Hauptmediathek',
                        );
                      }
                    }
                  }}
                >
                  Aktuellen wählen
                </Button>
              </div>
            </div>

            {browseData && browseData.directories.length > 0 ? (
              <ul className="max-h-48 divide-y divide-[var(--sn-border-subtle)] overflow-y-auto border-t border-[var(--sn-border-subtle)] pt-2">
                {browseData.directories.map((dir) => (
                  <li
                    key={dir.relativePath}
                    className="flex items-center justify-between gap-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold sn-text-primary">
                        {dir.name}
                      </span>
                      <span className="sn-text-muted sn-tabular ml-2 text-[11px]">
                        ({String(dir.audioFileCount)} Audiodateien)
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          onChangeBrowseSubpath(dir.relativePath);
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
              <div className="border-t border-[var(--sn-border-subtle)] pt-2 space-y-1">
                <p className="sn-text-secondary">
                  Keine Unterordner in diesem Verzeichnis (
                  {String(browseData?.audioFileCount ?? 0)} Audiodateien).
                </p>
                {(browseData?.audioFileCount ?? 0) === 0 ? (
                  <p className="sn-text-muted text-[11px]">
                    Tipp für Docker / CasaOS: Wenn dein Musikordner auf dem Host
                    unter z.&nbsp;B.{' '}
                    <code className="font-mono">
                      /mnt/media/Musik Full Quality
                    </code>{' '}
                    liegt, binde ihn in deinen Container-Volumes als{' '}
                    <code className="font-mono">
                      /mnt/media/Musik Full Quality:/music:ro
                    </code>{' '}
                    ein — danach erscheinen alle Unterordner direkt hier unter{' '}
                    <code className="font-mono">/music</code>.
                  </p>
                ) : null}
              </div>
            )}
          </div>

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

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              onClick={() => {
                onSetDrawerOpen(false);
              }}
            >
              Abbrechen
            </Button>
            <Button type="submit" variant="primary" disabled={isCreatingLib}>
              {isCreatingLib ? 'Verbinde…' : 'Mediathek verbinden'}
            </Button>
          </div>
        </form>
      </Sheet>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Mediathek wirklich entfernen?"
        description={
          deleteTarget
            ? `Die Verknüpfung zur Mediathek „${deleteTarget.name}“ (${deleteTarget.rootPath}) wird aus Sonora entfernt. Deine Audiodateien auf der Festplatte bleiben unberührt.`
            : ''
        }
        confirmLabel="Mediathek entfernen"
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
