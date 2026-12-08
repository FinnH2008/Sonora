import type { StatsRange, Track } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { TabPanelTransition } from '../../components/MotionPrimitives.js';
import {
  ChartBarIcon,
  EyeIcon,
  EyeOffIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RefreshIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  List,
  Skeleton,
  Tabs,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { translateScrobbleStatus } from '../../utils/i18n.js';
import { useCatalogLookup } from '../catalog/useCatalogLookup.js';
import {
  convertUtcHourlyDistributionToLocal,
  formatListeningDurationHuman,
  formatYearMonthShortDe,
  resolveAvailableReviewYears,
  STATS_RANGE_LABELS,
} from './stats-helpers.js';

type HistorySubTab = 'stats' | 'scrobbling' | 'history';

export interface PlayHistoryViewProps {
  libraryId?: string | undefined;
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
  onSelectAlbum?: ((albumId: string) => void) | undefined;
  onSelectArtist?: ((artistId: string) => void) | undefined;
}

export function PlayHistoryView({
  libraryId,
  favoriteTrackIds,
  onToggleFavoriteTrack,
  onSelectAlbum,
  onSelectArtist,
}: PlayHistoryViewProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const { metaByTrackId, tracks } = useCatalogLookup(libraryId);

  const [subTab, setSubTab] = useState<HistorySubTab>('stats');
  const [statsRange, setStatsRange] = useState<StatsRange>('30d');
  const currentYear = new Date().getUTCFullYear();
  const [reviewYear, setReviewYear] = useState<number>(currentYear);

  const [actionTrack, setActionTrack] = useState<Track | null>(null);
  const [isSavingTopHits, setIsSavingTopHits] = useState(false);

  const historyQuery = useQuery({
    queryKey: ['history'],
    queryFn: () => sonoraApi.listHistory(50),
    enabled: subTab === 'history',
  });

  const statsQuery = useQuery({
    queryKey: ['stats', statsRange, reviewYear],
    queryFn: () =>
      sonoraApi.getListeningStats({
        range: statsRange,
        year: reviewYear,
      }),
    enabled: subTab === 'stats',
  });

  const scrobbleQuery = useQuery({
    queryKey: ['scrobbling', 'status'],
    queryFn: () => sonoraApi.getScrobbleStatus(),
    enabled: subTab === 'scrobbling',
  });

  const playlistsQuery = useQuery({
    queryKey: ['playlists'],
    queryFn: () => sonoraApi.listPlaylists(),
  });

  const [lbEnabled, setLbEnabled] = useState(false);
  const [lbToken, setLbToken] = useState('');
  const [showLbToken, setShowLbToken] = useState(false);
  const [lbBaseUrl, setLbBaseUrl] = useState('https://api.listenbrainz.org');
  const [isSavingScrobble, setIsSavingScrobble] = useState(false);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);
  const [confirmClearToken, setConfirmClearToken] = useState(false);

  useEffect(() => {
    if (scrobbleQuery.data) {
      setLbEnabled(scrobbleQuery.data.settings.listenbrainzEnabled);
      if (scrobbleQuery.data.settings.listenbrainzBaseUrl) {
        setLbBaseUrl(scrobbleQuery.data.settings.listenbrainzBaseUrl);
      }
    }
  }, [scrobbleQuery.data]);

  async function handleSaveTopHitsPlaylist() {
    const topTracks = statsQuery.data?.topTracks ?? [];
    if (topTracks.length === 0) return;
    setIsSavingTopHits(true);
    try {
      const playlistName = `Meine Top-Hits (${STATS_RANGE_LABELS[statsRange]})`;
      const { playlist } = await sonoraApi.createPlaylist({
        name: playlistName,
        description: `Automatisch aus den meistgespielten Titeln (${STATS_RANGE_LABELS[statsRange]}) erstellt.`,
        isPublic: false,
      });
      for (const item of topTracks.slice(0, 25)) {
        await sonoraApi.addPlaylistTrack(playlist.id, item.track.id);
      }
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      pushToast(
        `Playlist „${playlist.name}“ gespeichert (${String(Math.min(25, topTracks.length))} Titel)`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Top-Hits konnten nicht als Playlist gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingTopHits(false);
    }
  }

  async function handleAddTrackToAnyPlaylist(
    playlistId: string,
    trackId: string,
  ) {
    try {
      await sonoraApi.addPlaylistTrack(playlistId, trackId);
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', playlistId],
      });
      pushToast('Titel zur Playlist hinzugefügt', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel konnte nicht hinzugefügt werden',
        'danger',
      );
    }
  }

  async function handleSaveScrobbleSettings(e: FormEvent) {
    e.preventDefault();
    setIsSavingScrobble(true);
    try {
      await sonoraApi.updateScrobbleSettings({
        listenbrainzEnabled: lbEnabled,
        ...(lbToken.trim().length > 0
          ? { listenbrainzToken: lbToken.trim() }
          : {}),
        ...(lbBaseUrl.trim().length > 0
          ? { listenbrainzBaseUrl: lbBaseUrl.trim() }
          : {}),
      });
      setLbToken('');
      await queryClient.invalidateQueries({
        queryKey: ['scrobbling', 'status'],
      });
      pushToast('ListenBrainz-Einstellungen gespeichert', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'ListenBrainz-Einstellungen konnten nicht gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingScrobble(false);
    }
  }

  async function handleConfirmClearListenBrainzToken() {
    setIsSavingScrobble(true);
    try {
      await sonoraApi.updateScrobbleSettings({
        listenbrainzEnabled: false,
        listenbrainzToken: null,
      });
      setLbEnabled(false);
      setLbToken('');
      setConfirmClearToken(false);
      await queryClient.invalidateQueries({
        queryKey: ['scrobbling', 'status'],
      });
      pushToast('ListenBrainz-Token entfernt', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Token konnte nicht entfernt werden',
        'danger',
      );
    } finally {
      setIsSavingScrobble(false);
    }
  }

  async function handleFlushScrobbleQueue() {
    setIsFlushingQueue(true);
    try {
      const res = await sonoraApi.flushScrobbleQueue();
      await queryClient.invalidateQueries({
        queryKey: ['scrobbling', 'status'],
      });
      pushToast(
        `Warteschlange gesendet: ${String(res.sent)} erfolgreich · ${String(res.failed)} fehlgeschlagen`,
        res.failed > 0 ? 'info' : 'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Scrobble-Warteschlange konnte nicht gesendet werden',
        'danger',
      );
    } finally {
      setIsFlushingQueue(false);
    }
  }

  const items = historyQuery.data?.items ?? [];
  const stats = statsQuery.data;
  const scrobbleStatus = scrobbleQuery.data;
  const playlists = playlistsQuery.data?.playlists ?? [];

  const trackById = useMemo(
    () => new Map(tracks.map((t) => [t.id, t])),
    [tracks],
  );

  const availableReviewYears = useMemo(
    () =>
      resolveAvailableReviewYears(
        stats?.yearInReview.availableYears,
        currentYear,
      ),
    [stats?.yearInReview.availableYears, currentYear],
  );

  const localHourlyDistribution = useMemo(
    () =>
      convertUtcHourlyDistributionToLocal(stats?.hourOfDayDistribution ?? []),
    [stats?.hourOfDayDistribution],
  );

  const maxHourPlays = useMemo(
    () =>
      Math.max(1, ...localHourlyDistribution.map((bucket) => bucket.playCount)),
    [localHourlyDistribution],
  );

  const peakHourBucket = useMemo(() => {
    let best = localHourlyDistribution[0] ?? null;
    for (const bucket of localHourlyDistribution) {
      if (!best || bucket.playCount > best.playCount) {
        best = bucket;
      }
    }
    return best && best.playCount > 0 ? best : null;
  }, [localHourlyDistribution]);

  const maxMonthPlays = useMemo(
    () =>
      Math.max(1, ...(stats?.activityByMonth.map((m) => m.playCount) ?? [1])),
    [stats?.activityByMonth],
  );

  const maxArtistPlays = useMemo(
    () => Math.max(1, ...(stats?.topArtists.map((a) => a.playCount) ?? [1])),
    [stats?.topArtists],
  );

  const maxTrackPlays = useMemo(
    () => Math.max(1, ...(stats?.topTracks.map((t) => t.playCount) ?? [1])),
    [stats?.topTracks],
  );

  const maxGenrePlays = useMemo(
    () => Math.max(1, ...(stats?.topGenres.map((g) => g.playCount) ?? [1])),
    [stats?.topGenres],
  );

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-title-lg">
            Hörstatistiken, Jahresrückblick &amp; Scrobbling
          </h1>
          <p className="sn-text-secondary text-xs mt-0.5">
            Persönliche Hörauswertung, Jahresarchiv, ListenBrainz-Scrobbling und
            Wiedergabeverlauf
          </p>
        </div>
        <Tabs
          ariaLabel="Hörverlauf und Statistiken"
          activeId={subTab}
          onChange={(id) => {
            setSubTab(id as HistorySubTab);
          }}
          items={[
            { id: 'stats', label: 'Statistiken & Rückblick' },
            {
              id: 'scrobbling',
              label: 'ListenBrainz',
              badge:
                scrobbleStatus && scrobbleStatus.counts.pending > 0
                  ? String(scrobbleStatus.counts.pending)
                  : undefined,
            },
            {
              id: 'history',
              label: 'Hörverlauf',
              badge: items.length > 0 ? String(items.length) : undefined,
            },
          ]}
        />
      </div>

      <TabPanelTransition activeKey={subTab}>
        {subTab === 'stats' ? (
          <div className="space-y-6">
            {/* Zeitraum-Umschalter */}
            <div className="sn-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
                <span className="sn-text-secondary mr-1.5 text-xs font-semibold shrink-0">
                  Zeitraum:
                </span>
                {(['7d', '30d', '90d', '365d', 'all'] as const).map((r) => {
                  const active = statsRange === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setStatsRange(r);
                      }}
                      className={`sn-filter-pill ${
                        active ? 'sn-filter-pill--active' : ''
                      }`}
                    >
                      {STATS_RANGE_LABELS[r]}
                    </button>
                  );
                })}
              </div>

              <Button
                variant="secondary"
                onClick={() => {
                  void statsQuery.refetch();
                  void historyQuery.refetch();
                }}
              >
                <RefreshIcon className="w-4 h-4" />
                <span>Aktualisieren</span>
              </Button>
            </div>

            {statsQuery.isLoading ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Skeleton className="h-24 w-full rounded-2xl" />
                  <Skeleton className="h-24 w-full rounded-2xl" />
                  <Skeleton className="h-24 w-full rounded-2xl" />
                  <Skeleton className="h-24 w-full rounded-2xl" />
                </div>
                <Skeleton variant="row" count={4} />
              </div>
            ) : statsQuery.isError ? (
              <ErrorState
                title="Hörstatistiken konnten nicht geladen werden"
                message={
                  statsQuery.error instanceof Error
                    ? statsQuery.error.message
                    : undefined
                }
                onRetry={() => {
                  void statsQuery.refetch();
                }}
              />
            ) : (
              <>
                {/* Primäre Hör-KPIs */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="sn-surface-tinted sn-card-lift p-4">
                    <p className="sn-text-secondary text-xs font-medium">
                      Gesamte Hörzeit
                    </p>
                    <p className="sn-tabular mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight">
                      {formatListeningDurationHuman(
                        stats?.overview.totalListenMs ?? 0,
                      )}
                    </p>
                    <p className="sn-text-muted mt-1 text-xs">
                      Aus deinem Hörverlauf berechnet
                    </p>
                  </div>

                  <div className="sn-surface sn-card-lift p-4">
                    <p className="sn-text-secondary text-xs font-medium">
                      Wiedergaben gesamt
                    </p>
                    <p className="sn-tabular mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight">
                      {String(stats?.overview.totalPlays ?? 0)}
                    </p>
                    <p className="sn-text-muted mt-1 text-xs">
                      Zeitraum: {STATS_RANGE_LABELS[statsRange]}
                    </p>
                  </div>

                  <div className="sn-surface sn-card-lift p-4">
                    <p className="sn-text-secondary text-xs font-medium">
                      Verschiedene Titel
                    </p>
                    <p className="sn-tabular mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight">
                      {String(stats?.overview.uniqueTracks ?? 0)}
                    </p>
                    <p className="sn-text-muted mt-1 text-xs">
                      Unterschiedliche Aufnahmen
                    </p>
                  </div>

                  <div className="sn-surface sn-card-lift p-4">
                    <p className="sn-text-secondary text-xs font-medium">
                      Verschiedene Künstler
                    </p>
                    <p className="sn-tabular mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight">
                      {String(stats?.overview.uniqueArtists ?? 0)}
                    </p>
                    <p className="sn-text-muted mt-1 text-xs">
                      Haupt- &amp; Gastkünstler
                    </p>
                  </div>
                </div>

                {/* Jahresrückblick */}
                <section
                  className="sn-surface space-y-4 p-5"
                  aria-label="Jahresrückblick"
                  style={{
                    backgroundImage:
                      'radial-gradient(circle at 0% 0%, color-mix(in srgb, var(--sn-accent) 12%, transparent), transparent 60%)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-lg font-bold">
                      Jahresrückblick{' '}
                      {String(stats?.yearInReview.year ?? reviewYear)}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {availableReviewYears.map((yr) => {
                        const active = reviewYear === yr;
                        return (
                          <button
                            key={yr}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setReviewYear(yr);
                            }}
                            className={`sn-filter-pill sn-tabular ${
                              active ? 'sn-filter-pill--active' : ''
                            }`}
                          >
                            {String(yr)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                      <p className="sn-text-secondary text-xs">
                        Top-Künstler des Jahres
                      </p>
                      <p className="mt-1 truncate text-base font-bold">
                        {stats?.yearInReview.topArtist?.artist.name ??
                          'Noch keine Wiedergaben'}
                      </p>
                      <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                        {stats?.yearInReview.topArtist
                          ? `${String(stats.yearInReview.topArtist.playCount)} Wiedergaben · ${formatListeningDurationHuman(stats.yearInReview.topArtist.totalListenMs)}`
                          : 'Spiele Musik ab, um Daten zu sammeln'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                      <p className="sn-text-secondary text-xs">
                        Top-Titel des Jahres
                      </p>
                      <p className="mt-1 truncate text-base font-bold">
                        {stats?.yearInReview.topTrack?.track.title ??
                          'Noch keine Wiedergaben'}
                      </p>
                      <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                        {stats?.yearInReview.topTrack
                          ? `${stats.yearInReview.topTrack.artistName} · ${String(stats.yearInReview.topTrack.playCount)} Wiedergaben`
                          : 'Spiele Musik ab, um Daten zu sammeln'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                      <p className="sn-text-secondary text-xs">
                        Hörzeit im Jahr
                      </p>
                      <p className="sn-tabular mt-1 text-base font-bold">
                        {formatListeningDurationHuman(
                          stats?.yearInReview.totalListenMs ?? 0,
                        )}
                      </p>
                      <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                        {String(stats?.yearInReview.totalPlays ?? 0)}{' '}
                        Wiedergaben ·{' '}
                        {String(stats?.yearInReview.activeDays ?? 0)} aktive
                        Tage
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                      <p className="sn-text-secondary text-xs">
                        Top-Genre &amp; Spitzenmonat
                      </p>
                      <p className="mt-1 truncate text-base font-bold">
                        {stats?.yearInReview.topGenre ?? 'Gemischte Genres'}
                      </p>
                      <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                        Stärkster Monat:{' '}
                        {stats?.yearInReview.peakMonth
                          ? formatYearMonthShortDe(stats.yearInReview.peakMonth)
                          : '—'}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Monats-Aktivität & 24h-Lokalzeit-Heatmap */}
                <div className="grid gap-5 lg:grid-cols-2">
                  <section className="sn-surface space-y-3 p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ChartBarIcon className="w-4 h-4 sn-text-accent" />
                        <h3 className="text-base font-semibold">
                          Aktivität pro Monat
                        </h3>
                      </div>
                      <span className="sn-text-secondary text-xs">
                        Wiedergaben im Zeitverlauf
                      </span>
                    </div>

                    {!stats || stats.activityByMonth.length === 0 ? (
                      <p className="sn-text-secondary py-6 text-center text-xs">
                        Noch keine monatlichen Hörtrends im gewählten Zeitraum.
                      </p>
                    ) : (
                      <div
                        className="grid grid-flow-col auto-cols-fr items-end gap-2 pt-3"
                        role="img"
                        aria-label="Monatliches Aktivitätsdiagramm"
                      >
                        {stats.activityByMonth.slice(-12).map((m, idx) => {
                          const heightPct = Math.max(
                            10,
                            Math.round((m.playCount / maxMonthPlays) * 100),
                          );
                          return (
                            <div
                              key={`${statsRange}-${m.month}`}
                              title={`${formatYearMonthShortDe(m.month)}: ${String(m.playCount)} Wiedergaben · ${formatListeningDurationHuman(m.totalListenMs)}`}
                              className="flex flex-col items-center gap-1.5"
                            >
                              <span className="sn-tabular sn-text-muted text-[10px]">
                                {String(m.playCount)}
                              </span>
                              <div className="flex h-28 w-full items-end rounded-lg bg-[var(--sn-bg-interactive)] p-1">
                                <div
                                  className="sn-bar-rise w-full rounded-md transition-all"
                                  style={{
                                    height: `${String(heightPct)}%`,
                                    animationDelay: `${String(idx * 35)}ms`,
                                    backgroundImage:
                                      'linear-gradient(180deg, var(--sn-accent), color-mix(in srgb, var(--sn-accent) 55%, transparent))',
                                  }}
                                />
                              </div>
                              <span className="sn-text-secondary truncate text-[10px] font-medium">
                                {formatYearMonthShortDe(m.month)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  <section className="sn-surface space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold">
                        24-Stunden-Hörrhythmus (Lokalzeit)
                      </h3>
                      <span className="sn-chip">
                        {peakHourBucket
                          ? `Aktivste Stunde: ${String(peakHourBucket.hour).padStart(2, '0')}:00 Uhr`
                          : 'Noch keine Uhrzeit-Daten'}
                      </span>
                    </div>

                    <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
                      {localHourlyDistribution.map((bucket) => {
                        const isPeak = peakHourBucket?.hour === bucket.hour;
                        const intensity =
                          bucket.playCount > 0
                            ? 0.16 + 0.84 * (bucket.playCount / maxHourPlays)
                            : 0;
                        return (
                          <div
                            key={bucket.hour}
                            className={`rounded-lg border p-2 text-center transition-colors hover:border-[var(--sn-border-strong)] ${
                              isPeak
                                ? 'border-[var(--sn-accent)] ring-1 ring-[var(--sn-accent)]'
                                : 'border-[var(--sn-border-subtle)]'
                            }`}
                            style={{
                              backgroundColor:
                                intensity > 0
                                  ? `color-mix(in srgb, var(--sn-accent) ${String(Math.round(intensity * 42))}%, var(--sn-bg-elevated))`
                                  : 'var(--sn-bg-elevated)',
                            }}
                            title={`${String(bucket.hour).padStart(2, '0')}:00 – ${String(bucket.playCount)} Wiedergaben`}
                          >
                            <p className="sn-text-muted sn-tabular text-[11px]">
                              {String(bucket.hour).padStart(2, '0')}:00
                            </p>
                            <p
                              className={`sn-tabular mt-0.5 text-xs font-bold ${
                                isPeak ? 'sn-text-accent' : ''
                              }`}
                            >
                              {String(bucket.playCount)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>

                {/* Top Künstler & Top Titel (mit 1-Klick Playlist-Speicherung) */}
                <div className="grid gap-5 lg:grid-cols-2">
                  <section className="sn-surface space-y-3 p-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-semibold">Top-Künstler</h3>
                      <span className="sn-text-secondary text-xs">
                        Nach Hörzeit &amp; Wiedergaben
                      </span>
                    </div>

                    {!stats || stats.topArtists.length === 0 ? (
                      <EmptyState
                        title="Noch keine Top-Künstler"
                        description="Spiele Titel aus deiner Mediathek ab, um deine Favoriten zu entdecken."
                      />
                    ) : (
                      <ul className="divide-y divide-[var(--sn-border-subtle)]">
                        {stats.topArtists.map((artist, idx) => {
                          const sharePct = Math.max(
                            8,
                            Math.round(
                              (artist.playCount / maxArtistPlays) * 100,
                            ),
                          );
                          const content = (
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <span className="sn-tabular sn-text-muted w-6 text-xs font-semibold shrink-0">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold">
                                  {artist.artist.name}
                                </p>
                                <p className="sn-text-secondary sn-tabular text-xs">
                                  {String(artist.playCount)} Wiedergaben ·{' '}
                                  {formatListeningDurationHuman(
                                    artist.totalListenMs,
                                  )}
                                </p>
                                <div className="mt-1.5 h-1 w-full rounded-full bg-[var(--sn-bg-interactive)] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[var(--sn-accent)]/75"
                                    style={{ width: `${String(sharePct)}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          );

                          return (
                            <li
                              key={artist.artist.id}
                              className="flex items-center justify-between gap-3 py-2.5"
                            >
                              {onSelectArtist ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectArtist(artist.artist.id);
                                  }}
                                  className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left"
                                >
                                  {content}
                                </button>
                              ) : (
                                content
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>

                  <section className="sn-surface space-y-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-semibold">Top-Titel</h3>
                        <span className="sn-text-secondary text-xs">
                          Meistgespielte Aufnahmen
                        </span>
                      </div>
                      {stats && stats.topTracks.length > 0 ? (
                        <Button
                          variant="secondary"
                          disabled={isSavingTopHits}
                          onClick={() => {
                            void handleSaveTopHitsPlaylist();
                          }}
                        >
                          <PlusIcon className="w-3.5 h-3.5" />
                          <span>
                            {isSavingTopHits
                              ? 'Speichere…'
                              : 'Top-Hits als Playlist speichern'}
                          </span>
                        </Button>
                      ) : null}
                    </div>

                    {!stats || stats.topTracks.length === 0 ? (
                      <EmptyState
                        title="Noch keine Top-Titel"
                        description="In diesem Zeitraum wurden noch keine Titel abgespielt."
                      />
                    ) : (
                      <ul className="divide-y divide-[var(--sn-border-subtle)]">
                        {stats.topTracks.map((tr, idx) => {
                          const catalogTrack =
                            trackById.get(tr.track.id) ?? tr.track;
                          const isCurrent =
                            player.currentItem?.track.id === catalogTrack.id;
                          const isCurrentPlaying =
                            isCurrent && player.isPlaying;
                          const sharePct = Math.max(
                            8,
                            Math.round((tr.playCount / maxTrackPlays) * 100),
                          );
                          return (
                            <li
                              key={tr.track.id}
                              className="flex items-center justify-between gap-2 py-2.5"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  player.playTrack(
                                    catalogTrack,
                                    metaByTrackId[catalogTrack.id],
                                  );
                                }}
                                className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left"
                              >
                                {isCurrentPlaying ? (
                                  <span
                                    aria-hidden="true"
                                    className="inline-flex w-6 shrink-0 items-end justify-center gap-0.5 h-3.5"
                                  >
                                    <span className="w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-1" />
                                    <span className="w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-2" />
                                    <span className="w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-3" />
                                    <span className="w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-4" />
                                  </span>
                                ) : (
                                  <span className="sn-tabular sn-text-muted w-6 shrink-0 text-xs font-semibold">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                )}
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`truncate text-sm font-semibold ${
                                      isCurrent ? 'sn-text-accent' : ''
                                    }`}
                                  >
                                    {tr.track.title}
                                  </p>
                                  <p className="sn-text-secondary sn-tabular truncate text-xs">
                                    {tr.artistName} · {String(tr.playCount)}{' '}
                                    Wiedergaben ·{' '}
                                    {formatListeningDurationHuman(
                                      tr.totalListenMs,
                                    )}
                                  </p>
                                  <div className="mt-1.5 h-1 w-full rounded-full bg-[var(--sn-bg-interactive)] overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-[var(--sn-accent)]/75"
                                      style={{ width: `${String(sharePct)}%` }}
                                    />
                                  </div>
                                </div>
                              </button>
                              <div className="flex shrink-0 items-center gap-1">
                                <IconButton
                                  label={`Optionen für ${tr.track.title}`}
                                  onClick={() => {
                                    setActionTrack(catalogTrack);
                                  }}
                                >
                                  <MoreHorizontalIcon className="w-4 h-4" />
                                </IconButton>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </div>

                {/* Top-Genres */}
                <section className="sn-surface space-y-3 p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold">Top-Genres</h3>
                    <span className="sn-text-secondary text-xs">
                      Verteilung nach Genre-Tags
                    </span>
                  </div>
                  {!stats || stats.topGenres.length === 0 ? (
                    <p className="sn-text-secondary py-2 text-sm">
                      Spiele Titel mit Genre-Tags ab, um deine Verteilung zu
                      sehen.
                    </p>
                  ) : (
                    <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {stats.topGenres.map((g) => {
                        const sharePct = Math.max(
                          8,
                          Math.round((g.playCount / maxGenrePlays) * 100),
                        );
                        return (
                          <li
                            key={g.genreName}
                            className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-3.5 py-2.5 text-sm space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium truncate">
                                {g.genreName}
                              </span>
                              <span className="sn-text-secondary sn-tabular text-xs shrink-0">
                                {String(g.playCount)}× ·{' '}
                                {formatListeningDurationHuman(g.totalListenMs)}
                              </span>
                            </div>
                            <div className="h-1 w-full rounded-full bg-[var(--sn-bg-surface)] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[var(--sn-accent)]/80"
                                style={{ width: `${String(sharePct)}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        ) : subTab === 'scrobbling' ? (
          <div className="space-y-6">
            {scrobbleQuery.isLoading ? (
              <Skeleton variant="row" count={4} />
            ) : scrobbleQuery.isError ? (
              <ErrorState
                title="ListenBrainz-Status konnte nicht geladen werden"
                message={
                  scrobbleQuery.error instanceof Error
                    ? scrobbleQuery.error.message
                    : undefined
                }
                onRetry={() => {
                  void scrobbleQuery.refetch();
                }}
              />
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="sn-surface p-4">
                    <p className="sn-text-secondary text-xs">
                      ListenBrainz-Status
                    </p>
                    <p className="mt-1 text-lg font-bold">
                      {scrobbleStatus?.settings.listenbrainzEnabled
                        ? 'Aktiv'
                        : 'Deaktiviert'}
                    </p>
                    <p className="sn-text-muted mt-1 text-xs">
                      {scrobbleStatus?.settings.hasToken
                        ? 'Benutzer-Token hinterlegt'
                        : 'Kein Benutzer-Token gespeichert'}
                    </p>
                  </div>

                  <div className="sn-surface p-4">
                    <p className="sn-text-secondary text-xs">
                      Ausstehende Warteschlange
                    </p>
                    <p className="sn-tabular mt-1 text-lg font-bold">
                      {String(scrobbleStatus?.counts.pending ?? 0)}
                    </p>
                    <p className="sn-text-muted mt-1 text-xs">
                      Automatischer Backoff &amp; Rate-Limit-Schutz
                    </p>
                  </div>

                  <div className="sn-surface p-4">
                    <p className="sn-text-secondary text-xs">
                      Übertragen / Fehlgeschlagen
                    </p>
                    <p className="sn-tabular mt-1 text-lg font-bold">
                      {String(scrobbleStatus?.counts.sent ?? 0)} übertragen ·{' '}
                      {String(scrobbleStatus?.counts.failed ?? 0)}{' '}
                      fehlgeschlagen
                    </p>
                    <p className="sn-text-muted mt-1 text-xs">
                      Pro Benutzer isoliertes Scrobble-Protokoll
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    void handleSaveScrobbleSettings(e);
                  }}
                  className="sn-surface space-y-4 p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold">
                        ListenBrainz-Scrobbling konfigurieren
                      </h3>
                      <p className="sn-text-secondary text-xs">
                        Sendet „Läuft gerade“ und abgeschlossene Titel
                        automatisch an ListenBrainz
                      </p>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={lbEnabled}
                        onChange={(e) => {
                          setLbEnabled(e.target.checked);
                        }}
                        className="h-4 w-4 accent-[var(--sn-accent)]"
                      />
                      <span>ListenBrainz-Scrobbling aktivieren</span>
                    </label>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label={
                        scrobbleStatus?.settings.hasToken
                          ? 'ListenBrainz Benutzer-Token (leer lassen zum Beibehalten)'
                          : 'ListenBrainz Benutzer-Token'
                      }
                      type={showLbToken ? 'text' : 'password'}
                      value={lbToken}
                      onChange={(e) => {
                        setLbToken(e.target.value);
                      }}
                      placeholder={
                        scrobbleStatus?.settings.hasToken
                          ? '••••••••••••••••••••••••'
                          : 'ListenBrainz-Token einfügen'
                      }
                      rightSlot={
                        <IconButton
                          label={
                            showLbToken ? 'Token verbergen' : 'Token anzeigen'
                          }
                          onClick={() => {
                            setShowLbToken((prev) => !prev);
                          }}
                        >
                          {showLbToken ? (
                            <EyeOffIcon className="w-4 h-4" />
                          ) : (
                            <EyeIcon className="w-4 h-4" />
                          )}
                        </IconButton>
                      }
                    />

                    <Input
                      label="ListenBrainz API Base URL"
                      value={lbBaseUrl}
                      onChange={(e) => {
                        setLbBaseUrl(e.target.value);
                      }}
                      placeholder="https://api.listenbrainz.org"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={isSavingScrobble}
                      >
                        {isSavingScrobble
                          ? 'Speichere…'
                          : 'Einstellungen speichern'}
                      </Button>
                      {scrobbleStatus?.settings.hasToken ? (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={isSavingScrobble}
                          onClick={() => {
                            setConfirmClearToken(true);
                          }}
                        >
                          Token entfernen
                        </Button>
                      ) : null}
                    </div>

                    <Button
                      type="button"
                      variant="secondary"
                      disabled={isFlushingQueue}
                      onClick={() => {
                        void handleFlushScrobbleQueue();
                      }}
                    >
                      {isFlushingQueue
                        ? 'Sende Warteschlange…'
                        : 'Warteschlange jetzt senden'}
                    </Button>
                  </div>
                </form>

                <section className="sn-surface space-y-3 p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold">
                      Letzte Scrobble-Einträge
                    </h3>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        void scrobbleQuery.refetch();
                      }}
                    >
                      <RefreshIcon className="w-4 h-4" />
                      <span>Aktualisieren</span>
                    </Button>
                  </div>

                  {!scrobbleStatus ||
                  scrobbleStatus.recentQueue.length === 0 ? (
                    <EmptyState
                      title="Keine ListenBrainz-Scrobbles"
                      description="Aktiviere ListenBrainz oben und spiele Musik ab, um Scrobble-Einträge zu protokollieren."
                    />
                  ) : (
                    <ul className="divide-y divide-[var(--sn-border-subtle)]">
                      {scrobbleStatus.recentQueue.map((qItem) => {
                        const tr = trackById.get(qItem.trackId);
                        return (
                          <li
                            key={qItem.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold">
                                {qItem.trackTitle || tr?.title || qItem.trackId}
                              </p>
                              <p className="sn-text-secondary sn-tabular text-xs">
                                {qItem.artistName} · Gespielt am{' '}
                                {new Date(
                                  qItem.listenedAtSec * 1000,
                                ).toLocaleString('de-DE')}{' '}
                                · Versuche: {String(qItem.attemptCount)}
                                {qItem.lastError
                                  ? ` · Letzter Fehler: ${qItem.lastError}`
                                  : ''}
                              </p>
                            </div>
                            <span className="sn-chip text-xs uppercase">
                              {translateScrobbleStatus(qItem.status)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Letzte Wiedergaben</h3>
                <p className="sn-text-secondary text-xs">
                  Persönlicher Wiedergabeverlauf über Web-PWA und
                  OpenSubsonic-Clients
                </p>
              </div>
              <Button
                variant="secondary"
                onClick={() => {
                  void historyQuery.refetch();
                }}
              >
                <RefreshIcon className="w-4 h-4" />
                <span>Verlauf aktualisieren</span>
              </Button>
            </div>

            {historyQuery.isLoading ? (
              <Skeleton variant="row" count={5} />
            ) : historyQuery.isError ? (
              <ErrorState
                title="Wiedergabeverlauf konnte nicht geladen werden"
                message={
                  historyQuery.error instanceof Error
                    ? historyQuery.error.message
                    : undefined
                }
                onRetry={() => {
                  void historyQuery.refetch();
                }}
              />
            ) : items.length === 0 ? (
              <EmptyState
                title="Noch kein Wiedergabeverlauf vorhanden"
                description="Spiele einen Titel ab, um deine erste Hörsitzung aufzuzeichnen."
              />
            ) : (
              <List ariaLabel="Wiedergabeverlauf">
                {items.map((item, idx) => (
                  <TrackRow
                    key={item.entry.id}
                    index={idx + 1}
                    title={item.track.title}
                    artist={
                      metaByTrackId[item.track.id]?.artistCredit ??
                      'Sonora Künstler'
                    }
                    album={`${item.entry.clientName ?? 'Web'} · ${new Date(item.entry.playedAt).toLocaleTimeString('de-DE')}`}
                    coverSrc={
                      item.track.coverArtPath
                        ? sonoraApi.getCoverUrl(
                            item.track.albumId ?? item.track.id,
                            '128',
                          )
                        : null
                    }
                    tint={resolveArtworkTintFromString(item.track.title)}
                    durationSeconds={Math.max(
                      1,
                      Math.round(item.track.durationMs / 1000),
                    )}
                    isPlaying={player.currentItem?.track.id === item.track.id}
                    isFavorite={favoriteTrackIds.has(item.track.id)}
                    onPlay={() => {
                      player.playTrack(
                        item.track,
                        metaByTrackId[item.track.id],
                      );
                    }}
                    onToggleFavorite={() => {
                      onToggleFavoriteTrack(item.track.id);
                    }}
                    onAddToQueue={() => {
                      player.enqueue(item.track, metaByTrackId[item.track.id]);
                    }}
                    onPlayNext={() => {
                      player.playNext(item.track, metaByTrackId[item.track.id]);
                    }}
                    onOpenMenu={() => {
                      setActionTrack(item.track);
                    }}
                  />
                ))}
              </List>
            )}
          </div>
        )}
      </TabPanelTransition>

      <ConfirmDialog
        open={confirmClearToken}
        title="ListenBrainz-Token wirklich entfernen?"
        description="Das automatische ListenBrainz-Scrobbling wird deaktiviert und der gespeicherte API-Token aus deinem Profil entfernt."
        confirmLabel="Token entfernen"
        cancelLabel="Abbrechen"
        variant="danger"
        busy={isSavingScrobble}
        onCancel={() => {
          setConfirmClearToken(false);
        }}
        onConfirm={() => {
          void handleConfirmClearListenBrainzToken();
        }}
      />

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
        isFavorite={actionTrack ? favoriteTrackIds.has(actionTrack.id) : false}
        metaByTrackId={metaByTrackId}
        onClose={() => {
          setActionTrack(null);
        }}
        onToggleFavorite={onToggleFavoriteTrack}
        onAddTrackToPlaylist={(playlistId, trackId) => {
          void handleAddTrackToAnyPlaylist(playlistId, trackId);
        }}
        onSelectAlbum={onSelectAlbum}
        onSelectArtist={onSelectArtist}
      />
    </div>
  );
}
