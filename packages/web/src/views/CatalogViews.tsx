import type { Album, Artist, Playlist, Track } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  IconButton,
  Input,
  List,
  Sheet,
  Skeleton,
  TrackRow,
  useToast,
} from '../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../design-system/theme.js';
import { usePlayer } from '../player/PlayerContext.js';

export interface CatalogSharedProps {
  isAdmin: boolean;
  favoriteTrackIds: Set<string>;
  favoriteAlbumIds: Set<string>;
  favoriteArtistIds: Set<string>;
  onToggleFavorite: (
    entityType: 'track' | 'album' | 'artist',
    entityId: string,
  ) => void;
  playlists: Playlist[];
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onSelectArtist: (artistId: string) => void;
  onSelectAlbum: (albumId: string) => void;
}

export function useCatalogLookup() {
  const artistsQuery = useQuery({
    queryKey: ['catalog', 'artists'],
    queryFn: () => sonoraApi.listArtists({ limit: 100 }),
  });
  const albumsQuery = useQuery({
    queryKey: ['catalog', 'albums'],
    queryFn: () => sonoraApi.listAlbums({ limit: 100 }),
  });
  const tracksQuery = useQuery({
    queryKey: ['catalog', 'tracks'],
    queryFn: () => sonoraApi.listTracks({ limit: 100 }),
  });
  const genresQuery = useQuery({
    queryKey: ['catalog', 'genres'],
    queryFn: () => sonoraApi.listGenres(),
  });

  const albumById = useMemo(() => {
    const map = new Map<string, Album>();
    for (const al of albumsQuery.data?.items ?? []) {
      map.set(al.id, al);
    }
    return map;
  }, [albumsQuery.data]);

  const artistById = useMemo(() => {
    const map = new Map<string, Artist>();
    for (const ar of artistsQuery.data?.items ?? []) {
      map.set(ar.id, ar);
    }
    return map;
  }, [artistsQuery.data]);

  const metaByTrackId = useMemo(() => {
    const out: Record<string, { artistCredit?: string; albumTitle?: string }> =
      {};
    for (const t of tracksQuery.data?.items ?? []) {
      const album = t.albumId ? albumById.get(t.albumId) : undefined;
      const artist = album?.albumArtistId
        ? artistById.get(album.albumArtistId)
        : undefined;
      out[t.id] = {
        artistCredit: artist?.name ?? 'Sonora Studio',
        albumTitle: album?.title ?? 'Studio Master',
      };
    }
    return out;
  }, [albumById, artistById, tracksQuery.data]);

  const ratingsQuery = useQuery({
    queryKey: ['ratings'],
    queryFn: () => sonoraApi.listUserRatings(),
  });

  const ratingByTrackId = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of ratingsQuery.data?.ratings ?? []) {
      map.set(r.trackId, r.rating);
    }
    return map;
  }, [ratingsQuery.data]);

  return {
    artists: artistsQuery.data?.items ?? [],
    albums: albumsQuery.data?.items ?? [],
    tracks: tracksQuery.data?.items ?? [],
    genres: genresQuery.data?.genres ?? [],
    isLoading:
      artistsQuery.isLoading || albumsQuery.isLoading || tracksQuery.isLoading,
    albumById,
    artistById,
    metaByTrackId,
    ratingByTrackId,
  };
}

