import type { Album, CatalogSortBy, Track } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  ChevronLeftIcon,
  FilterIcon,
  HeartIcon,
  PlayIcon,
  RadioIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  Input,
  isTrackHiRes,
  List,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { fetchAllPaginated } from '../../utils/pagination.js';
import type { CatalogSharedProps } from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

const GENRE_PREVIEW_LIMIT = 14;

export function AlbumsView(
  props: CatalogSharedProps & {
    selectedAlbumId: string | null;
    onClearSelectedAlbum: () => void;
  },
) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const { albums, genres, artistById, metaByTrackId } = useCatalogLookup(
    props.libraryId,
  );
  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [albumSearch, setAlbumSearch] = useState('');
  const [albumSortBy, setAlbumSortBy] = useState<CatalogSortBy>('alphabetical');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [compilationFilter, setCompilationFilter] = useState<
    'all' | 'albums' | 'compilations'
  >('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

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
        player.playTrackList(radioTracks, 0, metaByTrackId);
        pushToast(
          `Album-Radio gestartet: „${album.title}“ (${String(radioTracks.length)} Titel)`,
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

  const trimmedAlbumSearch = albumSearch.trim();
  const parsedYear =
    selectedYear.trim().length > 0 ? Number(selectedYear) : undefined;
  const isCompilationParam =
    compilationFilter === 'all'
      ? undefined
      : compilationFilter === 'compilations';

  const filteredAlbumsQuery = useQuery({
    queryKey: [
      'catalog',
      'albums',
      props.libraryId ?? 'all',
      {
        genreId: selectedGenre,
        q: trimmedAlbumSearch,
        sortBy: albumSortBy,
        year: parsedYear ?? null,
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
          q: trimmedAlbumSearch || undefined,
          year: Number.isFinite(parsedYear) ? parsedYear : undefined,
          isCompilation: isCompilationParam,
          sortBy: albumSortBy,
        }),
      ),
  });

  const albumDetailQuery = useQuery({
    queryKey: ['catalog', 'album', props.selectedAlbumId],
    queryFn: () =>
      props.selectedAlbumId
        ? sonoraApi.getAlbum(props.selectedAlbumId)
        : Promise.resolve(null),
    enabled: Boolean(props.selectedAlbumId),
  });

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
    const tint = resolveArtworkTintFromString(album.title);
    const isFav = props.favoriteAlbumIds.has(album.id);
    const artistNames =
      artists.map((a) => a.artistName).join(', ') || 'Sonora Künstler';
    const hasHiResTrack = tracks.some((t) => isTrackHiRes(t));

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

        {/* Album Detail Hero */}
        <section
          className="sn-hairline-b flex flex-col sm:flex-row items-start sm:items-end gap-6 sm:gap-8 pb-6"
          data-art-tint={tint}
        >
          <Cover
            title={album.title}
            subtitle={artistNames}
            src={
              album.coverArtPath ? sonoraApi.getCoverUrl(album.id, '512') : null
            }
            tint={tint}
            size="lg"
            className="w-48 h-48 sm:w-60 sm:h-60 rounded-2xl shadow-2xl shadow-black/65"
          />

          <div className="space-y-3 flex-1 min-w-0">
            <div>
              <h1 className="sn-text-primary text-2xl sm:text-4xl font-bold tracking-tight">
                {album.title}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-lg sm:text-xl font-semibold text-brand">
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
                        {artistCredit.artistName}
                      </button>
                      {idx < artists.length - 1 ? (
                        <span className="sn-text-muted">,</span>
                      ) : null}
                    </span>
                  ))
                ) : (
                  <span>Sonora Künstler</span>
                )}
              </div>
              <p className="sn-text-muted text-xs font-medium uppercase tracking-wider mt-1.5">
                {album.isCompilation ? 'Sampler' : 'Album'}
                {album.releaseYear
                  ? ` · ${String(album.releaseYear)}`
                  : ''} · {String(tracks.length)} Titel
                {hasHiResTrack ? ' · Lossless' : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Button
                variant="primary"
                disabled={tracks.length === 0}
                onClick={() => {
                  player.playTrackList(tracks, 0, metaByTrackId);
                }}
              >
                <PlayIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Wiedergabe</span>
              </Button>
              <Button
                variant="secondary"
                disabled={tracks.length === 0}
                onClick={() => {
                  void handleStartAlbumRadio(album);
                }}
              >
                <RadioIcon className="w-4 h-4 shrink-0" />
                <span>Radio starten</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  props.onToggleFavorite('album', album.id);
                }}
              >
                <HeartIcon filled={isFav} className="w-4 h-4 shrink-0" />
                <span>{isFav ? 'In Mediathek' : '+ Mediathek'}</span>
              </Button>
            </div>
          </div>
        </section>

        {discNumbers.map((discNum) => {
          const discTracks = discsMap.get(discNum) ?? [];
          return (
            <section key={discNum} className="space-y-2">
              {discNumbers.length > 1 ? (
                <h2 className="sn-text-muted text-xs font-semibold uppercase tracking-wider px-3">
                  CD {String(discNum)}
                </h2>
              ) : null}
              <List ariaLabel={`${album.title} CD ${String(discNum)}`}>
                {discTracks.map((track) => {
                  const overallIdx = tracks.findIndex((t) => t.id === track.id);
                  return (
                    <TrackRow
                      key={track.id}
                      index={track.trackNumber ?? overallIdx + 1}
                      title={track.title}
                      artist={artistNames}
                      album={album.title}
                      durationSeconds={Math.max(
                        1,
                        Math.round(track.durationMs / 1000),
                      )}
                      coverSrc={
                        track.coverArtPath
                          ? sonoraApi.getCoverUrl(track.id, '128')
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
                        pushToast(
                          `„${track.title}“ in die Warteschlange`,
                          'info',
                        );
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
          albumTitle={album.title}
          playlists={props.playlists}
          isFavorite={
            actionTrack ? props.favoriteTrackIds.has(actionTrack.id) : false
          }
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

  const displayedAlbums = filteredAlbumsQuery.data?.items ?? albums;
  const secondaryFilterCount =
    (selectedGenre ? 1 : 0) +
    (selectedYear ? 1 : 0) +
    (compilationFilter !== 'all' ? 1 : 0);
  const hasActiveFilters =
    secondaryFilterCount > 0 || Boolean(trimmedAlbumSearch);
  const hasSecondaryControls = availableYears.length > 0 || genres.length > 0;
  const displayedGenres = showAllGenres
    ? genres
    : genres.slice(0, GENRE_PREVIEW_LIMIT);

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-title-lg">Alben</h1>
          <p className="sn-text-muted sn-tabular text-xs mt-0.5">
            {String(displayedAlbums.length)} Alben
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <Input
            label="Alben filtern"
            type="search"
            placeholder="Album oder Künstler…"
            value={albumSearch}
            onChange={(e) => {
              setAlbumSearch(e.target.value);
            }}
          />

          <label className="flex flex-col gap-1 text-xs">
            <span className="sn-text-secondary font-medium">Sortierung</span>
            <select
              aria-label="Alben sortieren"
              value={albumSortBy}
              onChange={(e) => {
                setAlbumSortBy(e.target.value as CatalogSortBy);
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

      {/* Collapsible Secondary Filter Panel (Year, Format, Genre) */}
      {filtersOpen ? (
        <section
          aria-label="Erweiterte Albumfilter"
          className="sn-surface p-4 space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              {availableYears.length > 0 ? (
                <label className="flex flex-col gap-1 text-xs">
                  <span className="sn-text-secondary font-medium">Jahr</span>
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
                <span className="sn-text-secondary font-medium">Format</span>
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
                  setSelectedYear('');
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
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                    selectedGenre === ''
                      ? 'bg-brand text-[var(--sn-accent-contrast)] font-semibold'
                      : 'border border-[var(--sn-border-subtle)] bg-white/[0.04] text-studio-light hover:bg-white/[0.08]'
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
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                        selected
                          ? 'bg-brand text-[var(--sn-accent-contrast)] font-semibold'
                          : 'border border-[var(--sn-border-subtle)] bg-white/[0.04] text-studio-light hover:bg-white/[0.08]'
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
        </section>
      ) : null}

      {filteredAlbumsQuery.isError ? (
        <ErrorState
          title="Alben konnten nicht geladen werden"
          message={
            filteredAlbumsQuery.error instanceof Error
              ? filteredAlbumsQuery.error.message
              : undefined
          }
          onRetry={() => {
            void filteredAlbumsQuery.refetch();
          }}
        />
      ) : filteredAlbumsQuery.isLoading && albums.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-6">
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
              : 'Scanne deine Mediathek oder binde im Admin Studio einen Musikordner ein.'
          }
          action={
            hasActiveFilters
              ? {
                  label: 'Alle Filter zurücksetzen',
                  onClick: () => {
                    setSelectedGenre('');
                    setAlbumSearch('');
                    setSelectedYear('');
                    setCompilationFilter('all');
                  },
                }
              : props.isAdmin && props.onOpenAdmin
                ? {
                    label: 'Volumes im Admin Studio einbinden',
                    onClick: props.onOpenAdmin,
                  }
                : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-6">
          {displayedAlbums.map((album, idx) => {
            const tint = resolveArtworkTintFromString(album.title);
            const albumArtist = album.albumArtistId
              ? artistById.get(album.albumArtistId)?.name
              : undefined;

            return (
              <div
                key={album.id}
                style={{ animationDelay: `${String(idx * 45)}ms` }}
                className="sn-card-enter sn-card-interactive sn-cover-card group"
              >
                <div className="sn-cover-frame w-full bg-studio-elevated">
                  <button
                    type="button"
                    onClick={() => {
                      props.onSelectAlbum(album.id);
                    }}
                    aria-label={`Album ${album.title} öffnen`}
                    className="block w-full h-full cursor-pointer text-left"
                  >
                    <Cover
                      title={album.title}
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
                      tint={tint}
                      size="fill"
                      className="rounded-none transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                  </button>
                  <button
                    type="button"
                    aria-label={`Album ${album.title} abspielen`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void sonoraApi
                        .getAlbum(album.id)
                        .then((detail) => {
                          if (detail.tracks.length > 0) {
                            player.playTrackList(
                              detail.tracks,
                              0,
                              metaByTrackId,
                            );
                          } else {
                            props.onSelectAlbum(album.id);
                          }
                        })
                        .catch(() => {
                          props.onSelectAlbum(album.id);
                        });
                    }}
                    className="sn-hover-reveal absolute bottom-3 right-3 z-10 w-11 h-11 rounded-full bg-black/65 hover:bg-brand text-[var(--sn-accent-contrast)] backdrop-blur-xl flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300 cursor-pointer"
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
                    {album.title}
                  </h2>
                  <p className="sn-text-muted truncate text-[13px]">
                    {albumArtist ?? 'Sonora Künstler'}
                    {album.releaseYear ? ` · ${String(album.releaseYear)}` : ''}
                  </p>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
