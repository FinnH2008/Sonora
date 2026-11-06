import type { Playlist, Track } from '@sonora/core';
export interface CatalogSharedProps {
    isAdmin: boolean;
    favoriteTrackIds: Set<string>;
    favoriteAlbumIds: Set<string>;
    favoriteArtistIds: Set<string>;
    onToggleFavorite: (entityType: 'track' | 'album' | 'artist', entityId: string) => void;
    playlists: Playlist[];
    onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
    onSelectArtist: (artistId: string) => void;
    onSelectAlbum: (albumId: string) => void;
}
export declare function useCatalogLookup(): {
    artists: {
        id: string;
        name: string;
        normalizedName: string;
        sortName: string | null;
        mbid: string | null;
        createdAt: string;
        updatedAt: string;
    }[];
    albums: {
        id: string;
        title: string;
        normalizedTitle: string;
        sortTitle: string | null;
        albumArtistId: string | null;
        releaseYear: number | null;
        isCompilation: boolean;
        mbid: string | null;
        mbReleaseGroupId: string | null;
        coverArtPath: string | null;
        replaygainAlbumGain: number | null;
        replaygainAlbumPeak: number | null;
        createdAt: string;
        updatedAt: string;
    }[];
    tracks: {
        id: string;
        libraryId: string;
        albumId: string | null;
        primaryArtistId: string | null;
        title: string;
        trackNumber: number | null;
        discNumber: number;
        durationMs: number;
        filePath: string;
        fileSizeBytes: number;
        fileMtimeMs: number;
        fileHashSha256: string;
        codec: "flac" | "wav" | "opus" | "mp3" | "aac" | "vorbis";
        container: string;
        bitrateKbps: number | null;
        sampleRateHz: number | null;
        channels: number | null;
        bitsPerSample: number | null;
        mbid: string | null;
        mbReleaseTrackId: string | null;
        replaygainTrackGain: number | null;
        replaygainTrackPeak: number | null;
        replaygainAlbumGain: number | null;
        replaygainAlbumPeak: number | null;
        rawTags: Record<string, unknown>;
        coverArtPath: string | null;
        deletedAt: string | null;
        createdAt: string;
        updatedAt: string;
    }[];
    genres: {
        id: string;
        name: string;
        trackCount: number;
    }[];
    isLoading: boolean;
    albumById: Map<string, {
        id: string;
        title: string;
        normalizedTitle: string;
        sortTitle: string | null;
        albumArtistId: string | null;
        releaseYear: number | null;
        isCompilation: boolean;
        mbid: string | null;
        mbReleaseGroupId: string | null;
        coverArtPath: string | null;
        replaygainAlbumGain: number | null;
        replaygainAlbumPeak: number | null;
        createdAt: string;
        updatedAt: string;
    }>;
    artistById: Map<string, {
        id: string;
        name: string;
        normalizedName: string;
        sortName: string | null;
        mbid: string | null;
        createdAt: string;
        updatedAt: string;
    }>;
    metaByTrackId: Record<string, {
        artistCredit?: string;
        albumTitle?: string;
    }>;
    ratingByTrackId: Map<string, number>;
};
export declare function HomeCatalogView(props: CatalogSharedProps): import("react").JSX.Element;
export declare function ArtistsView(props: CatalogSharedProps & {
    selectedArtistId: string | null;
    onClearSelectedArtist: () => void;
}): import("react").JSX.Element;
export declare function AlbumsView(props: CatalogSharedProps & {
    selectedAlbumId: string | null;
    onClearSelectedAlbum: () => void;
}): import("react").JSX.Element;
export declare function SearchCatalogView(props: CatalogSharedProps & {
    externalQuery?: string | undefined;
    onExternalQueryChange?: ((next: string) => void) | undefined;
}): import("react").JSX.Element;
export declare function formatTrackSpecs(track: Track): string;
//# sourceMappingURL=CatalogViews.d.ts.map