import type {
  Album,
  AudioCodec,
  AudioQualityFilter,
  Track,
} from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  MetadataEditorModal,
  type MetadataEditorTarget,
} from '../../components/MetadataEditorModal.js';
import {
  TabPanelTransition,
  TiltCoverCard,
} from '../../components/MotionPrimitives.js';
import {
  ChevronLeftIcon,
  EditIcon,
  HeartIcon,
  PlayIcon,
  RadioIcon,
  ShuffleIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  Input,
  List,
  SectionHeader,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { loadCatalogSortPrefs, saveCatalogSortPrefs } from '../../prefs.js';
import { localizeCatalogLabel } from '../../utils/i18n.js';
import { fetchAllPaginated } from '../../utils/pagination.js';
import type { CatalogSharedProps } from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

function shuffleItems<T>(items: readonly T[]): T[] {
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

const ARTIST_QUALITY_FILTERS: ReadonlyArray<{
  id: '' | AudioQualityFilter;
  label: string;
}> = [
  { id: '', label: 'Alle Qualitäten' },
  { id: 'hires', label: 'Hi-Res' },
  { id: 'lossless', label: 'Lossless' },
  { id: 'lossy', label: 'Komprimiert' },
];

export function ArtistsView(
  props: CatalogSharedProps & {
    selectedArtistId: string | null;
    onClearSelectedArtist: () => void;
  },
) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const {
    artists,
    albums,
    tracks,
    isLoading: isCatalogLoading,
    isError: isCatalogError,
    error: catalogError,
    refetch: refetchCatalog,
    metaByTrackId,
  } = useCatalogLookup(props.libraryId);

  const [artistSearch, setArtistSearch] = useState('');
  const [debouncedArtistSearch, setDebouncedArtistSearch] = useState('');
  const [artistSortBy, setArtistSortBy] = useState<'alphabetical' | 'recent'>(
    () =>
      loadCatalogSortPrefs().artistsSort === 'recent'
        ? 'recent'
        : 'alphabetical',
  );
  const [selectedQuality, setSelectedQuality] = useState<
    '' | AudioQualityFilter
  >('');
  const [selectedCodec, setSelectedCodec] = useState<'' | AudioCodec>('');
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [isLaunchingRadio, setIsLaunchingRadio] = useState(false);
  const [metadataTarget, setMetadataTarget] =
    useState<MetadataEditorTarget | null>(null);

  const codecsQuery = useQuery({
    queryKey: ['catalog', 'codecs', props.libraryId ?? 'all'],
    queryFn: () => sonoraApi.listCodecs(props.libraryId),
    staleTime: 60_000,
  });
  const availableCodecs = codecsQuery.data?.codecs ?? [];

  // Debounce artistSearch (250ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedArtistSearch(artistSearch.trim());
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [artistSearch]);

  // Compute per-artist album & track counts from catalog lookup
  const countsByArtistId = useMemo(() => {
    const map = new Map<string, { albumCount: number; trackCount: number }>();
    for (const al of albums) {
      if (!al.albumArtistId) continue;
      const cur = map.get(al.albumArtistId) ?? { albumCount: 0, trackCount: 0 };
      cur.albumCount += 1;
      map.set(al.albumArtistId, cur);
    }
    for (const tr of tracks) {
      if (!tr.primaryArtistId) continue;
      const cur = map.get(tr.primaryArtistId) ?? {
        albumCount: 0,
        trackCount: 0,
      };
      cur.trackCount += 1;
      map.set(tr.primaryArtistId, cur);
    }
    return map;
  }, [albums, tracks]);

  const isDefaultFilterState =
    !debouncedArtistSearch &&
    artistSortBy === 'alphabetical' &&
    !selectedQuality &&
    !selectedCodec;

  const filteredArtistsQuery = useQuery({
    queryKey: [
      'catalog',
      'artists',
      props.libraryId ?? 'all',
      {
        q: debouncedArtistSearch,
        sortBy: artistSortBy,
        quality: selectedQuality || null,
        codec: selectedCodec || null,
      },
    ],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listArtists({
          limit: 100,
          cursor,
          libraryId: props.libraryId,
          q: debouncedArtistSearch || undefined,
          quality: selectedQuality || undefined,
          codec: selectedCodec || undefined,
          sortBy: artistSortBy,
        }),
      ),
    enabled: !isDefaultFilterState,
  });

  const artistDetailQuery = useQuery({
    queryKey: ['catalog', 'artist', props.selectedArtistId],
    queryFn: () =>
      props.selectedArtistId
        ? sonoraApi.getArtist(props.selectedArtistId)
        : Promise.resolve(null),
    enabled: Boolean(props.selectedArtistId),
  });

  const similarArtistsQuery = useQuery({
    queryKey: ['catalog', 'artist', 'similar', props.selectedArtistId],
    queryFn: () =>
      props.selectedArtistId
        ? sonoraApi.getSimilarArtists(props.selectedArtistId, 8)
        : Promise.resolve(null),
    enabled: Boolean(props.selectedArtistId),
  });

  const rawDisplayedArtists = isDefaultFilterState
    ? artists
    : (filteredArtistsQuery.data?.items ?? []);
  const displayedArtists = useMemo(
    () =>
      rawDisplayedArtists.map((ar) => ({
        ...ar,
        name: localizeCatalogLabel(ar.name),
      })),
    [rawDisplayedArtists],
  );

  async function handleStartArtistRadio(artistId: string, artistName: string) {
    setIsLaunchingRadio(true);
    try {
      const radio = await sonoraApi.getArtistRadio(artistId, 25);
      const radioTracks = radio.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, metaByTrackId);
        pushToast(
          `Künstler-Radio gestartet: „${artistName}“ (${String(radioTracks.length)} Titel)`,
          'success',
        );
      } else {
        pushToast('Keine passenden Radio-Titel gefunden', 'info');
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Künstler-Radio konnte nicht gestartet werden',
        'danger',
      );
    } finally {
      setIsLaunchingRadio(false);
    }
  }

  const activeView = (() => {
    if (props.selectedArtistId && artistDetailQuery.isLoading) {
      return (
        <div className="space-y-8">
          <button
            type="button"
            onClick={props.onClearSelectedArtist}
            className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            <span>Künstler</span>
          </button>
          <div className="flex items-center gap-5">
            <Skeleton className="w-28 h-28 sm:w-36 sm:h-36 rounded-full shrink-0" />
            <div className="flex-1 space-y-3">
              <Skeleton variant="title" />
              <Skeleton variant="line" count={2} />
            </div>
          </div>
          <Skeleton variant="row" count={5} />
        </div>
      );
    }

    if (props.selectedArtistId && artistDetailQuery.isError) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={props.onClearSelectedArtist}
            className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            <span>Künstler</span>
          </button>
          <ErrorState
            title="Künstler konnte nicht geladen werden"
            message={
              artistDetailQuery.error instanceof Error
                ? artistDetailQuery.error.message
                : undefined
            }
            onRetry={() => {
              void artistDetailQuery.refetch();
            }}
          />
        </div>
      );
    }

    if (props.selectedArtistId && artistDetailQuery.data) {
      const {
        artist,
        albums: artistAlbums,
        tracks: artistTracks,
      } = artistDetailQuery.data;
      const displayName = localizeCatalogLabel(artist.name);
      const tint = resolveArtworkTintFromString(displayName);
      const isFav = props.favoriteArtistIds.has(artist.id);
      const similarItems = similarArtistsQuery.data?.items ?? [];

      // Group discography by releaseType
      const studioAlbums: Album[] = [];
      const epsAndSingles: Album[] = [];
      const liveAndCompilations: Album[] = [];
      for (const al of artistAlbums) {
        const rt =
          al.releaseType ?? (al.isCompilation ? 'compilation' : 'album');
        if (rt === 'ep' || rt === 'single') {
          epsAndSingles.push(al);
        } else if (
          rt === 'live' ||
          rt === 'compilation' ||
          rt === 'soundtrack'
        ) {
          liveAndCompilations.push(al);
        } else {
          studioAlbums.push(al);
        }
      }

      const discographySections: Array<{
        id: string;
        title: string;
        items: Album[];
      }> = [
        { id: 'albums', title: 'Alben', items: studioAlbums },
        { id: 'eps', title: 'EPs & Singles', items: epsAndSingles },
        {
          id: 'live',
          title: 'Live, Soundtracks & Compilations',
          items: liveAndCompilations,
        },
      ].filter((sec) => sec.items.length > 0);

      return (
        <div className="space-y-8">
          <div>
            <button
              type="button"
              onClick={props.onClearSelectedArtist}
              className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
            >
              <ChevronLeftIcon className="w-4 h-4" />
              <span>Künstler</span>
            </button>
          </div>

          {/* Editorial Artist Detail Hero */}
          <section
            className="sn-hero relative overflow-hidden p-4 sm:p-8 flex flex-col sm:flex-row items-center sm:items-end gap-5 sm:gap-7"
            data-art-tint={tint}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 right-0 h-56 w-56 rounded-full bg-[var(--sn-accent-glow)] blur-3xl opacity-70"
            />
            <Cover
              title={displayName}
              subtitle="Künstler"
              src={sonoraApi.getCoverUrl(artist.id, '512')}
              tint={tint}
              size="lg"
              className="relative z-10 w-28 h-28 sm:w-40 sm:h-40 rounded-full shadow-2xl shrink-0"
            />

            <div className="relative z-10 min-w-0 flex-1 w-full space-y-3 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="sn-chip sn-tabular">
                  {String(artistAlbums.length)} Alben ·{' '}
                  {String(artistTracks.length)} Titel
                </span>
              </div>

              <h1 className="sn-text-primary text-2xl sm:text-5xl font-bold tracking-tight leading-tight break-words">
                {displayName}
              </h1>

              {artist.bio ? (
                <p className="sn-text-secondary text-xs sm:text-sm max-w-2xl leading-relaxed line-clamp-3">
                  {artist.bio}
                </p>
              ) : null}
              {artist.imageAttribution ? (
                <p className="sn-text-muted text-[10px] max-w-2xl truncate">
                  Foto: {artist.imageAttribution}
                </p>
              ) : null}

              <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2 sm:gap-2.5">
                <Button
                  variant="primary"
                  disabled={artistTracks.length === 0}
                  onClick={() => {
                    player.playTrackList(artistTracks, 0, metaByTrackId);
                  }}
                >
                  <PlayIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Abspielen</span>
                </Button>

                <Button
                  variant="secondary"
                  disabled={artistTracks.length === 0}
                  onClick={() => {
                    player.playTrackList(
                      shuffleItems(artistTracks),
                      0,
                      metaByTrackId,
                    );
                  }}
                >
                  <ShuffleIcon className="w-4 h-4 shrink-0" />
                  <span>Zufall</span>
                </Button>

                <Button
                  variant="secondary"
                  disabled={isLaunchingRadio || artistTracks.length === 0}
                  onClick={() => {
                    void handleStartArtistRadio(artist.id, displayName);
                  }}
                >
                  <RadioIcon className="w-4 h-4 shrink-0" />
                  <span>
                    {isLaunchingRadio ? 'Starte Radio…' : 'Künstler-Radio'}
                  </span>
                </Button>

                <Button
                  variant="secondary"
                  onClick={() => {
                    props.onToggleFavorite('artist', artist.id);
                  }}
                >
                  <HeartIcon
                    filled={isFav}
                    className={`w-4 h-4 shrink-0 ${isFav ? 'sn-heart-pop' : ''}`}
                  />
                  <span>{isFav ? 'Favorit' : 'Favorisieren'}</span>
                </Button>

                {props.isAdmin ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setMetadataTarget({ kind: 'artist', artist });
                    }}
                  >
                    <EditIcon className="w-4 h-4 shrink-0" />
                    <span>Metadaten bearbeiten</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </section>

          {/* Top-Titel */}
          {artistTracks.length > 0 ? (
            <section className="space-y-3">
              <SectionHeader title="Top-Titel" />
              <List ariaLabel={`Titel von ${displayName}`}>
                {artistTracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    index={idx + 1}
                    title={track.title}
                    artist={displayName}
                    album={
                      metaByTrackId[track.id]?.albumTitle
                        ? localizeCatalogLabel(
                            metaByTrackId[track.id]?.albumTitle ?? '',
                          )
                        : undefined
                    }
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
                      player.playTrackList(artistTracks, idx, metaByTrackId);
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
          ) : null}

          {/* Discography grouped by Release Type */}
          {discographySections.map((section) => (
            <section key={section.id} className="space-y-4">
              <SectionHeader title={section.title} />
              <div className="sn-grid-cards">
                {section.items.map((al) => {
                  const displayAlbumTitle = localizeCatalogLabel(al.title);
                  return (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => {
                        props.onSelectAlbum(al.id);
                      }}
                      className="sn-card-interactive sn-cover-card group text-left cursor-pointer"
                    >
                      <TiltCoverCard className="sn-cover-frame w-full">
                        <Cover
                          title={displayAlbumTitle}
                          subtitle={displayName}
                          src={
                            al.coverArtPath
                              ? sonoraApi.getCoverUrl(al.id, '256')
                              : null
                          }
                          tint={resolveArtworkTintFromString(displayAlbumTitle)}
                          size="fill"
                          className="rounded-none transition-transform duration-500 group-hover:scale-[1.03]"
                        />
                      </TiltCoverCard>
                      <div className="min-w-0">
                        <p className="sn-text-primary truncate text-[14px] font-medium">
                          {displayAlbumTitle}
                        </p>
                        <p className="sn-text-muted text-[13px] sn-tabular">
                          {al.releaseYear ? String(al.releaseYear) : 'Album'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {/* Ähnliche Künstler Shelf */}
          {similarItems.length > 0 ? (
            <section className="space-y-4">
              <SectionHeader title="Ähnliche Künstler" />
              <div className="sn-grid-artists">
                {similarItems.map((item) => {
                  const simName = localizeCatalogLabel(item.artist.name);
                  return (
                    <button
                      key={item.artist.id}
                      type="button"
                      onClick={() => {
                        props.onSelectArtist(item.artist.id);
                      }}
                      className="sn-card-interactive sn-card-lift sn-cover-card sn-cover-card--round group items-center text-center cursor-pointer"
                    >
                      <div className="sn-cover-frame w-full max-w-[7rem] sm:max-w-[8rem] aspect-square">
                        <Cover
                          title={simName}
                          subtitle="Künstler"
                          src={sonoraApi.getCoverUrl(item.artist.id, '256')}
                          tint={resolveArtworkTintFromString(simName)}
                          size="fill"
                          className="rounded-full transition-transform duration-500 group-hover:scale-105"
                        />
                      </div>
                      <div className="min-w-0 max-w-full">
                        <p className="sn-text-primary truncate text-sm font-medium group-hover:text-brand transition-colors">
                          {simName}
                        </p>
                        <p className="sn-text-muted text-xs sn-tabular truncate">
                          {item.albumCount > 0
                            ? `${String(item.albumCount)} Alben · `
                            : ''}
                          {String(item.trackCount)} Titel
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <TrackActionSheet
            track={actionTrack}
            artistCredit={displayName}
            albumTitle={
              actionTrack
                ? metaByTrackId[actionTrack.id]?.albumTitle
                : undefined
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

          <MetadataEditorModal
            open={Boolean(metadataTarget)}
            target={metadataTarget}
            onClose={() => {
              setMetadataTarget(null);
            }}
            onSaved={() => {
              void artistDetailQuery.refetch();
            }}
          />
        </div>
      );
    }

    const isErrorState = isDefaultFilterState
      ? isCatalogError
      : filteredArtistsQuery.isError;
    const activeError = isDefaultFilterState
      ? catalogError
      : filteredArtistsQuery.error;
    const isLoadingState = isDefaultFilterState
      ? isCatalogLoading && artists.length === 0
      : filteredArtistsQuery.isLoading && displayedArtists.length === 0;

    return (
      <div className="space-y-7">
        <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="sn-title-lg">Künstler</h1>
            <p className="sn-text-muted sn-tabular text-xs mt-0.5">
              {String(displayedArtists.length)} Künstler
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <Input
              label="Künstler filtern"
              type="search"
              placeholder="Name eingeben…"
              value={artistSearch}
              onChange={(e) => {
                setArtistSearch(e.target.value);
              }}
            />
            {availableCodecs.length > 0 ? (
              <label className="flex flex-col gap-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Audio-Codec
                </span>
                <select
                  aria-label="Künstler nach Audio-Codec filtern"
                  value={selectedCodec}
                  onChange={(e) => {
                    setSelectedCodec(e.target.value as '' | AudioCodec);
                  }}
                  className="sn-input min-h-[2.5rem] text-sm"
                >
                  <option value="">Alle Codecs</option>
                  {availableCodecs.map((c) => (
                    <option key={c.codec} value={c.codec}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="flex flex-col gap-1 text-xs">
              <span className="sn-text-secondary font-medium">Sortierung</span>
              <select
                aria-label="Künstler sortieren"
                value={artistSortBy}
                onChange={(e) => {
                  const next =
                    e.target.value === 'recent' ? 'recent' : 'alphabetical';
                  setArtistSortBy(next);
                  saveCatalogSortPrefs({ artistsSort: next });
                }}
                className="sn-input min-h-[2.5rem] text-sm"
              >
                <option value="alphabetical">Alphabetisch (A–Z)</option>
                <option value="recent">Zuletzt hinzugefügt</option>
              </select>
            </label>
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
          role="group"
          aria-label="Künstler nach Audioqualität filtern"
        >
          {ARTIST_QUALITY_FILTERS.map((chip) => {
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
          {selectedQuality || selectedCodec || debouncedArtistSearch ? (
            <button
              type="button"
              onClick={() => {
                setSelectedQuality('');
                setSelectedCodec('');
                setArtistSearch('');
                setDebouncedArtistSearch('');
              }}
              className="rounded-full px-3 py-1.5 text-xs font-semibold text-brand border border-brand/35 hover:bg-brand/10 transition cursor-pointer"
            >
              Zurücksetzen ×
            </button>
          ) : null}
        </div>

        {isErrorState ? (
          <ErrorState
            title="Künstler konnten nicht geladen werden"
            message={
              activeError instanceof Error ? activeError.message : undefined
            }
            onRetry={() => {
              if (isDefaultFilterState) {
                refetchCatalog();
              } else {
                void filteredArtistsQuery.refetch();
              }
            }}
          />
        ) : isLoadingState ? (
          <div className="sn-grid-artists gap-7">
            <Skeleton className="aspect-square w-full rounded-full" />
            <Skeleton className="aspect-square w-full rounded-full" />
            <Skeleton className="aspect-square w-full rounded-full" />
            <Skeleton className="aspect-square w-full rounded-full" />
          </div>
        ) : displayedArtists.length === 0 ? (
          <EmptyState
            title={
              debouncedArtistSearch
                ? 'Keine passenden Künstler gefunden'
                : 'Noch keine Künstler in der Mediathek'
            }
            description={
              debouncedArtistSearch
                ? 'Passe den Suchbegriff an oder wechsle die aktive Mediathek.'
                : 'Scanne deine Mediathek oder binde im Admin Studio einen Musikordner ein.'
            }
            action={
              debouncedArtistSearch
                ? {
                    label: 'Filter zurücksetzen',
                    onClick: () => {
                      setArtistSearch('');
                      setDebouncedArtistSearch('');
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
          <div className="sn-grid-artists gap-7">
            {displayedArtists.map((artist, idx) => {
              const counts = countsByArtistId.get(artist.id);
              const subtitleParts: string[] = [];
              if (counts && counts.albumCount > 0) {
                subtitleParts.push(
                  `${String(counts.albumCount)} ${counts.albumCount === 1 ? 'Album' : 'Alben'}`,
                );
              }
              if (counts && counts.trackCount > 0) {
                subtitleParts.push(`${String(counts.trackCount)} Titel`);
              }
              const countsLabel =
                subtitleParts.length > 0
                  ? subtitleParts.join(' · ')
                  : 'Künstler';

              return (
                <button
                  key={artist.id}
                  type="button"
                  style={{
                    animationDelay: `${String(Math.min(idx, 8) * 30)}ms`,
                  }}
                  onClick={() => {
                    props.onSelectArtist(artist.id);
                  }}
                  className={`sn-card-enter sn-card-interactive sn-card-lift sn-cover-card sn-cover-card--round group items-center text-center cursor-pointer ${
                    idx >= 8 ? 'sn-deferred-card' : ''
                  }`}
                >
                  <div className="sn-cover-frame w-full max-w-[9rem] sm:max-w-[10rem] aspect-square">
                    <Cover
                      title={artist.name}
                      subtitle="Künstler"
                      src={sonoraApi.getCoverUrl(artist.id, '256')}
                      tint={resolveArtworkTintFromString(artist.name)}
                      size="fill"
                      className="rounded-full transition-transform duration-500 group-hover:scale-105"
                    />
                  </div>
                  <div className="min-w-0 max-w-full">
                    <h3 className="sn-text-primary truncate text-[14px] font-medium group-hover:text-brand transition-colors">
                      {artist.name}
                    </h3>
                    <p className="sn-text-muted text-[12px] sn-tabular truncate">
                      {countsLabel}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  })();

  return (
    <TabPanelTransition activeKey={props.selectedArtistId ?? 'grid'}>
      {activeView}
    </TabPanelTransition>
  );
}
