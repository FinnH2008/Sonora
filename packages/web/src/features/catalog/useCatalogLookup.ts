import type { Album, Artist } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { sonoraApi } from '../../client.js';
import { localizeCatalogLabel } from '../../utils/i18n.js';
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

  const artists = useMemo(
    () =>
      (artistsQuery.data?.items ?? []).map((ar) => ({
        ...ar,
        name: localizeCatalogLabel(ar.name),
      })),
    [artistsQuery.data],
  );

  const albums = useMemo(
    () =>
      (albumsQuery.data?.items ?? []).map((al) => ({
        ...al,
        title: localizeCatalogLabel(al.title),
      })),
    [albumsQuery.data],
  );

  const albumById = useMemo(() => {
    const map = new Map<string, Album>();
    for (const al of albums) {
      map.set(al.id, al);
    }
    return map;
  }, [albums]);

  const artistById = useMemo(() => {
    const map = new Map<string, Artist>();
    for (const ar of artists) {
      map.set(ar.id, ar);
    }
    return map;
  }, [artists]);

  const metaByTrackId = useMemo(() => {
    const out: Record<string, { artistCredit?: string; albumTitle?: string }> =
      {};
    for (const t of tracksQuery.data?.items ?? []) {
      const album = t.albumId ? albumById.get(t.albumId) : undefined;
      const artistId = t.primaryArtistId ?? album?.albumArtistId ?? null;
      const artist = artistId ? artistById.get(artistId) : undefined;
      out[t.id] = {
        artistCredit: artist?.name ?? 'Unbekannter Künstler',
        albumTitle: album?.title ?? 'Unbekanntes Album',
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
    artists,
    albums,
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
