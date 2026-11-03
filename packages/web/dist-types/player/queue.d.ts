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
export declare function createQueueItem(track: Track, meta?: {
    artistCredit?: string;
    albumTitle?: string;
}): QueueItem;
export declare function createEmptyQueueState(): QueueState;
export declare function getCurrentQueueItem(state: QueueState): QueueItem | null;
export declare function peekNextQueueItem(state: QueueState): QueueItem | null;
export declare function setQueueTracks(state: QueueState, tracks: Track[], startIndex?: number, metaByTrackId?: Record<string, {
    artistCredit?: string;
    albumTitle?: string;
}>): QueueState;
export declare function enqueueTrack(state: QueueState, track: Track, meta?: {
    artistCredit?: string;
    albumTitle?: string;
}): QueueState;
export declare function playNextInQueue(state: QueueState, track: Track, meta?: {
    artistCredit?: string;
    albumTitle?: string;
}): QueueState;
export declare function removeQueueItem(state: QueueState, queueItemId: string): QueueState;
export declare function moveQueueItem(state: QueueState, fromIndex: number, toIndex: number): QueueState;
export declare function advanceQueueTrack(state: QueueState, direction: 'next' | 'prev', options?: {
    autoEnded?: boolean;
    randomFloat?: number;
}): {
    state: QueueState;
    wrappedOrStopped: boolean;
};
export declare function cycleRepeatMode(current: RepeatMode): RepeatMode;
//# sourceMappingURL=queue.d.ts.map