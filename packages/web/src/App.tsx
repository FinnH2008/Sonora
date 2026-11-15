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
  type CSSProperties,
  lazy,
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
  Skeleton,
  Tabs,
  ToastProvider,
  useToast,
} from './design-system/components.js';
import type { ThemeMode } from './design-system/theme.js';
import { CommandPalette } from './features/command/CommandPalette.js';
import { ShortcutsHelpDialog } from './features/command/ShortcutsHelpDialog.js';
import {
  LibrarySwitcherBar,
  type StudioNavDescriptor,
  StudioMobileBottomTabs,
  StudioSidebar,
  StudioTopbar,
} from './features/shell/StudioShellChrome.js';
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

const LIBRARY_NAV_ID_SET: ReadonlySet<StudioNavSection> = new Set([
  'albums',
  'artists',
  'folders',
  'favorites',
  'playlists',
  'history',
]);

export function shouldShowLibrarySwitcherBar(
  libraryCount: number,
  activeNav: StudioNavSection,
): boolean {
  return (
    libraryCount > 1 &&
    (activeNav === 'overview' ||
      activeNav === 'search' ||
      LIBRARY_NAV_ID_SET.has(activeNav))
  );
}

export interface MobileBottomTabConfig {
  id: StudioNavSection;
  label: string;
  match: readonly StudioNavSection[];
}

export function resolveMobileBottomTabs(): readonly MobileBottomTabConfig[] {
  return [
    { id: 'overview', label: 'Start', match: ['overview'] },
    { id: 'search', label: 'Suche', match: ['search'] },
    {
      id: 'albums',
      label: 'Mediathek',
      match: ['albums', 'artists', 'folders', 'favorites', 'history'],
    },
    { id: 'playlists', label: 'Playlists', match: ['playlists'] },
    { id: 'jam', label: 'Party', match: ['jam', 'remote'] },
  ];
}

