import type { Track } from '@sonora/core';

export type RepeatMode = 'off' | 'all' | 'one';
export type StreamFormatProfile = 'raw' | 'opus' | 'mp3' | 'aac';

export interface QueueItem {
  queueItemId: string;
  track: Track;
  artistCredit?: string | undefined;
  albumTitle?: string | undefined;
}

export interface QueueState {
  items: QueueItem[];
  currentIndex: number;
  repeat: RepeatMode;
  shuffle: boolean;
}

let queueItemCounter = 0;

export function createQueueItem(
  track: Track,
  meta?: { artistCredit?: string; albumTitle?: string },
): QueueItem {
  queueItemCounter += 1;
  return {
    queueItemId: `qi-${track.id}-${String(queueItemCounter)}`,
    track,
    artistCredit: meta?.artistCredit,
    albumTitle: meta?.albumTitle,
  };
}

export function createEmptyQueueState(): QueueState {
  return {
    items: [],
    currentIndex: -1,
    repeat: 'off',
    shuffle: false,
  };
}

export function getCurrentQueueItem(state: QueueState): QueueItem | null {
  if (state.currentIndex < 0 || state.currentIndex >= state.items.length) {
    return null;
  }
  return state.items[state.currentIndex] ?? null;
}

export function peekNextQueueItem(state: QueueState): QueueItem | null {
  if (state.items.length === 0 || state.currentIndex < 0) {
    return null;
  }
  if (state.repeat === 'one') {
    return state.items[state.currentIndex] ?? null;
  }
  const nextIndex = state.currentIndex + 1;
  if (nextIndex < state.items.length) {
    return state.items[nextIndex] ?? null;
  }
  if (state.repeat === 'all') {
    return state.items[0] ?? null;
  }
  return null;
}

export function setQueueTracks(
  state: QueueState,
  tracks: Track[],
  startIndex = 0,
  metaByTrackId?: Record<
    string,
    { artistCredit?: string; albumTitle?: string }
  >,
): QueueState {
  if (tracks.length === 0) {
    return {
      ...state,
      items: [],
      currentIndex: -1,
    };
  }
  const items = tracks.map((t) => createQueueItem(t, metaByTrackId?.[t.id]));
  const clampedStart = Math.max(0, Math.min(tracks.length - 1, startIndex));
  return {
    ...state,
    items,
    currentIndex: clampedStart,
  };
}

export function enqueueTrack(
  state: QueueState,
  track: Track,
  meta?: { artistCredit?: string; albumTitle?: string },
): QueueState {
  const newItem = createQueueItem(track, meta);
  const items = [...state.items, newItem];
  const currentIndex = state.currentIndex === -1 ? 0 : state.currentIndex;
  return {
    ...state,
    items,
    currentIndex,
  };
}

export function playNextInQueue(
  state: QueueState,
  track: Track,
  meta?: { artistCredit?: string; albumTitle?: string },
): QueueState {
  const newItem = createQueueItem(track, meta);
  if (state.items.length === 0 || state.currentIndex < 0) {
    return {
      ...state,
      items: [newItem],
      currentIndex: 0,
    };
  }
  const insertAt = state.currentIndex + 1;
  const items = [
    ...state.items.slice(0, insertAt),
    newItem,
    ...state.items.slice(insertAt),
  ];
  return {
    ...state,
    items,
  };
}

export function removeQueueItem(
  state: QueueState,
  queueItemId: string,
): QueueState {
  const removeIdx = state.items.findIndex(
    (item) => item.queueItemId === queueItemId,
  );
  if (removeIdx === -1) {
    return state;
  }

  const items = state.items.filter((item) => item.queueItemId !== queueItemId);
  if (items.length === 0) {
    return {
      ...state,
      items: [],
      currentIndex: -1,
    };
  }

  let currentIndex = state.currentIndex;
  if (removeIdx < state.currentIndex) {
    currentIndex -= 1;
  } else if (removeIdx === state.currentIndex) {
    currentIndex = Math.min(state.currentIndex, items.length - 1);
  }

  return {
    ...state,
    items,
    currentIndex,
  };
}

export function moveQueueItem(
  state: QueueState,
  fromIndex: number,
  toIndex: number,
): QueueState {
  if (
    fromIndex < 0 ||
    fromIndex >= state.items.length ||
    toIndex < 0 ||
    toIndex >= state.items.length ||
    fromIndex === toIndex
  ) {
    return state;
  }

  const currentItem = getCurrentQueueItem(state);
  const items = [...state.items];
  const moved = items[fromIndex];
  if (!moved) {
    return state;
  }
  items.splice(fromIndex, 1);
  items.splice(toIndex, 0, moved);

  const nextCurrentIndex = currentItem
    ? items.findIndex((i) => i.queueItemId === currentItem.queueItemId)
    : -1;

  return {
    ...state,
    items,
    currentIndex: nextCurrentIndex,
  };
}

export function advanceQueueTrack(
  state: QueueState,
  direction: 'next' | 'prev',
  options?: { autoEnded?: boolean; randomFloat?: number },
): { state: QueueState; wrappedOrStopped: boolean } {
  if (state.items.length === 0 || state.currentIndex < 0) {
    return { state, wrappedOrStopped: true };
  }

  if (options?.autoEnded && state.repeat === 'one') {
    return { state, wrappedOrStopped: false };
  }

  if (direction === 'prev') {
    if (state.currentIndex > 0) {
      return {
        state: { ...state, currentIndex: state.currentIndex - 1 },
        wrappedOrStopped: false,
      };
    }
    if (state.repeat === 'all') {
      return {
        state: { ...state, currentIndex: state.items.length - 1 },
        wrappedOrStopped: false,
      };
    }
    return {
      state: { ...state, currentIndex: 0 },
      wrappedOrStopped: false,
    };
  }

  // direction === 'next'
  if (state.shuffle && state.items.length > 1) {
    const rand = options?.randomFloat ?? Math.random();
    const candidateIndices = state.items
      .map((_, idx) => idx)
      .filter((idx) => idx !== state.currentIndex);
    const chosen =
      candidateIndices[Math.floor(rand * candidateIndices.length)] ?? 0;
    return {
      state: { ...state, currentIndex: chosen },
      wrappedOrStopped: false,
    };
  }

  if (state.currentIndex + 1 < state.items.length) {
    return {
      state: { ...state, currentIndex: state.currentIndex + 1 },
      wrappedOrStopped: false,
    };
  }

  if (state.repeat === 'all') {
    return {
      state: { ...state, currentIndex: 0 },
      wrappedOrStopped: false,
    };
  }

  return {
    state,
    wrappedOrStopped: true,
  };
}

export function cycleRepeatMode(current: RepeatMode): RepeatMode {
  if (current === 'off') return 'all';
  if (current === 'all') return 'one';
  return 'off';
}
