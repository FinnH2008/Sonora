import type { Track } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  ErrorState,
  List,
  SectionHeader,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer, usePlayerTime } from '../../player/PlayerContext.js';
import { buildResumeEntries } from '../../resume.js';
import {
  type CatalogSharedProps,
  sortAlbumsByCreatedAtDesc,
} from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

export function HomeCatalogView(props: CatalogSharedProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const { positionSec, durationSec } = usePlayerTime();
  const {
    albums,
    tracks,
    isLoading,
    isError,
    error,
    refetch,
    artistById,
    metaByTrackId,
  } = useCatalogLookup(props.libraryId);
  const [isScanningMountedMusic, setIsScanningMountedMusic] = useState(false);
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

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
    hasResumeActivity,
    metaByTrackId,
    player.currentItem?.track.id,
    player.isPlaying,
    positionSec,
    resume,
    scopedContinueItems,
  ]);

  async function handleQuickPlayAlbum(albumId: string) {
    const localAlbumTracks = tracks.filter((t) => t.albumId === albumId);
    if (localAlbumTracks.length > 0) {
      player.playTrackList(localAlbumTracks, 0, metaByTrackId);
      return;
    }
    try {
      const detail = await sonoraApi.getAlbum(albumId);
      if (detail.tracks.length > 0) {
        player.playTrackList(detail.tracks, 0, metaByTrackId);
      }
    } catch {
      props.onSelectAlbum(albumId);
    }
  }

  const recentAlbums = useMemo(
    () => sortAlbumsByCreatedAtDesc(albums).slice(0, 12),
    [albums],
  );
  const displayedTracks = showAllTracks
    ? tracks.slice(0, 24)
    : tracks.slice(0, 8);
  const heroTrack = player.currentItem?.track ?? tracks[0] ?? null;
  const heroMeta = heroTrack ? metaByTrackId[heroTrack.id] : undefined;
  const heroTint = resolveArtworkTintFromString(
    heroMeta?.albumTitle ?? heroTrack?.title ?? 'Sonora',
  );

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
            className="inline-flex min-h-9 items-center gap-2 rounded-full bg-white/[0.08] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-white/[0.14] cursor-pointer"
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

      {/* Calm Spotlight Hero Card (No inline tech/DSP badges per design.md) */}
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
            <div className="space-y-1.5 min-w-0">
              <span className="sn-eyebrow">Heute für dich</span>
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
              <PlayIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Sofort abspielen</span>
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

      {isLoading && tracks.length === 0 && albums.length === 0 ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
          </div>
          <Skeleton variant="row" count={4} />
        </div>
      ) : null}

      {/* SECTION 1: WEITERSPIELEN (Semantic button cards without nested buttons) */}
      {resumeCards.length > 0 ? (
        <section className="space-y-4">
          <SectionHeader title="Weiterspielen" />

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
                <button
                  key={card.track.id}
                  type="button"
                  style={{ animationDelay: `${String(cardIdx * 55)}ms` }}
                  aria-label={
                    card.isPlayingNow
                      ? `${card.track.title} pausieren`
                      : `${card.track.title} weiterspielen`
                  }
                  onClick={handleActivateCard}
                  className="sn-card-enter sn-card-interactive sn-cover-card group text-left"
                >
                  <div className="sn-cover-frame w-full bg-studio-elevated">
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

                    <span
                      aria-hidden="true"
                      className={
                        card.isActiveTrack
                          ? 'sn-playing-glow absolute bottom-3 right-3 w-10 h-10 rounded-full bg-brand text-white flex items-center justify-center shadow-lg transition-all duration-300'
                          : 'sn-hover-reveal absolute bottom-3 right-3 w-10 h-10 rounded-full bg-black/60 text-white backdrop-blur-xl flex items-center justify-center opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 transition-all duration-300 shadow-lg'
                      }
                    >
                      {card.isPlayingNow ? (
                        <PauseIcon className="w-4 h-4" />
                      ) : (
                        <PlayIcon className="w-4 h-4 ml-0.5" />
                      )}
                    </span>
                  </div>

                  {/* Minimal Progress Bar */}
                  <div className="w-full bg-[var(--sn-border-strong)] h-1 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ease-out ${
                        card.isActiveTrack
                          ? 'bg-brand'
                          : 'bg-[var(--sn-text-secondary)]'
                      }`}
                      style={{ width: `${String(card.progressPct)}%` }}
                    />
                  </div>

                  <div className="min-w-0">
                    <h3 className="sn-text-primary font-medium text-[14px] leading-snug truncate">
                      {card.track.title}
                    </h3>
                    <p className="sn-text-muted text-[13px] truncate">
                      {card.subtitle}
                      {card.remainingLabel ? ` · ${card.remainingLabel}` : ''}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 2: ZULETZT HINZUGEFÜGT (Sorted newest-first horizontal snap carousel) */}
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
                    animationDelay: `${String(140 + albumIdx * 40)}ms`,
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
                      className="sn-hover-reveal absolute bottom-3 right-3 z-10 w-11 h-11 rounded-full bg-black/65 hover:bg-brand text-[var(--sn-accent-contrast)] backdrop-blur-xl flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transform translate-y-1.5 group-hover:translate-y-0 transition-all duration-300 cursor-pointer"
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
                      {albumArtist ?? 'Sonora Künstler'}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* SECTION 3: TITEL (Unified TrackRow & TrackActionSheet) */}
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
                  artist={meta?.artistCredit ?? 'Sonora Künstler'}
                  album={meta?.albumTitle}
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
                    player.enqueue(track, meta);
                    pushToast(`„${track.title}“ in die Warteschlange`, 'info');
                  }}
                  onOpenMenu={() => {
                    setActionTrack(track);
                  }}
                />
              );
            })}
          </List>

          {showAllTracks && tracks.length > 24 && props.onOpenTitles ? (
            <div className="flex justify-end pt-1">
              <Button variant="ghost" onClick={props.onOpenTitles}>
                <span>Alle {String(tracks.length)} Titel öffnen</span>
                <ChevronRightIcon className="w-3.5 h-3.5" />
              </Button>
            </div>
          ) : null}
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
