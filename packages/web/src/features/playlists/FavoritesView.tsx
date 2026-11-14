import type {
  Album,
  Artist,
  FavoriteEntityType,
  Playlist,
  Track,
} from '@sonora/core';
import { useState } from 'react';
import { sonoraApi } from '../../client.js';
import { PlayIcon, StarIcon } from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  EmptyState,
  IconButton,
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
  onToggleFavorite,
  onAddTrackToPlaylist,
  onSelectAlbum,
  onSelectArtist,
}: FavoritesViewProps) {
  const player = usePlayer();
  const { metaByTrackId } = useCatalogLookup(libraryId);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Gespeicherte Favoriten</h2>
          <p className="sn-text-secondary text-xs">
            Synchronisiert mit OpenSubsonic (Favoriten &amp; Sterne)
          </p>
        </div>
        {tracks.length > 0 ? (
          <Button
            variant="primary"
            onClick={() => {
              player.playTrackList(tracks, 0, metaByTrackId);
            }}
          >
            <PlayIcon className="w-4 h-4" />
            <span>Favoriten abspielen ({String(tracks.length)})</span>
          </Button>
        ) : null}
      </div>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Favorisierte Titel ({String(tracks.length)})
        </h3>
        {tracks.length === 0 ? (
          <EmptyState
            title="Noch keine Titel favorisiert"
            description="Tippe bei einem beliebigen Titel oder im Player auf das Herzsymbol, um ihn hier zu speichern."
          />
        ) : (
          <List ariaLabel="Favorisierte Titel">
            {tracks.map((track, idx) => (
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
                    ? sonoraApi.getCoverUrl(track.id, '128')
                    : null
                }
                tint={resolveArtworkTintFromString(track.title)}
                durationSeconds={Math.max(
                  1,
                  Math.round(track.durationMs / 1000),
                )}
                isPlaying={player.currentItem?.track.id === track.id}
                isFavorite={true}
                onPlay={() => {
                  player.playTrackList(tracks, idx, metaByTrackId);
                }}
                onToggleFavorite={() => {
                  onToggleFavorite('track', track.id);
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
            description="Markiere Alben mit einem Stern, um sie hier schnell wiederzufinden."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {albums.map((al) => (
              <div
                key={al.id}
                className="sn-surface flex items-center justify-between gap-3 p-3.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectAlbum(al.id);
                  }}
                  className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left min-h-[44px]"
                >
                  <Cover
                    title={al.title}
                    src={
                      al.coverArtPath
                        ? sonoraApi.getCoverUrl(al.id, '128')
                        : null
                    }
                    tint={resolveArtworkTintFromString(al.title)}
                    size="sm"
                  />
                  <span className="truncate font-semibold text-sm">
                    {al.title}
                  </span>
                </button>
                <IconButton
                  label={`${al.title} aus Favoriten entfernen`}
                  active={true}
                  onClick={() => {
                    onToggleFavorite('album', al.id);
                  }}
                >
                  <StarIcon filled className="w-4 h-4" />
                </IconButton>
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
            description="Favorisiere deine liebsten Künstler in deren Diskografie-Ansicht."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {artists.map((ar) => (
              <div
                key={ar.id}
                className="sn-surface flex items-center justify-between gap-3 p-3.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectArtist(ar.id);
                  }}
                  className="sn-row-btn min-w-0 flex-1 text-left min-h-[44px] flex items-center"
                >
                  <span className="truncate font-semibold text-sm">
                    {ar.name}
                  </span>
                </button>
                <IconButton
                  label={`${ar.name} aus Favoriten entfernen`}
                  active={true}
                  onClick={() => {
                    onToggleFavorite('artist', ar.id);
                  }}
                >
                  <StarIcon filled className="w-4 h-4" />
                </IconButton>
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
