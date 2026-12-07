import type { Playlist, Track } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  Disclosure,
  Input,
  SegmentedControl,
  SettingsGroup,
  SettingsRow,
  Sheet,
  Skeleton,
  useToast,
} from '../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../design-system/theme.js';
import {
  cacheTrackOffline,
  isOfflineCacheSupported,
  listOfflineTrackIds,
  removeTrackOffline,
} from '../player/offline-cache.js';
import { usePlayer } from '../player/PlayerContext.js';
import {
  getLocalizedAudioPresetMeta,
  translateMusicalKeyDe,
} from '../utils/i18n.js';
import { MetadataEditorModal } from './MetadataEditorModal.js';
import {
  CheckCircleIcon,
  DiscIcon,
  DownloadIcon,
  EditIcon,
  FolderIcon,
  HeartIcon,
  PlayIcon,
  PlusIcon,
  QueueListIcon,
  RadioIcon,
  SparklesIcon,
  StarIcon,
} from './StudioIcons.js';

export type TrackActionSheetSection =
  'actions' | 'playlist' | 'collection' | 'dna' | 'export';

export interface TrackActionSheetProps {
  track: Track | null;
  artistCredit?: string | undefined;
  albumTitle?: string | undefined;
  playlists: readonly Playlist[];
  isFavorite: boolean;
  isAdmin?: boolean | undefined;
  metaByTrackId?:
    Record<string, { artistCredit?: string; albumTitle?: string }> | undefined;
  initialSection?: TrackActionSheetSection | undefined;
  onClose: () => void;
  onToggleFavorite: (trackId: string) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onSelectAlbum?: ((albumId: string) => void) | undefined;
  onSelectArtist?: ((artistId: string) => void) | undefined;
}

const EXPORT_FORMATS = ['mp3', 'flac', 'wav', 'opus', 'aac'] as const;
type ExportFormat = (typeof EXPORT_FORMATS)[number];

function formatTrackTechnicalSummary(track: Track): string {
  const parts: string[] = [track.codec.toUpperCase()];
  if (track.sampleRateHz && track.sampleRateHz > 0) {
    const khz = Math.round(track.sampleRateHz / 100) / 10;
    parts.push(`${String(khz)} kHz`);
  }
  if (track.bitsPerSample && track.bitsPerSample > 0) {
    parts.push(`${String(track.bitsPerSample)} Bit`);
  }
  if (track.bitrateKbps && track.bitrateKbps > 0) {
    parts.push(`${String(Math.round(track.bitrateKbps))} kbps`);
  }
  parts.push(formatDurationSeconds(Math.round(track.durationMs / 1000)));
  return parts.join(' · ');
}

