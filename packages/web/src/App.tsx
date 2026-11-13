import {
  type Album,
  type Artist,
  DEFAULT_APP_NAME,
  type FavoriteEntityType,
  type Playlist,
  type Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fetchHealth } from './api.js';
import { type PublicUserDto, sonoraApi } from './client.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import {
  formatTrackHiResBadge,
  HiResBadge,
  isTrackHiRes,
  Skeleton,
  Tabs,
  ToastProvider,
  useToast,
} from './design-system/components.js';
import type { ThemeMode } from './design-system/theme.js';
import { PlayerProvider, usePlayer } from './player/PlayerContext.js';
import { loadUiPrefs, saveUiPrefs } from './prefs.js';
import { resolvePlayerShortcut } from './shortcuts.js';
import {
  AlbumsView,
  ArtistsView,
  FolderBrowserView,
  HomeCatalogView,
  SearchCatalogView,
  useCatalogLookup,
} from './views/CatalogViews.js';
import { TitlesView } from './views/TitlesView.js';

// Heavy secondary views are split into their own chunks and loaded on demand.
const AdminConsoleView = lazy(async () => ({
  default: (await import('./views/AccountAndAdminView.js')).AdminConsoleView,
}));
const ApiKeysAccountView = lazy(async () => ({
  default: (await import('./views/AccountAndAdminView.js')).ApiKeysAccountView,
}));
const AuthSetupView = lazy(async () => ({
  default: (await import('./views/AuthSetupView.js')).AuthSetupView,
}));
const JamView = lazy(async () => ({
  default: (await import('./views/JamView.js')).JamView,
}));
const PartyGuestMobileView = lazy(async () => ({
  default: (await import('./views/JamView.js')).PartyGuestMobileView,
}));
const PlayHistoryView = lazy(async () => ({
  default: (await import('./views/PlaylistsAndFavoritesView.js'))
    .PlayHistoryView,
}));
const PlaylistsView = lazy(async () => ({
  default: (await import('./views/PlaylistsAndFavoritesView.js')).PlaylistsView,
}));

