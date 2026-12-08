import type { Playlist, Track, TrackAudioFeatures } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useState,
} from 'react';
import { sonoraApi } from '../../client.js';
import { HardwareThemedCastButton } from '../remote/UpnpCastDrawer.js';
import {
  TabPanelTransition,
  TiltCoverCard,
} from '../../components/MotionPrimitives.js';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  FolderIcon,
  HeartIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  ShuffleIcon,
  TrashIcon,
  WandIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  ConfirmDialog,
  Cover,
  Disclosure,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Skeleton,
  useToast,
} from '../../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import {
  buildPlaylistFlowProfile,
  sortPlaylistEntriesHarmonically,
} from './harmonic-sort.js';

const COLLAGE_FALLBACK_SWATCHES = [
  'linear-gradient(135deg, #4b1d2f 0%, #26101b 100%)',
  'linear-gradient(135deg, #1d3557 0%, #0f1b2e 100%)',
  'linear-gradient(135deg, #134e4a 0%, #092624 100%)',
  'linear-gradient(135deg, #4c1d95 0%, #241047 100%)',
] as const;

function resolveCollageFallbackGradient(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  return (
    COLLAGE_FALLBACK_SWATCHES[hash % COLLAGE_FALLBACK_SWATCHES.length] ??
    COLLAGE_FALLBACK_SWATCHES[0]
  );
}

function PlaylistCoverCollage({
  playlistName,
  tracks,
  size = 'lg',
}: {
  playlistName: string;
  tracks: readonly Track[];
  size?: 'sm' | 'lg' | undefined;
}) {
  const collageTracks = useMemo(() => {
    const picked: Track[] = [];
    const seenKeys = new Set<string>();
    for (const track of tracks) {
      const key = track.albumId ?? track.id;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        picked.push(track);
      }
      if (picked.length === 4) break;
    }
    if (picked.length < 4) {
      for (const track of tracks) {
        if (picked.length === 4) break;
        if (!picked.some((t) => t.id === track.id)) {
          picked.push(track);
        }
      }
    }
    return picked;
  }, [tracks]);

  const dimClass =
    size === 'sm'
      ? 'h-11 w-11 rounded-xl'
      : 'h-20 w-20 sm:h-24 sm:w-24 rounded-2xl';

  if (collageTracks.length < 2) {
    const firstTrack = collageTracks[0];
    return (
      <Cover
        title={firstTrack?.title ?? playlistName}
        subtitle="Playlist"
        src={
          firstTrack?.coverArtPath
            ? sonoraApi.getCoverUrl(
                firstTrack.albumId ?? firstTrack.id,
                size === 'sm' ? '128' : '256',
              )
            : null
        }
        tint={resolveArtworkTintFromString(firstTrack?.title ?? playlistName)}
        size={size === 'sm' ? 'sm' : 'lg'}
      />
    );
  }

  const cells = [0, 1, 2, 3].map(
    (idx) => collageTracks[idx % collageTracks.length],
  );

  return (
    <div
      className={`${dimClass} sn-cover-frame grid shrink-0 grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden bg-[var(--sn-bg-interactive)] p-0.5`}
      aria-label={`2x2 Cover-Collage für ${playlistName}`}
      data-testid="playlist-cover-collage"
    >
      {cells.map((track, idx) => {
        if (!track) return null;
        const coverId = track.albumId ?? track.id;
        return track.coverArtPath ? (
          <img
            key={`${track.id}-${String(idx)}`}
            src={sonoraApi.getCoverUrl(coverId, '128')}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            key={`${track.id}-${String(idx)}`}
            style={{
              backgroundImage: resolveCollageFallbackGradient(track.title),
            }}
            className="sn-cover-fallback flex h-full w-full items-center justify-center text-[10px] font-bold tracking-tight text-white/95"
          >
            {track.title.slice(0, 2).toUpperCase()}
          </div>
        );
      })}
    </div>
  );
}

export interface StandardPlaylistsTabProps {
  currentUserId: string;
  playlists: Playlist[];
  allCatalogTracks: Track[];
  metaByTrackId: Record<string, { artistCredit?: string; albumTitle?: string }>;
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
  onAddTrackToAnyPlaylist: (
    playlistId: string,
    trackId: string,
  ) => Promise<void>;
  initialSelectedPlaylistId?: string | null | undefined;
  onSelectAlbum?: ((albumId: string) => void) | undefined;
  onSelectArtist?: ((artistId: string) => void) | undefined;
}

