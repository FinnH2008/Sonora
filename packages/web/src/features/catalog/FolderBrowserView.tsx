import type { Track } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { TabPanelTransition } from '../../components/MotionPrimitives.js';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  PlayIcon,
  PlusIcon,
  ShuffleIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  EmptyState,
  ErrorState,
  List,
  Skeleton,
  TrackRow,
} from '../../design-system/components.js';
import { usePlayer } from '../../player/PlayerContext.js';
import type { CatalogSharedProps } from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

function shuffleTracks(items: readonly Track[]): Track[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = copy[i];
    const b = copy[j];
    if (a !== undefined && b !== undefined) {
      copy[i] = b;
      copy[j] = a;
    }
  }
  return copy;
}

export function FolderBrowserView(props: CatalogSharedProps) {
  const player = usePlayer();
  const [currentPath, setCurrentPath] = useState('');
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  useEffect(() => {
    setCurrentPath('');
  }, [props.libraryId]);

  const effectiveQueryLibId = props.libraryId || undefined;
  const foldersQuery = useQuery({
    queryKey: [
      'catalog',
      'folders',
      { libraryId: effectiveQueryLibId ?? 'auto', path: currentPath },
    ],
    queryFn: () =>
      sonoraApi.browseFolders({
        libraryId: effectiveQueryLibId,
        path: currentPath || undefined,
      }),
  });

  const activeLibraryId =
    foldersQuery.data?.selectedLibrary?.id ?? effectiveQueryLibId;
  const { buildTrackMetaMap } = useCatalogLookup(activeLibraryId, {
    includeTracks: false,
  });

  const data = foldersQuery.data;
  const metaByTrackId = useMemo(
    () => buildTrackMetaMap(data?.tracks ?? []),
    [buildTrackMetaMap, data?.tracks],
  );
  const pathSegments = useMemo(
    () =>
      data?.currentPath
        ? data.currentPath.split('/').filter((seg) => seg.length > 0)
        : [],
    [data?.currentPath],
  );

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5">
        <h1 className="sn-title-lg">Ordner</h1>
        <p className="sn-text-secondary text-xs mt-0.5">
          Durchsuche deine eingebundenen Musikordner nach Verzeichnisstruktur
        </p>
      </div>

      {foldersQuery.isError ? (
        <ErrorState
          title="Ordneransicht konnte nicht geladen werden"
          message={
            foldersQuery.error instanceof Error
              ? foldersQuery.error.message
              : undefined
          }
          onRetry={() => {
            void foldersQuery.refetch();
          }}
        />
      ) : foldersQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <div className="sn-grid-tiles gap-3">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        </div>
      ) : !data || data.libraries.length === 0 ? (
        <EmptyState
          title="Noch keine Musikordner eingebunden"
          description="Binde unter „Verwaltung“ ein gemountetes Volume (/music, /media, /mnt) ein und starte einen Scan, um deine Ordnerstruktur zu durchsuchen."
          action={
            props.isAdmin && props.onOpenAdmin
              ? {
                  label: 'Verwaltung öffnen',
                  onClick: props.onOpenAdmin,
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {/* Breadcrumb & Quick Actions */}
          <div className="sn-surface flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
              {data.parentPath !== null ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCurrentPath(data.parentPath ?? '');
                  }}
                >
                  <ChevronLeftIcon className="w-3.5 h-3.5" />
                  <span>Ebene höher</span>
                </Button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setCurrentPath('');
                }}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  pathSegments.length === 0
                    ? 'bg-[var(--sn-accent-soft)] sn-text-accent font-semibold'
                    : 'sn-text-secondary hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-interactive)]'
                }`}
              >
                {data.selectedLibrary?.name ?? 'Stammverzeichnis'}
              </button>
              {pathSegments.map((segment, index) => {
                const targetPath = pathSegments.slice(0, index + 1).join('/');
                const isLast = index === pathSegments.length - 1;
                return (
                  <span
                    key={targetPath}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span className="sn-text-muted" aria-hidden="true">
                      /
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentPath(targetPath);
                      }}
                      className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                        isLast
                          ? 'bg-[var(--sn-accent-soft)] sn-text-accent font-semibold'
                          : 'sn-text-secondary hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-interactive)]'
                      }`}
                    >
                      {segment}
                    </button>
                  </span>
                );
              })}
            </div>

            {data.tracks.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => {
                    player.playTrackList(data.tracks, 0, metaByTrackId);
                  }}
                >
                  <PlayIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Ordner abspielen ({String(data.tracks.length)})</span>
                </Button>
                {data.tracks.length >= 2 ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      player.playTrackList(
                        shuffleTracks(data.tracks),
                        0,
                        metaByTrackId,
                      );
                    }}
                  >
                    <ShuffleIcon className="w-4 h-4 shrink-0" />
                    <span>Zufall</span>
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  onClick={() => {
                    player.enqueueMany(data.tracks, metaByTrackId);
                  }}
                >
                  <PlusIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Alle einreihen</span>
                </Button>
              </div>
            ) : null}
          </div>

          <TabPanelTransition
            activeKey={currentPath || '__root__'}
            className="space-y-6"
          >
            {/* Subfolders */}
            {data.directories.length > 0 ? (
              <section className="space-y-3">
                <h2 className="sn-headline">
                  Unterordner ({String(data.directories.length)})
                </h2>
                <div className="sn-grid-tiles gap-3">
                  {data.directories.map((dir) => (
                    <button
                      key={dir.relativePath}
                      type="button"
                      onClick={() => {
                        setCurrentPath(dir.relativePath);
                      }}
                      className="group sn-surface-interactive sn-card-lift flex items-center justify-between gap-3 p-4 text-left hover:border-[var(--sn-border-strong)] cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/15 border border-[var(--sn-accent)]/25 text-brand"
                          aria-hidden="true"
                        >
                          <FolderIcon className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="sn-text-primary truncate text-sm font-semibold">
                            {dir.name}
                          </p>
                          <p className="sn-text-secondary sn-tabular text-xs">
                            {String(dir.trackCount)} Titel
                            {dir.subdirectoryCount > 0
                              ? ` · ${String(dir.subdirectoryCount)} Ordner`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <ChevronRightIcon className="w-4 h-4 shrink-0 sn-text-muted group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Tracks in Current Folder */}
            {data.tracks.length > 0 ? (
              <section className="space-y-3">
                <h2 className="sn-headline">
                  Titel in diesem Ordner ({String(data.tracks.length)})
                </h2>
                <List ariaLabel="Titel im Ordner">
                  {data.tracks.map((track, idx) => (
                    <TrackRow
                      key={track.id}
                      index={idx + 1}
                      title={track.title}
                      artist={
                        metaByTrackId[track.id]?.artistCredit ??
                        'Unbekannter Künstler'
                      }
                      album={metaByTrackId[track.id]?.albumTitle}
                      coverSrc={
                        track.coverArtPath
                          ? sonoraApi.getCoverUrl(
                              track.albumId ?? track.id,
                              '128',
                            )
                          : null
                      }
                      codec={track.codec}
                      sampleRateHz={track.sampleRateHz}
                      bitsPerSample={track.bitsPerSample}
                      durationSeconds={Math.max(
                        1,
                        Math.round(track.durationMs / 1000),
                      )}
                      showInlineQualityBadge={false}
                      showFormatChip={false}
                      isPlaying={player.currentItem?.track.id === track.id}
                      isFavorite={props.favoriteTrackIds.has(track.id)}
                      onPlay={() => {
                        player.playTrackList(data.tracks, idx, metaByTrackId);
                      }}
                      onToggleFavorite={() => {
                        props.onToggleFavorite('track', track.id);
                      }}
                      onAddToQueue={() => {
                        player.enqueue(track, metaByTrackId[track.id]);
                      }}
                      onPlayNext={() => {
                        player.playNext(track, metaByTrackId[track.id]);
                      }}
                      onOpenMenu={() => {
                        setActionTrack(track);
                      }}
                    />
                  ))}
                </List>
              </section>
            ) : data.directories.length === 0 ? (
              <EmptyState
                title="Dieser Ordner enthält noch keine gescannten Titel"
                description="Lege hier Audiodateien (FLAC, MP3, WAV, M4A, Opus) ab oder starte unter „Verwaltung“ einen neuen Scan."
              />
            ) : null}
          </TabPanelTransition>
        </div>
      )}

      <TrackActionSheet
        track={actionTrack}
        artistCredit={
          actionTrack ? metaByTrackId[actionTrack.id]?.artistCredit : undefined
        }
        albumTitle={
          actionTrack ? metaByTrackId[actionTrack.id]?.albumTitle : undefined
        }
        playlists={props.playlists}
        isFavorite={
          actionTrack ? props.favoriteTrackIds.has(actionTrack.id) : false
        }
        isAdmin={props.isAdmin}
        metaByTrackId={metaByTrackId}
        onClose={() => {
          setActionTrack(null);
        }}
        onToggleFavorite={(trackId) => {
          props.onToggleFavorite('track', trackId);
        }}
        onAddTrackToPlaylist={props.onAddTrackToPlaylist}
        onSelectAlbum={props.onSelectAlbum}
        onSelectArtist={props.onSelectArtist}
      />
    </div>
  );
}
