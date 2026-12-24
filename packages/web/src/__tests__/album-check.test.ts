import type { OnlineTrackCandidate } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  isPlaceholderAlbum,
  looksMixedUp,
  pickCandidate,
  toChoice,
  toTrackUpdate,
} from '../features/catalog/album-check.js';

const slot = (trackNumber: number | null, discNumber = 1) => ({
  trackNumber,
  discNumber,
});

const candidate = (
  albumTitle: string,
  isConfident = true,
): OnlineTrackCandidate => ({
  kind: 'track',
  mbid: 'r1',
  title: 'Song',
  artistName: 'Anna',
  albumMbid: `m-${albumTitle}`,
  releaseGroupId: null,
  albumTitle,
  releaseYear: 2012,
  releaseType: 'album',
  trackNumber: 4,
  discNumber: null,
  coverPreviewUrl: null,
  isConfident,
});

describe('Album prüfen', () => {
  it('erkennt Sammelalben am Namen und an gleichen Nummern', () => {
    expect(isPlaceholderAlbum('[Standalone Recordings]')).toBe(true);
    expect(looksMixedUp('[non-album tracks]', [slot(1)])).toBe(true);
    expect(looksMixedUp('Solo', [slot(1), slot(1), slot(1)])).toBe(true);
  });

  it('lässt ordentliche Alben in Ruhe', () => {
    expect(looksMixedUp('Solo', [slot(1), slot(2), slot(1, 2)])).toBe(false);
    // Eine doppelte Datei macht noch kein Durcheinander.
    expect(looksMixedUp('Solo', [slot(1), slot(1)])).toBe(false);
    expect(looksMixedUp('Solo', [slot(null), slot(null), slot(null)])).toBe(
      false,
    );
  });

  it('behält ein Album, das schon stimmt', () => {
    const candidates = [candidate('Creatures'), candidate('Infamous')];
    expect(pickCandidate(candidates, 'infamous')?.albumTitle).toBe('Infamous');
    expect(pickCandidate(candidates, 'Anderes')?.albumTitle).toBe('Creatures');
    expect(pickCandidate([], 'Anderes')).toBeNull();
  });

  it('überschreibt nur, was MusicBrainz wirklich kennt', () => {
    expect(toTrackUpdate(toChoice(candidate('Infamous')))).toEqual({
      albumTitle: 'Infamous',
      releaseYear: 2012,
      trackNumber: 4,
    });
  });
});
