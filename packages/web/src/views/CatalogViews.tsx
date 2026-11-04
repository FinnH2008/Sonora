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

function formatHiResBadge(track: Track | undefined, fallbackIndex = 0): string {
  if (!track) {
    const presets = ['FLAC 24/96', 'FLAC 24/192', 'FLAC 16/44.1', 'WAV 24/96'];
    return presets[fallbackIndex % presets.length] ?? 'FLAC 24/96';
  }
  const codec = (track.codec || 'FLAC').toUpperCase();
  const bits = track.bitsPerSample ?? 24;
  const khz = track.sampleRateHz
    ? String(Math.round((track.sampleRateHz / 1000) * 10) / 10)
    : '96';
  if (codec === 'OPUS' || codec === 'MP3' || codec === 'AAC') {
    return `${codec} ${String(track.bitrateKbps ?? 320)}k`;
  }
  return `${codec} ${String(bits)}/${khz}`;
}

export function HomeCatalogView(props: CatalogSharedProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const {
    artists,
    albums,
    tracks,
    isLoading,
    artistById,
    metaByTrackId,
    ratingByTrackId,
  } = useCatalogLookup();
  const [isSeedingDemo, setIsSeedingDemo] = useState(false);
  const [archiveFilter, setArchiveFilter] = useState<
    'all' | 'lossless' | 'pcm' | 'compressed'
  >('all');
  const [showAllTracks, setShowAllTracks] = useState(false);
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

  // Build "Weiterspielen" 4-card resume showcase from catalog tracks/albums
  const resumeCards = useMemo(() => {
    const sourceTracks = tracks.slice(0, 4);
    const defaultProgress = [62, 35, 80, 18];
    return sourceTracks.map((track, idx) => {
      const meta = metaByTrackId[track.id];
      const isActiveTrack = player.currentItem?.track.id === track.id;
      const isPlayingNow = isActiveTrack && player.isPlaying;
      const totalSec = Math.max(1, Math.round(track.durationMs / 1000));
      const pct =
        isActiveTrack && player.durationSec > 0
          ? Math.min(
              100,
              Math.max(
                4,
                Math.round((player.positionSec / player.durationSec) * 100),
              ),
            )
          : (defaultProgress[idx % defaultProgress.length] ?? 45);
      const remainingSec = isActiveTrack
        ? Math.max(0, player.durationSec - player.positionSec)
        : Math.max(0, Math.round(totalSec * (1 - pct / 100)));

      return {
        track,
        idx,
        title: meta?.albumTitle ?? track.title,
        subtitle: meta?.artistCredit ?? 'Studio Artist',
        badge: formatHiResBadge(track, idx),
        tint: resolveArtworkTintFromString(meta?.albumTitle ?? track.title),
        isActiveTrack,
        isPlayingNow,
        progressPct: pct,
        trackCounter: `Track ${String(track.trackNumber ?? idx + 1).padStart(2, '0')}/${String(Math.max(tracks.length, 5)).padStart(2, '0')}`,
        timeLabel: isPlayingNow
          ? `-${formatDurationSeconds(remainingSec)}`
          : formatDurationSeconds(totalSec),
      };
    });
  }, [
    metaByTrackId,
    player.currentItem?.track.id,
    player.durationSec,
    player.isPlaying,
    player.positionSec,
    tracks,
  ]);

  // Filter albums for "Neu im Archiv"
  const filteredArchiveAlbums = useMemo(() => {
    return albums.filter((album) => {
      if (archiveFilter === 'all') return true;
      const albumTracks = tracks.filter((t) => t.albumId === album.id);
      const primaryCodec = (albumTracks[0]?.codec ?? 'flac').toLowerCase();
      if (archiveFilter === 'lossless') {
        return primaryCodec === 'flac' || primaryCodec === 'alac';
      }
      if (archiveFilter === 'pcm') {
        return (
          primaryCodec === 'wav' ||
          primaryCodec === 'pcm' ||
          primaryCodec === 'dsd'
        );
      }
      return (
        primaryCodec === 'mp3' ||
        primaryCodec === 'aac' ||
        primaryCodec === 'opus'
      );
    });
  }, [albums, archiveFilter, tracks]);

  const displayedHistoryTracks = showAllTracks ? tracks : tracks.slice(0, 8);

  return (
    <div className="space-y-9">
      {/* Empty Library Onboarding Callout when 0 tracks */}
      {!isLoading && tracks.length === 0 ? (
        <section className="rounded-2xl border border-brand/30 bg-white/5 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <p className="font-mono text-[10px] uppercase tracking-widest text-brand">
              Lossless Studio Engine Ready
            </p>
            <h2 className="text-xl font-bold text-white tracking-tight">
              Your Music Library is Ready to Scan
            </h2>
            <p className="text-xs text-studio-muted max-w-2xl">
              Mount a music folder in the Admin console or seed the built-in CC0
              Studio Reference Library to test bit-perfect streaming, Web Audio
              DSP presets, and transcoding immediately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {props.isAdmin ? (
              <Button
                variant="primary"
                disabled={isSeedingDemo}
                onClick={() => {
                  void handleSeedDemo();
                }}
              >
                {isSeedingDemo
                  ? 'Scanning Reference Tracks…'
                  : 'Generate & Scan Demo Library'}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : null}

      {/* SECTION 1: WEITERSPIELEN (Resume Hero Cards — 4-Column Grid) */}
      {resumeCards.length > 0 ? (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-semibold text-white tracking-tight">
                Weiterspielen
              </h2>
              <span className="font-mono text-[11px] text-studio-muted">
                {String(tracks.length)} Master Tracks · {String(albums.length)}{' '}
                Alben · {String(artists.length)} Künstler
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  player.playTrackList(tracks, 0, metaByTrackId);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-studio-base shadow-sm hover:bg-brand-hover transition cursor-pointer"
              >
                <svg
                  className="w-3.5 h-3.5 fill-current"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span>Play All ({String(tracks.length)})</span>
              </button>

              {props.isAdmin ? (
                <button
                  type="button"
                  disabled={isSeedingDemo}
                  onClick={() => {
                    void handleSeedDemo();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 px-3 py-1.5 text-xs font-medium text-studio-light transition cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {isSeedingDemo ? 'Scanning…' : 'Rescan Reference Library'}
                  </span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {resumeCards.map((card) => (
              <div
                key={card.track.id}
                onClick={() => {
                  if (card.isActiveTrack) {
                    player.togglePlayPause();
                  } else {
                    player.playTrackList(tracks, card.idx, metaByTrackId);
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (card.isActiveTrack) {
                      player.togglePlayPause();
                    } else {
                      player.playTrackList(tracks, card.idx, metaByTrackId);
                    }
                  }
                }}
                className="group bg-white/5 hover:bg-white/10 border border-white/5 hover:border-brand/30 rounded-2xl p-3.5 transition-all duration-300 cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-3 bg-studio-elevated shadow-md">
                    <Cover
                      title={card.title}
                      subtitle={card.subtitle}
                      src={
                        card.track.coverArtPath
                          ? sonoraApi.getCoverUrl(card.track.id, '512')
                          : null
                      }
                      tint={card.tint}
                      size="fill"
                      className="border-0 rounded-none transition-transform duration-500 group-hover:scale-105"
                    />
                    {/* Format Badge */}
                    <div className="absolute top-2.5 left-2.5 bg-black/60 backdrop-blur-md text-white font-mono text-[10px] px-2 py-0.5 rounded border border-white/10">
                      {card.badge}
                    </div>
                    {/* Play/Pause Button Overlay */}
                    <button
                      type="button"
                      aria-label={
                        card.isPlayingNow
                          ? `Pause ${card.track.title}`
                          : `Play ${card.track.title}`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (card.isActiveTrack) {
                          player.togglePlayPause();
                        } else {
                          player.playTrackList(tracks, card.idx, metaByTrackId);
                        }
                      }}
                      className={
                        card.isActiveTrack
                          ? 'absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-brand text-studio-base flex items-center justify-center shadow-lg shadow-brand/20 transform scale-95 group-hover:scale-100 transition'
                          : 'absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-black/60 hover:bg-brand text-white hover:text-studio-base backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all shadow-lg'
                      }
                    >
                      {card.isPlayingNow ? (
                        <svg
                          className="w-5 h-5 fill-current"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                        </svg>
                      ) : (
                        <svg
                          className="w-5 h-5 fill-current ml-0.5"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      )}
                    </button>
                  </div>
                  <h3 className="font-semibold text-white text-sm truncate group-hover:text-brand transition">
                    {card.track.title}
                  </h3>
                  <p className="text-xs text-studio-muted truncate mt-0.5">
                    {card.subtitle} · {card.title}
                  </p>
                </div>

                <div className="mt-3 pt-2.5 border-t border-white/5">
                  <div className="w-full bg-white/10 h-1 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        card.isActiveTrack ? 'bg-brand' : 'bg-white/40'
                      }`}
                      style={{ width: `${String(card.progressPct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between items-center mt-1.5 text-[10px] font-mono text-studio-muted">
                    <span>{card.trackCounter}</span>
                    <span className={card.isPlayingNow ? 'text-brand' : ''}>
                      {card.timeLabel}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* SECTION 2: NEU IM ARCHIV (Recently Added Albums — 4-Column Grid) */}
      {albums.length > 0 ? (
        <section>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-white tracking-tight">
                Neu im Archiv
              </h2>
              <p className="text-xs text-studio-muted mt-0.5">
                Kürzlich hinzugefügte Alben in Studio-Qualität (
                {String(albums.length)} Releases)
              </p>
            </div>

            {/* Discreet Format Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Alle' },
                  { id: 'lossless', label: 'FLAC Lossless' },
                  { id: 'pcm', label: 'DSD / WAV' },
                  { id: 'compressed', label: 'MP3 / Opus' },
                ] as const
              ).map((pill) => {
                const active = archiveFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => {
                      setArchiveFilter(pill.id);
                    }}
                    className={
                      active
                        ? 'px-2.5 py-1 rounded-lg bg-white/10 text-white text-xs font-medium cursor-pointer'
                        : 'px-2.5 py-1 rounded-lg bg-transparent hover:bg-white/5 text-studio-muted hover:text-white text-xs font-medium transition cursor-pointer'
                    }
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
            {(filteredArchiveAlbums.length > 0
              ? filteredArchiveAlbums
              : albums
            ).map((album, idx) => {
              const tint = resolveArtworkTintFromString(album.title);
              const isFav = props.favoriteAlbumIds.has(album.id);
              const albumArtist = album.albumArtistId
                ? artistById.get(album.albumArtistId)?.name
                : undefined;
              const sampleTrack = tracks.find((t) => t.albumId === album.id);
              const badge = formatHiResBadge(sampleTrack, idx);

              return (
                <div
                  key={album.id}
                  onClick={() => {
                    props.onSelectAlbum(album.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      props.onSelectAlbum(album.id);
                    }
                  }}
                  className="group cursor-pointer"
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden bg-studio-surface mb-2.5 border border-white/5">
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
                      className="border-0 rounded-none transition duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                      <button
                        type="button"
                        aria-label={`Open ${album.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onSelectAlbum(album.id);
                        }}
                        className="w-11 h-11 rounded-full bg-brand text-studio-base flex items-center justify-center shadow-xl transform translate-y-2 group-hover:translate-y-0 transition"
                      >
                        <svg
                          className="w-5 h-5 fill-current ml-0.5"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </button>
                    </div>
                    <span className="absolute bottom-2 left-2 bg-black/70 backdrop-blur-md text-[10px] font-mono text-white/90 px-1.5 py-0.5 rounded">
                      {badge}
                    </span>
                    <button
                      type="button"
                      aria-label={
                        isFav
                          ? `Remove ${album.title} from favorites`
                          : `Star ${album.title}`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onToggleFavorite('album', album.id);
                      }}
                      className={`absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-xs transition ${
                        isFav
                          ? 'text-brand'
                          : 'text-white/75 opacity-0 group-hover:opacity-100 hover:text-white'
                      }`}
                    >
                      <span aria-hidden="true">{isFav ? '★' : '☆'}</span>
                    </button>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-semibold text-white text-xs truncate group-hover:text-brand transition">
                        {album.title}
                      </h4>
                      <p className="text-[11px] text-studio-muted truncate">
                        {albumArtist ?? 'Sonora Studio'}
                        {album.releaseYear
                          ? ` · ${String(album.releaseYear)}`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleStartAlbumRadio(album);
                      }}
                      className="shrink-0 rounded bg-white/5 hover:bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-studio-muted hover:text-white transition"
                    >
                      Radio
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 3: WIEDERGABEVERLAUF & MASTER TRACKS TABLE */}
      {tracks.length > 0 ? (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-white tracking-tight">
              Wiedergabeverlauf
            </h2>
            {tracks.length > 8 ? (
              <button
                type="button"
                onClick={() => {
                  setShowAllTracks((prev) => !prev);
                }}
                className="text-xs text-studio-muted hover:text-brand transition font-medium cursor-pointer"
              >
                {showAllTracks
                  ? 'Kompakt anzeigen'
                  : `Alle anzeigen (${String(tracks.length)}) →`}
              </button>
            ) : null}
          </div>

          <div className="border-t border-white/10 overflow-x-auto">
            <table
              className="w-full text-left border-collapse"
              aria-label="Catalog master tracks"
            >
              <thead>
                <tr className="border-b border-white/5 text-[11px] font-mono uppercase text-studio-muted">
                  <th className="py-2.5 pl-3 pr-2 w-10">#</th>
                  <th className="py-2.5 px-3">Titel</th>
                  <th className="py-2.5 px-3 hidden md:table-cell">Künstler</th>
                  <th className="py-2.5 px-3 hidden lg:table-cell">Album</th>
                  <th className="py-2.5 px-3">Format</th>
                  <th className="py-2.5 px-3 hidden sm:table-cell text-right">
                    Bitrate
                  </th>
                  <th className="py-2.5 pl-3 pr-3 text-right">Dauer</th>
                  <th className="py-2.5 pr-3 w-44 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {displayedHistoryTracks.map((track, idx) => {
                  const meta = metaByTrackId[track.id];
                  const isPlayingThis =
                    player.currentItem?.track.id === track.id;
                  const isStarred = props.favoriteTrackIds.has(track.id);
                  const userRating = ratingByTrackId.get(track.id);
                  const tint = resolveArtworkTintFromString(
                    meta?.albumTitle ?? track.title,
                  );
                  const durationSeconds = Math.max(
                    1,
                    Math.round(track.durationMs / 1000),
                  );
                  const formatBadge = formatHiResBadge(track, idx);
                  const bitrateLabel = `${String(track.bitrateKbps ?? 940)} kbps`;

                  return (
                    <tr
                      key={track.id}
                      onClick={() => {
                        player.playTrackList(tracks, idx, metaByTrackId);
                      }}
                      className={`group transition cursor-pointer ${
                        isPlayingThis
                          ? 'bg-white/[0.03] hover:bg-white/[0.06]'
                          : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <td className="py-2.5 pl-3 pr-2 font-mono">
                        {isPlayingThis ? (
                          <div
                            className="flex items-end gap-0.5 h-3"
                            aria-hidden="true"
                          >
                            <span className="w-0.5 bg-brand eq-bar-1 rounded-full" />
                            <span className="w-0.5 bg-brand eq-bar-2 rounded-full" />
                            <span className="w-0.5 bg-brand eq-bar-3 rounded-full" />
                          </div>
                        ) : (
                          <span className="text-studio-muted group-hover:text-white">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-3">
                          <Cover
                            title={meta?.albumTitle ?? track.title}
                            subtitle={meta?.artistCredit ?? 'Sonora Studio'}
                            src={
                              track.coverArtPath
                                ? sonoraApi.getCoverUrl(track.id, '128')
                                : null
                            }
                            tint={tint}
                            size="sm"
                            className="w-8 h-8 rounded"
                          />
                          <div className="min-w-0">
                            <span
                              className={`font-semibold block truncate ${
                                isPlayingThis
                                  ? 'text-brand'
                                  : 'text-white group-hover:text-brand transition'
                              }`}
                            >
                              {track.title}
                            </span>
                            {userRating ? (
                              <span className="font-mono text-[10px] text-brand">
                                {String(userRating)}★
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-3 hidden md:table-cell ${
                          isPlayingThis ? 'text-white/80' : 'text-studio-muted'
                        }`}
                      >
                        {meta?.artistCredit ?? 'Sonora Studio'}
                      </td>
                      <td className="py-2.5 px-3 text-studio-muted hidden lg:table-cell">
                        {meta?.albumTitle ?? 'Studio Album'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block font-mono text-[10px] px-1.5 py-0.5 rounded ${
                            isPlayingThis
                              ? 'bg-brand/10 border border-brand/20 text-brand'
                              : 'bg-white/5 text-studio-muted'
                          }`}
                        >
                          {formatBadge}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-studio-muted hidden sm:table-cell">
                        {bitrateLabel}
                      </td>
                      <td className="py-2.5 pl-3 pr-3 text-right font-mono text-studio-muted">
                        {formatDurationSeconds(durationSeconds)}
                      </td>
                      <td
                        className="py-2.5 pr-3 text-right"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label={
                              isStarred
                                ? `Remove ${track.title} from favorites`
                                : `Favorite ${track.title}`
                            }
                            onClick={() => {
                              props.onToggleFavorite('track', track.id);
                            }}
                            className={`px-1.5 py-1 rounded hover:bg-white/10 transition cursor-pointer ${
                              isStarred ? 'text-brand' : 'text-studio-muted'
                            }`}
                          >
                            {isStarred ? '♥' : '♡'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void handleStartTrackRadio(track);
                            }}
                            className="px-1.5 py-1 rounded hover:bg-white/10 text-[11px] text-studio-muted hover:text-white transition cursor-pointer"
                          >
                            Radio
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSimilarInspectorTrack(track);
                            }}
                            className="px-1.5 py-1 rounded hover:bg-white/10 text-[11px] text-studio-muted hover:text-white transition cursor-pointer"
                          >
                            Similar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              player.enqueue(track, meta);
                            }}
                            className="px-1.5 py-1 rounded hover:bg-white/10 font-mono text-[10px] text-studio-muted hover:text-white transition cursor-pointer"
                          >
                            +Q
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPlaylistPickerTrack(track);
                            }}
                            className="px-1.5 py-1 rounded hover:bg-white/10 font-mono text-[10px] text-studio-muted hover:text-white transition cursor-pointer"
                          >
                            +List
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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

export function SearchCatalogView(
  props: CatalogSharedProps & {
    externalQuery?: string | undefined;
    onExternalQueryChange?: ((next: string) => void) | undefined;
  },
) {
  const player = usePlayer();
  const { metaByTrackId } = useCatalogLookup();
  const [localQuery, setLocalQuery] = useState('');

  const query = props.externalQuery ?? localQuery;
  const setQuery = (next: string) => {
    setLocalQuery(next);
    props.onExternalQueryChange?.(next);
  };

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
          placeholder="Suche nach Alben, Künstlern, Titeln oder Codec (z.B. FLAC)..."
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
