import {
  type Album,
  type Artist,
  DEFAULT_APP_NAME,
  type FavoriteEntityType,
  type Playlist,
  type Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { fetchHealth } from './api.js';
import { type PublicUserDto, sonoraApi } from './client.js';
import {
  Button,
  Cover,
  Skeleton,
  Tabs,
  ToastProvider,
  useToast,
} from './design-system/components.js';
import { GalleryView } from './design-system/GalleryView.js';
import type { ThemeMode } from './design-system/theme.js';
import { PlayerProvider, usePlayer } from './player/PlayerContext.js';
import {
  AdminConsoleView,
  ApiKeysAccountView,
} from './views/AccountAndAdminView.js';
import { AuthSetupView } from './views/AuthSetupView.js';
import {
  AlbumsView,
  ArtistsView,
  HomeCatalogView,
  SearchCatalogView,
} from './views/CatalogViews.js';
import {
  FavoritesView,
  PlayHistoryView,
  PlaylistsView,
} from './views/PlaylistsAndFavoritesView.js';
import { JamView } from './views/JamView.js';

type StudioNavSection =
  | 'overview'
  | 'artists'
  | 'albums'
  | 'search'
  | 'playlists'
  | 'jam'
  | 'favorites'
  | 'history'
  | 'account'
  | 'admin'
  | 'design-system';

export default function App() {
  return (
    <ToastProvider>
      <SonoraStudioRoot />
    </ToastProvider>
  );
}

function SonoraStudioRoot() {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [unauthGalleryOpen, setUnauthGalleryOpen] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['healthz'],
    queryFn: fetchHealth,
  });

  const authQuery = useQuery({
    queryKey: ['auth', 'bootstrap'],
    queryFn: () => sonoraApi.getSessionBootstrap(),
    retry: false,
  });

  const brandName = healthQuery.data?.appName ?? DEFAULT_APP_NAME;
  const healthStatusText = healthQuery.isLoading
    ? 'checking'
    : healthQuery.isError
      ? 'error'
      : (healthQuery.data?.status ?? 'unknown');
  const healthErrorMessage = healthQuery.isError
    ? healthQuery.error instanceof Error
      ? healthQuery.error.message
      : 'Unable to reach /healthz'
    : undefined;

  if (unauthGalleryOpen) {
    return (
      <div>
        <div
          className="sn-hairline-b bg-[var(--sn-bg-elevated)] px-4 py-2 text-center"
          data-theme={theme}
        >
          <Button
            variant="primary"
            onClick={() => {
              setUnauthGalleryOpen(false);
            }}
          >
            ← Back to {brandName} Studio Application
          </Button>
        </div>
        <GalleryView
          brandName={brandName}
          healthStatus={healthStatusText}
          healthError={healthErrorMessage}
          isFetchingHealth={healthQuery.isFetching}
          onRefetchHealth={() => {
            void healthQuery.refetch();
          }}
          theme={theme}
          onToggleTheme={() => {
            setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
          }}
        />
      </div>
    );
  }

  if (authQuery.isLoading) {
    return (
      <div className="sn-app-shell p-8" data-theme={theme}>
        <div className="mx-auto max-w-4xl space-y-4">
          <Skeleton className="h-14 w-64" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  const bootstrap = authQuery.data ?? {
    user: null,
    setupRequired: false,
    setupTokenRequired: false,
  };

  if (!bootstrap.user) {
    return (
      <AuthSetupView
        brandName={brandName}
        setupRequired={bootstrap.setupRequired}
        setupTokenRequired={bootstrap.setupTokenRequired}
        theme={theme}
        onToggleTheme={() => {
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
        }}
        onOpenGallery={() => {
          setUnauthGalleryOpen(true);
        }}
        onAuthenticated={() => {
          void queryClient.invalidateQueries({ queryKey: ['auth'] });
          void queryClient.invalidateQueries({ queryKey: ['catalog'] });
        }}
      />
    );
  }

  return (
    <AuthenticatedStudioApp
      user={bootstrap.user}
      brandName={brandName}
      healthStatus={healthStatusText}
      healthError={healthErrorMessage}
      isFetchingHealth={healthQuery.isFetching}
      onRefetchHealth={() => {
        void healthQuery.refetch();
      }}
      theme={theme}
      onToggleTheme={() => {
        setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
      }}
      onSignedOut={() => {
        pushToast('Signed out of session', 'info');
        void queryClient.invalidateQueries({ queryKey: ['auth'] });
      }}
    />
  );
}

function AuthenticatedStudioApp({
  user,
  brandName,
  healthStatus,
  healthError,
  isFetchingHealth,
  onRefetchHealth,
  theme,
  onToggleTheme,
  onSignedOut,
}: {
  user: PublicUserDto;
  brandName: string;
  healthStatus: string;
  healthError?: string | undefined;
  isFetchingHealth: boolean;
  onRefetchHealth: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSignedOut: () => void;
}) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [activeNav, setActiveNav] = useState<StudioNavSection>('overview');
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);

  const favoritesQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => sonoraApi.listFavorites(),
  });

  const playlistsQuery = useQuery({
    queryKey: ['playlists'],
    queryFn: () => sonoraApi.listPlaylists(),
  });

  const favoriteTrackIds = useMemo(
    () => new Set((favoritesQuery.data?.tracks ?? []).map((t) => t.id)),
    [favoritesQuery.data],
  );
  const favoriteAlbumIds = useMemo(
    () => new Set((favoritesQuery.data?.albums ?? []).map((a) => a.id)),
    [favoritesQuery.data],
  );
  const favoriteArtistIds = useMemo(
    () => new Set((favoritesQuery.data?.artists ?? []).map((a) => a.id)),
    [favoritesQuery.data],
  );

  async function handleToggleFavorite(
    entityType: FavoriteEntityType,
    entityId: string,
  ) {
    const isStarred =
      entityType === 'track'
        ? favoriteTrackIds.has(entityId)
        : entityType === 'album'
          ? favoriteAlbumIds.has(entityId)
          : favoriteArtistIds.has(entityId);

    try {
      if (isStarred) {
        await sonoraApi.unstarEntity(entityType, entityId);
        pushToast(`Removed ${entityType} from favorites`, 'info');
      } else {
        await sonoraApi.starEntity(entityType, entityId);
        pushToast(`Saved ${entityType} to favorites`, 'success');
      }
      await queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to update favorites',
        'danger',
      );
    }
  }

  async function handleAddTrackToPlaylist(playlistId: string, trackId: string) {
    try {
      await sonoraApi.addPlaylistTrack(playlistId, trackId);
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      pushToast('Added track to playlist', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to add track to playlist',
        'danger',
      );
    }
  }

  const playlists = playlistsQuery.data?.playlists ?? [];

  return (
    <PlayerProvider
      favoriteTrackIds={favoriteTrackIds}
      onToggleFavoriteTrack={(trackId) => {
        void handleToggleFavorite('track', trackId);
      }}
      onHistoryRecorded={() => {
        void queryClient.invalidateQueries({ queryKey: ['history'] });
        void queryClient.invalidateQueries({ queryKey: ['stats'] });
        void queryClient.invalidateQueries({ queryKey: ['scrobbling'] });
      }}
    >
      <StudioShellFrame
        user={user}
        brandName={brandName}
        healthStatus={healthStatus}
        healthError={healthError}
        isFetchingHealth={isFetchingHealth}
        onRefetchHealth={onRefetchHealth}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onSignedOut={onSignedOut}
        activeNav={activeNav}
        setActiveNav={setActiveNav}
        selectedArtistId={selectedArtistId}
        setSelectedArtistId={setSelectedArtistId}
        selectedAlbumId={selectedAlbumId}
        setSelectedAlbumId={setSelectedAlbumId}
        favoriteTrackIds={favoriteTrackIds}
        favoriteAlbumIds={favoriteAlbumIds}
        favoriteArtistIds={favoriteArtistIds}
        favoritesData={favoritesQuery.data}
        playlists={playlists}
        onToggleFavorite={(entityType, entityId) => {
          void handleToggleFavorite(entityType, entityId);
        }}
        onAddTrackToPlaylist={(playlistId, trackId) => {
          void handleAddTrackToPlaylist(playlistId, trackId);
        }}
      />
    </PlayerProvider>
  );
}

