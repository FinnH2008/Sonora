import { useEffect, useState } from 'react';
import {
  Button,
  Cover,
  IconButton,
  Input,
  List,
  Sheet,
  Skeleton,
  Slider,
  type TabItem,
  Tabs,
  TrackRow,
  useToast,
} from './components.js';
import {
  type ArtworkTintId,
  COLOR_TOKENS_SPEC,
  formatDurationAccessible,
  formatDurationSeconds,
  SPACING_AND_RADII_SPEC,
  stepSliderValue,
  type ThemeMode,
  TYPE_SCALE_SPEC,
} from './theme.js';

interface DemoTrack {
  id: string;
  trackNumber: number;
  title: string;
  artist: string;
  album: string;
  year: number;
  codec: string;
  durationSeconds: number;
  tint: ArtworkTintId;
}

const DEFAULT_DEMO_TRACK: DemoTrack = {
  id: 'trk-1',
  trackNumber: 1,
  title: 'Aurora Horizon',
  artist: 'Solaris Ensemble',
  album: 'Northern Lights',
  year: 2024,
  codec: 'FLAC 940 kbps',
  durationSeconds: 258,
  tint: 'amber',
};

const STUDIO_DEMO_TRACKS: readonly DemoTrack[] = [
  DEFAULT_DEMO_TRACK,
  {
    id: 'trk-2',
    trackNumber: 2,
    title: 'Subzero Echoes',
    artist: 'Kiasmos & Olafur',
    album: 'Fjord Sessions',
    year: 2023,
    codec: 'FLAC 880 kbps',
    durationSeconds: 312,
    tint: 'cobalt',
  },
  {
    id: 'trk-3',
    trackNumber: 3,
    title: 'Moss & Modular',
    artist: 'Botanical Tape',
    album: 'Greenhouse Vol. II',
    year: 2025,
    codec: 'Opus 160 kbps',
    durationSeconds: 194,
    tint: 'emerald',
  },
  {
    id: 'trk-4',
    trackNumber: 4,
    title: 'Velvet Analogue',
    artist: 'Nils & The Chamber',
    album: 'Late Night Tape',
    year: 2022,
    codec: 'FLAC 1024 kbps',
    durationSeconds: 276,
    tint: 'rose',
  },
];

const GALLERY_TABS: readonly TabItem[] = [
  { id: 'sketches', label: '01. Three Core Sketches' },
  { id: 'tokens', label: '02. Design Tokens & WCAG' },
  { id: 'primitives', label: '03. All 10 Primitives' },
];

const TINT_OPTIONS: readonly { id: ArtworkTintId; label: string }[] = [
  { id: 'amber', label: 'Amber Sleeve' },
  { id: 'cobalt', label: 'Cobalt Sleeve' },
  { id: 'emerald', label: 'Emerald Sleeve' },
  { id: 'rose', label: 'Rose Sleeve' },
  { id: 'slate', label: 'Slate Sleeve' },
];