export function HomeCatalogView(props: CatalogSharedProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const {
    artists,
    albums,
    tracks,
    genres,
    isLoading,
    metaByTrackId,
    ratingByTrackId,
  } = useCatalogLookup();
  const [isSeedingDemo, setIsSeedingDemo] = useState(false);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<Track | null>(
    null,
  );
  const [similarInspectorTrack, setSimilarInspectorTrack] =
    useState<Track | null>(null);

  async function handleStartTrackRadio(track: Track) {
    try {
      const radio = await sonoraApi.getTrackRadio(track.id, 25);
      const radioTracks = radio.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, metaByTrackId);
        pushToast(
          `Track Radio started from "${track.title}" (${String(radioTracks.length)} tracks)`,
          'success',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to start track radio',
        'danger',
      );
    }
  }

  async function handleStartAlbumRadio(album: Album) {
    try {
      const radio = await sonoraApi.getAlbumRadio(album.id, 25);
      const radioTracks = radio.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, metaByTrackId);
        pushToast(
          `Album Radio started from "${album.title}" (${String(radioTracks.length)} tracks)`,
          'success',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to start album radio',
        'danger',
      );
    }
  }

  async function handleSeedDemo() {
    setIsSeedingDemo(true);
    try {
      await sonoraApi.adminSeedDemoLibrary();
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      pushToast('Studio Reference Library generated & scanned!', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to seed demo library',
        'danger',
      );
    } finally {
      setIsSeedingDemo(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Studio Overview Banner */}
      <section className="sn-surface-tinted flex flex-col justify-between gap-5 p-6 sm:flex-row sm:items-center">
        <div className="space-y-2">
          <p className="sn-text-accent sn-tabular text-xs font-semibold uppercase tracking-widest">
            Lossless Studio Catalog
          </p>
          <h2 className="text-2xl font-bold tracking-tight">
            {tracks.length > 0
              ? `${String(tracks.length)} Master Tracks across ${String(albums.length)} Albums`
              : 'Your Music Library is Ready to Scan'}
          </h2>
          <p className="sn-text-secondary max-w-2xl text-sm">
            {tracks.length > 0
              ? `${String(artists.length)} artists · ${String(genres.length)} genres indexed with SQLite FTS5 & ReplayGain metadata.`
              : 'Add a mounted folder in the Admin console or seed the built-in CC0 Studio Reference Library to test streaming and transcoding right away.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tracks.length > 0 ? (
            <Button
              variant="primary"
              onClick={() => {
                player.playTrackList(tracks, 0, metaByTrackId);
              }}
            >
              Play All Tracks ({String(tracks.length)})
            </Button>
          ) : null}

          {props.isAdmin ? (
            <Button
              variant={tracks.length === 0 ? 'primary' : 'secondary'}
              disabled={isSeedingDemo}
              onClick={() => {
                void handleSeedDemo();
              }}
            >
              {isSeedingDemo
                ? 'Scanning Reference Tracks…'
                : tracks.length === 0
                  ? 'Generate & Scan Demo Library'
                  : 'Rescan Demo Library'}
            </Button>
          ) : null}
        </div>
      </section>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : null}

      {/* Featured Albums */}
      {albums.length > 0 ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold tracking-tight">
              Studio Albums
            </h3>
            <span className="sn-text-muted sn-tabular text-xs">
              {String(albums.length)} releases
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {albums.map((album) => {
              const tint = resolveArtworkTintFromString(album.title);
              const isFav = props.favoriteAlbumIds.has(album.id);
              return (
                <article
                  key={album.id}
                  className="sn-surface flex flex-col justify-between gap-4 p-4"
                >
                  <div className="flex items-start gap-4">
                    <Cover
                      title={album.title}
                      subtitle={
                        album.releaseYear ? String(album.releaseYear) : 'Album'
                      }
                      src={
                        album.coverArtPath
                          ? sonoraApi.getCoverUrl(album.id, '256')
                          : null
                      }
                      tint={tint}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="sn-text-muted sn-tabular text-xs">
                        {album.releaseYear ?? 'Studio Release'}
                      </p>
                      <h4 className="mt-0.5 truncate text-base font-bold">
                        {album.title}
                      </h4>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Button
                          variant="primary"
                          onClick={() => {
                            props.onSelectAlbum(album.id);
                          }}
                        >
                          Open Album
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            void handleStartAlbumRadio(album);
                          }}
                        >
                          Album Radio
                        </Button>
                        <IconButton
                          ariaLabel={
                            isFav
                              ? `Remove ${album.title} from favorites`
                              : `Star ${album.title}`
                          }
                          active={isFav}
                          onClick={() => {
                            props.onToggleFavorite('album', album.id);
                          }}
                        >
                          <span aria-hidden="true">{isFav ? '★' : '☆'}</span>
                        </IconButton>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Master Tracks List */}
      {tracks.length > 0 ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold tracking-tight">
              All Master Tracks
            </h3>
            <span className="sn-text-muted sn-tabular text-xs">
              Click any track to stream
            </span>
          </div>

          <List ariaLabel="Catalog master tracks">
            {tracks.map((track, idx) => {
              const meta = metaByTrackId[track.id];
              const isPlayingThis = player.currentItem?.track.id === track.id;
              const isStarred = props.favoriteTrackIds.has(track.id);
              const userRating = ratingByTrackId.get(track.id);
              return (
                <TrackRow
                  key={track.id}
                  index={idx + 1}
                  title={track.title}
                  artist={meta?.artistCredit ?? 'Sonora Studio'}
                  album={meta?.albumTitle ?? 'Studio Album'}
                  durationSeconds={Math.max(
                    1,
                    Math.round(track.durationMs / 1000),
                  )}
                  codecBadge={
                    userRating
                      ? `${track.codec.toUpperCase()} · ${String(userRating)}★`
                      : track.codec.toUpperCase()
                  }
                  isPlaying={isPlayingThis}
                  isFavorite={isStarred}
                  onPlay={() => {
                    player.playTrackList(tracks, idx, metaByTrackId);
                  }}
                  onToggleFavorite={() => {
                    props.onToggleFavorite('track', track.id);
                  }}
                  trailingSlot={
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          void handleStartTrackRadio(track);
                        }}
                      >
                        Radio
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setSimilarInspectorTrack(track);
                        }}
                      >
                        Similar
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          player.enqueue(track, meta);
                        }}
                      >
                        + Queue
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setPlaylistPickerTrack(track);
                        }}
                      >
                        + Playlist
                      </Button>
                    </div>
                  }
                />
              );
            })}
          </List>
        </section>
      ) : null}

      {/* Similar Tracks & Audio DNA Sheet */}
      <SimilarTracksSheet
        track={similarInspectorTrack}
        metaByTrackId={metaByTrackId}
        currentRating={
          similarInspectorTrack
            ? (ratingByTrackId.get(similarInspectorTrack.id) ?? null)
            : null
        }
        onClose={() => {
          setSimilarInspectorTrack(null);
        }}
      />

      {/* Add to Playlist Sheet */}
      <AddToPlaylistSheet
        track={playlistPickerTrack}
        playlists={props.playlists}
        onClose={() => {
          setPlaylistPickerTrack(null);
        }}
        onAdd={(playlistId, trackId) => {
          props.onAddTrackToPlaylist(playlistId, trackId);
          setPlaylistPickerTrack(null);
        }}
      />
    </div>
  );
}

