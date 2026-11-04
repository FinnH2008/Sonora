import {
  type Album,
  type Artist,
  DEFAULT_APP_NAME,
  type FavoriteEntityType,
  type Playlist,
  type Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchHealth } from './api.js';
import { type PublicUserDto, sonoraApi } from './client.js';
import {
  Button,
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
  useCatalogLookup,
} from './views/CatalogViews.js';
import { JamView } from './views/JamView.js';
import {
  FavoritesView,
  PlayHistoryView,
  PlaylistsView,
} from './views/PlaylistsAndFavoritesView.js';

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
          className="sn-hairline-b bg-studio-surface px-4 py-2 text-center"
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
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const { albums, artists, tracks } = useCatalogLookup();
  const isAdmin = user.roleName === 'admin';

  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [isSyncingLibrary, setIsSyncingLibrary] = useState(false);
  const [navHistory, setNavHistory] = useState<StudioNavSection[]>([
    'overview',
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  function navigateTo(next: StudioNavSection) {
    setActiveNav(next);
    if (next !== 'artists') setSelectedArtistId(null);
    if (next !== 'albums') setSelectedAlbumId(null);
    setNavHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      if (sliced[sliced.length - 1] === next) return sliced;
      const updated = [...sliced, next];
      setHistoryIdx(updated.length - 1);
      return updated;
    });
  }

  function handleHistoryBack() {
    if (historyIdx > 0) {
      const prevIdx = historyIdx - 1;
      const target = navHistory[prevIdx];
      if (target) {
        setHistoryIdx(prevIdx);
        setActiveNav(target);
      }
    }
  }

  function handleHistoryForward() {
    if (historyIdx < navHistory.length - 1) {
      const nextIdx = historyIdx + 1;
      const target = navHistory[nextIdx];
      if (target) {
        setHistoryIdx(nextIdx);
        setActiveNav(target);
      }
    }
  }

  // Global Cmd+K / Ctrl+K shortcut to focus search bar
  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        navigateTo('search');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  async function handleQuickSync() {
    setIsSyncingLibrary(true);
    try {
      if (isAdmin && tracks.length === 0) {
        await sonoraApi.adminSeedDemoLibrary();
        pushToast('Studio Reference Library generated & scanned!', 'success');
      } else if (isAdmin) {
        const libs = await sonoraApi.adminListLibraries();
        if (libs.libraries.length > 0) {
          for (const lib of libs.libraries) {
            await sonoraApi.adminTriggerScan(lib.id, true);
          }
          pushToast('Library scan completed', 'success');
        } else {
          await sonoraApi.adminSeedDemoLibrary();
          pushToast('Studio Reference Library synced!', 'success');
        }
      }
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      onRefetchHealth();
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to sync library',
        'danger',
      );
    } finally {
      setIsSyncingLibrary(false);
    }
  }

  if (activeNav === 'design-system') {
    return (
      <div>
        <div
          className="sn-hairline-b bg-studio-surface px-4 py-2 text-center"
          data-theme={theme}
        >
          <Button
            variant="primary"
            onClick={() => {
              navigateTo('overview');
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
    { id: 'overview', label: 'Startseite' },
    {
      id: 'albums',
      label: 'Alben',
      badge: albums.length > 0 ? String(albums.length) : undefined,
    },
    {
      id: 'artists',
      label: 'Künstler',
      badge: artists.length > 0 ? String(artists.length) : undefined,
    },
    { id: 'search', label: 'Entdecken' },
    {
      id: 'playlists',
      label: 'Playlists',
      badge: playlists.length > 0 ? String(playlists.length) : undefined,
    },
    { id: 'jam', label: 'Hi-Res Radios' },
    {
      id: 'favorites',
      label: 'Titel',
      badge:
        favoriteTrackIds.size > 0
          ? String(favoriteTrackIds.size)
          : tracks.length > 0
            ? String(tracks.length)
            : undefined,
    },
    { id: 'history', label: 'Statistiken' },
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
      navigateTo('artists');
    },
    onSelectAlbum: (albumId: string) => {
      setSelectedAlbumId(albumId);
      navigateTo('albums');
    },
  };

  const activeTrackSampleRate = player.currentItem?.track.sampleRateHz
    ? `${String(Math.round((player.currentItem.track.sampleRateHz / 1000) * 10) / 10)} kHz`
    : '192 kHz';
  const bitPerfectLabel =
    player.activePreset.presetId !== 'off' && !player.isEffectBypassed
      ? `DSP ${player.activePreset.name} · ${activeTrackSampleRate}`
      : `Bit-Perfect ${activeTrackSampleRate} · USB DAC`;

  const userInitials = user.username.slice(0, 2).toUpperCase();

  return (
    <div
      className="sn-app-shell flex flex-col min-h-screen"
      data-theme={theme}
      data-art-tint={player.artworkTint}
    >
      {/* 1. TOP APP BAR (Fixed h-16 Glass Header matching Sonova HiFi Studio) */}
      <header className="fixed top-0 left-0 right-0 h-16 bg-studio-base/80 backdrop-blur-2xl border-b border-white/5 z-40 px-4 sm:px-8 flex items-center justify-between gap-3">
        {/* Left: Brand Lockup & Quick History Navigation */}
        <div className="flex items-center gap-4 sm:gap-6 shrink-0">
          <button
            type="button"
            onClick={() => {
              navigateTo('overview');
            }}
            className="flex items-center gap-2.5 cursor-pointer text-left"
          >
            <div className="w-8 h-8 rounded-lg bg-brand/15 border border-brand/30 flex items-center justify-center text-brand">
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3"
                />
              </svg>
            </div>
            <div className="flex items-baseline">
              <span className="font-bold text-base tracking-tight text-white uppercase">
                {brandName}
              </span>
              <span className="hidden sm:inline-block text-[10px] font-mono text-brand bg-brand/10 px-1.5 py-0.5 rounded ml-1.5 uppercase tracking-wider">
                Studio
              </span>
            </div>
          </button>

          <div className="hidden sm:flex items-center gap-1.5 pl-2">
            <button
              type="button"
              onClick={handleHistoryBack}
              disabled={historyIdx <= 0}
              aria-label="Navigate back"
              className="p-1.5 rounded-lg bg-white/5 text-studio-muted hover:text-white disabled:opacity-40 transition cursor-pointer"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleHistoryForward}
              disabled={historyIdx >= navHistory.length - 1}
              aria-label="Navigate forward"
              className="p-1.5 rounded-lg bg-white/5 text-studio-muted hover:text-white disabled:opacity-40 transition cursor-pointer"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Center: Command / Library Search Bar */}
        <div className="flex-1 max-w-md mx-2 sm:mx-6">
          <div className="relative flex items-center">
            <svg
              className="w-4 h-4 text-studio-muted absolute left-3.5 pointer-events-none"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              ref={searchInputRef}
              type="text"
              aria-label="Search library"
              value={globalSearchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setGlobalSearchQuery(val);
                if (activeNav !== 'search') {
                  navigateTo('search');
                }
              }}
              onFocus={() => {
                if (
                  globalSearchQuery.trim().length > 0 &&
                  activeNav !== 'search'
                ) {
                  navigateTo('search');
                }
              }}
              placeholder="Suche nach Alben, Künstlern, Titeln oder Codec (z.B. FLAC)..."
              className="w-full pl-9 pr-14 py-1.5 bg-white/5 hover:bg-white/[0.07] focus:bg-studio-surface border border-white/5 focus:border-brand/40 rounded-xl text-xs text-white placeholder-studio-muted focus:outline-none transition-all"
            />
            <kbd className="hidden sm:inline-block absolute right-2.5 px-1.5 py-0.5 text-[10px] font-mono text-studio-muted bg-white/5 rounded border border-white/10">
              ⌘K
            </kbd>
          </div>
        </div>

        {/* Right: Audio Output Indicator, Sync & User Controls */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Audio Engine Bit-Perfect / DSP Status Pill */}
          <button
            type="button"
            onClick={() => {
              if (player.currentItem) {
                player.setPlayerSheetOpen(true);
              } else {
                navigateTo('overview');
              }
            }}
            title="Audio Output & Real-Time DSP Engine"
            className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/5 border border-white/5 text-[11px] font-mono text-studio-muted hover:text-white hover:border-white/10 transition cursor-pointer"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>{bitPerfectLabel}</span>
          </button>

          {/* Library Sync / Scan Button */}
          <button
            type="button"
            disabled={isSyncingLibrary}
            onClick={() => {
              void handleQuickSync();
            }}
            title="Bibliothek scannen & synchronisieren"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-xs text-studio-light transition cursor-pointer disabled:opacity-50"
          >
            <svg
              className={`w-3.5 h-3.5 text-brand ${
                isSyncingLibrary ? 'animate-spin' : ''
              }`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            <span className="hidden sm:inline">
              {isSyncingLibrary ? 'Syncing…' : 'Sync'}
            </span>
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="hidden sm:inline-flex items-center px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-xs text-studio-muted hover:text-white transition cursor-pointer"
          >
            {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
          </button>

          {/* Sign Out Button */}
          <button
            type="button"
            onClick={() => {
              void sonoraApi.logout().finally(() => {
                onSignedOut();
              });
            }}
            className="hidden sm:inline-flex items-center px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 text-xs text-studio-muted hover:text-white transition cursor-pointer"
          >
            Sign Out
          </button>

          {/* User Avatar Circle */}
          <button
            type="button"
            onClick={() => {
              navigateTo('account');
            }}
            title={`Signed in as ${user.username} (${user.roleName})`}
            className="w-8 h-8 rounded-full bg-gradient-to-tr from-brand to-amber-200 text-studio-base font-bold text-xs flex items-center justify-center shadow-sm cursor-pointer"
          >
            {userInitials}
          </button>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE: LEFT SIDEBAR + CENTRAL DASHBOARD */}
      <div className="flex flex-1 pt-16 pb-24">
        {/* Left Navigation Sidebar (w-60 fixed on desktop) */}
        <aside
          aria-label="Studio sidebar navigation"
          className="fixed left-0 top-16 bottom-20 w-60 bg-studio-base/90 backdrop-blur-xl border-r border-white/5 z-30 hidden lg:flex flex-col justify-between py-5 px-3 select-none overflow-y-auto"
        >
          <div className="space-y-6">
            {/* Primary Navigation */}
            <nav className="space-y-0.5" aria-label="Primary studio sections">
              <button
                type="button"
                onClick={() => {
                  navigateTo('overview');
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  activeNav === 'overview'
                    ? 'bg-white/10 text-white'
                    : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                }`}
              >
                <svg
                  className={`w-4 h-4 ${
                    activeNav === 'overview' ? 'text-brand' : ''
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
                  />
                </svg>
                Startseite
              </button>

              <button
                type="button"
                onClick={() => {
                  navigateTo('search');
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                  activeNav === 'search'
                    ? 'bg-white/10 text-white font-semibold'
                    : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                }`}
              >
                <svg
                  className={`w-4 h-4 ${
                    activeNav === 'search' ? 'text-brand' : ''
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M14 10l-2 1m0 0l-2-1m2 1v2.5M20 7l-2 1m2-1l-2-1m2 1v2.5M14 4l-2-1-2 1M4 7l2-1M4 7l2 1M4 7v2.5M12 21l-2-1m2 1l2-1m-2 1v-2.5M6 18l-2-1v-2.5M18 18l2-1v-2.5"
                  />
                </svg>
                Entdecken
              </button>

              <button
                type="button"
                onClick={() => {
                  navigateTo('jam');
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                  activeNav === 'jam'
                    ? 'bg-white/10 text-white font-semibold'
                    : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                }`}
              >
                <svg
                  className={`w-4 h-4 ${
                    activeNav === 'jam' ? 'text-brand' : ''
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M5.636 18.364a9 9 0 010-12.728m12.728 0a9 9 0 010 12.728m-9.9-2.829a5 5 0 010-7.07m7.072 0a5 5 0 010 7.07M13 12a1 1 0 11-2 0 1 1 0 012 0z"
                  />
                </svg>
                Hi-Res Radios &amp; Jam
              </button>
            </nav>

            {/* Library Section */}
            <div>
              <p className="px-3 text-[10px] font-mono uppercase tracking-wider text-studio-muted mb-2">
                Meine Bibliothek
              </p>
              <nav className="space-y-0.5" aria-label="Library navigation">
                <button
                  type="button"
                  onClick={() => {
                    navigateTo('albums');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                    activeNav === 'albums'
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <svg
                      className={`w-4 h-4 ${
                        activeNav === 'albums' ? 'text-brand' : ''
                      }`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="9" strokeWidth="2" />
                      <circle cx="12" cy="12" r="3" strokeWidth="2" />
                    </svg>
                    Alben
                  </span>
                  <span className="font-mono text-[10px] text-studio-muted">
                    {String(albums.length)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('artists');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                    activeNav === 'artists'
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <svg
                      className={`w-4 h-4 ${
                        activeNav === 'artists' ? 'text-brand' : ''
                      }`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                      />
                    </svg>
                    Künstler
                  </span>
                  <span className="font-mono text-[10px] text-studio-muted">
                    {String(artists.length)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('favorites');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                    activeNav === 'favorites'
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <svg
                      className={`w-4 h-4 ${
                        activeNav === 'favorites' ? 'text-brand' : ''
                      }`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2z"
                      />
                    </svg>
                    Titel &amp; Favoriten
                  </span>
                  <span className="font-mono text-[10px] text-studio-muted">
                    {String(tracks.length)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('playlists');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                    activeNav === 'playlists'
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <svg
                      className={`w-4 h-4 ${
                        activeNav === 'playlists' ? 'text-brand' : ''
                      }`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                      />
                    </svg>
                    Playlists
                  </span>
                  <span className="font-mono text-[10px] text-studio-muted">
                    {String(playlists.length)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('history');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                    activeNav === 'history'
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <svg
                      className={`w-4 h-4 ${
                        activeNav === 'history' ? 'text-brand' : ''
                      }`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                      />
                    </svg>
                    Statistiken
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('account');
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                    activeNav === 'account'
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <svg
                      className={`w-4 h-4 ${
                        activeNav === 'account' ? 'text-brand' : ''
                      }`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
                      />
                    </svg>
                    API Keys
                  </span>
                </button>

                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('admin');
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                      activeNav === 'admin'
                        ? 'bg-white/10 text-white font-semibold'
                        : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <svg
                        className={`w-4 h-4 ${
                          activeNav === 'admin' ? 'text-brand' : ''
                        }`}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                        />
                        <circle cx="12" cy="12" r="3" strokeWidth="2" />
                      </svg>
                      Admin Studio
                    </span>
                  </button>
                ) : null}
              </nav>
            </div>

            {/* Playlists Quick List */}
            <div>
              <div className="px-3 flex items-center justify-between mb-2">
                <p className="text-[10px] font-mono uppercase tracking-wider text-studio-muted">
                  Playlists
                </p>
                <button
                  type="button"
                  onClick={() => {
                    navigateTo('playlists');
                  }}
                  aria-label="Create or manage playlists"
                  className="text-studio-muted hover:text-brand transition cursor-pointer"
                >
                  <svg
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M12 4v16m8-8H4"
                    />
                  </svg>
                </button>
              </div>
              <nav className="space-y-0.5 text-xs">
                {playlists.length > 0 ? (
                  playlists.slice(0, 4).map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        navigateTo('playlists');
                      }}
                      className="w-full text-left block px-3 py-1.5 rounded-lg text-studio-muted hover:text-white truncate transition cursor-pointer"
                    >
                      {pl.name}
                    </button>
                  ))
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        navigateTo('playlists');
                      }}
                      className="w-full text-left block px-3 py-1.5 rounded-lg text-studio-muted hover:text-white truncate transition cursor-pointer"
                    >
                      Reference Test Tracks
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateTo('playlists');
                      }}
                      className="w-full text-left block px-3 py-1.5 rounded-lg text-studio-muted hover:text-white truncate transition cursor-pointer"
                    >
                      Late Night Vinyl Rips
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateTo('playlists');
                      }}
                      className="w-full text-left block px-3 py-1.5 rounded-lg text-studio-muted hover:text-white truncate transition cursor-pointer"
                    >
                      Ambient &amp; Modern Classical
                    </button>
                  </>
                )}
              </nav>
            </div>
          </div>

          {/* Bottom Server Status Card */}
          <div className="mx-1 mt-6 p-3 rounded-xl bg-white/5 border border-white/5 text-[11px]">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-white font-medium flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Server bereit
              </span>
              <span className="font-mono text-[10px] text-studio-muted">
                v1.0
              </span>
            </div>
            <p className="text-[10px] text-studio-muted truncate mb-2">
              {brandName.toLowerCase()}.local · {user.username} ({user.roleName}
              )
            </p>
            <div className="w-full bg-white/10 h-1 rounded-full overflow-hidden mb-1">
              <div className="bg-brand h-full w-[68%] rounded-full" />
            </div>
            <div className="flex justify-between font-mono text-[10px] text-studio-muted">
              <span>Archiv</span>
              <span className="text-white/80">
                {String(tracks.length)} Titel · {String(albums.length)} Alben
              </span>
            </div>
          </div>
        </aside>

        {/* Central Content Area */}
        <main className="lg:ml-60 flex-1 px-4 sm:px-8 py-6 max-w-[1600px] w-full">
          {/* Compact / Mobile Navigation Strip */}
          <div className="mb-6 overflow-x-auto pb-1 lg:hidden">
            <Tabs
              ariaLabel="Sonora primary navigation"
              activeId={activeNav}
              onChange={(id) => {
                navigateTo(id as StudioNavSection);
              }}
              items={navItems}
            />
          </div>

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
            <SearchCatalogView
              {...sharedCatalogProps}
              externalQuery={globalSearchQuery}
              onExternalQueryChange={setGlobalSearchQuery}
            />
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
                navigateTo('albums');
              }}
              onSelectArtist={(artistId) => {
                setSelectedArtistId(artistId);
                navigateTo('artists');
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
    </div>
  );
}
