import type { Playlist } from '@sonora/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { sonoraApi } from '../client.js';
import { TabPanelTransition } from '../components/MotionPrimitives.js';
import {
  DiscIcon,
  MusicNoteIcon,
  SlidersIcon,
  WandIcon,
} from '../components/StudioIcons.js';
import {
  ErrorState,
  Skeleton,
  Tabs,
  useToast,
} from '../design-system/components.js';
import { useCatalogLookup } from '../features/catalog/useCatalogLookup.js';
import { AiPlaylistTab } from '../features/playlists/AiPlaylistTab.js';
import { MixBuilderTab } from '../features/playlists/MixBuilderTab.js';
import { SmartPlaylistsTab } from '../features/playlists/SmartPlaylistsTab.js';
import { StandardPlaylistsTab } from '../features/playlists/StandardPlaylistsTab.js';

export { FavoritesView } from '../features/playlists/FavoritesView.js';
export type { FavoritesViewProps } from '../features/playlists/FavoritesView.js';
export { PlayHistoryView } from '../features/playlists/PlayHistoryStatsView.js';
export type { PlayHistoryViewProps } from '../features/playlists/PlayHistoryStatsView.js';

type PlaylistsSubTab = 'standard' | 'smart' | 'mix' | 'ai';

export interface PlaylistsViewProps {
  libraryId?: string | undefined;
  currentUserId: string;
  playlists: Playlist[];
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
  onSelectAlbum?: ((albumId: string) => void) | undefined;
  onSelectArtist?: ((artistId: string) => void) | undefined;
}

export function PlaylistsView({
  libraryId,
  currentUserId,
  playlists,
  favoriteTrackIds,
  onToggleFavoriteTrack,
  onSelectAlbum,
  onSelectArtist,
}: PlaylistsViewProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const {
    artists: allCatalogArtists,
    albums: allCatalogAlbums,
    tracks: allCatalogTracks,
    metaByTrackId,
    isLoading: isCatalogLoading,
    isError: isCatalogError,
    error: catalogError,
    refetch: refetchCatalog,
  } = useCatalogLookup(libraryId);

  const [subTab, setSubTab] = useState<PlaylistsSubTab>('standard');
  const [preselectedPlaylistId, setPreselectedPlaylistId] = useState<
    string | null
  >(null);

  async function handleAddTrackToAnyPlaylist(
    playlistId: string,
    trackId: string,
  ) {
    try {
      await sonoraApi.addPlaylistTrack(playlistId, trackId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['playlists'] }),
        queryClient.invalidateQueries({
          queryKey: ['playlists', 'detail', playlistId],
        }),
      ]);
      pushToast('Titel zur Playlist hinzugefügt', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel konnte nicht zur Playlist hinzugefügt werden',
        'danger',
      );
    }
  }

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sn-title-lg">Playlists &amp; Kuratierung</h1>
          <p className="sn-text-secondary text-xs mt-0.5">
            Persönliche Sammlungen, Smart-Regeln, harmonischer Mix-Builder und
            lokale KI-Erstellung
          </p>
        </div>

        <Tabs
          ariaLabel="Playlist-Bereiche"
          activeId={subTab}
          onChange={(id) => {
            setSubTab(id as PlaylistsSubTab);
          }}
          items={[
            {
              id: 'standard',
              label: 'Standard',
              badge:
                playlists.length > 0 ? String(playlists.length) : undefined,
              icon: <MusicNoteIcon className="w-3.5 h-3.5" />,
            },
            {
              id: 'smart',
              label: 'Smart-Regeln',
              icon: <SlidersIcon className="w-3.5 h-3.5" />,
            },
            {
              id: 'mix',
              label: 'Mix-Builder',
              icon: <DiscIcon className="w-3.5 h-3.5" />,
            },
            {
              id: 'ai',
              label: 'KI-Playlist',
              icon: <WandIcon className="w-3.5 h-3.5" />,
            },
          ]}
        />
      </div>

      <TabPanelTransition activeKey={subTab}>
        {subTab === 'standard' ? (
          <StandardPlaylistsTab
            currentUserId={currentUserId}
            playlists={playlists}
            allCatalogTracks={allCatalogTracks}
            metaByTrackId={metaByTrackId}
            favoriteTrackIds={favoriteTrackIds}
            onToggleFavoriteTrack={onToggleFavoriteTrack}
            onAddTrackToAnyPlaylist={handleAddTrackToAnyPlaylist}
            initialSelectedPlaylistId={preselectedPlaylistId}
            onSelectAlbum={onSelectAlbum}
            onSelectArtist={onSelectArtist}
          />
        ) : subTab === 'smart' ? (
          <SmartPlaylistsTab
            currentUserId={currentUserId}
            playlists={playlists}
            metaByTrackId={metaByTrackId}
            favoriteTrackIds={favoriteTrackIds}
            onToggleFavoriteTrack={onToggleFavoriteTrack}
            onAddTrackToAnyPlaylist={handleAddTrackToAnyPlaylist}
            onSelectAlbum={onSelectAlbum}
            onSelectArtist={onSelectArtist}
          />
        ) : subTab === 'mix' ? (
          isCatalogError &&
          allCatalogArtists.length === 0 &&
          allCatalogAlbums.length === 0 ? (
            <ErrorState
              title="Katalog für Mix-Builder konnte nicht geladen werden"
              message={catalogError?.message}
              onRetry={refetchCatalog}
            />
          ) : isCatalogLoading &&
            allCatalogArtists.length === 0 &&
            allCatalogAlbums.length === 0 ? (
            <Skeleton variant="row" count={5} />
          ) : (
            <MixBuilderTab
              artists={allCatalogArtists}
              albums={allCatalogAlbums}
              tracks={allCatalogTracks}
              playlists={playlists}
              metaByTrackId={metaByTrackId}
              favoriteTrackIds={favoriteTrackIds}
              onToggleFavoriteTrack={onToggleFavoriteTrack}
              onAddTrackToAnyPlaylist={handleAddTrackToAnyPlaylist}
              onSavedPlaylist={(playlistId) => {
                setPreselectedPlaylistId(playlistId);
                setSubTab('standard');
              }}
              onSelectAlbum={onSelectAlbum}
              onSelectArtist={onSelectArtist}
            />
          )
        ) : (
          <AiPlaylistTab
            playlists={playlists}
            metaByTrackId={metaByTrackId}
            favoriteTrackIds={favoriteTrackIds}
            onToggleFavoriteTrack={onToggleFavoriteTrack}
            onAddTrackToAnyPlaylist={handleAddTrackToAnyPlaylist}
            onSelectAlbum={onSelectAlbum}
            onSelectArtist={onSelectArtist}
          />
        )}
      </TabPanelTransition>
    </div>
  );
}