export function ArtistsView(
  props: CatalogSharedProps & {
    selectedArtistId: string | null;
    onClearSelectedArtist: () => void;
  },
) {
  const player = usePlayer();
  const { artists, metaByTrackId } = useCatalogLookup();

  const artistDetailQuery = useQuery({
    queryKey: ['catalog', 'artist', props.selectedArtistId],
    queryFn: () =>
      props.selectedArtistId
        ? sonoraApi.getArtist(props.selectedArtistId)
        : Promise.resolve(null),
    enabled: Boolean(props.selectedArtistId),
  });

  if (props.selectedArtistId && artistDetailQuery.data) {
    const { artist, albums, tracks } = artistDetailQuery.data;
    const isFav = props.favoriteArtistIds.has(artist.id);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" onClick={props.onClearSelectedArtist}>
            ← All Artists
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              disabled={tracks.length === 0}
              onClick={() => {
                player.playTrackList(tracks, 0, metaByTrackId);
              }}
            >
              Play Artist ({String(tracks.length)})
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                props.onToggleFavorite('artist', artist.id);
              }}
            >
              {isFav ? '★ Starred Artist' : '☆ Star Artist'}
            </Button>
          </div>
        </div>

        <section className="sn-surface-tinted p-6">
          <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
            Artist Discography
          </p>
          <h2 className="mt-1 text-2xl font-bold">{artist.name}</h2>
          <p className="sn-text-secondary mt-1 text-xs">
            {String(albums.length)} albums · {String(tracks.length)} tracks
            {artist.mbid ? ` · MBID ${artist.mbid}` : ''}
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-base font-semibold">Albums by {artist.name}</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {albums.map((al) => (
              <div
                key={al.id}
                className="sn-surface flex items-center justify-between gap-3 p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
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
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{al.title}</p>
                    <p className="sn-text-secondary text-xs">
                      {al.releaseYear ?? 'Album'}
                    </p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    props.onSelectAlbum(al.id);
                  }}
                >
                  Inspect
                </Button>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-base font-semibold">Tracks by {artist.name}</h3>
          <List ariaLabel={`Tracks by ${artist.name}`}>
            {tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                index={idx + 1}
                title={track.title}
                artist={artist.name}
                album={metaByTrackId[track.id]?.albumTitle}
                durationSeconds={Math.max(
                  1,
                  Math.round(track.durationMs / 1000),
                )}
                codecBadge={track.codec.toUpperCase()}
                isPlaying={player.currentItem?.track.id === track.id}
                isFavorite={props.favoriteTrackIds.has(track.id)}
                onPlay={() => {
                  player.playTrackList(tracks, idx, metaByTrackId);
                }}
                onToggleFavorite={() => {
                  props.onToggleFavorite('track', track.id);
                }}
              />
            ))}
          </List>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold">Artists</h2>
          <p className="sn-text-secondary text-xs">
            Normalized multi-artist and album-artist index
          </p>
        </div>
        <span className="sn-text-muted sn-tabular text-xs">
          {String(artists.length)} artists
        </span>
      </div>

      {artists.length === 0 ? (
        <div className="sn-surface p-6 text-center">
          <p className="sn-text-secondary text-sm">
            No artists indexed yet. Seed the Demo Library from the Overview or
            Admin tab.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {artists.map((artist) => {
            const isFav = props.favoriteArtistIds.has(artist.id);
            return (
              <article
                key={artist.id}
                className="sn-surface flex items-center justify-between gap-3 p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Cover
                    title={artist.name}
                    subtitle="Artist"
                    tint={resolveArtworkTintFromString(artist.name)}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold">
                      {artist.name}
                    </h3>
                    <p className="sn-text-muted truncate text-xs">
                      {artist.sortName ?? artist.normalizedName}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <IconButton
                    ariaLabel={
                      isFav ? `Unstar ${artist.name}` : `Star ${artist.name}`
                    }
                    active={isFav}
                    onClick={() => {
                      props.onToggleFavorite('artist', artist.id);
                    }}
                  >
                    <span aria-hidden="true">{isFav ? '★' : '☆'}</span>
                  </IconButton>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      props.onSelectArtist(artist.id);
                    }}
                  >
                    View
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AlbumsView(
  props: CatalogSharedProps & {
    selectedAlbumId: string | null;
    onClearSelectedAlbum: () => void;
  },
) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const { albums, genres, metaByTrackId, ratingByTrackId } = useCatalogLookup();
  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<Track | null>(
    null,
  );
  const [similarInspectorTrack, setSimilarInspectorTrack] =
    useState<Track | null>(null);

  async function handleStartAlbumRadio(album: Album) {
    try {
      const radio = await sonoraApi.getAlbumRadio(album.id, 25);
      const radioTracks = radio.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, metaByTrackId);
        pushToast(
          `Album Radio started from "${album.title}" (${String(radioTracks.length)} tracks)`,
          'success',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to start album radio',
        'danger',
      );
    }
  }

  const filteredAlbumsQuery = useQuery({
    queryKey: ['catalog', 'albums', { genreId: selectedGenre }],
    queryFn: () =>
      sonoraApi.listAlbums({
        limit: 100,
        genreId: selectedGenre || undefined,
      }),
  });

  const albumDetailQuery = useQuery({
    queryKey: ['catalog', 'album', props.selectedAlbumId],
    queryFn: () =>
      props.selectedAlbumId
        ? sonoraApi.getAlbum(props.selectedAlbumId)
        : Promise.resolve(null),
    enabled: Boolean(props.selectedAlbumId),
  });

  if (props.selectedAlbumId && albumDetailQuery.data) {
    const { album, artists, tracks } = albumDetailQuery.data;
    const tint = resolveArtworkTintFromString(album.title);
    const isFav = props.favoriteAlbumIds.has(album.id);
    const artistNames =
      artists.map((a) => a.artistName).join(', ') || 'Sonora Studio';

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
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" onClick={props.onClearSelectedAlbum}>
            ← All Albums
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={tracks.length === 0}
              onClick={() => {
                player.playTrackList(tracks, 0, metaByTrackId);
              }}
            >
              Play Album ({String(tracks.length)})
            </Button>
            <Button
              variant="secondary"
              disabled={tracks.length === 0}
              onClick={() => {
                void handleStartAlbumRadio(album);
              }}
            >
              Start Album Radio
            </Button>
            <Button
              variant="secondary"
              disabled={tracks.length === 0}
              onClick={() => {
                for (const t of tracks) {
                  player.enqueue(t, {
                    artistCredit: artistNames,
                    albumTitle: album.title,
                  });
                }
              }}
            >
              Enqueue All
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                props.onToggleFavorite('album', album.id);
              }}
            >
              {isFav ? '★ Starred Album' : '☆ Star Album'}
            </Button>
          </div>
        </div>

        <section
          className="sn-surface-tinted flex flex-col gap-5 p-6 sm:flex-row sm:items-end"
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
          />
          <div className="space-y-1.5">
            <p className="sn-text-accent sn-tabular text-xs font-semibold uppercase tracking-widest">
              {album.isCompilation ? 'Compilation Release' : 'Studio Album'} ·{' '}
              {album.releaseYear ?? 'Master'}
            </p>
            <h2 className="text-2xl font-bold tracking-tight">{album.title}</h2>
            <p className="sn-text-secondary text-sm">
              {artistNames} · {String(tracks.length)} tracks ·{' '}
              {String(discNumbers.length)}{' '}
              {discNumbers.length === 1 ? 'disc' : 'discs'}
            </p>
          </div>
        </section>

        {discNumbers.map((discNum) => {
          const discTracks = discsMap.get(discNum) ?? [];
          return (
            <section key={discNum} className="space-y-2.5">
              {discNumbers.length > 1 ? (
                <h3 className="sn-text-secondary sn-tabular text-xs font-semibold uppercase tracking-wider">
                  Disc {String(discNum)}
                </h3>
              ) : null}
              <List ariaLabel={`${album.title} Disc ${String(discNum)}`}>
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
                      codecBadge={track.codec.toUpperCase()}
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
                      trailingSlot={
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setSimilarInspectorTrack(track);
                            }}
                          >
                            Similar
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => {
                              player.playNext(track, {
                                artistCredit: artistNames,
                                albumTitle: album.title,
                              });
                            }}
                          >
                            Next
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setPlaylistPickerTrack(track);
                            }}
                          >
                            + Playlist
                          </Button>
                        </div>
                      }
                    />
                  );
                })}
              </List>
            </section>
          );
        })}

        <SimilarTracksSheet
          track={similarInspectorTrack}
          metaByTrackId={metaByTrackId}
          currentRating={
            similarInspectorTrack
              ? (ratingByTrackId.get(similarInspectorTrack.id) ?? null)
              : null
          }
          onClose={() => {
            setSimilarInspectorTrack(null);
          }}
        />

        <AddToPlaylistSheet
          track={playlistPickerTrack}
          playlists={props.playlists}
          onClose={() => {
            setPlaylistPickerTrack(null);
          }}
          onAdd={(playlistId, trackId) => {
            props.onAddTrackToPlaylist(playlistId, trackId);
            setPlaylistPickerTrack(null);
          }}
        />
      </div>
    );
  }

  const displayedAlbums = filteredAlbumsQuery.data?.items ?? albums;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Albums</h2>
          <p className="sn-text-secondary text-xs">
            Full artwork masters with multi-disc & genre filtering
          </p>
        </div>

        {genres.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant={selectedGenre === '' ? 'primary' : 'secondary'}
              onClick={() => {
                setSelectedGenre('');
              }}
            >
              All Genres
            </Button>
            {genres.map((g) => (
              <Button
                key={g.id}
                variant={selectedGenre === g.name ? 'primary' : 'secondary'}
                onClick={() => {
                  setSelectedGenre(g.name);
                }}
              >
                {g.name} ({String(g.trackCount)})
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {displayedAlbums.length === 0 ? (
        <div className="sn-surface p-6 text-center">
          <p className="sn-text-secondary text-sm">
            No albums match the current filter.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {displayedAlbums.map((album) => {
            const tint = resolveArtworkTintFromString(album.title);
            const isFav = props.favoriteAlbumIds.has(album.id);
            return (
              <article
                key={album.id}
                className="sn-surface flex flex-col justify-between gap-4 p-4"
              >
                <div className="flex items-start gap-4">
                  <Cover
                    title={album.title}
                    subtitle={
                      album.releaseYear ? String(album.releaseYear) : 'Album'
                    }
                    src={
                      album.coverArtPath
                        ? sonoraApi.getCoverUrl(album.id, '256')
                        : null
                    }
                    tint={tint}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="sn-text-muted sn-tabular text-xs">
                      {album.releaseYear ?? 'Studio Master'}
                    </p>
                    <h3 className="mt-0.5 truncate text-base font-bold">
                      {album.title}
                    </h3>
                    <div className="mt-3 flex items-center gap-2">
                      <Button
                        variant="primary"
                        onClick={() => {
                          props.onSelectAlbum(album.id);
                        }}
                      >
                        Open Album
                      </Button>
                      <IconButton
                        ariaLabel={
                          isFav
                            ? `Unstar ${album.title}`
                            : `Star ${album.title}`
                        }
                        active={isFav}
                        onClick={() => {
                          props.onToggleFavorite('album', album.id);
                        }}
                      >
                        <span aria-hidden="true">{isFav ? '★' : '☆'}</span>
                      </IconButton>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SearchCatalogView(props: CatalogSharedProps) {
  const player = usePlayer();
  const { metaByTrackId } = useCatalogLookup();
  const [query, setQuery] = useState('');

  const trimmed = query.trim();
  const searchQuery = useQuery({
    queryKey: ['catalog', 'search', trimmed],
    queryFn: () => sonoraApi.search(trimmed, 30),
    enabled: trimmed.length > 0,
  });

  const results = searchQuery.data;

  return (
    <div className="space-y-6">
      <div className="sn-surface p-5">
        <Input
          label="Instant SQLite FTS5 Search"
          placeholder="Search artists, album titles, or track names…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          helperText="Full-text prefix matching powered by SQLite FTS5 across tracks, albums, and artists."
        />
      </div>

      {trimmed.length === 0 ? (
        <div className="sn-surface p-6 text-center">
          <p className="sn-text-secondary text-sm">
            Type a search query above (e.g. &ldquo;Kiasmos&rdquo;,
            &ldquo;Nils&rdquo;, &ldquo;Horizon&rdquo;, or &ldquo;Spring&rdquo;)
            to search the catalog.
          </p>
        </div>
      ) : searchQuery.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : results ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <h3 className="text-base font-semibold">
              Matching Tracks ({String(results.tracks.length)})
            </h3>
            {results.tracks.length === 0 ? (
              <p className="sn-text-muted text-xs">No matching tracks.</p>
            ) : (
              <List ariaLabel="Search result tracks">
                {results.tracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    index={idx + 1}
                    title={track.title}
                    artist={
                      metaByTrackId[track.id]?.artistCredit ?? 'Sonora Studio'
                    }
                    album={metaByTrackId[track.id]?.albumTitle}
                    durationSeconds={Math.max(
                      1,
                      Math.round(track.durationMs / 1000),
                    )}
                    codecBadge={track.codec.toUpperCase()}
                    isPlaying={player.currentItem?.track.id === track.id}
                    isFavorite={props.favoriteTrackIds.has(track.id)}
                    onPlay={() => {
                      player.playTrackList(results.tracks, idx, metaByTrackId);
                    }}
                    onToggleFavorite={() => {
                      props.onToggleFavorite('track', track.id);
                    }}
                  />
                ))}
              </List>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-base font-semibold">
              Matching Albums ({String(results.albums.length)})
            </h3>
            {results.albums.length === 0 ? (
              <p className="sn-text-muted text-xs">No matching albums.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {results.albums.map((al) => (
                  <div
                    key={al.id}
                    className="sn-surface flex items-center justify-between gap-3 p-3.5"
                  >
                    <span className="truncate text-sm font-semibold">
                      {al.title}
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        props.onSelectAlbum(al.id);
                      }}
                    >
                      Open Album
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-base font-semibold">
              Matching Artists ({String(results.artists.length)})
            </h3>
            {results.artists.length === 0 ? (
              <p className="sn-text-muted text-xs">No matching artists.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {results.artists.map((ar) => (
                  <div
                    key={ar.id}
                    className="sn-surface flex items-center justify-between gap-3 p-3.5"
                  >
                    <span className="truncate text-sm font-semibold">
                      {ar.name}
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        props.onSelectArtist(ar.id);
                      }}
                    >
                      View Artist
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}

function AddToPlaylistSheet({
  track,
  playlists,
  onClose,
  onAdd,
}: {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onAdd: (playlistId: string, trackId: string) => void;
}) {
  if (!track) return null;
  return (
    <Sheet
      open={Boolean(track)}
      onClose={onClose}
      title={`Add "${track.title}" to Playlist`}
    >
      <div className="space-y-3">
        {playlists.length === 0 ? (
          <p className="sn-text-secondary text-sm">
            You do not have any playlists yet. Create one in the Playlists tab
            first.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
            {playlists.map((pl) => (
              <li
                key={pl.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-semibold">{pl.name}</p>
                  <p className="sn-text-secondary text-xs">
                    {pl.isPublic ? 'Public playlist' : 'Private playlist'}
                  </p>
                </div>
                <Button
                  variant="primary"
                  onClick={() => {
                    onAdd(pl.id, track.id);
                  }}
                >
                  Add Track
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}

function SimilarTracksSheet({
  track,
  metaByTrackId,
  currentRating,
  onClose,
}: {
  track: Track | null;
  metaByTrackId: Record<string, { artistCredit?: string; albumTitle?: string }>;
  currentRating: number | null;
  onClose: () => void;
}) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const similarQuery = useQuery({
    queryKey: ['catalog', 'similar', track?.id],
    queryFn: () =>
      track ? sonoraApi.getSimilarTracks(track.id, 10) : Promise.resolve(null),
    enabled: Boolean(track),
  });

  if (!track) return null;

  const activeTrack = track;
  const data = similarQuery.data;
  const seed = data?.seedFeatures ?? null;
  const items = data?.items ?? [];

  async function handleRateTrack(stars: number | null) {
    try {
      await sonoraApi.setTrackRating(activeTrack.id, stars);
      await queryClient.invalidateQueries({ queryKey: ['ratings'] });
      pushToast(
        stars
          ? `Rated "${activeTrack.title}" ${String(stars)} ★`
          : `Cleared rating for "${activeTrack.title}"`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to update rating',
        'danger',
      );
    }
  }

  async function handleLaunchRadio() {
    try {
      const radio = await sonoraApi.getTrackRadio(activeTrack.id, 25);
      const radioTracks = radio.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, metaByTrackId);
        pushToast(
          `Playing Track Radio (${String(radioTracks.length)} artist-diversified tracks)`,
          'success',
        );
        onClose();
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to start track radio',
        'danger',
      );
    }
  }

  return (
    <Sheet
      open={Boolean(track)}
      onClose={onClose}
      title={`Audio DNA, Rating & Radio — "${track.title}"`}
    >
      <div className="space-y-5">
        {/* Per-User 1-5 Star Track Rating & Instant Track Radio */}
        <section className="sn-surface flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="sn-text-muted text-xs font-semibold uppercase tracking-wider">
              Your Track Rating (Used by Smart Playlists)
            </p>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => {
                const active = (currentRating ?? 0) >= star;
                return (
                  <Button
                    key={star}
                    variant={currentRating === star ? 'primary' : 'secondary'}
                    onClick={() => {
                      void handleRateTrack(star);
                    }}
                  >
                    {active ? '★' : '☆'} {String(star)}
                  </Button>
                );
              })}
              {currentRating !== null ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    void handleRateTrack(null);
                  }}
                >
                  Clear
                </Button>
              ) : null}
            </div>
          </div>

          <Button
            variant="primary"
            onClick={() => {
              void handleLaunchRadio();
            }}
          >
            Start Track Radio
          </Button>
        </section>

        {similarQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : seed ? (
          <section className="sn-surface-tinted space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                Extracted Acoustic Descriptors
              </span>
              <span className="sn-text-muted sn-tabular text-xs">
                Analyzer {seed.analyzerBackend}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Tempo</p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round(seed.bpm ?? 0))} BPM
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">
                  Key & Scale
                </p>
                <p className="sn-tabular text-sm font-bold">
                  {seed.musicalKey ?? 'C'} {seed.musicalScale ?? 'major'}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Loudness</p>
                <p className="sn-tabular text-sm font-bold">
                  {(seed.loudnessLufs ?? -18).toFixed(1)} LUFS
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">
                  Danceability
                </p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.danceability ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Energy</p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.energy ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Valence</p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.valence ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">
                  Acousticness
                </p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.acousticness ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Centroid</p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round(seed.spectralCentroidHz ?? 0))} Hz
                </p>
              </div>
            </div>
          </section>
        ) : (
          <div className="sn-surface p-4 text-xs">
            <p className="sn-text-secondary">
              Audio features for this track are still pending background
              analysis. Run or resume analysis from the Admin console.
            </p>
          </div>
        )}

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold">
              Nearest Embedding Neighbors ({String(items.length)})
            </h4>
            {items.length > 0 ? (
              <Button
                variant="primary"
                onClick={() => {
                  const mixTracks = [track, ...items.map((item) => item.track)];
                  player.playTrackList(mixTracks, 0, metaByTrackId);
                  pushToast(
                    `Playing Similar Mix (${String(mixTracks.length)} tracks)`,
                    'success',
                  );
                  onClose();
                }}
              >
                Play Similar Mix ({String(items.length + 1)})
              </Button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className="sn-text-secondary text-xs">
              No similar tracks available yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
              {items.map((item) => {
                const meta = metaByTrackId[item.track.id];
                const pct = Math.round(item.similarityScore * 100);
                return (
                  <li
                    key={item.track.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold">
                          {item.track.title}
                        </p>
                        <span className="sn-text-accent sn-tabular rounded-full border border-[var(--sn-border-subtle)] px-2 py-0.5 text-[11px] font-semibold">
                          {String(pct)}% match
                        </span>
                      </div>
                      <p className="sn-text-secondary truncate text-xs">
                        {meta?.artistCredit ?? 'Sonora Studio'} ·{' '}
                        {String(Math.round(item.features.bpm ?? 0))} BPM ·{' '}
                        {item.features.musicalKey ?? 'C'}{' '}
                        {item.features.musicalScale ?? 'major'}
                      </p>
                      {item.matchReasons.length > 0 ? (
                        <p className="sn-text-muted mt-0.5 text-[11px]">
                          {item.matchReasons.join(' · ')}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          player.playTrack(item.track, meta);
                        }}
                      >
                        Play
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          player.enqueue(item.track, meta);
                          pushToast(`Queued "${item.track.title}"`, 'info');
                        }}
                      >
                        + Queue
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Sheet>
  );
}

export function formatTrackSpecs(track: Track): string {
  const dur = formatDurationSeconds(Math.round(track.durationMs / 1000));
  return `${track.codec.toUpperCase()} · ${dur}`;
}
