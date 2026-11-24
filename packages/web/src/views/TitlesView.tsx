import type {
  Album,
  Artist,
  AudioCodec,
  FavoriteEntityType,
  Playlist,
  Track,
} from '@sonora/core';
import { lazy, Suspense, useDeferredValue, useMemo, useState } from 'react';
import { sonoraApi } from '../client.js';
import { PlayIcon } from '../components/StudioIcons.js';
import { TrackActionSheet } from '../components/TrackActionSheet.js';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  List,
  Skeleton,
  Tabs,
  TrackRow,
} from '../design-system/components.js';
import { usePlayer } from '../player/PlayerContext.js';
import {
  filterTracks,
  sortTracks,
  type TrackSortKey,
} from '../track-library.js';
import { useCatalogLookup } from './CatalogViews.js';

const FavoritesView = lazy(async () => ({
  default: (await import('./PlaylistsAndFavoritesView.js')).FavoritesView,
}));

type TitlesTab = 'all' | 'favorites';

const PAGE_SIZE = 100;

const CODEC_ORDER: readonly AudioCodec[] = [
  'flac',
  'wav',
  'mp3',
  'aac',
  'opus',
  'vorbis',
];

const CODEC_LABELS: Record<AudioCodec, string> = {
  flac: 'FLAC',
  wav: 'WAV',
  mp3: 'MP3',
  aac: 'AAC',
  opus: 'Opus',
  vorbis: 'Vorbis',
};

const SORT_OPTIONS: ReadonlyArray<{ id: TrackSortKey; label: string }> = [
  { id: 'title', label: 'Titel (A–Z)' },
  { id: 'artist', label: 'Künstler' },
  { id: 'album', label: 'Album' },
  { id: 'duration', label: 'Dauer (längste zuerst)' },
  { id: 'quality', label: 'Qualität (Hi-Res zuerst)' },
];

