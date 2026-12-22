import type { FsMountRoot, Library } from '@sonora/core';
import { type FormEvent, useEffect, useState } from 'react';
import type { AdminBrowseFsResponseDto } from '../../client.js';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  FolderIcon,
  RefreshIcon,
} from '../../components/StudioIcons.js';
import { Button, Input, Tabs } from '../../design-system/components.js';

export interface MountDiscoveryStepProps {
  fsRoots: FsMountRoot[];
  selectedRootId: string | undefined;
  browseData: AdminBrowseFsResponseDto | null;
  isBrowsing: boolean;
  connectingRootPath: string | null;
  libraries: Library[];
  newLibName: string;
  newLibPath: string;
  stepError: string | null;
  onChangeLibName: (value: string) => void;
  onChangeLibPath: (value: string) => void;
  onReloadBrowser: (subpath: string, rootId?: string) => Promise<void>;
  onConnectCandidateMount: (root: FsMountRoot) => Promise<void>;
  onAddLibrary: (e: FormEvent) => Promise<void>;
  onBack: () => void;
  onContinue: () => void;
}

type DiscoveryMode = 'volumes' | 'browse';

/** Ordner mit Musik zuerst, bereits verbundene ganz oben. */
export function sortRootsByMusic(roots: readonly FsMountRoot[]): FsMountRoot[] {
  return [...roots].sort(
    (a, b) =>
      Number(Boolean(b.alreadyRegisteredLibraryId)) -
        Number(Boolean(a.alreadyRegisteredLibraryId)) ||
      b.audioFileCount - a.audioFileCount,
  );
}

