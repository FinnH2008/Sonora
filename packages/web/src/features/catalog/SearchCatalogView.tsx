import type { AudioQualityFilter, GenreSummary, Track } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { TabPanelTransition } from '../../components/MotionPrimitives.js';
import {
  ChevronRightIcon,
  ClockIcon,
  CloseIcon,
  RadioIcon,
  SearchIcon,
  SparklesIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Cover,
  EmptyState,
  ErrorState,
  List,
  SectionHeader,
  Skeleton,
  Tabs,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import {
  addRecentSearch,
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
} from '../../prefs.js';
import {
  isTrackHiResQuality,
  isTrackLossless,
  isTrackLossy,
} from '../../track-library.js';
import { localizeCatalogLabel } from '../../utils/i18n.js';
import type { CatalogSharedProps } from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

type SearchResultTab = 'all' | 'tracks' | 'albums' | 'artists';

const SEARCH_QUALITY_FILTERS: ReadonlyArray<{
  id: '' | AudioQualityFilter;
  label: string;
}> = [
  { id: '', label: 'Alle Qualitäten' },
  { id: 'hires', label: 'Hi-Res' },
  { id: 'lossless', label: 'Lossless' },
  { id: 'lossy', label: 'Komprimiert' },
];

export function SearchCatalogView(
  props: CatalogSharedProps & {
    externalQuery?: string | undefined;
    onExternalQueryChange?: ((next: string) => void) | undefined;
  },
) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const { genres, buildTrackMetaMap } = useCatalogLookup(props.libraryId, {
    includeTracks: false,
  });
  const [localQuery, setLocalQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [resultTab, setResultTab] = useState<SearchResultTab>('all');
  const [qualityFilter, setQualityFilter] = useState<'' | AudioQualityFilter>(
    '',
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentSearches(),
  );
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [activeGenreIdLoading, setActiveGenreIdLoading] = useState<
    string | null
  >(null);

  const query = props.externalQuery ?? localQuery;
  const setQuery = (next: string) => {
    setLocalQuery(next);
    props.onExternalQueryChange?.(next);
  };

  // Debounce search query (250ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [query]);

  const trimmed = query.trim();

  const searchQuery = useQuery({
    queryKey: ['catalog', 'search', props.libraryId ?? 'all', debouncedQuery],
    queryFn: () => sonoraApi.search(debouncedQuery, 30, props.libraryId),
    enabled: debouncedQuery.length > 0,
  });

  // Record successful searches in local history
  useEffect(() => {
    const data = searchQuery.data;
    if (
      debouncedQuery.length >= 2 &&
      data &&
      data.tracks.length + data.albums.length + data.artists.length > 0
    ) {
      setRecentSearches(addRecentSearch(debouncedQuery));
    }
  }, [debouncedQuery, searchQuery.data]);

  const discoveryQuery = useQuery({
    queryKey: ['catalog', 'discover', 'hubs', props.libraryId ?? 'all'],
    queryFn: () => sonoraApi.getDiscoveryHubs(props.libraryId),
    enabled: trimmed.length === 0,
  });

  const metaByTrackId = useMemo(() => {
    const combined: Track[] = [...(searchQuery.data?.tracks ?? [])];
    for (const hub of discoveryQuery.data?.moodHubs ?? []) {
      combined.push(...hub.tracks);
    }
    return buildTrackMetaMap(combined);
  }, [
    buildTrackMetaMap,
    searchQuery.data?.tracks,
    discoveryQuery.data?.moodHubs,
  ]);

  async function handleLaunchGenreRadio(genre: GenreSummary) {
    setActiveGenreIdLoading(genre.id);
    try {
      const res = await sonoraApi.getGenreRadio(genre.id, 25);
      const radioTracks = res.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, buildTrackMetaMap(radioTracks));
        pushToast(
          `Genre-Radio „${genre.name}“ gestartet (${String(radioTracks.length)} Titel)`,
          'success',
        );
      } else {
        setQuery(genre.name);
      }
    } catch {
      setQuery(genre.name);
    } finally {
      setActiveGenreIdLoading(null);
    }
  }

  const results = searchQuery.data;
  const moodHubs = discoveryQuery.data?.moodHubs ?? [];
  const displayedGenres =
    discoveryQuery.data?.genres && discoveryQuery.data.genres.length > 0
      ? discoveryQuery.data.genres
      : genres;

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5">
        <h1 className="sn-title-lg">Suche</h1>
        <p className="sn-text-secondary text-xs mt-0.5">
          Durchsuche Alben, Künstler und Titel oder starte Genre- &amp;
          Stimmungs-Stationen
        </p>
      </div>

      <div className="relative">
        <label htmlFor="catalog-search-input" className="sr-only">
          Mediathek durchsuchen
        </label>
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 sn-text-muted" />
        <input
          id="catalog-search-input"
          type="search"
          placeholder="Alben, Künstler, Titel suchen…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          className="sn-input w-full h-12 rounded-2xl pl-11 pr-11 text-sm [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
        />
        {query.length > 0 ? (
          <button
            type="button"
            aria-label="Suchfeld leeren"
            onClick={() => {
              setQuery('');
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full sn-text-muted hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-interactive)] transition cursor-pointer"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {trimmed.length === 0 ? (
        <div className="space-y-8">
          {/* Letzte Suchanfragen */}
          {recentSearches.length > 0 ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="sn-headline inline-flex items-center gap-1.5">
                  <ClockIcon className="w-4 h-4 text-brand" />
                  <span>Letzte Suchen</span>
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setRecentSearches(clearRecentSearches());
                  }}
                  className="text-xs font-medium sn-text-muted hover:text-[var(--sn-text-primary)] transition cursor-pointer"
                >
                  Verlauf leeren
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {recentSearches.map((term) => (
                  <div
                    key={term}
                    className="sn-chip min-h-9 inline-flex items-center gap-1 pr-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setQuery(term);
                        setResultTab('all');
                      }}
                      className="min-h-8 px-1.5 hover:text-brand transition cursor-pointer"
                    >
                      {term}
                    </button>
                    <button
                      type="button"
                      aria-label={`Suchbegriff „${term}“ aus Verlauf entfernen`}
                      onClick={() => {
                        setRecentSearches(removeRecentSearch(term));
                      }}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full sn-text-muted hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-interactive)] transition cursor-pointer"
                    >
                      <CloseIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Stimmungs-Entdeckungskacheln */}
          {moodHubs.length > 0 ? (
            <section className="space-y-4">
              <SectionHeader title="Stimmungs-Stationen" />
              <div className="sn-grid-tiles">
                {moodHubs.map((hub) => {
                  const tint = resolveArtworkTintFromString(hub.label);
                  return (
                    <button
                      key={hub.id}
                      type="button"
                      disabled={hub.tracks.length === 0}
                      onClick={() => {
                        if (hub.tracks.length > 0) {
                          player.playTrackList(hub.tracks, 0, metaByTrackId);
                          pushToast(
                            `Stimmungs-Station „${hub.label}“ gestartet`,
                            'success',
                          );
                        }
                      }}
                      data-art-tint={tint}
                      className="sn-surface-tinted sn-card-interactive sn-card-lift group p-5 text-left flex flex-col justify-between gap-4 cursor-pointer disabled:opacity-50"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="sn-eyebrow">Audio-DNA</span>
                          <span className="sn-chip sn-chip--accent sn-tabular">
                            {String(hub.trackCount)} Titel
                          </span>
                        </div>
                        <h3 className="sn-text-primary text-base font-bold tracking-tight">
                          {hub.label}
                        </h3>
                        <p className="sn-text-secondary text-xs leading-relaxed line-clamp-2">
                          {hub.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-brand">
                        <span className="inline-flex items-center gap-1.5">
                          <SparklesIcon className="w-3.5 h-3.5" />
                          <span>Station starten</span>
                        </span>
                        <ChevronRightIcon className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Genre-Entdeckungskacheln */}
          {displayedGenres.length > 0 ? (
            <section className="space-y-4">
              <SectionHeader title="Genre-Stationen" />
              <div className="sn-grid-compact gap-4">
                {displayedGenres.map((genre) => {
                  const tint = resolveArtworkTintFromString(genre.name);
                  const isBusy = activeGenreIdLoading === genre.id;
                  return (
                    <button
                      key={genre.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        void handleLaunchGenreRadio(genre);
                      }}
                      data-art-tint={tint}
                      className="sn-surface-tinted sn-card-interactive sn-card-lift group p-4 rounded-2xl text-left flex flex-col justify-between gap-3 cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <RadioIcon className="w-4 h-4 text-brand shrink-0" />
                        <span className="text-[11px] font-semibold sn-text-muted sn-tabular">
                          {String(genre.albumCount)} Alben
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="sn-text-primary text-base font-bold tracking-tight truncate">
                            {genre.name}
                          </h3>
                          <p className="sn-text-secondary text-xs sn-tabular mt-0.5">
                            {isBusy
                              ? 'Starte Genre-Radio…'
                              : `${String(genre.trackCount)} Titel · Radio starten`}
                          </p>
                        </div>
                        <ChevronRightIcon className="w-4 h-4 shrink-0 sn-text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-brand" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : (
            <EmptyState
              title="Mediathek durchsuchen"
              description="Gib oben einen Suchbegriff ein (z. B. Künstler, Album oder Titel), um deine Mediathek in Echtzeit zu durchsuchen."
            />
          )}
        </div>
      ) : searchQuery.isError ? (
        <ErrorState
          title="Suche fehlgeschlagen"
          message={
            searchQuery.error instanceof Error
              ? searchQuery.error.message
              : undefined
          }
          onRetry={() => {
            void searchQuery.refetch();
          }}
        />
      ) : searchQuery.isLoading || debouncedQuery !== trimmed ? (
        <Skeleton variant="row" count={5} />
      ) : results ? (
        results.tracks.length === 0 &&
        results.albums.length === 0 &&
        results.artists.length === 0 ? (
          <EmptyState
            title={`Keine Treffer für „${trimmed}“`}
            description="Versuche einen anderen Suchbegriff oder wähle „Alle Mediatheken“."
            action={{
              label: 'Suche leeren',
              onClick: () => {
                setQuery('');
                setDebouncedQuery('');
              },
            }}
          />
        ) : (
          <div className="space-y-6">
            <Tabs
              ariaLabel="Suchergebnisse filtern"
              activeId={resultTab}
              onChange={(id) => {
                setResultTab(id as SearchResultTab);
              }}
              items={[
                {
                  id: 'all',
                  label: 'Alle',
                  badge: String(
                    results.tracks.length +
                      results.albums.length +
                      results.artists.length,
                  ),
                },
                {
                  id: 'tracks',
                  label: 'Titel',
                  badge: String(results.tracks.length),
                },
                {
                  id: 'albums',
                  label: 'Alben',
                  badge: String(results.albums.length),
                },
                {
                  id: 'artists',
                  label: 'Künstler',
                  badge: String(results.artists.length),
                },
              ]}
            />

            <TabPanelTransition activeKey={resultTab} className="space-y-6">
              {resultTab === 'all' || resultTab === 'tracks'
                ? (() => {
                    const filteredSearchTracks = results.tracks.filter(
                      (track) => {
                        if (qualityFilter === 'hires')
                          return isTrackHiResQuality(track);
                        if (qualityFilter === 'lossless')
                          return isTrackLossless(track);
                        if (qualityFilter === 'lossy')
                          return isTrackLossy(track);
                        return true;
                      },
                    );
                    return (
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="sn-headline">
                            Gefundene Titel (
                            {String(filteredSearchTracks.length)})
                          </h2>
                          {results.tracks.length > 0 ? (
                            <div
                              className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
                              role="group"
                              aria-label="Suchergebnisse nach Audioqualität filtern"
                            >
                              {SEARCH_QUALITY_FILTERS.map((chip) => {
                                const selected = qualityFilter === chip.id;
                                return (
                                  <button
                                    key={chip.id || 'all-search-quality'}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => {
                                      setQualityFilter(chip.id);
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
                          ) : null}
                        </div>
                        {filteredSearchTracks.length === 0 ? (
                          <p className="sn-text-muted text-xs">
                            {qualityFilter
                              ? 'Keine passenden Titel in dieser Audioqualität.'
                              : 'Keine passenden Titel.'}
                          </p>
                        ) : (
                          <List ariaLabel="Gefundene Titel">
                            {filteredSearchTracks.map((track, idx) => (
                              <TrackRow
                                key={track.id}
                                index={idx + 1}
                                title={track.title}
                                artist={localizeCatalogLabel(
                                  metaByTrackId[track.id]?.artistCredit ??
                                    'Sonora Künstler',
                                )}
                                album={
                                  metaByTrackId[track.id]?.albumTitle
                                    ? localizeCatalogLabel(
                                        metaByTrackId[track.id]?.albumTitle ??
                                          '',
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
                                durationSeconds={Math.max(
                                  1,
                                  Math.round(track.durationMs / 1000),
                                )}
                                codec={track.codec}
                                sampleRateHz={track.sampleRateHz}
                                bitsPerSample={track.bitsPerSample}
                                showInlineQualityBadge={Boolean(qualityFilter)}
                                showFormatChip={Boolean(qualityFilter)}
                                isPlaying={
                                  player.currentItem?.track.id === track.id
                                }
                                isFavorite={props.favoriteTrackIds.has(
                                  track.id,
                                )}
                                onPlay={() => {
                                  player.playTrackList(
                                    filteredSearchTracks,
                                    idx,
                                    metaByTrackId,
                                  );
                                }}
                                onToggleFavorite={() => {
                                  props.onToggleFavorite('track', track.id);
                                }}
                                onAddToQueue={() => {
                                  player.enqueue(
                                    track,
                                    metaByTrackId[track.id],
                                  );
                                }}
                                onPlayNext={() => {
                                  player.playNext(
                                    track,
                                    metaByTrackId[track.id],
                                  );
                                }}
                                onOpenMenu={() => {
                                  setActionTrack(track);
                                }}
                              />
                            ))}
                          </List>
                        )}
                      </section>
                    );
                  })()
                : null}

              {resultTab === 'all' || resultTab === 'albums' ? (
                <section className="space-y-3">
                  <h2 className="sn-headline">
                    Gefundene Alben ({String(results.albums.length)})
                  </h2>
                  {results.albums.length === 0 ? (
                    <p className="sn-text-muted text-xs">
                      Keine passenden Alben.
                    </p>
                  ) : (
                    <div className="sn-grid-tiles gap-3">
                      {results.albums.map((al) => {
                        const displayTitle = localizeCatalogLabel(al.title);
                        return (
                          <button
                            key={al.id}
                            type="button"
                            onClick={() => {
                              props.onSelectAlbum(al.id);
                            }}
                            className="sn-surface-interactive sn-card-lift group flex items-center justify-between gap-3 p-3.5 text-left hover:border-brand/40 transition cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Cover
                                title={displayTitle}
                                src={
                                  al.coverArtPath
                                    ? sonoraApi.getCoverUrl(al.id, '128')
                                    : null
                                }
                                tint={resolveArtworkTintFromString(
                                  displayTitle,
                                )}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="sn-text-primary truncate text-sm font-semibold">
                                  {displayTitle}
                                </p>
                                <p className="sn-text-muted text-xs">
                                  {al.releaseYear
                                    ? `Album · ${String(al.releaseYear)}`
                                    : 'Album'}
                                </p>
                              </div>
                            </div>
                            <ChevronRightIcon className="w-4 h-4 shrink-0 sn-text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-brand" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              ) : null}

              {resultTab === 'all' || resultTab === 'artists' ? (
                <section className="space-y-3">
                  <h2 className="sn-headline">
                    Gefundene Künstler ({String(results.artists.length)})
                  </h2>
                  {results.artists.length === 0 ? (
                    <p className="sn-text-muted text-xs">
                      Keine passenden Künstler.
                    </p>
                  ) : (
                    <div className="sn-grid-tiles gap-3">
                      {results.artists.map((ar) => {
                        const displayName = localizeCatalogLabel(ar.name);
                        return (
                          <button
                            key={ar.id}
                            type="button"
                            onClick={() => {
                              props.onSelectArtist(ar.id);
                            }}
                            className="sn-surface-interactive sn-card-lift group flex items-center justify-between gap-3 p-3.5 text-left hover:border-brand/40 transition cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Cover
                                title={displayName}
                                subtitle="Künstler"
                                src={sonoraApi.getCoverUrl(ar.id, '128')}
                                tint={resolveArtworkTintFromString(displayName)}
                                size="sm"
                                className="rounded-full"
                              />
                              <div className="min-w-0">
                                <p className="sn-text-primary truncate text-sm font-semibold">
                                  {displayName}
                                </p>
                                <p className="sn-text-muted text-xs">
                                  Künstler
                                </p>
                              </div>
                            </div>
                            <ChevronRightIcon className="w-4 h-4 shrink-0 sn-text-muted transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-brand" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              ) : null}
            </TabPanelTransition>
          </div>
        )
      ) : null}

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
