import type { LibraryPublicSummary } from '@sonora/core';
import { AnimatePresence, motion } from 'motion/react';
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
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  KeyboardIcon,
  MoonIcon,
  MoreHorizontalIcon,
  RefreshIcon,
  SearchIcon,
  SunIcon,
  UserIcon,
} from '../../components/StudioIcons.js';
import { ACCENT_PRESETS } from '../../design-system/accent.js';
import type { ThemeMode } from '../../design-system/theme.js';
import { loadUiPrefs, saveUiPrefs } from '../../prefs.js';

export interface StudioNavDescriptor {
  id: StudioNavSection;
  label: string;
  badge?: string | undefined;
  isAccentBadge?: boolean | undefined;
  icon: (active: boolean) => ReactNode;
}

export interface StudioSidebarProps {
  brandName: string;
  user?: PublicUserDto | undefined;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  activeNav: StudioNavSection;
  onNavigate: (next: StudioNavSection) => void;
  onOpenCommandPalette: () => void;
  discoverNavItems: readonly StudioNavDescriptor[];
  libraryNavItems: readonly StudioNavDescriptor[];
  studioLiveNavItems: readonly StudioNavDescriptor[];
  tracksCount: number;
  albumsCount: number;
  artistsCount: number;
}

export function StudioSidebar({
  brandName,
  user: _user,
  isCollapsed,
  onToggleCollapse,
  activeNav,
  onNavigate,
  onOpenCommandPalette,
  discoverNavItems,
  libraryNavItems,
  studioLiveNavItems,
  tracksCount,
  albumsCount,
  artistsCount,
}: StudioSidebarProps) {
  function renderSidebarNavButton(item: StudioNavDescriptor) {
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
        className={`sn-nav-item relative w-full flex items-center ${
          isCollapsed
            ? 'justify-center px-2 py-2.5'
            : 'justify-between px-3 py-2.5'
        } rounded-[14px] text-[13px] cursor-pointer group select-none ${
          isActive
            ? 'text-brand font-semibold'
            : 'text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-white/[0.06] font-medium'
        }`}
      >
        {isActive ? (
          <motion.span
            layoutId="sn-sidebar-active-pill"
            aria-hidden="true"
            className="sn-sidebar-active-pill pointer-events-none absolute inset-0 rounded-[14px]"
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
            isCollapsed ? 'justify-center' : 'gap-3 min-w-0'
          }`}
        >
          {item.icon(isActive)}
          {!isCollapsed ? (
            <span className="truncate tracking-[-0.01em]">{item.label}</span>
          ) : null}
        </span>

        {!isCollapsed && item.badge ? (
          <span
            className={`relative z-10 sn-tabular shrink-0 ${
              item.isAccentBadge
                ? 'rounded-md px-1.5 py-0.5 text-[10px] font-bold bg-brand/15 text-brand'
                : `text-[11px] ${
                    isActive
                      ? 'text-brand/85 font-semibold'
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
    <motion.aside
      aria-label="Studio-Seitenleiste"
      initial={false}
      animate={{ width: isCollapsed ? 76 : 256 }}
      transition={{
        duration: 0.24,
        ease: [0.22, 1, 0.36, 1],
      }}
      className="sn-sidebar-luxury fixed left-3 top-3 bottom-3 z-40 hidden lg:flex flex-col justify-between rounded-[26px] py-4 px-3 select-none overflow-y-auto overflow-x-hidden"
    >
      <div className="space-y-4">
        <div
          className={`flex items-center ${
            isCollapsed ? 'justify-center' : 'justify-between gap-2 px-1'
          } pt-0.5`}
        >
          <button
            type="button"
            onClick={() => {
              onNavigate('overview');
            }}
            title={brandName}
            className="group flex items-center gap-2.5 py-1 cursor-pointer text-left min-w-0"
          >
            <div className="relative isolate shrink-0">
              <img
                src="/sonora-logo.png"
                alt={`${brandName} Logo`}
                className="w-8 h-8 rounded-[10px] object-cover shadow-md border border-[var(--sn-border-strong)] transition-transform duration-300 group-hover:scale-105 group-active:scale-95 shrink-0"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-0.5 rounded-[12px] bg-gradient-to-tr from-brand/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 -z-10 blur-[2px]"
              />
            </div>
            {!isCollapsed ? (
              <div className="min-w-0">
                <span className="block font-bold text-[15px] leading-tight tracking-tight text-[var(--sn-text-primary)] truncate">
                  {brandName}
                </span>
              </div>
            ) : null}
          </button>

          {!isCollapsed ? (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Befehlspalette öffnen (⌘K)"
                title="Schnellsuche, Klangprofile & Befehle (⌘K)"
                className="inline-flex min-h-8 items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-[var(--sn-border-subtle)] text-[10px] font-mono font-semibold text-studio-muted hover:text-[var(--sn-text-primary)] active:scale-95 transition-all cursor-pointer"
              >
                <SearchIcon className="w-3 h-3 text-studio-muted" />
                <span>⌘K</span>
              </button>
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Seitenleiste einklappen"
                title="Seitenleiste einklappen (⌘B)"
                className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg text-studio-muted hover:text-[var(--sn-text-primary)] hover:bg-white/[0.07] active:scale-95 transition-all cursor-pointer shrink-0"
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
            </div>
          ) : null}
        </div>

        {isCollapsed ? (
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Befehlspalette öffnen (⌘K)"
              title="Schnellsuche & Befehle (⌘K)"
              className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-[var(--sn-border-subtle)] text-studio-muted hover:text-[var(--sn-text-primary)] active:scale-95 transition-all cursor-pointer"
            >
              <SearchIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Seitenleiste ausklappen"
              title="Seitenleiste ausklappen (⌘B)"
              className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-studio-muted hover:text-[var(--sn-text-primary)] hover:bg-white/[0.07] active:scale-95 transition-all cursor-pointer"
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

        <nav className="space-y-4 pt-1" aria-label="Hauptbereiche">
          <div className="space-y-0.5">
            {!isCollapsed ? (
              <div className="pb-1 px-3 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-studio-muted/70">
                  Entdecken
                </span>
              </div>
            ) : null}
            {discoverNavItems.map(renderSidebarNavButton)}
          </div>

          <div className="space-y-0.5">
            {!isCollapsed ? (
              <div className="pt-1 pb-1 px-3 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-studio-muted/70">
                  Mediathek
                </span>
              </div>
            ) : (
              <div className="mx-3 my-2 border-t border-[var(--sn-border-subtle)]" />
            )}
            {libraryNavItems.map(renderSidebarNavButton)}
          </div>

          <div className="space-y-0.5">
            {!isCollapsed ? (
              <div className="pt-1 pb-1 px-3">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-studio-muted/70">
                  Live &amp; Studio
                </span>
              </div>
            ) : (
              <div className="mx-3 my-2 border-t border-[var(--sn-border-subtle)]" />
            )}
            {studioLiveNavItems.map(renderSidebarNavButton)}
          </div>
        </nav>
      </div>

      {!isCollapsed ? (
        <div className="pt-3 mt-3 border-t border-[var(--sn-border-subtle)]">
          <div className="rounded-[18px] bg-[var(--sn-bg-grouped)] border border-[var(--sn-border-subtle)] p-2.5">
            <p className="text-[11px] font-semibold text-[var(--sn-text-primary)] truncate">
              Mediathek-Bestand
            </p>
            <p className="sn-tabular text-[10px] text-studio-muted truncate">
              {String(albumsCount)} Alben · {String(artistsCount)} Künstler ·{' '}
              {String(tracksCount)} Titel
            </p>
          </div>
        </div>
      ) : null}
    </motion.aside>
  );
}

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
  isSidebarCollapsed: boolean;
  activeNav: StudioNavSection;
  breadcrumb: StudioBreadcrumbInfo;
  historyIdx: number;
  historyLength: number;
  onHistoryBack: () => void;
  onHistoryForward: () => void;
  onNavigate: (next: StudioNavSection) => void;
  onClearDetailSelection: () => void;
  onOpenCommandPalette: () => void;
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

export function StudioTopbar({
  brandName,
  user,
  isAdmin,
  isSidebarCollapsed,
  activeNav,
  breadcrumb,
  historyIdx,
  historyLength,
  onHistoryBack,
  onHistoryForward,
  onNavigate,
  onClearDetailSelection,
  onOpenCommandPalette,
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
  const [accentPrefs, setAccentPrefs] = useState(() => loadUiPrefs());
  useEffect(() => {
    const sync = () => {
      setAccentPrefs(loadUiPrefs());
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
      className={`sn-topbar-luxury fixed top-0 left-0 ${
        isSidebarCollapsed ? 'lg:left-[100px]' : 'lg:left-[284px]'
      } right-0 ${
        profileMenuOpen ? 'z-[55]' : 'z-30'
      } px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3 transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]`}
    >
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('overview');
          }}
          className="lg:hidden flex items-center gap-2 cursor-pointer shrink-0 max-w-[10.5rem]"
        >
          <img
            src="/sonora-logo.png"
            alt={`${brandName} Logo`}
            className="w-7 h-7 rounded-[10px] object-cover shadow-sm border border-[var(--sn-border-strong)] shrink-0"
          />
          <span className="font-bold text-sm tracking-tight text-[var(--sn-text-primary)] truncate">
            {brandName}
          </span>
        </button>

        <div className="hidden sm:inline-flex items-center rounded-full bg-white/[0.045] border border-[var(--sn-border-subtle)] p-0.5 shrink-0">
          <button
            type="button"
            onClick={onHistoryBack}
            disabled={historyIdx <= 0}
            aria-label="Zurück navigieren"
            title="Zurück"
            className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-full text-studio-muted hover:text-[var(--sn-text-primary)] hover:bg-white/[0.08] active:scale-92 disabled:opacity-30 transition-all cursor-pointer"
          >
            <ChevronLeftIcon className="w-3.5 h-3.5" />
          </button>
          <span
            aria-hidden="true"
            className="w-px h-3.5 bg-[var(--sn-border-subtle)] mx-0.5"
          />
          <button
            type="button"
            onClick={onHistoryForward}
            disabled={historyIdx >= historyLength - 1}
            aria-label="Vorwärts navigieren"
            title="Vorwärts"
            className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-full text-studio-muted hover:text-[var(--sn-text-primary)] hover:bg-white/[0.08] active:scale-92 disabled:opacity-30 transition-all cursor-pointer"
          >
            <ChevronRightIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        <nav
          aria-label="Aktueller Bereich"
          className="hidden md:flex items-center gap-1.5 min-w-0 text-xs"
        >
          <span className="text-studio-muted/85 font-medium shrink-0">
            {breadcrumb.category}
          </span>
          <span aria-hidden="true" className="text-studio-muted/55">
            /
          </span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${activeNav}-${breadcrumb.detailLabel ?? ''}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-center gap-1.5 min-w-0"
            >
              {breadcrumb.detailLabel ? (
                <>
                  <button
                    type="button"
                    onClick={onClearDetailSelection}
                    className="font-medium text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] transition-colors cursor-pointer shrink-0"
                  >
                    {breadcrumb.sectionLabel}
                  </button>
                  <span aria-hidden="true" className="text-studio-muted/55">
                    /
                  </span>
                  <span className="font-semibold text-[var(--sn-text-primary)] truncate max-w-[14rem]">
                    {breadcrumb.detailLabel}
                  </span>
                </>
              ) : (
                <span className="font-semibold text-[var(--sn-text-primary)] truncate">
                  {breadcrumb.sectionLabel}
                </span>
              )}
            </motion.div>
          </AnimatePresence>
        </nav>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
        {isIngestActive && ingestStatus ? (
          <div
            role="status"
            aria-live="polite"
            title={
              ingestStatus.currentTrackTitle
                ? `Aktuell: ${ingestStatus.currentTrackTitle}`
                : 'Hintergrund-Synchronisierung & Metadaten-Anreicherung aktiv'
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-brand/35 bg-brand/10 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-semibold text-brand sn-tabular"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-brand animate-pulse"
            />
            <span>
              {ingestStatus.running || ingestStatus.discoveredCount > 0 ? (
                <>
                  <span className="hidden sm:inline">Metadaten: </span>
                  {`${String(ingestStatus.enrichedCount)}/${String(ingestTotal)}`}
                </>
              ) : (
                'Scan…'
              )}
            </span>
          </div>
        ) : null}

        {isAdmin ? (
          <button
            type="button"
            disabled={isSyncingLibrary}
            onClick={onQuickSync}
            aria-label="Mediathek inkrementell abgleichen"
            title="Neue oder geänderte Audiodateien inkrementell im Hintergrund einlesen"
            className="inline-flex items-center gap-1.5 min-h-8 sm:min-h-9 px-2.5 sm:px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--sn-border-subtle)] text-xs text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] transition cursor-pointer disabled:opacity-50"
          >
            <RefreshIcon
              className={`w-3.5 h-3.5 text-brand ${
                isSyncingLibrary || isIngestActive ? 'animate-spin' : ''
              }`}
            />
            <span className="hidden sm:inline text-[11px] font-medium">
              Abgleichen
            </span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Befehlspalette öffnen (⌘K)"
          title="Befehlspalette öffnen (⌘K)"
          className={`${
            isSidebarCollapsed ? 'inline-flex' : 'inline-flex lg:hidden'
          } items-center gap-2 min-h-8 sm:min-h-9 px-2.5 sm:px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-[var(--sn-border-subtle)] text-xs text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] transition cursor-pointer`}
        >
          <SearchIcon className="w-3.5 h-3.5 text-brand" />
          <span className="hidden md:inline text-[11px] font-medium">
            Befehle
          </span>
          <kbd className="hidden sm:inline text-[9px] font-mono text-studio-muted bg-white/[0.06] px-1 py-0.5 rounded">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={
            theme === 'dark'
              ? 'Zum hellen Design wechseln'
              : 'Zum dunklen Design wechseln'
          }
          title={
            theme === 'dark' ? 'Helles Studio-Design' : 'Dunkles Studio-Design'
          }
          className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.1] active:scale-95 border border-[var(--sn-border-subtle)] text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] transition cursor-pointer"
        >
          {theme === 'dark' ? (
            <SunIcon className="w-4 h-4 text-amber-300" />
          ) : (
            <MoonIcon className="w-4 h-4 text-indigo-600" />
          )}
        </button>

        <div ref={profileMenuRef} className="relative">
          <button
            type="button"
            aria-label="Profilmenü & Einstellungen öffnen"
            aria-expanded={profileMenuOpen}
            onClick={onToggleProfileMenu}
            title={`Profil & Einstellungen (${user.username})`}
            className="flex items-center gap-1.5 sm:gap-2 min-h-9 pl-1.5 pr-2 sm:pr-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 border border-[var(--sn-border-subtle)] transition-all duration-200 cursor-pointer"
          >
            <span className="w-6 h-6 rounded-full bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] font-semibold text-[11px] flex items-center justify-center shadow-sm">
              {userInitials}
            </span>
            <span className="hidden sm:inline text-xs font-medium text-[var(--sn-text-primary)]">
              {user.username}
            </span>
            <ChevronDownIcon
              className={`w-3.5 h-3.5 text-studio-muted transition-transform duration-200 ${
                profileMenuOpen
                  ? 'rotate-180 text-[var(--sn-text-primary)]'
                  : ''
              }`}
            />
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
                className="sn-dialog-surface absolute right-0 top-12 w-64 rounded-2xl p-1.5 z-50 text-[13px] origin-top-right"
              >
                <div className="px-3 py-2 border-b border-[var(--sn-border-subtle)] mb-1">
                  <p className="font-semibold text-[var(--sn-text-primary)] truncate">
                    {user.username}
                  </p>
                  <p className="text-[11px] text-studio-muted truncate">
                    {user.roleName === 'admin' ? 'Administrator' : 'Mitglied'}
                  </p>
                </div>

                {isAdmin ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onNavigate('admin');
                    }}
                    className="lg:hidden sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-white/[0.08] transition cursor-pointer"
                  >
                    <span>Admin Studio</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onNavigate('account');
                  }}
                  className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-white/[0.08] transition cursor-pointer"
                >
                  <span>Konto &amp; API-Schlüssel</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseProfileMenu();
                    onToggleTheme();
                  }}
                  className="sm:hidden sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-white/[0.08] transition cursor-pointer"
                >
                  <span>Darstellung</span>
                  <span className="text-[11px] text-studio-muted">
                    {theme === 'dark' ? 'Hell' : 'Dunkel'}
                  </span>
                </button>

                <div className="px-3 py-2 space-y-2 border-y border-[var(--sn-border-subtle)] my-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--sn-text-secondary)]">
                      Akzent
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Akzentmodus"
                      className="inline-flex rounded-full p-0.5 bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)]"
                    >
                      {(
                        [
                          { id: 'cover', label: 'Cover' },
                          { id: 'fixed', label: 'Fest' },
                        ] as const
                      ).map((modeOpt) => {
                        const active = accentPrefs.accentMode === modeOpt.id;
                        return (
                          <button
                            key={modeOpt.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => {
                              saveUiPrefs({ accentMode: modeOpt.id });
                            }}
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                              active
                                ? 'bg-[var(--sn-accent)] text-[var(--sn-accent-contrast)] shadow-sm'
                                : 'text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)]'
                            }`}
                          >
                            {modeOpt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Akzentfarbe"
                    className={`flex items-center justify-between transition-opacity ${
                      accentPrefs.accentMode === 'cover'
                        ? 'opacity-55 hover:opacity-100'
                        : ''
                    }`}
                  >
                    {ACCENT_PRESETS.map((preset) => {
                      const active =
                        accentPrefs.accentMode === 'fixed' &&
                        accentPrefs.accentColor === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={preset.label}
                          title={preset.label}
                          onClick={() => {
                            saveUiPrefs({
                              accentMode: 'fixed',
                              accentColor: preset.id,
                            });
                          }}
                          className="min-h-9 min-w-9 rounded-full flex items-center justify-center transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sn-focus-ring)] cursor-pointer"
                        >
                          <span
                            aria-hidden="true"
                            className="w-6 h-6 rounded-full border-2 transition-transform"
                            style={{
                              backgroundColor: preset.hex,
                              borderColor: active
                                ? 'var(--sn-text-primary)'
                                : 'transparent',
                              transform: active ? 'scale(1.12)' : undefined,
                            }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseProfileMenu();
                    onOpenShortcutsHelp();
                  }}
                  className="sn-nav-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)] hover:bg-white/[0.08] transition cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <KeyboardIcon className="w-3.5 h-3.5 text-brand" />
                    <span>Tastenkürzel</span>
                  </span>
                  <kbd className="text-[10px] font-mono text-studio-muted">
                    ?
                  </kbd>
                </button>

                <div className="my-1 border-t border-[var(--sn-border-subtle)]" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCloseProfileMenu();
                    onLogout();
                  }}
                  className="sn-nav-item sn-text-danger w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <span>Abmelden</span>
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}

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
      className="mb-4 flex items-center gap-1.5 overflow-x-auto sm:overflow-visible sm:flex-wrap rounded-2xl border border-[var(--sn-border-subtle)] bg-white/[0.03] px-2.5 sm:px-3 py-1.5 sm:py-2"
    >
      <span className="hidden sm:inline px-1.5 text-[11px] font-semibold uppercase tracking-wider text-studio-muted shrink-0">
        Mediathek
      </span>
      <button
        type="button"
        aria-pressed={selectedLibraryId === undefined}
        onClick={() => {
          onSelectLibrary(undefined);
        }}
        className={`sn-filter-pill shrink-0 whitespace-nowrap ${
          selectedLibraryId === undefined ? 'sn-filter-pill--active' : ''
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
            title={lib.name}
            onClick={() => {
              onSelectLibrary(lib.id);
            }}
            className={`sn-filter-pill shrink-0 whitespace-nowrap ${
              isLibSelected ? 'sn-filter-pill--active' : ''
            }`}
          >
            <span className="truncate max-w-[10rem] sm:max-w-[12rem]">
              {lib.name}
            </span>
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
  );
}

export function StudioMobileBottomTabs({
  allMobileNavItems,
  activeNav,
  onNavigate,
  isAdmin = false,
  onQuickSearch,
}: {
  allMobileNavItems: readonly StudioNavDescriptor[];
  activeNav: StudioNavSection;
  onNavigate: (next: StudioNavSection) => void;
  isAdmin?: boolean | undefined;
  onQuickSearch?: ((query: string) => void) | undefined;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastValidLensIdxRef = useRef(0);

  useEffect(() => {
    if (quickSearchOpen) {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 120);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [quickSearchOpen]);

  useEffect(() => {
    if (!moreOpen && !quickSearchOpen) return undefined;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        setQuickSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreOpen, quickSearchOpen]);

  // Primary 4 tabs: Start · Mediathek · Radio · Mehr (with detached circular Search button on the right)
  const primaryTabs: readonly {
    key: 'overview' | 'library' | 'radio' | 'more';
    label: string;
    target?: StudioNavSection;
    isActive: boolean;
  }[] = [
    {
      key: 'overview',
      label: 'Start',
      target: 'overview',
      isActive: activeNav === 'overview' && !moreOpen,
    },
    {
      key: 'library',
      label: 'Mediathek',
      target: 'albums',
      isActive:
        !moreOpen &&
        [
          'albums',
          'artists',
          'collections',
          'folders',
          'favorites',
          'playlists',
          'history',
        ].includes(activeNav),
    },
    {
      key: 'radio',
      label: 'Radio',
      target: 'radio',
      isActive: activeNav === 'radio' && !moreOpen,
    },
    {
      key: 'more',
      label: 'Mehr',
      isActive:
        moreOpen ||
        activeNav === 'jam' ||
        activeNav === 'upnp-remote' ||
        activeNav === 'admin' ||
        activeNav === 'account',
    },
  ];

  const activeLensIdx = primaryTabs.findIndex((t) => t.isActive);
  if (activeLensIdx >= 0) {
    lastValidLensIdxRef.current = activeLensIdx;
  }
  const lensIndex =
    activeLensIdx >= 0 ? activeLensIdx : lastValidLensIdxRef.current;

  const moreItems: readonly StudioNavSection[] = isAdmin
    ? ['jam', 'upnp-remote', 'account', 'admin']
    : ['jam', 'upnp-remote', 'account'];

  const renderTabIcon = (
    key: 'overview' | 'library' | 'radio' | 'more',
    isActive: boolean,
  ) => {
    if (key === 'more') {
      return moreOpen ? (
        <CloseIcon className="w-[19px] h-[19px]" />
      ) : (
        <MoreHorizontalIcon className="w-[19px] h-[19px]" />
      );
    }
    const lookupId: StudioNavSection =
      key === 'overview' ? 'overview' : key === 'radio' ? 'radio' : 'albums';
    const desc = allMobileNavItems.find((item) => item.id === lookupId);
    return desc ? desc.icon(isActive) : null;
  };

  return (
    <>
      {moreOpen || quickSearchOpen ? (
        <div
          aria-hidden="true"
          onClick={() => {
            setMoreOpen(false);
            setQuickSearchOpen(false);
          }}
          className="fixed inset-0 z-[50] bg-black/35 backdrop-blur-[2px] lg:hidden"
        />
      ) : null}

      <div
        className="fixed inset-x-0 bottom-0 z-[51] lg:hidden px-3 pt-2 pointer-events-none"
        style={{
          paddingBottom: 'max(0.65rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="pointer-events-auto flex items-end gap-2 max-w-lg mx-auto">
          <nav
            aria-label="Hauptnavigation"
            className="sn-liquid-glass flex-1 rounded-[26px] p-1 text-[10.5px] font-semibold"
          >
            {/* Upward-Morphing Inline Mehr Tray */}
            <div className={`sn-morph-tray ${moreOpen ? 'open' : ''}`}>
              <div className="sn-morph-tray-inner">
                <div
                  className={`grid ${moreItems.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-1 pb-1.5 mb-1 border-b`}
                  style={{ borderColor: 'var(--sn-border)' }}
                >
                  {moreItems.map((id) => {
                    const desc = allMobileNavItems.find(
                      (item) => item.id === id,
                    );
                    const active = activeNav === id;
                    const label =
                      id === 'jam'
                        ? 'Party & Remote'
                        : id === 'upnp-remote'
                          ? 'Fernbedienung'
                          : id === 'admin'
                            ? 'Admin Studio'
                            : (desc?.label ?? 'Konto');
                    const renderedIcon = desc ? (
                      desc.icon(active)
                    ) : id === 'account' ? (
                      <UserIcon className="w-4 h-4 shrink-0" />
                    ) : null;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setMoreOpen(false);
                          setQuickSearchOpen(false);
                          onNavigate(id);
                        }}
                        className={`py-2 px-2 rounded-2xl flex flex-col items-center gap-1 transition active:scale-95 ${
                          active
                            ? 'bg-[var(--sn-bg-interactive)]'
                            : 'hover:bg-[var(--sn-bg-interactive)]/60'
                        }`}
                        style={{
                          color: active
                            ? 'var(--sn-accent)'
                            : 'var(--sn-text-secondary)',
                        }}
                      >
                        {renderedIcon}
                        <span className="text-[11px] font-semibold truncate max-w-full">
                          {label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Upward-Morphing Thumb-First Quick-Search Tray */}
            <div className={`sn-morph-tray ${quickSearchOpen ? 'open' : ''}`}>
              <div className="sn-morph-tray-inner">
                <div
                  className="flex items-center gap-2 px-2.5 py-2 mb-1 border-b rounded-xl focus-within:ring-2 focus-within:ring-[var(--sn-focus-ring)]"
                  style={{ borderColor: 'var(--sn-border)' }}
                >
                  <SearchIcon className="w-4 h-4 shrink-0 text-[var(--sn-text-muted)]" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={quickQuery}
                    onChange={(e) => {
                      const next = e.target.value;
                      setQuickQuery(next);
                      onQuickSearch?.(next);
                      if (activeNav !== 'search' && next.trim().length > 0) {
                        onNavigate('search');
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        onQuickSearch?.(quickQuery);
                        onNavigate('search');
                      } else if (e.key === 'Escape') {
                        setQuickSearchOpen(false);
                      }
                    }}
                    placeholder="Schnellsuche mit dem Daumen…"
                    aria-label="Schnellsuche"
                    className="bg-transparent outline-none w-full font-normal text-[var(--sn-text-primary)] placeholder:text-[var(--sn-text-muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSearchOpen(false);
                      setQuickQuery('');
                      onQuickSearch?.('');
                    }}
                    className="w-10 h-10 min-h-10 min-w-10 rounded-full flex items-center justify-center shrink-0 bg-white/10 hover:bg-[var(--sn-bg-interactive)] text-[var(--sn-text-secondary)] transition"
                    aria-label="Schnellsuche schließen"
                  >
                    <CloseIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Primary 4 Tabs with Gliding Liquid Glass Lens */}
            <div className="relative grid grid-cols-4">
              <span
                className="sn-tab-lens"
                style={{
                  opacity: activeLensIdx >= 0 ? 1 : 0,
                  transform: `translateX(${String(lensIndex * 100)}%)`,
                }}
                aria-hidden="true"
              >
                <span key={lensIndex} className="sn-tab-lens-blob" />
              </span>
              {primaryTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  aria-current={tab.isActive ? 'page' : undefined}
                  aria-expanded={tab.key === 'more' ? moreOpen : undefined}
                  onClick={() => {
                    if (tab.key === 'more') {
                      setQuickSearchOpen(false);
                      setMoreOpen((prev) => !prev);
                    } else if (tab.target) {
                      setMoreOpen(false);
                      setQuickSearchOpen(false);
                      onNavigate(tab.target);
                    }
                  }}
                  className={`relative z-10 py-1.5 rounded-full flex flex-col items-center gap-0.5 transition-colors duration-200 ${
                    tab.isActive ? 'sn-tab-icon-pop' : ''
                  }`}
                  style={{
                    color: tab.isActive
                      ? 'var(--sn-accent)'
                      : 'var(--sn-text-secondary)',
                  }}
                >
                  {renderTabIcon(tab.key, tab.isActive)}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>
          </nav>

          {/* Detached Circular iOS 26 Search Liquid Glass Pill */}
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              if (quickSearchOpen) {
                setQuickSearchOpen(false);
              } else {
                setQuickSearchOpen(true);
              }
            }}
            aria-label="Schnellsuche"
            aria-expanded={quickSearchOpen}
            className="sn-liquid-glass w-[52px] h-[52px] rounded-full shrink-0 flex items-center justify-center active:scale-90 transition"
            style={{
              color:
                activeNav === 'search' || quickSearchOpen
                  ? 'var(--sn-accent)'
                  : 'var(--sn-text-primary)',
            }}
          >
            <SearchIcon className="w-5 h-5" />
          </button>
        </div>
      </div>
    </>
  );
}
