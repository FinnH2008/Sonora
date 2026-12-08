import type {
  Album,
  Artist,
  BuildMixItem,
  MixOrderMode,
  Playlist,
  SonicJourneyResponse,
  Track,
} from '@sonora/core';
import { useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { type FormEvent, useId, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { TabPanelTransition } from '../../components/MotionPrimitives.js';
import {
  CheckCircleIcon,
  ChevronRightIcon,
  CloseIcon,
  DiscIcon,
  HeartIcon,
  MoreHorizontalIcon,
  MusicNoteIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  WaveIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Cover,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Skeleton,
  useToast,
} from '../../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { translateMixOrderMode } from './smart-rule-utils.js';

type MixBuilderMode = 'seed_mix' | 'sonic_journey';
type MixBuilderStep = 1 | 2 | 3;

const MIX_STEPS: ReadonlyArray<{ step: MixBuilderStep; label: string }> = [
  { step: 1, label: '1. Basis wählen' },
  { step: 2, label: '2. Klang-Fluss' },
  { step: 3, label: '3. Mix & Speichern' },
];

const MIX_ORDER_OPTIONS: ReadonlyArray<{
  id: MixOrderMode;
  title: string;
  description: string;
}> = [
  {
    id: 'harmonic_flow',
    title: 'Harmonischer Flow',
    description: 'Sanfte Übergänge nach Tonart & BPM-Nähe',
  },
  {
    id: 'interleaved',
    title: 'Abwechslungsreich',
    description: 'Rotiert Künstler & Alben ausgewogen',
  },
  {
    id: 'high_energy',
    title: 'Hohe Energie zuerst',
    description: 'Startet mit treibenden & tanzbaren Titeln',
  },
];

export interface MixBuilderTabProps {
  artists: Artist[];
  albums: Album[];
  tracks?: Track[] | undefined;
  playlists: Playlist[];
  metaByTrackId: Record<string, { artistCredit?: string; albumTitle?: string }>;
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
  onAddTrackToAnyPlaylist: (
    playlistId: string,
    trackId: string,
  ) => Promise<void>;
  onSavedPlaylist?: ((playlistId: string) => void) | undefined;
  onSelectAlbum?: ((albumId: string) => void) | undefined;
  onSelectArtist?: ((artistId: string) => void) | undefined;
}

export function MixBuilderTab({
  artists,
  albums,
  tracks = [],
  playlists,
  metaByTrackId,
  favoriteTrackIds,
  onToggleFavoriteTrack,
  onAddTrackToAnyPlaylist,
  onSavedPlaylist,
  onSelectAlbum,
  onSelectArtist,
}: MixBuilderTabProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const modeTabId = useId();
  const stepTabId = useId();
  const prefersReducedMotion = useReducedMotion();

  const [builderMode, setBuilderMode] = useState<MixBuilderMode>('seed_mix');
  const [step, setStep] = useState<MixBuilderStep>(1);
  const [selectedArtistIds, setSelectedArtistIds] = useState<string[]>([]);
  const [selectedAlbumIds, setSelectedAlbumIds] = useState<string[]>([]);
  const [artistQuery, setArtistQuery] = useState('');
  const [albumQuery, setAlbumQuery] = useState('');
  const [artistDisplayLimit, setArtistDisplayLimit] = useState(18);
  const [albumDisplayLimit, setAlbumDisplayLimit] = useState(18);

  const [discoveryRatio, setDiscoveryRatio] = useState<number>(0.3);
  const [orderMode, setOrderMode] = useState<MixOrderMode>('harmonic_flow');
  const [limit, setLimit] = useState<number>(25);

  const [builtItems, setBuiltItems] = useState<BuildMixItem[] | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);

  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [savePublic, setSavePublic] = useState(false);
  const [isSavingPlaylist, setIsSavingPlaylist] = useState(false);

  // Sonic Journey (Klangreise von Titel A -> Titel B) state
  const [startTrackId, setStartTrackId] = useState<string>(tracks[0]?.id ?? '');
  const [endTrackId, setEndTrackId] = useState<string>(
    tracks[1]?.id ?? tracks[0]?.id ?? '',
  );
  const [startTrackQuery, setStartTrackQuery] = useState('');
  const [endTrackQuery, setEndTrackQuery] = useState('');
  const [journeySteps, setJourneySteps] = useState<number>(10);
  const [journeyResult, setJourneyResult] =
    useState<SonicJourneyResponse | null>(null);
  const [isBuildingJourney, setIsBuildingJourney] = useState(false);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  const [journeySaveOpen, setJourneySaveOpen] = useState(false);
  const [journeySaveName, setJourneySaveName] = useState('');

  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const selectedArtistIdSet = useMemo(
    () => new Set(selectedArtistIds),
    [selectedArtistIds],
  );
  const selectedAlbumIdSet = useMemo(
    () => new Set(selectedAlbumIds),
    [selectedAlbumIds],
  );
  const artistById = useMemo(
    () => new Map(artists.map((ar) => [ar.id, ar])),
    [artists],
  );
  const albumById = useMemo(
    () => new Map(albums.map((al) => [al.id, al])),
    [albums],
  );
  const trackById = useMemo(
    () => new Map(tracks.map((tr) => [tr.id, tr])),
    [tracks],
  );

  const filteredStartTracks = useMemo(() => {
    const q = startTrackQuery.trim().toLowerCase();
    if (!q) return tracks.slice(0, 30);
    return tracks
      .filter((tr) => {
        const meta = metaByTrackId[tr.id];
        return (
          tr.title.toLowerCase().includes(q) ||
          (meta?.artistCredit ?? '').toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [tracks, metaByTrackId, startTrackQuery]);

  const filteredEndTracks = useMemo(() => {
    const q = endTrackQuery.trim().toLowerCase();
    if (!q) return tracks.slice(0, 30);
    return tracks
      .filter((tr) => {
        const meta = metaByTrackId[tr.id];
        return (
          tr.title.toLowerCase().includes(q) ||
          (meta?.artistCredit ?? '').toLowerCase().includes(q)
        );
      })
      .slice(0, 30);
  }, [tracks, metaByTrackId, endTrackQuery]);

  const filteredArtists = useMemo(() => {
    const q = artistQuery.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter((ar) => ar.name.toLowerCase().includes(q));
  }, [artists, artistQuery]);

  const filteredAlbums = useMemo(() => {
    const q = albumQuery.trim().toLowerCase();
    if (!q) return albums;
    return albums.filter((al) => al.title.toLowerCase().includes(q));
  }, [albums, albumQuery]);

  const totalSeedCount = selectedArtistIds.length + selectedAlbumIds.length;

  async function handleBuildMix() {
    if (totalSeedCount === 0) {
      pushToast(
        'Bitte mindestens einen Künstler oder ein Album als Basis wählen',
        'danger',
      );
      setStep(1);
      return;
    }
    setIsBuilding(true);
    setBuildError(null);
    setStep(3);
    try {
      const res = await sonoraApi.buildMix({
        artistIds: selectedArtistIds,
        albumIds: selectedAlbumIds,
        discoveryRatio,
        orderMode,
        limit,
      });
      setBuiltItems(res.items);
      setSaveName(`Studio-Mix · ${translateMixOrderMode(orderMode)}`);
      pushToast(
        `Studio-Mix erstellt (${String(res.items.length)} Titel · ${translateMixOrderMode(orderMode)})`,
        'success',
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Mix konnte nicht erstellt werden';
      setBuildError(msg);
      pushToast(msg, 'danger');
    } finally {
      setIsBuilding(false);
    }
  }

  async function handleSaveMixAsPlaylist(e: FormEvent) {
    e.preventDefault();
    if (!builtItems || builtItems.length === 0) return;
    const trimmed =
      saveName.trim() || `Studio-Mix · ${translateMixOrderMode(orderMode)}`;
    setIsSavingPlaylist(true);
    try {
      const { playlist } = await sonoraApi.createPlaylist({
        name: trimmed,
        description: `Erstellt mit Mix-Builder (${translateMixOrderMode(orderMode)}, ${String(Math.round(discoveryRatio * 100))} % Entdeckung)`,
        isPublic: savePublic,
      });
      for (const item of builtItems) {
        await sonoraApi.addPlaylistTrack(playlist.id, item.track.id);
      }
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      setSaveOpen(false);
      pushToast(
        `Mix als Playlist „${playlist.name}“ gespeichert (${String(builtItems.length)} Titel)`,
        'success',
      );
      onSavedPlaylist?.(playlist.id);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Mix konnte nicht als Playlist gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingPlaylist(false);
    }
  }

  async function handleBuildSonicJourney() {
    if (!startTrackId || !endTrackId) {
      pushToast('Bitte wähle Start-Titel A und Ziel-Titel B aus', 'danger');
      return;
    }
    if (startTrackId === endTrackId) {
      pushToast(
        'Start-Titel A und Ziel-Titel B müssen unterschiedlich sein',
        'danger',
      );
      return;
    }
    setIsBuildingJourney(true);
    setJourneyError(null);
    try {
      const res = await sonoraApi.buildSonicJourney({
        startTrackId,
        endTrackId,
        steps: journeySteps,
      });
      setJourneyResult(res);
      setJourneySaveName(
        `Klangreise · ${res.startTrack.title} → ${res.endTrack.title}`,
      );
      pushToast(
        `Klangreise berechnet (${String(res.items.length)} Stationen)`,
        'success',
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Klangreise konnte nicht berechnet werden';
      setJourneyError(msg);
      pushToast(msg, 'danger');
    } finally {
      setIsBuildingJourney(false);
    }
  }

  async function handleSaveJourneyAsPlaylist(e: FormEvent) {
    e.preventDefault();
    if (!journeyResult || journeyResult.items.length === 0) return;
    const trimmed =
      journeySaveName.trim() ||
      `Klangreise · ${journeyResult.startTrack.title} → ${journeyResult.endTrack.title}`;
    setIsSavingPlaylist(true);
    try {
      const { playlist } = await sonoraApi.createPlaylist({
        name: trimmed,
        description: `Klangreise von „${journeyResult.startTrack.title}“ nach „${journeyResult.endTrack.title}“ (${String(journeyResult.items.length)} Stationen)`,
        isPublic: savePublic,
      });
      for (const item of journeyResult.items) {
        await sonoraApi.addPlaylistTrack(playlist.id, item.track.id);
      }
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      setJourneySaveOpen(false);
      pushToast(
        `Klangreise als Playlist „${playlist.name}“ gespeichert`,
        'success',
      );
      onSavedPlaylist?.(playlist.id);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Klangreise konnte nicht gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingPlaylist(false);
    }
  }

  const selectedStartTrack = trackById.get(startTrackId);
  const selectedEndTrack = trackById.get(endTrackId);

  return (
    <div className="space-y-5">
      {/* Modus-Umschalter: Basis-Mix vs. Klangreise (Sonic Journey) */}
      <div className="sn-surface space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold">
              {builderMode === 'seed_mix'
                ? 'Studio-Mix Schritt für Schritt zusammenstellen'
                : 'Klangreise von Titel A → Titel B (Sonic Journey)'}
            </h3>
            <p className="sn-text-secondary text-xs">
              {builderMode === 'seed_mix'
                ? 'Wähle gezielt Künstler oder Alben, lege den Entdecker-Anteil fest und speichere deinen fertigen Mix direkt als Playlist.'
                : 'Finde den harmonisch und klanglich sanftesten Pfad im 24-D-Merkmalsraum zwischen zwei beliebigen Titeln deiner Mediathek.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Mix-Builder Modus"
              className="inline-flex rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-1"
            >
              <button
                type="button"
                aria-pressed={builderMode === 'seed_mix'}
                onClick={() => {
                  setBuilderMode('seed_mix');
                }}
                className={`relative min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  builderMode === 'seed_mix'
                    ? 'text-[var(--sn-accent-contrast)]'
                    : 'sn-text-secondary hover:text-[var(--sn-text-primary)]'
                }`}
              >
                {builderMode === 'seed_mix' ? (
                  <motion.span
                    layoutId={`mix-mode-pill-${modeTabId}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-lg bg-[var(--sn-accent)] shadow-sm"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 420, damping: 32 }
                    }
                  />
                ) : null}
                <DiscIcon className="relative z-10 w-3.5 h-3.5" />
                <span className="relative z-10">Basis-Mix</span>
              </button>
              <button
                type="button"
                aria-pressed={builderMode === 'sonic_journey'}
                onClick={() => {
                  setBuilderMode('sonic_journey');
                }}
                className={`relative min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  builderMode === 'sonic_journey'
                    ? 'text-[var(--sn-accent-contrast)]'
                    : 'sn-text-secondary hover:text-[var(--sn-text-primary)]'
                }`}
              >
                {builderMode === 'sonic_journey' ? (
                  <motion.span
                    layoutId={`mix-mode-pill-${modeTabId}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-lg bg-[var(--sn-accent)] shadow-sm"
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 420, damping: 32 }
                    }
                  />
                ) : null}
                <WaveIcon className="relative z-10 w-3.5 h-3.5" />
                <span className="relative z-10">Klangreise (A → B)</span>
              </button>
            </div>
            {builderMode === 'seed_mix' && totalSeedCount > 0 ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setSelectedArtistIds([]);
                  setSelectedAlbumIds([]);
                  setBuiltItems(null);
                }}
              >
                Auswahl zurücksetzen ({String(totalSeedCount)})
              </Button>
            ) : null}
          </div>
        </div>

        {builderMode === 'seed_mix' ? (
          <>
            <div
              role="tablist"
              aria-label="Schritte des Mix-Builders"
              className="grid grid-cols-1 gap-1.5 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-1.5 sm:grid-cols-3"
            >
              {MIX_STEPS.map((item) => {
                const active = step === item.step;
                return (
                  <button
                    key={item.step}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setStep(item.step);
                    }}
                    className={`relative min-h-[44px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'text-[var(--sn-accent-contrast)]'
                        : 'sn-text-secondary hover:text-[var(--sn-text-primary)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId={`mix-step-pill-${stepTabId}`}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-lg bg-[var(--sn-accent)] shadow-sm"
                        transition={
                          prefersReducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 420, damping: 32 }
                        }
                      />
                    ) : null}
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Ausgewählte Basis-Chips immer kompakt sichtbar */}
            {totalSeedCount > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="sn-text-muted text-[11px] font-semibold uppercase mr-1">
                  Ausgewählt:
                </span>
                {selectedArtistIds.map((id) => {
                  const artist = artistById.get(id);
                  if (!artist) return null;
                  return (
                    <button
                      key={`seed-ar-${id}`}
                      type="button"
                      onClick={() => {
                        setSelectedArtistIds((prev) =>
                          prev.filter((item) => item !== id),
                        );
                      }}
                      aria-label={`Künstler ${artist.name} aus Basis entfernen`}
                      className="sn-chip sn-chip--accent inline-flex min-h-[34px] items-center gap-1.5 cursor-pointer"
                    >
                      <span>{artist.name}</span>
                      <CloseIcon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
                {selectedAlbumIds.map((id) => {
                  const album = albumById.get(id);
                  if (!album) return null;
                  return (
                    <button
                      key={`seed-al-${id}`}
                      type="button"
                      onClick={() => {
                        setSelectedAlbumIds((prev) =>
                          prev.filter((item) => item !== id),
                        );
                      }}
                      aria-label={`Album ${album.title} aus Basis entfernen`}
                      className="sn-chip sn-chip--accent inline-flex min-h-[34px] items-center gap-1.5 cursor-pointer"
                    >
                      <span>{album.title}</span>
                      <CloseIcon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <TabPanelTransition
        activeKey={
          builderMode === 'sonic_journey'
            ? 'sonic_journey'
            : `seed-${String(step)}`
        }
      >
        {/* MODUS 2: KLANGREISE VON TITEL A -> TITEL B (SONIC JOURNEY) */}
        {builderMode === 'sonic_journey' ? (
          <div className="space-y-5" data-testid="sonic-journey-builder">
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Start-Titel A */}
              <section className="sn-surface space-y-3 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold">Start-Titel A</h4>
                  {selectedStartTrack ? (
                    <span className="sn-chip sn-chip--accent truncate max-w-[200px]">
                      {selectedStartTrack.title}
                    </span>
                  ) : null}
                </div>
                <div className="relative">
                  <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Start-Titel A suchen"
                    value={startTrackQuery}
                    onChange={(e) => {
                      setStartTrackQuery(e.target.value);
                    }}
                    placeholder="Start-Titel suchen…"
                    className="sn-input w-full pl-9 text-xs"
                  />
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                  {filteredStartTracks.map((tr) => {
                    const active = startTrackId === tr.id;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setStartTrackId(tr.id);
                        }}
                        className={`flex w-full min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                          active
                            ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
                            : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{tr.title}</p>
                          <p className="sn-text-secondary truncate text-[11px]">
                            {metaByTrackId[tr.id]?.artistCredit ??
                              'Sonora Künstler'}
                          </p>
                        </div>
                        {active ? (
                          <CheckCircleIcon className="w-4 h-4 sn-text-accent shrink-0" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Ziel-Titel B */}
              <section className="sn-surface space-y-3 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold">Ziel-Titel B</h4>
                  {selectedEndTrack ? (
                    <span className="sn-chip sn-chip--accent truncate max-w-[200px]">
                      {selectedEndTrack.title}
                    </span>
                  ) : null}
                </div>
                <div className="relative">
                  <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Ziel-Titel B suchen"
                    value={endTrackQuery}
                    onChange={(e) => {
                      setEndTrackQuery(e.target.value);
                    }}
                    placeholder="Ziel-Titel suchen…"
                    className="sn-input w-full pl-9 text-xs"
                  />
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                  {filteredEndTracks.map((tr) => {
                    const active = endTrackId === tr.id;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setEndTrackId(tr.id);
                        }}
                        className={`flex w-full min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                          active
                            ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
                            : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{tr.title}</p>
                          <p className="sn-text-secondary truncate text-[11px]">
                            {metaByTrackId[tr.id]?.artistCredit ??
                              'Sonora Künstler'}
                          </p>
                        </div>
                        {active ? (
                          <CheckCircleIcon className="w-4 h-4 sn-text-accent shrink-0" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            <section className="sn-surface p-5 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <label className="space-y-1.5 text-xs flex-1 min-w-[220px] max-w-md">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      Anzahl der Zwischenstationen (5–25)
                    </span>
                    <span className="sn-text-accent font-mono font-bold">
                      {String(journeySteps)} Titel
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Anzahl der Klangreise-Stationen"
                    min={5}
                    max={25}
                    step={1}
                    value={journeySteps}
                    onChange={(e) => {
                      setJourneySteps(Number(e.target.value));
                    }}
                    className="sn-slider w-full"
                  />
                </label>

                <Button
                  variant="primary"
                  disabled={
                    isBuildingJourney ||
                    !startTrackId ||
                    !endTrackId ||
                    startTrackId === endTrackId
                  }
                  onClick={() => {
                    void handleBuildSonicJourney();
                  }}
                >
                  <SparklesIcon className="w-4 h-4" />
                  <span>
                    {isBuildingJourney
                      ? 'Berechne Klangreise…'
                      : 'Klangreise berechnen'}
                  </span>
                </Button>
              </div>

              {journeyError ? (
                <ErrorState
                  title="Klangreise konnte nicht berechnet werden"
                  message={journeyError}
                  onRetry={() => {
                    void handleBuildSonicJourney();
                  }}
                />
              ) : isBuildingJourney ? (
                <Skeleton variant="row" count={5} />
              ) : journeyResult ? (
                <div className="space-y-4 pt-2 border-t border-[var(--sn-border-subtle)]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="sn-text-accent text-xs font-semibold uppercase tracking-wider">
                        Berechnete Klangreise (
                        {String(journeyResult.items.length)} Stationen)
                      </p>
                      <h4 className="text-base font-bold">
                        {journeyResult.startTrack.title} →{' '}
                        {journeyResult.endTrack.title}
                      </h4>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setJourneySaveOpen((prev) => !prev);
                        }}
                      >
                        <DiscIcon className="w-4 h-4" />
                        <span>Als Playlist speichern</span>
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() => {
                          const journeyTracks = journeyResult.items.map(
                            (it) => it.track,
                          );
                          player.playTrackList(journeyTracks, 0, metaByTrackId);
                        }}
                      >
                        <PlayIcon className="w-4 h-4" />
                        <span>
                          Klangreise abspielen (
                          {String(journeyResult.items.length)})
                        </span>
                      </Button>
                    </div>
                  </div>

                  {journeySaveOpen ? (
                    <form
                      onSubmit={handleSaveJourneyAsPlaylist}
                      className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3"
                      noValidate
                    >
                      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                        <Input
                          label="Playlist-Name für diese Klangreise"
                          value={journeySaveName}
                          onChange={(e) => {
                            setJourneySaveName(e.target.value);
                          }}
                        />
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={isSavingPlaylist}
                        >
                          {isSavingPlaylist ? 'Speichere…' : 'Jetzt speichern'}
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                    {journeyResult.items.map((item, idx) => {
                      const isStart = idx === 0;
                      const isEnd = idx === journeyResult.items.length - 1;
                      return (
                        <li
                          key={`${item.track.id}-${String(idx)}`}
                          className="flex items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              const journeyTracks = journeyResult.items.map(
                                (it) => it.track,
                              );
                              player.playTrackList(
                                journeyTracks,
                                idx,
                                metaByTrackId,
                              );
                            }}
                            className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <span className="sn-tabular sn-text-muted w-6 shrink-0 text-xs">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <Cover
                              title={item.track.title}
                              src={
                                item.track.coverArtPath
                                  ? sonoraApi.getCoverUrl(
                                      item.track.albumId ?? item.track.id,
                                      '128',
                                    )
                                  : null
                              }
                              tint={resolveArtworkTintFromString(
                                item.track.title,
                              )}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-semibold">
                                  {item.track.title}
                                </p>
                                <span
                                  className={`sn-chip text-[10px] uppercase ${
                                    isStart || isEnd ? 'sn-chip--accent' : ''
                                  }`}
                                >
                                  {isStart
                                    ? 'Start A'
                                    : isEnd
                                      ? 'Ziel B'
                                      : `Brücke · ${String(Math.round(item.similarityScore * 100))} %`}
                                </span>
                              </div>
                              <p className="sn-text-secondary truncate text-xs">
                                {metaByTrackId[item.track.id]?.artistCredit ??
                                  'Sonora Künstler'}{' '}
                                · {item.matchReasons[0] ?? 'Klangbrücke'}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {/* SCHRITT 1: Durchsuchbare Künstler & Alben mit Covers */}
        {builderMode === 'seed_mix' && step === 1 ? (
          <div className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Künstler-Picker */}
              <section className="sn-surface space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold">
                    Basis-Künstler ({String(selectedArtistIds.length)} gewählt)
                  </h4>
                  {artists.length > 0 ? (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setSelectedArtistIds(
                          selectedArtistIds.length === artists.length
                            ? []
                            : artists.map((a) => a.id),
                        );
                      }}
                    >
                      {selectedArtistIds.length === artists.length
                        ? 'Auswahl aufheben'
                        : 'Alle wählen'}
                    </Button>
                  ) : null}
                </div>

                <div className="relative">
                  <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Basis-Künstler suchen"
                    value={artistQuery}
                    onChange={(e) => {
                      setArtistQuery(e.target.value);
                      setArtistDisplayLimit(18);
                    }}
                    placeholder="Künstler suchen…"
                    className="sn-input w-full pl-9 pr-11 text-xs"
                  />
                  {artistQuery ? (
                    <button
                      type="button"
                      aria-label="Künstlersuche leeren"
                      onClick={() => {
                        setArtistQuery('');
                      }}
                      className="sn-text-muted absolute right-0 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl hover:bg-[var(--sn-bg-interactive)] cursor-pointer"
                    >
                      <CloseIcon className="w-4 h-4" />
                    </button>
                  ) : null}
                </div>

                {filteredArtists.length === 0 ? (
                  <p className="sn-text-secondary py-6 text-center text-xs">
                    Keine passenden Künstler in der Mediathek.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {filteredArtists.slice(0, artistDisplayLimit).map((ar) => {
                      const active = selectedArtistIdSet.has(ar.id);
                      return (
                        <button
                          key={ar.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setSelectedArtistIds((prev) =>
                              selectedArtistIdSet.has(ar.id)
                                ? prev.filter((id) => id !== ar.id)
                                : [...prev, ar.id],
                            );
                          }}
                          className={`flex w-full min-h-[46px] items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                            active
                              ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
                              : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sn-bg-elevated)]">
                              <MusicNoteIcon className="w-4 h-4 sn-text-secondary" />
                            </span>
                            <span className="truncate font-semibold">
                              {ar.name}
                            </span>
                          </div>
                          {active ? (
                            <CheckCircleIcon className="w-4 h-4 sn-text-accent shrink-0" />
                          ) : (
                            <PlusIcon className="w-4 h-4 sn-text-muted shrink-0" />
                          )}
                        </button>
                      );
                    })}
                    {filteredArtists.length > artistDisplayLimit ? (
                      <div className="pt-1 text-center">
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setArtistDisplayLimit((prev) => prev + 24);
                          }}
                        >
                          Weitere Künstler anzeigen (
                          {String(filteredArtists.length - artistDisplayLimit)}{' '}
                          übrig)
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </section>

              {/* Alben-Picker mit Covern */}
              <section className="sn-surface space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold">
                    Basis-Alben ({String(selectedAlbumIds.length)} gewählt)
                  </h4>
                  {albums.length > 0 ? (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setSelectedAlbumIds(
                          selectedAlbumIds.length === albums.length
                            ? []
                            : albums.map((a) => a.id),
                        );
                      }}
                    >
                      {selectedAlbumIds.length === albums.length
                        ? 'Auswahl aufheben'
                        : 'Alle wählen'}
                    </Button>
                  ) : null}
                </div>

                <div className="relative">
                  <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Basis-Alben suchen"
                    value={albumQuery}
                    onChange={(e) => {
                      setAlbumQuery(e.target.value);
                      setAlbumDisplayLimit(18);
                    }}
                    placeholder="Album suchen…"
                    className="sn-input w-full pl-9 pr-11 text-xs"
                  />
                  {albumQuery ? (
                    <button
                      type="button"
                      aria-label="Alben-Suche leeren"
                      onClick={() => {
                        setAlbumQuery('');
                      }}
                      className="sn-text-muted absolute right-0 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl hover:bg-[var(--sn-bg-interactive)] cursor-pointer"
                    >
                      <CloseIcon className="w-4 h-4" />
                    </button>
                  ) : null}
                </div>

                {filteredAlbums.length === 0 ? (
                  <p className="sn-text-secondary py-6 text-center text-xs">
                    Keine passenden Alben in der Mediathek.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {filteredAlbums.slice(0, albumDisplayLimit).map((al) => {
                      const active = selectedAlbumIdSet.has(al.id);
                      return (
                        <button
                          key={al.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setSelectedAlbumIds((prev) =>
                              selectedAlbumIdSet.has(al.id)
                                ? prev.filter((id) => id !== al.id)
                                : [...prev, al.id],
                            );
                          }}
                          className={`flex w-full min-h-[48px] items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                            active
                              ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
                              : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Cover
                              title={al.title}
                              src={
                                al.coverArtPath
                                  ? sonoraApi.getCoverUrl(al.id, '128')
                                  : null
                              }
                              tint={resolveArtworkTintFromString(al.title)}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="truncate font-semibold">
                                {al.title}
                              </p>
                              {al.releaseYear ? (
                                <p className="sn-text-muted text-[11px]">
                                  {String(al.releaseYear)}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          {active ? (
                            <CheckCircleIcon className="w-4 h-4 sn-text-accent shrink-0" />
                          ) : (
                            <PlusIcon className="w-4 h-4 sn-text-muted shrink-0" />
                          )}
                        </button>
                      );
                    })}
                    {filteredAlbums.length > albumDisplayLimit ? (
                      <div className="pt-1 text-center">
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setAlbumDisplayLimit((prev) => prev + 24);
                          }}
                        >
                          Weitere Alben anzeigen (
                          {String(filteredAlbums.length - albumDisplayLimit)}{' '}
                          übrig)
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </section>
            </div>

            <div className="flex items-center justify-between gap-3">
              <p className="sn-text-secondary text-xs">
                {totalSeedCount === 0
                  ? 'Wähle mindestens 1 Künstler oder 1 Album aus.'
                  : `${String(totalSeedCount)} Basis-Einträge gewählt.`}
              </p>
              <Button
                variant="primary"
                disabled={totalSeedCount === 0}
                onClick={() => {
                  setStep(2);
                }}
              >
                <span>Weiter zu Fluss &amp; Balance</span>
                <ChevronRightIcon className="w-4 h-4" />
              </Button>
            </div>
          </div>
        ) : null}

        {/* SCHRITT 2: Entdecker-Anteil & Reihenfolge */}
        {builderMode === 'seed_mix' && step === 2 ? (
          <section className="sn-surface space-y-5 p-5 sm:p-6">
            <div className="space-y-2">
              <p className="text-sm font-bold">Übergangs- &amp; Sortiermodus</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {MIX_ORDER_OPTIONS.map((opt) => {
                  const selected = orderMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setOrderMode(opt.id);
                      }}
                      className={`rounded-2xl border p-4 text-left transition cursor-pointer space-y-1 ${
                        selected
                          ? 'border-[var(--sn-accent)] bg-[var(--sn-accent-soft)]'
                          : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] hover:bg-[var(--sn-bg-elevated)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">
                          {opt.title}
                        </span>
                        {selected ? (
                          <CheckCircleIcon className="w-4 h-4 sn-text-accent shrink-0" />
                        ) : null}
                      </div>
                      <p className="sn-text-secondary text-xs">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <label className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Entdecker-Anteil</span>
                  <span className="sn-text-accent sn-tabular font-bold">
                    {String(Math.round(discoveryRatio * 100))} %
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Entdecker-Anteil in Prozent"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={discoveryRatio}
                  onChange={(e) => {
                    setDiscoveryRatio(Number(e.target.value));
                  }}
                  className="sn-slider w-full"
                />
                <p className="sn-text-muted">
                  0 % spielt nur deine gewählte Basis; höhere Werte mischen
                  klanglich verwandte Titel aus dem Katalog dazu.
                </p>
              </label>

              <label className="space-y-2 text-xs">
                <span className="block font-semibold">
                  Maximale Anzahl Titel (1–100)
                </span>
                <input
                  type="number"
                  aria-label="Maximale Titelanzahl des Mixes"
                  min={1}
                  max={100}
                  value={limit}
                  onChange={(e) => {
                    setLimit(
                      Math.max(1, Math.min(100, Number(e.target.value) || 25)),
                    );
                  }}
                  className="sn-input w-28 text-sm"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setStep(1);
                }}
              >
                Zurück zur Basis
              </Button>
              <Button
                variant="primary"
                disabled={isBuilding || totalSeedCount === 0}
                onClick={() => {
                  void handleBuildMix();
                }}
              >
                <SparklesIcon className="w-4 h-4" />
                <span>
                  {isBuilding ? 'Erstelle Studio-Mix…' : 'Studio-Mix erstellen'}
                </span>
              </Button>
            </div>
          </section>
        ) : null}

        {/* SCHRITT 3: Mix prüfen, abspielen & als Playlist speichern */}
        {builderMode === 'seed_mix' && step === 3 ? (
          <section className="sn-surface space-y-5 p-5 sm:p-6">
            {isBuilding ? (
              <div className="space-y-4">
                <Skeleton variant="title" />
                <Skeleton variant="row" count={5} />
              </div>
            ) : buildError ? (
              <ErrorState
                title="Studio-Mix konnte nicht erzeugt werden"
                message={buildError}
                onRetry={() => {
                  void handleBuildMix();
                }}
              />
            ) : !builtItems ? (
              <EmptyState
                title="Noch kein Studio-Mix berechnet"
                description="Wähle zuerst Basis-Künstler oder Alben und klicke dann auf „Studio-Mix erstellen“."
                action={{
                  label: 'Zu Schritt 1',
                  onClick: () => {
                    setStep(1);
                  },
                }}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      Generierter Studio-Mix
                    </p>
                    <h4 className="text-xl font-bold">
                      {String(builtItems.length)} abgestimmte Titel ·{' '}
                      {translateMixOrderMode(orderMode)}
                    </h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setStep(2);
                      }}
                    >
                      Regeln anpassen
                    </Button>
                    {builtItems.length > 0 ? (
                      <>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setSaveOpen((prev) => !prev);
                          }}
                        >
                          <DiscIcon className="w-4 h-4" />
                          <span>Als Playlist speichern</span>
                        </Button>
                        <Button
                          variant="primary"
                          onClick={() => {
                            const tracks = builtItems.map((it) => it.track);
                            player.playTrackList(tracks, 0, metaByTrackId);
                          }}
                        >
                          <PlayIcon className="w-4 h-4" />
                          <span>
                            Mix abspielen ({String(builtItems.length)})
                          </span>
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>

                {saveOpen && builtItems.length > 0 ? (
                  <form
                    onSubmit={handleSaveMixAsPlaylist}
                    className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3"
                    noValidate
                  >
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                      <Input
                        label="Playlist-Name für diesen Mix"
                        value={saveName}
                        onChange={(e) => {
                          setSaveName(e.target.value);
                        }}
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={isSavingPlaylist}
                      >
                        {isSavingPlaylist ? 'Speichere…' : 'Jetzt speichern'}
                      </Button>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={savePublic}
                        onChange={(e) => {
                          setSavePublic(e.target.checked);
                        }}
                        className="h-4 w-4 accent-[var(--sn-accent)]"
                      />
                      <span>Für alle Server-Nutzer öffentlich teilen</span>
                    </label>
                  </form>
                ) : null}

                {builtItems.length === 0 ? (
                  <EmptyState
                    title="Keine Titel im Mix gefunden"
                    description="Wähle weitere Künstler oder Alben oder erhöhe den Entdecker-Anteil."
                  />
                ) : (
                  <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                    {builtItems.map((item, idx) => {
                      const isFav = favoriteTrackIds.has(item.track.id);
                      const isCurrent =
                        player.currentItem?.track.id === item.track.id;
                      return (
                        <li
                          key={`${item.track.id}-${String(idx)}`}
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                            isCurrent ? 'bg-[var(--sn-bg-interactive)]' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              const tracks = builtItems.map((it) => it.track);
                              player.playTrackList(tracks, idx, metaByTrackId);
                            }}
                            className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <span className="sn-tabular sn-text-muted w-6 shrink-0 text-xs">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <Cover
                              title={item.track.title}
                              src={
                                item.track.coverArtPath
                                  ? sonoraApi.getCoverUrl(item.track.id, '128')
                                  : null
                              }
                              tint={resolveArtworkTintFromString(
                                item.track.title,
                              )}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p
                                  className={`truncate text-sm font-semibold ${
                                    isCurrent ? 'sn-text-accent' : ''
                                  }`}
                                >
                                  {item.track.title}
                                </p>
                                <span
                                  className={`sn-chip text-[10px] uppercase ${
                                    item.source === 'discovery'
                                      ? 'sn-chip--accent'
                                      : ''
                                  }`}
                                >
                                  {item.source === 'seed'
                                    ? 'Basis'
                                    : 'Entdeckung'}
                                </span>
                              </div>
                              <p className="sn-text-secondary truncate text-xs">
                                {metaByTrackId[item.track.id]?.artistCredit ??
                                  'Sonora Künstler'}{' '}
                                · {item.reason} ·{' '}
                                {formatDurationSeconds(
                                  Math.round(item.track.durationMs / 1000),
                                )}
                              </p>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-1">
                            <IconButton
                              label={
                                isFav
                                  ? `${item.track.title} aus Favoriten entfernen`
                                  : `${item.track.title} favorisieren`
                              }
                              active={isFav}
                              onClick={() => {
                                onToggleFavoriteTrack(item.track.id);
                              }}
                            >
                              <HeartIcon filled={isFav} className="w-4 h-4" />
                            </IconButton>
                            <IconButton
                              label={`Optionen für ${item.track.title}`}
                              onClick={() => {
                                setActionTrack(item.track);
                              }}
                            >
                              <MoreHorizontalIcon className="w-4 h-4" />
                            </IconButton>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </section>
        ) : null}
      </TabPanelTransition>

      <TrackActionSheet
        track={actionTrack}
        artistCredit={
          actionTrack
            ? (metaByTrackId[actionTrack.id]?.artistCredit ?? 'Sonora Künstler')
            : undefined
        }
        albumTitle={
          actionTrack
            ? (metaByTrackId[actionTrack.id]?.albumTitle ?? 'Unbekanntes Album')
            : undefined
        }
        playlists={playlists}
        isFavorite={actionTrack ? favoriteTrackIds.has(actionTrack.id) : false}
        metaByTrackId={metaByTrackId}
        onClose={() => {
          setActionTrack(null);
        }}
        onToggleFavorite={onToggleFavoriteTrack}
        onAddTrackToPlaylist={(playlistId, trackId) => {
          void onAddTrackToAnyPlaylist(playlistId, trackId);
        }}
        onSelectAlbum={onSelectAlbum}
        onSelectArtist={onSelectArtist}
      />
    </div>
  );
}
