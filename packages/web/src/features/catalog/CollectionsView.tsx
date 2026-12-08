import type { Collection, CollectionEntityType, Track } from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { type FormEvent, useMemo, useState } from 'react';
import {
  type PublicUserDto,
  type SonoraApiClient,
  sonoraApi,
} from '../../client.js';
import {
  TabPanelTransition,
  TiltCoverCard,
} from '../../components/MotionPrimitives.js';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronUpIcon,
  CloseIcon,
  EditIcon,
  FolderIcon,
  PlayIcon,
  PlusIcon,
  QueueListIcon,
  ShuffleIcon,
  TrashIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  ConfirmDialog,
  Cover,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  List,
  SectionHeader,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { localizeCatalogLabel } from '../../utils/i18n.js';
import type { CatalogSharedProps } from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

function shuffleTracks<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    const swap = copy[j];
    if (tmp !== undefined && swap !== undefined) {
      copy[i] = swap;
      copy[j] = tmp;
    }
  }
  return copy;
}

export interface CollectionsViewProps extends Partial<CatalogSharedProps> {
  api?: SonoraApiClient | undefined;
  currentUser?: PublicUserDto | null | undefined;
  selectedCollectionId?: string | null | undefined;
  onSelectCollection?: ((collectionId: string) => void) | undefined;
  onClearSelectedCollection?: (() => void) | undefined;
}

function CollectionCollage({
  title,
  coverUrls,
  className = 'w-full aspect-square rounded-2xl',
}: {
  title: string;
  coverUrls: ReadonlyArray<string | null>;
  className?: string;
}) {
  const tint = resolveArtworkTintFromString(title);
  const validUrls = coverUrls.filter((u): u is string => Boolean(u));

  if (validUrls.length >= 2) {
    const slots = [
      validUrls[0] ?? null,
      validUrls[1] ?? validUrls[0] ?? null,
      validUrls[2] ?? validUrls[0] ?? null,
      validUrls[3] ?? validUrls[1] ?? validUrls[0] ?? null,
    ];
    return (
      <div
        className={`grid grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden bg-studio-elevated border border-[var(--sn-border-subtle)] ${className}`}
      >
        {slots.map((url, idx) => (
          <Cover
            key={idx}
            title={`${title} ${String(idx + 1)}`}
            src={url}
            tint={tint}
            size="fill"
            className="rounded-none border-0 ring-0"
          />
        ))}
      </div>
    );
  }

  return (
    <div className={`overflow-hidden ${className}`}>
      <Cover
        title={title}
        subtitle="Sammlung"
        src={validUrls[0] ?? null}
        tint={tint}
        size="fill"
        className="rounded-none"
      />
    </div>
  );
}

