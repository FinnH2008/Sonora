import type { LibraryPublicSummary } from '@sonora/core';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { StudioBreadcrumbInfo, StudioNavSection } from '../../App.js';
import type { PublicUserDto } from '../../client.js';
import {
  BrandLogo,
  LOGO_VARIANTS,
  useLogoVariant,
} from '../../components/BrandLogo.js';
import { MOTION } from '../../components/MotionPrimitives.js';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DiscIcon,
  HomeIcon,
  MoonIcon,
  MoreHorizontalIcon,
  RadioIcon,
  RefreshIcon,
  SearchIcon,
  SunIcon,
} from '../../components/StudioIcons.js';
import { ACCENT_PRESETS } from '../../design-system/accent.js';
import type { ThemeMode } from '../../design-system/theme.js';
import { loadUiPrefs, saveUiPrefs } from '../../prefs.js';

export interface StudioNavDescriptor {
  id: StudioNavSection;
  label: string;
  badge?: string | undefined;
  icon: () => ReactNode;
}

/* ==========================================================================
   Seitenleiste (Desktop)
   ========================================================================== */
export interface StudioSidebarProps {
  brandName: string;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  activeNav: StudioNavSection;
  onNavigate: (next: StudioNavSection) => void;
  onOpenCommandPalette: () => void;
  discoverNavItems: readonly StudioNavDescriptor[];
  libraryNavItems: readonly StudioNavDescriptor[];
  studioLiveNavItems: readonly StudioNavDescriptor[];
}