export function StandardPlaylistsTab({
  currentUserId,
  playlists,
  allCatalogTracks,
  metaByTrackId,
  favoriteTrackIds,
  onToggleFavoriteTrack,
  onAddTrackToAnyPlaylist,
  initialSelectedPlaylistId = null,
  onSelectAlbum,
  onSelectArtist,
}: StandardPlaylistsTabProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const sparkGradId = useId().replace(/:/g, '');

  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    initialSelectedPlaylistId,
  );
  useEffect(() => {
    if (initialSelectedPlaylistId) {
      setSelectedPlaylistId(initialSelectedPlaylistId);
    }
  }, [initialSelectedPlaylistId]);

  const [playlistFilter, setPlaylistFilter] = useState('');
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newIsPublic, setNewIsPublic] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createPanelOpen, setCreatePanelOpen] = useState(
    playlists.length === 0,
  );

  // Edit existing playlist metadata
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [isSavingMeta, setIsSavingMeta] = useState(false);
  const [isHarmonicSorting, setIsHarmonicSorting] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Searchable track picker
  const [trackSearchQuery, setTrackSearchQuery] = useState('');
  const [showPickerLimit, setShowPickerLimit] = useState(20);
  const [addingTrackId, setAddingTrackId] = useState<string | null>(null);

  // M3U / M3U8 Import state
  const [importPanelOpen, setImportPanelOpen] = useState(false);
  const [importName, setImportName] = useState('');
  const [importDescription, setImportDescription] = useState('');
  const [importIsPublic, setImportIsPublic] = useState(false);
  const [importM3uContent, setImportM3uContent] = useState('');
  const [isImportingM3u, setIsImportingM3u] = useState(false);

  // Drag-and-Drop reordering state
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  // TrackActionSheet state
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const detailQuery = useQuery({
    queryKey: ['playlists', 'detail', selectedPlaylistId],
    queryFn: () =>
      selectedPlaylistId
        ? sonoraApi.getPlaylist(selectedPlaylistId)
        : Promise.resolve(null),
    enabled: Boolean(selectedPlaylistId),
  });

  const activeDetail = detailQuery.data;
  const isOwner = activeDetail
    ? activeDetail.playlist.ownerUserId === currentUserId
    : false;

  const playlistTracks = useMemo(
    () => activeDetail?.entries.map((item) => item.track) ?? [],
    [activeDetail],
  );
  const allEntryIds = useMemo(
    () => activeDetail?.entries.map((item) => item.entry.id) ?? [],
    [activeDetail],
  );
  const totalDurationSec = useMemo(
    () =>
      Math.round(
        (activeDetail?.entries.reduce(
          (sum, item) => sum + item.track.durationMs,
          0,
        ) ?? 0) / 1000,
      ),
    [activeDetail],
  );
  const playlistTrackIds = useMemo(
    () => activeDetail?.entries.map((item) => item.track.id) ?? [],
    [activeDetail],
  );
  const uniquePlaylistTrackIds = useMemo(
    () => Array.from(new Set(playlistTrackIds)),
    [playlistTrackIds],
  );

  const featuresQuery = useQuery({
    queryKey: [
      'playlists',
      'track-features',
      activeDetail?.playlist.id ?? null,
      uniquePlaylistTrackIds,
    ],
    enabled: Boolean(activeDetail && activeDetail.entries.length >= 2),
    staleTime: 60_000,
    queryFn: async () => {
      const batchIds = uniquePlaylistTrackIds.slice(0, 200);
      if (batchIds.length === 0) return {};
      const res = await sonoraApi.batchGetTrackFeatures(batchIds);
      const record: Record<string, TrackAudioFeatures | undefined> = {};
      for (const [trackId, feat] of Object.entries(res.items)) {
        if (feat) {
          record[trackId] = feat;
        }
      }
      return record;
    },
  });

  const featuresMap = useMemo(
    () => featuresQuery.data ?? {},
    [featuresQuery.data],
  );
  const flowProfile = useMemo(
    () => buildPlaylistFlowProfile(playlistTrackIds, featuresMap),
    [playlistTrackIds, featuresMap],
  );

  useEffect(() => {
    setIsEditingMeta(false);
    setTrackSearchQuery('');
    setShowPickerLimit(20);
  }, [selectedPlaylistId]);

  const visiblePlaylists = useMemo(() => {
    const q = playlistFilter.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(q) ||
        (pl.description ?? '').toLowerCase().includes(q),
    );
  }, [playlists, playlistFilter]);

  const filteredCatalogTracks = useMemo(() => {
    const q = trackSearchQuery.trim().toLowerCase();
    if (!q) return allCatalogTracks;
    return allCatalogTracks.filter((track) => {
      const meta = metaByTrackId[track.id];
      return (
        track.title.toLowerCase().includes(q) ||
        (meta?.artistCredit ?? '').toLowerCase().includes(q) ||
        (meta?.albumTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [allCatalogTracks, metaByTrackId, trackSearchQuery]);

  async function handleCreatePlaylist(e: FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      pushToast('Playlist-Name ist erforderlich', 'danger');
      return;
    }
    setIsCreating(true);
    try {
      const created = await sonoraApi.createPlaylist({
        name: trimmed,
        description: newDescription.trim() || null,
        isPublic: newIsPublic,
      });
      setNewName('');
      setNewDescription('');
      setNewIsPublic(false);
      setCreatePanelOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      setSelectedPlaylistId(created.playlist.id);
      pushToast(`Playlist „${created.playlist.name}“ erstellt`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Playlist konnte nicht erstellt werden',
        'danger',
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleSaveMeta(e: FormEvent) {
    e.preventDefault();
    if (!activeDetail) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      pushToast('Playlist-Name darf nicht leer sein', 'danger');
      return;
    }
    setIsSavingMeta(true);
    try {
      await sonoraApi.updatePlaylist(activeDetail.playlist.id, {
        name: trimmed,
        description: editDescription.trim() || null,
      });
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', activeDetail.playlist.id],
      });
      setIsEditingMeta(false);
      pushToast(`Playlist „${trimmed}“ aktualisiert`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Playlist konnte nicht umbenannt werden',
        'danger',
      );
    } finally {
      setIsSavingMeta(false);
    }
  }

  async function handleConfirmDeletePlaylist() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await sonoraApi.deletePlaylist(deleteTarget.id);
      if (selectedPlaylistId === deleteTarget.id) {
        setSelectedPlaylistId(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      pushToast(`Playlist „${deleteTarget.name}“ gelöscht`, 'info');
      setDeleteTarget(null);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Playlist konnte nicht gelöscht werden',
        'danger',
      );
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleToggleVisibility(playlist: Playlist) {
    try {
      await sonoraApi.updatePlaylist(playlist.id, {
        isPublic: !playlist.isPublic,
      });
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', playlist.id],
      });
      pushToast(
        `Playlist ist jetzt ${!playlist.isPublic ? 'öffentlich' : 'privat'}`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Playlist konnte nicht aktualisiert werden',
        'danger',
      );
    }
  }

  async function handleAddTrackToSelected(playlistId: string, trackId: string) {
    setAddingTrackId(trackId);
    try {
      await onAddTrackToAnyPlaylist(playlistId, trackId);
    } finally {
      setAddingTrackId(null);
    }
  }

  async function handleRemoveEntry(playlistId: string, entryId: string) {
    try {
      await sonoraApi.removePlaylistTrack(playlistId, entryId);
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', playlistId],
      });
      pushToast('Titel aus Playlist entfernt', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel konnte nicht entfernt werden',
        'danger',
      );
    }
  }

  async function handleMoveEntry(
    playlistId: string,
    entryIds: string[],
    fromIdx: number,
    toIdx: number,
  ) {
    if (toIdx < 0 || toIdx >= entryIds.length) return;
    const nextOrder = [...entryIds];
    const moved = nextOrder[fromIdx];
    if (!moved) return;
    nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);

    try {
      await sonoraApi.reorderPlaylistTracks(playlistId, nextOrder);
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', playlistId],
      });
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Reihenfolge konnte nicht geändert werden',
        'danger',
      );
    }
  }

  async function handleHarmonicSort() {
    if (!activeDetail || !isOwner || activeDetail.entries.length < 3) {
      return;
    }
    const sortable = activeDetail.entries.map((item) => ({
      entryId: item.entry.id,
      trackId: item.track.id,
    }));
    const currentOrder = sortable.map((item) => item.entryId);
    const reordered = sortPlaylistEntriesHarmonically(sortable, featuresMap);
    const nextOrder = reordered.map((item) => item.entryId);
    const changed = nextOrder.some((id, idx) => id !== currentOrder[idx]);

    if (!changed) {
      pushToast(
        flowProfile.analyzedCount >= 2
          ? 'Playlist ist bereits harmonisch nach Tonart & BPM sortiert'
          : 'Mindestens zwei analysierte Titel werden für harmonische Übergänge benötigt',
        'info',
      );
      return;
    }

    setIsHarmonicSorting(true);
    try {
      await sonoraApi.reorderPlaylistTracks(
        activeDetail.playlist.id,
        nextOrder,
      );
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', activeDetail.playlist.id],
      });
      pushToast(
        'Playlist harmonisch nach Camelot-Tonart & Tempo sortiert',
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Harmonische Sortierung fehlgeschlagen',
        'danger',
      );
    } finally {
      setIsHarmonicSorting(false);
    }
  }

  function handleShufflePlay() {
    if (!activeDetail || activeDetail.entries.length === 0) return;
    const shuffled = activeDetail.entries.map((e) => e.track);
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

  async function handleImportM3uFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportM3uContent(text);
      if (!importName.trim()) {
        const baseName = file.name.replace(/\.(m3u8?|txt)$/i, '').trim();
        if (baseName) {
          setImportName(baseName);
        }
      }
    } catch {
      pushToast('M3U-Datei konnte nicht gelesen werden', 'danger');
    }
  }

  async function handleImportM3uSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = importName.trim();
    const trimmedContent = importM3uContent.trim();
    if (!trimmedName) {
      pushToast('Playlist-Name für den Import ist erforderlich', 'danger');
      return;
    }
    if (!trimmedContent) {
      pushToast(
        'Bitte wähle eine .m3u/.m3u8 Datei aus oder füge den Inhalt ein',
        'danger',
      );
      return;
    }
    setIsImportingM3u(true);
    try {
      const imported = await sonoraApi.importM3uPlaylist({
        name: trimmedName,
        m3uContent: trimmedContent,
        description: importDescription.trim() || null,
        isPublic: importIsPublic,
      });
      setImportName('');
      setImportDescription('');
      setImportIsPublic(false);
      setImportM3uContent('');
      setImportPanelOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      setSelectedPlaylistId(imported.playlist.id);
      const unmatchedCount = imported.unmatchedLines.length;
      pushToast(
        unmatchedCount > 0
          ? `Playlist „${imported.playlist.name}“ importiert (${String(imported.matchedCount)} Titel erkannt, ${String(unmatchedCount)} nicht gefunden)`
          : `Playlist „${imported.playlist.name}“ mit ${String(imported.matchedCount)} Titeln importiert`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'M3U-Playlist konnte nicht importiert werden',
        'danger',
      );
    } finally {
      setIsImportingM3u(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
      {/* Linke Spalte: Erstellen + M3U Import + Playlists */}
      <div className="space-y-4">
        <Disclosure
          title="Neue Playlist erstellen"
          summary="Eigene Titel-Sammlung anlegen"
          open={createPanelOpen}
          onOpenChange={setCreatePanelOpen}
        >
          <form
            onSubmit={handleCreatePlaylist}
            className="space-y-4"
            noValidate
          >
            <Input
              label="Playlist-Name"
              placeholder="z. B. Late Night Studio Cuts"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
              }}
            />
            <Input
              label="Beschreibung (optional)"
              placeholder="Warme Synth- & Klavier-Sessions"
              value={newDescription}
              onChange={(e) => {
                setNewDescription(e.target.value);
              }}
            />
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={newIsPublic}
                onChange={(e) => {
                  setNewIsPublic(e.target.checked);
                }}
                className="h-4 w-4 accent-[var(--sn-accent)]"
              />
              <span>
                Öffentlich für alle Benutzer auf diesem Server freigeben
              </span>
            </label>
            <Button type="submit" variant="primary" disabled={isCreating}>
              <PlusIcon className="w-4 h-4" />
              <span>{isCreating ? 'Erstelle…' : 'Playlist erstellen'}</span>
            </Button>
          </form>
        </Disclosure>

        <Disclosure
          title="M3U / M3U8 Playlist importieren"
          summary="Bestehende .m3u oder .m3u8 Datei abgleichen"
          open={importPanelOpen}
          onOpenChange={setImportPanelOpen}
        >
          <form
            onSubmit={handleImportM3uSubmit}
            className="space-y-3.5"
            noValidate
          >
            <Input
              label="Playlist-Name"
              placeholder="z. B. Importierte Vinyl-Favoriten"
              value={importName}
              onChange={(e) => {
                setImportName(e.target.value);
              }}
            />
            <Input
              label="Beschreibung (optional)"
              placeholder="Importiert aus M3U8"
              value={importDescription}
              onChange={(e) => {
                setImportDescription(e.target.value);
              }}
            />
            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold sn-text-secondary">
                M3U / M3U8 Datei auswählen
              </span>
              <input
                type="file"
                accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl"
                onChange={(e) => {
                  void handleImportM3uFileChange(e);
                }}
                className="sn-input w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--sn-bg-interactive)] file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[var(--sn-text-primary)]"
              />
            </label>
            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold sn-text-secondary">
                Oder M3U-Inhalt direkt einfügen
              </span>
              <textarea
                rows={4}
                value={importM3uContent}
                onChange={(e) => {
                  setImportM3uContent(e.target.value);
                }}
                placeholder={
                  '#EXTM3U\n#EXTINF:215,Künstler - Titel\nAlbum/01 - Titel.flac'
                }
                className="sn-input w-full font-mono text-xs"
              />
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={importIsPublic}
                onChange={(e) => {
                  setImportIsPublic(e.target.checked);
                }}
                className="h-4 w-4 accent-[var(--sn-accent)]"
              />
              <span>Öffentlich auf diesem Server teilen</span>
            </label>
            <Button type="submit" variant="primary" disabled={isImportingM3u}>
              <FolderIcon className="w-4 h-4" />
              <span>
                {isImportingM3u ? 'Importiere…' : 'M3U-Playlist importieren'}
              </span>
            </Button>
          </form>
        </Disclosure>

        <section className="sn-surface space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">
              Verfügbare Playlists ({String(playlists.length)})
            </h3>
          </div>

          {playlists.length > 4 ? (
            <div className="relative">
              <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Playlists durchsuchen"
                value={playlistFilter}
                onChange={(e) => {
                  setPlaylistFilter(e.target.value);
                }}
                placeholder="Playlist filtern…"
                className="sn-input w-full pl-9 text-xs"
              />
            </div>
          ) : null}

          {playlists.length === 0 ? (
            <EmptyState
              title="Noch keine Playlists vorhanden"
              description="Lege oben deine erste Standard-Playlist an oder importiere eine M3U/M3U8-Datei."
            />
          ) : visiblePlaylists.length === 0 ? (
            <p className="sn-text-secondary py-4 text-center text-xs">
              Keine Playlist passt zu „{playlistFilter}“.
            </p>
          ) : (
            <ul className="space-y-2">
              {visiblePlaylists.map((pl) => {
                const isSelected = selectedPlaylistId === pl.id;
                const listThumbTracks =
                  isSelected && playlistTracks.length > 0 ? playlistTracks : [];
                return (
                  <li key={pl.id}>
                    <button
                      type="button"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => {
                        setSelectedPlaylistId(pl.id);
                      }}
                      className={`sn-card-lift relative w-full overflow-hidden rounded-2xl border p-3.5 pl-4 text-left flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected
                          ? 'border-[var(--sn-accent)] bg-[var(--sn-bg-interactive)]'
                          : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] hover:border-[var(--sn-border-strong)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--sn-accent)] transition-transform duration-200 origin-center ${
                          isSelected ? 'scale-y-100' : 'scale-y-0'
                        }`}
                      />
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <PlaylistCoverCollage
                          playlistName={pl.name}
                          tracks={listThumbTracks}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-sm">
                            {pl.name}
                          </p>
                          <p className="sn-text-secondary truncate text-xs">
                            {pl.isPublic ? 'Öffentlich' : 'Privat'}
                            {pl.description ? ` · ${pl.description}` : ''}
                          </p>
                        </div>
                      </div>
                      {isSelected ? (
                        <span className="sn-badge-accent shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold">
                          Geöffnet
                        </span>
                      ) : (
                        <ChevronRightIcon className="w-4 h-4 shrink-0 text-[var(--sn-text-muted)]" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Rechte Spalte: Ausgewählte Playlist im Detail */}
      <div className="space-y-5">
        <TabPanelTransition activeKey={selectedPlaylistId ?? 'empty'}>
          {!selectedPlaylistId ? (
            <EmptyState
              title="Keine Playlist ausgewählt"
              description="Wähle links eine Playlist aus oder erstelle eine neue, um Titel hinzuzufügen und neu zu sortieren."
            />
          ) : detailQuery.isLoading ? (
            <div className="sn-surface p-6 space-y-4">
              <Skeleton variant="title" />
              <Skeleton variant="row" count={5} />
            </div>
          ) : detailQuery.isError || !activeDetail ? (
            <ErrorState
              title="Playlist konnte nicht geladen werden"
              message={
                detailQuery.error instanceof Error
                  ? detailQuery.error.message
                  : undefined
              }
              onRetry={() => {
                void detailQuery.refetch();
              }}
            />
          ) : (
            <div
              className="sn-surface space-y-5 p-5 sm:p-6"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 0% 0%, color-mix(in srgb, var(--sn-accent) 12%, transparent), transparent 62%)',
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 flex-1 items-start gap-4">
                  <TiltCoverCard className="rounded-2xl shrink-0">
                    <PlaylistCoverCollage
                      playlistName={activeDetail.playlist.name}
                      tracks={playlistTracks}
                      size="lg"
                    />
                  </TiltCoverCard>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="sn-badge-neutral rounded-full border px-2 py-0.5 text-[11px] font-medium">
                        {activeDetail.playlist.isPublic
                          ? 'Öffentlich'
                          : 'Privat'}
                      </span>
                      <span className="sn-chip sn-tabular text-[11px]">
                        {String(activeDetail.entries.length)} Titel ·{' '}
                        {formatDurationSeconds(totalDurationSec)}
                      </span>
                    </div>
                    {!isEditingMeta ? (
                      <>
                        <div className="mt-1 flex items-center gap-2">
                          <h3 className="text-2xl font-bold truncate">
                            {activeDetail.playlist.name}
                          </h3>
                          {isOwner ? (
                            <IconButton
                              label="Playlist umbenennen oder Beschreibung bearbeiten"
                              onClick={() => {
                                setEditName(activeDetail.playlist.name);
                                setEditDescription(
                                  activeDetail.playlist.description ?? '',
                                );
                                setIsEditingMeta(true);
                              }}
                            >
                              <EditIcon className="w-4 h-4" />
                            </IconButton>
                          ) : null}
                        </div>
                        {activeDetail.playlist.description ? (
                          <p className="sn-text-secondary mt-1 text-sm">
                            {activeDetail.playlist.description}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <form
                        onSubmit={handleSaveMeta}
                        className="mt-2 space-y-3 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3.5"
                        noValidate
                      >
                        <Input
                          label="Neuer Name"
                          value={editName}
                          onChange={(e) => {
                            setEditName(e.target.value);
                          }}
                        />
                        <Input
                          label="Beschreibung (optional)"
                          value={editDescription}
                          onChange={(e) => {
                            setEditDescription(e.target.value);
                          }}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="submit"
                            variant="primary"
                            disabled={isSavingMeta}
                          >
                            {isSavingMeta ? 'Speichere…' : 'Speichern'}
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setIsEditingMeta(false);
                            }}
                          >
                            Abbrechen
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={activeDetail.entries.length === 0}
                    onClick={() => {
                      player.playTrackList(playlistTracks, 0, metaByTrackId);
                    }}
                  >
                    <PlayIcon className="w-4 h-4" />
                    <span>
                      Abspielen ({String(activeDetail.entries.length)})
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={activeDetail.entries.length < 2}
                    onClick={handleShufflePlay}
                  >
                    <ShuffleIcon className="w-4 h-4" />
                    <span>Zufallswiedergabe</span>
                  </Button>
                  <a
                    href={sonoraApi.getPlaylistExportM3u8Url(
                      activeDetail.playlist.id,
                    )}
                    download={`${activeDetail.playlist.name}.m3u8`}
                    className="sn-btn sn-btn-secondary"
                  >
                    <DownloadIcon className="w-4 h-4" />
                    <span>M3U8 Export</span>
                  </a>
                  {playlistTracks.length > 0 && (
                    <>
                      <a
                        href={sonoraApi.getPlaylistDownloadUrl(
                          activeDetail.playlist.id,
                        )}
                        download={`${activeDetail.playlist.name}.zip`}
                        className="sn-btn sn-btn-secondary"
                      >
                        <DownloadIcon className="w-4 h-4" />
                        <span>ZIP laden</span>
                      </a>
                      <HardwareThemedCastButton
                        target={{
                          kind: 'queue',
                          trackIds: playlistTracks.map((t) => t.id),
                          startIndex: 0,
                          label: `Playlist: ${activeDetail.playlist.name}`,
                        }}
                      />
                    </>
                  )}
                  {isOwner ? (
                    <>
                      {activeDetail.entries.length >= 3 ? (
                        <Button
                          variant="secondary"
                          disabled={
                            isHarmonicSorting ||
                            featuresQuery.isLoading ||
                            flowProfile.analyzedCount < 2
                          }
                          onClick={() => {
                            void handleHarmonicSort();
                          }}
                        >
                          <WandIcon className="w-4 h-4" />
                          <span>
                            {isHarmonicSorting
                              ? 'Sortiere…'
                              : 'Harmonisch sortieren'}
                          </span>
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        onClick={() => {
                          void handleToggleVisibility(activeDetail.playlist);
                        }}
                      >
                        {activeDetail.playlist.isPublic
                          ? 'Privat schalten'
                          : 'Öffentlich teilen'}
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() => {
                          setDeleteTarget({
                            id: activeDetail.playlist.id,
                            name: activeDetail.playlist.name,
                          });
                        }}
                      >
                        <TrashIcon className="w-4 h-4" />
                        <span>Löschen</span>
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              {activeDetail.entries.length >= 2 ? (
                <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-4 py-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[var(--sn-text-primary)]">
                      Stimmungs- &amp; Tempo-Verlauf
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {flowProfile.analyzedCount >= 2 ? (
                        <>
                          {flowProfile.minBpm !== null &&
                          flowProfile.maxBpm !== null ? (
                            <span className="sn-chip sn-tabular">
                              {flowProfile.minBpm === flowProfile.maxBpm
                                ? `${String(flowProfile.minBpm)} BPM`
                                : `${String(flowProfile.minBpm)}–${String(flowProfile.maxBpm)} BPM`}
                            </span>
                          ) : null}
                          {flowProfile.distinctKeys > 0 ? (
                            <span className="sn-chip sn-tabular">
                              {String(flowProfile.distinctKeys)}{' '}
                              {flowProfile.distinctKeys === 1
                                ? 'Tonart'
                                : 'Tonarten'}
                            </span>
                          ) : null}
                          <span className="sn-chip sn-tabular">
                            {String(flowProfile.analyzedCount)}/
                            {String(activeDetail.entries.length)} analysiert
                          </span>
                        </>
                      ) : (
                        <span className="sn-caption">
                          {featuresQuery.isLoading
                            ? 'Analysedaten werden geladen…'
                            : `${String(flowProfile.analyzedCount)}/${String(activeDetail.entries.length)} Titel analysiert`}
                        </span>
                      )}
                    </div>
                  </div>

                  {flowProfile.analyzedCount >= 2 &&
                  flowProfile.points.length >= 2 ? (
                    (() => {
                      const width = 320;
                      const height = 56;
                      const padX = 8;
                      const padY = 8;
                      const usableW = width - padX * 2;
                      const usableH = height - padY * 2;
                      const count = flowProfile.points.length;
                      const coords = flowProfile.points.map((pt, i) => {
                        const x =
                          padX + (count <= 1 ? 0 : (i / (count - 1)) * usableW);
                        const y = padY + (1 - pt.energy) * usableH;
                        return { x, y, pt };
                      });
                      const linePoints = coords
                        .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
                        .join(' ');
                      const firstCoord = coords[0];
                      const lastCoord = coords[coords.length - 1];
                      const areaPath =
                        firstCoord && lastCoord
                          ? `M ${firstCoord.x.toFixed(1)},${String(height - 2)} ` +
                            coords
                              .map(
                                (c) => `L ${c.x.toFixed(1)},${c.y.toFixed(1)}`,
                              )
                              .join(' ') +
                            ` L ${lastCoord.x.toFixed(1)},${String(height - 2)} Z`
                          : '';

                      return (
                        <svg
                          viewBox={`0 0 ${String(width)} ${String(height)}`}
                          className="sn-sparkline-draw h-14 w-full overflow-visible"
                          role="img"
                          aria-label="Energie- und Tempo-Verlauf über die Playlist"
                        >
                          <defs>
                            <linearGradient
                              id={`pl-flow-${sparkGradId}`}
                              x1="0%"
                              y1="0%"
                              x2="0%"
                              y2="100%"
                            >
                              <stop
                                offset="0%"
                                stopColor="var(--sn-accent)"
                                stopOpacity="0.32"
                              />
                              <stop
                                offset="100%"
                                stopColor="var(--sn-accent)"
                                stopOpacity="0.02"
                              />
                            </linearGradient>
                          </defs>
                          {areaPath ? (
                            <path
                              d={areaPath}
                              fill={`url(#pl-flow-${sparkGradId})`}
                            />
                          ) : null}
                          <polyline
                            fill="none"
                            stroke="var(--sn-accent)"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={linePoints}
                          />
                          {coords.map((c) => (
                            <circle
                              key={c.pt.index}
                              cx={c.x}
                              cy={c.y}
                              r="2.8"
                              fill="var(--sn-bg-surface)"
                              stroke="var(--sn-accent)"
                              strokeWidth="1.5"
                            >
                              <title>
                                {[
                                  `#${String(c.pt.index + 1)}`,
                                  c.pt.bpm !== null
                                    ? `${String(c.pt.bpm)} BPM`
                                    : null,
                                  c.pt.camelotCode
                                    ? `Camelot ${c.pt.camelotCode}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </title>
                            </circle>
                          ))}
                        </svg>
                      );
                    })()
                  ) : !featuresQuery.isLoading ? (
                    <p className="sn-caption">
                      Für Verlaufskurve &amp; harmonische Sortierung werden
                      mindestens zwei audioanalysierte Titel benötigt (Admin
                      Studio → Audioanalyse).
                    </p>
                  ) : null}
                </div>
              ) : null}

              {activeDetail.entries.length === 0 ? (
                <EmptyState
                  title="Noch keine Titel in dieser Playlist"
                  description="Nutze die Mediathek-Suche unten, um passende Titel hinzuzufügen."
                />
              ) : (
                <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)] overflow-hidden">
                  {activeDetail.entries.map((item, idx) => {
                    const isFav = favoriteTrackIds.has(item.track.id);
                    const isCurrent =
                      player.currentItem?.track.id === item.track.id;
                    const isCurrentPlaying = isCurrent && player.isPlaying;
                    const isDragOver =
                      dragOverIdx === idx && draggedIdx !== idx;
                    return (
                      <li
                        key={item.entry.id}
                        draggable={isOwner}
                        onDragStart={(e) => {
                          if (!isOwner) return;
                          setDraggedIdx(idx);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(idx));
                        }}
                        onDragOver={(e) => {
                          if (!isOwner || draggedIdx === null) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverIdx !== idx) {
                            setDragOverIdx(idx);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverIdx === idx) {
                            setDragOverIdx(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const fromIdx = draggedIdx;
                          setDraggedIdx(null);
                          setDragOverIdx(null);
                          if (!isOwner || fromIdx === null || fromIdx === idx) {
                            return;
                          }
                          void handleMoveEntry(
                            activeDetail.playlist.id,
                            allEntryIds,
                            fromIdx,
                            idx,
                          );
                        }}
                        onDragEnd={() => {
                          setDraggedIdx(null);
                          setDragOverIdx(null);
                        }}
                        className={`relative flex items-center justify-between gap-2 px-3 pl-3.5 py-2.5 transition-colors hover:bg-[var(--sn-bg-interactive)]/65 ${
                          isCurrent ? 'bg-[var(--sn-bg-interactive)]' : ''
                        } ${isDragOver ? 'ring-2 ring-inset ring-[var(--sn-accent)] bg-[var(--sn-accent-soft)]' : ''} ${
                          idx >= 12 ? 'sn-deferred-row' : ''
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--sn-accent)] transition-transform duration-200 origin-center ${
                            isCurrent ? 'scale-y-100' : 'scale-y-0'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            player.playTrackList(
                              playlistTracks,
                              idx,
                              metaByTrackId,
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
                            <span className="sn-tabular sn-text-muted w-6 shrink-0 text-xs">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                          )}
                          <Cover
                            title={item.track.title}
                            src={
                              item.track.coverArtPath
                                ? sonoraApi.getCoverUrl(
                                    item.track.albumId ?? item.track.id,
                                    '128',
                                  )
                                : null
                            }
                            tint={resolveArtworkTintFromString(
                              item.track.title,
                            )}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-sm font-medium ${
                                isCurrent ? 'sn-text-accent font-semibold' : ''
                              }`}
                            >
                              {item.track.title}
                            </p>
                            <p className="sn-text-secondary truncate text-xs">
                              {metaByTrackId[item.track.id]?.artistCredit ??
                                'Sonora Künstler'}{' '}
                              ·{' '}
                              {formatDurationSeconds(
                                Math.round(item.track.durationMs / 1000),
                              )}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1">
                          <IconButton
                            label={
                              isFav
                                ? `${item.track.title} aus Favoriten entfernen`
                                : `${item.track.title} favorisieren`
                            }
                            active={isFav}
                            onClick={() => {
                              onToggleFavoriteTrack(item.track.id);
                            }}
                          >
                            <span
                              key={isFav ? 'fav' : 'nofav'}
                              className={
                                isFav
                                  ? 'sn-heart-pop inline-flex'
                                  : 'inline-flex'
                              }
                            >
                              <HeartIcon filled={isFav} className="w-4 h-4" />
                            </span>
                          </IconButton>

                          <IconButton
                            label={`Optionen für ${item.track.title}`}
                            onClick={() => {
                              setActionTrack(item.track);
                            }}
                          >
                            <MoreHorizontalIcon className="w-4 h-4" />
                          </IconButton>

                          {isOwner ? (
                            <>
                              <IconButton
                                label={`${item.track.title} nach oben schieben`}
                                disabled={idx === 0}
                                onClick={() => {
                                  void handleMoveEntry(
                                    activeDetail.playlist.id,
                                    allEntryIds,
                                    idx,
                                    idx - 1,
                                  );
                                }}
                              >
                                <ChevronUpIcon className="w-4 h-4" />
                              </IconButton>
                              <IconButton
                                label={`${item.track.title} nach unten schieben`}
                                disabled={
                                  idx === activeDetail.entries.length - 1
                                }
                                onClick={() => {
                                  void handleMoveEntry(
                                    activeDetail.playlist.id,
                                    allEntryIds,
                                    idx,
                                    idx + 1,
                                  );
                                }}
                              >
                                <ChevronDownIcon className="w-4 h-4" />
                              </IconButton>
                              <IconButton
                                label={`${item.track.title} aus Playlist entfernen`}
                                onClick={() => {
                                  void handleRemoveEntry(
                                    activeDetail.playlist.id,
                                    item.entry.id,
                                  );
                                }}
                              >
                                <CloseIcon className="w-4 h-4" />
                              </IconButton>
                            </>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {isOwner && allCatalogTracks.length > 0 ? (
                <div className="sn-hairline-t space-y-3 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider">
                      Titel aus Mediathek hinzufügen
                    </h4>
                    <span className="sn-text-muted sn-tabular text-xs">
                      {String(filteredCatalogTracks.length)} Treffer
                    </span>
                  </div>

                  <div className="relative">
                    <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      aria-label="Titel zum Hinzufügen suchen"
                      value={trackSearchQuery}
                      onChange={(e) => {
                        setTrackSearchQuery(e.target.value);
                        setShowPickerLimit(20);
                      }}
                      placeholder="Nach Titel, Künstler oder Album suchen…"
                      className="sn-input w-full pl-9 pr-11 text-xs"
                    />
                    {trackSearchQuery ? (
                      <button
                        type="button"
                        aria-label="Titelsuche leeren"
                        onClick={() => {
                          setTrackSearchQuery('');
                        }}
                        className="sn-text-muted absolute right-0 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl hover:bg-[var(--sn-bg-interactive)] cursor-pointer"
                      >
                        <CloseIcon className="w-4 h-4" />
                      </button>
                    ) : null}
                  </div>

                  {filteredCatalogTracks.length === 0 ? (
                    <p className="sn-text-secondary py-3 text-center text-xs">
                      Keine passenden Titel in der Mediathek gefunden.
                    </p>
                  ) : (
                    <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                      {filteredCatalogTracks
                        .slice(0, showPickerLimit)
                        .map((track) => {
                          const meta = metaByTrackId[track.id];
                          const isBusy = addingTrackId === track.id;
                          return (
                            <div
                              key={track.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] px-3 py-2"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <Cover
                                  title={track.title}
                                  src={
                                    track.coverArtPath
                                      ? sonoraApi.getCoverUrl(track.id, '128')
                                      : null
                                  }
                                  tint={resolveArtworkTintFromString(
                                    track.title,
                                  )}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-semibold">
                                    {track.title}
                                  </p>
                                  <p className="sn-text-muted truncate text-[11px]">
                                    {meta?.artistCredit ?? 'Sonora Künstler'} ·{' '}
                                    {formatDurationSeconds(
                                      Math.round(track.durationMs / 1000),
                                    )}
                                  </p>
                                </div>
                              </div>
                              <Button
                                variant="secondary"
                                disabled={isBusy}
                                onClick={() => {
                                  void handleAddTrackToSelected(
                                    activeDetail.playlist.id,
                                    track.id,
                                  );
                                }}
                              >
                                <PlusIcon className="w-3.5 h-3.5" />
                                <span>
                                  {isBusy ? 'Füge hinzu…' : 'Hinzufügen'}
                                </span>
                              </Button>
                            </div>
                          );
                        })}

                      {filteredCatalogTracks.length > showPickerLimit ? (
                        <div className="pt-1 text-center">
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setShowPickerLimit((prev) => prev + 25);
                            }}
                          >
                            Weitere Titel anzeigen (
                            {String(
                              filteredCatalogTracks.length - showPickerLimit,
                            )}{' '}
                            übrig)
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </TabPanelTransition>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Playlist wirklich löschen?"
        description={
          deleteTarget
            ? `Die Playlist „${deleteTarget.name}“ und ihre Sortierung werden unwiderruflich entfernt. Deine Audiodateien bleiben unangetastet.`
            : ''
        }
        confirmLabel="Playlist löschen"
        cancelLabel="Behalten"
        variant="danger"
        busy={isDeleting}
        onCancel={() => {
          setDeleteTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmDeletePlaylist();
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
          void onAddTrackToAnyPlaylist(playlistId, trackId);
        }}
        onSelectAlbum={onSelectAlbum}
        onSelectArtist={onSelectArtist}
      />
    </div>
  );
}
