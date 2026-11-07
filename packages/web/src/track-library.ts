import type { Track } from '@sonora/core';

export type TrackSortKey =
  'title' | 'artist' | 'album' | 'duration' | 'quality';

export interface TrackMeta {
  artistCredit?: string | undefined;
  albumTitle?: string | undefined;
}

export type TrackMetaLookup = Record<string, TrackMeta | undefined>;

const collator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
});

/** Case-insensitive match on title, artist, album and codec; empty query keeps all tracks. */
export function filterTracks(
  tracks: readonly Track[],
  query: string,
  meta: TrackMetaLookup,
): Track[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [...tracks];
  return tracks.filter((track) => {
    const m = meta[track.id];
    const haystack = [track.title, m?.artistCredit, m?.albumTitle, track.codec]
      .filter((part): part is string => typeof part === 'string')
      .join('\u0000')
      .toLocaleLowerCase();
    return haystack.includes(needle);
  });
}

function qualityScore(track: Track): number {
  return (track.sampleRateHz ?? 0) * (track.bitsPerSample ?? 0);
}

/** Returns a sorted copy; ties fall back to title so the order is stable and predictable. */
export function sortTracks(
  tracks: readonly Track[],
  key: TrackSortKey,
  meta: TrackMetaLookup,
): Track[] {
  const byTitle = (a: Track, b: Track) => collator.compare(a.title, b.title);
  const compare = (a: Track, b: Track): number => {
    switch (key) {
      case 'title':
        return byTitle(a, b);
      case 'artist':
        return (
          collator.compare(
            meta[a.id]?.artistCredit ?? '',
            meta[b.id]?.artistCredit ?? '',
          ) || byTitle(a, b)
        );
      case 'album':
        return (
          collator.compare(
            meta[a.id]?.albumTitle ?? '',
            meta[b.id]?.albumTitle ?? '',
          ) ||
          a.discNumber - b.discNumber ||
          (a.trackNumber ?? 0) - (b.trackNumber ?? 0) ||
          byTitle(a, b)
        );
      case 'duration':
        return b.durationMs - a.durationMs || byTitle(a, b);
      case 'quality':
        return qualityScore(b) - qualityScore(a) || byTitle(a, b);
    }
  };
  return [...tracks].sort(compare);
}
