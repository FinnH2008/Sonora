import type {
  Album,
  AlbumReleaseType,
  AudioCodec,
  AudioQualityFilter,
  CatalogSortBy,
  Track,
} from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  MetadataEditorModal,
  type MetadataEditorTarget,
} from '../../components/MetadataEditorModal.js';
import { HardwareThemedCastButton } from '../remote/UpnpCastDrawer.js';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  launchCoverFlight,
  peekCoverFlightKey,
  useCoverFlightTarget,
} from '../../components/CoverFlight.js';
import { TabPanelTransition } from '../../components/MotionPrimitives.js';
import {
  CheckCircleIcon,
  ChevronLeftIcon,
  DownloadIcon,
  EditIcon,
  FilterIcon,
  HeartIcon,
  MoreHorizontalIcon,
  PlayIcon,
  QueueListIcon,
  RadioIcon,
  ShuffleIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  isTrackHiRes,
  List,
  Sheet,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { formatDurationSeconds } from '../../design-system/theme.js';
import {
  cacheTrackOffline,
  isOfflineCacheSupported,
} from '../../player/offline-cache.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { loadCatalogSortPrefs, saveCatalogSortPrefs } from '../../prefs.js';
import { localizeCatalogLabel } from '../../utils/i18n.js';
import { fetchAllPaginated } from '../../utils/pagination.js';
import type { CatalogSharedProps } from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

const GENRE_PREVIEW_LIMIT = 14;

const QUALITY_FILTERS: ReadonlyArray<{
  id: '' | AudioQualityFilter;
  label: string;
}> = [
  { id: '', label: 'Alle Qualitäten' },
  { id: 'hires', label: 'Hi-Res' },
  { id: 'lossless', label: 'Lossless' },
  { id: 'lossy', label: 'Komprimiert' },
];

const RELEASE_TYPE_FILTERS: ReadonlyArray<{
  id: '' | AlbumReleaseType;
  label: string;
}> = [
  { id: '', label: 'Alle Formate' },
  { id: 'album', label: 'Album' },
  { id: 'ep', label: 'EP' },
  { id: 'single', label: 'Single' },
  { id: 'live', label: 'Live' },
  { id: 'compilation', label: 'Compilation' },
  { id: 'soundtrack', label: 'Soundtrack' },
];

function formatReleaseTypeLabelDe(
  releaseType: AlbumReleaseType | undefined,
  isCompilation: boolean,
): string {
  if (releaseType) {
    switch (releaseType) {
      case 'album':
        return 'Album';
      case 'ep':
        return 'EP';
      case 'single':
        return 'Single';
      case 'live':
        return 'Live';
      case 'compilation':
        return 'Compilation';
      case 'soundtrack':
        return 'Soundtrack';
    }
  }
  return isCompilation ? 'Compilation' : 'Album';
}

function shuffleTracks<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    const swap = copy[j];
    if (tmp !== undefined && swap !== undefined) {
      copy[i] = swap;
      copy[j] = tmp;
    }
  }
  return copy;
}