export function shouldShowGuestExitButton(
  user: PublicUserDto | null | undefined,
): boolean {
  return Boolean(user);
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
  const canExitGuestMode = shouldShowGuestExitButton(authQuery.data?.user);

  const enterPartyGuestMode = (code: string) => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;
    const url = new URL(window.location.href);
    url.searchParams.set('party', normalized);
    window.history.replaceState({}, '', url.toString());
    setPartyInviteCode(normalized);
  };

  if (partyInviteCode) {
    return (
      <ErrorBoundary
        fallbackTitle="Party-Gastmodus konnte nicht geladen werden"
        resetKey={partyInviteCode}
      >
        <Suspense fallback={<ViewFallback />}>
          <PartyGuestMobileView
            inviteCode={partyInviteCode}
            {...(canExitGuestMode
              ? {
                  onExitGuestMode: () => {
                    const url = new URL(window.location.href);
                    url.searchParams.delete('party');
                    window.history.replaceState({}, '', url.toString());
                    setPartyInviteCode(null);
                  },
                }
              : {})}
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
            onJoinPartyCode={enterPartyGuestMode}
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
      onJoinPartyCode={enterPartyGuestMode}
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
  onJoinPartyCode,
  onSignedOut,
}: {
  user: PublicUserDto;
  brandName: string;
  onRefetchHealth: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onJoinPartyCode: (code: string) => void;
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
        onJoinPartyCode={onJoinPartyCode}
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
  onJoinPartyCode,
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
  onJoinPartyCode: (code: string) => void;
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

  const { albums, artists, tracks, albumById, artistById, metaByTrackId } =
    useCatalogLookup(selectedLibraryId);

  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [isSyncingLibrary, setIsSyncingLibrary] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);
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
    player,
    commandPaletteOpen,
    shortcutsHelpOpen,
  });
  shortcutHandlersRef.current = {
    navigateTo,
    player,
    commandPaletteOpen,
    shortcutsHelpOpen,
  };

  // Global shortcuts: Cmd/Ctrl+K command palette, Cmd/Ctrl+B sidebar, ? shortcuts help,
  // Escape/click-outside for profile menu, plus player keys (Space, M, Arrow left/right).
  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      const handlers = shortcutHandlersRef.current;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setProfileMenuOpen(false);
        setShortcutsHelpOpen(false);
        setCommandPaletteOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const action = resolvePlayerShortcut(e.key, e.target);
        if (!action) return;
        if (action === 'open-shortcuts-help') {
          e.preventDefault();
          setProfileMenuOpen(false);
          setCommandPaletteOpen(false);
          setShortcutsHelpOpen((prev) => !prev);
          return;
        }
        if (handlers.commandPaletteOpen || handlers.shortcutsHelpOpen) {
          return;
        }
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

        const shouldWaitSync = tracks.length <= 150;
        let totalAdded = 0;
        let totalUpdated = 0;
        let totalScanned = 0;
        let startedBackground = false;
        for (const lib of targetLibraries) {
          const res = await sonoraApi.adminTriggerScan(
            lib.id,
            shouldWaitSync,
            true,
          );
          if (!res.scanRun) {
            startedBackground = true;
          }
          totalAdded += res.scanRun?.tracksAdded ?? 0;
          totalUpdated += res.scanRun?.tracksUpdated ?? 0;
          totalScanned += res.scanRun?.filesScanned ?? 0;
        }
        pushToast(
          startedBackground
            ? 'Hintergrund-Scan mit Metadaten- & Cover-Aktualisierung gestartet'
            : totalScanned > 0
              ? `Mediathek synchronisiert (${String(totalScanned)} Dateien geprüft, +${String(totalAdded)} neu${totalUpdated > 0 ? `, ${String(totalUpdated)} aktualisiert` : ''})`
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

  const discoverNavItems: StudioNavDescriptor[] = [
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

  const libraryNavItems: StudioNavDescriptor[] = [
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
      badge: tracks.length > 0 ? String(tracks.length) : undefined,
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

  const studioLiveNavItems: StudioNavDescriptor[] = [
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

  const libraryNavIds = new Set<StudioNavSection>(
    libraryNavItems.map((item) => item.id),
  );
  const isLibraryNavActive = libraryNavIds.has(activeNav);
  const showLibrarySwitcher = shouldShowLibrarySwitcherBar(
    libraries.length,
    activeNav,
  );
  const bottomTabs = resolveMobileBottomTabs();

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
    onOpenAlbums: () => {
      navigateTo('albums');
    },
    onOpenTitles: () => {
      navigateTo('favorites');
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

  const currentPlayingTrack = player.currentItem?.track ?? null;
  const ambientMeshStyle: CSSProperties | undefined = player.coverPalette
    .fromCanvas
    ? ({
        '--sn-mesh-1': player.coverPalette.mesh1Hex,
        '--sn-mesh-2': player.coverPalette.mesh2Hex,
        '--sn-mesh-3': player.coverPalette.mesh3Hex,
        '--sn-art-tint': `color-mix(in srgb, ${player.coverPalette.accentHex} 20%, transparent)`,
        '--sn-art-border': `color-mix(in srgb, ${player.coverPalette.accentHex} 38%, transparent)`,
      } as CSSProperties)
    : undefined;

  return (
    <div
      className="sn-app-shell relative flex flex-col min-h-screen overflow-x-hidden"
      data-theme={theme}
      data-art-tint={player.artworkTint}
      style={ambientMeshStyle}
    >
      {/* Subtle Apple Music Ambient Mesh Glow (Zero-Filter Radial Gradients) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-ambient-orb-primary absolute -top-36 left-1/4 w-[38rem] h-[38rem] rounded-full" />
        <div className="sn-ambient-orb-secondary absolute bottom-10 right-10 w-[30rem] h-[30rem] rounded-full" />
      </div>

      <StudioSidebar
        brandName={brandName}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => {
          setIsSidebarCollapsed((prev) => !prev);
        }}
        activeNav={activeNav}
        onNavigate={navigateTo}
        onOpenCommandPalette={() => {
          setProfileMenuOpen(false);
          setCommandPaletteOpen(true);
        }}
        discoverNavItems={discoverNavItems}
        libraryNavItems={libraryNavItems}
        studioLiveNavItems={studioLiveNavItems}
        tracksCount={tracks.length}
        albumsCount={albums.length}
        artistsCount={artists.length}
        currentPlayingTrack={currentPlayingTrack}
        isPlaying={player.isPlaying}
        onSelectPlayingAlbum={(albumId) => {
          setSelectedAlbumId(albumId);
          navigateTo('albums');
        }}
        isSyncingLibrary={isSyncingLibrary}
        onQuickSync={() => {
          void handleQuickSync();
        }}
      />

      <StudioTopbar
        brandName={brandName}
        user={user}
        isAdmin={isAdmin}
        isSidebarCollapsed={isSidebarCollapsed}
        activeNav={activeNav}
        breadcrumb={breadcrumb}
        historyIdx={historyIdx}
        historyLength={navHistory.length}
        onHistoryBack={handleHistoryBack}
        onHistoryForward={handleHistoryForward}
        onNavigate={navigateTo}
        onClearDetailSelection={() => {
          if (activeNav === 'albums') setSelectedAlbumId(null);
          if (activeNav === 'artists') setSelectedArtistId(null);
        }}
        globalSearchQuery={globalSearchQuery}
        onGlobalSearchChange={setGlobalSearchQuery}
        onOpenCommandPalette={() => {
          setProfileMenuOpen(false);
          setCommandPaletteOpen(true);
        }}
        onOpenShortcutsHelp={() => {
          setProfileMenuOpen(false);
          setShortcutsHelpOpen(true);
        }}
        theme={theme}
        onToggleTheme={onToggleTheme}
        profileMenuRef={profileMenuRef}
        profileMenuOpen={profileMenuOpen}
        onToggleProfileMenu={() => {
          setProfileMenuOpen((prev) => !prev);
        }}
        onCloseProfileMenu={() => {
          setProfileMenuOpen(false);
        }}
        isSyncingLibrary={isSyncingLibrary}
        onQuickSync={() => {
          void handleQuickSync();
        }}
        onLogout={() => {
          void sonoraApi.logout().finally(() => {
            onSignedOut();
          });
        }}
      />

      {/* 3. MAIN APPLE MUSIC STAGE WITH SPRING VIEW TRANSITIONS */}
      <div className="relative z-10 flex flex-1 pt-14 pb-24">
        <main
          className={`${
            isSidebarCollapsed ? 'lg:ml-20' : 'lg:ml-[264px]'
          } flex-1 px-5 sm:px-10 py-6 pb-40 lg:pb-28 max-w-[1600px] w-full transition-[margin-left] duration-300 ease-out`}
        >
          {/* Mobile library sub-navigation (only inside Mediathek sections, excluding Playlists which has its own mobile tab) */}
          {isLibraryNavActive && activeNav !== 'playlists' ? (
            <div className="mb-6 overflow-x-auto pb-1 lg:hidden">
              <Tabs
                ariaLabel="Mediathek Bereiche"
                activeId={activeNav}
                onChange={(id) => {
                  navigateTo(id as StudioNavSection);
                }}
                items={libraryNavItems
                  .filter((item) => item.id !== 'playlists')
                  .map((item) => ({
                    id: item.id,
                    label: item.label,
                    badge: item.badge,
                    icon: item.icon(false),
                  }))}
              />
            </div>
          ) : null}

          {showLibrarySwitcher ? (
            <LibrarySwitcherBar
              libraries={libraries}
              selectedLibraryId={selectedLibraryId}
              activeNav={activeNav}
              onSelectLibrary={(nextLibraryId) => {
                setSelectedLibraryId(nextLibraryId);
                setSelectedAlbumId(null);
                setSelectedArtistId(null);
              }}
              onOpenFolders={() => {
                navigateTo('folders');
              }}
            />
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
                      playlists={playlists}
                      onToggleFavorite={onToggleFavorite}
                      onAddTrackToPlaylist={onAddTrackToPlaylist}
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

      <StudioMobileBottomTabs
        bottomTabs={bottomTabs}
        allMobileNavItems={allMobileNavItems}
        activeNav={activeNav}
        onNavigate={navigateTo}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => {
          setCommandPaletteOpen(false);
        }}
        brandName={brandName}
        libraryId={selectedLibraryId}
        isAdmin={isAdmin}
        theme={theme}
        localTracks={tracks}
        localAlbums={albums}
        localArtists={artists}
        metaByTrackId={metaByTrackId}
        onNavigate={(nextNav) => {
          player.setPlayerSheetOpen(false);
          navigateTo(nextNav);
        }}
        onSelectAlbum={(albumId) => {
          player.setPlayerSheetOpen(false);
          setSelectedAlbumId(albumId);
          navigateTo('albums');
        }}
        onSelectArtist={(artistId) => {
          player.setPlayerSheetOpen(false);
          setSelectedArtistId(artistId);
          navigateTo('artists');
        }}
        onJoinPartyCode={(code) => {
          player.setPlayerSheetOpen(false);
          onJoinPartyCode(code);
        }}
        onToggleTheme={onToggleTheme}
        onOpenShortcutsHelp={() => {
          setCommandPaletteOpen(false);
          setShortcutsHelpOpen(true);
        }}
      />

      <ShortcutsHelpDialog
        open={shortcutsHelpOpen}
        onClose={() => {
          setShortcutsHelpOpen(false);
        }}
      />
    </div>
  );
}
