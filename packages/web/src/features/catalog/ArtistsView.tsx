import type { Track } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  ChevronLeftIcon,
  HeartIcon,
  PlayIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  Input,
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

export function ArtistsView(
  props: CatalogSharedProps & {
    selectedArtistId: string | null;
    onClearSelectedArtist: () => void;
  },
) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const { artists, metaByTrackId } = useCatalogLookup(props.libraryId);
  const [artistSearch, setArtistSearch] = useState('');
  const [artistSortBy, setArtistSortBy] = useState<'alphabetical' | 'recent'>(
    'alphabetical',
  );
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const trimmedArtistSearch = artistSearch.trim();
  const filteredArtistsQuery = useQuery({
    queryKey: [
      'catalog',
      'artists',
      props.libraryId ?? 'all',
      { q: trimmedArtistSearch, sortBy: artistSortBy },
    ],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listArtists({
          limit: 100,
          cursor,
          libraryId: props.libraryId,
          q: trimmedArtistSearch || undefined,
          sortBy: artistSortBy,
        }),
      ),
  });

  const artistDetailQuery = useQuery({
    queryKey: ['catalog', 'artist', props.selectedArtistId],
    queryFn: () =>
      props.selectedArtistId
        ? sonoraApi.getArtist(props.selectedArtistId)
        : Promise.resolve(null),
    enabled: Boolean(props.selectedArtistId),
  });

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
    const { artist, albums, tracks } = artistDetailQuery.data;
    const isFav = props.favoriteArtistIds.has(artist.id);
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

        {/* Artist Detail Hero */}
        <section className="sn-hairline-b flex flex-col sm:flex-row sm:items-end justify-between gap-6 pb-6">
          <div className="flex items-center gap-5">
            <Cover
              title={artist.name}
              subtitle="Künstler"
              tint={resolveArtworkTintFromString(artist.name)}
              size="lg"
              className="w-28 h-28 sm:w-36 sm:h-36 rounded-full shadow-2xl"
            />
            <div>
              <p className="sn-eyebrow">Künstler</p>
              <h1 className="sn-text-primary mt-1 text-3xl sm:text-5xl font-bold tracking-tight">
                {artist.name}
              </h1>
              <p className="sn-text-muted text-sm mt-1.5">
                {String(albums.length)} Alben · {String(tracks.length)} Titel
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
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
              onClick={() => {
                props.onToggleFavorite('artist', artist.id);
              }}
            >
              <HeartIcon filled={isFav} className="w-4 h-4 shrink-0" />
              <span>{isFav ? 'Favorit' : 'Favorisieren'}</span>
            </Button>
          </div>
        </section>

        {/* Albums by Artist */}
        <section className="space-y-4">
          <h2 className="sn-title">Alben</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            {albums.map((al) => (
              <button
                key={al.id}
                type="button"
                onClick={() => {
                  props.onSelectAlbum(al.id);
                }}
                className="sn-card-interactive sn-cover-card group"
              >
                <div className="sn-cover-frame w-full">
                  <Cover
                    title={al.title}
                    subtitle={artist.name}
                    src={
                      al.coverArtPath
                        ? sonoraApi.getCoverUrl(al.id, '256')
                        : null
                    }
                    tint={resolveArtworkTintFromString(al.title)}
                    size="fill"
                    className="rounded-none transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="min-w-0">
                  <p className="sn-text-primary truncate text-[14px] font-medium">
                    {al.title}
                  </p>
                  <p className="sn-text-muted text-[13px]">
                    {al.releaseYear ?? 'Album'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="sn-title">Top-Titel</h2>
          <List ariaLabel={`Titel von ${artist.name}`}>
            {tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                index={idx + 1}
                title={track.title}
                artist={artist.name}
                album={metaByTrackId[track.id]?.albumTitle}
                coverSrc={
                  track.coverArtPath
                    ? sonoraApi.getCoverUrl(track.id, '128')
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
                  player.playTrackList(tracks, idx, metaByTrackId);
                }}
                onToggleFavorite={() => {
                  props.onToggleFavorite('track', track.id);
                }}
                onAddToQueue={() => {
                  player.enqueue(track, metaByTrackId[track.id]);
                  pushToast(`„${track.title}“ in die Warteschlange`, 'info');
                }}
                onOpenMenu={() => {
                  setActionTrack(track);
                }}
              />
            ))}
          </List>
        </section>

        <TrackActionSheet
          track={actionTrack}
          artistCredit={artist.name}
          albumTitle={
            actionTrack ? metaByTrackId[actionTrack.id]?.albumTitle : undefined
          }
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

  const displayedArtists = filteredArtistsQuery.data?.items ?? artists;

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
          <label className="flex flex-col gap-1 text-xs">
            <span className="sn-text-secondary font-medium">Sortierung</span>
            <select
              aria-label="Künstler sortieren"
              value={artistSortBy}
              onChange={(e) => {
                setArtistSortBy(
                  e.target.value === 'recent' ? 'recent' : 'alphabetical',
                );
              }}
              className="sn-input min-h-[2.5rem] text-sm"
            >
              <option value="alphabetical">Alphabetisch (A–Z)</option>
              <option value="recent">Zuletzt hinzugefügt</option>
            </select>
          </label>
        </div>
      </div>

      {filteredArtistsQuery.isError ? (
        <ErrorState
          title="Künstler konnten nicht geladen werden"
          message={
            filteredArtistsQuery.error instanceof Error
              ? filteredArtistsQuery.error.message
              : undefined
          }
          onRetry={() => {
            void filteredArtistsQuery.refetch();
          }}
        />
      ) : filteredArtistsQuery.isLoading && artists.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-7">
          <Skeleton className="aspect-square w-full rounded-full" />
          <Skeleton className="aspect-square w-full rounded-full" />
          <Skeleton className="aspect-square w-full rounded-full" />
          <Skeleton className="aspect-square w-full rounded-full" />
        </div>
      ) : displayedArtists.length === 0 ? (
        <EmptyState
          title={
            trimmedArtistSearch
              ? 'Keine passenden Künstler gefunden'
              : 'Noch keine Künstler in der Mediathek'
          }
          description={
            trimmedArtistSearch
              ? 'Passe den Suchbegriff an oder wechsle die aktive Mediathek.'
              : 'Scanne deine Mediathek oder binde im Admin Studio einen Musikordner ein.'
          }
          action={
            trimmedArtistSearch
              ? {
                  label: 'Filter zurücksetzen',
                  onClick: () => {
                    setArtistSearch('');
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
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-7">
          {displayedArtists.map((artist, idx) => (
            <button
              key={artist.id}
              type="button"
              style={{ animationDelay: `${String(idx * 45)}ms` }}
              onClick={() => {
                props.onSelectArtist(artist.id);
              }}
              className="sn-card-enter sn-card-interactive sn-cover-card sn-cover-card--round group items-center text-center"
            >
              <div className="sn-cover-frame w-36 h-36 sm:w-40 sm:h-40">
                <Cover
                  title={artist.name}
                  subtitle="Künstler"
                  tint={resolveArtworkTintFromString(artist.name)}
                  size="fill"
                  className="rounded-full transition-transform duration-500 group-hover:scale-105"
                />
              </div>
              <div className="min-w-0 max-w-full">
                <h3 className="sn-text-primary truncate text-[14px] font-medium group-hover:text-brand transition-colors">
                  {artist.name}
                </h3>
                <p className="sn-text-muted text-[12px]">Künstler</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