export function AlbumsView(
  props: CatalogSharedProps & {
    selectedAlbumId: string | null;
    onClearSelectedAlbum: () => void;
  },
) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const {
    albums,
    genres,
    isLoading: isCatalogLoading,
    isError: isCatalogError,
    error: catalogError,
    refetch: refetchCatalog,
    artistById,
    buildTrackMetaMap,
  } = useCatalogLookup(props.libraryId, { includeTracks: false });

  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [isAlbumMenuOpen, setIsAlbumMenuOpen] = useState(false);
  const [albumSearch, setAlbumSearch] = useState('');
  const [debouncedAlbumSearch, setDebouncedAlbumSearch] = useState('');
  const [albumSortBy, setAlbumSortBy] = useState<CatalogSortBy>(
    () => loadCatalogSortPrefs().albumsSort,
  );
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [selectedReleaseType, setSelectedReleaseType] = useState<
    '' | AlbumReleaseType
  >('');
  const [selectedQuality, setSelectedQuality] = useState<
    '' | AudioQualityFilter
  >('');
  const [selectedCodec, setSelectedCodec] = useState<'' | AudioCodec>('');
  const [compilationFilter, setCompilationFilter] = useState<
    'all' | 'albums' | 'compilations'
  >('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [isSavingAlbumOffline, setIsSavingAlbumOffline] = useState(false);
  const [metadataTarget, setMetadataTarget] =
    useState<MetadataEditorTarget | null>(null);

  const codecsQuery = useQuery({
    queryKey: ['catalog', 'codecs', props.libraryId ?? 'all'],
    queryFn: () => sonoraApi.listCodecs(props.libraryId),
    staleTime: 60_000,
  });
  const availableCodecs = codecsQuery.data?.codecs ?? [];

  // Debounce albumSearch (250ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedAlbumSearch(albumSearch.trim());
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [albumSearch]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const album of albums) {
      if (album.releaseYear !== null && album.releaseYear !== undefined) {
        years.add(album.releaseYear);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [albums]);

  async function handleStartAlbumRadio(album: Album) {
    try {
      const radio = await sonoraApi.getAlbumRadio(album.id, 25);
      const radioTracks = radio.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, buildTrackMetaMap(radioTracks));
        pushToast(
          `Album-Radio gestartet: „${localizeCatalogLabel(album.title)}“ (${String(radioTracks.length)} Titel)`,
          'success',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Album-Radio konnte nicht gestartet werden',
        'danger',
      );
    }
  }

  async function handleSaveAlbumOffline(album: Album, albumTracks: Track[]) {
    if (!isOfflineCacheSupported()) {
      pushToast(
        'Offline-Speicher wird in dieser Browser-Umgebung nicht unterstützt',
        'info',
      );
      return;
    }
    if (albumTracks.length === 0) return;
    setIsSavingAlbumOffline(true);
    try {
      const coverUrl = album.coverArtPath
        ? sonoraApi.getCoverUrl(album.id, '512')
        : undefined;
      let cachedCount = 0;
      for (const t of albumTracks) {
        const streamUrl = sonoraApi.getStreamUrl(t.id, {
          format: player.streamFormat,
        });
        const ok = await cacheTrackOffline(t.id, streamUrl, coverUrl);
        if (ok) cachedCount += 1;
      }
      pushToast(
        cachedCount > 0
          ? `Album „${localizeCatalogLabel(album.title)}“ offline gespeichert (${String(cachedCount)} Titel)`
          : 'Album konnte nicht offline gespeichert werden',
        cachedCount > 0 ? 'success' : 'danger',
      );
    } finally {
      setIsSavingAlbumOffline(false);
    }
  }

  const parsedYear =
    selectedYear.trim().length > 0 ? Number(selectedYear) : undefined;
  const isCompilationParam =
    compilationFilter === 'all'
      ? undefined
      : compilationFilter === 'compilations';

  const isDefaultFilterState =
    !selectedGenre &&
    !debouncedAlbumSearch &&
    albumSortBy === 'alphabetical' &&
    !selectedYear.trim() &&
    !selectedReleaseType &&
    !selectedQuality &&
    !selectedCodec &&
    compilationFilter === 'all';

  const filteredAlbumsQuery = useQuery({
    queryKey: [
      'catalog',
      'albums',
      props.libraryId ?? 'all',
      {
        genreId: selectedGenre,
        q: debouncedAlbumSearch,
        sortBy: albumSortBy,
        year: parsedYear ?? null,
        releaseType: selectedReleaseType || null,
        quality: selectedQuality || null,
        codec: selectedCodec || null,
        compilationFilter,
      },
    ],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listAlbums({
          limit: 100,
          cursor,
          libraryId: props.libraryId,
          genreId: selectedGenre || undefined,
          q: debouncedAlbumSearch || undefined,
          year: Number.isFinite(parsedYear) ? parsedYear : undefined,
          releaseType: selectedReleaseType || undefined,
          quality: selectedQuality || undefined,
          codec: selectedCodec || undefined,
          isCompilation: isCompilationParam,
          sortBy: albumSortBy,
        }),
      ),
    enabled: !isDefaultFilterState,
  });

  const albumDetailQuery = useQuery({
    queryKey: ['catalog', 'album', props.selectedAlbumId],
    queryFn: () =>
      props.selectedAlbumId
        ? sonoraApi.getAlbum(props.selectedAlbumId)
        : Promise.resolve(null),
    enabled: Boolean(props.selectedAlbumId),
  });
  const detailCoverRef = useCoverFlightTarget<HTMLDivElement>(
    props.selectedAlbumId && albumDetailQuery.data
      ? `album-${props.selectedAlbumId}`
      : null,
  );

  const rawDisplayedAlbums = isDefaultFilterState
    ? albums
    : (filteredAlbumsQuery.data?.items ?? []);
  const displayedAlbums = useMemo(() => {
    const mapped = rawDisplayedAlbums.map((al) => ({
      ...al,
      title: localizeCatalogLabel(al.title),
    }));
    if (!selectedReleaseType) return mapped;
    return mapped.filter((al) => {
      const effectiveType =
        al.releaseType ?? (al.isCompilation ? 'compilation' : 'album');
      return effectiveType === selectedReleaseType;
    });
  }, [rawDisplayedAlbums, selectedReleaseType]);

  const activeView = (() => {
    if (props.selectedAlbumId && albumDetailQuery.isLoading) {
      return (
        <div className="space-y-8">
          <button
            type="button"
            onClick={props.onClearSelectedAlbum}
            className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            <span>Alben</span>
          </button>
          <div className="flex flex-col sm:flex-row sm:items-end gap-6">
            <Skeleton className="w-48 h-48 sm:w-60 sm:h-60 rounded-2xl shrink-0" />
            <div className="flex-1 space-y-3">
              <Skeleton variant="title" />
              <Skeleton variant="line" count={2} />
            </div>
          </div>
          <Skeleton variant="row" count={6} />
        </div>
      );
    }

    if (props.selectedAlbumId && albumDetailQuery.isError) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={props.onClearSelectedAlbum}
            className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            <span>Alben</span>
          </button>
          <ErrorState
            title="Album konnte nicht geladen werden"
            message={
              albumDetailQuery.error instanceof Error
                ? albumDetailQuery.error.message
                : undefined
            }
            onRetry={() => {
              void albumDetailQuery.refetch();
            }}
          />
        </div>
      );
    }

    if (props.selectedAlbumId && albumDetailQuery.data) {
      const { album, artists, tracks } = albumDetailQuery.data;
      const metaByTrackId = buildTrackMetaMap(tracks);
      const displayAlbumTitle = localizeCatalogLabel(album.title);
      const isFav = props.favoriteAlbumIds.has(album.id);
      const artistNames =
        artists.map((a) => localizeCatalogLabel(a.artistName)).join(', ') ||
        'Unbekannter Künstler';
      const hasHiResTrack = tracks.some((t) => isTrackHiRes(t));
      const releaseTypeLabel = formatReleaseTypeLabelDe(
        album.releaseType,
        album.isCompilation,
      );
      const totalDurationSec = Math.round(
        tracks.reduce((sum, t) => sum + t.durationMs, 0) / 1000,
      );
      const totalDurationLabel = formatDurationSeconds(totalDurationSec);

      // Group tracks by discNumber for multi-disc releases
      const discsMap = new Map<number, Track[]>();
      for (const t of tracks) {
        const d = t.discNumber || 1;
        const list = discsMap.get(d) ?? [];
        list.push(t);
        discsMap.set(d, list);
      }
      const discNumbers = Array.from(discsMap.keys()).sort((a, b) => a - b);

      return (
        <div className="space-y-8">
          <div>
            <button
              type="button"
              onClick={props.onClearSelectedAlbum}
              className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
            >
              <ChevronLeftIcon className="w-4 h-4" />
              <span>Alben</span>
            </button>
          </div>

          <section className="flex flex-col sm:flex-row items-center sm:items-end gap-5 sm:gap-8">
            <div ref={detailCoverRef} data-flight className="shrink-0">
              <Cover
                title={displayAlbumTitle}
                subtitle={artistNames}
                src={
                  album.coverArtPath
                    ? sonoraApi.getCoverUrl(album.id, '512')
                    : null
                }
                size="lg"
                className="w-48 h-48 sm:w-56 sm:h-56 rounded-xl shadow-[var(--sn-elevation-2)] shrink-0"
              />
            </div>

            <div className="space-y-3 w-full flex-1 min-w-0 text-center sm:text-left">
              <div className="space-y-1">
                <h1 className="sn-text-primary text-2xl sm:text-4xl font-bold tracking-tight break-words">
                  {displayAlbumTitle}
                </h1>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-1.5 text-base sm:text-lg font-medium sn-text-primary">
                  {artists.length > 0 ? (
                    artists.map((artistCredit, idx) => (
                      <span
                        key={artistCredit.artistId}
                        className="inline-flex items-center"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            props.onSelectArtist(artistCredit.artistId);
                          }}
                          className="hover:underline text-left cursor-pointer"
                        >
                          {localizeCatalogLabel(artistCredit.artistName)}
                        </button>
                        {idx < artists.length - 1 ? (
                          <span className="sn-text-muted">,</span>
                        ) : null}
                      </span>
                    ))
                  ) : (
                    <span>{artistNames}</span>
                  )}
                </div>
                <p className="text-sm sn-text-muted sn-tabular">
                  {[
                    releaseTypeLabel,
                    album.releaseYear ? String(album.releaseYear) : null,
                    `${String(tracks.length)} Titel`,
                    totalDurationLabel,
                    hasHiResTrack ? 'Lossless' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>

              <div className="flex items-center justify-center sm:justify-start gap-2">
                <Button
                  variant="primary"
                  disabled={tracks.length === 0}
                  onClick={() => {
                    player.playTrackList(tracks, 0, metaByTrackId);
                  }}
                >
                  <PlayIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Abspielen</span>
                </Button>
                <Button
                  variant="secondary"
                  disabled={tracks.length === 0}
                  onClick={() => {
                    player.playTrackList(
                      shuffleTracks(tracks),
                      0,
                      metaByTrackId,
                    );
                  }}
                >
                  <ShuffleIcon className="w-4 h-4 shrink-0" />
                  <span>Zufall</span>
                </Button>
                <IconButton
                  label={isFav ? 'Aus Favoriten entfernen' : 'Zu Favoriten'}
                  active={isFav}
                  onClick={() => {
                    props.onToggleFavorite('album', album.id);
                  }}
                >
                  <HeartIcon filled={isFav} className="w-5 h-5" />
                </IconButton>
                <IconButton
                  label="Weitere Aktionen"
                  onClick={() => {
                    setIsAlbumMenuOpen(true);
                  }}
                >
                  <MoreHorizontalIcon className="w-5 h-5" />
                </IconButton>
              </div>
            </div>
          </section>

          <Sheet
            open={isAlbumMenuOpen}
            onClose={() => {
              setIsAlbumMenuOpen(false);
            }}
            title={displayAlbumTitle}
            subtitle={artistNames}
          >
            <div className="p-1.5">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => {
                  setIsAlbumMenuOpen(false);
                  player.enqueueMany(tracks, metaByTrackId);
                }}
                className="w-full flex items-center gap-3 h-11 px-3 rounded-md text-sm sn-text-primary hover:bg-[var(--sn-bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <QueueListIcon className="w-4 h-4 sn-text-secondary" />
                Zur Warteschlange hinzufügen
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => {
                  setIsAlbumMenuOpen(false);
                  void handleStartAlbumRadio(album);
                }}
                className="w-full flex items-center gap-3 h-11 px-3 rounded-md text-sm sn-text-primary hover:bg-[var(--sn-bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <RadioIcon className="w-4 h-4 sn-text-secondary" />
                Radio zu diesem Album
              </button>
              {tracks.length > 0 ? (
                <a
                  href={sonoraApi.getAlbumDownloadUrl(album.id)}
                  download={`${album.title}.zip`}
                  onClick={() => {
                    setIsAlbumMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-3 h-11 px-3 rounded-md text-sm sn-text-primary hover:bg-[var(--sn-bg-hover)] disabled:opacity-50 cursor-pointer"
                >
                  <DownloadIcon className="w-4 h-4 sn-text-secondary" />
                  Als ZIP herunterladen
                </a>
              ) : null}
              <button
                type="button"
                disabled={tracks.length === 0 || isSavingAlbumOffline}
                onClick={() => {
                  setIsAlbumMenuOpen(false);
                  void handleSaveAlbumOffline(album, tracks);
                }}
                className="w-full flex items-center gap-3 h-11 px-3 rounded-md text-sm sn-text-primary hover:bg-[var(--sn-bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <CheckCircleIcon className="w-4 h-4 sn-text-secondary" />
                {isSavingAlbumOffline
                  ? 'Wird offline gespeichert …'
                  : 'Offline verfügbar machen'}
              </button>
              {props.isAdmin ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsAlbumMenuOpen(false);
                    setMetadataTarget({ kind: 'album', album });
                  }}
                  className="w-full flex items-center gap-3 h-11 px-3 rounded-md text-sm sn-text-primary hover:bg-[var(--sn-bg-hover)] disabled:opacity-50 cursor-pointer"
                >
                  <EditIcon className="w-4 h-4 sn-text-secondary" />
                  Metadaten bearbeiten
                </button>
              ) : null}
              {tracks.length > 0 ? (
                <div className="px-1.5 pt-2 mt-1 border-t border-[var(--sn-border-subtle)]">
                  <HardwareThemedCastButton
                    target={{
                      kind: 'queue',
                      trackIds: tracks.map((t) => t.id),
                      startIndex: 0,
                      label: `Album: ${album.title}`,
                    }}
                  />
                </div>
              ) : null}
            </div>
          </Sheet>

          {discNumbers.map((discNum) => {
            const discTracks = discsMap.get(discNum) ?? [];
            return (
              <section key={discNum} className="space-y-2">
                {discNumbers.length > 1 ? (
                  <h2 className="sn-text-secondary text-sm font-medium px-3">
                    CD {String(discNum)}
                  </h2>
                ) : null}
                <List ariaLabel={`${displayAlbumTitle} CD ${String(discNum)}`}>
                  {discTracks.map((track) => {
                    const overallIdx = tracks.findIndex(
                      (t) => t.id === track.id,
                    );
                    return (
                      <TrackRow
                        key={track.id}
                        index={track.trackNumber ?? overallIdx + 1}
                        title={track.title}
                        artist={artistNames}
                        album={displayAlbumTitle}
                        durationSeconds={Math.max(
                          1,
                          Math.round(track.durationMs / 1000),
                        )}
                        coverSrc={
                          track.coverArtPath || album.coverArtPath
                            ? sonoraApi.getCoverUrl(
                                track.albumId ?? track.id,
                                '128',
                              )
                            : null
                        }
                        codec={track.codec}
                        sampleRateHz={track.sampleRateHz}
                        bitsPerSample={track.bitsPerSample}
                        showInlineQualityBadge={false}
                        showFormatChip={false}
                        isPlaying={player.currentItem?.track.id === track.id}
                        isFavorite={props.favoriteTrackIds.has(track.id)}
                        onPlay={() => {
                          player.playTrackList(
                            tracks,
                            Math.max(0, overallIdx),
                            metaByTrackId,
                          );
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
                    );
                  })}
                </List>
              </section>
            );
          })}

          <TrackActionSheet
            track={actionTrack}
            artistCredit={artistNames}
            albumTitle={displayAlbumTitle}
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

          <MetadataEditorModal
            open={Boolean(metadataTarget)}
            target={metadataTarget}
            onClose={() => {
              setMetadataTarget(null);
            }}
            onSaved={() => {
              void albumDetailQuery.refetch();
            }}
          />
        </div>
      );
    }

    const secondaryFilterCount =
      (selectedGenre ? 1 : 0) +
      (selectedYear ? 1 : 0) +
      (selectedCodec ? 1 : 0) +
      (compilationFilter !== 'all' ? 1 : 0);
    const hasActiveFilters =
      secondaryFilterCount > 0 ||
      Boolean(debouncedAlbumSearch) ||
      Boolean(selectedReleaseType) ||
      Boolean(selectedQuality);
    const hasSecondaryControls =
      availableYears.length > 0 ||
      genres.length > 0 ||
      availableCodecs.length > 0;
    const displayedGenres = showAllGenres
      ? genres
      : genres.slice(0, GENRE_PREVIEW_LIMIT);
    const isErrorState = isDefaultFilterState
      ? isCatalogError
      : filteredAlbumsQuery.isError;
    const activeError = isDefaultFilterState
      ? catalogError
      : filteredAlbumsQuery.error;
    const isLoadingState = isDefaultFilterState
      ? isCatalogLoading && albums.length === 0
      : filteredAlbumsQuery.isLoading && displayedAlbums.length === 0;

    return (
      <div className="space-y-6">
        <div className="space-y-4">
          <div>
            <h1 className="sn-title-lg">Alben</h1>
            <p className="sn-text-muted sn-tabular text-xs mt-0.5">
              {String(displayedAlbums.length)} Alben
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              label="Alben filtern"
              hideLabel
              wrapperClassName="flex-1 min-w-[12rem]"
              type="search"
              placeholder="Album oder Künstler…"
              value={albumSearch}
              onChange={(e) => {
                setAlbumSearch(e.target.value);
              }}
            />

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="sr-only">Sortierung</span>
              <select
                aria-label="Alben sortieren"
                value={albumSortBy}
                onChange={(e) => {
                  const next = e.target.value as CatalogSortBy;
                  setAlbumSortBy(next);
                  saveCatalogSortPrefs({ albumsSort: next });
                }}
                className="sn-input min-h-[2.5rem] text-sm"
              >
                <option value="alphabetical">Alphabetisch (A–Z)</option>
                <option value="recent">Zuletzt hinzugefügt</option>
                <option value="year">Erscheinungsjahr</option>
                <option value="most_played">Meistgespielt</option>
                <option value="quality">Audioqualität (Hi-Res)</option>
              </select>
            </label>

            {hasSecondaryControls || secondaryFilterCount > 0 ? (
              <button
                type="button"
                aria-expanded={filtersOpen}
                onClick={() => {
                  setFiltersOpen((prev) => !prev);
                }}
                className={`sn-btn min-h-[2.5rem] ${
                  filtersOpen || secondaryFilterCount > 0
                    ? 'sn-btn-primary'
                    : 'sn-btn-secondary'
                }`}
              >
                <FilterIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Filter</span>
                {secondaryFilterCount > 0 ? (
                  <span className="sn-tabular rounded-full bg-black/25 px-1.5 py-0.5 text-[10px] font-bold">
                    {String(secondaryFilterCount)}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
        </div>

        {/* Audio Quality & Release Type Filter Chips */}
        <div className="space-y-2">
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
            role="group"
            aria-label="Nach Audioqualität filtern"
          >
            {QUALITY_FILTERS.map((chip) => {
              const selected = selectedQuality === chip.id;
              return (
                <button
                  key={chip.id || 'all-quality'}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setSelectedQuality(chip.id);
                  }}
                  className={`sn-filter-pill shrink-0 ${
                    selected ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedGenre('');
                  setAlbumSearch('');
                  setDebouncedAlbumSearch('');
                  setSelectedYear('');
                  setSelectedReleaseType('');
                  setSelectedQuality('');
                  setSelectedCodec('');
                  setCompilationFilter('all');
                }}
                className="sn-filter-pill shrink-0 border-brand/40 text-brand hover:bg-brand/10"
              >
                Zurücksetzen ×
              </button>
            ) : null}
          </div>

          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
            role="group"
            aria-label="Nach Veröffentlichungstyp filtern"
          >
            {RELEASE_TYPE_FILTERS.map((chip) => {
              const selected = selectedReleaseType === chip.id;
              return (
                <button
                  key={chip.id || 'all'}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setSelectedReleaseType(chip.id);
                  }}
                  className={`sn-filter-pill shrink-0 ${
                    selected ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Secondary Filter Panel (Year, Codec, Format, Genre) */}
        <AnimatePresence initial={false}>
          {filtersOpen ? (
            <motion.section
              key="albums-filter-drawer"
              aria-label="Erweiterte Albumfilter"
              initial={
                prefersReducedMotion ? false : { opacity: 0, y: -8, height: 0 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, y: 0, height: 'auto' }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: -8, height: 0 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
              }
              className="sn-surface overflow-hidden p-4 space-y-4"
            >
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap items-end gap-3">
                  {availableCodecs.length > 0 ? (
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="sn-text-secondary font-medium">
                        Audio-Codec
                      </span>
                      <select
                        aria-label="Nach Audio-Codec filtern"
                        value={selectedCodec}
                        onChange={(e) => {
                          setSelectedCodec(e.target.value as '' | AudioCodec);
                        }}
                        className="sn-input min-h-[2.5rem] text-sm"
                      >
                        <option value="">Alle Codecs</option>
                        {availableCodecs.map((c) => (
                          <option key={c.codec} value={c.codec}>
                            {c.label} ({String(c.albumCount)})
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  {availableYears.length > 0 ? (
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="sn-text-secondary font-medium">
                        Jahr
                      </span>
                      <select
                        aria-label="Nach Jahr filtern"
                        value={selectedYear}
                        onChange={(e) => {
                          setSelectedYear(e.target.value);
                        }}
                        className="sn-input min-h-[2.5rem] text-sm"
                      >
                        <option value="">Alle Jahre</option>
                        {availableYears.map((yr) => (
                          <option key={yr} value={String(yr)}>
                            {String(yr)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="sn-text-secondary font-medium">
                      Format
                    </span>
                    <select
                      aria-label="Nach Veröffentlichungstyp filtern"
                      value={compilationFilter}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCompilationFilter(
                          v === 'albums' || v === 'compilations' ? v : 'all',
                        );
                      }}
                      className="sn-input min-h-[2.5rem] text-sm"
                    >
                      <option value="all">Alben &amp; Sampler</option>
                      <option value="albums">Nur Alben</option>
                      <option value="compilations">Nur Sampler</option>
                    </select>
                  </label>
                </div>

                {hasActiveFilters ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSelectedGenre('');
                      setAlbumSearch('');
                      setDebouncedAlbumSearch('');
                      setSelectedYear('');
                      setSelectedReleaseType('');
                      setSelectedQuality('');
                      setSelectedCodec('');
                      setCompilationFilter('all');
                    }}
                  >
                    Filter zurücksetzen
                  </Button>
                ) : null}
              </div>

              {genres.length > 0 ? (
                <div className="space-y-2">
                  <p className="sn-text-secondary text-xs font-medium">Genre</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={selectedGenre === ''}
                      onClick={() => {
                        setSelectedGenre('');
                      }}
                      className={`sn-filter-pill ${
                        selectedGenre === '' ? 'sn-filter-pill--active' : ''
                      }`}
                    >
                      Alle Genres
                    </button>
                    {displayedGenres.map((g) => {
                      const selected = selectedGenre === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setSelectedGenre(g.id);
                          }}
                          className={`sn-filter-pill ${
                            selected ? 'sn-filter-pill--active' : ''
                          }`}
                        >
                          {g.name}
                        </button>
                      );
                    })}
                    {genres.length > GENRE_PREVIEW_LIMIT ? (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setShowAllGenres((prev) => !prev);
                        }}
                      >
                        {showAllGenres
                          ? 'Weniger Genres'
                          : `+${String(genres.length - GENRE_PREVIEW_LIMIT)} weitere`}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </motion.section>
          ) : null}
        </AnimatePresence>

        {isErrorState ? (
          <ErrorState
            title="Alben konnten nicht geladen werden"
            message={
              activeError instanceof Error ? activeError.message : undefined
            }
            onRetry={() => {
              if (isDefaultFilterState) {
                refetchCatalog();
              } else {
                void filteredAlbumsQuery.refetch();
              }
            }}
          />
        ) : isLoadingState ? (
          <div className="sn-grid-cards">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
          </div>
        ) : displayedAlbums.length === 0 ? (
          <EmptyState
            title="Keine Alben gefunden"
            description={
              hasActiveFilters
                ? 'Passe die aktiven Filter an oder setze die Auswahl zurück.'
                : 'Scanne deine Mediathek oder binde unter „Verwaltung“ einen Musikordner ein.'
            }
            action={
              hasActiveFilters
                ? {
                    label: 'Alle Filter zurücksetzen',
                    onClick: () => {
                      setSelectedGenre('');
                      setAlbumSearch('');
                      setDebouncedAlbumSearch('');
                      setSelectedYear('');
                      setSelectedReleaseType('');
                      setCompilationFilter('all');
                    },
                  }
                : props.isAdmin && props.onOpenAdmin
                  ? {
                      label: 'Musikordner einbinden',
                      onClick: props.onOpenAdmin,
                    }
                  : undefined
            }
          />
        ) : (
          <div className="sn-grid-cards">
            {displayedAlbums.map((album, idx) => {
              const displayTitle = localizeCatalogLabel(album.title);
              const rawArtist = album.albumArtistId
                ? artistById.get(album.albumArtistId)?.name
                : undefined;
              const albumArtist = rawArtist
                ? localizeCatalogLabel(rawArtist)
                : undefined;

              return (
                <div
                  key={album.id}
                  className={`sn-card-enter sn-card-lift sn-cover-card group ${
                    idx >= 8 ? 'sn-deferred-card' : ''
                  }`}
                >
                  <div className="sn-cover-frame w-full bg-studio-elevated">
                    <button
                      type="button"
                      onClick={(event) => {
                        launchCoverFlight(
                          `album-${album.id}`,
                          event.currentTarget,
                        );
                        props.onSelectAlbum(album.id);
                      }}
                      aria-label={`Album ${displayTitle} öffnen`}
                      className="block w-full h-full cursor-pointer text-left"
                    >
                      <Cover
                        title={displayTitle}
                        subtitle={
                          albumArtist ??
                          (album.releaseYear
                            ? String(album.releaseYear)
                            : 'Album')
                        }
                        src={
                          album.coverArtPath
                            ? sonoraApi.getCoverUrl(album.id, '256')
                            : null
                        }
                        size="fill"
                        className="rounded-none"
                      />
                    </button>
                    <button
                      type="button"
                      aria-label={`Album ${displayTitle} abspielen`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void sonoraApi
                          .getAlbum(album.id)
                          .then((detail) => {
                            if (detail.tracks.length > 0) {
                              player.playTrackList(
                                detail.tracks,
                                0,
                                buildTrackMetaMap(detail.tracks),
                              );
                            } else {
                              props.onSelectAlbum(album.id);
                            }
                          })
                          .catch(() => {
                            props.onSelectAlbum(album.id);
                          });
                      }}
                      className="sn-hover-reveal sn-force-white absolute bottom-3 right-3 z-10 w-11 h-11 rounded-full bg-black/75 hover:bg-brand text-white hover:text-[var(--sn-accent-contrast)] flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300 cursor-pointer"
                    >
                      <PlayIcon className="w-4 h-4 ml-0.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      props.onSelectAlbum(album.id);
                    }}
                    className="min-w-0 text-left cursor-pointer"
                  >
                    <h2 className="sn-text-primary truncate text-[14px] font-medium leading-snug">
                      {displayTitle}
                    </h2>
                    <p className="sn-text-muted truncate text-[13px]">
                      {albumArtist ?? 'Unbekannter Künstler'}
                      {album.releaseYear
                        ? ` · ${String(album.releaseYear)}`
                        : ''}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  })();

  return (
    <TabPanelTransition
      activeKey={props.selectedAlbumId ?? 'grid'}
      direction={
        props.selectedAlbumId
          ? peekCoverFlightKey() === `album-${props.selectedAlbumId}`
            ? 'fade'
            : 'forward'
          : 'back'
      }
    >
      {activeView}
    </TabPanelTransition>
  );
}
