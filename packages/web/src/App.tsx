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
  type TouchEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fetchHealth } from './api.js';
import { type PublicUserDto, sonoraApi } from './client.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { RadioIcon } from './components/StudioIcons.js';
import {
  clampElasticOffset,
  type EdgeSwipeDirection,
  resolveEdgeSwipeDirection,
  resolveSwipeAxis,
  shouldTriggerSwipe,
  type SwipeAxis,
  triggerHapticFeedback,
} from './utils/gestures.js';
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
import {
  UpnpCastProvider,
  useUpnpCast,
} from './features/remote/UpnpCastContext.js';
import { resolveAdaptiveDeviceTheme } from './features/remote/remoteThemes.js';
import { UpnpCastDrawer } from './features/remote/UpnpCastDrawer.js';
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
const CollectionsView = lazy(async () => ({
  default: (await import('./features/catalog/CollectionsView.js'))
    .CollectionsView,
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
const RadioView = lazy(async () => ({
  default: (await import('./features/radio/RadioView.js')).RadioView,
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

const UpnpRemoteView = lazy(async () => ({
  default: (await import('./features/remote/UpnpRemoteView.js')).UpnpRemoteView,
}));

export type StudioNavSection =
  | 'overview'
  | 'search'
  | 'radio'
  | 'artists'
  | 'albums'
  | 'collections'
  | 'folders'
  | 'playlists'
  | 'jam'
  | 'upnp-remote'
  | 'favorites'
  | 'history'
  | 'account'
  | 'admin';

export interface StudioBreadcrumbInfo {
  category: string;
  sectionLabel: string;
  detailLabel: string | null;
}

export interface StudioHistoryEntry {
  section: StudioNavSection;
  selectedAlbumId: string | null;
  selectedArtistId: string | null;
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
  radio: {
    category: 'Entdecken',
    label: 'Radio',
    subtitle: 'Live-Audiostreams, Radio Browser & UPnP-Radio',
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
  collections: {
    category: 'Mediathek',
    label: 'Sammlungen',
    subtitle: 'Kuratierte Alben-, Künstler- & Titel-Kollektionen',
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
    label: 'Party & Remote',
    subtitle: 'QR-Code Gästeliste, Song-Wünsche & Studio-Fernbedienung',
  },
  'upnp-remote': {
    category: 'Live & Studio',
    label: 'UPnP-Fernbedienung',
    subtitle: 'Devialet Phantom, Teufel Radio, Yamaha Receiver & Hi-Fi im LAN',
  },
  account: {
    category: 'Konto',
    label: 'Konto & API-Schlüssel',
    subtitle: 'Subsonic-Zugang & Sicherheit',
  },
  admin: {
    category: 'System',
    label: 'Admin Studio',
    subtitle: 'Server, Bibliotheken & Benutzer',
  },
};

export function resolveStudioBreadcrumb(
  activeNav: StudioNavSection | 'remote',
  options?: {
    selectedAlbumTitle?: string | null | undefined;
    selectedArtistName?: string | null | undefined;
  },
): StudioBreadcrumbInfo {
  const normalizedNav: StudioNavSection =
    activeNav === 'remote' ? 'jam' : activeNav;
  const meta = SECTION_META[normalizedNav];
  let detailLabel: string | null = null;
  if (normalizedNav === 'albums' && options?.selectedAlbumTitle) {
    detailLabel = options.selectedAlbumTitle;
  } else if (normalizedNav === 'artists' && options?.selectedArtistName) {
    detailLabel = options.selectedArtistName;
  }
  return {
    category: meta.category,
    sectionLabel: meta.label,
    detailLabel,
  };
}

export function encodeStudioHash(entry: StudioHistoryEntry): string {
  const normalizedSection: StudioNavSection = SECTION_META[entry.section]
    ? entry.section
    : 'overview';
  if (normalizedSection === 'albums' && entry.selectedAlbumId) {
    return `#/albums/${encodeURIComponent(entry.selectedAlbumId)}`;
  }
  if (normalizedSection === 'artists' && entry.selectedArtistId) {
    return `#/artists/${encodeURIComponent(entry.selectedArtistId)}`;
  }
  return `#/${normalizedSection}`;
}

export function parseStudioHash(rawHash: string): StudioHistoryEntry | null {
  const withoutHash = rawHash.replace(/^#/, '').trim();
  const withoutQuery = (withoutHash.split('?')[0] ?? '').replace(/^\/+/, '');
  if (!withoutQuery) {
    return null;
  }
  const segments = withoutQuery.split('/').filter(Boolean);
  const firstSegment = segments[0];
  if (!firstSegment) {
    return null;
  }
  const normalizedRaw = firstSegment === 'remote' ? 'jam' : firstSegment;
  if (!Object.prototype.hasOwnProperty.call(SECTION_META, normalizedRaw)) {
    return null;
  }
  const section = normalizedRaw as StudioNavSection;
  let decodedDetailId: string | null = null;
  if (segments[1]) {
    try {
      const candidate = decodeURIComponent(segments[1]).trim();
      decodedDetailId = candidate.length > 0 ? candidate : null;
    } catch {
      return null;
    }
  }
  return {
    section,
    selectedAlbumId: section === 'albums' ? decodedDetailId : null,
    selectedArtistId: section === 'artists' ? decodedDetailId : null,
  };
}

export function pushStudioHistoryEntry(
  history: readonly StudioHistoryEntry[],
  currentIndex: number,
  nextEntry: StudioHistoryEntry,
): { history: StudioHistoryEntry[]; index: number } {
  const safeSlice = history.slice(0, Math.max(0, currentIndex) + 1);
  const last = safeSlice[safeSlice.length - 1];
  if (
    last &&
    last.section === nextEntry.section &&
    last.selectedAlbumId === nextEntry.selectedAlbumId &&
    last.selectedArtistId === nextEntry.selectedArtistId
  ) {
    return {
      history: [...safeSlice],
      index: Math.max(0, safeSlice.length - 1),
    };
  }
  const updated = [...safeSlice, nextEntry];
  return {
    history: updated,
    index: updated.length - 1,
  };
}

const LIBRARY_NAV_ID_SET: ReadonlySet<StudioNavSection> = new Set([
  'albums',
  'artists',
  'collections',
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
              queryClient.clear();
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
        queryClient.clear();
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

  const initialRoute = useMemo<StudioHistoryEntry>(() => {
    if (typeof window === 'undefined') {
      return {
        section: 'overview',
        selectedAlbumId: null,
        selectedArtistId: null,
      };
    }
    const fromHash = parseStudioHash(window.location.hash);
    if (fromHash) {
      return fromHash;
    }
    const params = new URLSearchParams(window.location.search);
    return {
      section: params.get('remote') === '1' ? 'jam' : 'overview',
      selectedAlbumId: null,
      selectedArtistId: null,
    };
  }, []);

  const [activeNav, setActiveNav] = useState<StudioNavSection>(
    initialRoute.section,
  );
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(
    initialRoute.selectedArtistId,
  );
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(
    initialRoute.selectedAlbumId,
  );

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
    <UpnpCastProvider enabled={true}>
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
    </UpnpCastProvider>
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

  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [isSyncingLibrary, setIsSyncingLibrary] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);

  const { albums, artists, tracks, albumById, artistById, metaByTrackId } =
    useCatalogLookup(selectedLibraryId, {
      includeTracks: false,
    });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    () => loadUiPrefs().isSidebarCollapsed,
  );
  useEffect(() => {
    saveUiPrefs({ isSidebarCollapsed });
  }, [isSidebarCollapsed]);

  const upnpCast = useUpnpCast();
  const [adaptiveDeviceUi, setAdaptiveDeviceUi] = useState(
    () => loadUiPrefs().adaptiveDeviceUi,
  );
  const [deviceThemePref, setDeviceThemePref] = useState(
    () => loadUiPrefs().deviceTheme,
  );
  useEffect(() => {
    const syncPrefs = () => {
      const next = loadUiPrefs();
      setAdaptiveDeviceUi(next.adaptiveDeviceUi);
      setDeviceThemePref(next.deviceTheme);
    };
    window.addEventListener('sonora:ui-prefs-changed', syncPrefs);
    return () => {
      window.removeEventListener('sonora:ui-prefs-changed', syncPrefs);
    };
  }, []);
  useEffect(() => {
    const nextTheme = resolveAdaptiveDeviceTheme(
      upnpCast.activeRenderer?.profile,
      adaptiveDeviceUi,
      deviceThemePref,
    );
    document.documentElement.dataset.deviceTheme = nextTheme;
    return () => {
      document.documentElement.dataset.deviceTheme = 'sonora';
    };
  }, [upnpCast.activeRenderer?.profile, adaptiveDeviceUi, deviceThemePref]);
  const [navHistory, setNavHistory] = useState<StudioHistoryEntry[]>(() => [
    {
      section: activeNav,
      selectedAlbumId,
      selectedArtistId,
    },
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const prevIngestSigRef = useRef<string | null>(null);
  const lastSyncedHashRef = useRef<string>(
    typeof window !== 'undefined' ? window.location.hash : '',
  );

  function syncStudioHash(
    entry: StudioHistoryEntry,
    mode: 'push' | 'replace',
  ): void {
    if (typeof window === 'undefined') return;
    const nextHash = encodeStudioHash(entry);
    lastSyncedHashRef.current = nextHash;
    if (window.location.hash !== nextHash) {
      if (mode === 'push') {
        window.history.pushState(null, '', nextHash);
      } else {
        window.history.replaceState(null, '', nextHash);
      }
    }
  }

  useEffect(() => {
    const onExternalHashChange = () => {
      const currentHash = window.location.hash;
      if (currentHash === lastSyncedHashRef.current) {
        return;
      }
      const parsed = parseStudioHash(currentHash);
      if (!parsed) return;
      lastSyncedHashRef.current = currentHash;
      setActiveNav(parsed.section);
      setProfileMenuOpen(false);
      setSelectedAlbumId(parsed.selectedAlbumId);
      setSelectedArtistId(parsed.selectedArtistId);
      setNavHistory((prev) => {
        const nextState = pushStudioHistoryEntry(prev, prev.length - 1, parsed);
        setHistoryIdx(nextState.index);
        return nextState.history;
      });
    };

    const initialHash = parseStudioHash(window.location.hash);
    if (!initialHash) {
      syncStudioHash(
        { section: activeNav, selectedAlbumId, selectedArtistId },
        'replace',
      );
    }

    window.addEventListener('hashchange', onExternalHashChange);
    window.addEventListener('popstate', onExternalHashChange);
    return () => {
      window.removeEventListener('hashchange', onExternalHashChange);
      window.removeEventListener('popstate', onExternalHashChange);
    };
  }, []);

  const ingestStatusQuery = useQuery({
    queryKey: ['ingest-status'],
    queryFn: () => sonoraApi.getIngestStatus(),
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const data = query.state.data;
      if (!data) return false;
      return data.scanRunning || data.running || data.discoveredCount > 0
        ? 2000
        : false;
    },
  });
  const totalTracksCount =
    ingestStatusQuery.data?.totalActiveTracks ?? tracks.length;

  const ingestBatchSignature = ingestStatusQuery.data
    ? `${String(ingestStatusQuery.data.scanRunning)}:${String(ingestStatusQuery.data.running)}:${String(Math.floor(ingestStatusQuery.data.enrichedCount / 25))}:${String(ingestStatusQuery.data.discoveredCount === 0)}`
    : '';

  useEffect(() => {
    if (!ingestBatchSignature) return;
    if (prevIngestSigRef.current === null) {
      prevIngestSigRef.current = ingestBatchSignature;
      return;
    }
    if (prevIngestSigRef.current === ingestBatchSignature) return;
    prevIngestSigRef.current = ingestBatchSignature;
    void queryClient.invalidateQueries({ queryKey: ['catalog'] });
  }, [ingestBatchSignature, queryClient]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.style.setProperty(
      '--sn-desktop-stage-left',
      isSidebarCollapsed ? '6.25rem' : '17.75rem',
    );
    return () => {
      root.style.removeProperty('--sn-desktop-stage-left');
    };
  }, [isSidebarCollapsed]);

  function scrollViewportToTop() {
    if (
      typeof window !== 'undefined' &&
      typeof window.scrollTo === 'function'
    ) {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      } catch {
        window.scrollTo(0, 0);
      }
    }
  }

  function navigateTo(
    next: StudioNavSection,
    detail?: {
      albumId?: string | null | undefined;
      artistId?: string | null | undefined;
    },
  ) {
    const nextAlbumId = next === 'albums' ? (detail?.albumId ?? null) : null;
    const nextArtistId = next === 'artists' ? (detail?.artistId ?? null) : null;
    const nextEntry: StudioHistoryEntry = {
      section: next,
      selectedAlbumId: nextAlbumId,
      selectedArtistId: nextArtistId,
    };
    setActiveNav(next);
    setProfileMenuOpen(false);
    setSelectedAlbumId(nextAlbumId);
    setSelectedArtistId(nextArtistId);
    setNavHistory((prev) => {
      const nextState = pushStudioHistoryEntry(prev, historyIdx, nextEntry);
      setHistoryIdx(nextState.index);
      return nextState.history;
    });
    syncStudioHash(nextEntry, 'push');
    scrollViewportToTop();
  }

  function handleHistoryBack() {
    if (historyIdx > 0) {
      const prevIdx = historyIdx - 1;
      const target = navHistory[prevIdx];
      if (target) {
        setHistoryIdx(prevIdx);
        setActiveNav(target.section);
        setSelectedAlbumId(target.selectedAlbumId);
        setSelectedArtistId(target.selectedArtistId);
        syncStudioHash(target, 'replace');
        scrollViewportToTop();
      }
    }
  }

  function handleHistoryForward() {
    if (historyIdx < navHistory.length - 1) {
      const nextIdx = historyIdx + 1;
      const target = navHistory[nextIdx];
      if (target) {
        setHistoryIdx(nextIdx);
        setActiveNav(target.section);
        setSelectedAlbumId(target.selectedAlbumId);
        setSelectedArtistId(target.selectedArtistId);
        syncStudioHash(target, 'replace');
        scrollViewportToTop();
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
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  async function handleQuickSync() {
    if (!isAdmin) return;
    setIsSyncingLibrary(true);
    try {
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

      for (const lib of targetLibraries) {
        await sonoraApi.adminTriggerScan(lib.id, false, false);
      }
      pushToast('Inkrementeller Hintergrund-Scan gestartet', 'success');
      await queryClient.invalidateQueries({ queryKey: ['ingest-status'] });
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
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
    {
      id: 'radio',
      label: 'Radio',
      badge: player.activeRadioStation ? 'LIVE' : undefined,
      isAccentBadge: Boolean(player.activeRadioStation),
      icon: (active) => (
        <RadioIcon
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
          }`}
        />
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
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
      id: 'collections',
      label: 'Sammlungen',
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
      ),
    },
    {
      id: 'folders',
      label: 'Ordner',
      badge: libraries.length > 0 ? String(libraries.length) : undefined,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
      badge: totalTracksCount > 0 ? String(totalTracksCount) : undefined,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
      id: 'upnp-remote',
      label: 'UPnP-Fernbedienung',
      badge: 'Hi-Fi',
      isAccentBadge: true,
      icon: (active) => (
        <svg
          className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-brand' : 'text-studio-muted'}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.9"
            d="M8.5 16.5a5 5 0 017 0M5 13a10 10 0 0114 0M12 20h.01M7 4h10a2 2 0 012 2v2a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 012-2z"
          />
        </svg>
      ),
    },
    {
      id: 'jam',
      label: 'Party & Remote',
      badge: 'QR',
      isAccentBadge: true,
      icon: (active) => (
        <svg
          className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
            active
              ? 'text-brand scale-105'
              : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Admin Studio',
            icon: (active: boolean) => (
              <svg
                className={`w-4 h-4 shrink-0 transition-transform duration-300 ${
                  active
                    ? 'text-brand scale-105'
                    : 'text-studio-muted group-hover:text-[var(--sn-text-primary)]'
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
      navigateTo('artists', { artistId });
    },
    onSelectAlbum: (albumId: string) => {
      navigateTo('albums', { albumId });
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

  const [edgeSwipeIndicator, setEdgeSwipeIndicator] = useState<{
    direction: EdgeSwipeDirection;
    progress: number;
  } | null>(null);
  const edgeSwipeRef = useRef<{
    direction: EdgeSwipeDirection;
    startX: number;
    startY: number;
    startTime: number;
    axis: SwipeAxis | null;
    dx: number;
  } | null>(null);

  const handleShellTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (player.isPlayerSheetOpen || commandPaletteOpen || shortcutsHelpOpen) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '.sn-carousel, [data-track-row="true"], [role="dialog"], .sn-sheet, input[type="range"], .sn-tablist, [data-no-sheet-swipe="true"]',
      )
    ) {
      return;
    }
    const touch = e.touches[0];
    if (!touch || typeof window === 'undefined') return;
    const edgeDir = resolveEdgeSwipeDirection(
      touch.clientX,
      window.innerWidth,
      28,
    );
    if (!edgeDir) return;
    if (edgeDir === 'back' && historyIdx <= 0) return;
    if (edgeDir === 'forward' && historyIdx >= navHistory.length - 1) return;
    edgeSwipeRef.current = {
      direction: edgeDir,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: null,
      dx: 0,
    };
  };

  const handleShellTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const state = edgeSwipeRef.current;
    const touch = e.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (!state.axis) {
      const nextAxis = resolveSwipeAxis(dx, dy, 10);
      if (!nextAxis) return;
      state.axis = nextAxis;
    }
    if (state.axis !== 'horizontal') return;
    if (state.direction === 'back' && dx <= 0) return;
    if (state.direction === 'forward' && dx >= 0) return;
    const clamped = clampElasticOffset(dx, 96, 0.85);
    state.dx = clamped;
    setEdgeSwipeIndicator({
      direction: state.direction,
      progress: Math.min(1, Math.abs(clamped) / 60),
    });
  };

  const handleShellTouchEnd = () => {
    const state = edgeSwipeRef.current;
    edgeSwipeRef.current = null;
    setEdgeSwipeIndicator(null);
    if (!state || state.axis !== 'horizontal') return;
    if (shouldTriggerSwipe(state.dx, Date.now() - state.startTime, 56)) {
      triggerHapticFeedback(10);
      if (state.direction === 'back' && state.dx > 0) {
        handleHistoryBack();
      } else if (state.direction === 'forward' && state.dx < 0) {
        handleHistoryForward();
      }
    }
  };

  const handleShellTouchCancel = () => {
    edgeSwipeRef.current = null;
    setEdgeSwipeIndicator(null);
  };

  return (
    <div
      className="sn-app-shell relative flex flex-col min-h-screen overflow-x-clip"
      data-theme={theme}
      data-art-tint={player.artworkTint}
      style={ambientMeshStyle}
      onTouchStart={handleShellTouchStart}
      onTouchMove={handleShellTouchMove}
      onTouchEnd={handleShellTouchEnd}
      onTouchCancel={handleShellTouchCancel}
    >
      {/* Native iOS-Style Edge-Swipe Back / Forward Indicator */}
      {edgeSwipeIndicator && edgeSwipeIndicator.progress > 0.15 ? (
        <div
          aria-hidden="true"
          className={`sn-force-white pointer-events-none fixed top-1/2 -translate-y-1/2 z-[65] rounded-full border border-white/20 bg-black/75 backdrop-blur-xl px-3.5 py-2 text-xs font-semibold text-white shadow-2xl transition-opacity ${
            edgeSwipeIndicator.direction === 'back' ? 'left-3' : 'right-3'
          }`}
          style={{
            opacity: Math.min(1, edgeSwipeIndicator.progress * 1.15),
          }}
        >
          {edgeSwipeIndicator.direction === 'back' ? '‹ Zurück' : 'Vor ›'}
        </div>
      ) : null}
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
        user={user}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => {
          setIsSidebarCollapsed((prev) => !prev);
        }}
        activeNav={activeNav}
        onNavigate={(next) => {
          navigateTo(next);
        }}
        onOpenCommandPalette={() => {
          setProfileMenuOpen(false);
          setCommandPaletteOpen(true);
        }}
        discoverNavItems={discoverNavItems}
        libraryNavItems={libraryNavItems}
        studioLiveNavItems={studioLiveNavItems}
        tracksCount={totalTracksCount}
        albumsCount={albums.length}
        artistsCount={artists.length}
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
        onNavigate={(next) => {
          navigateTo(next);
        }}
        onClearDetailSelection={() => {
          navigateTo(activeNav);
        }}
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
        ingestStatus={ingestStatusQuery.data}
        onLogout={() => {
          void sonoraApi.logout().finally(() => {
            onSignedOut();
          });
        }}
      />

      {/* 3. MAIN APPLE MUSIC STAGE WITH FAST VIEW TRANSITIONS */}
      <div className="relative z-10 flex flex-1 sn-stage-offset">
        <main
          className={`${
            isSidebarCollapsed ? 'lg:ml-[100px]' : 'lg:ml-[284px]'
          } sn-main-scroll flex-1 min-w-0 px-3.5 sm:px-8 lg:px-10 py-4 sm:py-6 w-full transition-[margin-left] duration-300 ease-out`}
        >
          {/* Mobile library sub-navigation across all Mediathek sections including Playlists */}
          {isLibraryNavActive ? (
            <div className="mb-4 lg:hidden">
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

          {showLibrarySwitcher ? (
            <LibrarySwitcherBar
              libraries={libraries}
              selectedLibraryId={selectedLibraryId}
              onSelectLibrary={(nextLibraryId) => {
                setSelectedLibraryId(nextLibraryId);
                setSelectedAlbumId(null);
                setSelectedArtistId(null);
              }}
            />
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${activeNav}-${selectedLibraryId ?? 'all'}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{
                duration: 0.12,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <ErrorBoundary
                fallbackTitle="Bereich konnte nicht geladen werden"
                resetKey={`${activeNav}-${selectedLibraryId ?? 'all'}`}
              >
                <Suspense fallback={<ViewFallback />}>
                  {activeNav === 'overview' ? (
                    <HomeCatalogView {...sharedCatalogProps} />
                  ) : activeNav === 'artists' ? (
                    <ArtistsView
                      {...sharedCatalogProps}
                      selectedArtistId={selectedArtistId}
                      onClearSelectedArtist={() => {
                        navigateTo('artists');
                      }}
                    />
                  ) : activeNav === 'albums' ? (
                    <AlbumsView
                      {...sharedCatalogProps}
                      selectedAlbumId={selectedAlbumId}
                      onClearSelectedAlbum={() => {
                        navigateTo('albums');
                      }}
                    />
                  ) : activeNav === 'collections' ? (
                    <CollectionsView
                      api={sonoraApi}
                      currentUser={user}
                      {...sharedCatalogProps}
                    />
                  ) : activeNav === 'folders' ? (
                    <FolderBrowserView {...sharedCatalogProps} />
                  ) : activeNav === 'search' ? (
                    <SearchCatalogView
                      {...sharedCatalogProps}
                      externalQuery={globalSearchQuery}
                      onExternalQueryChange={setGlobalSearchQuery}
                    />
                  ) : activeNav === 'radio' ? (
                    <RadioView />
                  ) : activeNav === 'playlists' ? (
                    <PlaylistsView
                      libraryId={selectedLibraryId}
                      currentUserId={user.id}
                      playlists={playlists}
                      favoriteTrackIds={favoriteTrackIds}
                      onToggleFavoriteTrack={(trackId) => {
                        onToggleFavorite('track', trackId);
                      }}
                      onSelectAlbum={sharedCatalogProps.onSelectAlbum}
                      onSelectArtist={sharedCatalogProps.onSelectArtist}
                    />
                  ) : activeNav === 'upnp-remote' ? (
                    <UpnpRemoteView />
                  ) : activeNav === 'jam' ? (
                    <JamView currentUser={user} />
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
                        navigateTo('albums', { albumId });
                      }}
                      onSelectArtist={(artistId) => {
                        navigateTo('artists', { artistId });
                      }}
                    />
                  ) : activeNav === 'history' ? (
                    <PlayHistoryView
                      libraryId={selectedLibraryId}
                      favoriteTrackIds={favoriteTrackIds}
                      onToggleFavoriteTrack={(trackId) => {
                        onToggleFavorite('track', trackId);
                      }}
                      onSelectAlbum={sharedCatalogProps.onSelectAlbum}
                      onSelectArtist={sharedCatalogProps.onSelectArtist}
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
        allMobileNavItems={allMobileNavItems}
        activeNav={activeNav}
        isAdmin={user.roleName === 'admin'}
        onQuickSearch={setGlobalSearchQuery}
        onNavigate={(next) => {
          navigateTo(next);
        }}
      />

      {commandPaletteOpen ? (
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
            navigateTo('albums', { albumId });
          }}
          onSelectArtist={(artistId) => {
            player.setPlayerSheetOpen(false);
            navigateTo('artists', { artistId });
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
      ) : null}

      <ShortcutsHelpDialog
        open={shortcutsHelpOpen}
        onClose={() => {
          setShortcutsHelpOpen(false);
        }}
      />

      <UpnpCastDrawer
        currentTrackId={player.currentItem?.track.id ?? null}
        currentTrackTitle={player.currentItem?.track.title ?? null}
        currentQueueTrackIds={player.queue.items.map((item) => item.track.id)}
        currentQueueIndex={Math.max(0, player.queue.currentIndex)}
        onOpenFullRemote={() => {
          player.setPlayerSheetOpen(false);
          navigateTo('upnp-remote');
        }}
      />
    </div>
  );
}
