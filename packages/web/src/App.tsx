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
  Skeleton,
  Tabs,
  ToastProvider,
  useToast,
} from './design-system/components.js';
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
import { JamView, PartyGuestMobileView } from './views/JamView.js';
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
  | 'admin';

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

  const [partyInviteCode, setPartyInviteCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('party')?.trim().toUpperCase();
    return code && code.length >= 4 ? code : null;
  });
  const [showOnboardingOverlay, setShowOnboardingOverlay] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['healthz'],
    queryFn: fetchHealth,
  });

  const authQuery = useQuery({
    queryKey: ['auth', 'bootstrap'],
    queryFn: () => sonoraApi.getSessionBootstrap(),
    retry: false,
    enabled: !partyInviteCode,
  });

  useEffect(() => {
    const handleUnauthorized = () => {
      void queryClient.invalidateQueries({ queryKey: ['auth', 'bootstrap'] });
    };
    window.addEventListener('sonora:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('sonora:unauthorized', handleUnauthorized);
    };
  }, [queryClient]);

  const brandName = healthQuery.data?.appName ?? DEFAULT_APP_NAME;

  if (partyInviteCode) {
    return (
      <PartyGuestMobileView
        inviteCode={partyInviteCode}
        onExitGuestMode={() => {
          const url = new URL(window.location.href);
          url.searchParams.delete('party');
          window.history.replaceState({}, '', url.toString());
          setPartyInviteCode(null);
        }}
      />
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

  if (!bootstrap.user || showOnboardingOverlay) {
    return (
      <AuthSetupView
        brandName={brandName}
        setupRequired={bootstrap.setupRequired}
        setupTokenRequired={bootstrap.setupTokenRequired}
        initialWizardOpen={showOnboardingOverlay}
        theme={theme}
        onToggleTheme={() => {
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
        }}
        onJoinPartyCode={(code) => {
          const url = new URL(window.location.href);
          url.searchParams.set('party', code);
          window.history.replaceState({}, '', url.toString());
          setShowOnboardingOverlay(false);
          setPartyInviteCode(code);
        }}
        onAuthenticated={() => {
          setShowOnboardingOverlay(false);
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
      onRefetchHealth={() => {
        void healthQuery.refetch();
      }}
      theme={theme}
      onToggleTheme={() => {
        setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
      }}
      onOpenOnboarding={() => {
        setShowOnboardingOverlay(true);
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
  onRefetchHealth,
  theme,
  onToggleTheme,
  onOpenOnboarding,
  onSignedOut,
}: {
  user: PublicUserDto;
  brandName: string;
  onRefetchHealth: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenOnboarding: () => void;
  onSignedOut: () => void;
}) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [activeNav, setActiveNav] = useState<StudioNavSection>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('remote') === '1' ? 'jam' : 'overview';
  });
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
        onRefetchHealth={onRefetchHealth}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenOnboarding={onOpenOnboarding}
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
  onRefetchHealth,
  theme,
  onToggleTheme,
  onOpenOnboarding,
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
  onRefetchHealth: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenOnboarding: () => void;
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
    {
      id: 'jam',
      label: 'Party & Remote',
      badge: 'QR',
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
      {/* Subtle Apple Music Ambient Mesh Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-orb-float absolute -top-36 left-1/4 w-[38rem] h-[38rem] rounded-full bg-brand/[0.07] blur-[150px]" />
        <div className="sn-orb-float-slow absolute bottom-10 right-10 w-[30rem] h-[30rem] rounded-full bg-indigo-500/[0.04] blur-[140px]" />
      </div>

      {/* 1. APPLE MUSIC FULL-HEIGHT FROSTED GLASS LEFT SIDEBAR (Desktop) */}
      <aside
        aria-label="Studio sidebar navigation"
        className="sn-apple-glass fixed left-0 top-0 bottom-20 w-60 border-r border-white/[0.06] z-40 hidden lg:flex flex-col justify-between py-5 px-3.5 select-none overflow-y-auto"
      >
        <div className="space-y-4">
          {/* Brand Lockup */}
          <button
            type="button"
            onClick={() => {
              navigateTo('overview');
            }}
            className="group flex items-center gap-3 px-2 py-1 cursor-pointer text-left w-full"
          >
            <div className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-[#fa243c] to-[#ff5e78] flex items-center justify-center text-white shadow-md shadow-[#fa243c]/25 transition-transform duration-300 group-hover:scale-105 group-active:scale-95">
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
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
            <span className="font-bold text-[17px] tracking-tight text-white">
              {brandName}
            </span>
          </button>

          {/* Integrated Apple Music Sidebar Search Bar */}
          <div className="px-1">
            <div className="relative flex items-center group">
              <svg
                className="w-3.5 h-3.5 text-studio-muted group-focus-within:text-brand transition-colors absolute left-3 pointer-events-none"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.2"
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
                className="w-full pl-8 pr-8 py-1.5 bg-white/[0.06] hover:bg-white/[0.09] focus:bg-white/[0.1] border border-white/[0.07] focus:border-brand/50 rounded-lg text-[13px] text-white placeholder-studio-muted focus:outline-none transition-all duration-200"
              />
              <kbd className="absolute right-2 px-1 py-0.5 text-[9px] font-medium text-studio-muted/80 bg-white/[0.05] rounded">
                ⌘K
              </kbd>
            </div>
          </div>

          {/* 6 Core Everyday Apple Music Navigation Items */}
          <nav
            className="space-y-0.5 pt-1"
            aria-label="Primary studio sections"
          >
            <button
              type="button"
              onClick={() => {
                navigateTo('overview');
              }}
              className={`sn-nav-item w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] cursor-pointer ${
                activeNav === 'overview'
                  ? 'bg-brand text-white font-semibold shadow-sm shadow-brand/25'
                  : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
              }`}
            >
              <svg
                className={`w-4 h-4 shrink-0 ${
                  activeNav === 'overview' ? 'text-white' : 'text-brand'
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
              className={`sn-nav-item w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] cursor-pointer ${
                activeNav === 'search'
                  ? 'bg-brand text-white font-semibold shadow-sm shadow-brand/25'
                  : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
              }`}
            >
              <svg
                className={`w-4 h-4 shrink-0 ${
                  activeNav === 'search' ? 'text-white' : 'text-brand'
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

            <div className="pt-4 pb-1 px-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-studio-muted/80">
                Mediathek
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                navigateTo('albums');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] cursor-pointer ${
                activeNav === 'albums'
                  ? 'bg-brand text-white font-semibold shadow-sm shadow-brand/25'
                  : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 shrink-0 ${
                    activeNav === 'albums' ? 'text-white' : 'text-brand'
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
                <span
                  className={`sn-tabular text-[11px] ${
                    activeNav === 'albums'
                      ? 'text-white/80'
                      : 'text-studio-muted'
                  }`}
                >
                  {String(albums.length)}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('artists');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] cursor-pointer ${
                activeNav === 'artists'
                  ? 'bg-brand text-white font-semibold shadow-sm shadow-brand/25'
                  : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 shrink-0 ${
                    activeNav === 'artists' ? 'text-white' : 'text-brand'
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
                    d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                  />
                </svg>
                Künstler
              </span>
              {artists.length > 0 ? (
                <span
                  className={`sn-tabular text-[11px] ${
                    activeNav === 'artists'
                      ? 'text-white/80'
                      : 'text-studio-muted'
                  }`}
                >
                  {String(artists.length)}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('favorites');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] cursor-pointer ${
                activeNav === 'favorites'
                  ? 'bg-brand text-white font-semibold shadow-sm shadow-brand/25'
                  : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 shrink-0 ${
                    activeNav === 'favorites' ? 'text-white' : 'text-brand'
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
                <span
                  className={`sn-tabular text-[11px] ${
                    activeNav === 'favorites'
                      ? 'text-white/80'
                      : 'text-studio-muted'
                  }`}
                >
                  {String(tracks.length)}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo('playlists');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] cursor-pointer ${
                activeNav === 'playlists'
                  ? 'bg-brand text-white font-semibold shadow-sm shadow-brand/25'
                  : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 shrink-0 ${
                    activeNav === 'playlists' ? 'text-white' : 'text-brand'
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
                    d="M4 6h16M4 10h16M4 14h10M4 18h10"
                  />
                </svg>
                Playlists
              </span>
              {playlists.length > 0 ? (
                <span
                  className={`sn-tabular text-[11px] ${
                    activeNav === 'playlists'
                      ? 'text-white/80'
                      : 'text-studio-muted'
                  }`}
                >
                  {String(playlists.length)}
                </span>
              ) : null}
            </button>

            <div className="pt-4 pb-1 px-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-studio-muted/80">
                Live &amp; iPhone
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                navigateTo('jam');
              }}
              className={`sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] cursor-pointer ${
                activeNav === 'jam'
                  ? 'bg-brand text-white font-semibold shadow-sm shadow-brand/25'
                  : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
              }`}
            >
              <span className="flex items-center gap-3">
                <svg
                  className={`w-4 h-4 shrink-0 ${
                    activeNav === 'jam' ? 'text-white' : 'text-brand'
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
                    d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z"
                  />
                </svg>
                Party &amp; Remote
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  activeNav === 'jam'
                    ? 'bg-white/20 text-white'
                    : 'bg-brand/20 text-brand'
                }`}
              >
                QR
              </span>
            </button>
          </nav>
        </div>
      </aside>

      {/* 2. MINIMAL TRANSLUCENT TOP BAR */}
      <header className="sn-apple-glass fixed top-0 left-0 lg:left-60 right-0 h-14 border-b border-white/[0.05] z-30 px-4 sm:px-8 flex items-center justify-between gap-3">
        {/* Left: Mobile Brand + Back/Forward Chevrons */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              navigateTo('overview');
            }}
            className="lg:hidden flex items-center gap-2 cursor-pointer"
          >
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#fa243c] to-[#ff5e78] flex items-center justify-center text-white shadow-sm">
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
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
            <span className="font-bold text-sm tracking-tight text-white">
              {brandName}
            </span>
          </button>

          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={handleHistoryBack}
              disabled={historyIdx <= 0}
              aria-label="Navigate back"
              className="p-1.5 rounded-full text-studio-muted hover:text-white hover:bg-white/[0.07] active:scale-95 disabled:opacity-30 transition-all cursor-pointer"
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
                  strokeWidth="2.2"
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleHistoryForward}
              disabled={historyIdx >= navHistory.length - 1}
              aria-label="Navigate forward"
              className="p-1.5 rounded-full text-studio-muted hover:text-white hover:bg-white/[0.07] active:scale-95 disabled:opacity-30 transition-all cursor-pointer"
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
                  strokeWidth="2.2"
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile Search Bar (shown only below lg since lg has sidebar search) */}
        <div className="flex-1 max-w-xs mx-2 lg:hidden">
          <input
            type="text"
            aria-label="Mobile Suche"
            value={globalSearchQuery}
            onChange={(e) => {
              const val = e.target.value;
              setGlobalSearchQuery(val);
              if (activeNav !== 'search') {
                navigateTo('search');
              }
            }}
            placeholder="Alben, Künstler, Titel suchen"
            className="w-full px-3 py-1 bg-white/[0.07] border border-white/[0.08] rounded-lg text-xs text-white placeholder-studio-muted focus:outline-none focus:border-brand/50"
          />
        </div>

        {/* Right: User Profile & Settings Dropdown Menu */}
        <div
          ref={profileMenuRef}
          className="relative flex items-center gap-2 shrink-0 ml-auto"
        >
          <button
            type="button"
            aria-label="Profilmenü & Einstellungen öffnen"
            aria-expanded={profileMenuOpen}
            onClick={() => {
              setProfileMenuOpen((prev) => !prev);
            }}
            title={`Profil & Einstellungen (${user.username})`}
            className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 border border-white/[0.08] transition-all duration-200 cursor-pointer"
          >
            <span className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#fa243c] to-[#ff6b81] text-white font-semibold text-[11px] flex items-center justify-center shadow-sm">
              {userInitials}
            </span>
            <span className="hidden sm:inline text-xs font-medium text-white/90">
              {user.username}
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
              className="sn-menu-enter sn-apple-glass absolute right-0 top-11 w-64 rounded-2xl border border-white/10 shadow-2xl p-1.5 z-50 text-[13px]"
            >
              <div className="px-3 py-2 border-b border-white/[0.06] mb-1">
                <p className="font-semibold text-white truncate">
                  {user.username}
                </p>
                <p className="text-[11px] text-studio-muted truncate">
                  {user.roleName === 'admin' ? 'Administrator' : 'Mitglied'} ·{' '}
                  {String(tracks.length)} Titel
                </p>
              </div>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  navigateTo('jam');
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              >
                <span>Hi-Res Radios &amp; Jam</span>
                <span className="text-[10px] font-medium text-brand">Live</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  navigateTo('history');
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              >
                <span>Statistiken &amp; Verlauf</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  navigateTo('account');
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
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
                  className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                >
                  <span>Admin Studio &amp; Einstellungen</span>
                </button>
              ) : null}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onOpenOnboarding();
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              >
                <span>Setup-Assistent &amp; Onboarding</span>
                <span className="text-[10px] font-medium text-brand">
                  6 Schritte
                </span>
              </button>

              <div className="my-1 border-t border-white/[0.06]" />

              <button
                type="button"
                role="menuitem"
                disabled={isSyncingLibrary}
                onClick={() => {
                  setProfileMenuOpen(false);
                  void handleQuickSync();
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer disabled:opacity-50"
              >
                <span>
                  {isSyncingLibrary
                    ? 'Synchronisiere Mediathek…'
                    : 'Mediathek synchronisieren'}
                </span>
                <span className="text-[11px] font-medium text-brand">Sync</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onToggleTheme();
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              >
                <span>Darstellung wechseln</span>
                <span className="text-[11px] text-studio-muted">
                  {theme === 'dark' ? 'Hell' : 'Dunkel'}
                </span>
              </button>

              <div className="my-1 border-t border-white/[0.06]" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  void sonoraApi.logout().finally(() => {
                    onSignedOut();
                  });
                }}
                className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition cursor-pointer"
              >
                <span>Abmelden</span>
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {/* 3. MAIN APPLE MUSIC STAGE */}
      <div className="relative z-10 flex flex-1 pt-14 pb-24">
        <main className="lg:ml-60 flex-1 px-5 sm:px-10 py-6 pb-28 max-w-[1600px] w-full">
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
