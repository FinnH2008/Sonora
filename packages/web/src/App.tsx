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
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [navHistory, setNavHistory] = useState<StudioNavSection[]>([
    'overview',
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  function navigateTo(next: StudioNavSection) {
    setActiveNav(next);
    setProfileMenuOpen(false);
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

  // Global Cmd+K / Ctrl+K shortcut to focus search bar & Escape/click-outside for profile menu
  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        navigateTo('search');
      } else if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    }
    function onPointerDown(e: globalThis.MouseEvent) {
      if (
        profileMenuRef.current &&
        e.target instanceof Node &&
        !profileMenuRef.current.contains(e.target)
      ) {
        setProfileMenuOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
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
    { id: 'overview', label: 'Start' },
    { id: 'search', label: 'Suche' },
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
    {
      id: 'playlists',
      label: 'Playlists',
      badge: playlists.length > 0 ? String(playlists.length) : undefined,
    },
  ];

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

  const userInitials = user.username.slice(0, 2).toUpperCase();

  return (
    <div
      className="sn-app-shell relative flex flex-col min-h-screen overflow-x-hidden"
      data-theme={theme}
      data-art-tint={player.artworkTint}
    >
      {/* Subtle Ambient Floating Studio Glow Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-orb-float absolute -top-28 left-1/4 w-[32rem] h-[32rem] rounded-full bg-brand/[0.06] blur-[140px]" />
        <div className="sn-orb-float-slow absolute bottom-10 right-12 w-[28rem] h-[28rem] rounded-full bg-white/[0.03] blur-[130px]" />
      </div>

      {/* 1. TOP APP BAR (Clean header: Brand + Back/Forward + Search + Profile Menu) */}
      <header className="fixed top-0 left-0 right-0 h-16 bg-studio-base/85 backdrop-blur-2xl border-b border-white/5 z-40 px-4 sm:px-8 flex items-center justify-between gap-3">
        {/* Left: Brand Lockup & Quick History Navigation */}
        <div className="flex items-center gap-4 sm:gap-6 shrink-0">
          <button
            type="button"
            onClick={() => {
              navigateTo('overview');
            }}
            className="group flex items-center gap-2.5 cursor-pointer text-left"
          >
            <div className="w-8 h-8 rounded-lg bg-brand/15 border border-brand/30 flex items-center justify-center text-brand transition-transform duration-300 group-hover:scale-105 group-active:scale-95">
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
              <span className="font-bold text-base tracking-tight text-white uppercase transition-colors group-hover:text-brand">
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
              className="p-1.5 rounded-lg bg-white/5 text-studio-muted hover:text-white hover:bg-white/10 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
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
              className="p-1.5 rounded-lg bg-white/5 text-studio-muted hover:text-white hover:bg-white/10 active:scale-95 disabled:opacity-40 transition-all cursor-pointer"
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

        {/* Center: Clean Search Field */}
        <div className="flex-1 max-w-md mx-2 sm:mx-6">
          <div className="relative flex items-center group">
            <svg
              className="w-4 h-4 text-studio-muted group-focus-within:text-brand transition-colors absolute left-3.5 pointer-events-none"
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
              aria-label="Alben, Künstler, Titel suchen"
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
              placeholder="Alben, Künstler, Titel suchen"
              className="w-full pl-9 pr-14 py-1.5 bg-white/5 hover:bg-white/[0.07] focus:bg-studio-surface border border-white/5 focus:border-brand/40 rounded-xl text-xs text-white placeholder-studio-muted focus:outline-none transition-all duration-200"
            />
            <kbd className="hidden sm:inline-block absolute right-2.5 px-1.5 py-0.5 text-[10px] font-mono text-studio-muted bg-white/5 rounded border border-white/10">
              ⌘K
            </kbd>
          </div>
        </div>

        {/* Right: User Profile & Settings Dropdown Menu */}
        <div
          ref={profileMenuRef}
          className="relative flex items-center gap-2 shrink-0"
        >
          <button
            type="button"
            aria-label="Profilmenü & Einstellungen öffnen"
            aria-expanded={profileMenuOpen}
            onClick={() => {
              setProfileMenuOpen((prev) => !prev);
            }}
            title={`Profil & Einstellungen (${user.username})`}
            className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 transition-all duration-200 cursor-pointer"
          >
            <span className="w-7 h-7 rounded-full bg-gradient-to-tr from-brand to-amber-200 text-studio-base font-bold text-xs flex items-center justify-center shadow-sm">
              {userInitials}
            </span>
            <svg
              className={`w-3.5 h-3.5 text-studio-muted transition-transform duration-200 ${
                profileMenuOpen ? 'rotate-180 text-white' : ''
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
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>

          {profileMenuOpen ? (
            <div
              role="menu"
              aria-label="Einstellungen und Profilmenü"
              className="sn-menu-enter absolute right-0 top-12 w-64 rounded-2xl bg-studio-surface/95 backdrop-blur-2xl border border-white/10 shadow-2xl p-2 z-50 text-xs"
            >
              <div className="px-3 py-2 border-b border-white/5 mb-1">
                <p className="font-semibold text-white truncate">
                  {user.username}
                </p>
                <p className="text-[11px] text-studio-muted truncate">
                  {user.roleName === 'admin' ? 'Administrator' : 'Mitglied'} ·{' '}
                  {String(tracks.length)} Titel im Archiv
                </p>
              </div>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  navigateTo('jam');
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/5 transition cursor-pointer"
              >
                <span>Hi-Res Radios &amp; Jam</span>
                <span className="text-[10px] font-mono text-studio-muted">
                  Live
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  navigateTo('history');
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/5 transition cursor-pointer"
              >
                <span>Statistiken &amp; Verlauf</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  navigateTo('account');
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/5 transition cursor-pointer"
              >
                <span>API Keys &amp; Konto</span>
              </button>

              {isAdmin ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigateTo('admin');
                  }}
                  className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/5 transition cursor-pointer"
                >
                  <span>Admin Studio &amp; Einstellungen</span>
                </button>
              ) : null}

              <div className="my-1 border-t border-white/5" />

              <button
                type="button"
                role="menuitem"
                disabled={isSyncingLibrary}
                onClick={() => {
                  setProfileMenuOpen(false);
                  void handleQuickSync();
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/5 transition cursor-pointer disabled:opacity-50"
              >
                <span>
                  {isSyncingLibrary
                    ? 'Synchronisiere Bibliothek…'
                    : 'Bibliothek synchronisieren'}
                </span>
                <span className="text-[10px] font-mono text-brand">Sync</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onToggleTheme();
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/5 transition cursor-pointer"
              >
                <span>Darstellung wechseln</span>
                <span className="text-[10px] font-mono text-studio-muted">
                  {theme === 'dark' ? 'Light' : 'Dark'}
                </span>
              </button>

              <div className="my-1 border-t border-white/5" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  void sonoraApi.logout().finally(() => {
                    onSignedOut();
                  });
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 transition cursor-pointer"
              >
                <span>Abmelden</span>
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {/* 2. MAIN WORKSPACE: MINIMAL 6-ITEM LEFT SIDEBAR + CENTRAL DASHBOARD */}
      <div className="relative z-10 flex flex-1 pt-16 pb-24">
        {/* Left Navigation Sidebar (6 core everyday items only) */}
        <aside
          aria-label="Studio sidebar navigation"
          className="fixed left-0 top-16 bottom-20 w-56 bg-studio-base/90 backdrop-blur-xl border-r border-white/5 z-30 hidden lg:flex flex-col justify-between py-6 px-3 select-none overflow-y-auto"
        >
          <nav className="space-y-1" aria-label="Primary studio sections">
            <button
              type="button"
              onClick={() => {
                navigateTo('overview');
              }}
              className={`sn-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs cursor-pointer ${
                activeNav === 'overview'
                  ? 'bg-white/10 text-white font-semibold shadow-sm'
                  : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
              }`}
            >
              <svg
                className={`w-4 h-4 transition-transform duration-200 ${
                  activeNav === 'overview' ? 'text-brand scale-110' : ''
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
              Start
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('search');
              }}
              className={`sn-nav-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs cursor-pointer ${
                activeNav === 'search'
                  ? 'bg-white/10 text-white font-semibold shadow-sm'
                  : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
              }`}
            >
              <svg
                className={`w-4 h-4 transition-transform duration-200 ${
                  activeNav === 'search' ? 'text-brand scale-110' : ''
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
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              Suche
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('albums');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs cursor-pointer ${
                activeNav === 'albums'
                  ? 'bg-white/10 text-white font-semibold shadow-sm'
                  : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 transition-transform duration-200 ${
                    activeNav === 'albums' ? 'text-brand scale-110' : ''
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
              {albums.length > 0 ? (
                <span className="font-mono text-[10px] text-studio-muted">
                  {String(albums.length)}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('artists');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs cursor-pointer ${
                activeNav === 'artists'
                  ? 'bg-white/10 text-white font-semibold shadow-sm'
                  : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 transition-transform duration-200 ${
                    activeNav === 'artists' ? 'text-brand scale-110' : ''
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
              {artists.length > 0 ? (
                <span className="font-mono text-[10px] text-studio-muted">
                  {String(artists.length)}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('favorites');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs cursor-pointer ${
                activeNav === 'favorites'
                  ? 'bg-white/10 text-white font-semibold shadow-sm'
                  : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 transition-transform duration-200 ${
                    activeNav === 'favorites' ? 'text-brand scale-110' : ''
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
                Titel
              </span>
              {tracks.length > 0 ? (
                <span className="font-mono text-[10px] text-studio-muted">
                  {String(tracks.length)}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('playlists');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs cursor-pointer ${
                activeNav === 'playlists'
                  ? 'bg-white/10 text-white font-semibold shadow-sm'
                  : 'text-studio-muted hover:text-white hover:bg-white/5 font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 transition-transform duration-200 ${
                    activeNav === 'playlists' ? 'text-brand scale-110' : ''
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
              {playlists.length > 0 ? (
                <span className="font-mono text-[10px] text-studio-muted">
                  {String(playlists.length)}
                </span>
              ) : null}
            </button>
          </nav>
        </aside>

        {/* Central Content Area (leaves dedicated bottom padding for the fixed h-20 player bar) */}
        <main className="lg:ml-56 flex-1 px-4 sm:px-8 py-6 pb-28 max-w-[1600px] w-full">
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

          <div
            key={`${activeNav}-${selectedAlbumId ?? ''}-${selectedArtistId ?? ''}`}
            className="sn-page-enter"
          >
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
          </div>
        </main>
      </div>
    </div>
  );
}
