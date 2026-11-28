import type { Track } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  advanceQueueTrack,
  createEmptyQueueState,
  cycleRepeatMode,
  enqueueTrack,
  getCurrentQueueItem,
  moveQueueItem,
  peekNextQueueItem,
  playNextInQueue,
  removeQueueItem,
  setQueueShuffle,
  setQueueTracks,
} from '../player/queue.js';

function makeTrack(id: string, title: string): Track {
  return {
    id,
    libraryId: 'lib-1',
    albumId: 'alb-1',
    primaryArtistId: 'art-1',
    title,
    trackNumber: 1,
    discNumber: 1,
    durationMs: 180_000,
    filePath: `/music/${id}.flac`,
    fileSizeBytes: 128_000,
    fileMtimeMs: 1_700_000_000_000,
    fileHashSha256: '0'.repeat(64),
    codec: 'flac',
    container: 'FLAC',
    bitrateKbps: 1024,
    sampleRateHz: 44_100,
    channels: 2,
    bitsPerSample: 16,
    mbid: null,
    mbReleaseTrackId: null,
    replaygainTrackGain: -3.5,
    replaygainTrackPeak: 0.9,
    replaygainAlbumGain: null,
    replaygainAlbumPeak: null,
    rawTags: {},
    coverArtPath: null,
    deletedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('playback queue deterministic shuffle preload and mutations', () => {
  const t1 = makeTrack('t1', 'Eins');
  const t2 = makeTrack('t2', 'Zwei');
  const t3 = makeTrack('t3', 'Drei');
  const t4 = makeTrack('t4', 'Vier');

  it('preloads exact same upcoming shuffle track that advanceQueueTrack selects', () => {
    let q = setQueueTracks(createEmptyQueueState(), [t1, t2, t3, t4], 0);
    q = setQueueShuffle(q, true, 0.75);

    const peeked = peekNextQueueItem(q);
    expect(peeked).not.toBeNull();
    expect(peeked?.track.id).not.toBe('t1');

    const advanced = advanceQueueTrack(q, 'next');
    expect(advanced.wrappedOrStopped).toBe(false);
    expect(getCurrentQueueItem(advanced.state)?.queueItemId).toBe(
      peeked?.queueItemId,
    );
    expect(advanced.state.upcomingShuffleIndex).not.toBe(
      advanced.state.currentIndex,
    );
  });

  it('keeps upcomingShuffleIndex synchronized across playNext, remove, and move operations', () => {
    let q = setQueueTracks(createEmptyQueueState(), [t1, t2, t3, t4], 0);
    q = setQueueShuffle(q, true, 0.8);

    // playNext forces the inserted track to be the next preloaded track even during shuffle
    q = playNextInQueue(q, makeTrack('t-vip', 'Sofort Danach'));
    expect(peekNextQueueItem(q)?.track.id).toBe('t-vip');

    // Moving the queued item keeps upcomingShuffleIndex pointing at the same item
    q = moveQueueItem(q, 1, 3);
    expect(peekNextQueueItem(q)?.track.id).toBe('t-vip');

    // Removing the upcoming preloaded item picks a valid replacement
    const vipItem = q.items.find((i) => i.track.id === 't-vip');
    expect(vipItem).toBeDefined();
    q = removeQueueItem(q, vipItem?.queueItemId ?? '');
    const fallbackNext = peekNextQueueItem(q);
    expect(fallbackNext).not.toBeNull();
    expect(fallbackNext?.track.id).not.toBe('t1');
  });

  it('enqueues into empty queue safely and cycles repeat modes', () => {
    let q = createEmptyQueueState();
    q = enqueueTrack(q, t1);
    expect(q.currentIndex).toBe(0);
    expect(getCurrentQueueItem(q)?.track.id).toBe('t1');

    expect(cycleRepeatMode('off')).toBe('all');
    expect(cycleRepeatMode('all')).toBe('one');
    expect(cycleRepeatMode('one')).toBe('off');
  });

  it('populates artistCredit and albumTitle from SQL-joined Track fields when metaByTrackId is omitted', () => {
    const trackWithJoinedLabels: Track = {
      ...makeTrack('t-sql', 'Veridis Quo'),
      artistName: 'Daft Punk',
      albumTitle: 'Discovery',
    };
    const q = setQueueTracks(
      createEmptyQueueState(),
      [trackWithJoinedLabels],
      0,
    );
    const current = getCurrentQueueItem(q);
    expect(current?.artistCredit).toBe('Daft Punk');
    expect(current?.albumTitle).toBe('Discovery');
  });
});
