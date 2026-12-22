import type { PlaylistDetailResponse } from '@sonora/core';
import { useQueryClient } from '@tanstack/react-query';
import {
  AnimatePresence,
  motion,
  Reorder,
  useDragControls,
} from 'motion/react';
import { useRef, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  Cover,
  Input,
  Switch,
  useToast,
} from '../../design-system/components.js';
import { GripIcon } from '../../studio/icons.js';
import { SPRING } from '../../studio/motion.js';
import { triggerHapticFeedback } from '../../utils/gestures.js';
import {
  moveItem,
  trackCoverUrl,
  type TrackMetaMap,
} from './playlist-helpers.js';

type DetailEntry = PlaylistDetailResponse['entries'][number];

/** Zeile im Bearbeiten-Modus: links entfernen, rechts am Griff verschieben. */
function EditRow({
  row,
  artist,
  onRemove,
  onMove,
  onDragEnd,
}: {
  row: DetailEntry;
  artist: string;
  onRemove: () => void;
  onMove: (delta: -1 | 1) => void;
  onDragEnd: () => void;
}) {
  const controls = useDragControls();
  const { track } = row;
  return (
    <Reorder.Item
      value={row}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      exit={{ opacity: 0, x: -60, transition: { duration: 0.18 } }}
      whileDrag={{
        scale: 1.02,
        zIndex: 5,
        backgroundColor: 'var(--st-raised)',
        boxShadow: '0 18px 40px -12px rgba(0,0,0,0.5)',
      }}
      transition={SPRING.snappy}
      className="relative flex min-h-[60px] items-center gap-1 rounded-xl"
    >
      <motion.button
        type="button"
        onClick={onRemove}
        aria-label={`${track.title} entfernen`}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        whileTap={{ scale: 0.8 }}
        transition={SPRING.bouncy}
        className="st-focus flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full"
      >
        <span
          aria-hidden="true"
          className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--sn-danger)]"
        >
          <span className="h-[2.5px] w-2.5 rounded-full bg-white" />
        </span>
      </motion.button>
      <Cover
        title={track.title}
        subtitle={artist}
        src={trackCoverUrl(track, '128')}
        size="sm"
        className="h-11 w-11 rounded-lg"
      />
      <span className="ml-2 min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium">
          {track.title}
        </span>
        <span className="block truncate text-[13px] text-[var(--st-text-2)]">
          {artist}
        </span>
      </span>
      <button
        type="button"
        aria-label={`${track.title} verschieben. Pfeiltasten hoch und runter.`}
        onPointerDown={(event) => {
          controls.start(event);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            onMove(event.key === 'ArrowUp' ? -1 : 1);
          }
        }}
        data-playlist-grip="true"
        className="st-focus flex h-12 w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-[var(--st-text-2)]"
      >
        <GripIcon size={20} />
      </button>
    </Reorder.Item>
  );
}

export function playlistDetailKey(id: string) {
  return ['playlists', 'detail', id] as const;
}

/**
 * Änderungen an der Titelliste. Sie erscheinen sofort und laufen
 * nacheinander zum Server, damit schnelle Folgen sich nicht überholen.
 */
export function usePlaylistEntryActions(playlistId: string) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  function setEntries(update: (entries: DetailEntry[]) => DetailEntry[]) {
    void queryClient.cancelQueries({ queryKey: playlistDetailKey(playlistId) });
    queryClient.setQueryData<PlaylistDetailResponse>(
      playlistDetailKey(playlistId),
      (prev) => (prev ? { ...prev, entries: update(prev.entries) } : prev),
    );
  }

  function enqueue(task: () => Promise<unknown>, message: string) {
    chainRef.current = chainRef.current
      .then(async () => {
        await task();
        await queryClient.invalidateQueries({
          queryKey: ['playlists'],
          exact: true,
        });
      })
      .catch(() => {
        pushToast(message, 'danger');
        void queryClient.invalidateQueries({
          queryKey: playlistDetailKey(playlistId),
        });
      });
    return chainRef.current;
  }

  return {
    reorder(entries: DetailEntry[]) {
      setEntries(() => entries);
      return enqueue(
        () =>
          sonoraApi.reorderPlaylistTracks(
            playlistId,
            entries.map((row) => row.entry.id),
          ),
        'Die Reihenfolge konnte nicht gesichert werden',
      );
    },
    remove(entryId: string) {
      setEntries((prev) => prev.filter((row) => row.entry.id !== entryId));
      return enqueue(
        () => sonoraApi.removePlaylistTrack(playlistId, entryId),
        'Der Titel konnte nicht entfernt werden',
      );
    },
  };
}

/** Bearbeiten-Modus einer eigenen Playlist. Alles wird sofort gesichert. */
export function PlaylistEditor({
  detail,
  meta,
}: {
  detail: PlaylistDetailResponse;
  meta: TrackMetaMap;
}) {
  const { playlist, entries } = detail;
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { reorder, remove } = usePlaylistEntryActions(playlist.id);
  const [name, setName] = useState(playlist.name);
  const [description, setDescription] = useState(playlist.description ?? '');
  const [draft, setDraft] = useState<DetailEntry[] | null>(null);
  const rows = draft ?? entries;

  async function saveMeta(patch: {
    name?: string;
    description?: string | null;
    isPublic?: boolean;
  }) {
    try {
      const res = await sonoraApi.updatePlaylist(playlist.id, patch);
      queryClient.setQueryData<PlaylistDetailResponse>(
        playlistDetailKey(playlist.id),
        (prev) => (prev ? { ...prev, playlist: res.playlist } : prev),
      );
      await queryClient.invalidateQueries({
        queryKey: ['playlists'],
        exact: true,
      });
    } catch {
      pushToast('Die Änderung konnte nicht gesichert werden', 'danger');
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          onBlur={() => {
            const next = name.trim();
            if (!next) setName(playlist.name);
            else if (next !== playlist.name) void saveMeta({ name: next });
          }}
        />
        <Input
          label="Beschreibung"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          onBlur={() => {
            const next = description.trim() || null;
            if (next !== playlist.description) {
              void saveMeta({ description: next });
            }
          }}
        />
      </div>
      <Switch
        checked={playlist.isPublic}
        onChange={(isPublic) => {
          void saveMeta({ isPublic });
        }}
        label="Für alle sichtbar"
        description="Alle mit einem Konto auf diesem Server können sie hören."
      />
      {rows.length > 0 ? (
        <Reorder.Group
          axis="y"
          values={rows}
          onReorder={setDraft}
          aria-label="Titel sortieren"
        >
          <AnimatePresence initial={false}>
            {rows.map((row, index) => (
              <EditRow
                key={row.entry.id}
                row={row}
                artist={
                  meta[row.track.id]?.artistCredit ?? 'Unbekannter Künstler'
                }
                onRemove={() => {
                  void remove(row.entry.id);
                }}
                onMove={(delta) => {
                  const to = index + delta;
                  if (to >= 0 && to < entries.length) {
                    void reorder(moveItem(entries, index, to));
                  }
                }}
                onDragEnd={() => {
                  if (!draft) return;
                  setDraft(null);
                  const changed = draft.some(
                    (item, i) => item.entry.id !== entries[i]?.entry.id,
                  );
                  if (changed) {
                    triggerHapticFeedback(8);
                    void reorder(draft);
                  }
                }}
              />
            ))}
          </AnimatePresence>
        </Reorder.Group>
      ) : null}
    </div>
  );
}