function ViewFallback() {
  return (
    <div
      className="space-y-4 p-4"
      role="status"
      aria-label="Ansicht wird geladen"
    >
      <Skeleton className="h-10 w-56" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export type StudioNavSection =
  | 'overview'
  | 'artists'
  | 'albums'
  | 'folders'
  | 'search'
  | 'playlists'
  | 'jam'
  | 'remote'
  | 'favorites'
  | 'history'
  | 'account'
  | 'admin';

export interface StudioBreadcrumbInfo {
  category: string;
  sectionLabel: string;
  detailLabel: string | null;
}

const SECTION_META: Record<
  StudioNavSection,
  { category: string; label: string; subtitle: string }
> = {
  overview: {
    category: 'Entdecken',
    label: 'Start',
    subtitle: 'Studio-Übersicht & Empfehlungen',
  },
  search: {
    category: 'Entdecken',
    label: 'Suche',
    subtitle: 'Echtzeit-Katalogsuche',
  },
  albums: {
    category: 'Mediathek',
    label: 'Alben',
    subtitle: 'Master-Releases & Cover-Art',
  },
  artists: {
    category: 'Mediathek',
    label: 'Künstler',
    subtitle: 'Diskografien & Mitwirkende',
  },
  folders: {
    category: 'Mediathek',
    label: 'Ordner',
    subtitle: 'Verzeichnisstruktur & Dateibrowser',
  },
  favorites: {
    category: 'Mediathek',
    label: 'Titel',
    subtitle: 'Alle Titel & Favoriten',
  },
  playlists: {
    category: 'Mediathek',
    label: 'Playlists',
    subtitle: 'Kuratierte Sammlungen',
  },
  history: {
    category: 'Mediathek',
    label: 'Hörverlauf',
    subtitle: 'Statistiken & Scrobbling',
  },
  jam: {
    category: 'Live & Studio',
    label: 'Party-Modus',
    subtitle: 'QR-Code Gästeliste, Song-Wünsche & Limits',
  },
  remote: {
    category: 'Live & Studio',
    label: 'Admin Remote',
    subtitle: 'Anlage, Lautstärke, DSP-Klang & Warteschlange steuern',
  },
  account: {
    category: 'Konto',
    label: 'API Keys & Konto',
    subtitle: 'Subsonic-Zugang & Sicherheit',
  },
  admin: {
    category: 'System',
    label: 'Admin Studio',
    subtitle: 'Server, Bibliotheken & Benutzer',
  },
};

export function resolveStudioBreadcrumb(
  activeNav: StudioNavSection,
  options?: {
    selectedAlbumTitle?: string | null | undefined;
    selectedArtistName?: string | null | undefined;
  },
): StudioBreadcrumbInfo {
  const meta = SECTION_META[activeNav];
  let detailLabel: string | null = null;
  if (activeNav === 'albums' && options?.selectedAlbumTitle) {
    detailLabel = options.selectedAlbumTitle;
  } else if (activeNav === 'artists' && options?.selectedArtistName) {
    detailLabel = options.selectedArtistName;
  }
  return {
    category: meta.category,
    sectionLabel: meta.label,
    detailLabel,
  };
}

export function pushNavigationHistory(
  history: readonly StudioNavSection[],
  currentIndex: number,
  nextSection: StudioNavSection,
): { history: StudioNavSection[]; index: number } {
  const safeSlice = history.slice(0, Math.max(0, currentIndex) + 1);
  if (safeSlice[safeSlice.length - 1] === nextSection) {
    return {
      history: [...safeSlice],
      index: Math.max(0, safeSlice.length - 1),
    };
  }
  const updated = [...safeSlice, nextSection];
  return {
    history: updated,
    index: updated.length - 1,
  };
}

export type ProfileMenuAction = 'account' | 'admin' | 'sync' | 'logout';

export function resolveProfileMenuItems(
  isAdmin: boolean,
): ReadonlyArray<ProfileMenuAction> {
  return isAdmin
    ? ['account', 'admin', 'sync', 'logout']
    : ['account', 'logout'];
}

export default function App() {
  return (
    <ToastProvider>
      <ErrorBoundary fallbackTitle="Sonora Studio konnte nicht gestartet werden">
        <SonoraStudioRoot />
      </ErrorBoundary>
    </ToastProvider>
  );
}

function SonoraStudioRoot() {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [theme, setTheme] = useState<ThemeMode>(() => loadUiPrefs().theme);
  useEffect(() => {
    saveUiPrefs({ theme });
    // Portal-like surfaces (mini player, sheets, body) live outside the shell wrapper.
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const [partyInviteCode, setPartyInviteCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('party')?.trim().toUpperCase();
    return code && code.length >= 4 ? code : null;
  });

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
      <ErrorBoundary
        fallbackTitle="Party-Gastmodus konnte nicht geladen werden"
        resetKey={partyInviteCode}
      >
        <Suspense fallback={<ViewFallback />}>
          <PartyGuestMobileView
            inviteCode={partyInviteCode}
            onExitGuestMode={() => {
              const url = new URL(window.location.href);
              url.searchParams.delete('party');
              window.history.replaceState({}, '', url.toString());
              setPartyInviteCode(null);
            }}
          />
        </Suspense>
      </ErrorBoundary>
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
      <ErrorBoundary fallbackTitle="Anmeldung konnte nicht geladen werden">
        <Suspense fallback={<ViewFallback />}>
          <AuthSetupView
            brandName={brandName}
            setupRequired={bootstrap.setupRequired}
            setupTokenRequired={bootstrap.setupTokenRequired}
            theme={theme}
            onToggleTheme={() => {
              setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
            }}
            onJoinPartyCode={(code) => {
              const url = new URL(window.location.href);
              url.searchParams.set('party', code);
              window.history.replaceState({}, '', url.toString());
              setPartyInviteCode(code);
            }}
            onAuthenticated={() => {
              void queryClient.invalidateQueries({ queryKey: ['auth'] });
              void queryClient.invalidateQueries({ queryKey: ['catalog'] });
            }}
          />
        </Suspense>
      </ErrorBoundary>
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
      onSignedOut={() => {
        pushToast('Von der Sitzung abgemeldet', 'info');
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
  onSignedOut,
}: {
  user: PublicUserDto;
  brandName: string;
  onRefetchHealth: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSignedOut: () => void;
}) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [activeNav, setActiveNav] = useState<StudioNavSection>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('remote') === '1' ? 'remote' : 'overview';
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
        pushToast('Aus den Favoriten entfernt', 'info');
      } else {
        await sonoraApi.starEntity(entityType, entityId);
        pushToast('Zu Favoriten hinzugefügt', 'success');
      }
      await queryClient.invalidateQueries({ queryKey: ['favorites'] });
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Favoriten konnten nicht aktualisiert werden',
        'danger',
      );
    }
  }

  async function handleAddTrackToPlaylist(playlistId: string, trackId: string) {
    try {
      await sonoraApi.addPlaylistTrack(playlistId, trackId);
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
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

  const playlists = playlistsQuery.data?.playlists ?? [];

  return (
    <PlayerProvider
      favoriteTrackIds={favoriteTrackIds}
      onToggleFavoriteTrack={(trackId) => {
        void handleToggleFavorite('track', trackId);
      }}
      onHistoryRecorded={() => {
        void queryClient.invalidateQueries({ queryKey: ['history'] });
        void queryClient.invalidateQueries({
          queryKey: ['catalog', 'continue-listening'],
        });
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

interface NavDescriptor {
  id: StudioNavSection;
  label: string;
  badge?: string | undefined;
  isAccentBadge?: boolean | undefined;
  icon: (active: boolean) => ReactNode;
}

function StudioShellFrame({
  user,
  brandName,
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
  const isAdmin = user.roleName === 'admin';

  const [selectedLibraryId, setSelectedLibraryId] = useState<
    string | undefined
  >(undefined);
  const librariesQuery = useQuery({
    queryKey: ['catalog', 'libraries'],
    queryFn: () => sonoraApi.listLibraries(),
  });
  const libraries = librariesQuery.data?.libraries ?? [];

  useEffect(() => {
    if (
      selectedLibraryId &&
      librariesQuery.data &&
      !librariesQuery.data.libraries.some((lib) => lib.id === selectedLibraryId)
    ) {
      setSelectedLibraryId(undefined);
    }
  }, [librariesQuery.data, selectedLibraryId]);

  const { albums, artists, tracks, albumById, artistById } =
    useCatalogLookup(selectedLibraryId);

  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [isSyncingLibrary, setIsSyncingLibrary] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    () => loadUiPrefs().isSidebarCollapsed,
  );
  useEffect(() => {
    saveUiPrefs({ isSidebarCollapsed });
  }, [isSidebarCollapsed]);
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
      const nextState = pushNavigationHistory(prev, historyIdx, next);
      setHistoryIdx(nextState.index);
      return nextState.history;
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

  // Always points at the freshest closures so the global listeners below can be registered exactly once.
  const shortcutHandlersRef = useRef({
    navigateTo,
    isSidebarCollapsed,
    player,
  });
  shortcutHandlersRef.current = { navigateTo, isSidebarCollapsed, player };

  // Global shortcuts: Cmd/Ctrl+K search, Cmd/Ctrl+B sidebar, Escape/click-outside for profile menu,
  // plus player keys (Space, M, Arrow left/right) when no editable control has focus.
  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      const handlers = shortcutHandlersRef.current;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (handlers.isSidebarCollapsed) {
          setIsSidebarCollapsed(false);
        }
        searchInputRef.current?.focus();
        handlers.navigateTo('search');
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const action = resolvePlayerShortcut(e.key, e.target);
        if (!action) return;
        e.preventDefault();
        const { player: p } = handlers;
        if (action === 'toggle-play') p.togglePlayPause();
        else if (action === 'toggle-mute') p.toggleMute();
        else if (action === 'seek-back')
          p.seekToSeconds(p.getPositionSec() - 5);
        else p.seekToSeconds(p.getPositionSec() + 5);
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
  }, []);

  async function handleQuickSync() {
    setIsSyncingLibrary(true);
    try {
      if (isAdmin) {
        const libs = await sonoraApi.adminListLibraries();
        let targetLibraries = libs.libraries.filter((l) => l.isEnabled);

        if (libs.libraries.length === 0) {
          const discovered = await sonoraApi.adminDiscoverFsRoots();
          const candidateRoots = discovered.roots.filter(
            (root) =>
              root.exists && root.readable && !root.alreadyRegisteredLibraryId,
          );
          const audioRoots = candidateRoots.filter(
            (root) => root.audioFileCount > 0,
          );
          const toRegister =
            audioRoots.length > 0 ? audioRoots : candidateRoots.slice(0, 1);

          if (toRegister.length > 0) {
            const created = [];
            for (const root of toRegister) {
              const res = await sonoraApi.adminCreateLibrary({
                name: root.label,
                rootPath: root.path,
                isEnabled: true,
              });
              created.push(res.library);
            }
            targetLibraries = created;
          } else {
            const fallback = await sonoraApi.adminCreateLibrary({
              name: 'Hauptmediathek',
              rootPath: '.',
              isEnabled: true,
            });
            targetLibraries = [fallback.library];
          }
        } else if (targetLibraries.length === 0) {
          pushToast(
            'Alle Mediatheken sind derzeit deaktiviert – aktiviere mindestens eine im Admin Studio.',
            'info',
          );
          return;
        }

        let totalAdded = 0;
        let totalScanned = 0;
        for (const lib of targetLibraries) {
          const res = await sonoraApi.adminTriggerScan(lib.id, true);
          totalAdded += res.scanRun?.tracksAdded ?? 0;
          totalScanned += res.scanRun?.filesScanned ?? 0;
        }
        pushToast(
          totalScanned > 0
            ? `Mediathek synchronisiert (${String(totalScanned)} Dateien geprüft, +${String(totalAdded)} neu)`
            : 'Mediathek geprüft – lege Audiodateien in /music oder mounte ein zusätzliches Volume',
          'success',
        );
      }
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      onRefetchHealth();
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Synchronisierung der Mediathek fehlgeschlagen',
        'danger',
      );
    } finally {
      setIsSyncingLibrary(false);
    }
  }

  const discoverNavItems: NavDescriptor[] = [
    {
      id: 'overview',
      label: 'Start',
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
      ),
    },
    {
      id: 'search',
      label: 'Suche',
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
      ),
    },
  ];

  const libraryNavItems: NavDescriptor[] = [
    {
      id: 'albums',
      label: 'Alben',
      badge: albums.length > 0 ? String(albums.length) : undefined,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
          }`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" strokeWidth="2" />
          <circle cx="12" cy="12" r="3" strokeWidth="2" />
        </svg>
      ),
    },
    {
      id: 'artists',
      label: 'Künstler',
      badge: artists.length > 0 ? String(artists.length) : undefined,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
      ),
    },
    {
      id: 'folders',
      label: 'Ordner',
      badge: libraries.length > 0 ? String(libraries.length) : undefined,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
            d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
          />
        </svg>
      ),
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
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
      ),
    },
    {
      id: 'playlists',
      label: 'Playlists',
      badge: playlists.length > 0 ? String(playlists.length) : undefined,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
      ),
    },
    {
      id: 'history',
      label: 'Hörverlauf',
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      ),
    },
  ];

  const studioLiveNavItems: NavDescriptor[] = [
    {
      id: 'jam',
      label: 'Party-Modus',
      badge: 'QR',
      isAccentBadge: true,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
      ),
    },
    {
      id: 'remote',
      label: 'Admin Remote',
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active ? 'text-[var(--sn-accent-contrast)] scale-105' : 'text-brand'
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
            d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
          />
        </svg>
      ),
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Admin Studio',
            icon: (active: boolean) => (
              <svg
                className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
                  active
                    ? 'text-[var(--sn-accent-contrast)] scale-105'
                    : 'text-brand'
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
            ),
          },
        ]
      : []),
  ];

  const allMobileNavItems = [
    ...discoverNavItems,
    ...libraryNavItems,
    ...studioLiveNavItems,
  ];

  const topDockItems = [
    discoverNavItems[0],
    libraryNavItems[0],
    libraryNavItems[1],
    libraryNavItems[2],
    libraryNavItems[3],
    studioLiveNavItems[0],
    studioLiveNavItems[1],
  ].filter((item): item is NavDescriptor => item !== undefined);

  const libraryNavIds = new Set<StudioNavSection>(
    libraryNavItems.map((item) => item.id),
  );
  const isLibraryNavActive = libraryNavIds.has(activeNav);
  const showLibrarySwitcher =
    libraries.length > 0 &&
    (activeNav === 'overview' || activeNav === 'search' || isLibraryNavActive);
  const bottomTabs: {
    id: StudioNavSection;
    label: string;
    match: StudioNavSection[];
  }[] = [
    { id: 'overview', label: 'Start', match: ['overview'] },
    { id: 'search', label: 'Suche', match: ['search'] },
    {
      id: 'albums',
      label: 'Mediathek',
      match: [...libraryNavIds],
    },
    { id: 'jam', label: 'Party', match: ['jam'] },
    { id: 'remote', label: 'Remote', match: ['remote'] },
  ];

  const selectedAlbumObj = selectedAlbumId
    ? albumById.get(selectedAlbumId)
    : undefined;
  const selectedArtistObj = selectedArtistId
    ? artistById.get(selectedArtistId)
    : undefined;

  const breadcrumb = resolveStudioBreadcrumb(activeNav, {
    selectedAlbumTitle: selectedAlbumObj?.title ?? null,
    selectedArtistName: selectedArtistObj?.name ?? null,
  });

  const sharedCatalogProps = {
    isAdmin,
    libraryId: selectedLibraryId,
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
    onOpenFolders: () => {
      navigateTo('folders');
    },
    onOpenAdmin: isAdmin
      ? () => {
          navigateTo('admin');
        }
      : undefined,
  };

  const userInitials = user.username.slice(0, 2).toUpperCase();
  const currentPlayingTrack = player.currentItem?.track ?? null;

  function renderSidebarNavButton(item: NavDescriptor) {
    const isActive = activeNav === item.id;

    return (
      <button
        key={item.id}
        type="button"
        title={isSidebarCollapsed ? item.label : undefined}
        aria-label={isSidebarCollapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          navigateTo(item.id);
        }}
        className={`sn-nav-item relative w-full flex items-center ${
          isSidebarCollapsed
            ? 'justify-center px-2 py-2.5'
            : 'justify-between px-3 py-2.5'
        } rounded-xl text-[13px] cursor-pointer group select-none ${
          isActive
            ? 'text-[var(--sn-accent-contrast)] font-semibold'
            : 'text-studio-light/85 hover:text-white hover:bg-white/[0.06] font-medium'
        }`}
      >
        {/* Spring-Animated Sliding Active Pill */}
        {isActive ? (
          <motion.span
            layoutId="sn-sidebar-active-pill"
            aria-hidden="true"
            className="sn-sidebar-active-pill pointer-events-none absolute inset-0 rounded-xl"
            transition={{
              type: 'spring',
              stiffness: 380,
              damping: 32,
              mass: 0.8,
            }}
          />
        ) : null}

        <span
          className={`relative z-10 flex items-center ${
            isSidebarCollapsed ? 'justify-center' : 'gap-3 min-w-0'
          }`}
        >
          {item.icon(isActive)}
          {!isSidebarCollapsed ? (
            <span className="truncate tracking-[-0.01em]">{item.label}</span>
          ) : null}
        </span>

        {!isSidebarCollapsed && item.badge ? (
          <span
            className={`relative z-10 sn-tabular shrink-0 ${
              item.isAccentBadge
                ? `rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    isActive
                      ? 'bg-white/20 text-[var(--sn-accent-contrast)]'
                      : 'bg-brand/20 text-brand'
                  }`
                : `text-[11px] ${
                    isActive
                      ? 'text-[var(--sn-accent-contrast)]/85'
                      : 'text-studio-muted'
                  }`
            }`}
          >
            {item.badge}
          </span>
        ) : null}
      </button>
    );
  }

  return (
    <div
      className="sn-app-shell relative flex flex-col min-h-screen overflow-x-hidden"
      data-theme={theme}
      data-art-tint={player.artworkTint}
    >
      {/* Subtle Apple Music Ambient Mesh Glow (Zero-Filter Radial Gradients) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-ambient-orb-primary absolute -top-36 left-1/4 w-[38rem] h-[38rem] rounded-full" />
        <div className="sn-ambient-orb-secondary absolute bottom-10 right-10 w-[30rem] h-[30rem] rounded-full" />
      </div>

      {/* 1. LUXURY SPRING-ANIMATED STUDIO SIDEBAR (Desktop) */}
      <motion.aside
        aria-label="Studio-Seitenleiste"
        initial={false}
        animate={{ width: isSidebarCollapsed ? 80 : 264 }}
        transition={{
          type: 'spring',
          stiffness: 360,
          damping: 34,
          mass: 0.85,
        }}
        className="sn-sidebar-luxury fixed left-0 top-0 bottom-20 z-40 hidden lg:flex flex-col justify-between py-4 px-3 select-none overflow-y-auto overflow-x-hidden"
      >
        <div className="space-y-4">
          {/* Brand Lockup & Collapsible Rail Toggle */}
          <div
            className={`flex items-center ${
              isSidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'
            } pt-0.5`}
          >
            <button
              type="button"
              onClick={() => {
                navigateTo('overview');
              }}
              title={brandName}
              className="group flex items-center gap-3 py-1 cursor-pointer text-left min-w-0"
            >
              <div className="relative shrink-0">
                <img
                  src="/sonora-logo.png"
                  alt={`${brandName} Logo`}
                  className="w-8 h-8 rounded-[10px] object-cover shadow-md border border-white/15 transition-transform duration-300 group-hover:scale-105 group-active:scale-95 shrink-0"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-0.5 rounded-[12px] bg-gradient-to-tr from-brand/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 -z-10 blur-[2px]"
                />
              </div>
              {!isSidebarCollapsed ? (
                <div className="min-w-0">
                  <span className="block font-bold text-[16px] leading-tight tracking-tight text-white truncate">
                    {brandName}
                  </span>
                  <span className="block text-[10px] font-medium tracking-wide text-studio-muted/85 truncate">
                    Audio Studio
                  </span>
                </div>
              ) : null}
            </button>

            {!isSidebarCollapsed ? (
              <button
                type="button"
                onClick={() => {
                  setIsSidebarCollapsed(true);
                }}
                aria-label="Seitenleiste einklappen"
                title="Seitenleiste einklappen (⌘B)"
                className="p-1.5 rounded-lg text-studio-muted hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all cursor-pointer shrink-0"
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
                    d="M11 19l-7-7 7-7m8 14l-7-7 7-7"
                  />
                </svg>
              </button>
            ) : null}
          </div>

          {isSidebarCollapsed ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setIsSidebarCollapsed(false);
                }}
                aria-label="Seitenleiste ausklappen"
                title="Seitenleiste ausklappen (⌘B)"
                className="p-1.5 rounded-lg text-studio-muted hover:text-white hover:bg-white/[0.07] active:scale-95 transition-all cursor-pointer"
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
                    d="M13 5l7 7-7 7M5 5l7 7-7 7"
                  />
                </svg>
              </button>
            </div>
          ) : null}

          {/* Integrated Luxury Command Search Bar */}
          {!isSidebarCollapsed ? (
            <div className="px-0.5">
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
                  className="w-full pl-8 pr-12 py-2 bg-white/[0.055] hover:bg-white/[0.085] focus:bg-white/[0.1] border border-white/[0.08] focus:border-brand/55 rounded-xl text-[13px] text-white placeholder-studio-muted focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all duration-200"
                />
                {globalSearchQuery.length > 0 ? (
                  <button
                    type="button"
                    aria-label="Suchfeld leeren"
                    onClick={() => {
                      setGlobalSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2 p-1 rounded-md text-studio-muted hover:text-white hover:bg-white/10 transition cursor-pointer"
                  >
                    <svg
                      className="w-3 h-3"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2.2"
                        d="M6 18L18 6M6 6l12 12"
                      />
                    </svg>
                  </button>
                ) : (
                  <kbd className="pointer-events-none absolute right-2.5 px-1.5 py-0.5 text-[9px] font-medium text-studio-muted/85 bg-white/[0.06] border border-white/[0.06] rounded-md">
                    ⌘K
                  </kbd>
                )}
              </div>
            </div>
          ) : null}

          {/* Primary Studio Sections with Gliding Spring Indicator */}
          <nav className="space-y-4 pt-1" aria-label="Hauptbereiche">
            {/* Group 1: Entdecken */}
            <div className="space-y-0.5">
              {!isSidebarCollapsed ? (
                <div className=" pb-1 px-3 flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider text-studio-muted/75">
                    Entdecken
                  </span>
                </div>
              ) : null}
              {discoverNavItems.map(renderSidebarNavButton)}
            </div>

            {/* Group 2: Mediathek */}
            <div className="space-y-0.5">
              {!isSidebarCollapsed ? (
                <div className="pt-1 pb-1 px-3 flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wider text-studio-muted/75">
                    Mediathek
                  </span>
                  {tracks.length > 0 ? (
                    <span className="sn-tabular text-[10px] text-studio-muted/60">
                      {String(tracks.length)} Titel
                    </span>
                  ) : null}
                </div>
              ) : (
                <div className="mx-3 my-2 border-t border-white/[0.06]" />
              )}
              {libraryNavItems.map(renderSidebarNavButton)}
            </div>

            {/* Group 3: Live & Studio */}
            <div className="space-y-0.5">
              {!isSidebarCollapsed ? (
                <div className="pt-1 pb-1 px-3">
                  <span className="text-[10px] font-semibold tracking-wider text-studio-muted/75">
                    Live &amp; Studio
                  </span>
                </div>
              ) : (
                <div className="mx-3 my-2 border-t border-white/[0.06]" />
              )}
              {studioLiveNavItems.map(renderSidebarNavButton)}
            </div>
          </nav>
        </div>

        {/* Bottom Studio Signal & Quick-Sync Dock */}
        <div className="pt-3 mt-3 border-t border-white/[0.06]">
          {!isSidebarCollapsed ? (
            <div className="rounded-2xl bg-white/[0.035] border border-white/[0.07] p-2.5 space-y-2">
              {currentPlayingTrack ? (
                <button
                  type="button"
                  onClick={() => {
                    if (currentPlayingTrack.albumId) {
                      setSelectedAlbumId(currentPlayingTrack.albumId);
                      navigateTo('albums');
                    } else {
                      navigateTo('overview');
                    }
                  }}
                  className="w-full flex items-center justify-between gap-2 text-left group cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-brand">
                        {player.isPlaying ? 'Aktiv im Stream' : 'Pausiert'}
                      </span>
                      {isTrackHiRes(currentPlayingTrack) ? (
                        <HiResBadge
                          active={player.isPlaying}
                          label={formatTrackHiResBadge(currentPlayingTrack)}
                        />
                      ) : null}
                    </div>
                    <p className="text-xs font-semibold text-white truncate mt-0.5 group-hover:text-brand transition-colors">
                      {currentPlayingTrack.title}
                    </p>
                  </div>
                  {player.isPlaying ? (
                    <div
                      className="flex items-end gap-0.5 h-3.5 shrink-0 px-1"
                      aria-hidden="true"
                    >
                      <span className="w-0.5 bg-brand rounded-full eq-bar-1" />
                      <span className="w-0.5 bg-brand rounded-full eq-bar-2" />
                      <span className="w-0.5 bg-brand rounded-full eq-bar-3" />
                    </div>
                  ) : null}
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-white/90 truncate">
                      Studio-Katalog
                    </p>
                    <p className="sn-tabular text-[10px] text-studio-muted truncate">
                      {String(albums.length)} Alben · {String(artists.length)}{' '}
                      Künstler
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSyncingLibrary}
                    onClick={() => {
                      void handleQuickSync();
                    }}
                    title="Mediathek synchronisieren"
                    className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-semibold text-white/90 hover:text-white transition cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {isSyncingLibrary ? 'Sync…' : 'Sync'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={isSyncingLibrary}
                onClick={() => {
                  void handleQuickSync();
                }}
                aria-label="Mediathek synchronisieren"
                title="Mediathek synchronisieren"
                className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.07] text-studio-muted hover:text-white transition cursor-pointer disabled:opacity-50"
              >
                <svg
                  className={`w-4 h-4 ${isSyncingLibrary ? 'animate-spin text-brand' : ''}`}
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
              </button>
            </div>
          )}
        </div>
      </motion.aside>

      {/* 2. LUXURY TRANSLUCENT TOP BAR WITH CONTEXTUAL BREADCRUMB & QUICK-NAV DOCK */}
      <header
        className={`sn-topbar-luxury fixed top-0 left-0 ${
          isSidebarCollapsed ? 'lg:left-20' : 'lg:left-[264px]'
        } right-0 h-14 z-30 px-4 sm:px-8 flex items-center justify-between gap-3 transition-[left] duration-300 ease-out`}
      >
        {/* Left: Mobile Brand + History Capsule + Contextual Breadcrumb Trail */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              navigateTo('overview');
            }}
            className="lg:hidden flex items-center gap-2 cursor-pointer shrink-0"
          >
            <img
              src="/sonora-logo.png"
              alt={`${brandName} Logo`}
              className="w-7 h-7 rounded-lg object-cover shadow-sm border border-white/10 shrink-0"
            />
            <span className="font-bold text-sm tracking-tight text-white">
              {brandName}
            </span>
          </button>

          {/* Glass History Back/Forward Capsule */}
          <div className="hidden sm:inline-flex items-center rounded-full bg-white/[0.045] border border-white/[0.08] p-0.5 shrink-0">
            <button
              type="button"
              onClick={handleHistoryBack}
              disabled={historyIdx <= 0}
              aria-label="Zurück navigieren"
              title="Zurück"
              className="p-1.5 rounded-full text-studio-muted hover:text-white hover:bg-white/[0.08] active:scale-92 disabled:opacity-30 transition-all cursor-pointer"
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
                  strokeWidth="2.2"
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </button>
            <span
              aria-hidden="true"
              className="w-px h-3.5 bg-white/[0.08] mx-0.5"
            />
            <button
              type="button"
              onClick={handleHistoryForward}
              disabled={historyIdx >= navHistory.length - 1}
              aria-label="Vorwärts navigieren"
              title="Vorwärts"
              className="p-1.5 rounded-full text-studio-muted hover:text-white hover:bg-white/[0.08] active:scale-92 disabled:opacity-30 transition-all cursor-pointer"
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
                  strokeWidth="2.2"
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>

          {/* Animated Contextual Breadcrumb Trail */}
          <nav
            aria-label="Aktueller Bereich"
            className="hidden md:flex items-center gap-1.5 min-w-0 text-xs"
          >
            <span className="text-studio-muted/80 font-medium shrink-0">
              {breadcrumb.category}
            </span>
            <span aria-hidden="true" className="text-studio-muted/50">
              /
            </span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${activeNav}-${breadcrumb.detailLabel ?? ''}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="flex items-center gap-1.5 min-w-0"
              >
                {breadcrumb.detailLabel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeNav === 'albums') setSelectedAlbumId(null);
                        if (activeNav === 'artists') setSelectedArtistId(null);
                      }}
                      className="font-medium text-studio-light/85 hover:text-white transition-colors cursor-pointer shrink-0"
                    >
                      {breadcrumb.sectionLabel}
                    </button>
                    <span aria-hidden="true" className="text-studio-muted/50">
                      /
                    </span>
                    <span className="font-semibold text-white truncate max-w-[14rem]">
                      {breadcrumb.detailLabel}
                    </span>
                  </>
                ) : (
                  <span className="font-semibold text-white truncate">
                    {breadcrumb.sectionLabel}
                  </span>
                )}
              </motion.div>
            </AnimatePresence>
          </nav>
        </div>

        {/* Center: Floating Glass Quick-Navigation Pill Dock (Desktop xl+) */}
        <div
          role="navigation"
          aria-label="Schnellnavigation"
          className="sn-topbar-dock hidden xl:inline-flex items-center gap-0.5 rounded-full p-1 shrink-0"
        >
          {topDockItems.map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  navigateTo(item.id);
                }}
                className={`relative px-3.5 py-1 rounded-full text-xs cursor-pointer transition-colors select-none ${
                  isActive
                    ? 'text-[var(--sn-accent-contrast)] font-semibold'
                    : 'text-studio-light/80 hover:text-white hover:bg-white/[0.06] font-medium'
                }`}
              >
                {isActive ? (
                  <motion.span
                    layoutId="sn-topbar-active-pill"
                    aria-hidden="true"
                    className="sn-topbar-active-pill pointer-events-none absolute inset-0 rounded-full"
                    transition={{
                      type: 'spring',
                      stiffness: 400,
                      damping: 32,
                      mass: 0.75,
                    }}
                  />
                ) : null}
                <span className="relative z-10 flex items-center gap-1.5">
                  <span>{item.label}</span>
                  {item.badge ? (
                    <span
                      className={`sn-tabular text-[10px] ${
                        isActive
                          ? 'text-[var(--sn-accent-contrast)]/90'
                          : 'text-studio-muted'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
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
            className="w-full px-3 py-1.5 bg-white/[0.07] border border-white/[0.08] rounded-xl text-xs text-white placeholder-studio-muted focus:outline-none focus:border-brand/50"
          />
        </div>

        {/* Right: Quick Search Trigger + Theme Toggle + User Profile Dropdown */}
        <div
          ref={profileMenuRef}
          className="relative flex items-center gap-2 shrink-0 ml-auto lg:ml-0"
        >
          {/* Quick Command Search Trigger (only when sidebar search is hidden) */}
          <button
            type="button"
            onClick={() => {
              if (isSidebarCollapsed) {
                setIsSidebarCollapsed(false);
              }
              navigateTo('search');
              setTimeout(() => {
                searchInputRef.current?.focus();
              }, 40);
            }}
            aria-label="Schnellsuche öffnen"
            title="Suche öffnen (⌘K)"
            className={`${
              isSidebarCollapsed
                ? 'hidden sm:inline-flex'
                : 'hidden sm:inline-flex lg:hidden'
            } items-center gap-2 px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-studio-light/85 hover:text-white transition cursor-pointer`}
          >
            <svg
              className="w-3.5 h-3.5 text-brand"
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
            <span className="hidden md:inline text-[11px] font-medium">
              Suche
            </span>
            <kbd className="text-[9px] font-mono text-studio-muted bg-white/[0.06] px-1 py-0.5 rounded">
              ⌘K
            </kbd>
          </button>

          {/* Quick Theme Switcher */}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === 'dark'
                ? 'Zum hellen Design wechseln'
                : 'Zum dunklen Design wechseln'
            }
            title={
              theme === 'dark'
                ? 'Helles Studio-Design'
                : 'Dunkles Studio-Design'
            }
            className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-full bg-white/[0.05] hover:bg-white/[0.1] active:scale-95 border border-white/[0.08] text-studio-light/85 hover:text-white transition cursor-pointer"
          >
            {theme === 'dark' ? (
              <svg
                className="w-3.5 h-3.5 text-amber-300"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                />
              </svg>
            ) : (
              <svg
                className="w-3.5 h-3.5 text-indigo-600"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                />
              </svg>
            )}
          </button>

          {/* Profile Menu Trigger */}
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
            <span className="w-6 h-6 rounded-full bg-gradient-to-tr from-brand to-[#ff6b81] text-[var(--sn-accent-contrast)] font-semibold text-[11px] flex items-center justify-center shadow-sm">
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

          <AnimatePresence>
            {profileMenuOpen ? (
              <motion.div
                role="menu"
                aria-label="Einstellungen und Profilmenü"
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 30,
                  mass: 0.7,
                }}
                className="sn-apple-glass absolute right-0 top-11 w-56 rounded-2xl border border-white/10 shadow-2xl p-1.5 z-50 text-[13px] origin-top-right"
              >
                <div className="px-3 py-2 border-b border-white/[0.06] mb-1">
                  <p className="font-semibold text-white truncate">
                    {user.username}
                  </p>
                  <p className="text-[11px] text-studio-muted truncate">
                    {user.roleName === 'admin' ? 'Administrator' : 'Mitglied'}
                  </p>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigateTo('account');
                  }}
                  className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                >
                  <span>Konto &amp; API-Schlüssel</span>
                </button>

                {isAdmin ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        navigateTo('admin');
                      }}
                      className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                    >
                      <span>Server-Verwaltung</span>
                    </button>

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
                          ? 'Scanne Mediathek…'
                          : 'Mediathek neu scannen'}
                      </span>
                      <span className="text-[11px] font-medium text-brand">
                        Sync
                      </span>
                    </button>
                  </>
                ) : null}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    onToggleTheme();
                  }}
                  className="sm:hidden sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-studio-light hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                >
                  <span>Darstellung</span>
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
                  className="sn-nav-item sn-text-danger w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <span>Abmelden</span>
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </header>

      {/* 3. MAIN APPLE MUSIC STAGE WITH SPRING VIEW TRANSITIONS */}
      <div className="relative z-10 flex flex-1 pt-14 pb-24">
        <main
          className={`${
            isSidebarCollapsed ? 'lg:ml-20' : 'lg:ml-[264px]'
          } flex-1 px-5 sm:px-10 py-6 pb-44 lg:pb-28 max-w-[1600px] w-full transition-[margin-left] duration-300 ease-out`}
        >
          {/* Mobile library sub-navigation (only inside Mediathek sections) */}
          {isLibraryNavActive ? (
            <div className="mb-6 overflow-x-auto pb-1 lg:hidden">
              <Tabs
                ariaLabel="Mediathek Bereiche"
                activeId={activeNav}
                onChange={(id) => {
                  navigateTo(id as StudioNavSection);
                }}
                items={libraryNavItems.map((item) => ({
                  id: item.id,
                  label: item.label,
                  badge: item.badge,
                  icon: item.icon(false),
                }))}
              />
            </div>
          ) : null}

          {/* Mediathek-Umschalter (Multi-Library & Volume Filter + Ordner-Schnellzugriff) */}
          {showLibrarySwitcher ? (
            <div
              role="region"
              aria-label="Mediathek-Filter"
              className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="px-1.5 text-[11px] font-semibold uppercase tracking-wider text-studio-muted">
                  Mediathek
                </span>
                <button
                  type="button"
                  aria-pressed={selectedLibraryId === undefined}
                  onClick={() => {
                    setSelectedLibraryId(undefined);
                    setSelectedAlbumId(null);
                    setSelectedArtistId(null);
                  }}
                  className={`rounded-full px-3 py-1 text-xs transition cursor-pointer ${
                    selectedLibraryId === undefined
                      ? 'bg-brand text-[var(--sn-accent-contrast)] font-semibold shadow-sm'
                      : 'bg-white/[0.05] text-studio-light/85 hover:bg-white/[0.1] hover:text-white font-medium'
                  }`}
                >
                  Alle Mediatheken
                </button>
                {libraries.map((lib) => {
                  const isLibSelected = selectedLibraryId === lib.id;
                  return (
                    <button
                      key={lib.id}
                      type="button"
                      aria-pressed={isLibSelected}
                      title={lib.rootPath}
                      onClick={() => {
                        setSelectedLibraryId(lib.id);
                        setSelectedAlbumId(null);
                        setSelectedArtistId(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition cursor-pointer ${
                        isLibSelected
                          ? 'bg-brand text-[var(--sn-accent-contrast)] font-semibold shadow-sm'
                          : 'bg-white/[0.05] text-studio-light/85 hover:bg-white/[0.1] hover:text-white font-medium'
                      }`}
                    >
                      <span className="truncate max-w-[12rem]">{lib.name}</span>
                      <span
                        className={`sn-tabular text-[10px] ${
                          isLibSelected
                            ? 'text-[var(--sn-accent-contrast)]/85'
                            : 'text-studio-muted'
                        }`}
                      >
                        {String(lib.trackCount)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeNav !== 'folders' ? (
                <button
                  type="button"
                  onClick={() => {
                    navigateTo('folders');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.1] px-3 py-1 text-xs font-medium text-studio-light hover:text-white transition cursor-pointer shrink-0"
                >
                  <svg
                    className="w-3.5 h-3.5 text-brand shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
                    />
                  </svg>
                  <span>Ordner</span>
                </button>
              ) : null}
            </div>
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${activeNav}-${selectedLibraryId ?? 'all'}-${selectedAlbumId ?? ''}-${selectedArtistId ?? ''}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{
                duration: 0.22,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <ErrorBoundary
                fallbackTitle="Bereich konnte nicht geladen werden"
                resetKey={`${activeNav}-${selectedLibraryId ?? 'all'}-${selectedAlbumId ?? ''}-${selectedArtistId ?? ''}`}
              >
                <Suspense fallback={<ViewFallback />}>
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
                  ) : activeNav === 'folders' ? (
                    <FolderBrowserView {...sharedCatalogProps} />
                  ) : activeNav === 'search' ? (
                    <SearchCatalogView
                      {...sharedCatalogProps}
                      externalQuery={globalSearchQuery}
                      onExternalQueryChange={setGlobalSearchQuery}
                    />
                  ) : activeNav === 'playlists' ? (
                    <PlaylistsView
                      libraryId={selectedLibraryId}
                      currentUserId={user.id}
                      playlists={playlists}
                      favoriteTrackIds={favoriteTrackIds}
                      onToggleFavoriteTrack={(trackId) => {
                        onToggleFavorite('track', trackId);
                      }}
                    />
                  ) : activeNav === 'jam' ? (
                    <JamView currentUser={user} mode="party" />
                  ) : activeNav === 'remote' ? (
                    <JamView currentUser={user} mode="remote" />
                  ) : activeNav === 'favorites' ? (
                    <TitlesView
                      libraryId={selectedLibraryId}
                      favoriteTracks={favoritesData?.tracks ?? []}
                      favoriteAlbums={favoritesData?.albums ?? []}
                      favoriteArtists={favoritesData?.artists ?? []}
                      favoriteTrackIds={favoriteTrackIds}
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
                      libraryId={selectedLibraryId}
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
                </Suspense>
              </ErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile bottom tab bar (above the mini player) */}
      <nav aria-label="Hauptnavigation" className="sn-bottom-tabs lg:hidden">
        {bottomTabs.map((tab) => {
          const descriptor = allMobileNavItems.find(
            (item) => item.id === tab.id,
          );
          const isActive = tab.match.includes(activeNav);
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                navigateTo(tab.id);
              }}
              className={`sn-bottom-tab ${isActive ? 'sn-bottom-tab-active' : ''}`}
            >
              {descriptor ? descriptor.icon(false) : null}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
