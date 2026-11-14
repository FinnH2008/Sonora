import type { Album, Artist } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { sonoraApi } from '../../client.js';
import { fetchAllPaginated } from '../../utils/pagination.js';

export function useCatalogLookup(libraryId?: string) {
  const scopeKey = libraryId ?? 'all';
  const artistsQuery = useQuery({
    queryKey: ['catalog', 'artists', scopeKey],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listArtists({ limit: 100, cursor, libraryId }),
      ),
  });
  const albumsQuery = useQuery({
    queryKey: ['catalog', 'albums', scopeKey],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listAlbums({ limit: 100, cursor, libraryId }),
      ),
  });
  const tracksQuery = useQuery({
    queryKey: ['catalog', 'tracks', scopeKey],
    queryFn: () =>
      fetchAllPaginated((cursor) =>
        sonoraApi.listTracks({ limit: 100, cursor, libraryId }),
      ),
  });
  const genresQuery = useQuery({
    queryKey: ['catalog', 'genres', scopeKey],
    queryFn: () => sonoraApi.listGenres(libraryId),
  });

  const albumById = useMemo(() => {
    const map = new Map<string, Album>();
    for (const al of albumsQuery.data?.items ?? []) {
      map.set(al.id, al);
    }
    return map;
  }, [albumsQuery.data]);

  const artistById = useMemo(() => {
    const map = new Map<string, Artist>();
    for (const ar of artistsQuery.data?.items ?? []) {
      map.set(ar.id, ar);
    }
    return map;
  }, [artistsQuery.data]);

  const metaByTrackId = useMemo(() => {
    const out: Record<string, { artistCredit?: string; albumTitle?: string }> =
      {};
    for (const t of tracksQuery.data?.items ?? []) {
      const album = t.albumId ? albumById.get(t.albumId) : undefined;
      const artist = album?.albumArtistId
        ? artistById.get(album.albumArtistId)
        : undefined;
      out[t.id] = {
        artistCredit: artist?.name ?? 'Sonora Künstler',
        albumTitle: album?.title ?? 'Album',
      };
    }
    return out;
  }, [albumById, artistById, tracksQuery.data]);

  const ratingsQuery = useQuery({
    queryKey: ['ratings'],
    queryFn: () => sonoraApi.listUserRatings(),
  });

  const ratingByTrackId = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of ratingsQuery.data?.ratings ?? []) {
      map.set(r.trackId, r.rating);
    }
    return map;
  }, [ratingsQuery.data]);

  const refetch = useCallback(() => {
    void artistsQuery.refetch();
    void albumsQuery.refetch();
    void tracksQuery.refetch();
    void genresQuery.refetch();
  }, [artistsQuery, albumsQuery, tracksQuery, genresQuery]);

  return {
    artists: artistsQuery.data?.items ?? [],
    albums: albumsQuery.data?.items ?? [],
    tracks: tracksQuery.data?.items ?? [],
    genres: genresQuery.data?.genres ?? [],
    isLoading:
      artistsQuery.isLoading || albumsQuery.isLoading || tracksQuery.isLoading,
    isError: artistsQuery.isError || albumsQuery.isError || tracksQuery.isError,
    error: artistsQuery.error ?? albumsQuery.error ?? tracksQuery.error ?? null,
    refetch,
    albumById,
    artistById,
    metaByTrackId,
    ratingByTrackId,
  };
}