export function StudioSidebar({
  brandName,
  isCollapsed,
  onToggleCollapse,
  activeNav,
  onNavigate,
  onOpenCommandPalette,
  discoverNavItems,
  libraryNavItems,
  studioLiveNavItems,
}: StudioSidebarProps) {
  const logoVariant = useLogoVariant();

  function renderNavButton(item: StudioNavDescriptor) {
    const isActive = activeNav === item.id;
    return (
      <button
        key={item.id}
        type="button"
        title={isCollapsed ? item.label : undefined}
        aria-label={isCollapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          onNavigate(item.id);
        }}
        className={`sn-nav-item sn-nav-item--glide relative isolate w-full flex items-center gap-3 rounded-md text-[13px] cursor-pointer ${
          isCollapsed ? 'justify-center h-10' : 'h-9 px-2.5'
        } ${
          isActive
            ? 'font-semibold'
            : 'text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-hover)] font-medium'
        }`}
      >
        {isActive ? (
          <motion.span
            aria-hidden="true"
            layoutId="sn-sidebar-marker"
            className="sn-sidebar-marker"
            transition={MOTION.glide}
          />
        ) : null}
        {item.icon()}
        {!isCollapsed ? (
          <>
            <span className="flex-1 truncate text-left">{item.label}</span>
            {item.badge ? (
              <span className="sn-tabular text-[11px] font-normal text-[var(--sn-text-muted)]">
                {item.badge}
              </span>
            ) : null}
          </>
        ) : null}
      </button>
    );
  }

  function renderGroup(
    label: string | null,
    items: readonly StudioNavDescriptor[],
  ) {
    if (items.length === 0) return null;
    return (
      <div className="space-y-0.5">
        {label && !isCollapsed ? (
          <p className="px-2.5 pt-4 pb-1 text-[11px] font-semibold text-[var(--sn-text-muted)]">
            {label}
          </p>
        ) : label ? (
          <div className="mx-2 my-2 border-t border-[var(--sn-border)]" />
        ) : null}
        {items.map(renderNavButton)}
      </div>
    );
  }

  return (
    <aside aria-label="Seitenleiste" className="sn-sidebar px-2.5 py-3">
      <div
        className={`flex items-center h-10 mb-2 ${
          isCollapsed ? 'justify-center' : 'justify-between pl-1'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onNavigate('overview');
          }}
          title={brandName}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer"
        >
          <BrandLogo
            variant={logoVariant}
            className="w-7 h-7"
            title={`${brandName} Logo`}
          />
          {!isCollapsed ? (
            <span className="font-semibold text-[15px] tracking-tight truncate">
              {brandName}
            </span>
          ) : null}
        </button>
        {!isCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Seitenleiste einklappen"
            title="Seitenleiste einklappen (⌘B)"
            className="sn-icon-btn sn-icon-btn-ghost"
          >
            <ChevronLeftIcon className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {isCollapsed ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Seitenleiste ausklappen"
          title="Seitenleiste ausklappen (⌘B)"
          className="sn-icon-btn sn-icon-btn-ghost mx-auto mb-2"
        >
          <ChevronRightIcon className="w-4 h-4" />
        </button>
      ) : (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Befehle und Schnellsuche öffnen (⌘K)"
          className="mb-1 w-full h-9 flex items-center gap-2 rounded-md border border-[var(--sn-border-strong)] px-2.5 text-[13px] text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)] hover:border-[var(--sn-text-muted)] transition-colors cursor-pointer"
        >
          <SearchIcon className="w-4 h-4" />
          <span className="flex-1 text-left">Suchen …</span>
          <kbd className="text-[11px] font-sans">⌘K</kbd>
        </button>
      )}

      <nav aria-label="Hauptbereiche" className="flex-1 pt-1">
        {renderGroup(null, discoverNavItems)}
        {renderGroup('Mediathek', libraryNavItems)}
        {renderGroup('Mehr', studioLiveNavItems)}
      </nav>
    </aside>
  );
}

/* ==========================================================================
   Kopfzeile
   ========================================================================== */
export interface LiveIngestStatusPillInfo {
  running: boolean;
  scanRunning: boolean;
  discoveredCount: number;
  enrichedCount: number;
  totalActiveTracks: number;
  currentTrackTitle?: string | null | undefined;
}

export interface StudioTopbarProps {
  brandName: string;
  user: PublicUserDto;
  isAdmin: boolean;
  breadcrumb: StudioBreadcrumbInfo;
  historyIdx: number;
  historyLength: number;
  onHistoryBack: () => void;
  onHistoryForward: () => void;
  onNavigate: (next: StudioNavSection) => void;
  onClearDetailSelection: () => void;
  onOpenShortcutsHelp: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  profileMenuRef: RefObject<HTMLDivElement | null>;
  profileMenuOpen: boolean;
  onToggleProfileMenu: () => void;
  onCloseProfileMenu: () => void;
  isSyncingLibrary: boolean;
  onQuickSync: () => void;
  ingestStatus?: LiveIngestStatusPillInfo | null | undefined;
  onLogout: () => void;
}

const MENU_ITEM_CLASS =
  'w-full flex items-center justify-between gap-3 px-3 h-9 rounded-md text-[13px] text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-hover)] transition-colors cursor-pointer';

export function StudioTopbar({
  brandName,
  user,
  isAdmin,
  breadcrumb,
  historyIdx,
  historyLength,
  onHistoryBack,
  onHistoryForward,
  onNavigate,
  onClearDetailSelection,
  onOpenShortcutsHelp,
  theme,
  onToggleTheme,
  profileMenuRef,
  profileMenuOpen,
  onToggleProfileMenu,
  onCloseProfileMenu,
  isSyncingLibrary,
  onQuickSync,
  ingestStatus,
  onLogout,
}: StudioTopbarProps) {
  const logoVariant = useLogoVariant();
  const [uiPrefs, setUiPrefs] = useState(() => loadUiPrefs());
  useEffect(() => {
    const sync = () => {
      setUiPrefs(loadUiPrefs());
    };
    window.addEventListener('sonora:ui-prefs-changed', sync);
    return () => {
      window.removeEventListener('sonora:ui-prefs-changed', sync);
    };
  }, []);

  const userInitials = user.username.slice(0, 2).toUpperCase();
  const isIngestActive = Boolean(
    ingestStatus &&
    (ingestStatus.scanRunning ||
      ingestStatus.running ||
      ingestStatus.discoveredCount > 0),
  );
  const ingestTotal = ingestStatus
    ? Math.max(
        ingestStatus.totalActiveTracks,
        ingestStatus.enrichedCount + ingestStatus.discoveredCount,
      )
    : 0;

  return (
    <header
      className={`sn-topbar px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 ${
        profileMenuOpen ? 'z-[55]' : ''
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('overview');
          }}
          className="lg:hidden flex items-center gap-2 cursor-pointer shrink-0"
        >
          <BrandLogo
            variant={logoVariant}
            className="w-7 h-7"
            title={`${brandName} Logo`}
          />
          <span className="font-semibold text-[15px] tracking-tight">
            {brandName}
          </span>
        </button>

        <div className="hidden lg:flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onHistoryBack}
            disabled={historyIdx <= 0}
            aria-label="Zurück"
            title="Zurück"
            className="sn-icon-btn sn-icon-btn-ghost"
          >
            <ChevronLeftIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onHistoryForward}
            disabled={historyIdx >= historyLength - 1}
            aria-label="Vorwärts"
            title="Vorwärts"
            className="sn-icon-btn sn-icon-btn-ghost"
          >
            <ChevronRightIcon className="w-4 h-4" />
          </button>
        </div>

        <nav
          aria-label="Aktueller Bereich"
          className="hidden lg:flex items-center gap-1.5 min-w-0 text-[13px] ml-1"
        >
          {breadcrumb.detailLabel ? (
            <>
              <button
                type="button"
                onClick={onClearDetailSelection}
                className="text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] transition-colors cursor-pointer shrink-0"
              >
                {breadcrumb.sectionLabel}
              </button>
              <span aria-hidden="true" className="text-[var(--sn-text-muted)]">
                /
              </span>
              <span className="font-medium truncate max-w-[20rem]">
                {breadcrumb.detailLabel}
              </span>
            </>
          ) : (
            <span className="font-medium truncate">
              {breadcrumb.sectionLabel}
            </span>
          )}
        </nav>
      </div>

      <div className="flex items-center gap-1 shrink-0 ml-auto">
        {isIngestActive && ingestStatus ? (
          <span
            role="status"
            aria-live="polite"
            title={
              ingestStatus.currentTrackTitle
                ? `Aktuell: ${ingestStatus.currentTrackTitle}`
                : 'Mediathek wird eingelesen'
            }
            className="hidden sm:inline-flex items-center gap-1.5 mr-1 text-xs text-[var(--sn-text-muted)] sn-tabular"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--sn-accent)]"
            />
            {ingestStatus.running || ingestStatus.discoveredCount > 0
              ? `Einlesen ${String(ingestStatus.enrichedCount)}/${String(ingestTotal)}`
              : 'Scan läuft …'}
          </span>
        ) : null}

        {isAdmin ? (
          <button
            type="button"
            disabled={isSyncingLibrary}
            onClick={onQuickSync}
            aria-label="Mediathek abgleichen"
            title="Neue oder geänderte Dateien einlesen"
            className="sn-icon-btn sn-icon-btn-ghost"
          >
            <RefreshIcon
              className={`w-4 h-4 ${
                isSyncingLibrary || isIngestActive ? 'animate-spin' : ''
              }`}
            />
          </button>
        ) : null}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={
            theme === 'dark'
              ? 'Zum hellen Design wechseln'
              : 'Zum dunklen Design wechseln'
          }
          title={theme === 'dark' ? 'Hell' : 'Dunkel'}
          className="sn-icon-btn sn-icon-btn-ghost hidden sm:inline-flex"
        >
          {theme === 'dark' ? (
            <SunIcon className="w-4 h-4" />
          ) : (
            <MoonIcon className="w-4 h-4" />
          )}
        </button>

        <div ref={profileMenuRef} className="relative ml-1">
          <button
            type="button"
            aria-label="Profil und Einstellungen"
            aria-haspopup="menu"
            aria-expanded={profileMenuOpen}
            onClick={onToggleProfileMenu}
            title={user.username}
            className="w-8 h-8 rounded-full bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-strong)] text-[11px] font-semibold flex items-center justify-center cursor-pointer hover:border-[var(--sn-text-muted)] transition-colors"
          >
            {userInitials}
          </button>

          {profileMenuOpen ? (
            <div
              role="menu"
              aria-label="Profil und Einstellungen"
              className="sn-dialog-surface sn-dialog-enter absolute right-0 top-11 w-72 rounded-lg p-1.5 z-50"
            >
              <div className="px-3 py-2 mb-1 border-b border-[var(--sn-border)]">
                <p className="font-semibold text-[13px] truncate">
                  {user.username}
                </p>
                <p className="text-xs text-[var(--sn-text-muted)]">
                  {user.roleName === 'admin' ? 'Administrator' : 'Mitglied'}
                </p>
              </div>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onNavigate('account');
                }}
                className={MENU_ITEM_CLASS}
              >
                Konto & Zugänge
              </button>
              {isAdmin ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onNavigate('admin');
                  }}
                  className={`${MENU_ITEM_CLASS} lg:hidden`}
                >
                  Verwaltung
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseProfileMenu();
                  onToggleTheme();
                }}
                className={`${MENU_ITEM_CLASS} sm:hidden`}
              >
                <span>Darstellung</span>
                <span className="text-xs text-[var(--sn-text-muted)]">
                  {theme === 'dark' ? 'Dunkel' : 'Hell'}
                </span>
              </button>

              <div className="px-3 py-2.5 my-1 border-y border-[var(--sn-border)] space-y-3">
                <div>
                  <p className="text-xs font-medium text-[var(--sn-text-secondary)] mb-1.5">
                    Akzentfarbe
                  </p>
                  <div
                    role="radiogroup"
                    aria-label="Akzentfarbe"
                    className="flex items-center gap-1"
                  >
                    {ACCENT_PRESETS.map((preset) => {
                      const active = uiPrefs.accentColor === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={preset.label}
                          title={preset.label}
                          onClick={() => {
                            saveUiPrefs({ accentColor: preset.id });
                          }}
                          className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                        >
                          <span
                            aria-hidden="true"
                            className="w-5 h-5 rounded-full"
                            style={{
                              backgroundColor: preset.hex,
                              boxShadow: active
                                ? '0 0 0 2px var(--sn-bg-elevated), 0 0 0 4px var(--sn-text-primary)'
                                : undefined,
                            }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-[var(--sn-text-secondary)] mb-1.5">
                    Logo
                  </p>
                  <div
                    role="radiogroup"
                    aria-label="Logo"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {LOGO_VARIANTS.map((option) => {
                      const active = logoVariant === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          title={option.description}
                          onClick={() => {
                            saveUiPrefs({ logoVariant: option.id });
                          }}
                          className={`flex flex-col items-center gap-1 rounded-md py-2 border text-[11px] cursor-pointer transition-colors ${
                            active
                              ? 'border-[var(--sn-text-primary)] text-[var(--sn-text-primary)]'
                              : 'border-[var(--sn-border)] text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)]'
                          }`}
                        >
                          <BrandLogo variant={option.id} className="w-7 h-7" />
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseProfileMenu();
                  onOpenShortcutsHelp();
                }}
                className={`${MENU_ITEM_CLASS} hidden sm:flex`}
              >
                <span>Tastenkürzel</span>
                <kbd className="text-xs font-sans text-[var(--sn-text-muted)]">
                  ?
                </kbd>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseProfileMenu();
                  onLogout();
                }}
                className={`${MENU_ITEM_CLASS} !text-[var(--sn-danger)]`}
              >
                Abmelden
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

/* ==========================================================================
   Mediathek-Umschalter (bei mehreren Mediatheken)
   ========================================================================== */
export function LibrarySwitcherBar({
  libraries,
  selectedLibraryId,
  onSelectLibrary,
}: {
  libraries: readonly LibraryPublicSummary[];
  selectedLibraryId: string | undefined;
  onSelectLibrary: (libraryId: string | undefined) => void;
}) {
  return (
    <div
      role="region"
      aria-label="Mediathek-Filter"
      className="mb-5 flex items-center gap-1.5 overflow-x-auto pb-1"
    >
      <button
        type="button"
        aria-pressed={selectedLibraryId === undefined}
        onClick={() => {
          onSelectLibrary(undefined);
        }}
        className={`sn-filter-pill ${
          selectedLibraryId === undefined ? 'sn-filter-pill--active' : ''
        }`}
      >
        Alle Mediatheken
      </button>
      {libraries.map((lib) => {
        const isSelected = selectedLibraryId === lib.id;
        return (
          <button
            key={lib.id}
            type="button"
            aria-pressed={isSelected}
            title={lib.name}
            onClick={() => {
              onSelectLibrary(lib.id);
            }}
            className={`sn-filter-pill ${
              isSelected ? 'sn-filter-pill--active' : ''
            }`}
          >
            <span className="truncate max-w-[12rem]">{lib.name}</span>
            <span className="sn-tabular opacity-70">
              {String(lib.trackCount)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   Tab-Leiste (Handy & Tablet)
   ========================================================================== */
const LIBRARY_SECTIONS: readonly StudioNavSection[] = [
  'albums',
  'artists',
  'collections',
  'folders',
  'favorites',
  'playlists',
  'history',
];

const TRAY_VARIANTS: Variants = {
  closed: {
    opacity: 0,
    y: 18,
    scale: 0.92,
    transition: { duration: MOTION.duration.fast, ease: MOTION.easeIn },
  },
  open: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      ...MOTION.pop,
      staggerChildren: MOTION.stagger,
      delayChildren: 0.03,
    },
  },
};

const TRAY_ITEM_VARIANTS: Variants = {
  closed: { opacity: 0, y: 8 },
  open: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION.duration.normal, ease: MOTION.easeOut },
  },
};

const MORE_SECTIONS: readonly StudioNavSection[] = [
  'jam',
  'upnp-remote',
  'account',
  'admin',
];

export function StudioMobileBottomTabs({
  moreNavItems,
  activeNav,
  onNavigate,
}: {
  moreNavItems: readonly StudioNavDescriptor[];
  activeNav: StudioNavSection;
  onNavigate: (next: StudioNavSection) => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreOpen]);

  const tabs: readonly {
    key: string;
    label: string;
    icon: ReactNode;
    target: StudioNavSection | null;
    isActive: boolean;
  }[] = [
    {
      key: 'overview',
      label: 'Start',
      icon: <HomeIcon className="w-5 h-5" />,
      target: 'overview',
      isActive: activeNav === 'overview',
    },
    {
      key: 'search',
      label: 'Suche',
      icon: <SearchIcon className="w-5 h-5" />,
      target: 'search',
      isActive: activeNav === 'search',
    },
    {
      key: 'library',
      label: 'Mediathek',
      icon: <DiscIcon className="w-5 h-5" />,
      target: 'albums',
      isActive: LIBRARY_SECTIONS.includes(activeNav),
    },
    {
      key: 'radio',
      label: 'Radio',
      icon: <RadioIcon className="w-5 h-5" />,
      target: 'radio',
      isActive: activeNav === 'radio',
    },
    {
      key: 'more',
      label: 'Mehr',
      icon: <MoreHorizontalIcon className="w-5 h-5" />,
      target: null,
      isActive: moreOpen || MORE_SECTIONS.includes(activeNav),
    },
  ];

  const lensIndex = moreOpen
    ? tabs.length - 1
    : tabs.findIndex((tab) => tab.isActive);
  const previousLensIndex = useRef(lensIndex);
  const travel =
    lensIndex >= 0 && previousLensIndex.current >= 0
      ? lensIndex - previousLensIndex.current
      : 0;
  useEffect(() => {
    previousLensIndex.current = lensIndex;
  }, [lensIndex]);

  return (
    <>
      <AnimatePresence>
        {moreOpen ? (
          <motion.div
            key="more-backdrop"
            aria-hidden="true"
            onClick={() => {
              setMoreOpen(false);
            }}
            className="fixed inset-0 z-[51] bg-black/40 lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: MOTION.duration.normal }}
          />
        ) : null}
        {moreOpen ? (
          <motion.div
            key="more-tray"
            role="menu"
            aria-label="Weitere Bereiche"
            className="sn-dialog-surface sn-more-tray fixed left-2 right-2 z-[53] rounded-lg p-1.5 lg:hidden"
            style={{
              bottom:
                'calc(var(--sn-tabbar-h) + var(--sn-safe-bottom) + 0.5rem)',
            }}
            variants={TRAY_VARIANTS}
            initial="closed"
            animate="open"
            exit="closed"
          >
            {moreNavItems.map((item) => (
              <motion.button
                key={item.id}
                type="button"
                role="menuitem"
                variants={TRAY_ITEM_VARIANTS}
                whileTap={{ scale: 0.97 }}
                aria-current={activeNav === item.id ? 'page' : undefined}
                onClick={() => {
                  setMoreOpen(false);
                  onNavigate(item.id);
                }}
                className="sn-nav-item w-full flex items-center gap-3 h-11 px-3 rounded-md text-sm text-[var(--sn-text-secondary)] hover:bg-[var(--sn-bg-hover)] cursor-pointer"
              >
                {item.icon()}
                {item.label}
              </motion.button>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <nav aria-label="Hauptnavigation" className="sn-tabbar lg:hidden">
        <div className="sn-tabbar-row relative grid grid-cols-5 max-w-xl mx-auto">
          {lensIndex >= 0 ? (
            <motion.span
              aria-hidden="true"
              data-testid="tabbar-lens"
              className="sn-tabbar-lens-track"
              initial={false}
              animate={{ x: `${String(lensIndex * 100)}%` }}
              transition={MOTION.glide}
            >
              <motion.span
                key={lensIndex}
                className="sn-tabbar-lens"
                style={{ originX: travel > 0 ? 1 : travel < 0 ? 0 : 0.5 }}
                initial={
                  travel === 0
                    ? false
                    : {
                        scaleX: 1 + Math.min(Math.abs(travel), 3) * 0.22,
                        scaleY: 0.82,
                      }
                }
                animate={{ scaleX: 1, scaleY: 1 }}
                transition={{ ...MOTION.pop, delay: 0.04 }}
              />
            </motion.span>
          ) : null}
          {tabs.map((tab, index) => (
            <motion.button
              key={tab.key}
              type="button"
              whileTap={{ scale: 0.9 }}
              transition={MOTION.pop}
              aria-current={tab.isActive && tab.target ? 'page' : undefined}
              aria-expanded={tab.key === 'more' ? moreOpen : undefined}
              onClick={() => {
                if (tab.target) {
                  setMoreOpen(false);
                  onNavigate(tab.target);
                } else {
                  setMoreOpen((prev) => !prev);
                }
              }}
              className={`relative z-[1] flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                index === lensIndex
                  ? 'text-[var(--sn-accent)]'
                  : 'text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)]'
              }`}
            >
              <motion.span
                className="inline-grid place-items-center"
                initial={false}
                animate={
                  index === lensIndex
                    ? {
                        y: [0, -5, 0],
                        scale: [1, 1.14, 1],
                        rotate: tab.key === 'more' && moreOpen ? 90 : 0,
                      }
                    : { y: 0, scale: 1, rotate: 0 }
                }
                transition={{ duration: 0.42, ease: MOTION.easeOut }}
              >
                {tab.icon}
              </motion.span>
              <span>{tab.label}</span>
            </motion.button>
          ))}
        </div>
      </nav>
    </>
  );
}
