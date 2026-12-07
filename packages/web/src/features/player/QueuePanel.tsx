import { memo, type TouchEvent, useRef, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  PlusIcon,
  QueueListIcon,
  RepeatIcon,
  ShuffleIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  Cover,
  EmptyState,
  IconButton,
  useToast,
} from '../../design-system/components.js';
import { formatDurationSeconds } from '../../design-system/theme.js';
import type { QueueItem, QueueState } from '../../player/queue.js';
import {
  clampElasticOffset,
  resolveSwipeAxis,
  shouldTriggerSwipe,
  type SwipeAxis,
  triggerHapticFeedback,
} from '../../utils/gestures.js';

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

  const [swipingRow, setSwipingRow] = useState<{
    id: string;
    offsetX: number;
  } | null>(null);
  const lastSwipeAtRef = useRef(0);
  const queueSwipeRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    startTime: number;
    axis: SwipeAxis | null;
    offsetX: number;
  } | null>(null);

  const handleRowTouchStart = (
    e: TouchEvent<HTMLLIElement>,
    queueItemId: string,
  ) => {
    const touch = e.touches[0];
    if (!touch) return;
    queueSwipeRef.current = {
      id: queueItemId,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      offsetX: 0,
    };
  };

  const handleRowTouchMove = (e: TouchEvent<HTMLLIElement>) => {
    const state = queueSwipeRef.current;
    const touch = e.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (!state.axis) {
      const nextAxis = resolveSwipeAxis(dx, dy, 10);
      if (!nextAxis) return;
      state.axis = nextAxis;
    }
    if (state.axis !== 'horizontal' || dx >= 0) {
      return;
    }
    const clampedX = clampElasticOffset(dx, 96, 0.85);
    state.offsetX = clampedX;
    setSwipingRow({ id: state.id, offsetX: clampedX });
  };

  const handleRowTouchEnd = () => {
    const state = queueSwipeRef.current;
    queueSwipeRef.current = null;
    setSwipingRow(null);
    if (!state || state.axis !== 'horizontal' || state.offsetX >= 0) return;
    if (Math.abs(state.offsetX) >= 12) {
      lastSwipeAtRef.current = Date.now();
    }
    if (shouldTriggerSwipe(state.offsetX, Date.now() - state.startTime, 56)) {
      triggerHapticFeedback(12);
      onRemoveItem(state.id);
    }
  };

  const handleRowTouchCancel = () => {
    queueSwipeRef.current = null;
    setSwipingRow(null);
  };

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
            className={`lg:hidden sn-filter-pill ${
              queue.shuffle ? 'sn-filter-pill--active' : ''
            }`}
          >
            <ShuffleIcon className="w-3.5 h-3.5" />
            <span>Zufall</span>
          </button>
          <button
            type="button"
            aria-pressed={queue.repeat !== 'off'}
            onClick={onCycleRepeat}
            className={`lg:hidden sn-filter-pill ${
              queue.repeat !== 'off' ? 'sn-filter-pill--active' : ''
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

      {queue.items.length === 0 ? (
        <EmptyState
          title="Warteschlange ist leer"
          description="Wähle ein Album, einen Titel oder einen Radiosender aus, um die Wiedergabe zu starten."
          icon={<QueueListIcon className="w-5 h-5" />}
        />
      ) : (
        <ul className="space-y-1.5">
          {queue.items.map((item, idx) => {
            const isActive = idx === queue.currentIndex;
            const isPreloadedNext =
              !isActive && nextItem?.queueItemId === item.queueItemId;
            const rowOffsetX =
              swipingRow?.id === item.queueItemId ? swipingRow.offsetX : 0;
            return (
              <li
                key={item.queueItemId}
                onTouchStart={(e) => {
                  handleRowTouchStart(e, item.queueItemId);
                }}
                onTouchMove={handleRowTouchMove}
                onTouchEnd={handleRowTouchEnd}
                onTouchCancel={handleRowTouchCancel}
                onClickCapture={(e) => {
                  if (Date.now() - lastSwipeAtRef.current < 350) {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                className={`relative overflow-hidden group rounded-2xl transition ${
                  isActive
                    ? 'bg-[var(--sn-accent-soft)] border border-[var(--sn-border-strong)]'
                    : isPreloadedNext
                      ? 'bg-brand/10 border border-brand/25'
                      : 'hover:bg-[var(--sn-bg-interactive)] border border-transparent'
                }`}
              >
                {rowOffsetX < -14 ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-end px-4 text-[11px] font-bold uppercase tracking-wider sn-text-danger bg-[var(--sn-danger)]/15"
                  >
                    Entfernen
                  </div>
                ) : null}
                <div
                  style={
                    rowOffsetX !== 0
                      ? {
                          transform: `translate3d(${String(rowOffsetX)}px, 0, 0)`,
                          transition: 'none',
                        }
                      : undefined
                  }
                  className="relative z-10 flex items-center justify-between gap-3 px-3 py-2"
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
                      subtitle={item.artistCredit ?? 'Unbekannter Künstler'}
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
                        {item.artistCredit ?? 'Unbekannter Künstler'} ·{' '}
                        <span className="sn-tabular">
                          {formatDurationSeconds(
                            Math.round(item.track.durationMs / 1000),
                          )}
                        </span>
                      </p>
                    </div>
                  </button>

                  <div className="sn-hover-reveal flex items-center gap-1 shrink-0 opacity-80 sm:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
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
                </div>
              </li>
            );
          })}
        </ul>
      )}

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