function shuffled<T>(items: readonly T[]): T[] {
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

export function TitlesView({
  libraryId,
  favoriteTracks,
  favoriteAlbums,
  favoriteArtists,
  favoriteTrackIds,
  playlists = [],
  onToggleFavorite,
  onAddTrackToPlaylist,
  onSelectAlbum,
  onSelectArtist,
}: {
  libraryId?: string | undefined;
  favoriteTracks: Track[];
  favoriteAlbums: Album[];
  favoriteArtists: Artist[];
  favoriteTrackIds: Set<string>;
  playlists?: Playlist[] | undefined;
  onToggleFavorite: (entityType: FavoriteEntityType, entityId: string) => void;
  onAddTrackToPlaylist?:
    ((playlistId: string, trackId: string) => void) | undefined;
  onSelectAlbum: (albumId: string) => void;
  onSelectArtist: (artistId: string) => void;
}) {
  const player = usePlayer();
  const { tracks, metaByTrackId, isLoading, isError, error, refetch } =
    useCatalogLookup(libraryId);
  const [tab, setTab] = useState<TitlesTab>('all');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [selectedCodec, setSelectedCodec] = useState<AudioCodec | 'all'>('all');
  const [sortKey, setSortKey] = useState<TrackSortKey>('title');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const availableCodecs = useMemo(() => {
    const counts = new Map<AudioCodec, number>();
    for (const track of tracks) {
      counts.set(track.codec, (counts.get(track.codec) ?? 0) + 1);
    }
    return CODEC_ORDER.filter((codec) => (counts.get(codec) ?? 0) > 0).map(
      (codec) => ({
        codec,
        label: CODEC_LABELS[codec],
        count: counts.get(codec) ?? 0,
      }),
    );
  }, [tracks]);

  const visibleTracks = useMemo(() => {
    const codecFiltered =
      selectedCodec === 'all'
        ? tracks
        : tracks.filter((t) => t.codec === selectedCodec);
    return sortTracks(
      filterTracks(codecFiltered, deferredQuery, metaByTrackId),
      sortKey,
      metaByTrackId,
    );
  }, [tracks, selectedCodec, deferredQuery, sortKey, metaByTrackId]);
  const shown = visibleTracks.slice(0, visibleCount);

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-title-lg">Titel</h1>
          <p className="sn-text-secondary text-xs mt-0.5">
            {tab === 'all'
              ? `${String(tracks.length)} Titel in der Mediathek`
              : `${String(favoriteTracks.length)} gespeicherte Titel`}
          </p>
        </div>
        <Tabs
          ariaLabel="Titelansicht"
          items={[
            { id: 'all', label: 'Alle Titel' },
            { id: 'favorites', label: 'Favoriten' },
          ]}
          activeId={tab}
          onChange={(id) => {
            setTab(id === 'favorites' ? 'favorites' : 'all');
          }}
        />
      </div>

      {tab === 'favorites' ? (
        <Suspense fallback={<Skeleton variant="row" count={5} />}>
          <FavoritesView
            libraryId={libraryId}
            tracks={favoriteTracks}
            albums={favoriteAlbums}
            artists={favoriteArtists}
            playlists={playlists}
            onToggleFavorite={onToggleFavorite}
            onAddTrackToPlaylist={onAddTrackToPlaylist}
            onSelectAlbum={onSelectAlbum}
            onSelectArtist={onSelectArtist}
          />
        </Suspense>
      ) : (
        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Input
              label="Titel filtern"
              type="search"
              placeholder="Titel, Künstler, Album oder Codec"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
            />
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="sn-text-secondary font-medium">Sortierung</span>
              <select
                value={sortKey}
                onChange={(e) => {
                  const next = SORT_OPTIONS.find(
                    (o) => o.id === e.target.value,
                  );
                  if (next) setSortKey(next.id);
                }}
                className="sn-input"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {availableCodecs.length > 1 ? (
            <div
              role="group"
              aria-label="Dateiformat-Filter"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedCodec('all');
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-pressed={selectedCodec === 'all'}
                className={`sn-chip cursor-pointer transition-colors ${
                  selectedCodec === 'all'
                    ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)]/15 sn-text-primary font-semibold'
                    : 'hover:border-[var(--sn-border-strong)]'
                }`}
              >
                Alle Formate ({String(tracks.length)})
              </button>
              {availableCodecs.map((item) => {
                const active = selectedCodec === item.codec;
                return (
                  <button
                    key={item.codec}
                    type="button"
                    onClick={() => {
                      setSelectedCodec(item.codec);
                      setVisibleCount(PAGE_SIZE);
                    }}
                    aria-pressed={active}
                    className={`sn-chip cursor-pointer transition-colors ${
                      active
                        ? 'border-[var(--sn-accent)] bg-[var(--sn-accent)]/15 sn-text-primary font-semibold'
                        : 'hover:border-[var(--sn-border-strong)]'
                    }`}
                  >
                    {item.label} ({String(item.count)})
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={visibleTracks.length === 0}
              onClick={() => {
                player.playTrackList(visibleTracks, 0, metaByTrackId);
              }}
            >
              <PlayIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Alle abspielen ({String(visibleTracks.length)})</span>
            </Button>
            <Button
              variant="secondary"
              disabled={visibleTracks.length === 0}
              onClick={() => {
                player.playTrackList(shuffled(visibleTracks), 0, metaByTrackId);
              }}
            >
              Zufällig
            </Button>
          </div>

          {isError && tracks.length === 0 ? (
            <ErrorState
              title="Titel konnten nicht geladen werden"
              message={error instanceof Error ? error.message : undefined}
              onRetry={refetch}
            />
          ) : isLoading && tracks.length === 0 ? (
            <Skeleton variant="row" count={8} />
          ) : visibleTracks.length === 0 ? (
            <EmptyState
              title={
                tracks.length === 0
                  ? 'Noch keine Titel in dieser Mediathek'
                  : 'Keine passenden Titel gefunden'
              }
              description={
                tracks.length === 0
                  ? 'Starte einen Scan im Admin Studio oder wechsle oben auf eine andere Mediathek.'
                  : 'Passe den Suchfilter an, um weitere Titel anzuzeigen.'
              }
              action={
                query.trim().length > 0 || selectedCodec !== 'all'
                  ? {
                      label: 'Filter zurücksetzen',
                      onClick: () => {
                        setQuery('');
                        setSelectedCodec('all');
                      },
                    }
                  : undefined
              }
            />
          ) : (
            <>
              <List ariaLabel="Alle Titel">
                {shown.map((track, idx) => {
                  const meta = metaByTrackId[track.id];
                  return (
                    <TrackRow
                      key={track.id}
                      index={idx + 1}
                      title={track.title}
                      artist={meta?.artistCredit ?? 'Sonora Künstler'}
                      album={meta?.albumTitle}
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
                      showInlineQualityBadge={false}
                      showFormatChip={false}
                      isPlaying={player.currentItem?.track.id === track.id}
                      isFavorite={favoriteTrackIds.has(track.id)}
                      className={idx >= 12 ? 'sn-deferred-row' : undefined}
                      onPlay={() => {
                        player.playTrackList(visibleTracks, idx, metaByTrackId);
                      }}
                      onToggleFavorite={() => {
                        onToggleFavorite('track', track.id);
                      }}
                      onAddToQueue={() => {
                        player.enqueue(track, meta);
                      }}
                      onOpenMenu={() => {
                        setActionTrack(track);
                      }}
                    />
                  );
                })}
              </List>
              {visibleCount < visibleTracks.length ? (
                <div className="flex justify-center">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setVisibleCount((n) => n + PAGE_SIZE);
                    }}
                  >
                    Mehr anzeigen ({String(visibleTracks.length - visibleCount)}{' '}
                    weitere)
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </section>
      )}

      <TrackActionSheet
        track={actionTrack}
        artistCredit={
          actionTrack ? metaByTrackId[actionTrack.id]?.artistCredit : undefined
        }
        albumTitle={
          actionTrack ? metaByTrackId[actionTrack.id]?.albumTitle : undefined
        }
        playlists={playlists}
        isFavorite={actionTrack ? favoriteTrackIds.has(actionTrack.id) : false}
        metaByTrackId={metaByTrackId}
        onClose={() => {
          setActionTrack(null);
        }}
        onToggleFavorite={(trackId) => {
          onToggleFavorite('track', trackId);
        }}
        onAddTrackToPlaylist={(playlistId, trackId) => {
          onAddTrackToPlaylist?.(playlistId, trackId);
        }}
        onSelectAlbum={onSelectAlbum}
        onSelectArtist={onSelectArtist}
      />
    </div>
  );
}
