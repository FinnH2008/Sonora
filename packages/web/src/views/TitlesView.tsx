import type { Album, Artist, FavoriteEntityType, Track } from '@sonora/core';
import { lazy, Suspense, useMemo, useState } from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Input,
  List,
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
  onToggleFavorite,
  onSelectAlbum,
  onSelectArtist,
}: {
  libraryId?: string | undefined;
  favoriteTracks: Track[];
  favoriteAlbums: Album[];
  favoriteArtists: Artist[];
  favoriteTrackIds: Set<string>;
  onToggleFavorite: (entityType: FavoriteEntityType, entityId: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectArtist: (artistId: string) => void;
}) {
  const player = usePlayer();
  const { tracks, metaByTrackId, isLoading } = useCatalogLookup(libraryId);
  const [tab, setTab] = useState<TitlesTab>('all');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<TrackSortKey>('title');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const visibleTracks = useMemo(
    () =>
      sortTracks(
        filterTracks(tracks, query, metaByTrackId),
        sortKey,
        metaByTrackId,
      ),
    [tracks, query, sortKey, metaByTrackId],
  );
  const shown = visibleTracks.slice(0, visibleCount);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-text-primary text-3xl font-bold tracking-tight">
            Titel
          </h1>
          <p className="sn-text-secondary text-xs">
            {tab === 'all'
              ? `${String(tracks.length)} Titel in der Auswahl`
              : `${String(favoriteTracks.length)} gespeicherte Titel`}
          </p>
        </div>
        <Tabs
          ariaLabel="Titelansicht"
          tabs={[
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
        <Suspense
          fallback={
            <p className="sn-text-secondary text-sm">Lade Favoriten…</p>
          }
        >
          <FavoritesView
            libraryId={libraryId}
            tracks={favoriteTracks}
            albums={favoriteAlbums}
            artists={favoriteArtists}
            onToggleFavorite={onToggleFavorite}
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

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={visibleTracks.length === 0}
              onClick={() => {
                player.playTrackList(visibleTracks, 0, metaByTrackId);
              }}
            >
              Alle abspielen ({String(visibleTracks.length)})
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

          {isLoading ? (
            <p className="sn-text-secondary text-sm">Lade Mediathek…</p>
          ) : visibleTracks.length === 0 ? (
            <p className="sn-text-secondary text-sm">
              {tracks.length === 0
                ? 'Noch keine Titel in dieser Mediathek. Starte einen Scan oder wähle oben eine andere Bibliothek.'
                : 'Keine Titel passen zu deinem Filter.'}
            </p>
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
                          ? sonoraApi.getCoverUrl(track.id, '128')
                          : null
                      }
                      durationSeconds={Math.max(
                        1,
                        Math.round(track.durationMs / 1000),
                      )}
                      codecBadge={track.codec.toUpperCase()}
                      sampleRateHz={track.sampleRateHz}
                      bitsPerSample={track.bitsPerSample}
                      isPlaying={player.currentItem?.track.id === track.id}
                      isFavorite={favoriteTrackIds.has(track.id)}
                      onPlay={() => {
                        player.playTrackList(visibleTracks, idx, metaByTrackId);
                      }}
                      onToggleFavorite={() => {
                        onToggleFavorite('track', track.id);
                      }}
                      onAddToQueue={() => {
                        player.enqueue(track, meta);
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
    </div>
  );
}