export function CollectionsView(props: CollectionsViewProps) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const prefersReducedMotion = useReducedMotion();
  const resolvedIsAdmin =
    props.isAdmin ?? props.currentUser?.roleName === 'admin';

  const { albums, artists, tracks, artistById, metaByTrackId } =
    useCatalogLookup(props.libraryId);

  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    null,
  );
  const activeCollectionId =
    props.selectedCollectionId !== undefined
      ? props.selectedCollectionId
      : internalSelectedId;

  const selectCollection = (id: string | null) => {
    setInternalSelectedId(id);
    if (id) {
      props.onSelectCollection?.(id);
    } else {
      props.onClearSelectedCollection?.();
    }
  };

  // Create collection state
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newIsPublic, setNewIsPublic] = useState(true);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Edit collection state
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editIsPublic, setEditIsPublic] = useState(true);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  // Delete collection state
  const [collectionToDelete, setCollectionToDelete] =
    useState<Collection | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Add item picker state
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [addEntityType, setAddEntityType] =
    useState<CollectionEntityType>('album');
  const [addSearchQuery, setAddSearchQuery] = useState('');
  const [isAddingItem, setIsAddingItem] = useState(false);

  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: () => sonoraApi.listCollections(),
  });

  const detailQuery = useQuery({
    queryKey: ['collections', 'detail', activeCollectionId],
    queryFn: () =>
      activeCollectionId
        ? sonoraApi.getCollection(activeCollectionId)
        : Promise.resolve(null),
    enabled: Boolean(activeCollectionId),
  });

  const fallbackCollageUrls = useMemo(
    () =>
      albums
        .filter((a) => Boolean(a.coverArtPath))
        .slice(0, 4)
        .map((a) => sonoraApi.getCoverUrl(a.id, '256')),
    [albums],
  );

  async function handleCreateCollection(e: FormEvent) {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) {
      pushToast('Bitte gib einen Namen für die Sammlung ein', 'danger');
      return;
    }
    setIsSubmittingCreate(true);
    try {
      const res = await sonoraApi.createCollection({
        name: cleanName,
        description: newDescription.trim() || null,
        isPublic: newIsPublic,
      });
      await queryClient.invalidateQueries({ queryKey: ['collections'] });
      await queryClient.invalidateQueries({
        queryKey: ['catalog', 'discover'],
      });
      setNewName('');
      setNewDescription('');
      setIsCreating(false);
      selectCollection(res.collection.id);
      pushToast(`Sammlung „${res.collection.name}“ erstellt`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sammlung konnte nicht erstellt werden',
        'danger',
      );
    } finally {
      setIsSubmittingCreate(false);
    }
  }

  async function handleUpdateCollection(e: FormEvent) {
    e.preventDefault();
    if (!activeCollectionId) return;
    const cleanName = editName.trim();
    if (!cleanName) {
      pushToast('Sammlungsname darf nicht leer sein', 'danger');
      return;
    }
    setIsSubmittingEdit(true);
    try {
      const res = await sonoraApi.updateCollection(activeCollectionId, {
        name: cleanName,
        description: editDescription.trim() || null,
        isPublic: editIsPublic,
      });
      await queryClient.invalidateQueries({ queryKey: ['collections'] });
      setIsEditing(false);
      pushToast(`Sammlung „${res.collection.name}“ aktualisiert`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sammlung konnte nicht aktualisiert werden',
        'danger',
      );
    } finally {
      setIsSubmittingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!collectionToDelete) return;
    setIsDeleting(true);
    try {
      await sonoraApi.deleteCollection(collectionToDelete.id);
      await queryClient.invalidateQueries({ queryKey: ['collections'] });
      await queryClient.invalidateQueries({
        queryKey: ['catalog', 'discover'],
      });
      pushToast(`Sammlung „${collectionToDelete.name}“ gelöscht`, 'info');
      if (activeCollectionId === collectionToDelete.id) {
        selectCollection(null);
      }
      setCollectionToDelete(null);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sammlung konnte nicht gelöscht werden',
        'danger',
      );
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleAddEntity(
    entityType: CollectionEntityType,
    entityId: string,
    label: string,
  ) {
    if (!activeCollectionId) return;
    setIsAddingItem(true);
    try {
      await sonoraApi.addCollectionItem(activeCollectionId, {
        entityType,
        entityId,
      });
      await queryClient.invalidateQueries({
        queryKey: ['collections', 'detail', activeCollectionId],
      });
      await queryClient.invalidateQueries({ queryKey: ['collections'] });
      pushToast(`„${label}“ zur Sammlung hinzugefügt`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Eintrag konnte nicht hinzugefügt werden',
        'danger',
      );
    } finally {
      setIsAddingItem(false);
    }
  }

  async function handleMoveItem(fromIdx: number, toIdx: number) {
    const detail = detailQuery.data;
    if (!detail || !activeCollectionId) return;
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= detail.items.length ||
      toIdx >= detail.items.length
    ) {
      return;
    }
    const nextItems = [...detail.items];
    const moved = nextItems[fromIdx];
    if (!moved) return;
    nextItems.splice(fromIdx, 1);
    nextItems.splice(toIdx, 0, moved);
    try {
      await sonoraApi.reorderCollectionItems(activeCollectionId, {
        itemIds: nextItems.map((entry) => entry.item.id),
      });
      await queryClient.invalidateQueries({
        queryKey: ['collections', 'detail', activeCollectionId],
      });
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Reihenfolge konnte nicht gespeichert werden',
        'danger',
      );
    }
  }

  async function handleRemoveItem(itemId: string) {
    if (!activeCollectionId) return;
    try {
      await sonoraApi.removeCollectionItem(activeCollectionId, itemId);
      await queryClient.invalidateQueries({
        queryKey: ['collections', 'detail', activeCollectionId],
      });
      await queryClient.invalidateQueries({ queryKey: ['collections'] });
      pushToast('Eintrag aus Sammlung entfernt', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Eintrag konnte nicht entfernt werden',
        'danger',
      );
    }
  }

  const activeView = (() => {
    if (activeCollectionId && detailQuery.isLoading) {
      return (
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => {
              selectCollection(null);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            <span>Sammlungen</span>
          </button>
          <div className="flex flex-col sm:flex-row gap-6">
            <Skeleton className="w-48 h-48 sm:w-56 sm:h-56 rounded-2xl shrink-0" />
            <div className="flex-1 space-y-3">
              <Skeleton variant="title" />
              <Skeleton variant="line" count={2} />
            </div>
          </div>
          <Skeleton variant="row" count={5} />
        </div>
      );
    }

    if (activeCollectionId && detailQuery.isError) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              selectCollection(null);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" />
            <span>Sammlungen</span>
          </button>
          <ErrorState
            title="Sammlung konnte nicht geladen werden"
            message={
              detailQuery.error instanceof Error
                ? detailQuery.error.message
                : undefined
            }
            onRetry={() => {
              void detailQuery.refetch();
            }}
          />
        </div>
      );
    }

    if (activeCollectionId && detailQuery.data) {
      const { collection, items } = detailQuery.data;
      const tint = resolveArtworkTintFromString(collection.name);

      const detailCoverUrls = items
        .map((entry) => {
          if (entry.album?.coverArtPath) {
            return sonoraApi.getCoverUrl(entry.album.id, '256');
          }
          if (entry.track?.coverArtPath) {
            return sonoraApi.getCoverUrl(
              entry.track.albumId ?? entry.track.id,
              '256',
            );
          }
          if (entry.artist) {
            return sonoraApi.getCoverUrl(entry.artist.id, '256');
          }
          return null;
        })
        .filter((u): u is string => Boolean(u))
        .slice(0, 4);

      // Collect playable tracks across collection items (direct tracks + tracks belonging to collection albums/artists)
      const playableTracks: Track[] = [];
      const seenTrackIds = new Set<string>();
      for (const entry of items) {
        if (entry.track && !seenTrackIds.has(entry.track.id)) {
          seenTrackIds.add(entry.track.id);
          playableTracks.push(entry.track);
        } else if (entry.album) {
          const albumTracks = tracks.filter(
            (t) => t.albumId === entry.album?.id,
          );
          for (const t of albumTracks) {
            if (!seenTrackIds.has(t.id)) {
              seenTrackIds.add(t.id);
              playableTracks.push(t);
            }
          }
        } else if (entry.artist) {
          const artistTracks = tracks.filter(
            (t) => t.primaryArtistId === entry.artist?.id,
          );
          for (const t of artistTracks) {
            if (!seenTrackIds.has(t.id)) {
              seenTrackIds.add(t.id);
              playableTracks.push(t);
            }
          }
        }
      }

      const qLower = addSearchQuery.trim().toLowerCase();
      const candidateAlbums = albums
        .filter((a) => !qLower || a.title.toLowerCase().includes(qLower))
        .slice(0, 12);
      const candidateArtists = artists
        .filter((a) => !qLower || a.name.toLowerCase().includes(qLower))
        .slice(0, 12);
      const candidateTracks = tracks
        .filter((t) => !qLower || t.title.toLowerCase().includes(qLower))
        .slice(0, 12);

      const albumEntries = items.filter((e) => Boolean(e.album));
      const artistEntries = items.filter((e) => Boolean(e.artist));
      const trackEntries = items.filter((e) => Boolean(e.track));

      return (
        <div className="space-y-8">
          <div>
            <button
              type="button"
              onClick={() => {
                selectCollection(null);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-brand hover:underline cursor-pointer"
            >
              <ChevronLeftIcon className="w-4 h-4" />
              <span>Sammlungen</span>
            </button>
          </div>

          {/* Editorial Collection Detail Hero */}
          <section
            className="sn-hero p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-end gap-6 sm:gap-8"
            data-art-tint={tint}
          >
            <TiltCoverCard className="w-44 h-44 sm:w-56 sm:h-56 rounded-2xl shadow-2xl shrink-0">
              <CollectionCollage
                title={collection.name}
                coverUrls={detailCoverUrls}
                className="w-full h-full rounded-2xl"
              />
            </TiltCoverCard>

            <div className="space-y-3 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="sn-chip sn-chip--accent sn-tabular">
                  {String(items.length)} Einträge
                </span>
                {collection.isPublic ? (
                  <span className="sn-chip">Öffentlich</span>
                ) : (
                  <span className="sn-chip">Privat</span>
                )}
              </div>

              <h1 className="sn-text-primary text-2xl sm:text-4xl font-bold tracking-tight">
                {collection.name}
              </h1>

              {collection.description ? (
                <p className="sn-text-secondary text-sm max-w-2xl leading-relaxed">
                  {collection.description}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <Button
                  variant="primary"
                  disabled={playableTracks.length === 0}
                  onClick={() => {
                    player.playTrackList(playableTracks, 0, metaByTrackId);
                  }}
                >
                  <PlayIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>Abspielen</span>
                </Button>

                <Button
                  variant="secondary"
                  disabled={playableTracks.length === 0}
                  onClick={() => {
                    player.playTrackList(
                      shuffleTracks(playableTracks),
                      0,
                      metaByTrackId,
                    );
                  }}
                >
                  <ShuffleIcon className="w-4 h-4 shrink-0" />
                  <span>Zufall</span>
                </Button>

                <Button
                  variant="secondary"
                  disabled={playableTracks.length === 0}
                  onClick={() => {
                    player.enqueueMany(playableTracks, metaByTrackId);
                  }}
                >
                  <QueueListIcon className="w-4 h-4 shrink-0" />
                  <span>Einreihen</span>
                </Button>

                <Button
                  variant="secondary"
                  onClick={() => {
                    setAddItemOpen((prev) => !prev);
                  }}
                >
                  <PlusIcon className="w-4 h-4 shrink-0" />
                  <span>Eintrag hinzufügen</span>
                </Button>

                <Button
                  variant="secondary"
                  onClick={() => {
                    setEditName(collection.name);
                    setEditDescription(collection.description ?? '');
                    setEditIsPublic(collection.isPublic);
                    setIsEditing((prev) => !prev);
                  }}
                >
                  <EditIcon className="w-4 h-4 shrink-0" />
                  <span>Bearbeiten</span>
                </Button>

                <Button
                  variant="ghost"
                  onClick={() => {
                    setCollectionToDelete(collection);
                  }}
                >
                  <TrashIcon className="w-4 h-4 shrink-0" />
                  <span>Löschen</span>
                </Button>
              </div>
            </div>
          </section>

          {/* Edit Collection Panel */}
          <AnimatePresence initial={false}>
            {isEditing ? (
              <motion.form
                key="collection-edit-form"
                onSubmit={handleUpdateCollection}
                initial={
                  prefersReducedMotion
                    ? false
                    : { opacity: 0, y: -8, height: 0 }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, y: 0, height: 'auto' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -8, height: 0 }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                }
                className="sn-surface overflow-hidden p-5 space-y-4"
              >
                <h2 className="sn-headline">Sammlung bearbeiten</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Name der Sammlung"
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
                </div>
                <label className="inline-flex items-center gap-2 text-xs sn-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editIsPublic}
                    onChange={(e) => {
                      setEditIsPublic(e.target.checked);
                    }}
                    className="h-4 w-4 accent-[var(--sn-accent)]"
                  />
                  <span>Für alle Benutzer auf diesem Server sichtbar</span>
                </label>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setIsEditing(false);
                    }}
                  >
                    Abbrechen
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={isSubmittingEdit}
                  >
                    {isSubmittingEdit ? 'Speichere…' : 'Speichern'}
                  </Button>
                </div>
              </motion.form>
            ) : null}
          </AnimatePresence>

          {/* Add Item Picker */}
          <AnimatePresence initial={false}>
            {addItemOpen ? (
              <motion.section
                key="collection-add-item"
                initial={
                  prefersReducedMotion
                    ? false
                    : { opacity: 0, y: -8, height: 0 }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, y: 0, height: 'auto' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -8, height: 0 }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                }
                className="sn-surface overflow-hidden p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="sn-headline">
                    Alben, Künstler oder Titel hinzufügen
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'album', label: 'Alben' },
                        { id: 'artist', label: 'Künstler' },
                        { id: 'track', label: 'Titel' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={addEntityType === tab.id}
                        onClick={() => {
                          setAddEntityType(tab.id);
                        }}
                        className={`sn-filter-pill ${
                          addEntityType === tab.id
                            ? 'sn-filter-pill--active'
                            : ''
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <Input
                  label="Katalog filtern"
                  type="search"
                  placeholder="Suchbegriff eingeben…"
                  value={addSearchQuery}
                  onChange={(e) => {
                    setAddSearchQuery(e.target.value);
                  }}
                />

                <ul className="max-h-60 divide-y divide-[var(--sn-border-subtle)] overflow-y-auto rounded-xl border border-[var(--sn-border-subtle)]">
                  {addEntityType === 'album'
                    ? candidateAlbums.map((al) => (
                        <li
                          key={al.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold sn-text-primary truncate">
                              {localizeCatalogLabel(al.title)}
                            </p>
                            <p className="text-xs sn-text-muted truncate">
                              {al.albumArtistId
                                ? (artistById.get(al.albumArtistId)?.name ??
                                  'Album')
                                : 'Album'}
                            </p>
                          </div>
                          <Button
                            variant="secondary"
                            disabled={isAddingItem}
                            onClick={() => {
                              void handleAddEntity('album', al.id, al.title);
                            }}
                          >
                            <PlusIcon className="w-3.5 h-3.5" />
                            <span>Hinzufügen</span>
                          </Button>
                        </li>
                      ))
                    : addEntityType === 'artist'
                      ? candidateArtists.map((ar) => (
                          <li
                            key={ar.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                          >
                            <p className="text-sm font-semibold sn-text-primary truncate">
                              {localizeCatalogLabel(ar.name)}
                            </p>
                            <Button
                              variant="secondary"
                              disabled={isAddingItem}
                              onClick={() => {
                                void handleAddEntity('artist', ar.id, ar.name);
                              }}
                            >
                              <PlusIcon className="w-3.5 h-3.5" />
                              <span>Hinzufügen</span>
                            </Button>
                          </li>
                        ))
                      : candidateTracks.map((tr) => (
                          <li
                            key={tr.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold sn-text-primary truncate">
                                {tr.title}
                              </p>
                              <p className="text-xs sn-text-muted truncate">
                                {metaByTrackId[tr.id]?.artistCredit ??
                                  'Sonora Künstler'}
                              </p>
                            </div>
                            <Button
                              variant="secondary"
                              disabled={isAddingItem}
                              onClick={() => {
                                void handleAddEntity('track', tr.id, tr.title);
                              }}
                            >
                              <PlusIcon className="w-3.5 h-3.5" />
                              <span>Hinzufügen</span>
                            </Button>
                          </li>
                        ))}
                </ul>
              </motion.section>
            ) : null}
          </AnimatePresence>

          {items.length === 0 ? (
            <EmptyState
              title="Diese Sammlung ist noch leer"
              description="Füge Alben, Künstler oder einzelne Titel hinzu, um deine kuratierte Sammlung zusammenzustellen."
              action={{
                label: 'Eintrag hinzufügen',
                onClick: () => {
                  setAddItemOpen(true);
                },
              }}
            />
          ) : (
            <div className="space-y-8">
              {/* Ordered Albums in Collection */}
              {albumEntries.length > 0 ? (
                <section className="space-y-4">
                  <SectionHeader
                    title={`Alben (${String(albumEntries.length)})`}
                  />
                  <div className="sn-grid-cards">
                    {albumEntries.map((entry) => {
                      const al = entry.album;
                      if (!al) return null;
                      const idxInItems = items.findIndex(
                        (i) => i.item.id === entry.item.id,
                      );
                      const albumArtist = al.albumArtistId
                        ? artistById.get(al.albumArtistId)?.name
                        : undefined;
                      return (
                        <div
                          key={entry.item.id}
                          className="sn-card-interactive sn-cover-card group"
                        >
                          <TiltCoverCard className="sn-cover-frame w-full">
                            <button
                              type="button"
                              onClick={() => {
                                props.onSelectAlbum?.(al.id);
                              }}
                              className="block w-full h-full text-left cursor-pointer"
                            >
                              <Cover
                                title={localizeCatalogLabel(al.title)}
                                subtitle={albumArtist}
                                src={
                                  al.coverArtPath
                                    ? sonoraApi.getCoverUrl(al.id, '256')
                                    : null
                                }
                                tint={resolveArtworkTintFromString(al.title)}
                                size="fill"
                                className="rounded-none"
                              />
                            </button>
                          </TiltCoverCard>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="sn-text-primary text-sm font-medium truncate">
                                {localizeCatalogLabel(al.title)}
                              </p>
                              <p className="sn-text-muted text-xs truncate">
                                {albumArtist ?? 'Album'}
                              </p>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <IconButton
                                label="Nach oben verschieben"
                                disabled={idxInItems <= 0}
                                onClick={() => {
                                  void handleMoveItem(
                                    idxInItems,
                                    idxInItems - 1,
                                  );
                                }}
                              >
                                <ChevronUpIcon className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton
                                label="Nach unten verschieben"
                                disabled={idxInItems >= items.length - 1}
                                onClick={() => {
                                  void handleMoveItem(
                                    idxInItems,
                                    idxInItems + 1,
                                  );
                                }}
                              >
                                <ChevronDownIcon className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton
                                label={`${al.title} aus Sammlung entfernen`}
                                onClick={() => {
                                  void handleRemoveItem(entry.item.id);
                                }}
                              >
                                <CloseIcon className="w-3.5 h-3.5" />
                              </IconButton>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* Ordered Artists in Collection */}
              {artistEntries.length > 0 ? (
                <section className="space-y-4">
                  <SectionHeader
                    title={`Künstler (${String(artistEntries.length)})`}
                  />
                  <div className="sn-grid-tiles gap-5">
                    {artistEntries.map((entry) => {
                      const ar = entry.artist;
                      if (!ar) return null;
                      return (
                        <div
                          key={entry.item.id}
                          className="sn-surface sn-card-lift hover:border-[var(--sn-border-strong)] p-4 flex items-center justify-between gap-3 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              props.onSelectArtist?.(ar.id);
                            }}
                            className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                          >
                            <Cover
                              title={localizeCatalogLabel(ar.name)}
                              src={sonoraApi.getCoverUrl(ar.id, '256')}
                              tint={resolveArtworkTintFromString(ar.name)}
                              size="sm"
                              className="rounded-full"
                            />
                            <span className="sn-text-primary text-sm font-semibold truncate">
                              {localizeCatalogLabel(ar.name)}
                            </span>
                          </button>
                          <IconButton
                            label={`${ar.name} aus Sammlung entfernen`}
                            onClick={() => {
                              void handleRemoveItem(entry.item.id);
                            }}
                          >
                            <CloseIcon className="w-3.5 h-3.5" />
                          </IconButton>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* Ordered Tracks in Collection */}
              {trackEntries.length > 0 ? (
                <section className="space-y-3">
                  <SectionHeader
                    title={`Titel (${String(trackEntries.length)})`}
                  />
                  <List ariaLabel={`Titel in ${collection.name}`}>
                    {trackEntries.map((entry, idx) => {
                      const tr = entry.track;
                      if (!tr) return null;
                      const meta = metaByTrackId[tr.id];
                      const idxInItems = items.findIndex(
                        (i) => i.item.id === entry.item.id,
                      );
                      return (
                        <TrackRow
                          key={entry.item.id}
                          index={idx + 1}
                          title={tr.title}
                          artist={meta?.artistCredit ?? 'Sonora Künstler'}
                          album={meta?.albumTitle}
                          coverSrc={
                            tr.coverArtPath
                              ? sonoraApi.getCoverUrl(
                                  tr.albumId ?? tr.id,
                                  '128',
                                )
                              : null
                          }
                          durationSeconds={Math.max(
                            1,
                            Math.round(tr.durationMs / 1000),
                          )}
                          isPlaying={player.currentItem?.track.id === tr.id}
                          isFavorite={Boolean(
                            props.favoriteTrackIds?.has(tr.id),
                          )}
                          onPlay={() => {
                            const directTracks = trackEntries
                              .map((e) => e.track)
                              .filter((t): t is Track => Boolean(t));
                            player.playTrackList(
                              directTracks,
                              idx,
                              metaByTrackId,
                            );
                          }}
                          onToggleFavorite={
                            props.onToggleFavorite
                              ? () => {
                                  props.onToggleFavorite?.('track', tr.id);
                                }
                              : undefined
                          }
                          onAddToQueue={() => {
                            player.enqueue(tr, meta);
                          }}
                          onPlayNext={() => {
                            player.playNext(tr, meta);
                          }}
                          onOpenMenu={() => {
                            setActionTrack(tr);
                          }}
                          trailingSlot={
                            <div className="flex items-center gap-0.5">
                              <IconButton
                                label="Nach oben verschieben"
                                disabled={idxInItems <= 0}
                                onClick={() => {
                                  void handleMoveItem(
                                    idxInItems,
                                    idxInItems - 1,
                                  );
                                }}
                              >
                                <ChevronUpIcon className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton
                                label="Nach unten verschieben"
                                disabled={idxInItems >= items.length - 1}
                                onClick={() => {
                                  void handleMoveItem(
                                    idxInItems,
                                    idxInItems + 1,
                                  );
                                }}
                              >
                                <ChevronDownIcon className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton
                                label={`${tr.title} aus Sammlung entfernen`}
                                onClick={() => {
                                  void handleRemoveItem(entry.item.id);
                                }}
                              >
                                <CloseIcon className="w-3.5 h-3.5" />
                              </IconButton>
                            </div>
                          }
                        />
                      );
                    })}
                  </List>
                </section>
              ) : null}
            </div>
          )}

          <TrackActionSheet
            track={actionTrack}
            artistCredit={
              actionTrack
                ? metaByTrackId[actionTrack.id]?.artistCredit
                : undefined
            }
            albumTitle={
              actionTrack
                ? metaByTrackId[actionTrack.id]?.albumTitle
                : undefined
            }
            playlists={props.playlists ?? []}
            isFavorite={
              actionTrack
                ? Boolean(props.favoriteTrackIds?.has(actionTrack.id))
                : false
            }
            isAdmin={resolvedIsAdmin}
            metaByTrackId={metaByTrackId}
            onClose={() => {
              setActionTrack(null);
            }}
            onToggleFavorite={(trackId) => {
              props.onToggleFavorite?.('track', trackId);
            }}
            onAddTrackToPlaylist={(plId, trId) => {
              props.onAddTrackToPlaylist?.(plId, trId);
            }}
            onSelectAlbum={props.onSelectAlbum}
            onSelectArtist={props.onSelectArtist}
          />

          <ConfirmDialog
            open={Boolean(collectionToDelete)}
            title="Sammlung wirklich löschen?"
            description={
              collectionToDelete
                ? `Die Sammlung „${collectionToDelete.name}“ wird entfernt. Deine Alben und Titel in der Mediathek bleiben vollständig erhalten.`
                : ''
            }
            confirmLabel="Sammlung löschen"
            variant="danger"
            busy={isDeleting}
            onConfirm={() => {
              void handleConfirmDelete();
            }}
            onCancel={() => {
              setCollectionToDelete(null);
            }}
          />
        </div>
      );
    }

    const collections = collectionsQuery.data?.collections ?? [];

    return (
      <div className="space-y-6">
        <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="sn-title-lg">Sammlungen</h1>
            <p className="sn-text-muted sn-tabular text-xs mt-0.5">
              {String(collections.length)} kuratierte Sammlungen
            </p>
          </div>
          <Button
            variant="primary"
            onClick={() => {
              setIsCreating((prev) => !prev);
            }}
          >
            <PlusIcon className="w-4 h-4 shrink-0" />
            <span>Neue Sammlung</span>
          </Button>
        </div>

        <AnimatePresence initial={false}>
          {isCreating ? (
            <motion.form
              key="collection-create-form"
              onSubmit={handleCreateCollection}
              initial={
                prefersReducedMotion ? false : { opacity: 0, y: -8, height: 0 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, y: 0, height: 'auto' }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: -8, height: 0 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
              }
              className="sn-surface overflow-hidden p-5 space-y-4"
            >
              <h2 className="sn-headline">Neue Sammlung anlegen</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Name der Sammlung"
                  placeholder="z. B. Nachtfahrten & Ambient Klassiker"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                  }}
                />
                <Input
                  label="Beschreibung (optional)"
                  placeholder="Kurze redaktionelle Beschreibung…"
                  value={newDescription}
                  onChange={(e) => {
                    setNewDescription(e.target.value);
                  }}
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs sn-text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsPublic}
                  onChange={(e) => {
                    setNewIsPublic(e.target.checked);
                  }}
                  className="h-4 w-4 accent-[var(--sn-accent)]"
                />
                <span>Für alle Benutzer auf diesem Server sichtbar</span>
              </label>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setIsCreating(false);
                  }}
                >
                  Abbrechen
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={isSubmittingCreate}
                >
                  {isSubmittingCreate ? 'Erstelle…' : 'Sammlung erstellen'}
                </Button>
              </div>
            </motion.form>
          ) : null}
        </AnimatePresence>

        {collectionsQuery.isError ? (
          <ErrorState
            title="Sammlungen konnten nicht geladen werden"
            message={
              collectionsQuery.error instanceof Error
                ? collectionsQuery.error.message
                : undefined
            }
            onRetry={() => {
              void collectionsQuery.refetch();
            }}
          />
        ) : collectionsQuery.isLoading ? (
          <div className="sn-grid-cards">
            <Skeleton className="aspect-square w-full rounded-2xl" />
            <Skeleton className="aspect-square w-full rounded-2xl" />
            <Skeleton className="aspect-square w-full rounded-2xl" />
            <Skeleton className="aspect-square w-full rounded-2xl" />
          </div>
        ) : collections.length === 0 ? (
          <EmptyState
            title="Noch keine Sammlungen erstellt"
            description="Bündle Alben, Künstler und Titel thematisch zu eigenen redaktionellen Sammlungen."
            action={{
              label: 'Erste Sammlung anlegen',
              onClick: () => {
                setIsCreating(true);
              },
            }}
          />
        ) : (
          <div className="sn-grid-cards">
            {collections.map((col, idx) => (
              <div
                key={col.id}
                style={{ animationDelay: `${String(Math.min(idx, 8) * 30)}ms` }}
                className={`sn-card-enter sn-card-interactive sn-cover-card group ${
                  idx >= 8 ? 'sn-deferred-card' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    selectCollection(col.id);
                  }}
                  className="block w-full text-left cursor-pointer space-y-2.5"
                >
                  <TiltCoverCard className="sn-cover-frame w-full">
                    <CollectionCollage
                      title={col.name}
                      coverUrls={fallbackCollageUrls}
                      className="w-full h-full rounded-none transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                  </TiltCoverCard>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <FolderIcon className="w-3.5 h-3.5 text-brand shrink-0" />
                      <h2 className="sn-text-primary truncate text-[14px] font-semibold leading-snug">
                        {col.name}
                      </h2>
                    </div>
                    <p className="sn-text-muted truncate text-[12px] sn-tabular">
                      {col.itemCount !== undefined
                        ? `${String(col.itemCount)} Einträge`
                        : 'Sammlung'}
                      {col.description ? ` · ${col.description}` : ''}
                    </p>
                  </div>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  })();

  return (
    <TabPanelTransition activeKey={activeCollectionId ?? 'grid'}>
      {activeView}
    </TabPanelTransition>
  );
}