function StudioShellFrame({
  user,
  brandName,
  healthStatus,
  healthError,
  isFetchingHealth,
  onRefetchHealth,
  theme,
  onToggleTheme,
  onSignedOut,
  activeNav,
  setActiveNav,
  selectedArtistId,
  setSelectedArtistId,
  selectedAlbumId,
  setSelectedAlbumId,
  favoriteTrackIds,
  favoriteAlbumIds,
  favoriteArtistIds,
  favoritesData,
  playlists,
  onToggleFavorite,
  onAddTrackToPlaylist,
}: {
  user: PublicUserDto;
  brandName: string;
  healthStatus: string;
  healthError?: string | undefined;
  isFetchingHealth: boolean;
  onRefetchHealth: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSignedOut: () => void;
  activeNav: StudioNavSection;
  setActiveNav: (nav: StudioNavSection) => void;
  selectedArtistId: string | null;
  setSelectedArtistId: (id: string | null) => void;
  selectedAlbumId: string | null;
  setSelectedAlbumId: (id: string | null) => void;
  favoriteTrackIds: Set<string>;
  favoriteAlbumIds: Set<string>;
  favoriteArtistIds: Set<string>;
  favoritesData:
    | {
        tracks: Track[];
        albums: Album[];
        artists: Artist[];
      }
    | undefined;
  playlists: Playlist[];
  onToggleFavorite: (entityType: FavoriteEntityType, entityId: string) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
}) {
  const player = usePlayer();
  const isAdmin = user.roleName === 'admin';

  if (activeNav === 'design-system') {
    return (
      <div>
        <div
          className="sn-hairline-b bg-[var(--sn-bg-elevated)] px-4 py-2 text-center"
          data-theme={theme}
        >
          <Button
            variant="primary"
            onClick={() => {
              setActiveNav('overview');
            }}
          >
            ← Back to {brandName} Music Library
          </Button>
        </div>
        <GalleryView
          brandName={brandName}
          healthStatus={healthStatus}
          healthError={healthError}
          isFetchingHealth={isFetchingHealth}
          onRefetchHealth={onRefetchHealth}
          theme={theme}
          onToggleTheme={onToggleTheme}
        />
      </div>
    );
  }

  const navItems: {
    id: StudioNavSection;
    label: string;
    badge?: string | undefined;
  }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'albums', label: 'Albums' },
    { id: 'artists', label: 'Artists' },
    { id: 'search', label: 'Search' },
    {
      id: 'playlists',
      label: 'Playlists',
      badge: playlists.length > 0 ? String(playlists.length) : undefined,
    },
    { id: 'jam', label: 'Jam' },
    {
      id: 'favorites',
      label: 'Favorites',
      badge:
        favoriteTrackIds.size > 0 ? String(favoriteTrackIds.size) : undefined,
    },
    { id: 'history', label: 'History' },
    { id: 'account', label: 'API Keys' },
  ];

  if (isAdmin) {
    navItems.push({ id: 'admin', label: 'Admin' });
  }
  navItems.push({ id: 'design-system', label: 'Design System' });

  const sharedCatalogProps = {
    isAdmin,
    favoriteTrackIds,
    favoriteAlbumIds,
    favoriteArtistIds,
    onToggleFavorite,
    playlists,
    onAddTrackToPlaylist,
    onSelectArtist: (artistId: string) => {
      setSelectedArtistId(artistId);
      setActiveNav('artists');
    },
    onSelectAlbum: (albumId: string) => {
      setSelectedAlbumId(albumId);
      setActiveNav('albums');
    },
  };

  return (
    <div
      className="sn-app-shell"
      data-theme={theme}
      data-art-tint={player.artworkTint}
    >
      <header className="sn-hairline-b sticky top-0 z-20 backdrop-blur-md">
        <div className="mx-auto max-w-6xl space-y-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Cover
                title={brandName}
                subtitle="Studio"
                tint={player.artworkTint}
                size="sm"
              />
              <div>
                <h1 className="text-lg font-bold tracking-tight">
                  {brandName}
                </h1>
                <p className="sn-text-secondary text-xs">
                  Signed in as{' '}
                  <span className="font-semibold">{user.username}</span> (
                  {user.roleName})
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={onToggleTheme}>
                {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  void sonoraApi.logout().finally(() => {
                    onSignedOut();
                  });
                }}
              >
                Sign Out
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <Tabs
              ariaLabel="Sonora primary navigation"
              activeId={activeNav}
              onChange={(id) => {
                const next = id as StudioNavSection;
                setActiveNav(next);
                if (next !== 'artists') setSelectedArtistId(null);
                if (next !== 'albums') setSelectedAlbumId(null);
              }}
              items={navItems}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeNav === 'overview' ? (
          <HomeCatalogView {...sharedCatalogProps} />
        ) : activeNav === 'artists' ? (
          <ArtistsView
            {...sharedCatalogProps}
            selectedArtistId={selectedArtistId}
            onClearSelectedArtist={() => {
              setSelectedArtistId(null);
            }}
          />
        ) : activeNav === 'albums' ? (
          <AlbumsView
            {...sharedCatalogProps}
            selectedAlbumId={selectedAlbumId}
            onClearSelectedAlbum={() => {
              setSelectedAlbumId(null);
            }}
          />
        ) : activeNav === 'search' ? (
          <SearchCatalogView {...sharedCatalogProps} />
        ) : activeNav === 'playlists' ? (
          <PlaylistsView
            currentUserId={user.id}
            playlists={playlists}
            favoriteTrackIds={favoriteTrackIds}
            onToggleFavoriteTrack={(trackId) => {
              onToggleFavorite('track', trackId);
            }}
          />
        ) : activeNav === 'jam' ? (
          <JamView currentUser={user} />
        ) : activeNav === 'favorites' ? (
          <FavoritesView
            tracks={favoritesData?.tracks ?? []}
            albums={favoritesData?.albums ?? []}
            artists={favoritesData?.artists ?? []}
            onToggleFavorite={onToggleFavorite}
            onSelectAlbum={(albumId) => {
              setSelectedAlbumId(albumId);
              setActiveNav('albums');
            }}
            onSelectArtist={(artistId) => {
              setSelectedArtistId(artistId);
              setActiveNav('artists');
            }}
          />
        ) : activeNav === 'history' ? (
          <PlayHistoryView
            favoriteTrackIds={favoriteTrackIds}
            onToggleFavoriteTrack={(trackId) => {
              onToggleFavorite('track', trackId);
            }}
          />
        ) : activeNav === 'account' ? (
          <ApiKeysAccountView user={user} />
        ) : activeNav === 'admin' && isAdmin ? (
          <AdminConsoleView />
        ) : null}
      </main>
    </div>
  );
}
