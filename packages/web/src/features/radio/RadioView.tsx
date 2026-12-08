import type {
  CreateInternetRadioStationRequest,
  InternetRadioStation,
  RadioDirectoryStation,
  RadioStreamCodec,
  UpdateInternetRadioStationRequest,
} from '@sonora/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { type FormEvent, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { MorphPlayPauseIcon } from '../../components/MotionPrimitives.js';
import {
  CheckCircleIcon,
  CopyIcon,
  EditIcon,
  HeartIcon,
  PlayIcon,
  PlusIcon,
  RadioIcon,
  SearchIcon,
  StopIcon,
  TrashIcon,
} from '../../components/StudioIcons.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  SectionHeader,
  Skeleton,
  useToast,
} from '../../design-system/components.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { copyTextToClipboard } from '../../utils/clipboard.js';

interface StationFormState {
  name: string;
  streamUrl: string;
  homepageUrl: string;
  faviconUrl: string;
  country: string;
  language: string;
  genre: string;
  codec: RadioStreamCodec;
  bitrateKbps: string;
  isFavorite: boolean;
}

const EMPTY_FORM_STATE: StationFormState = {
  name: '',
  streamUrl: '',
  homepageUrl: '',
  faviconUrl: '',
  country: '',
  language: '',
  genre: '',
  codec: 'mp3',
  bitrateKbps: '',
  isFavorite: false,
};

interface DirectoryQuickFilter {
  id: string;
  label: string;
  params: {
    countryCode?: string | undefined;
    codec?: RadioStreamCodec | undefined;
    tag?: string | undefined;
  };
}

const DIRECTORY_QUICK_FILTERS: readonly DirectoryQuickFilter[] = [
  { id: 'de', label: 'Deutschland', params: { countryCode: 'DE' } },
  { id: 'flac', label: 'Lossless FLAC', params: { codec: 'flac' } },
  { id: 'electronic', label: 'Elektronisch', params: { tag: 'electronic' } },
  { id: 'jazz', label: 'Jazz', params: { tag: 'jazz' } },
  { id: 'classical', label: 'Klassik', params: { tag: 'classical' } },
  { id: 'rock', label: 'Rock', params: { tag: 'rock' } },
  { id: 'news', label: 'Nachrichten', params: { tag: 'news' } },
  { id: 'chillout', label: 'Chillout', params: { tag: 'chillout' } },
];

const STATION_MONOGRAM_SWATCHES = [
  'linear-gradient(135deg, #9f1239 0%, #4c0519 100%)',
  'linear-gradient(135deg, #1d4ed8 0%, #172554 100%)',
  'linear-gradient(135deg, #0f766e 0%, #042f2e 100%)',
  'linear-gradient(135deg, #6d28d9 0%, #2e1065 100%)',
  'linear-gradient(135deg, #b45309 0%, #451a03 100%)',
] as const;

function resolveStationMonogram(name: string): {
  letters: string;
  gradient: string;
} {
  const cleaned = name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const words = cleaned ? cleaned.split(/\s+/) : [];
  const first = words[0] ?? '';
  const second = words[1] ?? '';
  const letters =
    second.length > 0
      ? `${first.slice(0, 1)}${second.slice(0, 1)}`.toUpperCase()
      : cleaned.slice(0, 2).toUpperCase() || 'FM';

  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  const gradient =
    STATION_MONOGRAM_SWATCHES[hash % STATION_MONOGRAM_SWATCHES.length] ??
    STATION_MONOGRAM_SWATCHES[0];
  return { letters, gradient };
}

function resolveDlnaRadioExtension(codec: RadioStreamCodec): string {
  switch (codec) {
    case 'flac':
      return '.flac';
    case 'aac':
      return '.aac';
    case 'ogg':
      return '.ogg';
    case 'opus':
      return '.opus';
    case 'mp3':
    case 'unknown':
    default:
      return '.mp3';
  }
}

function buildDlnaRadioStreamUrl(station: InternetRadioStation): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const ext = resolveDlnaRadioExtension(station.codec);
  return `${origin}/dlna/radio/${encodeURIComponent(station.id)}${ext}`;
}