export function TrackActionSheet({
  track,
  artistCredit = 'Unbekannter Künstler',
  albumTitle = 'Unbekanntes Album',
  playlists,
  isFavorite,
  isAdmin,
  metaByTrackId,
  initialSection = 'actions',
  onClose,
  onToggleFavorite,
  onAddTrackToPlaylist,
  onSelectAlbum,
  onSelectArtist,
}: TrackActionSheetProps) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const cachedBootstrap = queryClient.getQueryData<{
    user?: { roleName?: string } | null;
  }>(['auth', 'bootstrap']);
  const effectiveIsAdmin =
    isAdmin ?? cachedBootstrap?.user?.roleName === 'admin';

  const [playlistOpen, setPlaylistOpen] = useState(
    initialSection === 'playlist',
  );
  const [playlistQuery, setPlaylistQuery] = useState('');
  const [collectionOpen, setCollectionOpen] = useState(
    initialSection === 'collection',
  );
  const [dnaOpen, setDnaOpen] = useState(initialSection === 'dna');
  const [exportOpen, setExportOpen] = useState(initialSection === 'export');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('mp3');
  const [isLaunchingRadio, setIsLaunchingRadio] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const [isCachingOffline, setIsCachingOffline] = useState(false);
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [addingCollectionId, setAddingCollectionId] = useState<string | null>(
    null,
  );
  const [metadataEditorOpen, setMetadataEditorOpen] = useState(false);

  useEffect(() => {
    setPlaylistOpen(initialSection === 'playlist');
    setCollectionOpen(initialSection === 'collection');
    setDnaOpen(initialSection === 'dna');
    setExportOpen(initialSection === 'export');
    setPlaylistQuery('');
  }, [track?.id, initialSection]);

  useEffect(() => {
    if (!track || !isOfflineCacheSupported()) {
      setIsOfflineCached(false);
      return;
    }
    let cancelled = false;
    void listOfflineTrackIds().then((ids) => {
      if (!cancelled) {
        setIsOfflineCached(ids.has(track.id));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [track]);

  const ratingsQuery = useQuery({
    queryKey: ['ratings'],
    queryFn: () => sonoraApi.listUserRatings(),
    enabled: Boolean(track),
    staleTime: 60_000,
  });

  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: () => sonoraApi.listCollections(),
    enabled: Boolean(track) && collectionOpen,
  });

  const similarQuery = useQuery({
    queryKey: ['catalog', 'similar', track?.id],
    queryFn: () =>
      track ? sonoraApi.getSimilarTracks(track.id, 10) : Promise.resolve(null),
    enabled: Boolean(track) && dnaOpen,
  });

  const currentRating = useMemo(() => {
    if (!track || !ratingsQuery.data) return null;
    const match = ratingsQuery.data.ratings.find((r) => r.trackId === track.id);
    return match?.rating ?? null;
  }, [ratingsQuery.data, track]);

  const filteredPlaylists = useMemo(() => {
    const q = playlistQuery.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((pl) => pl.name.toLowerCase().includes(q));
  }, [playlists, playlistQuery]);

  if (!track) return null;

  const activeTrack = track;
  const trackMeta = { artistCredit, albumTitle };
  const tint = resolveArtworkTintFromString(albumTitle || activeTrack.title);
  const coverUrl = activeTrack.coverArtPath
    ? sonoraApi.getCoverUrl(activeTrack.albumId ?? activeTrack.id, '256')
    : null;
  const similarData = similarQuery.data;
  const seedFeatures = similarData?.seedFeatures ?? null;
  const similarItems = similarData?.items ?? [];
  const collections = collectionsQuery.data?.collections ?? [];

  const activeEffectName = player.activeCustomPresetId
    ? player.activePreset.name
    : getLocalizedAudioPresetMeta(player.activePreset.presetId).name;

  async function handleRateTrack(stars: number | null) {
    setSavingRating(true);
    try {
      await sonoraApi.setTrackRating(activeTrack.id, stars);
      await queryClient.invalidateQueries({ queryKey: ['ratings'] });
      pushToast(
        stars
          ? `„${activeTrack.title}“ mit ${String(stars)} Sternen bewertet`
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
    } finally {
      setSavingRating(false);
    }
  }

  async function handleLaunchRadio() {
    setIsLaunchingRadio(true);
    try {
      const radio = await sonoraApi.getTrackRadio(activeTrack.id, 25);
      const radioTracks = radio.items.map((it) => it.track);
      if (radioTracks.length > 0) {
        player.playTrackList(radioTracks, 0, metaByTrackId);
        pushToast(
          `Titel-Radio gestartet (${String(radioTracks.length)} Titel)`,
          'success',
        );
        onClose();
      } else {
        pushToast('Keine passenden Radio-Titel gefunden', 'info');
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel-Radio konnte nicht gestartet werden',
        'danger',
      );
    } finally {
      setIsLaunchingRadio(false);
    }
  }

  async function handleToggleOfflineCache() {
    if (!isOfflineCacheSupported()) {
      pushToast(
        'Offline-Speicher wird in dieser Browser-Umgebung nicht unterstützt',
        'info',
      );
      return;
    }
    setIsCachingOffline(true);
    try {
      if (isOfflineCached) {
        await removeTrackOffline(activeTrack.id);
        setIsOfflineCached(false);
        pushToast(
          `„${activeTrack.title}“ aus dem Offline-Speicher entfernt`,
          'info',
        );
      } else {
        const streamUrl = sonoraApi.getStreamUrl(activeTrack.id, {
          format: player.streamFormat,
        });
        const ok = await cacheTrackOffline(
          activeTrack.id,
          streamUrl,
          coverUrl ?? undefined,
        );
        if (ok) {
          setIsOfflineCached(true);
          pushToast(
            `„${activeTrack.title}“ ist jetzt offline verfügbar`,
            'success',
          );
        } else {
          pushToast('Offline-Speicherung fehlgeschlagen', 'danger');
        }
      }
    } finally {
      setIsCachingOffline(false);
    }
  }

  async function handleAddToCollection(
    collectionId: string,
    collectionName: string,
  ) {
    setAddingCollectionId(collectionId);
    try {
      await sonoraApi.addCollectionItem(collectionId, {
        entityType: 'track',
        entityId: activeTrack.id,
      });
      await queryClient.invalidateQueries({ queryKey: ['collections'] });
      pushToast(
        `„${activeTrack.title}“ zu Sammlung „${collectionName}“ hinzugefügt`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Konnte nicht zur Sammlung hinzugefügt werden',
        'danger',
      );
    } finally {
      setAddingCollectionId(null);
    }
  }

  const keyLabel = translateMusicalKeyDe(
    seedFeatures?.musicalKey,
    seedFeatures?.musicalScale,
  );

  return (
    <>
      <Sheet
        open={Boolean(track)}
        onClose={onClose}
        eyebrow="Titel-Optionen"
        title={activeTrack.title}
        tint={tint}
      >
        <div className="space-y-5">
          {/* Frameless Track Header & Technical Specifications */}
          <div className="flex items-center gap-4 pb-1">
            <Cover
              title={albumTitle}
              subtitle={artistCredit}
              src={coverUrl}
              tint={tint}
              size="md"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-[var(--sn-text-secondary)]">
                {onSelectArtist && activeTrack.primaryArtistId ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTrack.primaryArtistId) {
                        onSelectArtist(activeTrack.primaryArtistId);
                        onClose();
                      }
                    }}
                    className="font-semibold text-[var(--sn-text-primary)] underline-offset-2 hover:underline cursor-pointer truncate"
                  >
                    {artistCredit}
                  </button>
                ) : (
                  <span className="font-semibold text-[var(--sn-text-primary)] truncate">
                    {artistCredit}
                  </span>
                )}
                <span aria-hidden="true">·</span>
                {onSelectAlbum && activeTrack.albumId ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTrack.albumId) {
                        onSelectAlbum(activeTrack.albumId);
                        onClose();
                      }
                    }}
                    className="inline-flex items-center gap-1 font-medium text-studio-muted hover:text-[var(--sn-text-primary)] underline-offset-2 hover:underline cursor-pointer truncate"
                  >
                    <DiscIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{albumTitle}</span>
                  </button>
                ) : (
                  <span className="truncate text-studio-muted">
                    {albumTitle}
                  </span>
                )}
              </div>
              <p className="sn-tabular text-xs text-studio-muted">
                {formatTrackTechnicalSummary(activeTrack)}
              </p>
            </div>
          </div>

          {/* Core Playback Actions */}
          <SettingsGroup title="Wiedergabe">
            <SettingsRow
              label="Als Nächstes abspielen"
              icon={<PlayIcon className="w-4 h-4" />}
              onClick={() => {
                player.playNext(activeTrack, trackMeta);
                onClose();
              }}
            />
            <SettingsRow
              label="In Warteschlange"
              icon={<QueueListIcon className="w-4 h-4" />}
              onClick={() => {
                player.enqueue(activeTrack, trackMeta);
                onClose();
              }}
            />
            <SettingsRow
              label={
                isLaunchingRadio
                  ? 'Starte Radio…'
                  : 'Ähnliches Titel-Radio starten'
              }
              icon={<RadioIcon className="w-4 h-4" />}
              disabled={isLaunchingRadio}
              onClick={() => {
                void handleLaunchRadio();
              }}
            />
          </SettingsGroup>

          {/* Library, Offline & File Actions */}
          <SettingsGroup title="Mediathek & Datei">
            <SettingsRow
              label={
                isFavorite ? 'Favorit entfernen' : 'Zu Favoriten hinzufügen'
              }
              icon={
                <HeartIcon
                  filled={isFavorite}
                  className={`w-4 h-4 ${isFavorite ? 'text-brand' : ''}`}
                />
              }
              trailing={
                isFavorite ? (
                  <span className="text-xs font-semibold text-brand">
                    Favorit
                  </span>
                ) : undefined
              }
              onClick={() => {
                onToggleFavorite(activeTrack.id);
              }}
            />
            <SettingsRow
              label={
                isCachingOffline
                  ? 'Speichere offline…'
                  : isOfflineCached
                    ? 'Offline gespeichert'
                    : 'Offline verfügbar machen'
              }
              icon={
                <CheckCircleIcon
                  className={`w-4 h-4 ${
                    isOfflineCached ? 'text-[var(--sn-success)]' : ''
                  }`}
                />
              }
              disabled={isCachingOffline}
              trailing={
                isOfflineCached ? (
                  <span className="text-xs font-semibold text-[var(--sn-success)]">
                    Aktiv
                  </span>
                ) : undefined
              }
              onClick={() => {
                void handleToggleOfflineCache();
              }}
            />
            <a
              href={sonoraApi.getDownloadUrl(activeTrack.id)}
              download
              className="sn-settings-row w-full text-left flex items-center justify-between gap-3 transition-colors hover:bg-[var(--sn-bg-interactive)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sn-focus-ring)]"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span
                  aria-hidden="true"
                  className="shrink-0 flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--sn-bg-interactive)] text-studio-muted"
                >
                  <DownloadIcon className="w-4 h-4" />
                </span>
                <span className="text-sm font-medium text-[var(--sn-text-primary)] truncate">
                  Original-Datei herunterladen
                </span>
              </div>
              <span className="text-xs font-medium text-studio-muted shrink-0">
                Original
              </span>
            </a>
            {effectiveIsAdmin ? (
              <SettingsRow
                label="Metadaten bearbeiten"
                icon={<EditIcon className="w-4 h-4" />}
                onClick={() => {
                  setMetadataEditorOpen(true);
                }}
              />
            ) : null}
          </SettingsGroup>

          {/* Quiet Inline 1-5 Star Rating */}
          <SettingsGroup
            title="Bewertung"
            description="Wird für intelligente Playlists & Favoriten-Mixes genutzt."
          >
            <div className="sn-settings-row flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => {
                  const filled = (currentRating ?? 0) >= star;
                  const selected = currentRating === star;
                  return (
                    <button
                      key={star}
                      type="button"
                      disabled={savingRating}
                      aria-label={`${String(star)} von 5 Sternen vergeben`}
                      aria-pressed={selected}
                      onClick={() => {
                        void handleRateTrack(selected ? null : star);
                      }}
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-[var(--sn-bg-interactive)] cursor-pointer disabled:opacity-50 ${
                        filled ? 'text-brand' : 'text-studio-muted'
                      }`}
                    >
                      <StarIcon filled={filled} className="w-5 h-5" />
                    </button>
                  );
                })}
              </div>
              {currentRating !== null ? (
                <Button
                  variant="ghost"
                  disabled={savingRating}
                  onClick={() => {
                    void handleRateTrack(null);
                  }}
                >
                  Zurücksetzen
                </Button>
              ) : (
                <span className="text-xs text-studio-muted pr-1">
                  Ohne Wertung
                </span>
              )}
            </div>
          </SettingsGroup>

          {/* Progressive Section 1: Add to Playlist */}
          <Disclosure
            title="Zu Playlist hinzufügen"
            summary={
              playlists.length > 0
                ? `${String(playlists.length)} eigene Playlists verfügbar`
                : 'Noch keine Playlist angelegt'
            }
            open={playlistOpen}
            onOpenChange={setPlaylistOpen}
          >
            {playlists.length === 0 ? (
              <p className="text-xs text-studio-muted">
                Erstelle zuerst eine Playlist im Bereich „Playlists“, um diesen
                Titel dort abzulegen.
              </p>
            ) : (
              <div className="space-y-3">
                {playlists.length > 4 ? (
                  <Input
                    label="Playlist filtern"
                    placeholder="Playlist-Name eingeben…"
                    value={playlistQuery}
                    onChange={(e) => {
                      setPlaylistQuery(e.target.value);
                    }}
                  />
                ) : null}
                {filteredPlaylists.length === 0 ? (
                  <p className="text-xs text-studio-muted">
                    Keine passende Playlist gefunden.
                  </p>
                ) : (
                  <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {filteredPlaylists.map((pl) => (
                      <li
                        key={pl.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] bg-white/[0.02] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--sn-text-primary)]">
                            {pl.name}
                          </p>
                          {pl.description ? (
                            <p className="truncate text-xs text-studio-muted">
                              {pl.description}
                            </p>
                          ) : null}
                        </div>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            onAddTrackToPlaylist(pl.id, activeTrack.id);
                            onClose();
                          }}
                        >
                          <PlusIcon className="w-3.5 h-3.5" />
                          <span>Hinzufügen</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Disclosure>

          {/* Progressive Section 2: Add to Curated Collection */}
          <Disclosure
            title="Zu Sammlung hinzufügen"
            summary="Kuratierte Themen- & Alben-Sammlungen"
            open={collectionOpen}
            onOpenChange={setCollectionOpen}
          >
            {collectionsQuery.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : collections.length === 0 ? (
              <p className="text-xs text-studio-muted">
                Noch keine Sammlung vorhanden. Lege im Bereich „Sammlungen“ eine
                neue kuratierte Sammlung an.
              </p>
            ) : (
              <ul className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {collections.map((col) => (
                  <li
                    key={col.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] bg-white/[0.02] px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FolderIcon className="w-4 h-4 text-brand shrink-0" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--sn-text-primary)]">
                          {col.name}
                        </p>
                        {col.description ? (
                          <p className="truncate text-xs text-studio-muted">
                            {col.description}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={addingCollectionId === col.id}
                      onClick={() => {
                        void handleAddToCollection(col.id, col.name);
                      }}
                    >
                      <PlusIcon className="w-3.5 h-3.5" />
                      <span>
                        {addingCollectionId === col.id
                          ? 'Füge hinzu…'
                          : 'Hinzufügen'}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Disclosure>

          {/* Progressive Section 3: Audio-DNA & Similar Tracks */}
          <Disclosure
            title="Audio-DNA & ähnliche Titel"
            summary="Tempo, Tonart, Klangmerkmale & Ähnlichkeits-Mix"
            open={dnaOpen}
            onOpenChange={setDnaOpen}
          >
            {similarQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : (
              <div className="space-y-4">
                {seedFeatures ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="rounded-xl border border-[var(--sn-border-subtle)] p-2.5">
                      <p className="text-[11px] uppercase text-studio-muted">
                        Tempo
                      </p>
                      <p className="sn-tabular text-sm font-bold text-[var(--sn-text-primary)]">
                        {seedFeatures.bpm
                          ? `${String(Math.round(seedFeatures.bpm))} BPM`
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--sn-border-subtle)] p-2.5">
                      <p className="text-[11px] uppercase text-studio-muted">
                        Tonart
                      </p>
                      <p className="sn-tabular text-sm font-bold text-[var(--sn-text-primary)]">
                        {keyLabel ?? '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--sn-border-subtle)] p-2.5">
                      <p className="text-[11px] uppercase text-studio-muted">
                        Lautheit
                      </p>
                      <p className="sn-tabular text-sm font-bold text-[var(--sn-text-primary)]">
                        {seedFeatures.loudnessLufs !== null &&
                        seedFeatures.loudnessLufs !== undefined
                          ? `${seedFeatures.loudnessLufs.toFixed(1)} LUFS`
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--sn-border-subtle)] p-2.5">
                      <p className="text-[11px] uppercase text-studio-muted">
                        Energie
                      </p>
                      <p className="sn-tabular text-sm font-bold text-[var(--sn-text-primary)]">
                        {seedFeatures.energy !== null &&
                        seedFeatures.energy !== undefined
                          ? `${String(Math.round(seedFeatures.energy * 100))} %`
                          : '—'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-studio-muted">
                    Für diesen Titel wurden noch keine Audio-Merkmale
                    analysiert. Starte bei Bedarf die Analyse im Admin Studio.
                  </p>
                )}

                {similarItems.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[var(--sn-text-primary)]">
                        Ähnlichste Titel ({String(similarItems.length)})
                      </p>
                      <Button
                        variant="primary"
                        onClick={() => {
                          const mixTracks = [
                            activeTrack,
                            ...similarItems.map((it) => it.track),
                          ];
                          player.playTrackList(mixTracks, 0, metaByTrackId);
                          pushToast(
                            `Ähnlichkeits-Mix gestartet (${String(mixTracks.length)} Titel)`,
                            'success',
                          );
                          onClose();
                        }}
                      >
                        <SparklesIcon className="w-3.5 h-3.5" />
                        <span>Mix abspielen</span>
                      </Button>
                    </div>

                    <ul className="max-h-56 divide-y divide-[var(--sn-border-subtle)] overflow-y-auto rounded-xl border border-[var(--sn-border-subtle)]">
                      {similarItems.map((item) => {
                        const itemMeta = metaByTrackId?.[item.track.id];
                        const pct = Math.round(item.similarityScore * 100);
                        return (
                          <li
                            key={item.track.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="truncate text-xs font-semibold text-[var(--sn-text-primary)]">
                                  {item.track.title}
                                </p>
                                <span className="sn-chip sn-chip--accent sn-tabular">
                                  {String(pct)}%
                                </span>
                              </div>
                              <p className="truncate text-[11px] text-studio-muted">
                                {itemMeta?.artistCredit ?? 'Sonora Künstler'}
                                {item.features.bpm
                                  ? ` · ${String(Math.round(item.features.bpm))} BPM`
                                  : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  player.playTrack(item.track, itemMeta);
                                }}
                              >
                                Abspielen
                              </Button>
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  player.enqueue(item.track, itemMeta);
                                }}
                              >
                                + Warteschlange
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </Disclosure>

          {/* Progressive Section 4: Server-side Studio Effect Export */}
          <Disclosure
            title="Mit Studio-Effekt herunterladen"
            summary={`Aktives Profil: ${activeEffectName} (${String(player.effectIntensityPercent)} %)`}
            open={exportOpen}
            onOpenChange={setExportOpen}
          >
            <div className="space-y-3">
              <p className="text-xs text-studio-muted">
                Rendert diesen Titel serverseitig mit deinem gewählten
                Klangprofil als herunterladbare Audiodatei.
              </p>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                  ariaLabel="Export-Dateiformat"
                  size="sm"
                  value={exportFormat}
                  onChange={setExportFormat}
                  options={EXPORT_FORMATS.map((fmt) => ({
                    value: fmt,
                    label: fmt.toUpperCase(),
                  }))}
                />

                <a
                  href={sonoraApi.getTrackRenderUrl(activeTrack.id, {
                    preset: player.activeCustomPresetId
                      ? `custom:${player.activeCustomPresetId}`
                      : player.activePreset.presetId,
                    format: exportFormat,
                    intensity: Number(
                      (player.effectIntensityPercent / 100).toFixed(2),
                    ),
                    download: true,
                  })}
                  download
                  className="sn-btn sn-btn-primary text-xs"
                >
                  Herunterladen ({exportFormat.toUpperCase()})
                </a>
              </div>
            </div>
          </Disclosure>
        </div>
      </Sheet>

      <MetadataEditorModal
        open={metadataEditorOpen}
        target={
          track
            ? {
                kind: 'track',
                track: activeTrack,
                artistName: artistCredit,
                albumTitle,
              }
            : null
        }
        onClose={() => {
          setMetadataEditorOpen(false);
        }}
      />
    </>
  );
}
