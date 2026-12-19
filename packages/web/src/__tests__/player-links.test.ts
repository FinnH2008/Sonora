import { describe, expect, it, vi } from 'vitest';
import { resolvePlayerLinkHandlers } from '../features/player/PlayerLinkText.js';

describe('player title/artist links', () => {
  it('opens the album for the title and the artist for the artist line', () => {
    const openAlbum = vi.fn();
    const openArtist = vi.fn();
    const links = resolvePlayerLinkHandlers(
      { albumId: 'alb-1', primaryArtistId: 'art-1' },
      openAlbum,
      openArtist,
    );
    links.openAlbum?.();
    links.openArtist?.();
    expect(openAlbum).toHaveBeenCalledWith('alb-1');
    expect(openArtist).toHaveBeenCalledWith('art-1');
  });

  it('renders plain text when the track has no album/artist id or no navigation is wired', () => {
    const noIds = resolvePlayerLinkHandlers(
      { albumId: null, primaryArtistId: null },
      vi.fn(),
      vi.fn(),
    );
    expect(noIds.openAlbum).toBeUndefined();
    expect(noIds.openArtist).toBeUndefined();

    const noNav = resolvePlayerLinkHandlers(
      { albumId: 'alb-1', primaryArtistId: 'art-1' },
      undefined,
      undefined,
    );
    expect(noNav.openAlbum).toBeUndefined();
    expect(noNav.openArtist).toBeUndefined();
  });
});
