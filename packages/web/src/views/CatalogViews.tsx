import type { Album, Artist, Playlist, Track } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  EmptyState,
  formatTrackHiResBadge,
  Input,
  isTrackHiRes,
  List,
  SectionHeader,
  Sheet,
  Skeleton,
  TrackRow,
  useToast,
} from '../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../design-system/theme.js';
import { usePlayer, usePlayerTime } from '../player/PlayerContext.js';
import { buildResumeEntries } from '../resume.js';
import { fetchAllPaginated } from '../utils/pagination.js';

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
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listArtists({ limit: 100, cursor }),
      ),
  });
  const albumsQuery = useQuery({
    queryKey: ['catalog', 'albums'],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listAlbums({ limit: 100, cursor }),
      ),
  });
  const tracksQuery = useQuery({
    queryKey: ['catalog', 'tracks'],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listTracks({ limit: 100, cursor }),
      ),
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
  const { positionSec, durationSec } = usePlayerTime();
  const {
    albums,
    tracks,
    isLoading,
    artistById,
    metaByTrackId,
    ratingByTrackId,
  } = useCatalogLookup();
  const [isScanningMountedMusic, setIsScanningMountedMusic] = useState(false);
  const [showAllTracks, setShowAllTracks] = useState(false);

  async function handleScanMountedMusic() {
    setIsScanningMountedMusic(true);
    try {
      const libs = await sonoraApi.adminListLibraries();
      const targetLibraries =
        libs.libraries.length > 0
          ? libs.libraries.filter((l) => l.isEnabled)
          : [
              (
                await sonoraApi.adminCreateLibrary({
                  name: 'Hauptmediathek',
                  rootPath: '.',
                  isEnabled: true,
                })
              ).library,
            ];
      let totalScanned = 0;
      let totalAdded = 0;
      for (const lib of targetLibraries) {
        const res = await sonoraApi.adminTriggerScan(lib.id, true);
        totalScanned += res.scanRun?.filesScanned ?? 0;
        totalAdded += res.scanRun?.tracksAdded ?? 0;
      }
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      pushToast(
        totalScanned > 0
          ? `Musikordner gescannt (${totalScanned} Dateien geprüft, +${totalAdded} Titel importiert)`
          : 'Ordner /music ist noch leer – lege deine Audiodateien in ./music ab',
        totalScanned > 0 ? 'success' : 'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Musikordner konnte nicht gescannt werden',
        'danger',
      );
    } finally {
      setIsScanningMountedMusic(false);
    }
  }

  // "Weiterspielen": real play history (one card per track) with stored progress.
  const historyQuery = useQuery({
    queryKey: ['history', 'resume'],
    queryFn: () => sonoraApi.listHistory(30),
  });
  const resume = useMemo(
    () => buildResumeEntries(historyQuery.data?.items ?? [], tracks, 4),
    [historyQuery.data, tracks],
  );
  const resumeTracks = useMemo(
    () => resume.entries.map((entry) => entry.track),
    [resume],
  );
  const resumeCards = useMemo(() => {
    return resume.entries.map((entry, idx) => {
      const { track } = entry;
      const meta = metaByTrackId[track.id];
      const isActiveTrack = player.currentItem?.track.id === track.id;
      const isPlayingNow = isActiveTrack && player.isPlaying;
      const livePct =
        isActiveTrack && durationSec > 0
          ? Math.min(100, Math.round((positionSec / durationSec) * 100))
          : null;

      return {
        track,
        idx,
        title: meta?.albumTitle ?? track.title,
        subtitle: meta?.artistCredit ?? 'Sonora Artist',
        tint: resolveArtworkTintFromString(meta?.albumTitle ?? track.title),
        isActiveTrack,
        isPlayingNow,
        progressPct: livePct ?? entry.storedProgressPct ?? 0,
      };
    });
  }, [
    durationSec,
    metaByTrackId,
    player.currentItem?.track.id,
    player.isPlaying,
    positionSec,
    resume,
  ]);
  const displayedHistoryTracks = showAllTracks ? tracks : tracks.slice(0, 8);
  const heroTrack = player.currentItem?.track ?? tracks[0] ?? null;
  const heroMeta = heroTrack ? metaByTrackId[heroTrack.id] : undefined;
  const heroTint = resolveArtworkTintFromString(
    heroMeta?.albumTitle ?? heroTrack?.title ?? 'Sonora',
  );

  return (
    <div className="space-y-10">
      {/* Apple Music Page Header */}
      <div className="border-b border-white/[0.07] pb-3.5 flex items-end justify-between gap-4">
        <h1 className="sn-title-lg">Start</h1>
        {tracks.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              player.playTrackList(tracks, 0, metaByTrackId);
            }}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white transition cursor-pointer"
          >
            <svg
              className="w-3.5 h-3.5 fill-current text-brand"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M8 5v14l11-7z" />
            </svg>
            Alle wiedergeben
          </button>
        ) : null}
      </div>

      {/* Apple Music "Heute für dich" Spotlight Hero Card */}
      {heroTrack ? (
        <section
          className="sn-hero p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-6"
          data-art-tint={heroTint}
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0 flex-1">
            <Cover
              title={heroMeta?.albumTitle ?? heroTrack.title}
              subtitle={heroMeta?.artistCredit ?? 'Sonora Studio'}
              src={
                heroTrack.coverArtPath
                  ? sonoraApi.getCoverUrl(heroTrack.id, '512')
                  : null
              }
              tint={heroTint}
              size="lg"
              className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl shadow-2xl shrink-0"
            />
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="sn-eyebrow">Heute für dich</span>
                <span
                  className={`sn-chip ${
                    isTrackHiRes(heroTrack) ? 'sn-chip--accent' : ''
                  }`}
                >
                  {formatTrackHiResBadge(heroTrack)}
                </span>
                <span className="sn-chip">DSP: {player.activePreset.name}</span>
              </div>
              <h2 className="sn-title truncate">{heroTrack.title}</h2>
              <p className="sn-body truncate">
                {heroMeta?.artistCredit ?? 'Sonora Studio'} ·{' '}
                {heroMeta?.albumTitle ?? 'Studio Master'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="primary"
              onClick={() => {
                player.playTrack(heroTrack, heroMeta);
              }}
            >
              ▶ Sofort abspielen
            </Button>
            {heroTrack.albumId ? (
              <Button
                variant="secondary"
                onClick={() => {
                  if (heroTrack.albumId) {
                    props.onSelectAlbum(heroTrack.albumId);
                  }
                }}
              >
                Album öffnen
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Empty Library Onboarding Callout when 0 tracks */}
      {!isLoading && tracks.length === 0 ? (
        <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">
              Mediathek einbinden
            </p>
            <h2 className="text-xl font-bold text-white tracking-tight">
              Deine Musikmediathek ist noch leer
            </h2>
            <p className="text-sm text-studio-muted max-w-2xl">
              Lege deine eigenen Lieder (FLAC, MP3, WAV, M4A, Opus) in den
              Ordner <code className="text-white font-mono">./music</code> (oder
              mounte deinen Musikordner in Docker nach{' '}
              <code className="text-white font-mono">/music</code>) und starte
              den Scan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {props.isAdmin ? (
              <Button
                variant="primary"
                disabled={isScanningMountedMusic}
                onClick={() => {
                  void handleScanMountedMusic();
                }}
              >
                {isScanningMountedMusic
                  ? 'Musikordner wird gescannt…'
                  : 'Musikordner (/music) jetzt scannen'}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="aspect-square w-full rounded-xl" />
        </div>
      ) : null}

      {/* SECTION 1: WEITERSPIELEN (Borderless Apple Music Artwork Cards) */}
      {resumeCards.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader
            title={resume.fromHistory ? 'Weiterspielen' : 'Entdecken'}
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            {resumeCards.map((card, cardIdx) => (
              <div
                key={card.track.id}
                style={{ animationDelay: `${String(cardIdx * 55)}ms` }}
                onClick={() => {
                  if (card.isActiveTrack) {
                    player.togglePlayPause();
                  } else {
                    player.playTrackList(resumeTracks, card.idx, metaByTrackId);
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
                      player.playTrackList(
                        resumeTracks,
                        card.idx,
                        metaByTrackId,
                      );
                    }
                  }
                }}
                className="sn-card-enter sn-card-interactive group cursor-pointer flex flex-col"
              >
                {/* Borderless Square Cover with Apple Music Hover Play Button */}
                <div className="relative aspect-square rounded-xl overflow-hidden bg-studio-elevated shadow-xl shadow-black/45 mb-2.5">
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
                    className="rounded-none transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                  />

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
                        player.playTrackList(
                          resumeTracks,
                          card.idx,
                          metaByTrackId,
                        );
                      }
                    }}
                    className={
                      card.isActiveTrack
                        ? 'sn-playing-glow absolute bottom-3 left-3 w-10 h-10 rounded-full bg-brand text-white flex items-center justify-center shadow-lg transform scale-95 group-hover:scale-105 active:scale-90 transition-all duration-300'
                        : 'absolute bottom-3 left-3 w-10 h-10 rounded-full bg-black/55 hover:bg-brand text-white backdrop-blur-xl flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 active:scale-90 transition-all duration-300 shadow-lg'
                    }
                  >
                    {card.isPlayingNow ? (
                      <svg
                        className="w-4 h-4 fill-current"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                      </svg>
                    ) : (
                      <svg
                        className="w-4 h-4 fill-current ml-0.5"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    )}
                  </button>
                </div>

                {/* Minimal Progress Bar */}
                <div className="w-full bg-white/[0.12] h-1 rounded-full overflow-hidden mb-2">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ease-out ${
                      card.isActiveTrack ? 'bg-brand' : 'bg-white/65'
                    }`}
                    style={{ width: `${String(card.progressPct)}%` }}
                  />
                </div>

                {/* Clean 2-Line Apple Music Caption */}
                <h3 className="font-medium text-white text-[14px] leading-snug truncate">
                  {card.track.title}
                </h3>
                <p className="text-[13px] text-studio-muted truncate">
                  {card.subtitle}
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* SECTION 2: ZULETZT HINZUGEFÜGT (Borderless Apple Music Album Grid) */}
      {albums.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader title="Zuletzt hinzugefügt" />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            {albums.map((album, albumIdx) => {
              const tint = resolveArtworkTintFromString(album.title);
              const albumArtist = album.albumArtistId
                ? artistById.get(album.albumArtistId)?.name
                : undefined;

              return (
                <div
                  key={album.id}
                  style={{
                    animationDelay: `${String(160 + albumIdx * 55)}ms`,
                  }}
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
                  className="sn-card-enter sn-card-interactive group cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden bg-studio-elevated shadow-xl shadow-black/45 mb-2.5">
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
                    <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-3">
                      <span className="w-10 h-10 rounded-full bg-black/60 hover:bg-brand text-white backdrop-blur-xl flex items-center justify-center shadow-lg transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300">
                        <svg
                          className="w-4 h-4 fill-current ml-0.5"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </span>
                    </div>
                  </div>
                  <h4 className="font-medium text-white text-[14px] leading-snug truncate">
                    {album.title}
                  </h4>
                  <p className="text-[13px] text-studio-muted truncate">
                    {albumArtist ?? 'Sonora Artist'}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 3: TOP-TITEL (Clean Apple Music Song List) */}
      {tracks.length > 0 ? (
        <section className="space-y-3">
          <SectionHeader
            title="Titel"
            actionLabel={
              showAllTracks
                ? 'Weniger anzeigen'
                : `Alle anzeigen (${String(tracks.length)})`
            }
            onAction={
              tracks.length > 8
                ? () => {
                    setShowAllTracks((prev) => !prev);
                  }
                : undefined
            }
          />

          <div className="space-y-0.5">
            {displayedHistoryTracks.map((track, idx) => {
              const meta = metaByTrackId[track.id];
              const isPlayingThis = player.currentItem?.track.id === track.id;
              const isStarred = props.favoriteTrackIds.has(track.id);
              const userRating = ratingByTrackId.get(track.id);
              const tint = resolveArtworkTintFromString(
                meta?.albumTitle ?? track.title,
              );
              const durationSeconds = Math.max(
                1,
                Math.round(track.durationMs / 1000),
              );

              return (
                <div
                  key={track.id}
                  onClick={() => {
                    player.playTrackList(tracks, idx, metaByTrackId);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      player.playTrackList(tracks, idx, metaByTrackId);
                    }
                  }}
                  className={`group flex items-center justify-between gap-4 rounded-xl px-3 py-2 text-[13px] transition-colors cursor-pointer ${
                    isPlayingThis
                      ? 'bg-white/[0.08]'
                      : 'hover:bg-white/[0.05] even:bg-white/[0.015]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0">
                      <Cover
                        title={meta?.albumTitle ?? track.title}
                        subtitle={meta?.artistCredit ?? 'Sonora'}
                        src={
                          track.coverArtPath
                            ? sonoraApi.getCoverUrl(track.id, '128')
                            : null
                        }
                        tint={tint}
                        size="sm"
                        className="w-10 h-10 rounded-lg"
                      />
                      {isPlayingThis ? (
                        <div
                          className="absolute inset-0 bg-black/50 flex items-center justify-center"
                          aria-hidden="true"
                        >
                          <div className="flex items-end gap-0.5 h-3">
                            <span className="w-0.5 bg-brand eq-bar-1 rounded-full" />
                            <span className="w-0.5 bg-brand eq-bar-2 rounded-full" />
                            <span className="w-0.5 bg-brand eq-bar-3 rounded-full" />
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-[1.5fr_1fr_1fr] items-center gap-2">
                      <div className="min-w-0">
                        <span
                          className={`font-medium block truncate ${
                            isPlayingThis
                              ? 'text-brand font-semibold'
                              : 'text-white'
                          }`}
                        >
                          {track.title}
                        </span>
                        <span className="text-xs text-studio-muted truncate block md:hidden">
                          {meta?.artistCredit ?? 'Sonora Artist'}
                        </span>
                      </div>
                      <span className="text-studio-muted truncate hidden md:block">
                        {meta?.artistCredit ?? 'Sonora Artist'}
                      </span>
                      <span className="text-studio-muted truncate hidden lg:block">
                        {meta?.albumTitle ?? 'Album'}
                      </span>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-3 shrink-0"
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  >
                    {userRating ? (
                      <span className="text-xs text-brand">
                        {String(userRating)}★
                      </span>
                    ) : null}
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
                      className={`px-1.5 py-1 rounded-full hover:bg-white/10 transition cursor-pointer ${
                        isStarred
                          ? 'text-brand'
                          : 'text-studio-muted opacity-0 group-hover:opacity-100 hover:text-white'
                      }`}
                    >
                      {isStarred ? '♥' : '♡'}
                    </button>
                    <span className="sn-tabular text-xs text-studio-muted w-10 text-right">
                      {formatDurationSeconds(durationSeconds)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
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
      <div className="space-y-8">
        <div>
          <button
            type="button"
            onClick={props.onClearSelectedArtist}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <span>‹</span>
            <span>Künstler</span>
          </button>
        </div>

        {/* Apple Music Artist Hero */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 border-b border-white/[0.07] pb-6">
          <div className="flex items-center gap-5">
            <Cover
              title={artist.name}
              subtitle="Künstler"
              tint={resolveArtworkTintFromString(artist.name)}
              size="lg"
              className="w-28 h-28 sm:w-36 sm:h-36 rounded-full shadow-2xl"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand">
                Künstler
              </p>
              <h1 className="mt-1 text-3xl sm:text-5xl font-bold tracking-tight text-white">
                {artist.name}
              </h1>
              <p className="text-sm text-studio-muted mt-1.5">
                {String(albums.length)} Alben · {String(tracks.length)} Titel
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              variant="primary"
              disabled={tracks.length === 0}
              onClick={() => {
                player.playTrackList(tracks, 0, metaByTrackId);
              }}
            >
              ▶ Wiedergabe
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                props.onToggleFavorite('artist', artist.id);
              }}
            >
              {isFav ? '♥ Favorit' : '♡ Favorisieren'}
            </Button>
          </div>
        </section>

        {/* Borderless Albums by Artist */}
        <section className="space-y-4">
          <h3 className="text-xl font-bold tracking-tight text-white">Alben</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            {albums.map((al) => (
              <div
                key={al.id}
                onClick={() => {
                  props.onSelectAlbum(al.id);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    props.onSelectAlbum(al.id);
                  }
                }}
                className="sn-card-interactive group cursor-pointer flex flex-col"
              >
                <div className="aspect-square rounded-xl overflow-hidden shadow-lg shadow-black/40 mb-2.5">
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
                <p className="truncate text-[14px] font-medium text-white">
                  {al.title}
                </p>
                <p className="text-[13px] text-studio-muted">
                  {al.releaseYear ?? 'Album'}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-xl font-bold tracking-tight text-white">
            Top-Titel
          </h3>
          <List ariaLabel={`Tracks by ${artist.name}`}>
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
                codecBadge={track.codec.toUpperCase()}
                sampleRateHz={track.sampleRateHz}
                durationSeconds={Math.max(
                  1,
                  Math.round(track.durationMs / 1000),
                )}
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
    <div className="space-y-7">
      <div className="border-b border-white/[0.07] pb-3.5 flex items-end justify-between">
        <h1 className="text-3xl sm:text-[34px] font-bold tracking-tight text-white">
          Künstler
        </h1>
        <span className="sn-tabular text-xs text-studio-muted">
          {String(artists.length)} Künstler
        </span>
      </div>

      {artists.length === 0 ? (
        <EmptyState
          title="Noch keine Künstler in der Mediathek"
          description="Scanne deine Mediathek oder lade die Demo-Mediathek auf der Startseite."
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-7">
          {artists.map((artist, idx) => {
            return (
              <div
                key={artist.id}
                style={{ animationDelay: `${String(idx * 45)}ms` }}
                onClick={() => {
                  props.onSelectArtist(artist.id);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    props.onSelectArtist(artist.id);
                  }
                }}
                className="sn-card-enter sn-card-interactive group flex flex-col items-center text-center cursor-pointer"
              >
                <div className="relative w-36 h-36 sm:w-40 sm:h-40 rounded-full overflow-hidden shadow-xl shadow-black/45 mb-3">
                  <Cover
                    title={artist.name}
                    subtitle="Künstler"
                    tint={resolveArtworkTintFromString(artist.name)}
                    size="fill"
                    className="rounded-full transition-transform duration-500 group-hover:scale-105"
                  />
                </div>
                <h3 className="truncate text-[14px] font-medium text-white group-hover:text-brand transition-colors max-w-full">
                  {artist.name}
                </h3>
                <p className="text-[12px] text-studio-muted">Künstler</p>
              </div>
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
  const { albums, genres, artistById, metaByTrackId, ratingByTrackId } =
    useCatalogLookup();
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
          `Album-Radio gestartet: „${album.title}“ (${String(radioTracks.length)} Titel)`,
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
      fetchAllPaginated((cursor) =>
        sonoraApi.listAlbums({
          limit: 100,
          cursor,
          genreId: selectedGenre || undefined,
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
      <div className="space-y-8">
        <div>
          <button
            type="button"
            onClick={props.onClearSelectedAlbum}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <span>‹</span>
            <span>Alben</span>
          </button>
        </div>

        {/* Apple Music Album Detail Hero */}
        <section
          className="flex flex-col sm:flex-row items-start sm:items-end gap-6 sm:gap-8 pb-6 border-b border-white/[0.07]"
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
              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white">
                {album.title}
              </h1>
              <p className="text-lg sm:text-xl font-semibold text-brand mt-1">
                {artistNames}
              </p>
              <p className="text-xs font-medium uppercase tracking-wider text-studio-muted mt-1.5">
                {album.isCompilation ? 'Compilation' : 'Album'}
                {album.releaseYear ? ` · ${String(album.releaseYear)}` : ''} ·
                Lossless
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
                ▶ Wiedergabe
              </Button>
              <Button
                variant="secondary"
                disabled={tracks.length === 0}
                onClick={() => {
                  void handleStartAlbumRadio(album);
                }}
              >
                Radio starten
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  props.onToggleFavorite('album', album.id);
                }}
              >
                {isFav ? '♥ In Mediathek' : '+ Mediathek'}
              </Button>
            </div>
          </div>
        </section>

        {discNumbers.map((discNum) => {
          const discTracks = discsMap.get(discNum) ?? [];
          return (
            <section key={discNum} className="space-y-2">
              {discNumbers.length > 1 ? (
                <h3 className="text-xs font-semibold uppercase tracking-wider text-studio-muted px-3">
                  CD {String(discNum)}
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
                      coverSrc={
                        track.coverArtPath
                          ? sonoraApi.getCoverUrl(track.id, '128')
                          : null
                      }
                      codecBadge={track.codec.toUpperCase()}
                      sampleRateHz={track.sampleRateHz}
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
                            Ähnlich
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
    <div className="space-y-7">
      <div className="border-b border-white/[0.07] pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl sm:text-[34px] font-bold tracking-tight text-white">
          Alben
        </h1>

        {genres.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant={selectedGenre === '' ? 'primary' : 'secondary'}
              onClick={() => {
                setSelectedGenre('');
              }}
            >
              Alle Genres
            </Button>
            {genres.map((g) => (
              <Button
                key={g.id}
                variant={selectedGenre === g.name ? 'primary' : 'secondary'}
                onClick={() => {
                  setSelectedGenre(g.name);
                }}
              >
                {g.name}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {displayedAlbums.length === 0 ? (
        <EmptyState
          title="Keine Alben gefunden"
          description="Passe die Filter an oder scanne deine Mediathek neu."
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
                className="sn-card-enter sn-card-interactive group cursor-pointer flex flex-col"
              >
                <div className="relative aspect-square rounded-xl overflow-hidden bg-studio-elevated shadow-xl shadow-black/45 mb-2.5">
                  <Cover
                    title={album.title}
                    subtitle={
                      albumArtist ??
                      (album.releaseYear ? String(album.releaseYear) : 'Album')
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
                  <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-3">
                    <span className="w-10 h-10 rounded-full bg-black/60 hover:bg-brand text-white backdrop-blur-xl flex items-center justify-center shadow-lg transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300">
                      <svg
                        className="w-4 h-4 fill-current ml-0.5"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </span>
                  </div>
                </div>
                <h3 className="truncate text-[14px] font-medium text-white leading-snug">
                  {album.title}
                </h3>
                <p className="truncate text-[13px] text-studio-muted">
                  {albumArtist ?? 'Sonora Artist'}
                </p>
              </div>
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
          label="Bibliothek durchsuchen"
          placeholder="Alben, Künstler, Titel suchen"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          helperText="Volltextsuche über Alben, Künstler und Titel."
        />
      </div>

      {trimmed.length === 0 ? (
        <EmptyState
          title="Katalog durchsuchen"
          description="Gib oben einen Suchbegriff ein (z. B. Künstler, Album oder Titel), um die Mediathek in Echtzeit zu durchsuchen."
        />
      ) : searchQuery.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : results ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <h3 className="text-base font-semibold">
              Gefundene Titel ({String(results.tracks.length)})
            </h3>
            {results.tracks.length === 0 ? (
              <p className="sn-text-muted text-xs">Keine passenden Titel.</p>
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
              Gefundene Alben ({String(results.albums.length)})
            </h3>
            {results.albums.length === 0 ? (
              <p className="sn-text-muted text-xs">Keine passenden Alben.</p>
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
                      Album öffnen
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-base font-semibold">
              Gefundene Künstler ({String(results.artists.length)})
            </h3>
            {results.artists.length === 0 ? (
              <p className="sn-text-muted text-xs">Keine passenden Künstler.</p>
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
                      Künstler öffnen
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