function StationFavicon({
  faviconUrl,
  name,
  isLive,
}: {
  faviconUrl: string | null;
  name: string;
  isLive?: boolean | undefined;
}) {
  const [failed, setFailed] = useState(false);
  const safeSrc =
    faviconUrl?.startsWith('https://') && !failed ? faviconUrl : null;
  const monogram = useMemo(() => resolveStationMonogram(name), [name]);

  return (
    <div
      className={`relative w-12 h-12 rounded-xl shrink-0 overflow-hidden border flex items-center justify-center ${
        isLive
          ? 'border-[var(--sn-accent)] ring-2 ring-[var(--sn-accent)]/35 shadow-sm'
          : 'border-[var(--sn-border-subtle)]'
      }`}
      style={safeSrc ? undefined : { backgroundImage: monogram.gradient }}
    >
      {safeSrc ? (
        <img
          src={safeSrc}
          alt={name}
          className="w-full h-full object-cover"
          loading="lazy"
          onError={() => {
            setFailed(true);
          }}
        />
      ) : (
        <span
          aria-hidden="true"
          className="text-xs font-extrabold tracking-tight text-white select-none"
        >
          {monogram.letters}
        </span>
      )}
    </div>
  );
}

export function RadioView() {
  const player = usePlayer();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  // Saved stations filter state
  const [savedFilterMode, setSavedFilterMode] = useState<
    'all' | 'favorites' | 'lossless'
  >('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [savedSearchQuery, setSavedSearchQuery] = useState('');

  // Custom add/edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingStation, setEditingStation] =
    useState<InternetRadioStation | null>(null);
  const [formState, setFormState] =
    useState<StationFormState>(EMPTY_FORM_STATE);
  const [stationPendingDelete, setStationPendingDelete] =
    useState<InternetRadioStation | null>(null);

  // Radio Browser directory search state
  const [directoryInput, setDirectoryInput] = useState('');
  const [activeQuickFilterId, setActiveQuickFilterId] = useState<string>('de');
  const [directoryQuery, setDirectoryQuery] = useState<{
    q?: string | undefined;
    tag?: string | undefined;
    countryCode?: string | undefined;
    codec?: RadioStreamCodec | undefined;
  }>({ countryCode: 'DE' });
  const [busyDirectoryUuid, setBusyDirectoryUuid] = useState<string | null>(
    null,
  );

  const stationsQuery = useQuery({
    queryKey: ['radio-stations'],
    queryFn: () => sonoraApi.listRadioStations(),
  });

  const directorySearchQuery = useQuery({
    queryKey: ['radio-directory', directoryQuery],
    queryFn: () =>
      sonoraApi.searchRadioDirectory({
        ...directoryQuery,
        limit: 24,
      }),
    retry: 1,
  });

  const stationsData = stationsQuery.data;
  const allStations = useMemo(
    () => stationsData?.items ?? [],
    [stationsData?.items],
  );
  const availableGenres = stationsData?.genres ?? [];

  const savedStreamUrlSet = useMemo(() => {
    return new Set(
      allStations.map((station) => station.streamUrl.trim().toLowerCase()),
    );
  }, [allStations]);

  const filteredSavedStations = useMemo(() => {
    const qLower = savedSearchQuery.trim().toLowerCase();
    return allStations.filter((station) => {
      if (savedFilterMode === 'favorites' && !station.isFavorite) {
        return false;
      }
      if (savedFilterMode === 'lossless' && station.codec !== 'flac') {
        return false;
      }
      if (
        selectedGenre &&
        (station.genre ?? '').trim().toLowerCase() !==
          selectedGenre.trim().toLowerCase()
      ) {
        return false;
      }
      if (qLower) {
        const haystack = [
          station.name,
          station.genre ?? '',
          station.country ?? '',
          station.language ?? '',
          station.codec,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(qLower)) {
          return false;
        }
      }
      return true;
    });
  }, [allStations, savedFilterMode, savedSearchQuery, selectedGenre]);

  const createMutation = useMutation({
    mutationFn: (payload: CreateInternetRadioStationRequest) =>
      sonoraApi.createRadioStation(payload),
    onSuccess: async ({ station }) => {
      await queryClient.invalidateQueries({ queryKey: ['radio-stations'] });
      pushToast(`Sender „${station.name}“ gespeichert`, 'success');
      setFormState(EMPTY_FORM_STATE);
      setFormOpen(false);
    },
    onError: (err: unknown) => {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sender konnte nicht gespeichert werden',
        'danger',
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: UpdateInternetRadioStationRequest;
    }) => sonoraApi.updateRadioStation(id, patch),
    onSuccess: async ({ station }) => {
      await queryClient.invalidateQueries({ queryKey: ['radio-stations'] });
      pushToast(`Sender „${station.name}“ aktualisiert`, 'success');
      setEditingStation(null);
      setFormState(EMPTY_FORM_STATE);
      setFormOpen(false);
    },
    onError: (err: unknown) => {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sender konnte nicht aktualisiert werden',
        'danger',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => sonoraApi.deleteRadioStation(id),
    onSuccess: async (_res, deletedId) => {
      if (player.activeRadioStation?.id === deletedId) {
        player.stopRadio();
      }
      await queryClient.invalidateQueries({ queryKey: ['radio-stations'] });
      pushToast('Radiosender entfernt', 'info');
      setStationPendingDelete(null);
    },
    onError: (err: unknown) => {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sender konnte nicht gelöscht werden',
        'danger',
      );
    },
  });

  function openCreateForm() {
    setEditingStation(null);
    setFormState(EMPTY_FORM_STATE);
    setFormOpen(true);
  }

  function openEditForm(station: InternetRadioStation) {
    setEditingStation(station);
    setFormState({
      name: station.name,
      streamUrl: station.streamUrl,
      homepageUrl: station.homepageUrl ?? '',
      faviconUrl: station.faviconUrl ?? '',
      country: station.country ?? '',
      language: station.language ?? '',
      genre: station.genre ?? '',
      codec: station.codec,
      bitrateKbps:
        station.bitrateKbps !== null ? String(station.bitrateKbps) : '',
      isFavorite: station.isFavorite,
    });
    setFormOpen(true);
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsedBitrate =
      formState.bitrateKbps.trim().length > 0
        ? Number.parseInt(formState.bitrateKbps.trim(), 10)
        : null;
    if (
      parsedBitrate !== null &&
      (!Number.isFinite(parsedBitrate) || parsedBitrate < 0)
    ) {
      pushToast('Bitte eine gültige Bitrate in kbps angeben', 'danger');
      return;
    }

    const payload: CreateInternetRadioStationRequest = {
      name: formState.name.trim(),
      streamUrl: formState.streamUrl.trim(),
      homepageUrl: formState.homepageUrl.trim() || null,
      faviconUrl: formState.faviconUrl.trim() || null,
      country: formState.country.trim() || null,
      language: formState.language.trim() || null,
      genre: formState.genre.trim() || null,
      codec: formState.codec,
      bitrateKbps: parsedBitrate,
      isFavorite: formState.isFavorite,
    };

    if (editingStation) {
      updateMutation.mutate({ id: editingStation.id, patch: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  async function handleToggleFavorite(station: InternetRadioStation) {
    try {
      await sonoraApi.updateRadioStation(station.id, {
        isFavorite: !station.isFavorite,
      });
      await queryClient.invalidateQueries({ queryKey: ['radio-stations'] });
    } catch (err: unknown) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Favoritenstatus konnte nicht geändert werden',
        'danger',
      );
    }
  }

  async function handleSaveFromDirectory(
    entry: RadioDirectoryStation,
    autoPlay: boolean,
  ) {
    setBusyDirectoryUuid(entry.stationUuid);
    try {
      const existing = allStations.find(
        (s) =>
          s.streamUrl.trim().toLowerCase() ===
          entry.streamUrl.trim().toLowerCase(),
      );
      if (existing) {
        if (autoPlay) {
          player.playRadioStation(existing);
        } else {
          pushToast(`„${existing.name}“ ist bereits gespeichert`, 'info');
        }
        return;
      }

      const { station } = await sonoraApi.createRadioStation({
        name: entry.name,
        streamUrl: entry.streamUrl,
        homepageUrl: entry.homepageUrl,
        faviconUrl: entry.faviconUrl,
        country: entry.country,
        language: entry.language,
        genre: entry.genre,
        codec: entry.codec,
        bitrateKbps: entry.bitrateKbps,
        isFavorite: false,
      });
      await queryClient.invalidateQueries({ queryKey: ['radio-stations'] });
      if (autoPlay) {
        player.playRadioStation(station);
        pushToast(`„${station.name}“ gespeichert & gestartet`, 'success');
      } else {
        pushToast(`„${station.name}“ gespeichert`, 'success');
      }
    } catch (err: unknown) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sender konnte nicht übernommen werden',
        'danger',
      );
    } finally {
      setBusyDirectoryUuid(null);
    }
  }

  function handleDirectorySearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setActiveQuickFilterId('');
    setDirectoryQuery({
      q: directoryInput.trim() || undefined,
    });
  }

  function handleSelectQuickFilter(chip: DirectoryQuickFilter) {
    setActiveQuickFilterId(chip.id);
    setDirectoryQuery({
      ...chip.params,
      q: directoryInput.trim() || undefined,
    });
  }

  const activeStation = player.activeRadioStation;
  const activeStationPlaying = Boolean(activeStation && player.isPlaying);

  return (
    <div className="space-y-8 pb-12">
      {/* Editorial Header */}
      <header className="sn-hairline-b pb-4 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="sn-title-lg">Internet-Radio</h1>
          <p className="sn-text-secondary text-xs sm:text-sm">
            Live-Streams direkt im Studio-Player &amp; automatisch unter
            UPnP/DLNA · 7. Internet-Radio
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="primary"
            onClick={() => {
              if (formOpen && !editingStation) {
                setFormOpen(false);
              } else {
                openCreateForm();
              }
            }}
          >
            <PlusIcon className="w-4 h-4" />
            <span>Eigenen Sender hinzufügen</span>
          </Button>
        </div>
      </header>

      {/* Active On-Air Banner */}
      {activeStation ? (
        <section
          aria-label="Aktiver Radiosender"
          className="sn-surface-tinted px-4 py-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <StationFavicon
              faviconUrl={activeStation.faviconUrl}
              name={activeStation.name}
              isLive={true}
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="sn-badge-accent inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
                  <span
                    aria-hidden="true"
                    className="inline-flex items-end gap-0.5 h-3.5"
                  >
                    <span
                      className={`w-[2.5px] rounded-full bg-[var(--sn-accent)] eq-bar-1 ${
                        activeStationPlaying
                          ? ''
                          : 'opacity-40 [animation-play-state:paused]'
                      }`}
                    />
                    <span
                      className={`w-[2.5px] rounded-full bg-[var(--sn-accent)] eq-bar-2 ${
                        activeStationPlaying
                          ? ''
                          : 'opacity-40 [animation-play-state:paused]'
                      }`}
                    />
                    <span
                      className={`w-[2.5px] rounded-full bg-[var(--sn-accent)] eq-bar-3 ${
                        activeStationPlaying
                          ? ''
                          : 'opacity-40 [animation-play-state:paused]'
                      }`}
                    />
                    <span
                      className={`w-[2.5px] rounded-full bg-[var(--sn-accent)] eq-bar-4 ${
                        activeStationPlaying
                          ? ''
                          : 'opacity-40 [animation-play-state:paused]'
                      }`}
                    />
                  </span>
                  LIVE
                </span>
                <p className="font-bold text-sm sm:text-base text-[var(--sn-text-primary)] truncate">
                  {activeStation.name}
                </p>
              </div>
              <p className="text-xs sn-text-secondary truncate sn-tabular">
                {[
                  activeStation.codec === 'unknown'
                    ? 'LIVE'
                    : activeStation.codec.toUpperCase(),
                  activeStation.bitrateKbps
                    ? `${String(activeStation.bitrateKbps)} kbps`
                    : null,
                  activeStation.genre,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Live-Audiostream'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="primary"
              aria-label={
                activeStationPlaying
                  ? `${activeStation.name} pausieren`
                  : `${activeStation.name} fortsetzen`
              }
              onClick={() => {
                player.togglePlayPause();
              }}
            >
              <MorphPlayPauseIcon
                isPlaying={activeStationPlaying}
                className="w-4 h-4"
              />
              <span>{activeStationPlaying ? 'Pause' : 'Fortsetzen'}</span>
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                player.stopRadio();
              }}
            >
              <StopIcon className="w-4 h-4" />
              <span>Radio stoppen</span>
            </Button>
          </div>
        </section>
      ) : null}

      {/* Inline Custom Station Add / Edit Form */}
      <AnimatePresence initial={false}>
        {formOpen ? (
          <motion.section
            key={editingStation ? `edit-${editingStation.id}` : 'create'}
            initial={
              prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            aria-label={
              editingStation
                ? `Sender ${editingStation.name} bearbeiten`
                : 'Eigenen Sender hinzufügen'
            }
            className="sn-surface rounded-3xl border border-[var(--sn-border-strong)] bg-[var(--sn-bg-surface)] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="sn-title text-lg font-bold">
                {editingStation
                  ? `Sender „${editingStation.name}“ bearbeiten`
                  : 'Eigenen Sender hinzufügen'}
              </h2>
              <Button
                variant="ghost"
                onClick={() => {
                  setFormOpen(false);
                  setEditingStation(null);
                  setFormState(EMPTY_FORM_STATE);
                }}
              >
                Abbrechen
              </Button>
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Sendername *"
                  required
                  placeholder="z. B. FIP Hi-Res oder Deutschlandfunk Nova"
                  value={formState.name}
                  onChange={(e) => {
                    setFormState((prev) => ({ ...prev, name: e.target.value }));
                  }}
                />
                <Input
                  label="Stream-URL *"
                  required
                  type="url"
                  placeholder="https://stream.radiofrance.fr/fip/fip_hifi.flac"
                  hint="Direkte HTTP/HTTPS Audio-Streams (MP3, AAC, FLAC, OGG, Opus) sowie .pls/.m3u (kein HLS/.m3u8)"
                  value={formState.streamUrl}
                  onChange={(e) => {
                    setFormState((prev) => ({
                      ...prev,
                      streamUrl: e.target.value,
                    }));
                  }}
                />
                <Input
                  label="Genre"
                  placeholder="z. B. Jazz, Elektronik, Klassik"
                  value={formState.genre}
                  onChange={(e) => {
                    setFormState((prev) => ({
                      ...prev,
                      genre: e.target.value,
                    }));
                  }}
                />
                <Input
                  label="Land"
                  placeholder="z. B. Deutschland"
                  value={formState.country}
                  onChange={(e) => {
                    setFormState((prev) => ({
                      ...prev,
                      country: e.target.value,
                    }));
                  }}
                />
                <Input
                  label="Sprache"
                  placeholder="z. B. Deutsch"
                  value={formState.language}
                  onChange={(e) => {
                    setFormState((prev) => ({
                      ...prev,
                      language: e.target.value,
                    }));
                  }}
                />
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="radio-form-codec"
                      className="sn-text-secondary text-sm font-medium"
                    >
                      Audio-Codec
                    </label>
                    <select
                      id="radio-form-codec"
                      value={formState.codec}
                      onChange={(e) => {
                        setFormState((prev) => ({
                          ...prev,
                          codec: e.target.value as RadioStreamCodec,
                        }));
                      }}
                      className="sn-input h-10 rounded-xl px-3 text-sm bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] text-[var(--sn-text-primary)]"
                    >
                      <option value="flac">FLAC (Lossless)</option>
                      <option value="mp3">MP3</option>
                      <option value="aac">AAC</option>
                      <option value="ogg">OGG Vorbis</option>
                      <option value="opus">Opus</option>
                      <option value="unknown">Automatisch</option>
                    </select>
                  </div>
                  <Input
                    label="Bitrate (kbps)"
                    type="number"
                    min={0}
                    max={20000}
                    placeholder="z. B. 320"
                    value={formState.bitrateKbps}
                    onChange={(e) => {
                      setFormState((prev) => ({
                        ...prev,
                        bitrateKbps: e.target.value,
                      }));
                    }}
                  />
                </div>
                <Input
                  label="Website-URL (optional)"
                  type="url"
                  placeholder="https://example.org"
                  value={formState.homepageUrl}
                  onChange={(e) => {
                    setFormState((prev) => ({
                      ...prev,
                      homepageUrl: e.target.value,
                    }));
                  }}
                />
                <Input
                  label="Sender-Logo URL (optional)"
                  type="url"
                  placeholder="https://example.org/logo.png"
                  value={formState.faviconUrl}
                  onChange={(e) => {
                    setFormState((prev) => ({
                      ...prev,
                      faviconUrl: e.target.value,
                    }));
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-sm text-[var(--sn-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formState.isFavorite}
                    onChange={(e) => {
                      setFormState((prev) => ({
                        ...prev,
                        isFavorite: e.target.checked,
                      }));
                    }}
                    className="rounded border-[var(--sn-border-strong)] accent-brand"
                  />
                  <span>Als Favorit in Sonora &amp; UPnP markieren</span>
                </label>

                <Button
                  type="submit"
                  variant="primary"
                  disabled={
                    createMutation.isPending || updateMutation.isPending
                  }
                >
                  {editingStation ? 'Änderungen speichern' : 'Sender speichern'}
                </Button>
              </div>
            </form>
          </motion.section>
        ) : null}
      </AnimatePresence>

      {/* Section 1: Saved Stations */}
      <section className="space-y-4">
        <SectionHeader title={`Meine Sender (${String(allStations.length)})`} />

        {/* Filters Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            {(
              [
                { id: 'all', label: `Alle (${String(allStations.length)})` },
                {
                  id: 'favorites',
                  label: `Favoriten (${String(allStations.filter((s) => s.isFavorite).length)})`,
                },
                {
                  id: 'lossless',
                  label: `Lossless FLAC (${String(allStations.filter((s) => s.codec === 'flac').length)})`,
                },
              ] as const
            ).map((mode) => {
              const active = savedFilterMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSavedFilterMode(mode.id);
                  }}
                  className={`sn-filter-pill ${
                    active ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}

            {availableGenres.length > 0 ? (
              <select
                aria-label="Nach Genre filtern"
                value={selectedGenre}
                onChange={(e) => {
                  setSelectedGenre(e.target.value);
                }}
                className="h-9 shrink-0 rounded-full px-3 text-xs font-medium bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] text-[var(--sn-text-secondary)]"
              >
                <option value="">Alle Genres</option>
                {availableGenres.map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.name} ({String(g.stationCount)})
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div className="relative w-full md:w-64">
            <SearchIcon className="w-4 h-4 text-[var(--sn-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Gespeicherte Sender durchsuchen"
              placeholder="Sender, Genre, Land filtern..."
              value={savedSearchQuery}
              onChange={(e) => {
                setSavedSearchQuery(e.target.value);
              }}
              className="sn-input w-full h-9 rounded-full pl-9 pr-3 text-xs bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] text-[var(--sn-text-primary)]"
            />
          </div>
        </div>

        {stationsQuery.isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {Array.from({ length: 3 }, (_, idx) => (
              <Skeleton key={idx} className="h-24 w-full rounded-2xl" />
            ))}
          </div>
        ) : stationsQuery.isError ? (
          <ErrorState
            title="Gespeicherte Sender konnten nicht geladen werden"
            onRetry={() => {
              void stationsQuery.refetch();
            }}
          />
        ) : filteredSavedStations.length === 0 ? (
          <EmptyState
            icon={<RadioIcon className="w-5 h-5" />}
            title={
              allStations.length === 0
                ? 'Noch keine Radiosender gespeichert'
                : 'Keine Sender passend zum Filter'
            }
            description={
              allStations.length === 0
                ? 'Speichere Sender unten aus der Radio-Browser-Suche oder füge eine eigene Stream-URL hinzu — sie erscheinen danach automatisch auch in UPnP/DLNA.'
                : 'Passe Suchbegriff, Favoriten- oder Genre-Filter an.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredSavedStations.map((station) => {
              const isCurrentStation =
                player.activeRadioStation?.id === station.id;
              const isStationPlaying = isCurrentStation && player.isPlaying;
              const dlnaUrl = buildDlnaRadioStreamUrl(station);

              return (
                <article
                  key={station.id}
                  className={`sn-surface sn-card-lift rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                    isCurrentStation
                      ? 'border-brand/60 bg-brand/[0.06]'
                      : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)]/85 hover:border-[var(--sn-border-strong)]'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <StationFavicon
                      faviconUrl={station.faviconUrl}
                      name={station.name}
                      isLive={isCurrentStation}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        {isCurrentStation ? (
                          <span className="sn-badge-accent inline-flex items-center gap-1.5 rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
                            <span
                              aria-hidden="true"
                              className="inline-flex items-end gap-0.5 h-3"
                            >
                              <span
                                className={`w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-1 ${
                                  isStationPlaying
                                    ? ''
                                    : 'opacity-40 [animation-play-state:paused]'
                                }`}
                              />
                              <span
                                className={`w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-2 ${
                                  isStationPlaying
                                    ? ''
                                    : 'opacity-40 [animation-play-state:paused]'
                                }`}
                              />
                              <span
                                className={`w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-3 ${
                                  isStationPlaying
                                    ? ''
                                    : 'opacity-40 [animation-play-state:paused]'
                                }`}
                              />
                              <span
                                className={`w-[2px] rounded-full bg-[var(--sn-accent)] eq-bar-4 ${
                                  isStationPlaying
                                    ? ''
                                    : 'opacity-40 [animation-play-state:paused]'
                                }`}
                              />
                            </span>
                            LIVE
                          </span>
                        ) : null}
                        <h3 className="font-semibold text-sm text-[var(--sn-text-primary)] truncate">
                          {station.name}
                        </h3>
                      </div>

                      <p className="text-xs sn-text-muted truncate">
                        {[station.genre, station.country, station.language]
                          .filter(Boolean)
                          .join(' · ') || 'Live-Audiostream'}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span
                          className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide border sn-tabular ${
                            station.codec === 'flac'
                              ? 'sn-badge-warning'
                              : 'sn-badge-neutral'
                          }`}
                        >
                          {station.codec === 'unknown'
                            ? 'LIVE'
                            : station.codec.toUpperCase()}
                          {station.bitrateKbps
                            ? ` · ${String(station.bitrateKbps)} kbps`
                            : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]/70">
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant={isStationPlaying ? 'secondary' : 'primary'}
                        onClick={() => {
                          if (isCurrentStation) {
                            player.togglePlayPause();
                          } else {
                            player.playRadioStation(station);
                          }
                        }}
                      >
                        <MorphPlayPauseIcon
                          isPlaying={isStationPlaying}
                          className="w-3.5 h-3.5"
                        />
                        <span>
                          {isStationPlaying
                            ? 'Pause'
                            : isCurrentStation
                              ? 'Fortsetzen'
                              : 'Abspielen'}
                        </span>
                      </Button>

                      {isCurrentStation ? (
                        <IconButton
                          label={`${station.name} stoppen`}
                          onClick={() => {
                            player.stopRadio();
                          }}
                        >
                          <StopIcon className="w-4 h-4" />
                        </IconButton>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-0.5">
                      <IconButton
                        label={
                          station.isFavorite
                            ? `${station.name} aus Favoriten entfernen`
                            : `${station.name} als Favorit markieren`
                        }
                        active={station.isFavorite}
                        onClick={() => {
                          void handleToggleFavorite(station);
                        }}
                      >
                        <span
                          key={station.isFavorite ? 'fav' : 'nofav'}
                          className={
                            station.isFavorite
                              ? 'sn-heart-pop inline-flex'
                              : 'inline-flex'
                          }
                        >
                          <HeartIcon
                            filled={station.isFavorite}
                            className="w-4 h-4"
                          />
                        </span>
                      </IconButton>

                      <IconButton
                        label={`UPnP-Stream-URL für ${station.name} kopieren`}
                        onClick={() => {
                          void copyTextToClipboard(dlnaUrl).then((ok) => {
                            pushToast(
                              ok
                                ? `UPnP-URL kopiert: ${dlnaUrl}`
                                : 'Kopieren fehlgeschlagen – URL bitte manuell kopieren',
                              ok ? 'success' : 'danger',
                            );
                          });
                        }}
                      >
                        <CopyIcon className="w-4 h-4" />
                      </IconButton>

                      <IconButton
                        label={`${station.name} bearbeiten`}
                        onClick={() => {
                          openEditForm(station);
                        }}
                      >
                        <EditIcon className="w-4 h-4" />
                      </IconButton>

                      <IconButton
                        label={`${station.name} löschen`}
                        onClick={() => {
                          setStationPendingDelete(station);
                        }}
                      >
                        <TrashIcon className="w-4 h-4" />
                      </IconButton>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Discover Stations via Radio Browser Community Directory */}
      <section className="space-y-4">
        <SectionHeader title="Sender entdecken" />

        <div className="sn-surface rounded-3xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)]/80 p-4 sm:p-5 space-y-4">
          <form
            onSubmit={handleDirectorySearchSubmit}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <div className="relative flex-1">
              <SearchIcon className="w-4 h-4 text-[var(--sn-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Im Radio-Browser-Verzeichnis suchen"
                placeholder="Sender weltweit suchen (z. B. FIP, DLF, SomaFM, FluxFM)..."
                value={directoryInput}
                onChange={(e) => {
                  setDirectoryInput(e.target.value);
                }}
                className="sn-input w-full h-10 rounded-xl pl-10 pr-4 text-sm bg-[var(--sn-bg-interactive)] border border-[var(--sn-border-subtle)] text-[var(--sn-text-primary)]"
              />
            </div>
            <Button type="submit" variant="primary">
              <SearchIcon className="w-4 h-4" />
              <span>Verzeichnis durchsuchen</span>
            </Button>
          </form>

          {/* 1-Click Quick-Filter Chips */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            {DIRECTORY_QUICK_FILTERS.map((chip) => {
              const active = activeQuickFilterId === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    handleSelectQuickFilter(chip);
                  }}
                  className={`sn-filter-pill ${
                    active ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {directorySearchQuery.isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {Array.from({ length: 6 }, (_, idx) => (
                <Skeleton key={idx} className="h-24 w-full rounded-2xl" />
              ))}
            </div>
          ) : directorySearchQuery.isError ? (
            <ErrorState
              title="Radio-Browser-Suche derzeit nicht erreichbar"
              message="Prüfe die Internetverbindung des Servers oder füge oben eine eigene Stream-URL manuell hinzu."
              onRetry={() => {
                void directorySearchQuery.refetch();
              }}
            />
          ) : (directorySearchQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              icon={<RadioIcon className="w-5 h-5" />}
              title="Keine passenden Direkt-Streams gefunden"
              description="HLS-only-Sender (.m3u8) werden automatisch ausgeblendet, damit Wiedergabe auf UPnP/DLNA-Lautsprechern direkt funktioniert."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {directorySearchQuery.data?.items.map((item) => {
                const alreadySaved = savedStreamUrlSet.has(
                  item.streamUrl.trim().toLowerCase(),
                );
                const isBusy = busyDirectoryUuid === item.stationUuid;

                return (
                  <article
                    key={item.stationUuid}
                    className="sn-card-lift rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)]/60 hover:border-[var(--sn-border-strong)] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <StationFavicon
                        faviconUrl={item.faviconUrl}
                        name={item.name}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="font-semibold text-sm text-[var(--sn-text-primary)] truncate">
                          {item.name}
                        </h3>
                        <p className="text-xs sn-text-muted truncate">
                          {[item.genre, item.countryCode ?? item.country]
                            .filter(Boolean)
                            .join(' · ') || 'International'}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide border sn-tabular ${
                              item.codec === 'flac'
                                ? 'sn-badge-warning'
                                : 'sn-badge-neutral'
                            }`}
                          >
                            {item.codec === 'unknown'
                              ? 'STREAM'
                              : item.codec.toUpperCase()}
                            {item.bitrateKbps
                              ? ` · ${String(item.bitrateKbps)} kbps`
                              : ''}
                          </span>
                          {alreadySaved ? (
                            <span className="sn-badge-success inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold border">
                              <CheckCircleIcon className="w-3 h-3" />
                              Gespeichert
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--sn-border-subtle)]/70">
                      <Button
                        variant="secondary"
                        disabled={isBusy || alreadySaved}
                        onClick={() => {
                          void handleSaveFromDirectory(item, false);
                        }}
                      >
                        {alreadySaved ? 'Gespeichert' : 'Speichern'}
                      </Button>
                      <Button
                        variant="primary"
                        disabled={isBusy}
                        onClick={() => {
                          void handleSaveFromDirectory(item, true);
                        }}
                      >
                        <PlayIcon className="w-3.5 h-3.5" />
                        <span>
                          {alreadySaved ? 'Abspielen' : 'Speichern & Abspielen'}
                        </span>
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={stationPendingDelete !== null}
        title="Radiosender entfernen"
        description={
          stationPendingDelete
            ? `Soll der Sender „${stationPendingDelete.name}“ wirklich gelöscht und aus UPnP/DLNA entfernt werden?`
            : ''
        }
        confirmLabel="Sender löschen"
        cancelLabel="Abbrechen"
        variant="danger"
        busy={deleteMutation.isPending}
        onConfirm={() => {
          if (stationPendingDelete) {
            deleteMutation.mutate(stationPendingDelete.id);
          }
        }}
        onCancel={() => {
          setStationPendingDelete(null);
        }}
      />
    </div>
  );
}
