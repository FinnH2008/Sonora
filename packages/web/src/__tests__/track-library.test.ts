import { describe, expect, it } from 'vitest';
import type { Track } from '@sonora/core';
import { filterTracks, sortTracks } from '../track-library.js';

function track(id: string, title: string, extra: Partial<Track> = {}): Track {
  return {
    id,
    title,
    codec: 'flac',
    durationMs: 100_000,
    discNumber: 1,
    trackNumber: null,
    sampleRateHz: 44_100,
    bitsPerSample: 16,
    ...extra,
  } as Track;
}

const meta = {
  a: { artistCredit: 'Zed', albumTitle: 'Beta' },
  b: { artistCredit: 'Amy', albumTitle: 'Alpha' },
  c: { artistCredit: 'Amy', albumTitle: 'Alpha' },
};

const tracks = [
  track('a', 'Charlie', { durationMs: 300_000 }),
  track('b', 'bravo', {
    trackNumber: 2,
    sampleRateHz: 96_000,
    bitsPerSample: 24,
  }),
  track('c', 'Alpha', { trackNumber: 1, codec: 'mp3' }),
];

describe('filterTracks', () => {
  it('keeps everything for an empty query', () => {
    expect(filterTracks(tracks, '  ', meta)).toHaveLength(3);
  });

  it('matches title, artist, album and codec case-insensitively', () => {
    expect(filterTracks(tracks, 'CHAR', meta).map((t) => t.id)).toEqual(['a']);
    expect(filterTracks(tracks, 'amy', meta).map((t) => t.id)).toEqual([
      'b',
      'c',
    ]);
    expect(filterTracks(tracks, 'beta', meta).map((t) => t.id)).toEqual(['a']);
    expect(filterTracks(tracks, 'mp3', meta).map((t) => t.id)).toEqual(['c']);
    expect(filterTracks(tracks, 'nothing', meta)).toEqual([]);
  });
});

describe('sortTracks', () => {
  const ids = (key: Parameters<typeof sortTracks>[1]) =>
    sortTracks(tracks, key, meta).map((t) => t.id);

  it('sorts by title ignoring case', () => {
    expect(ids('title')).toEqual(['c', 'b', 'a']);
  });

  it('sorts by artist, falling back to title', () => {
    expect(ids('artist')).toEqual(['c', 'b', 'a']);
  });

  it('sorts by album then track number', () => {
    expect(ids('album')).toEqual(['c', 'b', 'a']);
  });

  it('sorts by duration descending and quality descending', () => {
    expect(ids('duration')[0]).toBe('a');
    expect(ids('quality')[0]).toBe('b');
  });

  it('does not mutate the input', () => {
    const before = tracks.map((t) => t.id);
    sortTracks(tracks, 'duration', meta);
    expect(tracks.map((t) => t.id)).toEqual(before);
  });
});
