import { memo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  PlusIcon,
  RepeatIcon,
  ShuffleIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  Cover,
  IconButton,
  useToast,
} from '../../design-system/components.js';
import { formatDurationSeconds } from '../../design-system/theme.js';
import type { QueueItem, QueueState } from '../../player/queue.js';

export interface QueuePanelProps {
  queue: QueueState;
  nextItem: QueueItem | null;
  crossfadeSeconds: number;
  onSelectIndex: (index: number) => void;
  onMoveItem: (fromIndex: number, toIndex: number) => void;
  onRemoveItem: (queueItemId: string) => void;
  onClearQueue: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
}

export const QueuePanel = memo(function QueuePanel({
  queue,
  nextItem,
  crossfadeSeconds,
  onSelectIndex,
  onMoveItem,
  onRemoveItem,
  onClearQueue,
  onToggleShuffle,
  onCycleRepeat,
}: QueuePanelProps) {
  const { pushToast } = useToast();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isSavingPlaylist, setIsSavingPlaylist] = useState(false);

  const upcomingItems =
    queue.currentIndex >= 0 ? queue.items.slice(queue.currentIndex + 1) : [];

  async function handleSaveQueueAsPlaylist() {
    if (queue.items.length === 0 || isSavingPlaylist) return;
    setIsSavingPlaylist(true);
    try {
      const dateLabel = new Date().toLocaleDateString('de-DE');
      const name = `Warteschlange · ${dateLabel}`;
      const { playlist } = await sonoraApi.createPlaylist({
        name,
        isPublic: false,
      });
      const seen = new Set<string>();
      let added = 0;
      for (const item of queue.items) {
        if (seen.has(item.track.id)) continue;
        seen.add(item.track.id);
        await sonoraApi.addPlaylistTrack(playlist.id, item.track.id);
        added += 1;
      }
      pushToast(
        `Playlist „${playlist.name}“ gespeichert (${String(added)} Titel)`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Warteschlange konnte nicht als Playlist gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingPlaylist(false);
    }
  }

  function handleClearUpcoming() {
    for (const item of upcomingItems) {
      onRemoveItem(item.queueItemId);
    }
    pushToast(
      `${String(upcomingItems.length)} kommende Titel aus der Warteschlange entfernt`,
      'info',
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sn-border-subtle)] pb-3.5">
        <div>
          <h3 className="text-base font-bold text-[var(--sn-text-primary)]">
            Als Nächstes
          </h3>
          <p className="text-xs text-[var(--sn-text-muted)] sn-tabular">
            {String(queue.items.length)} Titel in der Warteschlange
            {crossfadeSeconds > 0
              ? ` · ${String(crossfadeSeconds)}s Crossfade`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={queue.shuffle}
            onClick={onToggleShuffle}
            className={`lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
              queue.shuffle
                ? 'bg-brand text-[var(--sn-accent-contrast)]'
                : 'sn-topbar-dock text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            <ShuffleIcon className="w-3.5 h-3.5" />
            <span>Zufall</span>
          </button>
          <button
            type="button"
            aria-pressed={queue.repeat !== 'off'}
            onClick={onCycleRepeat}
            className={`lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
              queue.repeat !== 'off'
                ? 'bg-brand text-[var(--sn-accent-contrast)]'
                : 'sn-topbar-dock text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)]'
            }`}
          >
            <RepeatIcon className="w-3.5 h-3.5" />
            <span>
              {queue.repeat === 'one'
                ? 'Wiederholen: 1'
                : queue.repeat === 'all'
                  ? 'Wiederholen: Alle'
                  : 'Wiederholen'}
            </span>
          </button>
          <Button
            variant="secondary"
            disabled={queue.items.length === 0 || isSavingPlaylist}
            onClick={() => {
              void handleSaveQueueAsPlaylist();
            }}
          >
            <PlusIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{isSavingPlaylist ? 'Speichere…' : 'Als Playlist'}</span>
          </Button>
          {upcomingItems.length > 0 ? (
            <Button variant="ghost" onClick={handleClearUpcoming}>
              Danach leeren
            </Button>
          ) : null}
          <Button
            variant="ghost"
            disabled={queue.items.length === 0}
            onClick={() => {
              setConfirmClearOpen(true);
            }}
          >
            Leeren
          </Button>
        </div>
      </div>

      <ul className="space-y-1.5">
        {queue.items.map((item, idx) => {
          const isActive = idx === queue.currentIndex;
          const isPreloadedNext =
            !isActive && nextItem?.queueItemId === item.queueItemId;
          return (
            <li
              key={item.queueItemId}
              className={`group flex items-center justify-between gap-3 rounded-2xl px-3 py-2 transition ${
                isActive
                  ? 'bg-white/[0.09] border border-[var(--sn-border-strong)]'
                  : isPreloadedNext
                    ? 'bg-brand/10 border border-brand/25'
                    : 'hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectIndex(idx);
                }}
                className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
              >
                <Cover
                  title={item.track.title}
                  subtitle={item.artistCredit ?? 'Künstler'}
                  src={
                    item.track.coverArtPath
                      ? sonoraApi.getCoverUrl(item.track.id, '128')
                      : null
                  }
                  size="sm"
                  className="w-10 h-10 rounded-lg shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <p
                      className={`truncate text-sm font-semibold ${
                        isActive
                          ? 'text-brand'
                          : 'text-[var(--sn-text-primary)]'
                      }`}
                    >
                      {item.track.title}
                    </p>
                    {isPreloadedNext ? (
                      <span className="shrink-0 rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-semibold text-brand">
                        Nächster
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-[var(--sn-text-muted)] truncate">
                    {item.artistCredit ?? 'Künstler'} ·{' '}
                    <span className="sn-tabular">
                      {formatDurationSeconds(
                        Math.round(item.track.durationMs / 1000),
                      )}
                    </span>
                  </p>
                </div>
              </button>

              <div className="sn-hover-reveal flex items-center gap-1 shrink-0 opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                <IconButton
                  label={`${item.track.title} nach oben`}
                  disabled={idx === 0}
                  onClick={() => {
                    onMoveItem(idx, idx - 1);
                  }}
                >
                  <ChevronUpIcon className="w-4 h-4" />
                </IconButton>
                <IconButton
                  label={`${item.track.title} nach unten`}
                  disabled={idx === queue.items.length - 1}
                  onClick={() => {
                    onMoveItem(idx, idx + 1);
                  }}
                >
                  <ChevronDownIcon className="w-4 h-4" />
                </IconButton>
                <IconButton
                  label={`${item.track.title} entfernen`}
                  onClick={() => {
                    onRemoveItem(item.queueItemId);
                  }}
                >
                  <CloseIcon className="w-4 h-4" />
                </IconButton>
              </div>
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Warteschlange wirklich leeren?"
        description={`Dadurch werden alle ${String(queue.items.length)} Titel aus der aktuellen Wiedergabeliste entfernt.`}
        confirmLabel="Warteschlange leeren"
        variant="danger"
        onConfirm={() => {
          setConfirmClearOpen(false);
          onClearQueue();
        }}
        onCancel={() => {
          setConfirmClearOpen(false);
        }}
      />
    </div>
  );
});
