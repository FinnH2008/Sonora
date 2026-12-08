import type { Track } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  FolderIcon,
  PauseIcon,
  PlayIcon,
  RadioIcon,
  SparklesIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  ErrorState,
  formatTrackHiResBadge,
  isTrackHiRes,
  List,
  SectionHeader,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer, usePlayerTime } from '../../player/PlayerContext.js';
import { buildResumeEntries } from '../../resume.js';
import { localizeCatalogLabel } from '../../utils/i18n.js';
import {
  type CatalogSharedProps,
  sortAlbumsByCreatedAtDesc,
} from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

function ResumeProgressBar({
  isActiveTrack,
  storedPct,
}: {
  isActiveTrack: boolean;
  storedPct: number;
}) {
  const { positionSec, durationSec } = usePlayerTime();
  const livePct =
    isActiveTrack && durationSec > 0
      ? Math.min(100, Math.round((positionSec / durationSec) * 100))
      : null;
  const pct = livePct ?? storedPct;

  return (
    <div className="w-full bg-[var(--sn-border-strong)] h-1 rounded-full overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-500 ease-out ${
          isActiveTrack ? 'bg-brand' : 'bg-[var(--sn-text-secondary)]'
        }`}
        style={{ width: `${String(pct)}%` }}
      />
    </div>
  );
}

export function HomeCatalogView(props: CatalogSharedProps) {
  const { pushToast } = useToast();
  const player = usePlayer();
  const {
    albums,
    isLoading: isCatalogLoading,
    isError,
    error,
    refetch,
    artistById,
    buildTrackMetaMap,
  } = useCatalogLookup(props.libraryId, { includeTracks: false });

  const recentTracksQuery = useQuery({
    queryKey: ['catalog', 'home-recent-tracks', props.libraryId ?? 'all'],
    staleTime: 60_000,
    queryFn: () =>
      sonoraApi.listTracks({
        limit: 30,
        sortBy: 'recent',
        libraryId: props.libraryId,
      }),
  });

  const tracks = useMemo(
    () => recentTracksQuery.data?.items ?? [],
    [recentTracksQuery.data],
  );
  const isLoading = isCatalogLoading && albums.length === 0;

  const [showAllTracks, setShowAllTracks] = useState(false);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [activeDecadeLoading, setActiveDecadeLoading] = useState<number | null>(
    null,
  );

  // "Weiterspielen": exact persisted track playback positions + fallback to recent history.
  const continueListeningQuery = useQuery({
    queryKey: ['catalog', 'continue-listening', props.libraryId ?? 'all'],
    queryFn: () => sonoraApi.listContinueListening(8),
  });
  const historyQuery = useQuery({
    queryKey: ['history', 'resume'],
    queryFn: () => sonoraApi.listHistory(30),
  });

  // Discovery Hubs: Stimmungs-Stationen, Dekaden-Zeitreise, Vergessene Schätze & Sammlungen
  const discoveryQuery = useQuery({
    queryKey: ['catalog', 'discover', 'hubs', props.libraryId ?? 'all'],
    queryFn: () => sonoraApi.getDiscoveryHubs(props.libraryId),
    enabled: tracks.length > 0 || albums.length > 0,
  });

  const scopedContinueItems = useMemo(() => {
    const items = continueListeningQuery.data?.items ?? [];
    if (!props.libraryId) return items.slice(0, 4);
    return items
      .filter((item) => item.track.libraryId === props.libraryId)
      .slice(0, 4);
  }, [continueListeningQuery.data, props.libraryId]);

  const metaByTrackId = useMemo(() => {
    const allKnownTracks: Track[] = [...tracks];
    if (player.currentItem?.track) {
      allKnownTracks.push(player.currentItem.track);
    }
    for (const item of scopedContinueItems) {
      allKnownTracks.push(item.track);
    }
    if (discoveryQuery.data) {
      for (const hub of discoveryQuery.data.moodHubs) {
        for (const t of hub.tracks) {
          allKnownTracks.push(t);
        }
      }
      for (const gem of discoveryQuery.data.forgottenGems) {
        allKnownTracks.push(gem);
      }
    }
    return buildTrackMetaMap(allKnownTracks);
  }, [
    tracks,
    player.currentItem?.track,
    scopedContinueItems,
    discoveryQuery.data,
    buildTrackMetaMap,
  ]);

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
  const hasResumeActivity =
    scopedContinueItems.length > 0 || resume.fromHistory;

  const resumeCards = useMemo(() => {
    if (!hasResumeActivity) {
      return [];
    }
    if (scopedContinueItems.length > 0) {
      return scopedContinueItems.map((item, idx) => {
        const { track, progress } = item;
        const meta = metaByTrackId[track.id];
        const isActiveTrack = player.currentItem?.track.id === track.id;
        const isPlayingNow = isActiveTrack && player.isPlaying;
        const totalMs =
          progress.durationMs > 0 ? progress.durationMs : track.durationMs;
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
          title: localizeCatalogLabel(meta?.albumTitle ?? track.title),
          subtitle: localizeCatalogLabel(
            meta?.artistCredit ?? track.artistName ?? 'Unbekannter Künstler',
          ),
          tint: resolveArtworkTintFromString(meta?.albumTitle ?? track.title),
          isActiveTrack,
          isPlayingNow,
          storedPct,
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

      return {
        track,
        idx,
        title: localizeCatalogLabel(meta?.albumTitle ?? track.title),
        subtitle: localizeCatalogLabel(
          meta?.artistCredit ?? track.artistName ?? 'Unbekannter Künstler',
        ),
        tint: resolveArtworkTintFromString(meta?.albumTitle ?? track.title),
        isActiveTrack,
        isPlayingNow,
        storedPct: entry.storedProgressPct ?? 0,
        resumePositionMs: 0,
        remainingLabel: null,
      };
    });
  }, [
    hasResumeActivity,
    metaByTrackId,
    player.currentItem?.track.id,
    player.isPlaying,
    resume,
    scopedContinueItems,
  ]);

  async function handleQuickPlayAlbum(albumId: string) {
    const localAlbumTracks = tracks.filter((t) => t.albumId === albumId);
    try {
      const detail = await sonoraApi.getAlbum(albumId);
      if (detail.tracks.length > 0) {
        player.playTrackList(
          detail.tracks,
          0,
          buildTrackMetaMap(detail.tracks),
        );
        return;
      }
    } catch {
      if (localAlbumTracks.length > 0) {
        player.playTrackList(
          localAlbumTracks,
          0,
          buildTrackMetaMap(localAlbumTracks),
        );
        return;
      }
    }
    if (localAlbumTracks.length > 0) {
      player.playTrackList(
        localAlbumTracks,
        0,
        buildTrackMetaMap(localAlbumTracks),
      );
      return;
    }
    props.onSelectAlbum(albumId);
  }

  async function handleStartDecadeRadio(decade: number) {
    setActiveDecadeLoading(decade);
    try {
      const res = await sonoraApi.getDecadeRadio(decade, 25);
      const radioTracks = res.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, buildTrackMetaMap(radioTracks));
        pushToast(
          `Dekaden-Radio ${String(decade)}er gestartet (${String(radioTracks.length)} Titel)`,
          'success',
        );
      } else {
        pushToast(
          `Keine Radio-Titel für die ${String(decade)}er gefunden`,
          'info',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Dekaden-Radio konnte nicht gestartet werden',
        'danger',
      );
    } finally {
      setActiveDecadeLoading(null);
    }
  }

  async function handleOpenOrPlayCollection(
    collectionId: string,
    collectionName: string,
  ) {
    if (props.onOpenCollections) {
      props.onOpenCollections(collectionId);
      return;
    }
    try {
      const detail = await sonoraApi.getCollection(collectionId);
      const colTracks: Track[] = [];
      for (const entry of detail.items) {
        if (entry.track) {
          colTracks.push(entry.track);
        } else if (entry.album) {
          colTracks.push(
            ...tracks.filter((t) => t.albumId === entry.album?.id),
          );
        }
      }
      if (colTracks.length > 0) {
        player.playTrackList(colTracks, 0, buildTrackMetaMap(colTracks));
        pushToast(`Sammlung „${collectionName}“ gestartet`, 'success');
      } else if (detail.items[0]?.album) {
        props.onSelectAlbum(detail.items[0].album.id);
      }
    } catch {
      // Ignore transient errors
    }
  }

  const recentAlbums = useMemo(
    () => sortAlbumsByCreatedAtDesc(albums).slice(0, 12),
    [albums],
  );
  const displayedTracks = showAllTracks
    ? tracks.slice(0, 24)
    : tracks.slice(0, 8);

  // Featured Spotlight Hero: showcase newest featured album/track without restarting active playback
  const featuredAlbum = recentAlbums[0] ?? null;
  const heroTrack = useMemo(() => {
    if (featuredAlbum) {
      const albumTrack = tracks.find((t) => t.albumId === featuredAlbum.id);
      if (albumTrack) return albumTrack;
    }
    return tracks[0] ?? player.currentItem?.track ?? null;
  }, [featuredAlbum, player.currentItem?.track, tracks]);

  const heroMeta = heroTrack ? metaByTrackId[heroTrack.id] : undefined;
  const heroTint = resolveArtworkTintFromString(
    heroMeta?.albumTitle ?? heroTrack?.title ?? 'Sonora',
  );
  const isHeroTrackCurrent =
    Boolean(heroTrack) && player.currentItem?.track.id === heroTrack?.id;
  const isHeroPlaying = isHeroTrackCurrent && player.isPlaying;

  const discovery = discoveryQuery.data;
  const moodHubs = discovery?.moodHubs ?? [];
  const decades = discovery?.decades ?? [];
  const forgottenGems = discovery?.forgottenGems ?? [];
  const curatedCollections = discovery?.collections ?? [];

  return (
    <div className="space-y-10">
      {/* Studio Page Header */}
      <div className="sn-hairline-b pb-3.5 flex items-end justify-between gap-4">
        <h1 className="sn-title-lg">Start</h1>
        {tracks.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              player.playTrackList(tracks, 0, metaByTrackId);
            }}
            className="inline-flex min-h-9 items-center gap-2 rounded-full bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] px-4 py-1.5 text-xs font-semibold sn-text-primary transition hover:opacity-90 cursor-pointer"
          >
            <PlayIcon className="w-3.5 h-3.5 text-brand" />
            <span>Alle wiedergeben</span>
          </button>
        ) : null}
      </div>

      {/* Error State if catalog query fails */}
      {isError && albums.length === 0 && tracks.length === 0 ? (
        <ErrorState
          title="Startseite konnte nicht geladen werden"
          message={error instanceof Error ? error.message : undefined}
          onRetry={refetch}
        />
      ) : null}

      {/* Full-Bleed Editorial Cover Spotlight Hero */}
      {heroTrack ? (
        <section
          data-theme="dark"
          className="sn-hero-editorial sn-force-white relative overflow-hidden rounded-[26px] border border-white/[0.12] bg-[#0e0e14] min-h-[212px] sm:min-h-[252px] flex items-end shadow-[0_24px_56px_-18px_rgba(0,0,0,0.72)]"
          data-art-tint={heroTint}
        >
          {/* Blurred Full-Bleed Artwork Backdrop */}
          {heroTrack.coverArtPath ? (
            <img
              src={sonoraApi.getCoverUrl(
                heroTrack.albumId ?? heroTrack.id,
                '512',
              )}
              alt=""
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover scale-115 blur-2xl opacity-55"
            />
          ) : (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand/25 via-[#181822] to-[#0a0a0f]"
            />
          )}
          {/* Editorial Vignette Scrim for Guaranteed Contrast */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/84 via-black/58 to-black/36"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/88 via-black/24 to-black/10"
          />

          <div className="relative z-10 w-full p-5 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
            <div className="flex flex-row items-center sm:items-end gap-4 sm:gap-6 min-w-0 flex-1">
              <Cover
                title={localizeCatalogLabel(
                  heroMeta?.albumTitle ?? heroTrack.title,
                )}
                subtitle={localizeCatalogLabel(
                  heroMeta?.artistCredit ?? 'Sonora Künstler',
                )}
                src={
                  heroTrack.coverArtPath
                    ? sonoraApi.getCoverUrl(
                        heroTrack.albumId ?? heroTrack.id,
                        '512',
                      )
                    : null
                }
                tint={heroTint}
                size="lg"
                className="w-24 h-24 sm:w-36 sm:h-36 rounded-2xl shadow-[0_20px_48px_rgba(0,0,0,0.65)] ring-1 ring-white/20 shrink-0"
              />
              <div className="space-y-1.5 sm:space-y-2 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-white/[0.12] backdrop-blur-md border border-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white/90">
                    Heute im Fokus
                  </span>
                  {(() => {
                    const badge = formatTrackHiResBadge(heroTrack);
                    if (!badge) return null;
                    const hiRes = isTrackHiRes(heroTrack);
                    return (
                      <span
                        className={`inline-flex items-center rounded-full backdrop-blur-md px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${
                          hiRes
                            ? 'bg-brand/25 border border-brand/45 text-white'
                            : 'bg-white/[0.1] border border-white/15 text-white/80'
                        }`}
                      >
                        {badge}
                      </span>
                    );
                  })()}
                </div>

                <h2 className="text-xl sm:text-[32px] font-extrabold tracking-tight leading-[1.08] text-white line-clamp-2 sm:line-clamp-1 break-words">
                  {heroTrack.title}
                </h2>
                <p className="text-sm sm:text-[15px] text-white/75 font-medium line-clamp-1">
                  {localizeCatalogLabel(
                    heroMeta?.artistCredit ?? 'Sonora Künstler',
                  )}{' '}
                  · {localizeCatalogLabel(heroMeta?.albumTitle ?? 'Album')}
                </p>

                {heroTrack.albumId ? (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (heroTrack.albumId) {
                          props.onSelectAlbum(heroTrack.albumId);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.12] hover:bg-white/[0.2] border border-white/15 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold text-white transition-all active:scale-95 cursor-pointer"
                    >
                      Album öffnen
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                aria-label={
                  isHeroPlaying
                    ? `${heroTrack.title} pausieren`
                    : isHeroTrackCurrent
                      ? `${heroTrack.title} weiterspielen`
                      : `${heroTrack.title} sofort abspielen`
                }
                title={
                  isHeroPlaying
                    ? 'Pausieren'
                    : isHeroTrackCurrent
                      ? 'Weiterspielen'
                      : 'Sofort abspielen'
                }
                onClick={() => {
                  if (isHeroTrackCurrent) {
                    player.togglePlayPause();
                  } else {
                    player.playTrack(heroTrack, heroMeta);
                  }
                }}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-brand hover:bg-brand-hover text-white flex items-center justify-center shadow-[0_14px_34px_rgba(250,36,60,0.48)] hover:scale-105 active:scale-95 transition-all cursor-pointer"
              >
                {isHeroPlaying ? (
                  <PauseIcon className="w-6 h-6 shrink-0" />
                ) : (
                  <PlayIcon className="w-6 h-6 ml-0.5 shrink-0" />
                )}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {/* Empty Library Onboarding Callout when 0 tracks */}
      {!isLoading && !isError && tracks.length === 0 ? (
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
                {props.onOpenSetup ? (
                  <Button variant="primary" onClick={props.onOpenSetup}>
                    Einrichtungs-Assistent starten
                  </Button>
                ) : null}
                {props.onOpenAdmin ? (
                  <Button
                    variant={props.onOpenSetup ? 'secondary' : 'primary'}
                    onClick={props.onOpenAdmin}
                  >
                    Volumes &amp; Ordner verwalten
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {isLoading && tracks.length === 0 && albums.length === 0 ? (
        <div className="space-y-6">
          <div className="sn-grid-cards">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
          </div>
          <Skeleton variant="row" count={4} />
        </div>
      ) : null}

      {/* SECTION 1: WEITERSPIELEN (Compact Horizontal Liquid Glass Quick-Resume Pills) */}
      {resumeCards.length > 0 ? (
        <section className="space-y-3.5">
          <SectionHeader title="Weiterspielen" />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
                <button
                  key={card.track.id}
                  type="button"
                  style={{
                    animationDelay: `${String(Math.min(cardIdx, 8) * 30)}ms`,
                  }}
                  aria-label={
                    card.isPlayingNow
                      ? `${card.track.title} pausieren`
                      : `${card.track.title} weiterspielen`
                  }
                  onClick={handleActivateCard}
                  className={`sn-card-enter group flex items-center gap-3.5 rounded-[18px] p-2.5 pr-3.5 text-left border transition-all duration-200 cursor-pointer ${
                    card.isActiveTrack
                      ? 'bg-brand/[0.08] border-brand/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                      : 'bg-[var(--sn-bg-surface)] hover:bg-[var(--sn-bg-interactive)] border-[var(--sn-border-subtle)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  }`}
                >
                  <Cover
                    title={card.title}
                    subtitle={card.subtitle}
                    src={
                      card.track.coverArtPath
                        ? sonoraApi.getCoverUrl(
                            card.track.albumId ?? card.track.id,
                            '256',
                          )
                        : null
                    }
                    tint={card.tint}
                    size="sm"
                    className="w-12 h-12 rounded-xl shadow-md shrink-0 transition-transform duration-300 group-hover:scale-[1.03]"
                  />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="min-w-0">
                      <h3 className="sn-text-primary font-semibold text-[13.5px] leading-tight truncate">
                        {card.track.title}
                      </h3>
                      <p className="sn-text-muted text-[11.5px] leading-tight truncate mt-0.5">
                        {card.subtitle}
                        {card.remainingLabel ? ` · ${card.remainingLabel}` : ''}
                      </p>
                    </div>

                    {/* Leaf Progress Bar component isolating usePlayerTime() */}
                    <ResumeProgressBar
                      isActiveTrack={card.isActiveTrack}
                      storedPct={card.storedPct}
                    />
                  </div>

                  <span
                    aria-hidden="true"
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all duration-200 ${
                      card.isActiveTrack
                        ? 'bg-brand text-[var(--sn-accent-contrast)] shadow-md'
                        : 'bg-[var(--sn-bg-interactive)] text-[var(--sn-text-secondary)] group-hover:bg-brand group-hover:text-[var(--sn-accent-contrast)]'
                    }`}
                  >
                    {card.isPlayingNow ? (
                      <PauseIcon className="w-3.5 h-3.5" />
                    ) : (
                      <PlayIcon className="w-3.5 h-3.5 ml-0.5" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 2: ZULETZT HINZUGEFÜGT */}
      {recentAlbums.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader
            title="Zuletzt hinzugefügt"
            actionLabel={
              albums.length > 12
                ? `Alle anzeigen (${String(albums.length)})`
                : props.onOpenAlbums
                  ? 'Alle Alben'
                  : undefined
            }
            onAction={props.onOpenAlbums}
          />

          <div className="sn-carousel">
            {recentAlbums.map((album, albumIdx) => {
              const tint = resolveArtworkTintFromString(album.title);
              const albumArtist = album.albumArtistId
                ? artistById.get(album.albumArtistId)?.name
                : undefined;

              return (
                <div
                  key={album.id}
                  style={{
                    animationDelay: `${String(Math.min(albumIdx, 8) * 30)}ms`,
                  }}
                  className="sn-card-enter sn-card-interactive sn-cover-card group"
                >
                  <div className="sn-cover-frame w-full bg-studio-elevated">
                    <button
                      type="button"
                      onClick={() => {
                        props.onSelectAlbum(album.id);
                      }}
                      aria-label={`Album ${album.title} öffnen`}
                      className="block w-full h-full cursor-pointer text-left"
                    >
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
                    </button>
                    <button
                      type="button"
                      aria-label={`Album ${album.title} abspielen`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleQuickPlayAlbum(album.id);
                      }}
                      className="sn-hover-reveal sn-force-white absolute bottom-3 right-3 z-10 w-11 h-11 rounded-full bg-black/75 hover:bg-brand text-white hover:text-[var(--sn-accent-contrast)] flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300 cursor-pointer"
                    >
                      <PlayIcon className="w-4 h-4 ml-0.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      props.onSelectAlbum(album.id);
                    }}
                    className="min-w-0 text-left cursor-pointer"
                  >
                    <h3 className="sn-text-primary font-medium text-[14px] leading-snug truncate">
                      {album.title}
                    </h3>
                    <p className="sn-text-muted text-[13px] truncate">
                      {localizeCatalogLabel(albumArtist ?? 'Sonora Künstler')}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 3: STIMMUNGS-STATIONEN (Discovery Mood Hubs) */}
      {moodHubs.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader
            eyebrow="Audio-DNA Kuratierung"
            title="Stimmungs-Stationen"
          />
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
                  className="sn-surface-tinted sn-card-interactive p-5 text-left flex flex-col justify-between gap-4 cursor-pointer disabled:opacity-50"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="sn-eyebrow">Station</span>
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
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand">
                    <SparklesIcon className="w-3.5 h-3.5" />
                    <span>Station abspielen</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 4: DEKADEN-ZEITREISE */}
      {decades.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader eyebrow="Ära-Radio" title="Dekaden-Zeitreise" />
          <div className="sn-grid-compact">
            {decades.map((dec) => {
              const isBusy = activeDecadeLoading === dec.decade;
              return (
                <button
                  key={dec.decade}
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    void handleStartDecadeRadio(dec.decade);
                  }}
                  className="sn-surface-interactive p-4 rounded-2xl text-left space-y-2 hover:border-brand/40 transition cursor-pointer disabled:opacity-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <RadioIcon className="w-4 h-4 text-brand" />
                    <span className="text-[11px] font-semibold sn-text-muted sn-tabular">
                      {String(dec.albumCount)} Alben
                    </span>
                  </div>
                  <p className="text-lg font-extrabold tracking-tight sn-text-primary sn-tabular">
                    {dec.label || `${String(dec.decade)}er`}
                  </p>
                  <p className="text-xs sn-text-secondary sn-tabular">
                    {isBusy
                      ? 'Starte Radio…'
                      : `${String(dec.trackCount)} Titel · Radio`}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 5: VERGESSENE SCHÄTZE */}
      {forgottenGems.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader
            eyebrow="Wiederentdecken"
            title="Vergessene Schätze"
            actionLabel="Alle abspielen"
            onAction={() => {
              player.playTrackList(forgottenGems, 0, metaByTrackId);
              pushToast('Mix „Vergessene Schätze“ gestartet', 'success');
            }}
          />
          <div className="sn-carousel">
            {forgottenGems.slice(0, 12).map((gem, idx) => {
              const meta = metaByTrackId[gem.id];
              const tint = resolveArtworkTintFromString(
                meta?.albumTitle ?? gem.title,
              );
              return (
                <button
                  key={gem.id}
                  type="button"
                  onClick={() => {
                    player.playTrackList(forgottenGems, idx, metaByTrackId);
                  }}
                  className="sn-card-interactive sn-cover-card group text-left cursor-pointer"
                >
                  <div className="sn-cover-frame w-full bg-studio-elevated">
                    <Cover
                      title={gem.title}
                      subtitle={meta?.artistCredit}
                      src={
                        gem.coverArtPath
                          ? sonoraApi.getCoverUrl(gem.albumId ?? gem.id, '256')
                          : null
                      }
                      tint={tint}
                      size="fill"
                      className="rounded-none transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                    <span
                      aria-hidden="true"
                      className="sn-hover-reveal sn-force-white absolute bottom-3 right-3 w-10 h-10 rounded-full bg-black/75 text-white flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 shadow-lg"
                    >
                      <PlayIcon className="w-4 h-4 ml-0.5" />
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h3 className="sn-text-primary font-medium text-[14px] leading-snug truncate">
                      {gem.title}
                    </h3>
                    <p className="sn-text-muted text-[13px] truncate">
                      {localizeCatalogLabel(
                        meta?.artistCredit ?? 'Sonora Künstler',
                      )}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 6: KURATIERTE SAMMLUNGEN */}
      {curatedCollections.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader
            eyebrow="Redaktionell"
            title="Sammlungen"
            actionLabel={
              props.onOpenCollections ? 'Alle Sammlungen' : undefined
            }
            onAction={
              props.onOpenCollections
                ? () => {
                    props.onOpenCollections?.();
                  }
                : undefined
            }
          />
          <div className="sn-grid-tiles">
            {curatedCollections.slice(0, 6).map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => {
                  void handleOpenOrPlayCollection(col.id, col.name);
                }}
                className="sn-surface-interactive p-4 rounded-2xl flex items-center justify-between gap-4 text-left hover:border-brand/40 transition cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand">
                    <FolderIcon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="sn-text-primary text-sm font-bold truncate">
                      {col.name}
                    </h3>
                    <p className="sn-text-muted text-xs truncate">
                      {col.itemCount !== undefined
                        ? `${String(col.itemCount)} Einträge`
                        : 'Sammlung'}
                      {col.description ? ` · ${col.description}` : ''}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* SECTION 7: TITEL (Unified TrackRow & TrackActionSheet) */}
      {tracks.length > 0 ? (
        <section className="space-y-3">
          <SectionHeader
            title="Titel"
            actionLabel={
              tracks.length > 24 && props.onOpenTitles
                ? `Alle ${String(tracks.length)} Titel`
                : showAllTracks
                  ? 'Weniger anzeigen'
                  : `Mehr anzeigen (${String(tracks.length)})`
            }
            onAction={
              tracks.length > 24 && props.onOpenTitles
                ? props.onOpenTitles
                : tracks.length > 8
                  ? () => {
                      setShowAllTracks((prev) => !prev);
                    }
                  : undefined
            }
          />

          <List ariaLabel="Titel auf der Startseite">
            {displayedTracks.map((track, idx) => {
              const meta = metaByTrackId[track.id];
              return (
                <TrackRow
                  key={track.id}
                  index={idx + 1}
                  title={track.title}
                  artist={localizeCatalogLabel(
                    meta?.artistCredit ?? 'Sonora Künstler',
                  )}
                  album={
                    meta?.albumTitle
                      ? localizeCatalogLabel(meta.albumTitle)
                      : undefined
                  }
                  coverSrc={
                    track.coverArtPath
                      ? sonoraApi.getCoverUrl(track.albumId ?? track.id, '128')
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
                    player.enqueue(track, meta);
                  }}
                  onPlayNext={() => {
                    player.playNext(track, meta);
                  }}
                  onOpenMenu={() => {
                    setActionTrack(track);
                  }}
                />
              );
            })}
          </List>
        </section>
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
