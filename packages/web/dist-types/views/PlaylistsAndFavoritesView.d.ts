import type { Album, Artist, FavoriteEntityType, Playlist, Track } from '@sonora/core';
export declare function PlaylistsView({ currentUserId, playlists, favoriteTrackIds, onToggleFavoriteTrack, }: {
    currentUserId: string;
    playlists: Playlist[];
    favoriteTrackIds: Set<string>;
    onToggleFavoriteTrack: (trackId: string) => void;
}): import("react").JSX.Element;
export declare function FavoritesView({ tracks, albums, artists, onToggleFavorite, onSelectAlbum, onSelectArtist, }: {
    tracks: Track[];
    albums: Album[];
    artists: Artist[];
    onToggleFavorite: (entityType: FavoriteEntityType, entityId: string) => void;
    onSelectAlbum: (albumId: string) => void;
    onSelectArtist: (artistId: string) => void;
}): import("react").JSX.Element;
export declare function PlayHistoryView({ favoriteTrackIds, onToggleFavoriteTrack, }: {
    favoriteTrackIds: Set<string>;
    onToggleFavoriteTrack: (trackId: string) => void;
}): import("react").JSX.Element;
//# sourceMappingURL=PlaylistsAndFavoritesView.d.ts.map