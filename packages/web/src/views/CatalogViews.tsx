import type {
  Album,
  Artist,
  CatalogSortBy,
  Playlist,
  Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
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
  libraryId?: string | undefined;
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
  onOpenFolders?: (() => void) | undefined;
  onOpenAdmin?: (() => void) | undefined;
}

export function useCatalogLookup(libraryId?: string) {
  const scopeKey = libraryId ?? 'all';
  const artistsQuery = useQuery({
    queryKey: ['catalog', 'artists', scopeKey],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listArtists({ limit: 100, cursor, libraryId }),
      ),
  });
  const albumsQuery = useQuery({
    queryKey: ['catalog', 'albums', scopeKey],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listAlbums({ limit: 100, cursor, libraryId }),
      ),
  });
  const tracksQuery = useQuery({
    queryKey: ['catalog', 'tracks', scopeKey],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listTracks({ limit: 100, cursor, libraryId }),
      ),
  });
  const genresQuery = useQuery({
    queryKey: ['catalog', 'genres', scopeKey],
    queryFn: () => sonoraApi.listGenres(libraryId),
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
        artistCredit: artist?.name ?? 'Sonora Künstler',
        albumTitle: album?.title ?? 'Album',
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
  } = useCatalogLookup(props.libraryId);
  const [isScanningMountedMusic, setIsScanningMountedMusic] = useState(false);
  const [showAllTracks, setShowAllTracks] = useState(false);

  async function handleScanMountedMusic() {
    setIsScanningMountedMusic(true);
    try {
      const libs = await sonoraApi.adminListLibraries();
      let targetLibraries = libs.libraries.filter((l) => l.isEnabled);
      if (targetLibraries.length === 0 && libs.libraries.length === 0) {
        const discovered = await sonoraApi.adminDiscoverFsRoots();
        const readableRoots = discovered.roots.filter(
          (r) =>
            r.exists &&
            r.readable &&
            r.audioFileCount > 0 &&
            !r.alreadyRegisteredLibraryId,
        );
        if (readableRoots.length > 0) {
          const created = [];
          for (const root of readableRoots) {
            const res = await sonoraApi.adminCreateLibrary({
              name: root.label,
              rootPath: root.path,
              isEnabled: true,
              autoScan: false,
            });
            created.push(res.library);
          }
          targetLibraries = created;
        } else {
          const fallback = await sonoraApi.adminCreateLibrary({
            name: 'Hauptmediathek',
            rootPath: '.',
            isEnabled: true,
            autoScan: false,
          });
          targetLibraries = [fallback.library];
        }
      }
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
          ? `Musikordner gescannt (${String(totalScanned)} Dateien geprüft, +${String(totalAdded)} Titel importiert)`
          : 'Musikordner ist noch leer – lege deine Audiodateien in /music ab oder binde weitere Volumes im Admin Studio ein',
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

  // "Weiterspielen": exact persisted track playback positions + fallback to recent history.
  const continueListeningQuery = useQuery({
    queryKey: ['catalog', 'continue-listening', props.libraryId ?? 'all'],
    queryFn: () => sonoraApi.listContinueListening(8),
  });
  const historyQuery = useQuery({
    queryKey: ['history', 'resume'],
    queryFn: () => sonoraApi.listHistory(30),
  });

  const scopedContinueItems = useMemo(() => {
    const items = continueListeningQuery.data?.items ?? [];
    if (!props.libraryId) return items.slice(0, 4);
    return items
      .filter((item) => item.track.libraryId === props.libraryId)
      .slice(0, 4);
  }, [continueListeningQuery.data, props.libraryId]);

  const resume = useMemo(
    () => buildResumeEntries(historyQuery.data?.items ?? [], tracks, 4),
    [historyQuery.data, tracks],
  );
  const resumeTracks = useMemo(
    () =>
      scopedContinueItems.length > 0
        ? scopedContinueItems.map((item) => item.track)
        : resume.entries.map((entry) => entry.track),
    [resume, scopedContinueItems],
  );
  const resumeSectionTitle =
    scopedContinueItems.length > 0 || resume.fromHistory
      ? 'Weiterspielen'
      : 'Entdecken';

  const resumeCards = useMemo(() => {
    if (scopedContinueItems.length > 0) {
      return scopedContinueItems.map((item, idx) => {
        const { track, progress } = item;
        const meta = metaByTrackId[track.id];
        const isActiveTrack = player.currentItem?.track.id === track.id;
        const isPlayingNow = isActiveTrack && player.isPlaying;
        const totalMs =
          progress.durationMs > 0 ? progress.durationMs : track.durationMs;
        const livePct =
          isActiveTrack && durationSec > 0
            ? Math.min(100, Math.round((positionSec / durationSec) * 100))
            : null;
        const storedPct =
          totalMs > 0
            ? Math.min(
                100,
                Math.max(0, Math.round((progress.positionMs / totalMs) * 100)),
              )
            : 0;
        const remainingSec = Math.max(
          0,
          Math.round((totalMs - progress.positionMs) / 1000),
        );
        const remainingLabel =
          remainingSec >= 60
            ? `Noch ${String(Math.ceil(remainingSec / 60))} Min.`
            : remainingSec > 0
              ? `Noch ${String(remainingSec)} Sek.`
              : null;

        return {
          track,
          idx,
          title: meta?.albumTitle ?? track.title,
          subtitle: meta?.artistCredit ?? 'Sonora Künstler',
          tint: resolveArtworkTintFromString(meta?.albumTitle ?? track.title),
          isActiveTrack,
          isPlayingNow,
          progressPct: livePct ?? storedPct,
          resumePositionMs: progress.positionMs,
          remainingLabel,
        };
      });
    }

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
        subtitle: meta?.artistCredit ?? 'Sonora Künstler',
        tint: resolveArtworkTintFromString(meta?.albumTitle ?? track.title),
        isActiveTrack,
        isPlayingNow,
        progressPct: livePct ?? entry.storedProgressPct ?? 0,
        resumePositionMs: 0,
        remainingLabel: null,
      };
    });
  }, [
    durationSec,
    metaByTrackId,
    player.currentItem?.track.id,
    player.isPlaying,
    positionSec,
    resume,
    scopedContinueItems,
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
              subtitle={heroMeta?.artistCredit ?? 'Sonora Künstler'}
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
                {heroMeta?.artistCredit ?? 'Sonora Künstler'} ·{' '}
                {heroMeta?.albumTitle ?? 'Album'}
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
        <section className="sn-surface rounded-3xl p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <p className="sn-text-accent text-xs font-semibold uppercase tracking-wider">
              Mediathek einbinden
            </p>
            <h2 className="sn-text-primary text-xl font-bold tracking-tight">
              Deine Musikmediathek ist noch leer
            </h2>
            <p className="sn-text-secondary text-sm max-w-2xl">
              Lege deine eigenen Lieder (FLAC, MP3, WAV, M4A, Opus) in{' '}
              <code className="sn-text-primary font-mono">/music</code> ab oder
              binde beliebige gemountete Volumes und Ordner direkt im Admin
              Studio ein.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {props.isAdmin ? (
              <>
                {props.onOpenAdmin ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      props.onOpenAdmin?.();
                    }}
                  >
                    Volumes &amp; Ordner verwalten
                  </Button>
                ) : null}
                <Button
                  variant="primary"
                  disabled={isScanningMountedMusic}
                  onClick={() => {
                    void handleScanMountedMusic();
                  }}
                >
                  {isScanningMountedMusic
                    ? 'Musikordner wird gescannt…'
                    : 'Musikordner jetzt scannen'}
                </Button>
              </>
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
          <SectionHeader title={resumeSectionTitle} />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            {resumeCards.map((card, cardIdx) => {
              const handleActivateCard = () => {
                if (card.isActiveTrack) {
                  player.togglePlayPause();
                } else if (card.resumePositionMs > 0) {
                  player.playTrackAtPosition(
                    card.track,
                    card.resumePositionMs,
                    metaByTrackId[card.track.id],
                  );
                } else {
                  player.playTrackList(resumeTracks, card.idx, metaByTrackId);
                }
              };

              return (
                <div
                  key={card.track.id}
                  style={{ animationDelay: `${String(cardIdx * 55)}ms` }}
                  onClick={handleActivateCard}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleActivateCard();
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
                          ? `${card.track.title} pausieren`
                          : `${card.track.title} abspielen`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        handleActivateCard();
                      }}
                      className={
                        card.isActiveTrack
                          ? 'sn-playing-glow absolute bottom-3 left-3 w-10 h-10 rounded-full bg-brand text-white flex items-center justify-center shadow-lg transform scale-95 group-hover:scale-105 active:scale-90 transition-all duration-300'
                          : 'sn-hover-reveal absolute bottom-3 left-3 w-10 h-10 rounded-full bg-black/55 hover:bg-brand text-white backdrop-blur-xl flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 active:scale-90 transition-all duration-300 shadow-lg'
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
                    {card.remainingLabel ? ` · ${card.remainingLabel}` : ''}
                  </p>
                </div>
              );
            })}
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
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                    />
                    <span
                      aria-hidden="true"
                      className="sn-hover-reveal absolute bottom-3 left-3 w-10 h-10 rounded-full bg-black/60 hover:bg-brand text-white backdrop-blur-xl flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300"
                    >
                      <svg
                        className="w-4 h-4 fill-current ml-0.5"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </span>
                  </div>
                  <h4 className="font-medium text-white text-[14px] leading-snug truncate">
                    {album.title}
                  </h4>
                  <p className="text-[13px] text-studio-muted truncate">
                    {albumArtist ?? 'Sonora Künstler'}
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
                          {meta?.artistCredit ?? 'Sonora Künstler'}
                        </span>
                      </div>
                      <span className="text-studio-muted truncate hidden md:block">
                        {meta?.artistCredit ?? 'Sonora Künstler'}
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
                          ? `${track.title} aus Favoriten entfernen`
                          : `${track.title} favorisieren`
                      }
                      onClick={() => {
                        props.onToggleFavorite('track', track.id);
                      }}
                      className={`px-1.5 py-1 rounded-full hover:bg-white/10 transition cursor-pointer ${
                        isStarred
                          ? 'text-brand'
                          : 'sn-hover-reveal text-studio-muted opacity-0 group-hover:opacity-100 hover:text-white'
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
  const { pushToast } = useToast();
  const { artists, metaByTrackId } = useCatalogLookup(props.libraryId);
  const [artistSearch, setArtistSearch] = useState('');
  const [artistSortBy, setArtistSortBy] = useState<'alphabetical' | 'recent'>(
    'alphabetical',
  );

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

  if (props.selectedArtistId && artistDetailQuery.isError) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={props.onClearSelectedArtist}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
        >
          <span>‹</span>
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
                codecBadge={track.codec.toUpperCase()}
                sampleRateHz={track.sampleRateHz}
                bitsPerSample={track.bitsPerSample}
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
                onAddToQueue={() => {
                  player.enqueue(track, metaByTrackId[track.id]);
                  pushToast(`„${track.title}“ in die Warteschlange`, 'info');
                }}
              />
            ))}
          </List>
        </section>
      </div>
    );
  }

  const displayedArtists = filteredArtistsQuery.data?.items ?? artists;

  return (
    <div className="space-y-7">
      <div className="border-b border-white/[0.07] pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl sm:text-[34px] font-bold tracking-tight text-white">
            Künstler
          </h1>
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
          {displayedArtists.map((artist, idx) => {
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
    useCatalogLookup(props.libraryId);
  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [albumSearch, setAlbumSearch] = useState('');
  const [albumSortBy, setAlbumSortBy] = useState<CatalogSortBy>('alphabetical');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [compilationFilter, setCompilationFilter] = useState<
    'all' | 'albums' | 'compilations'
  >('all');
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<Track | null>(
    null,
  );
  const [similarInspectorTrack, setSimilarInspectorTrack] =
    useState<Track | null>(null);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const album of albums) {
      if (album.releaseYear !== null && album.releaseYear !== undefined) {
        years.add(album.releaseYear);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [albums]);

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
        err instanceof Error
          ? err.message
          : 'Album-Radio konnte nicht gestartet werden',
        'danger',
      );
    }
  }

  const trimmedAlbumSearch = albumSearch.trim();
  const parsedYear =
    selectedYear.trim().length > 0 ? Number(selectedYear) : undefined;
  const isCompilationParam =
    compilationFilter === 'all'
      ? undefined
      : compilationFilter === 'compilations';

  const filteredAlbumsQuery = useQuery({
    queryKey: [
      'catalog',
      'albums',
      props.libraryId ?? 'all',
      {
        genreId: selectedGenre,
        q: trimmedAlbumSearch,
        sortBy: albumSortBy,
        year: parsedYear ?? null,
        compilationFilter,
      },
    ],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listAlbums({
          limit: 100,
          cursor,
          libraryId: props.libraryId,
          genreId: selectedGenre || undefined,
          q: trimmedAlbumSearch || undefined,
          year: Number.isFinite(parsedYear) ? parsedYear : undefined,
          isCompilation: isCompilationParam,
          sortBy: albumSortBy,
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

  if (props.selectedAlbumId && albumDetailQuery.isError) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={props.onClearSelectedAlbum}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
        >
          <span>‹</span>
          <span>Alben</span>
        </button>
        <ErrorState
          title="Album konnte nicht geladen werden"
          message={
            albumDetailQuery.error instanceof Error
              ? albumDetailQuery.error.message
              : undefined
          }
          onRetry={() => {
            void albumDetailQuery.refetch();
          }}
        />
      </div>
    );
  }

  if (props.selectedAlbumId && albumDetailQuery.data) {
    const { album, artists, tracks } = albumDetailQuery.data;
    const tint = resolveArtworkTintFromString(album.title);
    const isFav = props.favoriteAlbumIds.has(album.id);
    const artistNames =
      artists.map((a) => a.artistName).join(', ') || 'Sonora Künstler';
    const hasHiResTrack = tracks.some((t) => isTrackHiRes(t));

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
                {album.isCompilation ? 'Sampler' : 'Album'}
                {album.releaseYear
                  ? ` · ${String(album.releaseYear)}`
                  : ''} · {String(tracks.length)} Titel
                {hasHiResTrack ? ' · Lossless' : ''}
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
              <List ariaLabel={`${album.title} CD ${String(discNum)}`}>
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
                      bitsPerSample={track.bitsPerSample}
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
                      onAddToQueue={() => {
                        player.enqueue(track, metaByTrackId[track.id]);
                        pushToast(
                          `„${track.title}“ in die Warteschlange`,
                          'info',
                        );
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
  const hasActiveFilters =
    Boolean(selectedGenre) ||
    Boolean(trimmedAlbumSearch) ||
    Boolean(selectedYear) ||
    compilationFilter !== 'all';

  return (
    <div className="space-y-6">
      <div className="border-b border-white/[0.07] pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl sm:text-[34px] font-bold tracking-tight text-white">
            Alben
          </h1>
          <p className="sn-text-muted sn-tabular text-xs mt-0.5">
            {String(displayedAlbums.length)} Alben
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <Input
            label="Alben filtern"
            type="search"
            placeholder="Album oder Künstler…"
            value={albumSearch}
            onChange={(e) => {
              setAlbumSearch(e.target.value);
            }}
          />

          <label className="flex flex-col gap-1 text-xs">
            <span className="sn-text-secondary font-medium">Sortierung</span>
            <select
              aria-label="Alben sortieren"
              value={albumSortBy}
              onChange={(e) => {
                setAlbumSortBy(e.target.value as CatalogSortBy);
              }}
              className="sn-input min-h-[2.5rem] text-sm"
            >
              <option value="alphabetical">Alphabetisch (A–Z)</option>
              <option value="recent">Zuletzt hinzugefügt</option>
              <option value="year">Erscheinungsjahr</option>
              <option value="most_played">Meistgespielt</option>
              <option value="quality">Audioqualität (Hi-Res)</option>
            </select>
          </label>

          {availableYears.length > 0 ? (
            <label className="flex flex-col gap-1 text-xs">
              <span className="sn-text-secondary font-medium">Jahr</span>
              <select
                aria-label="Nach Jahr filtern"
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(e.target.value);
                }}
                className="sn-input min-h-[2.5rem] text-sm"
              >
                <option value="">Alle Jahre</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {String(yr)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="flex flex-col gap-1 text-xs">
            <span className="sn-text-secondary font-medium">Format</span>
            <select
              aria-label="Nach Veröffentlichungstyp filtern"
              value={compilationFilter}
              onChange={(e) => {
                const v = e.target.value;
                setCompilationFilter(
                  v === 'albums' || v === 'compilations' ? v : 'all',
                );
              }}
              className="sn-input min-h-[2.5rem] text-sm"
            >
              <option value="all">Alben &amp; Sampler</option>
              <option value="albums">Nur Alben</option>
              <option value="compilations">Nur Sampler</option>
            </select>
          </label>
        </div>
      </div>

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
              variant={selectedGenre === g.id ? 'primary' : 'secondary'}
              onClick={() => {
                setSelectedGenre(g.id);
              }}
            >
              {g.name}
            </Button>
          ))}
        </div>
      ) : null}

      {filteredAlbumsQuery.isError ? (
        <ErrorState
          title="Alben konnten nicht geladen werden"
          message={
            filteredAlbumsQuery.error instanceof Error
              ? filteredAlbumsQuery.error.message
              : undefined
          }
          onRetry={() => {
            void filteredAlbumsQuery.refetch();
          }}
        />
      ) : filteredAlbumsQuery.isLoading && albums.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-6">
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="aspect-square w-full rounded-xl" />
        </div>
      ) : displayedAlbums.length === 0 ? (
        <EmptyState
          title="Keine Alben gefunden"
          description={
            hasActiveFilters
              ? 'Passe die aktiven Filter an oder setze die Auswahl zurück.'
              : 'Scanne deine Mediathek oder binde im Admin Studio einen Musikordner ein.'
          }
          action={
            hasActiveFilters
              ? {
                  label: 'Alle Filter zurücksetzen',
                  onClick: () => {
                    setSelectedGenre('');
                    setAlbumSearch('');
                    setSelectedYear('');
                    setCompilationFilter('all');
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
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                  />
                  <span
                    aria-hidden="true"
                    className="sn-hover-reveal pointer-events-none absolute bottom-3 left-3 w-10 h-10 rounded-full bg-black/60 hover:bg-brand text-white backdrop-blur-xl flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300"
                  >
                    <svg
                      className="w-4 h-4 fill-current ml-0.5"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                </div>
                <h3 className="truncate text-[14px] font-medium text-white leading-snug">
                  {album.title}
                </h3>
                <p className="truncate text-[13px] text-studio-muted">
                  {albumArtist ?? 'Sonora Künstler'}
                  {album.releaseYear ? ` · ${String(album.releaseYear)}` : ''}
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
  const { pushToast } = useToast();
  const { metaByTrackId } = useCatalogLookup(props.libraryId);
  const [localQuery, setLocalQuery] = useState('');

  const query = props.externalQuery ?? localQuery;
  const setQuery = (next: string) => {
    setLocalQuery(next);
    props.onExternalQueryChange?.(next);
  };

  const trimmed = query.trim();
  const searchQuery = useQuery({
    queryKey: ['catalog', 'search', props.libraryId ?? 'all', trimmed],
    queryFn: () => sonoraApi.search(trimmed, 30, props.libraryId),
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
      ) : searchQuery.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : results ? (
        results.tracks.length === 0 &&
        results.albums.length === 0 &&
        results.artists.length === 0 ? (
          <EmptyState
            title={`Keine Treffer für „${trimmed}“`}
            description="Versuche einen anderen Suchbegriff oder wechsle im Umschalter auf „Alle Mediatheken“."
            action={{
              label: 'Suche leeren',
              onClick: () => {
                setQuery('');
              },
            }}
          />
        ) : (
          <div className="space-y-6">
            <section className="space-y-3">
              <h3 className="text-base font-semibold">
                Gefundene Titel ({String(results.tracks.length)})
              </h3>
              {results.tracks.length === 0 ? (
                <p className="sn-text-muted text-xs">Keine passenden Titel.</p>
              ) : (
                <List ariaLabel="Gefundene Titel">
                  {results.tracks.map((track, idx) => (
                    <TrackRow
                      key={track.id}
                      index={idx + 1}
                      title={track.title}
                      artist={
                        metaByTrackId[track.id]?.artistCredit ??
                        'Sonora Künstler'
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
                      bitsPerSample={track.bitsPerSample}
                      isPlaying={player.currentItem?.track.id === track.id}
                      isFavorite={props.favoriteTrackIds.has(track.id)}
                      onPlay={() => {
                        player.playTrackList(
                          results.tracks,
                          idx,
                          metaByTrackId,
                        );
                      }}
                      onToggleFavorite={() => {
                        props.onToggleFavorite('track', track.id);
                      }}
                      onAddToQueue={() => {
                        player.enqueue(track, metaByTrackId[track.id]);
                        pushToast(
                          `„${track.title}“ in die Warteschlange`,
                          'info',
                        );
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
                      <div className="flex items-center gap-3 min-w-0">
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
                        <span className="truncate text-sm font-semibold">
                          {al.title}
                        </span>
                      </div>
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
                <p className="sn-text-muted text-xs">
                  Keine passenden Künstler.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {results.artists.map((ar) => (
                    <div
                      key={ar.id}
                      className="sn-surface flex items-center justify-between gap-3 p-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Cover
                          title={ar.name}
                          subtitle="Künstler"
                          tint={resolveArtworkTintFromString(ar.name)}
                          size="sm"
                          className="rounded-full"
                        />
                        <span className="truncate text-sm font-semibold">
                          {ar.name}
                        </span>
                      </div>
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
        )
      ) : null}
    </div>
  );
}

export function FolderBrowserView(props: CatalogSharedProps) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const [selectedLibraryId, setSelectedLibraryId] = useState(
    props.libraryId ?? '',
  );
  const [currentPath, setCurrentPath] = useState('');

  useEffect(() => {
    setSelectedLibraryId(props.libraryId ?? '');
    setCurrentPath('');
  }, [props.libraryId]);

  const effectiveQueryLibId = selectedLibraryId || props.libraryId || undefined;
  const foldersQuery = useQuery({
    queryKey: [
      'catalog',
      'folders',
      { libraryId: effectiveQueryLibId ?? 'auto', path: currentPath },
    ],
    queryFn: () =>
      sonoraApi.browseFolders({
        libraryId: effectiveQueryLibId,
        path: currentPath || undefined,
      }),
  });

  const activeLibraryId =
    foldersQuery.data?.selectedLibrary?.id ?? effectiveQueryLibId;
  const { metaByTrackId } = useCatalogLookup(activeLibraryId);

  const data = foldersQuery.data;
  const pathSegments = useMemo(
    () =>
      data?.currentPath
        ? data.currentPath.split('/').filter((seg) => seg.length > 0)
        : [],
    [data?.currentPath],
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-white/[0.07] pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl sm:text-[34px] font-bold tracking-tight text-white">
            Ordner
          </h1>
          <p className="sn-text-secondary text-xs mt-0.5">
            Durchsuche deine eingebundenen Musikordner nach Verzeichnisstruktur
          </p>
        </div>

        {data && data.libraries.length > 1 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {data.libraries.map((lib) => {
              const active = data.selectedLibrary?.id === lib.id;
              return (
                <Button
                  key={lib.id}
                  variant={active ? 'primary' : 'secondary'}
                  onClick={() => {
                    setSelectedLibraryId(lib.id);
                    setCurrentPath('');
                  }}
                >
                  {lib.name} ({String(lib.trackCount)})
                </Button>
              );
            })}
          </div>
        ) : null}
      </div>

      {foldersQuery.isError ? (
        <ErrorState
          title="Ordneransicht konnte nicht geladen werden"
          message={
            foldersQuery.error instanceof Error
              ? foldersQuery.error.message
              : undefined
          }
          onRetry={() => {
            void foldersQuery.refetch();
          }}
        />
      ) : foldersQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        </div>
      ) : !data || data.libraries.length === 0 ? (
        <EmptyState
          title="Noch keine Musikordner eingebunden"
          description="Binde im Admin Studio ein gemountetes Volume (/music, /media, /mnt) ein und starte einen Scan, um deine Ordnerstruktur zu durchsuchen."
          action={
            props.isAdmin && props.onOpenAdmin
              ? {
                  label: 'Admin Studio öffnen',
                  onClick: props.onOpenAdmin,
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {/* Breadcrumb & Quick Actions */}
          <div className="sn-surface flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
              {data.parentPath !== null ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCurrentPath(data.parentPath ?? '');
                  }}
                >
                  ‹ Ebene höher
                </Button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setCurrentPath('');
                }}
                className={`px-2 py-1 rounded-lg font-medium transition cursor-pointer ${
                  pathSegments.length === 0
                    ? 'sn-text-accent font-semibold bg-white/[0.06]'
                    : 'sn-text-secondary hover:text-white'
                }`}
              >
                {data.selectedLibrary?.name ?? 'Stammverzeichnis'}
              </button>
              {pathSegments.map((segment, index) => {
                const targetPath = pathSegments.slice(0, index + 1).join('/');
                const isLast = index === pathSegments.length - 1;
                return (
                  <span
                    key={targetPath}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span className="sn-text-muted" aria-hidden="true">
                      /
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentPath(targetPath);
                      }}
                      className={`px-2 py-1 rounded-lg font-medium transition cursor-pointer ${
                        isLast
                          ? 'sn-text-accent font-semibold bg-white/[0.06]'
                          : 'sn-text-secondary hover:text-white'
                      }`}
                    >
                      {segment}
                    </button>
                  </span>
                );
              })}
            </div>

            {data.tracks.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  onClick={() => {
                    player.playTrackList(data.tracks, 0, metaByTrackId);
                  }}
                >
                  ▶ Ordner abspielen ({String(data.tracks.length)})
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    for (const track of data.tracks) {
                      player.enqueue(track, metaByTrackId[track.id]);
                    }
                    pushToast(
                      `${String(data.tracks.length)} Titel aus Ordner eingereiht`,
                      'info',
                    );
                  }}
                >
                  + Alle einreihen
                </Button>
              </div>
            ) : null}
          </div>

          {/* Subfolders */}
          {data.directories.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">
                Unterordner ({String(data.directories.length)})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.directories.map((dir) => (
                  <button
                    key={dir.relativePath}
                    type="button"
                    onClick={() => {
                      setCurrentPath(dir.relativePath);
                    }}
                    className="sn-surface-interactive flex items-center justify-between gap-3 p-4 text-left hover:border-brand/40 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand"
                        aria-hidden="true"
                      >
                        <svg
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
                          />
                        </svg>
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {dir.name}
                        </p>
                        <p className="sn-text-secondary sn-tabular text-xs">
                          {String(dir.trackCount)} Titel
                          {dir.subdirectoryCount > 0
                            ? ` · ${String(dir.subdirectoryCount)} Ordner`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <span className="sn-text-muted text-sm" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* Tracks in Current Folder */}
          {data.tracks.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-base font-semibold">
                Titel in diesem Ordner ({String(data.tracks.length)})
              </h2>
              <List ariaLabel="Titel im Ordner">
                {data.tracks.map((track, idx) => (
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
                    codecBadge={track.codec.toUpperCase()}
                    sampleRateHz={track.sampleRateHz}
                    bitsPerSample={track.bitsPerSample}
                    durationSeconds={Math.max(
                      1,
                      Math.round(track.durationMs / 1000),
                    )}
                    isPlaying={player.currentItem?.track.id === track.id}
                    isFavorite={props.favoriteTrackIds.has(track.id)}
                    onPlay={() => {
                      player.playTrackList(data.tracks, idx, metaByTrackId);
                    }}
                    onToggleFavorite={() => {
                      props.onToggleFavorite('track', track.id);
                    }}
                    onAddToQueue={() => {
                      player.enqueue(track, metaByTrackId[track.id]);
                      pushToast(
                        `„${track.title}“ in die Warteschlange`,
                        'info',
                      );
                    }}
                  />
                ))}
              </List>
            </section>
          ) : data.directories.length === 0 ? (
            <EmptyState
              title="Dieser Ordner enthält noch keine gescannten Titel"
              description="Lege hier Audiodateien (FLAC, MP3, WAV, M4A, Opus) ab oder starte im Admin Studio einen neuen Scan."
            />
          ) : null}
        </div>
      )}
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
      title={`„${track.title}“ zur Playlist hinzufügen`}
    >
      <div className="space-y-3">
        {playlists.length === 0 ? (
          <p className="sn-text-secondary text-sm">
            Du hast noch keine Playlists erstellt. Lege zuerst eine im Bereich
            „Playlists“ an.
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
                    {pl.isPublic ? 'Öffentliche Playlist' : 'Private Playlist'}
                  </p>
                </div>
                <Button
                  variant="primary"
                  onClick={() => {
                    onAdd(pl.id, track.id);
                  }}
                >
                  Hinzufügen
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
          ? `„${activeTrack.title}“ mit ${String(stars)} ★ bewertet`
          : `Bewertung für „${activeTrack.title}“ entfernt`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Bewertung konnte nicht gespeichert werden',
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
          `Titel-Radio gestartet (${String(radioTracks.length)} abwechslungsreiche Titel)`,
          'success',
        );
        onClose();
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel-Radio konnte nicht gestartet werden',
        'danger',
      );
    }
  }

  return (
    <Sheet
      open={Boolean(track)}
      onClose={onClose}
      title={`Audio-DNA, Bewertung & Radio — „${track.title}“`}
    >
      <div className="space-y-5">
        {/* Per-User 1-5 Star Track Rating & Instant Track Radio */}
        <section className="sn-surface flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="sn-text-muted text-xs font-semibold uppercase tracking-wider">
              Deine Titelbewertung (für Smart Playlists)
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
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
                  Zurücksetzen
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
            Titel-Radio starten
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
                Erkannte Audio-Merkmale
              </span>
              <span className="sn-text-muted sn-tabular text-xs">
                Analyser: {seed.analyzerBackend}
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
                  Tonart &amp; Modus
                </p>
                <p className="sn-tabular text-sm font-bold">
                  {seed.musicalKey ?? 'C'}{' '}
                  {seed.musicalScale === 'minor' ? 'Moll' : 'Dur'}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Lautheit</p>
                <p className="sn-tabular text-sm font-bold">
                  {(seed.loudnessLufs ?? -18).toFixed(1)} LUFS
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">
                  Tanzbarkeit
                </p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.danceability ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Energie</p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.energy ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Stimmung</p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.valence ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">Akustik</p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round((seed.acousticness ?? 0) * 100))}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--sn-border-subtle)] p-2.5">
                <p className="sn-text-muted text-[11px] uppercase">
                  Schwerpunkt
                </p>
                <p className="sn-tabular text-sm font-bold">
                  {String(Math.round(seed.spectralCentroidHz ?? 0))} Hz
                </p>
              </div>
            </div>
          </section>
        ) : (
          <div className="sn-surface p-4 text-xs">
            <p className="sn-text-secondary">
              Für diesen Titel stehen die Audio-Merkmale noch aus. Starte oder
              setze die Hintergrund-Analyse im Admin Studio fort.
            </p>
          </div>
        )}

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold">
              Ähnlichste Titel ({String(items.length)})
            </h4>
            {items.length > 0 ? (
              <Button
                variant="primary"
                onClick={() => {
                  const mixTracks = [track, ...items.map((item) => item.track)];
                  player.playTrackList(mixTracks, 0, metaByTrackId);
                  pushToast(
                    `Ähnlichkeits-Mix wird abgespielt (${String(mixTracks.length)} Titel)`,
                    'success',
                  );
                  onClose();
                }}
              >
                Ähnlichkeits-Mix abspielen ({String(items.length + 1)})
              </Button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className="sn-text-secondary text-xs">
              Noch keine ähnlichen Titel verfügbar.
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
                          {String(pct)}% passend
                        </span>
                      </div>
                      <p className="sn-text-secondary truncate text-xs">
                        {meta?.artistCredit ?? 'Sonora Künstler'} ·{' '}
                        {String(Math.round(item.features.bpm ?? 0))} BPM ·{' '}
                        {item.features.musicalKey ?? 'C'}{' '}
                        {item.features.musicalScale === 'minor'
                          ? 'Moll'
                          : 'Dur'}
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
                        Abspielen
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          player.enqueue(item.track, meta);
                          pushToast(
                            `„${item.track.title}“ in die Warteschlange`,
                            'info',
                          );
                        }}
                      >
                        + Warteschlange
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