export function MountDiscoveryStep({
  fsRoots,
  selectedRootId,
  browseData,
  isBrowsing,
  connectingRootPath,
  libraries,
  newLibName,
  newLibPath,
  stepError,
  onChangeLibName,
  onChangeLibPath,
  onReloadBrowser,
  onConnectCandidateMount,
  onAddLibrary,
  onBack,
  onContinue,
}: MountDiscoveryStepProps) {
  const [mode, setMode] = useState<DiscoveryMode>(
    fsRoots.length > 0 ? 'volumes' : 'browse',
  );
  const [userToggledMode, setUserToggledMode] = useState(false);
  const [isAddingManual, setIsAddingManual] = useState(false);

  useEffect(() => {
    if (!userToggledMode && fsRoots.length > 0 && mode !== 'volumes') {
      setMode('volumes');
    }
  }, [fsRoots.length, mode, userToggledMode]);

  const readableRoots = fsRoots.filter((r) => r.readable);
  const activeRootId = browseData?.rootId ?? selectedRootId;

  function pickDirectoryAsTarget(fullPath: string, fallbackLabel: string) {
    onChangeLibPath(fullPath);
    if (!newLibName.trim()) {
      onChangeLibName(fallbackLabel);
    }
  }

  async function handleManualSubmit(e: FormEvent) {
    setIsAddingManual(true);
    try {
      await onAddLibrary(e);
    } finally {
      setIsAddingManual(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          ariaLabel="Einbindungsmodus wählen"
          activeId={mode}
          onChange={(id) => {
            setUserToggledMode(true);
            setMode(id as DiscoveryMode);
          }}
          items={[
            {
              id: 'volumes',
              label: 'Gefundene Ordner',
              badge: fsRoots.length > 0 ? String(fsRoots.length) : undefined,
            },
            { id: 'browse', label: 'Anderer Ordner' },
          ]}
        />

        <Button
          variant="ghost"
          onClick={() => {
            void onReloadBrowser(browseData?.relativePath ?? '', activeRootId);
          }}
          ariaLabel="Ordner neu prüfen"
        >
          <RefreshIcon className="w-3.5 h-3.5 mr-1.5" />
          Neu prüfen
        </Button>
      </div>

      {mode === 'volumes' ? (
        <div className="space-y-3">
          {fsRoots.length === 0 ? (
            <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-4 text-xs space-y-2">
              <p className="font-semibold sn-text-primary">
                Keine Ordner gefunden
              </p>
              <p className="sn-text-secondary leading-relaxed">
                Wechsle auf „Anderer Ordner“, um ein Unterverzeichnis zu wählen
                oder prüfe dein Docker Volume-Mapping (z. B.{' '}
                <code>-v /pfad/musik:/music:ro</code>).
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  setUserToggledMode(true);
                  setMode('browse');
                }}
              >
                Anderen Ordner wählen
              </Button>
            </div>
          ) : (
            <ul className="max-h-[46dvh] space-y-2.5 overflow-y-auto">
              {sortRootsByMusic(fsRoots).map((root) => {
                const sourceLabel =
                  root.source === 'media_root'
                    ? 'Hauptordner'
                    : root.source === 'extra_media_root'
                      ? 'Zusätzlicher Ordner'
                      : 'Laufwerk';
                const isConnected = Boolean(root.alreadyRegisteredLibraryId);
                const isConnecting = connectingRootPath === root.path;

                return (
                  <li
                    key={`${root.id}:${root.path}`}
                    className="space-y-2 rounded-[20px] bg-[var(--st-fill)] p-4 text-xs"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="min-w-0 truncate text-[15px] font-semibold">
                            {root.label}
                          </span>
                          <span className="sn-chip text-[10px]">
                            {sourceLabel}
                          </span>
                          {isConnected ? (
                            <span className="sn-chip sn-chip--accent text-[10px] inline-flex items-center gap-1">
                              <CheckIcon className="w-3 h-3" />
                              Verbunden
                            </span>
                          ) : null}
                        </div>
                        <p className="st-tabular mt-1 break-all text-[13px] text-[var(--st-text-2)]">
                          {root.path}
                          {root.readable
                            ? ` (${String(root.audioFileCount)} Audiodateien)`
                            : ''}
                        </p>
                      </div>

                      {root.exists && root.readable ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setUserToggledMode(true);
                              setMode('browse');
                              void onReloadBrowser('', root.id);
                            }}
                          >
                            Durchsuchen
                          </Button>
                          {!isConnected ? (
                            <Button
                              variant="primary"
                              disabled={isConnecting}
                              onClick={() => {
                                void onConnectCandidateMount(root);
                              }}
                            >
                              {isConnecting ? 'Verbinde…' : 'Verbinden'}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {!root.exists ? (
                      <p className="sn-text-danger text-[11px]">
                        Ordner nicht gefunden — prüfe das Docker Volume-Mapping
                        (z. B. <code>-v /pfad/musik:/music:ro</code>).
                      </p>
                    ) : !root.readable ? (
                      <p className="sn-text-danger text-[11px]">
                        Zugriff verweigert ({root.errorCode ?? 'EACCES'}) —
                        prüfe <code>PUID</code>/<code>PGID</code> und
                        Leserechte.
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {readableRoots.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] sn-text-muted mr-1">Laufwerk:</span>
              {readableRoots.map((root) => {
                const isSelected = activeRootId === root.id;
                return (
                  <button
                    key={root.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      void onReloadBrowser('', root.id);
                    }}
                    className={`sn-filter-pill text-xs ${
                      isSelected ? 'sn-filter-pill--active' : ''
                    }`}
                  >
                    {root.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--sn-border-subtle)]">
              <p className="truncate text-xs font-semibold sn-text-primary sn-tabular flex items-center gap-1.5">
                <FolderIcon className="w-3.5 h-3.5 text-brand shrink-0" />
                <span className="truncate">
                  {browseData?.currentPath ?? 'Verzeichnis wird geladen…'}
                </span>
              </p>
              <div className="flex items-center gap-1.5">
                {browseData?.parentRelativePath !== null &&
                browseData?.parentRelativePath !== undefined ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      void onReloadBrowser(
                        browseData.parentRelativePath ?? '',
                        browseData.rootId ?? selectedRootId,
                      );
                    }}
                  >
                    <ChevronUpIcon className="w-3.5 h-3.5 mr-1" />
                    Höher
                  </Button>
                ) : null}
                {browseData ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      const leaf = browseData.relativePath
                        ? (browseData.relativePath.split('/').pop() ??
                          'Musikarchiv')
                        : (fsRoots.find((r) => r.id === browseData.rootId)
                            ?.label ?? 'Hauptmediathek');
                      onChangeLibPath(browseData.currentPath);
                      onChangeLibName(leaf);
                    }}
                  >
                    Diesen Ordner wählen
                  </Button>
                ) : null}
              </div>
            </div>

            {isBrowsing ? (
              <p className="sn-text-muted py-3 text-xs">
                Durchsuche Musikverzeichnis…
              </p>
            ) : browseData && browseData.directories.length > 0 ? (
              <ul className="max-h-36 divide-y divide-[var(--sn-border-subtle)] overflow-y-auto">
                {browseData.directories.map((dir) => (
                  <li
                    key={dir.relativePath}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold sn-text-primary">
                        {dir.name}
                      </p>
                      <p className="sn-text-muted sn-tabular text-[11px]">
                        {String(dir.audioFileCount)} Audiodateien
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          void onReloadBrowser(
                            dir.relativePath,
                            browseData.rootId ?? selectedRootId,
                          );
                        }}
                      >
                        Öffnen
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          pickDirectoryAsTarget(dir.fullPath, dir.name);
                          onChangeLibName(dir.name);
                        }}
                      >
                        Auswählen
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-1.5 text-xs sn-text-muted">
                Keine Unterordner ({String(browseData?.audioFileCount ?? 0)}{' '}
                direkte Audiodateien).
              </p>
            )}
          </div>

          <form
            onSubmit={handleManualSubmit}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            noValidate
          >
            <div className="sm:col-span-5">
              <Input
                label="Name der Mediathek"
                placeholder="Lossless Archiv"
                value={newLibName}
                onChange={(e) => {
                  onChangeLibName(e.target.value);
                }}
              />
            </div>
            <div className="sm:col-span-7">
              <Input
                label="Ordnerpfad"
                placeholder={browseData?.mediaRoot ?? '/music'}
                value={newLibPath}
                onChange={(e) => {
                  onChangeLibPath(e.target.value);
                }}
              />
            </div>
            <div className="sm:col-span-12 flex justify-end">
              <Button
                type="submit"
                variant="primary"
                disabled={isAddingManual}
                className="w-full sm:w-auto"
              >
                {isAddingManual ? 'Verbinde…' : 'Mediathek verbinden'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {libraries.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold sn-text-muted">
            Verbundene Mediatheken ({String(libraries.length)})
          </p>
          <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] text-xs max-h-28 overflow-y-auto">
            {libraries.map((lib) => (
              <li
                key={lib.id}
                className="flex items-center justify-between px-3.5 py-2 gap-2"
              >
                <span className="font-semibold sn-text-primary flex items-center gap-1.5 truncate">
                  <CheckIcon className="w-3.5 h-3.5 text-[var(--sn-success)] shrink-0" />
                  <span className="truncate">{lib.name}</span>
                </span>
                <span className="sn-text-muted truncate sn-tabular">
                  {lib.rootPath}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {stepError ? (
        <p
          role="alert"
          className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
        >
          {stepError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ChevronLeftIcon className="w-4 h-4 shrink-0" />
          Zurück
        </Button>

        {libraries.length > 0 ? (
          <Button variant="primary" onClick={onContinue}>
            Weiter
            <ChevronRightIcon className="w-4 h-4 shrink-0" />
          </Button>
        ) : (
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onContinue}>
              Später einbinden
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
