import type {
  Album,
  Artist,
  FavoriteEntityType,
  Playlist,
  Track,
} from '@sonora/core';
import { useDeferredValue, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { TiltCoverCard } from '../../components/MotionPrimitives.js';
import {
  HeartIcon,
  PlayIcon,
  ShuffleIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  EmptyState,
  IconButton,
  Input,
  List,
  TrackRow,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { useCatalogLookup } from '../catalog/useCatalogLookup.js';

export interface FavoritesViewProps {
  libraryId?: string | undefined;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists?: Playlist[] | undefined;
  embedded?: boolean | undefined;
  onToggleFavorite: (entityType: FavoriteEntityType, entityId: string) => void;
  onAddTrackToPlaylist?:
    ((playlistId: string, trackId: string) => void) | undefined;
  onSelectAlbum: (albumId: string) => void;
  onSelectArtist: (artistId: string) => void;
}

export function FavoritesView({
  libraryId,
  tracks,
  albums,
  artists,
  playlists = [],
  embedded = false,
  onToggleFavorite,
  onAddTrackToPlaylist,
  onSelectAlbum,
  onSelectArtist,
}: FavoritesViewProps) {
  const player = usePlayer();
  const { buildTrackMetaMap } = useCatalogLookup(libraryId, {
    includeTracks: false,
  });
  const metaByTrackId = useMemo(
    () => buildTrackMetaMap(tracks),
    [buildTrackMetaMap, tracks],
  );
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const deferredQuery = useDeferredValue(filterQuery);

  const visibleTracks = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((track) => {
      const meta = metaByTrackId[track.id];
      return (
        track.title.toLowerCase().includes(q) ||
        (meta?.artistCredit ?? '').toLowerCase().includes(q) ||
        (meta?.albumTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [tracks, deferredQuery, metaByTrackId]);

  function handleShufflePlay() {
    if (visibleTracks.length === 0) return;
    const shuffled = [...visibleTracks];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = shuffled[i];
      const target = shuffled[j];
      if (tmp && target) {
        shuffled[i] = target;
        shuffled[j] = tmp;
      }
    }
    player.playTrackList(shuffled, 0, metaByTrackId);
  }

  const headerActions =
    visibleTracks.length > 0 ? (
      <div className="flex flex-wrap items-center gap-2">
        {visibleTracks.length >= 2 ? (
          <Button variant="secondary" onClick={handleShufflePlay}>
            <ShuffleIcon className="w-4 h-4" />
            <span>Zufallswiedergabe</span>
          </Button>
        ) : null}
        <Button
          variant="primary"
          onClick={() => {
            player.playTrackList(visibleTracks, 0, metaByTrackId);
          }}
        >
          <PlayIcon className="w-4 h-4" />
          <span>Favoriten abspielen ({String(visibleTracks.length)})</span>
        </Button>
      </div>
    ) : null;

  return (
    <div className="space-y-8">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="sn-text-secondary sn-tabular text-xs">
            {String(tracks.length)} Titel · {String(albums.length)} Alben ·{' '}
            {String(artists.length)} Künstler · Synchronisiert mit OpenSubsonic
          </p>
          {headerActions}
        </div>
      ) : (
        <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="sn-title-lg">Gespeicherte Favoriten</h1>
            <p className="sn-text-secondary sn-tabular text-xs mt-0.5">
              {String(tracks.length)} Titel · {String(albums.length)} Alben ·{' '}
              {String(artists.length)} Künstler · Synchronisiert mit
              OpenSubsonic
            </p>
          </div>
          {headerActions}
        </div>
      )}

      {tracks.length > 6 ? (
        <div className="max-w-md">
          <Input
            label="Favorisierte Titel filtern"
            type="search"
            placeholder="Nach Titel, Künstler oder Album filtern…"
            value={filterQuery}
            onChange={(e) => {
              setFilterQuery(e.target.value);
            }}
          />
        </div>
      ) : null}

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Favorisierte Titel ({String(visibleTracks.length)})
        </h3>
        {tracks.length === 0 ? (
          <EmptyState
            title="Noch keine Titel favorisiert"
            description="Tippe bei einem beliebigen Titel oder im Player auf das Herzsymbol, um ihn hier zu speichern."
          />
        ) : visibleTracks.length === 0 ? (
          <EmptyState
            title="Keine passenden Favoriten gefunden"
            description="Passe den Suchbegriff an, um deine favorisierten Titel anzuzeigen."
          />
        ) : (
          <List ariaLabel="Favorisierte Titel">
            {visibleTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                index={idx + 1}
                title={track.title}
                artist={
                  metaByTrackId[track.id]?.artistCredit ?? 'Sonora Künstler'
                }
                album={metaByTrackId[track.id]?.albumTitle}
                coverSrc={
                  track.coverArtPath
                    ? sonoraApi.getCoverUrl(track.albumId ?? track.id, '128')
                    : null
                }
                tint={resolveArtworkTintFromString(track.title)}
                durationSeconds={Math.max(
                  1,
                  Math.round(track.durationMs / 1000),
                )}
                isPlaying={player.currentItem?.track.id === track.id}
                isFavorite={true}
                className={idx >= 12 ? 'sn-deferred-row' : undefined}
                onPlay={() => {
                  player.playTrackList(visibleTracks, idx, metaByTrackId);
                }}
                onToggleFavorite={() => {
                  onToggleFavorite('track', track.id);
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
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Favorisierte Alben ({String(albums.length)})
        </h3>
        {albums.length === 0 ? (
          <EmptyState
            title="Noch keine Alben favorisiert"
            description="Tippe bei einem Album auf das Herzsymbol, um es hier schnell wiederzufinden."
          />
        ) : (
          <div className="sn-grid-albums">
            {albums.map((al, idx) => (
              <div
                key={al.id}
                className={`sn-cover-card group relative ${
                  idx >= 12 ? 'sn-deferred-card' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectAlbum(al.id);
                  }}
                  className="w-full text-left cursor-pointer space-y-2.5"
                >
                  <TiltCoverCard className="sn-cover-card__art">
                    <Cover
                      title={al.title}
                      subtitle="Album"
                      src={
                        al.coverArtPath
                          ? sonoraApi.getCoverUrl(al.id, '256')
                          : null
                      }
                      tint={resolveArtworkTintFromString(al.title)}
                      size="fill"
                    />
                  </TiltCoverCard>
                  <div className="min-w-0 pr-8">
                    <p className="truncate font-semibold text-sm">{al.title}</p>
                    <p className="sn-text-secondary truncate text-xs">
                      {al.releaseYear
                        ? `Album · ${String(al.releaseYear)}`
                        : 'Favorisiertes Album'}
                    </p>
                  </div>
                </button>
                <div className="absolute bottom-2.5 right-2.5">
                  <IconButton
                    label={`${al.title} aus Favoriten entfernen`}
                    active={true}
                    onClick={() => {
                      onToggleFavorite('album', al.id);
                    }}
                  >
                    <span className="sn-heart-pop inline-flex">
                      <HeartIcon filled className="w-4 h-4" />
                    </span>
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Favorisierte Künstler ({String(artists.length)})
        </h3>
        {artists.length === 0 ? (
          <EmptyState
            title="Noch keine Künstler favorisiert"
            description="Favorisiere deine liebsten Künstler mit dem Herzsymbol in deren Diskografie-Ansicht."
          />
        ) : (
          <div className="sn-grid-albums">
            {artists.map((ar, idx) => (
              <div
                key={ar.id}
                className={`sn-cover-card sn-cover-card--round group relative ${
                  idx >= 12 ? 'sn-deferred-card' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectArtist(ar.id);
                  }}
                  className="w-full text-left cursor-pointer space-y-2.5"
                >
                  <div className="sn-cover-card__art">
                    <Cover
                      title={ar.name}
                      subtitle="Künstler"
                      src={sonoraApi.getCoverUrl(ar.id, '256')}
                      tint={resolveArtworkTintFromString(ar.name)}
                      size="fill"
                      className="rounded-full"
                    />
                  </div>
                  <div className="min-w-0 pr-8">
                    <p className="truncate font-semibold text-sm">{ar.name}</p>
                    <p className="sn-text-secondary truncate text-xs">
                      Favorisierter Künstler
                    </p>
                  </div>
                </button>
                <div className="absolute bottom-2.5 right-2.5">
                  <IconButton
                    label={`${ar.name} aus Favoriten entfernen`}
                    active={true}
                    onClick={() => {
                      onToggleFavorite('artist', ar.id);
                    }}
                  >
                    <span className="sn-heart-pop inline-flex">
                      <HeartIcon filled className="w-4 h-4" />
                    </span>
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <TrackActionSheet
        track={actionTrack}
        artistCredit={
          actionTrack
            ? (metaByTrackId[actionTrack.id]?.artistCredit ?? 'Sonora Künstler')
            : undefined
        }
        albumTitle={
          actionTrack
            ? (metaByTrackId[actionTrack.id]?.albumTitle ?? 'Unbekanntes Album')
            : undefined
        }
        playlists={playlists}
        isFavorite={actionTrack !== null}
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