export interface GalleryViewProps {
  brandName: string;
  healthStatus: string;
  healthError?: string | undefined;
  isFetchingHealth: boolean;
  onRefetchHealth: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function GalleryView({
  brandName,
  healthStatus,
  healthError,
  isFetchingHealth,
  onRefetchHealth,
  theme,
  onToggleTheme,
}: GalleryViewProps) {
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState<string>('sketches');
  const [activeTrackId, setActiveTrackId] = useState<string>('trk-1');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [seekSeconds, setSeekSeconds] = useState<number>(102);
  const [volumePercent, setVolumePercent] = useState<number>(78);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [starredIds, setStarredIds] = useState<Set<string>>(
    () => new Set(['trk-1']),
  );
  const [queueCount, setQueueCount] = useState<number>(4);
  const [filterQuery, setFilterQuery] = useState<string>('');
  const [showSkeletons, setShowSkeletons] = useState<boolean>(false);
  const [isPlayerSheetOpen, setIsPlayerSheetOpen] = useState<boolean>(false);
  const [customTintOverride, setCustomTintOverride] =
    useState<ArtworkTintId | null>(null);

  const activeTrack =
    STUDIO_DEMO_TRACKS.find((t) => t.id === activeTrackId) ??
    DEFAULT_DEMO_TRACK;
  const effectiveTint: ArtworkTintId = customTintOverride ?? activeTrack.tint;

  // Advance seek scrubber every second while playing
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setSeekSeconds((prev) =>
        prev + 1 >= activeTrack.durationSeconds ? 0 : prev + 1,
      );
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, activeTrack.durationSeconds]);

  const filteredTracks = STUDIO_DEMO_TRACKS.filter((track) => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      track.title.toLowerCase().includes(q) ||
      track.artist.toLowerCase().includes(q) ||
      track.album.toLowerCase().includes(q)
    );
  });

  function selectTrack(track: DemoTrack) {
    if (track.id === activeTrackId) {
      setIsPlaying((prev) => !prev);
    } else {
      setActiveTrackId(track.id);
      setSeekSeconds(0);
      setCustomTintOverride(null);
      setIsPlaying(true);
      pushToast(`Playing "${track.title}"`, `${track.artist} · ${track.album}`);
    }
  }

  function stepTrack(direction: -1 | 1) {
    const idx = STUDIO_DEMO_TRACKS.findIndex((t) => t.id === activeTrack.id);
    const nextIdx =
      (idx + direction + STUDIO_DEMO_TRACKS.length) % STUDIO_DEMO_TRACKS.length;
    const nextTrack = STUDIO_DEMO_TRACKS[nextIdx];
    if (nextTrack) {
      setActiveTrackId(nextTrack.id);
      setSeekSeconds(0);
      setCustomTintOverride(null);
      pushToast(`Switched to "${nextTrack.title}"`, nextTrack.artist);
    }
  }

  function toggleStar(track: DemoTrack) {
    setStarredIds((prev) => {
      const next = new Set(prev);
      if (next.has(track.id)) {
        next.delete(track.id);
        pushToast(`Removed "${track.title}" from Favorites`);
      } else {
        next.add(track.id);
        pushToast(`Saved "${track.title}" to Favorites`, track.album);
      }
      return next;
    });
  }

  const displayedVolume = isMuted ? 0 : volumePercent;

  return (
    <div
      data-theme={theme}
      data-art-tint={effectiveTint}
      className="sn-app-shell"
    >
      {/* Top Application & Design System Bar */}
      <header className="sn-hairline-b sticky top-0 z-20 backdrop-blur-md bg-[var(--sn-bg-glass)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight sn-text-primary">
                  {brandName}
                </h1>
                <span className="text-xs sn-text-muted">·</span>
                <span className="text-xs sn-text-secondary">
                  PWA Design System &amp; Gallery
                </span>
              </div>
              <p className="text-xs sn-text-muted mt-0.5">
                Server health:{' '}
                <span className="sn-tabular font-semibold sn-text-primary">
                  {healthStatus}
                </span>
                {healthError ? ` (${healthError})` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={onRefetchHealth}
              disabled={isFetchingHealth}
            >
              {isFetchingHealth ? 'Refetching...' : 'Refetch Health'}
            </Button>

            <Button
              variant="secondary"
              onClick={onToggleTheme}
              ariaLabel={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
            </Button>

            <Button
              variant="primary"
              onClick={() => {
                setIsPlayerSheetOpen(true);
              }}
            >
              Open Player Sheet
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-12 space-y-8">
        {/* Intro & Section Navigation */}
        <div className="flex flex-col gap-4 pb-6 sn-hairline-b">
          <div>
            <p className="text-xs sn-text-muted">Prompt 8 Visual Foundation</p>
            <h2 className="text-2xl font-bold tracking-tight sn-text-primary mt-1">
              Calm, Content-First Audio Interface System
            </h2>
            <p className="text-sm sn-text-secondary mt-1 max-w-2xl">
              Zero external font requests, WCAG AA verified contrast in both
              dark and light modes, 44 px minimum touch targets, and restrained
              ambient color pulled from the active album sleeve.
            </p>
          </div>

          <div>
            <Tabs
              ariaLabel="Design system sections"
              tabs={GALLERY_TABS}
              activeId={activeTab}
              onChange={setActiveTab}
            />
          </div>
        </div>

        {/* =================================================================
            TAB 1: THREE CORE COMPONENT SKETCHES
            ================================================================= */}
        {activeTab === 'sketches' && (
          <div
            className="space-y-8"
            role="tabpanel"
            aria-label="Three Core Sketches"
          >
            {/* Sketch 1: Seek & Volume Sliders */}
            <section
              aria-labelledby="sketch-1-heading"
              className="sn-surface-tinted p-5 sm:p-7 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs sn-text-muted">Component Sketch 01</p>
                  <h3
                    id="sketch-1-heading"
                    className="text-lg font-semibold sn-text-primary mt-0.5"
                  >
                    Precision Seek &amp; Volume Scrubbers (Slider)
                  </h3>
                  <p className="text-sm sn-text-secondary mt-1">
                    44 px touch hit-target height, keyboard arrow/Home/End
                    stepping, and tabular-numeral timestamps.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSeekSeconds((s) =>
                        stepSliderValue(s, -15, 0, activeTrack.durationSeconds),
                      );
                    }}
                  >
                    -15s
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setIsPlaying((p) => !p);
                    }}
                  >
                    {isPlaying ? 'Pause Scrubber' : 'Play Scrubber'}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSeekSeconds((s) =>
                        stepSliderValue(s, 15, 0, activeTrack.durationSeconds),
                      );
                    }}
                  >
                    +15s
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2">
                <div className="lg:col-span-2 sn-surface p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs sn-text-secondary">
                    <span>
                      Track Position ·{' '}
                      <strong className="sn-text-primary">
                        {activeTrack.title}
                      </strong>
                    </span>
                    <span className="sn-tabular">
                      Remaining:{' '}
                      {formatDurationSeconds(
                        Math.max(0, activeTrack.durationSeconds - seekSeconds),
                      )}
                    </span>
                  </div>
                  <Slider
                    label="Seek playback position"
                    min={0}
                    max={activeTrack.durationSeconds}
                    value={seekSeconds}
                    onChange={setSeekSeconds}
                    leadingLabel={formatDurationSeconds(seekSeconds)}
                    trailingLabel={formatDurationSeconds(
                      activeTrack.durationSeconds,
                    )}
                    valueText={`${formatDurationAccessible(seekSeconds)} of ${formatDurationAccessible(activeTrack.durationSeconds)}`}
                  />
                </div>

                <div className="sn-surface p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs sn-text-secondary">
                    <span>Output Level</span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMuted((m) => !m);
                      }}
                      className="underline cursor-pointer sn-text-primary"
                    >
                      {isMuted ? 'Unmute' : 'Mute'}
                    </button>
                  </div>
                  <Slider
                    label="Output volume"
                    min={0}
                    max={100}
                    value={displayedVolume}
                    onChange={(val) => {
                      setIsMuted(false);
                      setVolumePercent(val);
                    }}
                    leadingLabel="Vol"
                    trailingLabel={`${String(displayedVolume)}%`}
                    valueText={`Volume ${String(displayedVolume)} percent`}
                  />
                </div>
              </div>
            </section>

            {/* Sketch 2: Cover + Media Track List */}
            <section
              aria-labelledby="sketch-2-heading"
              className="sn-surface p-5 sm:p-7 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs sn-text-muted">Component Sketch 02</p>
                  <h3
                    id="sketch-2-heading"
                    className="text-lg font-semibold sn-text-primary mt-0.5"
                  >
                    Album Artwork Sleeve &amp; Track Rows (Cover, List &amp;
                    TrackRow)
                  </h3>
                  <p className="text-sm sn-text-secondary mt-1">
                    Select any track below to switch the active album cover and
                    automatically pull its restrained ambient tint into the
                    player surfaces.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setShowSkeletons((s) => !s);
                    }}
                  >
                    {showSkeletons
                      ? 'Show Live Track Rows'
                      : 'Preview Skeleton State'}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                {/* Featured Album Sleeve */}
                <div className="md:col-span-4 sn-surface-tinted p-5 flex flex-col items-center text-center gap-4">
                  <Cover
                    title={activeTrack.album}
                    subtitle={activeTrack.artist}
                    tint={effectiveTint}
                    size="lg"
                  />
                  <div>
                    <h4 className="text-base font-semibold sn-text-primary">
                      {activeTrack.album}
                    </h4>
                    <p className="text-xs sn-text-secondary mt-0.5">
                      {activeTrack.artist} · {String(activeTrack.year)}
                    </p>
                  </div>

                  <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                    {TINT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setCustomTintOverride(opt.id);
                          pushToast(`Applied ${opt.label} ambient tint`);
                        }}
                        className={`px-2.5 py-1.5 text-xs rounded-md cursor-pointer border transition-colors ${
                          effectiveTint === opt.id
                            ? 'sn-text-primary border-[var(--sn-accent)] bg-[var(--sn-bg-interactive)] font-semibold'
                            : 'sn-text-secondary border-transparent hover:bg-[var(--sn-bg-interactive)]'
                        }`}
                      >
                        {opt.label.replace(' Sleeve', '')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Filterable Track List */}
                <div className="md:col-span-8 space-y-4">
                  <Input
                    label="Filter studio catalog"
                    placeholder="Filter by track title, artist, or album..."
                    value={filterQuery}
                    onChange={(e) => {
                      setFilterQuery(e.target.value);
                    }}
                    rightSlot={
                      filterQuery ? (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setFilterQuery('');
                          }}
                        >
                          Clear
                        </Button>
                      ) : undefined
                    }
                  />

                  {showSkeletons ? (
                    <Skeleton variant="row" count={4} />
                  ) : filteredTracks.length === 0 ? (
                    <div className="p-8 text-center sn-surface-interactive">
                      <p className="text-sm sn-text-secondary">
                        No tracks match &ldquo;{filterQuery}&rdquo;.
                      </p>
                    </div>
                  ) : (
                    <List ariaLabel="Studio reference tracks">
                      {filteredTracks.map((track) => (
                        <TrackRow
                          key={track.id}
                          trackNumber={track.trackNumber}
                          title={track.title}
                          artist={track.artist}
                          album={track.album}
                          codec={track.codec}
                          durationSeconds={track.durationSeconds}
                          tint={track.tint}
                          isPlaying={isPlaying && activeTrack.id === track.id}
                          isStarred={starredIds.has(track.id)}
                          onPlayToggle={() => {
                            selectTrack(track);
                          }}
                          onStarToggle={() => {
                            toggleStar(track);
                          }}
                          onAddToQueue={() => {
                            setQueueCount((c) => c + 1);
                            pushToast(
                              `Added "${track.title}" to Queue`,
                              `Queue now has ${String(queueCount + 1)} tracks`,
                            );
                          }}
                        />
                      ))}
                    </List>
                  )}
                </div>
              </div>
            </section>

            {/* Sketch 3: Mobile-First Mini-Player & Full-Screen Player Sheet */}
            <section
              aria-labelledby="sketch-3-heading"
              className="sn-surface p-5 sm:p-7 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs sn-text-muted">Component Sketch 03</p>
                  <h3
                    id="sketch-3-heading"
                    className="text-lg font-semibold sn-text-primary mt-0.5"
                  >
                    Persistent Mini-Player &amp; Full-Screen Player Sheet
                    (Sheet)
                  </h3>
                  <p className="text-sm sn-text-secondary mt-1">
                    Anchored to the viewport bottom with safe-area inset support
                    (env(safe-area-inset-bottom)). Click the docked mini-player
                    or the button here to open the full-screen player sheet.
                  </p>
                </div>

                <Button
                  variant="primary"
                  onClick={() => {
                    setIsPlayerSheetOpen(true);
                  }}
                >
                  Expand Full-Screen Player Sheet
                </Button>
              </div>
            </section>
          </div>
        )}

        {/* =================================================================
            TAB 2: DESIGN TOKENS & WCAG AA CONTRAST MATRIX
            ================================================================= */}
        {activeTab === 'tokens' && (
          <div className="space-y-8" role="tabpanel" aria-label="Design Tokens">
            <section className="sn-surface p-5 sm:p-7 space-y-4">
              <h3 className="text-lg font-semibold sn-text-primary">
                Color Tokens &amp; WCAG AA Contrast Verification
              </h3>
              <p className="text-sm sn-text-secondary">
                All text tokens exceed the WCAG 2.1 AA 4.5:1 normal-text
                contrast floor in both Dark (`#0c0d10`) and Light (`#f7f6f2`)
                themes.
              </p>

              <div className="overflow-x-auto pt-2">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="sn-hairline-b sn-text-muted text-xs">
                      <th className="py-2.5 pr-4 font-medium">CSS Variable</th>
                      <th className="py-2.5 px-4 font-medium">Semantic Role</th>
                      <th className="py-2.5 px-4 font-medium">Dark Value</th>
                      <th className="py-2.5 px-4 font-medium">Light Value</th>
                      <th className="py-2.5 pl-4 font-medium text-right">
                        Contrast (Dark / Light)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {COLOR_TOKENS_SPEC.map((tok) => (
                      <tr key={tok.variable} className="sn-hairline-b">
                        <td className="py-3 pr-4 sn-tabular font-semibold sn-text-primary">
                          {tok.variable}
                        </td>
                        <td className="py-3 px-4 sn-text-secondary">
                          {tok.role}
                        </td>
                        <td className="py-3 px-4 sn-tabular sn-text-secondary">
                          {tok.darkValue}
                        </td>
                        <td className="py-3 px-4 sn-tabular sn-text-secondary">
                          {tok.lightValue}
                        </td>
                        <td className="py-3 pl-4 sn-tabular text-right sn-text-primary">
                          {tok.darkContrastRatio.toFixed(1)}:1 /{' '}
                          {tok.lightContrastRatio.toFixed(1)}:1
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="sn-surface p-5 sm:p-6 space-y-4">
                <h3 className="text-lg font-semibold sn-text-primary">
                  Type Scale (`--sn-text-*`)
                </h3>
                <ul className="space-y-3">
                  {TYPE_SCALE_SPEC.map((item) => (
                    <li
                      key={item.variable}
                      className="sn-hairline-b pb-2.5 last:border-b-0"
                    >
                      <div className="flex items-center justify-between text-xs sn-tabular sn-text-muted">
                        <span>{item.variable}</span>
                        <span>{item.value}</span>
                      </div>
                      <p className="text-sm sn-text-primary font-medium mt-1">
                        {item.usage}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="sn-surface p-5 sm:p-6 space-y-4">
                <h3 className="text-lg font-semibold sn-text-primary">
                  Spacing, Radii &amp; Touch Targets
                </h3>
                <ul className="space-y-3">
                  {SPACING_AND_RADII_SPEC.map((item) => (
                    <li
                      key={item.variable}
                      className="sn-hairline-b pb-2.5 last:border-b-0"
                    >
                      <div className="flex items-center justify-between text-xs sn-tabular sn-text-muted">
                        <span>{item.variable}</span>
                        <span>{item.value}</span>
                      </div>
                      <p className="text-sm sn-text-primary font-medium mt-1">
                        {item.usage}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 3: ALL 10 HAND-BUILT PRIMITIVES
            ================================================================= */}
        {activeTab === 'primitives' && (
          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-6"
            role="tabpanel"
            aria-label="All 10 Primitives"
          >
            <section className="sn-surface p-5 space-y-4">
              <h3 className="text-base font-semibold sn-text-primary">
                1. Button &amp; 2. IconButton (44 px Touch Targets)
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="primary"
                  onClick={() => {
                    pushToast('Primary Button clicked');
                  }}
                >
                  Primary Action
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    pushToast('Secondary Button clicked');
                  }}
                >
                  Secondary
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    pushToast('Ghost Button clicked');
                  }}
                >
                  Ghost
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    pushToast('Danger Action triggered');
                  }}
                >
                  Revoke Key
                </Button>
                <IconButton
                  label="Favorite current track"
                  variant="surface"
                  active={starredIds.has(activeTrack.id)}
                  onClick={() => {
                    toggleStar(activeTrack);
                  }}
                >
                  ♥
                </IconButton>
              </div>
            </section>

            <section className="sn-surface p-5 space-y-4">
              <h3 className="text-base font-semibold sn-text-primary">
                3. Input &amp; 9. Toast Notification
              </h3>
              <Input
                label="Playlist Name"
                placeholder="Late Night Analog..."
                hint="Stored per-user with public/private visibility."
                rightSlot={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      pushToast(
                        'Toast Notification',
                        'Polite aria-live region updated.',
                      );
                    }}
                  >
                    Send Toast
                  </Button>
                }
              />
            </section>

            <section className="sn-surface p-5 space-y-4">
              <h3 className="text-base font-semibold sn-text-primary">
                6. Cover Sizes (`sm`, `md`, `lg`)
              </h3>
              <div className="flex items-end gap-4">
                <Cover title="Small" tint="amber" size="sm" />
                <Cover title="Medium" tint="cobalt" size="md" />
                <Cover title="Large" tint="emerald" size="lg" />
              </div>
            </section>

            <section className="sn-surface p-5 space-y-4">
              <h3 className="text-base font-semibold sn-text-primary">
                10. Skeleton Loading States
              </h3>
              <Skeleton variant="row" count={2} />
            </section>
          </div>
        )}
      </main>

      {/* =================================================================
          PERSISTENT MINI-PLAYER BAR (Safe-Area Aware)
          ================================================================= */}
      <aside aria-label="Mini player" className="sn-mini-player">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              setIsPlayerSheetOpen(true);
            }}
            aria-label={`Expand full-screen player for ${activeTrack.title} by ${activeTrack.artist}`}
            className="sn-row-btn flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer py-1"
          >
            <Cover
              title={activeTrack.album}
              subtitle={activeTrack.artist}
              tint={effectiveTint}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold sn-text-primary truncate">
                {activeTrack.title}
              </p>
              <p className="text-xs sn-text-secondary truncate">
                {activeTrack.artist} ·{' '}
                <span className="sn-tabular">
                  {formatDurationSeconds(seekSeconds)} /{' '}
                  {formatDurationSeconds(activeTrack.durationSeconds)}
                </span>
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <IconButton
              label="Previous track"
              onClick={() => {
                stepTrack(-1);
              }}
            >
              ⏮
            </IconButton>

            <IconButton
              label={isPlaying ? 'Pause playback' : 'Start playback'}
              variant="surface"
              active={isPlaying}
              onClick={() => {
                setIsPlaying((p) => !p);
              }}
            >
              {isPlaying ? '⏸' : '▶'}
            </IconButton>

            <IconButton
              label="Next track"
              onClick={() => {
                stepTrack(1);
              }}
            >
              ⏭
            </IconButton>

            <Button
              variant="secondary"
              onClick={() => {
                setIsPlayerSheetOpen(true);
              }}
            >
              Queue ({String(queueCount)})
            </Button>
          </div>
        </div>
      </aside>

      {/* =================================================================
          EXPANDABLE FULL-SCREEN PLAYER SHEET
          ================================================================= */}
      <Sheet
        open={isPlayerSheetOpen}
        onClose={() => {
          setIsPlayerSheetOpen(false);
        }}
        title={`${activeTrack.title} — ${activeTrack.artist}`}
        tint={effectiveTint}
      >
        <div className="flex flex-col items-center text-center space-y-6">
          <Cover
            title={activeTrack.album}
            subtitle={activeTrack.artist}
            tint={effectiveTint}
            size="xl"
          />

          <div className="w-full max-w-md flex items-start justify-between gap-4 text-left">
            <div className="min-w-0">
              <h3 className="text-xl font-bold sn-text-primary truncate">
                {activeTrack.title}
              </h3>
              <p className="text-sm sn-text-secondary mt-0.5">
                {activeTrack.artist} · {activeTrack.album}
              </p>
              <p className="text-xs sn-tabular sn-text-muted mt-0.5">
                {activeTrack.codec} · {String(activeTrack.year)}
              </p>
            </div>

            <IconButton
              label={
                starredIds.has(activeTrack.id)
                  ? 'Remove current track from favorites'
                  : 'Add current track to favorites'
              }
              variant="surface"
              active={starredIds.has(activeTrack.id)}
              onClick={() => {
                toggleStar(activeTrack);
              }}
            >
              {starredIds.has(activeTrack.id) ? '♥' : '♡'}
            </IconButton>
          </div>

          <div className="w-full max-w-md space-y-4">
            <Slider
              label="Full-screen player seek position"
              min={0}
              max={activeTrack.durationSeconds}
              value={seekSeconds}
              onChange={setSeekSeconds}
              leadingLabel={formatDurationSeconds(seekSeconds)}
              trailingLabel={formatDurationSeconds(activeTrack.durationSeconds)}
              valueText={`${formatDurationAccessible(seekSeconds)} of ${formatDurationAccessible(activeTrack.durationSeconds)}`}
            />

            <div className="flex items-center justify-center gap-4">
              <IconButton
                label="Previous track in sheet"
                variant="surface"
                onClick={() => {
                  stepTrack(-1);
                }}
              >
                ⏮
              </IconButton>

              <Button
                variant="primary"
                onClick={() => {
                  setIsPlaying((p) => !p);
                }}
              >
                {isPlaying ? 'Pause Track' : 'Play Track'}
              </Button>

              <IconButton
                label="Next track in sheet"
                variant="surface"
                onClick={() => {
                  stepTrack(1);
                }}
              >
                ⏭
              </IconButton>
            </div>

            <Slider
              label="Full-screen player volume"
              min={0}
              max={100}
              value={displayedVolume}
              onChange={(val) => {
                setIsMuted(false);
                setVolumePercent(val);
              }}
              leadingLabel="🔈"
              trailingLabel={`${String(displayedVolume)}%`}
              valueText={`Volume ${String(displayedVolume)} percent`}
            />
          </div>
        </div>
      </Sheet>
    </div>
  );
}
