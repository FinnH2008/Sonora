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

  it('supports multi-word AND queries, diacritic normalization, and quality keywords', () => {
    const baseTrack = tracks[1];
    if (!baseTrack) throw new Error('Expected base track');
    const accentedTrack = {
      ...baseTrack,
      id: 'd',
      title: 'Eple (Röyksopp Mix)',
      codec: 'flac' as const,
      bitsPerSample: 24,
      sampleRateHz: 96000,
    };
    const accentedMeta = {
      ...meta,
      d: { artistCredit: 'Beyoncé & Röyksopp', albumTitle: 'Melody A.M.' },
    };
    const list = [...tracks, accentedTrack];

    expect(
      filterTracks(list, 'beyonce eple', accentedMeta).map((t) => t.id),
    ).toEqual(['d']);
    expect(
      filterTracks(list, 'royksopp hi-res', accentedMeta).map((t) => t.id),
    ).toEqual(['d']);
    expect(
      filterTracks(list, 'melody flac', accentedMeta).map((t) => t.id),
    ).toEqual(['d']);
    expect(
      filterTracks(list, 'komprimiert', accentedMeta).map((t) => t.id),
    ).toEqual(['c']);
  });

  it('classifies hires, lossless, and lossy tracks cleanly', async () => {
    const { isTrackHiResQuality, isTrackLossless, isTrackLossy } =
      await import('../track-library.js');
    const [cdFlac, hiResFlac, mp3Track] = tracks;
    if (!cdFlac || !hiResFlac || !mp3Track) {
      throw new Error('Expected 3 fixture tracks');
    }
    expect(isTrackLossless(cdFlac)).toBe(true);
    expect(isTrackHiResQuality(cdFlac)).toBe(false);
    expect(isTrackLossy(cdFlac)).toBe(false);

    expect(isTrackLossless(hiResFlac)).toBe(true);
    expect(isTrackHiResQuality(hiResFlac)).toBe(true);
    expect(isTrackLossy(hiResFlac)).toBe(false);

    expect(isTrackLossless(mp3Track)).toBe(false);
    expect(isTrackHiResQuality(mp3Track)).toBe(false);
    expect(isTrackLossy(mp3Track)).toBe(true);
  });
});
