import type {
  AiPlaylistSaveMode,
  Album,
  Artist,
  BuildMixItem,
  FavoriteEntityType,
  GenerateAiPlaylistResponse,
  MixOrderMode,
  Playlist,
  SmartPlaylist,
  SmartPlaylistCondition,
  SmartPlaylistRules,
  SmartPlaylistSortBy,
  StatsRange,
  Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  IconButton,
  Input,
  List,
  Tabs,
  TrackRow,
  useToast,
} from '../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../design-system/theme.js';
import { usePlayer } from '../player/PlayerContext.js';
import { useCatalogLookup } from './CatalogViews.js';

type PlaylistsSubTab = 'standard' | 'smart' | 'mix' | 'ai';

const MUSICAL_KEYS = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

function createDefaultCondition(
  field: SmartPlaylistCondition['field'],
): SmartPlaylistCondition {
  switch (field) {
    case 'genre':
      return { field: 'genre', operator: 'contains', value: 'Electronic' };
    case 'year':
      return { field: 'year', operator: 'gte', value: 2020 };
    case 'rating':
      return { field: 'rating', operator: 'gte', value: 4 };
    case 'playCount':
      return { field: 'playCount', operator: 'gte', value: 1 };
    case 'recentlyAddedDays':
      return {
        field: 'recentlyAddedDays',
        operator: 'within_days',
        value: 30,
      };
    case 'isFavorite':
      return { field: 'isFavorite', operator: 'eq', value: true };
    case 'bpm':
      return { field: 'bpm', operator: 'gte', value: 100 };
    case 'musicalKey':
      return { field: 'musicalKey', operator: 'is', value: 'A' };
    case 'musicalScale':
      return { field: 'musicalScale', operator: 'is', value: 'minor' };
    case 'loudnessLufs':
      return { field: 'loudnessLufs', operator: 'gte', value: -24 };
    case 'danceability':
      return { field: 'danceability', operator: 'gte', value: 0.3 };
    case 'energy':
      return { field: 'energy', operator: 'gte', value: 0.3 };
    case 'valence':
      return { field: 'valence', operator: 'gte', value: 0.2 };
    case 'acousticness':
      return { field: 'acousticness', operator: 'gte', value: 0.2 };
  }
}

export function PlaylistsView({
  libraryId,
  currentUserId,
  playlists,
  favoriteTrackIds,
  onToggleFavoriteTrack,
}: {
  libraryId?: string | undefined;
  currentUserId: string;
  playlists: Playlist[];
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
}) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const {
    artists: allCatalogArtists,
    albums: allCatalogAlbums,
    tracks: allCatalogTracks,
    metaByTrackId,
  } = useCatalogLookup(libraryId);

  const [subTab, setSubTab] = useState<PlaylistsSubTab>('standard');

  // Standard playlists state
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    null,
  );
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newIsPublic, setNewIsPublic] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['playlists', 'detail', selectedPlaylistId],
    queryFn: () =>
      selectedPlaylistId
        ? sonoraApi.getPlaylist(selectedPlaylistId)
        : Promise.resolve(null),
    enabled: Boolean(selectedPlaylistId),
  });

  // Smart Playlists state
  const smartPlaylistsQuery = useQuery({
    queryKey: ['smart-playlists'],
    queryFn: () => sonoraApi.listSmartPlaylists(),
  });
  const [selectedSmartId, setSelectedSmartId] = useState<string | null>(null);
  const smartDetailQuery = useQuery({
    queryKey: ['smart-playlists', 'detail', selectedSmartId],
    queryFn: () =>
      selectedSmartId
        ? sonoraApi.getSmartPlaylist(selectedSmartId)
        : Promise.resolve(null),
    enabled: Boolean(selectedSmartId),
  });

  const [smartName, setSmartName] = useState('');
  const [smartDesc, setSmartDesc] = useState('');
  const [smartPublic, setSmartPublic] = useState(false);
  const [smartMatch, setSmartMatch] = useState<'all' | 'any'>('all');
  const [smartConditions, setSmartConditions] = useState<
    SmartPlaylistCondition[]
  >([
    {
      field: 'recentlyAddedDays',
      operator: 'within_days',
      value: 30,
    },
  ]);
  const [smartSortBy, setSmartSortBy] =
    useState<SmartPlaylistSortBy>('recently_added');
  const [smartLimit, setSmartLimit] = useState<number>(50);
  const [previewTracks, setPreviewTracks] = useState<Track[] | null>(null);
  const [isPreviewingSmart, setIsPreviewingSmart] = useState(false);
  const [isSavingSmart, setIsSavingSmart] = useState(false);

  // Mix Builder state
  const [selectedMixArtistIds, setSelectedMixArtistIds] = useState<string[]>(
    [],
  );
  const [selectedMixAlbumIds, setSelectedMixAlbumIds] = useState<string[]>([]);
  const [mixDiscoveryRatio, setMixDiscoveryRatio] = useState<number>(0.3);
  const [mixOrderMode, setMixOrderMode] =
    useState<MixOrderMode>('harmonic_flow');
  const [mixLimit, setMixLimit] = useState<number>(25);
  const [builtMixItems, setBuiltMixItems] = useState<BuildMixItem[] | null>(
    null,
  );
  const [isBuildingMix, setIsBuildingMix] = useState(false);

  // Local LLM AI Playlist Generator state
  const aiStatusQuery = useQuery({
    queryKey: ['ai-playlists', 'status'],
    queryFn: () => sonoraApi.getAiPlaylistsStatus(),
  });
  const [aiPrompt, setAiPrompt] = useState(
    'Ruhiger Ambient & modernes Klavier unter 105 BPM',
  );
  const [aiLimit, setAiLimit] = useState<number>(25);
  const [aiSaveAs, setAiSaveAs] = useState<AiPlaylistSaveMode>('none');
  const [aiIsPublic, setAiIsPublic] = useState<boolean>(false);
  const [aiResult, setAiResult] = useState<GenerateAiPlaylistResponse | null>(
    null,
  );
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  function translateSmartSortLabel(sortBy: SmartPlaylistSortBy): string {
    switch (sortBy) {
      case 'recently_added':
        return 'Zuletzt hinzugefügt';
      case 'title_asc':
        return 'Titel (A–Z)';
      case 'year_desc':
        return 'Erscheinungsjahr';
      case 'rating_desc':
        return 'Bewertung';
      case 'play_count_desc':
        return 'Wiedergaben';
      case 'bpm_desc':
        return 'Tempo (BPM ↓)';
      case 'bpm_asc':
        return 'Tempo (BPM ↑)';
      case 'energy_desc':
        return 'Energie';
      case 'danceability_desc':
        return 'Tanzbarkeit';
    }
  }

  function translateMixOrderMode(mode: MixOrderMode): string {
    switch (mode) {
      case 'harmonic_flow':
        return 'Harmonischer Flow';
      case 'interleaved':
        return 'Künstler-Mix';
      case 'high_energy':
        return 'Hohe Energie zuerst';
    }
  }

  async function handleGenerateAiPlaylist(e: FormEvent) {
    e.preventDefault();
    setAiError(null);
    const trimmed = aiPrompt.trim();
    if (trimmed.length < 3) {
      const msg = 'Bitte mindestens 3 Zeichen für die Beschreibung eingeben.';
      setAiError(msg);
      pushToast(msg, 'danger');
      return;
    }
    setIsGeneratingAi(true);
    try {
      const res = await sonoraApi.generateAiPlaylist({
        prompt: trimmed,
        limit: aiLimit,
        saveAs: aiSaveAs,
        isPublic: aiIsPublic,
      });
      setAiResult(res);
      if (res.savedSmartPlaylist) {
        await queryClient.invalidateQueries({ queryKey: ['smart-playlists'] });
      }
      if (res.savedPlaylist) {
        await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      }
      pushToast(
        `Übersetzt: „${res.translation.name}“ (${String(res.tracks.length)} Titel)`,
        'success',
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'KI-Playlist konnte nicht erstellt werden';
      setAiError(msg);
      pushToast(msg, 'danger');
    } finally {
      setIsGeneratingAi(false);
    }
  }

  function buildCurrentSmartRules(): SmartPlaylistRules {
    return {
      version: 1,
      match: smartMatch,
      conditions: smartConditions,
      sortBy: smartSortBy,
      limit: Math.max(1, Math.min(200, smartLimit)),
    };
  }

  async function handlePreviewSmartRules() {
    if (smartConditions.length === 0) {
      pushToast('Bitte zuerst mindestens eine Regel hinzufügen', 'danger');
      return;
    }
    setIsPreviewingSmart(true);
    try {
      const rules = buildCurrentSmartRules();
      const res = await sonoraApi.previewSmartPlaylist(rules);
      setPreviewTracks(res.tracks);
      pushToast(
        `SQL-Regeln ausgewertet: ${String(res.tracks.length)} passende Titel`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Vorschau der Smart-Playlist fehlgeschlagen',
        'danger',
      );
    } finally {
      setIsPreviewingSmart(false);
    }
  }

  async function handleCreateSmartPlaylist(e: FormEvent) {
    e.preventDefault();
    const trimmed = smartName.trim();
    if (!trimmed) {
      pushToast('Name der Smart-Playlist ist erforderlich', 'danger');
      return;
    }
    if (smartConditions.length === 0) {
      pushToast('Bitte mindestens eine Regel hinzufügen', 'danger');
      return;
    }
    setIsSavingSmart(true);
    try {
      const created = await sonoraApi.createSmartPlaylist({
        name: trimmed,
        description: smartDesc.trim() || null,
        isPublic: smartPublic,
        rules: buildCurrentSmartRules(),
      });
      setSmartName('');
      setSmartDesc('');
      setSmartPublic(false);
      await queryClient.invalidateQueries({ queryKey: ['smart-playlists'] });
      setSelectedSmartId(created.smartPlaylist.id);
      setPreviewTracks(created.tracks);
      pushToast(
        `Smart-Playlist „${created.smartPlaylist.name}“ gespeichert (${String(created.tracks.length)} Titel)`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Smart-Playlist konnte nicht gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingSmart(false);
    }
  }

  async function handleDeleteSmartPlaylist(sp: SmartPlaylist) {
    try {
      await sonoraApi.deleteSmartPlaylist(sp.id);
      if (selectedSmartId === sp.id) {
        setSelectedSmartId(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['smart-playlists'] });
      pushToast(`Smart-Playlist „${sp.name}“ gelöscht`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Smart-Playlist konnte nicht gelöscht werden',
        'danger',
      );
    }
  }

  async function handleBuildMix() {
    if (selectedMixArtistIds.length === 0 && selectedMixAlbumIds.length === 0) {
      pushToast(
        'Bitte mindestens einen Künstler oder ein Album als Basis auswählen',
        'danger',
      );
      return;
    }
    setIsBuildingMix(true);
    try {
      const res = await sonoraApi.buildMix({
        artistIds: selectedMixArtistIds,
        albumIds: selectedMixAlbumIds,
        discoveryRatio: mixDiscoveryRatio,
        orderMode: mixOrderMode,
        limit: mixLimit,
      });
      setBuiltMixItems(res.items);
      pushToast(
        `Studio-Mix erstellt (${String(res.items.length)} Titel · ${translateMixOrderMode(mixOrderMode)})`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Mix konnte nicht erstellt werden',
        'danger',
      );
    } finally {
      setIsBuildingMix(false);
    }
  }

  async function handleCreatePlaylist(e: FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      pushToast('Playlist-Name ist erforderlich', 'danger');
      return;
    }
    setIsCreating(true);
    try {
      const created = await sonoraApi.createPlaylist({
        name: trimmed,
        description: newDescription.trim() || null,
        isPublic: newIsPublic,
      });
      setNewName('');
      setNewDescription('');
      setNewIsPublic(false);
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      setSelectedPlaylistId(created.playlist.id);
      pushToast(`Playlist „${created.playlist.name}“ erstellt`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Playlist konnte nicht erstellt werden',
        'danger',
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleDeletePlaylist(id: string, name: string) {
    try {
      await sonoraApi.deletePlaylist(id);
      if (selectedPlaylistId === id) {
        setSelectedPlaylistId(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      pushToast(`Playlist „${name}“ gelöscht`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Playlist konnte nicht gelöscht werden',
        'danger',
      );
    }
  }

  async function handleToggleVisibility(playlist: Playlist) {
    try {
      await sonoraApi.updatePlaylist(playlist.id, {
        isPublic: !playlist.isPublic,
      });
      await queryClient.invalidateQueries({ queryKey: ['playlists'] });
      pushToast(
        `Playlist ist jetzt ${!playlist.isPublic ? 'öffentlich' : 'privat'}`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Playlist konnte nicht aktualisiert werden',
        'danger',
      );
    }
  }

  async function handleAddTrack(playlistId: string, trackId: string) {
    try {
      await sonoraApi.addPlaylistTrack(playlistId, trackId);
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', playlistId],
      });
      pushToast('Titel zur Playlist hinzugefügt', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel konnte nicht hinzugefügt werden',
        'danger',
      );
    }
  }

  async function handleRemoveEntry(playlistId: string, entryId: string) {
    try {
      await sonoraApi.removePlaylistTrack(playlistId, entryId);
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', playlistId],
      });
      pushToast('Titel aus Playlist entfernt', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Titel konnte nicht entfernt werden',
        'danger',
      );
    }
  }

  async function handleMoveEntry(
    playlistId: string,
    entryIds: string[],
    fromIdx: number,
    toIdx: number,
  ) {
    if (toIdx < 0 || toIdx >= entryIds.length) return;
    const nextOrder = [...entryIds];
    const moved = nextOrder[fromIdx];
    if (!moved) return;
    nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);

    try {
      await sonoraApi.reorderPlaylistTracks(playlistId, nextOrder);
      await queryClient.invalidateQueries({
        queryKey: ['playlists', 'detail', playlistId],
      });
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Reihenfolge konnte nicht geändert werden',
        'danger',
      );
    }
  }

  const activeDetail = detailQuery.data;
  const isOwner = activeDetail
    ? activeDetail.playlist.ownerUserId === currentUserId
    : false;
  const smartPlaylists = smartPlaylistsQuery.data?.smartPlaylists ?? [];
  const activeSmartDetail = smartDetailQuery.data;

  return (
    <div className="space-y-6">
      <div className="sn-surface flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="text-lg font-bold">
            Playlists, Smart-Regeln &amp; Studio Mix-Builder
          </h2>
          <p className="sn-text-secondary text-xs">
            Erstelle manuelle Playlists, werte dynamische SQL-Smart-Playlists
            aus oder mische Künstler &amp; Alben per Audio-Analyse.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={subTab === 'standard' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('standard');
            }}
          >
            Standard-Playlists ({String(playlists.length)})
          </Button>
          <Button
            variant={subTab === 'smart' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('smart');
            }}
          >
            Smart-Playlists ({String(smartPlaylists.length)})
          </Button>
          <Button
            variant={subTab === 'mix' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('mix');
            }}
          >
            Mix-Builder
          </Button>
          <Button
            variant={subTab === 'ai' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('ai');
            }}
          >
            KI-Playlist (Lokales LLM)
          </Button>
        </div>
      </div>

      {subTab === 'ai' ? (
        <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
          <form
            onSubmit={handleGenerateAiPlaylist}
            className="sn-surface space-y-4 p-5"
            noValidate
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                  OpenAI-kompatibles lokales LLM (Ollama)
                </p>
                <h3 className="text-base font-bold">
                  Playlist-Assistent in natürlicher Sprache
                </h3>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                  aiStatusQuery.data?.enabled
                    ? 'border-[var(--sn-accent)] text-[var(--sn-accent)]'
                    : 'sn-text-muted border-[var(--sn-border-subtle)]'
                }`}
              >
                {aiStatusQuery.data?.enabled
                  ? `Aktiv · ${aiStatusQuery.data.model}`
                  : 'Standardmäßig aus'}
              </span>
            </div>

            <p className="sn-text-secondary text-xs">
              Übersetzt deine Beschreibung in einen geprüften
              Smart-Playlist-Regelbaum oder eine gewichtete Abfrage über deine
              eigene Mediathek. Dateipfade, fremde Nutzerdaten und freies SQL
              werden niemals weitergegeben.
            </p>

            {!aiStatusQuery.data?.enabled ? (
              <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3.5 text-xs">
                <p className="font-semibold">
                  Lokale KI-Playlists sind aktuell deaktiviert (standardmäßig
                  aus).
                </p>
                <p className="sn-text-secondary mt-1">
                  Ein Administrator kann <code>ai.enabled</code> und den lokalen
                  Ollama- bzw. OpenAI-kompatiblen Endpunkt unter{' '}
                  <strong>Admin Studio → Server-Einstellungen</strong>{' '}
                  aktivieren.
                </p>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <p className="sn-text-muted text-[11px] font-semibold uppercase">
                Schnell-Prompts
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Ruhiger Ambient & modernes Klavier unter 105 BPM',
                  'Treibende Elektronik ab 120 BPM ab 2020',
                  'Akustisches Klavier in C-Dur mit ruhiger Energie',
                ].map((sample) => (
                  <Button
                    key={sample}
                    variant="secondary"
                    onClick={() => {
                      setAiPrompt(sample);
                    }}
                  >
                    {sample}
                  </Button>
                ))}
              </div>
            </div>

            <Input
              label="Playlist-Beschreibung"
              placeholder="Stimmung, Tempo, Genre, Ära oder Tonart beschreiben…"
              value={aiPrompt}
              onChange={(e) => {
                setAiPrompt(e.target.value);
              }}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Ergebnis speichern als
                </span>
                <select
                  aria-label="Speichermodus für KI-Playlist"
                  value={aiSaveAs}
                  onChange={(e) => {
                    setAiSaveAs(e.target.value as AiPlaylistSaveMode);
                  }}
                  className="sn-input w-full text-xs"
                >
                  <option value="none">Nur Vorschau (nicht speichern)</option>
                  <option value="smart_playlist">
                    Als dynamische Smart-Playlist speichern
                  </option>
                  <option value="playlist">
                    Als Standard-Playlist speichern
                  </option>
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Max. Titel (Limit)
                </span>
                <input
                  type="number"
                  aria-label="Maximale Titelanzahl für KI-Playlist"
                  min={1}
                  max={100}
                  value={aiLimit}
                  onChange={(e) => {
                    setAiLimit(
                      Math.max(1, Math.min(100, Number(e.target.value) || 25)),
                    );
                  }}
                  className="sn-input w-full text-xs"
                />
              </label>
            </div>

            {aiSaveAs !== 'none' ? (
              <label className="flex cursor-pointer items-center gap-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={aiIsPublic}
                  onChange={(e) => {
                    setAiIsPublic(e.target.checked);
                  }}
                  className="h-4 w-4 accent-[var(--sn-accent)]"
                />
                <span>
                  Gespeicherte Playlist öffentlich für Server-Nutzer freigeben
                </span>
              </label>
            ) : null}

            {aiError ? (
              <p
                role="alert"
                className="sn-text-danger rounded-md border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
              >
                {aiError}
              </p>
            ) : null}

            <Button type="submit" variant="primary" disabled={isGeneratingAi}>
              {isGeneratingAi
                ? 'Wird mit lokalem LLM übersetzt…'
                : 'Mit lokalem LLM erstellen'}
            </Button>
          </form>

          <div className="space-y-4">
            {!aiResult ? (
              <div className="sn-surface p-8 text-center">
                <p className="sn-text-secondary text-sm">
                  Gib eine Beschreibung ein und klicke auf „Mit lokalem LLM
                  erstellen“, um die geprüften Regeln sowie die passenden Titel
                  anzusehen.
                </p>
              </div>
            ) : (
              <div className="sn-surface space-y-4 p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                        {aiResult.translation.strategy.kind === 'smart_rules'
                          ? 'Geprüfte Smart-Playlist-Regeln'
                          : 'Geprüfte gewichtete Katalog-Abfrage'}
                      </span>
                      {aiResult.promptInjectionFiltered ? (
                        <span className="rounded border border-[var(--sn-border-strong)] px-2 py-0.5 text-[10px] font-semibold uppercase">
                          Prompt-Injection gefiltert
                        </span>
                      ) : null}
                    </div>
                    <h3 className="mt-1 text-xl font-bold">
                      {aiResult.translation.name}
                    </h3>
                    <p className="sn-text-secondary mt-1 text-xs">
                      {aiResult.translation.explanation}
                    </p>
                  </div>

                  {aiResult.tracks.length > 0 ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        player.playTrackList(aiResult.tracks, 0, metaByTrackId);
                      }}
                    >
                      KI-Mix abspielen ({String(aiResult.tracks.length)})
                    </Button>
                  ) : null}
                </div>

                <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3 text-xs">
                  <p className="sn-text-muted mb-1 text-[10px] font-semibold uppercase">
                    Strukturierter Abfrage-Vertrag (kein freies SQL)
                  </p>
                  <pre className="sn-tabular overflow-x-auto text-[11px]">
                    {JSON.stringify(aiResult.translation.strategy, null, 2)}
                  </pre>
                </div>

                {aiResult.tracks.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    Keine Titel entsprachen den übersetzten Kriterien.
                  </p>
                ) : (
                  <List ariaLabel="KI-generierte Playlist-Titel">
                    {aiResult.tracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        index={idx + 1}
                        title={track.title}
                        artist={
                          metaByTrackId[track.id]?.artistCredit ??
                          'Sonora Künstler'
                        }
                        album={
                          metaByTrackId[track.id]?.albumTitle ?? 'Master Audio'
                        }
                        coverSrc={
                          track.coverArtPath
                            ? sonoraApi.getCoverUrl(track.id, '128')
                            : null
                        }
                        durationSeconds={Math.max(
                          1,
                          Math.round(track.durationMs / 1000),
                        )}
                        codecBadge={track.codec.toUpperCase()}
                        sampleRateHz={track.sampleRateHz}
                        bitsPerSample={track.bitsPerSample}
                        isFavorite={favoriteTrackIds.has(track.id)}
                        isPlaying={player.currentItem?.track.id === track.id}
                        onPlay={() => {
                          player.playTrackList(
                            aiResult.tracks,
                            idx,
                            metaByTrackId,
                          );
                        }}
                        onToggleFavorite={() => {
                          onToggleFavoriteTrack(track.id);
                        }}
                      />
                    ))}
                  </List>
                )}
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'smart' ? (
        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          {/* Links: Regel-Baukasten + Speichern */}
          <div className="space-y-6">
            <form
              onSubmit={handleCreateSmartPlaylist}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                    Parametrisierte SQL-Regel-Engine
                  </p>
                  <h3 className="text-lg font-bold">
                    Regelbasierte Smart-Playlist erstellen
                  </h3>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setSmartConditions((prev) => [
                      ...prev,
                      createDefaultCondition('bpm'),
                    ]);
                  }}
                >
                  + Regel hinzufügen
                </Button>
              </div>

              {/* Schnellvorlagen */}
              <div className="space-y-1.5">
                <p className="sn-text-muted text-xs font-semibold uppercase">
                  Schnellvorlagen
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSmartName('Electronic & Ambient-Titel');
                      setSmartMatch('any');
                      setSmartConditions([
                        {
                          field: 'genre',
                          operator: 'contains',
                          value: 'Electronic',
                        },
                        {
                          field: 'genre',
                          operator: 'contains',
                          value: 'Ambient',
                        },
                      ]);
                      setSmartSortBy('bpm_desc');
                    }}
                  >
                    Electronic / Ambient
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSmartName('Schnelleres Tempo (≥ 110 BPM)');
                      setSmartMatch('all');
                      setSmartConditions([
                        { field: 'bpm', operator: 'gte', value: 110 },
                      ]);
                      setSmartSortBy('bpm_desc');
                    }}
                  >
                    Tempo &ge; 110 BPM
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSmartName('Top bewertet & Favoriten');
                      setSmartMatch('any');
                      setSmartConditions([
                        { field: 'rating', operator: 'gte', value: 4 },
                        { field: 'isFavorite', operator: 'eq', value: true },
                      ]);
                      setSmartSortBy('rating_desc');
                    }}
                  >
                    Bewertung &ge; 4★ oder Favorit
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSmartName('Frisch hinzugefügt (30 Tage)');
                      setSmartMatch('all');
                      setSmartConditions([
                        {
                          field: 'recentlyAddedDays',
                          operator: 'within_days',
                          value: 30,
                        },
                      ]);
                      setSmartSortBy('recently_added');
                    }}
                  >
                    Zuletzt hinzugefügt (30 Tage)
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="sn-text-secondary font-medium">
                    Verknüpfung
                  </span>
                  <select
                    aria-label="Regelverknüpfung"
                    value={smartMatch}
                    onChange={(e) => {
                      setSmartMatch(e.target.value === 'any' ? 'any' : 'all');
                    }}
                    className="sn-input w-full text-xs"
                  >
                    <option value="all">Alle Bedingungen erfüllen (UND)</option>
                    <option value="any">
                      Mindestens eine Bedingung (ODER)
                    </option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="sn-text-secondary font-medium">
                    Sortierung
                  </span>
                  <select
                    aria-label="Sortierung der Smart-Playlist"
                    value={smartSortBy}
                    onChange={(e) => {
                      setSmartSortBy(e.target.value as SmartPlaylistSortBy);
                    }}
                    className="sn-input w-full text-xs"
                  >
                    <option value="recently_added">
                      Zuletzt hinzugefügt (Neueste)
                    </option>
                    <option value="title_asc">Titel (A–Z)</option>
                    <option value="year_desc">
                      Erscheinungsjahr (Neueste)
                    </option>
                    <option value="rating_desc">
                      Bewertung (★ hoch–niedrig)
                    </option>
                    <option value="play_count_desc">
                      Wiedergaben (am häufigsten)
                    </option>
                    <option value="bpm_desc">Tempo (BPM absteigend)</option>
                    <option value="bpm_asc">Tempo (BPM aufsteigend)</option>
                    <option value="energy_desc">Energie (hoch–niedrig)</option>
                    <option value="danceability_desc">
                      Tanzbarkeit (hoch–niedrig)
                    </option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="sn-text-secondary font-medium">
                    Max. Titel (Limit)
                  </span>
                  <input
                    type="number"
                    aria-label="Maximale Titelanzahl der Smart-Playlist"
                    min={1}
                    max={200}
                    value={smartLimit}
                    onChange={(e) => {
                      setSmartLimit(Number(e.target.value) || 50);
                    }}
                    className="sn-input w-full text-xs"
                  />
                </label>
              </div>

              {/* Dynamische Bedingungen */}
              <div className="space-y-2.5">
                {smartConditions.map((cond, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--sn-border-subtle)] p-3"
                  >
                    <select
                      aria-label={`Bedingung ${String(idx + 1)} Feld`}
                      value={cond.field}
                      onChange={(e) => {
                        const nextField = e.target
                          .value as SmartPlaylistCondition['field'];
                        setSmartConditions((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? createDefaultCondition(nextField)
                              : item,
                          ),
                        );
                      }}
                      className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="genre">Genre</option>
                      <option value="year">Erscheinungsjahr</option>
                      <option value="rating">Bewertung (1–5★)</option>
                      <option value="playCount">Wiedergaben</option>
                      <option value="recentlyAddedDays">
                        Zuletzt hinzugefügt (Tage)
                      </option>
                      <option value="isFavorite">Favorit</option>
                      <option value="bpm">Tempo (BPM)</option>
                      <option value="musicalKey">Tonart</option>
                      <option value="musicalScale">Tongeschlecht</option>
                      <option value="loudnessLufs">Lautheit (LUFS)</option>
                      <option value="danceability">Tanzbarkeit (0–1)</option>
                      <option value="energy">Energie (0–1)</option>
                      <option value="valence">Stimmung / Valenz (0–1)</option>
                      <option value="acousticness">Akustik (0–1)</option>
                    </select>

                    {cond.field === 'genre' ? (
                      <>
                        <select
                          aria-label={`Bedingung ${String(idx + 1)} Operator`}
                          value={cond.operator}
                          onChange={(e) => {
                            const op = e.target.value as
                              'is' | 'is_not' | 'contains';
                            setSmartConditions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...cond, operator: op } : item,
                              ),
                            );
                          }}
                          className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2 py-1.5 text-xs"
                        >
                          <option value="contains">enthält</option>
                          <option value="is">ist</option>
                          <option value="is_not">ist nicht</option>
                        </select>
                        <input
                          type="text"
                          aria-label={`Bedingung ${String(idx + 1)} Genre-Wert`}
                          value={cond.value}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSmartConditions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...cond, value: val } : item,
                              ),
                            );
                          }}
                          className="min-w-[8rem] flex-1 rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs"
                        />
                      </>
                    ) : null}

                    {cond.field === 'recentlyAddedDays' ? (
                      <>
                        <span className="sn-text-secondary text-xs">
                          in den letzten
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          aria-label={`Bedingung ${String(idx + 1)} Tage`}
                          value={cond.value}
                          onChange={(e) => {
                            const val = Math.max(
                              1,
                              Number(e.target.value) || 1,
                            );
                            setSmartConditions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...cond, value: val } : item,
                              ),
                            );
                          }}
                          className="w-24 rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs"
                        />
                        <span className="sn-text-secondary text-xs">Tagen</span>
                      </>
                    ) : null}

                    {cond.field === 'isFavorite' ? (
                      <select
                        aria-label={`Bedingung ${String(idx + 1)} Favoritenstatus`}
                        value={cond.value ? 'true' : 'false'}
                        onChange={(e) => {
                          const val = e.target.value === 'true';
                          setSmartConditions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...cond, value: val } : item,
                            ),
                          );
                        }}
                        className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs"
                      >
                        <option value="true">ist Favorit (Ja)</option>
                        <option value="false">ist kein Favorit (Nein)</option>
                      </select>
                    ) : null}

                    {cond.field === 'musicalKey' ? (
                      <>
                        <select
                          aria-label={`Bedingung ${String(idx + 1)} Tonart-Operator`}
                          value={cond.operator}
                          onChange={(e) => {
                            const op =
                              e.target.value === 'is_not' ? 'is_not' : 'is';
                            setSmartConditions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...cond, operator: op } : item,
                              ),
                            );
                          }}
                          className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2 py-1.5 text-xs"
                        >
                          <option value="is">ist</option>
                          <option value="is_not">ist nicht</option>
                        </select>
                        <select
                          aria-label={`Bedingung ${String(idx + 1)} Tonart`}
                          value={cond.value}
                          onChange={(e) => {
                            const val = e.target
                              .value as (typeof MUSICAL_KEYS)[number];
                            setSmartConditions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...cond, value: val } : item,
                              ),
                            );
                          }}
                          className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs"
                        >
                          {MUSICAL_KEYS.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : null}

                    {cond.field === 'musicalScale' ? (
                      <select
                        aria-label={`Bedingung ${String(idx + 1)} Tongeschlecht`}
                        value={cond.value}
                        onChange={(e) => {
                          const val =
                            e.target.value === 'minor' ? 'minor' : 'major';
                          setSmartConditions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...cond, value: val } : item,
                            ),
                          );
                        }}
                        className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs"
                      >
                        <option value="major">Dur</option>
                        <option value="minor">Moll</option>
                      </select>
                    ) : null}

                    {cond.field === 'year' ||
                    cond.field === 'rating' ||
                    cond.field === 'playCount' ||
                    cond.field === 'bpm' ||
                    cond.field === 'loudnessLufs' ||
                    cond.field === 'danceability' ||
                    cond.field === 'energy' ||
                    cond.field === 'valence' ||
                    cond.field === 'acousticness' ? (
                      <>
                        <select
                          aria-label={`Bedingung ${String(idx + 1)} Vergleichsoperator`}
                          value={cond.operator}
                          onChange={(e) => {
                            const op = e.target.value as
                              'eq' | 'gte' | 'lte' | 'between';
                            setSmartConditions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? ({
                                      ...cond,
                                      operator: op,
                                      valueTo:
                                        op === 'between'
                                          ? cond.value + 10
                                          : undefined,
                                    } as SmartPlaylistCondition)
                                  : item,
                              ),
                            );
                          }}
                          className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2 py-1.5 text-xs"
                        >
                          <option value="gte">&gt;=</option>
                          <option value="lte">&lt;=</option>
                          {cond.field === 'year' ||
                          cond.field === 'rating' ||
                          cond.field === 'playCount' ? (
                            <option value="eq">=</option>
                          ) : null}
                          {cond.field !== 'rating' &&
                          cond.field !== 'playCount' ? (
                            <option value="between">zwischen</option>
                          ) : null}
                        </select>
                        <input
                          type="number"
                          step="any"
                          aria-label={`Bedingung ${String(idx + 1)} Zahlenwert`}
                          value={cond.value}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setSmartConditions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? ({
                                      ...cond,
                                      value: Number.isFinite(val) ? val : 0,
                                    } as SmartPlaylistCondition)
                                  : item,
                              ),
                            );
                          }}
                          className="w-24 rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs"
                        />
                        {cond.operator === 'between' ? (
                          <>
                            <span className="sn-text-muted text-xs">und</span>
                            <input
                              type="number"
                              step="any"
                              aria-label={`Bedingung ${String(idx + 1)} Maximalwert`}
                              value={cond.valueTo ?? cond.value}
                              onChange={(e) => {
                                const maxVal = Number(e.target.value);
                                setSmartConditions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? ({
                                          ...cond,
                                          valueTo: Number.isFinite(maxVal)
                                            ? maxVal
                                            : cond.value,
                                        } as SmartPlaylistCondition)
                                      : item,
                                  ),
                                );
                              }}
                              className="w-24 rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-1.5 text-xs"
                            />
                          </>
                        ) : null}
                      </>
                    ) : null}

                    {smartConditions.length > 1 ? (
                      <IconButton
                        ariaLabel={`Bedingung ${String(idx + 1)} entfernen`}
                        onClick={() => {
                          setSmartConditions((prev) =>
                            prev.filter((_, i) => i !== idx),
                          );
                        }}
                      >
                        <span aria-hidden="true">✕</span>
                      </IconButton>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Name der Smart-Playlist"
                  placeholder="Dynamischer Studio-Techno ≥ 120 BPM"
                  value={smartName}
                  onChange={(e) => {
                    setSmartName(e.target.value);
                  }}
                />
                <Input
                  label="Beschreibung (optional)"
                  placeholder="Aktualisiert sich automatisch über Audio-Merkmale & Tags"
                  value={smartDesc}
                  onChange={(e) => {
                    setSmartDesc(e.target.value);
                  }}
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={smartPublic}
                  onChange={(e) => {
                    setSmartPublic(e.target.checked);
                  }}
                  className="h-4 w-4 accent-[var(--sn-accent)]"
                />
                <span>
                  Smart-Playlist öffentlich für alle Server-Benutzer freigeben
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isPreviewingSmart}
                  onClick={() => {
                    void handlePreviewSmartRules();
                  }}
                >
                  {isPreviewingSmart
                    ? 'SQL-Regeln werden ausgewertet…'
                    : 'Regeltreffer prüfen'}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={isSavingSmart}
                >
                  {isSavingSmart ? 'Speichere…' : 'Smart-Playlist speichern'}
                </Button>
              </div>
            </form>

            {/* Gespeicherte Smart-Playlists */}
            <section className="space-y-3">
              <h3 className="text-base font-semibold">
                Gespeicherte Smart-Playlists ({String(smartPlaylists.length)})
              </h3>
              {smartPlaylists.length === 0 ? (
                <div className="sn-surface p-5 text-center">
                  <p className="sn-text-secondary text-sm">
                    Noch keine Smart-Playlists gespeichert. Wähle oben eine
                    Vorlage oder erstelle eigene Regeln.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {smartPlaylists.map((sp) => {
                    const isSelected = selectedSmartId === sp.id;
                    return (
                      <li
                        key={sp.id}
                        className={`sn-surface flex flex-wrap items-center justify-between gap-3 p-4 ${
                          isSelected ? 'border-[var(--sn-accent)]' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{sp.name}</p>
                          <p className="sn-text-secondary text-xs">
                            {String(sp.rules.conditions.length)}{' '}
                            {sp.rules.conditions.length === 1
                              ? 'Regel'
                              : 'Regeln'}{' '}
                            ({sp.rules.match === 'all' ? 'UND' : 'ODER'}) ·{' '}
                            {translateSmartSortLabel(sp.rules.sortBy)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant={isSelected ? 'primary' : 'secondary'}
                            onClick={() => {
                              setSelectedSmartId(sp.id);
                              setPreviewTracks(null);
                            }}
                          >
                            Öffnen &amp; auswerten
                          </Button>
                          {sp.ownerUserId === currentUserId ? (
                            <Button
                              variant="danger"
                              onClick={() => {
                                void handleDeleteSmartPlaylist(sp);
                              }}
                            >
                              Löschen
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Rechts: Live-Regelvorschau / gespeicherte Smart-Playlist */}
          <div className="space-y-5">
            {previewTracks !== null ? (
              <div className="sn-surface space-y-4 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      Live-Regelvorschau
                    </p>
                    <h3 className="text-xl font-bold">
                      {String(previewTracks.length)} passende Titel
                    </h3>
                  </div>
                  {previewTracks.length > 0 ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        player.playTrackList(previewTracks, 0, metaByTrackId);
                      }}
                    >
                      Vorschau abspielen ({String(previewTracks.length)})
                    </Button>
                  ) : null}
                </div>
                {previewTracks.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    Keine Titel erfüllen alle Bedingungen. Lockere die
                    Grenzwerte oder wechsle die Verknüpfung auf „ODER“.
                  </p>
                ) : (
                  <List ariaLabel="Smart-Playlist Vorschau-Titel">
                    {previewTracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        index={idx + 1}
                        title={track.title}
                        artist={
                          metaByTrackId[track.id]?.artistCredit ??
                          'Sonora Künstler'
                        }
                        album={metaByTrackId[track.id]?.albumTitle}
                        coverSrc={
                          track.coverArtPath
                            ? sonoraApi.getCoverUrl(track.id, '128')
                            : null
                        }
                        durationSeconds={Math.max(
                          1,
                          Math.round(track.durationMs / 1000),
                        )}
                        codecBadge={track.codec.toUpperCase()}
                        sampleRateHz={track.sampleRateHz}
                        bitsPerSample={track.bitsPerSample}
                        isPlaying={player.currentItem?.track.id === track.id}
                        isFavorite={favoriteTrackIds.has(track.id)}
                        onPlay={() => {
                          player.playTrackList(
                            previewTracks,
                            idx,
                            metaByTrackId,
                          );
                        }}
                        onToggleFavorite={() => {
                          onToggleFavoriteTrack(track.id);
                        }}
                      />
                    ))}
                  </List>
                )}
              </div>
            ) : activeSmartDetail ? (
              <div className="sn-surface space-y-4 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      Dynamische Smart-Playlist
                    </p>
                    <h3 className="text-xl font-bold">
                      {activeSmartDetail.smartPlaylist.name}
                    </h3>
                    {activeSmartDetail.smartPlaylist.description ? (
                      <p className="sn-text-secondary text-xs">
                        {activeSmartDetail.smartPlaylist.description}
                      </p>
                    ) : null}
                  </div>
                  {activeSmartDetail.tracks.length > 0 ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        player.playTrackList(
                          activeSmartDetail.tracks,
                          0,
                          metaByTrackId,
                        );
                      }}
                    >
                      Smart-Playlist abspielen (
                      {String(activeSmartDetail.tracks.length)})
                    </Button>
                  ) : null}
                </div>

                {activeSmartDetail.tracks.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    Derzeit erfüllen keine Titel die Regeln dieser
                    Smart-Playlist.
                  </p>
                ) : (
                  <List ariaLabel={activeSmartDetail.smartPlaylist.name}>
                    {activeSmartDetail.tracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        index={idx + 1}
                        title={track.title}
                        artist={
                          metaByTrackId[track.id]?.artistCredit ??
                          'Sonora Künstler'
                        }
                        album={metaByTrackId[track.id]?.albumTitle}
                        coverSrc={
                          track.coverArtPath
                            ? sonoraApi.getCoverUrl(track.id, '128')
                            : null
                        }
                        durationSeconds={Math.max(
                          1,
                          Math.round(track.durationMs / 1000),
                        )}
                        codecBadge={track.codec.toUpperCase()}
                        sampleRateHz={track.sampleRateHz}
                        bitsPerSample={track.bitsPerSample}
                        isPlaying={player.currentItem?.track.id === track.id}
                        isFavorite={favoriteTrackIds.has(track.id)}
                        onPlay={() => {
                          player.playTrackList(
                            activeSmartDetail.tracks,
                            idx,
                            metaByTrackId,
                          );
                        }}
                        onToggleFavorite={() => {
                          onToggleFavoriteTrack(track.id);
                        }}
                      />
                    ))}
                  </List>
                )}
              </div>
            ) : (
              <div className="sn-surface p-8 text-center">
                <p className="sn-text-secondary text-sm">
                  Klicke auf „Regeltreffer prüfen“, um deine Bedingungen live
                  auszuwerten, oder wähle links eine gespeicherte Smart-Playlist
                  aus.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'mix' ? (
        <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
          {/* Links: Künstler- & Alben-Auswahl für den Mix */}
          <div className="sn-surface space-y-5 p-5">
            <div>
              <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                Harmonische &amp; Audio-DNA Mix-Engine
              </p>
              <h3 className="text-lg font-bold">
                Künstler- &amp; Alben-Mix-Builder
              </h3>
              <p className="sn-text-secondary text-xs">
                Kombiniere mehrere Künstler und Alben, mische klanglich passende
                Entdeckungen hinzu und ordne Übergänge harmonisch nach Tonart
                oder Energie.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase">
                  Basis-Künstler ({String(selectedMixArtistIds.length)}{' '}
                  ausgewählt)
                </span>
                {allCatalogArtists.length > 0 ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSelectedMixArtistIds(
                        selectedMixArtistIds.length === allCatalogArtists.length
                          ? []
                          : allCatalogArtists.map((a) => a.id),
                      );
                    }}
                  >
                    {selectedMixArtistIds.length === allCatalogArtists.length
                      ? 'Auswahl aufheben'
                      : 'Alle Künstler wählen'}
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {allCatalogArtists.map((ar) => {
                  const active = selectedMixArtistIds.includes(ar.id);
                  return (
                    <Button
                      key={ar.id}
                      variant={active ? 'primary' : 'secondary'}
                      onClick={() => {
                        setSelectedMixArtistIds((prev) =>
                          prev.includes(ar.id)
                            ? prev.filter((id) => id !== ar.id)
                            : [...prev, ar.id],
                        );
                      }}
                    >
                      {active ? '✓ ' : '+ '}
                      {ar.name}
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase">
                  Basis-Alben ({String(selectedMixAlbumIds.length)} ausgewählt)
                </span>
                {allCatalogAlbums.length > 0 ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSelectedMixAlbumIds(
                        selectedMixAlbumIds.length === allCatalogAlbums.length
                          ? []
                          : allCatalogAlbums.map((a) => a.id),
                      );
                    }}
                  >
                    {selectedMixAlbumIds.length === allCatalogAlbums.length
                      ? 'Auswahl aufheben'
                      : 'Alle Alben wählen'}
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {allCatalogAlbums.map((al) => {
                  const active = selectedMixAlbumIds.includes(al.id);
                  return (
                    <Button
                      key={al.id}
                      variant={active ? 'primary' : 'secondary'}
                      onClick={() => {
                        setSelectedMixAlbumIds((prev) =>
                          prev.includes(al.id)
                            ? prev.filter((id) => id !== al.id)
                            : [...prev, al.id],
                        );
                      }}
                    >
                      {active ? '✓ ' : '+ '}
                      {al.title}
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Entdecker-Anteil (
                  {String(Math.round(mixDiscoveryRatio * 100))}
                  %)
                </span>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={mixDiscoveryRatio}
                  onChange={(e) => {
                    setMixDiscoveryRatio(Number(e.target.value));
                  }}
                  className="sn-slider w-full"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Reihenfolge
                </span>
                <select
                  aria-label="Mix-Reihenfolge"
                  value={mixOrderMode}
                  onChange={(e) => {
                    setMixOrderMode(e.target.value as MixOrderMode);
                  }}
                  className="sn-input w-full text-xs"
                >
                  <option value="harmonic_flow">
                    Harmonischer Flow (Tonart- &amp; BPM-Übergänge)
                  </option>
                  <option value="interleaved">
                    Abwechslungsreich nach Künstler
                  </option>
                  <option value="high_energy">
                    Hohe Energie zuerst (Energie + Tanzbarkeit)
                  </option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs">
                <span className="sn-text-secondary">Max. Titel:</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={mixLimit}
                  onChange={(e) => {
                    setMixLimit(
                      Math.max(1, Math.min(100, Number(e.target.value) || 25)),
                    );
                  }}
                  className="sn-input w-20 text-xs"
                />
              </label>

              <Button
                variant="primary"
                disabled={isBuildingMix}
                onClick={() => {
                  void handleBuildMix();
                }}
              >
                {isBuildingMix
                  ? 'Erstelle Studio-Mix…'
                  : 'Studio-Mix erstellen'}
              </Button>
            </div>
          </div>

          {/* Rechts: Generierte Mix-Warteschlange */}
          <div className="space-y-4">
            {!builtMixItems ? (
              <div className="sn-surface p-8 text-center">
                <p className="sn-text-secondary text-sm">
                  Wähle links einen oder mehrere Basis-Künstler bzw. Alben aus
                  und klicke auf „Studio-Mix erstellen“, um einen
                  maßgeschneiderten Mix zu erzeugen.
                </p>
              </div>
            ) : (
              <div className="sn-surface space-y-4 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      Generierte Mix-Warteschlange
                    </p>
                    <h3 className="text-xl font-bold">
                      {String(builtMixItems.length)} abgestimmte Titel
                    </h3>
                  </div>
                  {builtMixItems.length > 0 ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        const tracks = builtMixItems.map((it) => it.track);
                        player.playTrackList(tracks, 0, metaByTrackId);
                      }}
                    >
                      Mix abspielen ({String(builtMixItems.length)})
                    </Button>
                  ) : null}
                </div>

                <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                  {builtMixItems.map((item, idx) => (
                    <li
                      key={`${item.track.id}-${String(idx)}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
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
                          tint={resolveArtworkTintFromString(item.track.title)}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold">
                              {item.track.title}
                            </p>
                            <span className="sn-chip sn-chip--accent text-[10px] uppercase">
                              {item.source === 'seed' ? 'Basis' : 'Entdeckung'}
                            </span>
                          </div>
                          <p className="sn-text-secondary truncate text-xs">
                            {metaByTrackId[item.track.id]?.artistCredit ??
                              'Sonora Künstler'}{' '}
                            · {item.reason}
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          const tracks = builtMixItems.map((it) => it.track);
                          player.playTrackList(tracks, idx, metaByTrackId);
                        }}
                      >
                        Abspielen
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          {/* Linke Spalte: Erstellen + Playlists */}
          <div className="space-y-6">
            <form
              onSubmit={handleCreatePlaylist}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <h2 className="text-lg font-bold">Playlist erstellen</h2>
              <Input
                label="Playlist-Name"
                placeholder="z. B. Late Night Studio Cuts"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                }}
              />
              <Input
                label="Beschreibung (optional)"
                placeholder="Warme Synth- &amp; Klavier-Sessions"
                value={newDescription}
                onChange={(e) => {
                  setNewDescription(e.target.value);
                }}
              />
              <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={newIsPublic}
                  onChange={(e) => {
                    setNewIsPublic(e.target.checked);
                  }}
                  className="h-4 w-4 accent-[var(--sn-accent)]"
                />
                <span>
                  Öffentlich für alle Benutzer auf diesem Server freigeben
                </span>
              </label>
              <Button type="submit" variant="primary" disabled={isCreating}>
                {isCreating ? 'Erstelle…' : 'Playlist erstellen'}
              </Button>
            </form>

            <section className="space-y-3">
              <h3 className="text-base font-semibold">
                Verfügbare Playlists ({String(playlists.length)})
              </h3>
              {playlists.length === 0 ? (
                <div className="sn-surface p-5 text-center">
                  <p className="sn-text-secondary text-sm">
                    Noch keine Playlists erstellt.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {playlists.map((pl) => {
                    const isSelected = selectedPlaylistId === pl.id;
                    return (
                      <li
                        key={pl.id}
                        className={`sn-surface flex items-center justify-between gap-3 p-4 ${
                          isSelected ? 'border-[var(--sn-accent)]' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{pl.name}</p>
                          <p className="sn-text-secondary truncate text-xs">
                            {pl.isPublic ? 'Öffentlich' : 'Privat'}
                            {pl.description ? ` · ${pl.description}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant={isSelected ? 'primary' : 'secondary'}
                            onClick={() => {
                              setSelectedPlaylistId(pl.id);
                            }}
                          >
                            Öffnen
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Rechte Spalte: Ausgewählte Playlist im Detail */}
          <div className="space-y-5">
            {!selectedPlaylistId || !activeDetail ? (
              <div className="sn-surface p-8 text-center">
                <p className="sn-text-secondary text-sm">
                  Wähle links eine Playlist aus oder erstelle eine neue, um
                  Titel hinzuzufügen und neu zu sortieren.
                </p>
              </div>
            ) : (
              <div className="sn-surface space-y-5 p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      {activeDetail.playlist.isPublic
                        ? 'Öffentliche Playlist'
                        : 'Private Playlist'}
                    </p>
                    <h3 className="mt-1 text-2xl font-bold">
                      {activeDetail.playlist.name}
                    </h3>
                    {activeDetail.playlist.description ? (
                      <p className="sn-text-secondary mt-1 text-sm">
                        {activeDetail.playlist.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      disabled={activeDetail.entries.length === 0}
                      onClick={() => {
                        const tracks = activeDetail.entries.map((e) => e.track);
                        player.playTrackList(tracks, 0, metaByTrackId);
                      }}
                    >
                      Playlist abspielen ({String(activeDetail.entries.length)})
                    </Button>
                    {isOwner ? (
                      <>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            void handleToggleVisibility(activeDetail.playlist);
                          }}
                        >
                          {activeDetail.playlist.isPublic
                            ? 'Privat schalten'
                            : 'Öffentlich teilen'}
                        </Button>
                        <Button
                          variant="danger"
                          onClick={() => {
                            void handleDeletePlaylist(
                              activeDetail.playlist.id,
                              activeDetail.playlist.name,
                            );
                          }}
                        >
                          Löschen
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>

                {activeDetail.entries.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    Diese Playlist enthält noch keine Titel. Füge unten direkt
                    Titel aus deiner Mediathek hinzu.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                    {activeDetail.entries.map((item, idx) => {
                      const allEntryIds = activeDetail.entries.map(
                        (e) => e.entry.id,
                      );
                      const isFav = favoriteTrackIds.has(item.track.id);
                      return (
                        <li
                          key={item.entry.id}
                          className="flex items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              const tracks = activeDetail.entries.map(
                                (e) => e.track,
                              );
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
                              <p className="truncate text-sm font-medium">
                                {item.track.title}
                              </p>
                              <p className="sn-text-secondary truncate text-xs">
                                {metaByTrackId[item.track.id]?.artistCredit ??
                                  'Sonora Künstler'}{' '}
                                ·{' '}
                                {formatDurationSeconds(
                                  Math.round(item.track.durationMs / 1000),
                                )}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-1">
                            <IconButton
                              ariaLabel={
                                isFav
                                  ? `${item.track.title} aus Favoriten entfernen`
                                  : `${item.track.title} favorisieren`
                              }
                              active={isFav}
                              onClick={() => {
                                onToggleFavoriteTrack(item.track.id);
                              }}
                            >
                              <span aria-hidden="true">
                                {isFav ? '★' : '☆'}
                              </span>
                            </IconButton>
                            {isOwner ? (
                              <>
                                <IconButton
                                  ariaLabel={`${item.track.title} nach oben schieben`}
                                  disabled={idx === 0}
                                  onClick={() => {
                                    void handleMoveEntry(
                                      activeDetail.playlist.id,
                                      allEntryIds,
                                      idx,
                                      idx - 1,
                                    );
                                  }}
                                >
                                  <span aria-hidden="true">↑</span>
                                </IconButton>
                                <IconButton
                                  ariaLabel={`${item.track.title} nach unten schieben`}
                                  disabled={
                                    idx === activeDetail.entries.length - 1
                                  }
                                  onClick={() => {
                                    void handleMoveEntry(
                                      activeDetail.playlist.id,
                                      allEntryIds,
                                      idx,
                                      idx + 1,
                                    );
                                  }}
                                >
                                  <span aria-hidden="true">↓</span>
                                </IconButton>
                                <IconButton
                                  ariaLabel={`${item.track.title} aus Playlist entfernen`}
                                  onClick={() => {
                                    void handleRemoveEntry(
                                      activeDetail.playlist.id,
                                      item.entry.id,
                                    );
                                  }}
                                >
                                  <span aria-hidden="true">✕</span>
                                </IconButton>
                              </>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {isOwner && allCatalogTracks.length > 0 ? (
                  <div className="sn-hairline-t space-y-2.5 pt-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider">
                      Schnell aus Mediathek hinzufügen
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {allCatalogTracks.slice(0, 8).map((track) => (
                        <Button
                          key={track.id}
                          variant="secondary"
                          onClick={() => {
                            void handleAddTrack(
                              activeDetail.playlist.id,
                              track.id,
                            );
                          }}
                        >
                          + {track.title}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function FavoritesView({
  libraryId,
  tracks,
  albums,
  artists,
  onToggleFavorite,
  onSelectAlbum,
  onSelectArtist,
}: {
  libraryId?: string | undefined;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  onToggleFavorite: (entityType: FavoriteEntityType, entityId: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectArtist: (artistId: string) => void;
}) {
  const player = usePlayer();
  const { metaByTrackId } = useCatalogLookup(libraryId);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Gespeicherte Favoriten</h2>
          <p className="sn-text-secondary text-xs">
            Synchronisiert mit OpenSubsonic (Favoriten &amp; Sterne)
          </p>
        </div>
        {tracks.length > 0 ? (
          <Button
            variant="primary"
            onClick={() => {
              player.playTrackList(tracks, 0, metaByTrackId);
            }}
          >
            Favorisierte Titel abspielen ({String(tracks.length)})
          </Button>
        ) : null}
      </div>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Favorisierte Titel ({String(tracks.length)})
        </h3>
        {tracks.length === 0 ? (
          <p className="sn-text-secondary text-sm">
            Noch keine Titel favorisiert. Klicke auf ♥ bei einem beliebigen
            Titel oder im Player, um ihn hier zu speichern.
          </p>
        ) : (
          <List ariaLabel="Favorisierte Titel">
            {tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                index={idx + 1}
                title={track.title}
                artist={
                  metaByTrackId[track.id]?.artistCredit ?? 'Sonora Künstler'
                }
                album={metaByTrackId[track.id]?.albumTitle}
                coverSrc={
                  track.coverArtPath
                    ? sonoraApi.getCoverUrl(track.id, '128')
                    : null
                }
                durationSeconds={Math.max(
                  1,
                  Math.round(track.durationMs / 1000),
                )}
                codecBadge={track.codec.toUpperCase()}
                sampleRateHz={track.sampleRateHz}
                bitsPerSample={track.bitsPerSample}
                isPlaying={player.currentItem?.track.id === track.id}
                isFavorite={true}
                onPlay={() => {
                  player.playTrackList(tracks, idx, metaByTrackId);
                }}
                onToggleFavorite={() => {
                  onToggleFavorite('track', track.id);
                }}
              />
            ))}
          </List>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Favorisierte Alben ({String(albums.length)})
        </h3>
        {albums.length === 0 ? (
          <p className="sn-text-secondary text-sm">
            Noch keine Alben favorisiert.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {albums.map((al) => (
              <div
                key={al.id}
                className="sn-surface flex items-center justify-between gap-3 p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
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
                  <span className="truncate font-semibold">{al.title}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onSelectAlbum(al.id);
                    }}
                  >
                    Öffnen
                  </Button>
                  <IconButton
                    ariaLabel={`${al.title} aus Favoriten entfernen`}
                    active={true}
                    onClick={() => {
                      onToggleFavorite('album', al.id);
                    }}
                  >
                    <span aria-hidden="true">★</span>
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Favorisierte Künstler ({String(artists.length)})
        </h3>
        {artists.length === 0 ? (
          <p className="sn-text-secondary text-sm">
            Noch keine Künstler favorisiert.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {artists.map((ar) => (
              <div
                key={ar.id}
                className="sn-surface flex items-center justify-between gap-3 p-4"
              >
                <span className="truncate font-semibold">{ar.name}</span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onSelectArtist(ar.id);
                    }}
                  >
                    Öffnen
                  </Button>
                  <IconButton
                    ariaLabel={`${ar.name} aus Favoriten entfernen`}
                    active={true}
                    onClick={() => {
                      onToggleFavorite('artist', ar.id);
                    }}
                  >
                    <span aria-hidden="true">★</span>
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

type HistorySubTab = 'stats' | 'scrobbling' | 'history';

function formatListeningDurationHuman(totalMs: number): string {
  const totalSec = Math.max(0, Math.round(totalMs / 1000));
  if (totalSec < 60) {
    return `${String(totalSec)} Sek.`;
  }
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${String(hours)} Std. ${String(minutes)} Min.`;
  }
  return `${String(minutes)} Min. ${String(seconds)} Sek.`;
}

function translateScrobbleStatus(status: string): string {
  switch (status) {
    case 'sent':
      return 'Gesendet';
    case 'failed':
      return 'Fehlgeschlagen';
    case 'pending':
      return 'Ausstehend';
    default:
      return status;
  }
}

export function PlayHistoryView({
  libraryId,
  favoriteTrackIds,
  onToggleFavoriteTrack,
}: {
  libraryId?: string | undefined;
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
}) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const { metaByTrackId, tracks } = useCatalogLookup(libraryId);

  const [subTab, setSubTab] = useState<HistorySubTab>('stats');
  const [statsRange, setStatsRange] = useState<StatsRange>('30d');
  const currentYear = new Date().getUTCFullYear();
  const [reviewYear, setReviewYear] = useState<number>(currentYear);

  const historyQuery = useQuery({
    queryKey: ['history'],
    queryFn: () => sonoraApi.listHistory(50),
  });

  const statsQuery = useQuery({
    queryKey: ['stats', statsRange, reviewYear],
    queryFn: () =>
      sonoraApi.getListeningStats({
        range: statsRange,
        year: reviewYear,
      }),
  });

  const scrobbleQuery = useQuery({
    queryKey: ['scrobbling', 'status'],
    queryFn: () => sonoraApi.getScrobbleStatus(),
  });

  const [lbEnabled, setLbEnabled] = useState(false);
  const [lbToken, setLbToken] = useState('');
  const [lbBaseUrl, setLbBaseUrl] = useState('https://api.listenbrainz.org');
  const [isSavingScrobble, setIsSavingScrobble] = useState(false);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);

  useEffect(() => {
    if (scrobbleQuery.data) {
      setLbEnabled(scrobbleQuery.data.settings.listenbrainzEnabled);
      if (scrobbleQuery.data.settings.listenbrainzBaseUrl) {
        setLbBaseUrl(scrobbleQuery.data.settings.listenbrainzBaseUrl);
      }
    }
  }, [scrobbleQuery.data]);

  async function handleSaveScrobbleSettings(e: FormEvent) {
    e.preventDefault();
    setIsSavingScrobble(true);
    try {
      await sonoraApi.updateScrobbleSettings({
        listenbrainzEnabled: lbEnabled,
        ...(lbToken.trim().length > 0
          ? { listenbrainzToken: lbToken.trim() }
          : {}),
        ...(lbBaseUrl.trim().length > 0
          ? { listenbrainzBaseUrl: lbBaseUrl.trim() }
          : {}),
      });
      setLbToken('');
      await queryClient.invalidateQueries({
        queryKey: ['scrobbling', 'status'],
      });
      pushToast('ListenBrainz-Einstellungen gespeichert', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'ListenBrainz-Einstellungen konnten nicht gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingScrobble(false);
    }
  }

  async function handleClearListenBrainzToken() {
    setIsSavingScrobble(true);
    try {
      await sonoraApi.updateScrobbleSettings({
        listenbrainzEnabled: false,
        listenbrainzToken: null,
      });
      setLbEnabled(false);
      setLbToken('');
      await queryClient.invalidateQueries({
        queryKey: ['scrobbling', 'status'],
      });
      pushToast('ListenBrainz-Token entfernt', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Token konnte nicht entfernt werden',
        'danger',
      );
    } finally {
      setIsSavingScrobble(false);
    }
  }

  async function handleFlushScrobbleQueue() {
    setIsFlushingQueue(true);
    try {
      const res = await sonoraApi.flushScrobbleQueue();
      await queryClient.invalidateQueries({
        queryKey: ['scrobbling', 'status'],
      });
      pushToast(
        `Warteschlange gesendet: ${String(res.sent)} erfolgreich · ${String(res.failed)} fehlgeschlagen`,
        res.failed > 0 ? 'info' : 'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Scrobble-Warteschlange konnte nicht gesendet werden',
        'danger',
      );
    } finally {
      setIsFlushingQueue(false);
    }
  }

  const items = historyQuery.data?.items ?? [];
  const stats = statsQuery.data;
  const scrobbleStatus = scrobbleQuery.data;

  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const rangeLabelMap: Record<StatsRange, string> = {
    '7d': '7 Tage',
    '30d': '30 Tage',
    '90d': '90 Tage',
    '365d': '365 Tage',
    all: 'Gesamtzeit',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">
            Hörstatistiken, Jahresrückblick &amp; Scrobbling
          </h2>
          <p className="sn-text-secondary text-xs">
            Persönliche Hörauswertung, Jahresarchiv, ListenBrainz-Scrobbling und
            Wiedergabeverlauf
          </p>
        </div>
        <Tabs
          ariaLabel="Hörverlauf und Statistiken"
          activeId={subTab}
          onChange={(id) => {
            setSubTab(id as HistorySubTab);
          }}
          items={[
            { id: 'stats', label: 'Statistiken & Rückblick' },
            {
              id: 'scrobbling',
              label: 'ListenBrainz',
              badge:
                scrobbleStatus && scrobbleStatus.counts.pending > 0
                  ? String(scrobbleStatus.counts.pending)
                  : undefined,
            },
            {
              id: 'history',
              label: 'Hörverlauf',
              badge: items.length > 0 ? String(items.length) : undefined,
            },
          ]}
        />
      </div>

      {subTab === 'stats' ? (
        <div className="space-y-6">
          {/* Range Selector & Refresh */}
          <div className="sn-surface flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="sn-text-secondary mr-2 text-xs font-semibold">
                Zeitraum:
              </span>
              {(
                [
                  { id: '7d', label: '7 Tage' },
                  { id: '30d', label: '30 Tage' },
                  { id: '90d', label: '90 Tage' },
                  { id: '365d', label: '365 Tage' },
                  { id: 'all', label: 'Gesamtzeit' },
                ] as const
              ).map((r) => (
                <Button
                  key={r.id}
                  variant={statsRange === r.id ? 'primary' : 'secondary'}
                  onClick={() => {
                    setStatsRange(r.id);
                  }}
                >
                  {r.label}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  void statsQuery.refetch();
                  void historyQuery.refetch();
                }}
              >
                Aktualisieren
              </Button>
            </div>
          </div>

          {/* Primary Listening KPIs */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sn-surface p-4">
              <p className="sn-text-secondary text-xs">Gesamte Hörzeit</p>
              <p className="sn-tabular mt-1 text-2xl font-bold">
                {formatListeningDurationHuman(
                  stats?.overview.totalListenMs ?? 0,
                )}
              </p>
              <p className="sn-text-muted mt-1 text-xs">
                Aus deinem Hörverlauf berechnet
              </p>
            </div>

            <div className="sn-surface p-4">
              <p className="sn-text-secondary text-xs">Wiedergaben gesamt</p>
              <p className="sn-tabular mt-1 text-2xl font-bold">
                {String(stats?.overview.totalPlays ?? 0)}
              </p>
              <p className="sn-text-muted mt-1 text-xs">
                Zeitraum: {rangeLabelMap[statsRange]}
              </p>
            </div>

            <div className="sn-surface p-4">
              <p className="sn-text-secondary text-xs">Verschiedene Titel</p>
              <p className="sn-tabular mt-1 text-2xl font-bold">
                {String(stats?.overview.uniqueTracks ?? 0)}
              </p>
              <p className="sn-text-muted mt-1 text-xs">
                Unterschiedliche Aufnahmen
              </p>
            </div>

            <div className="sn-surface p-4">
              <p className="sn-text-secondary text-xs">Verschiedene Künstler</p>
              <p className="sn-tabular mt-1 text-2xl font-bold">
                {String(stats?.overview.uniqueArtists ?? 0)}
              </p>
              <p className="sn-text-muted mt-1 text-xs">
                Haupt- &amp; Gastkünstler
              </p>
            </div>
          </div>

          {/* Year in Review Showcase Card */}
          <section
            className="sn-surface space-y-4 p-5"
            aria-label="Jahresrückblick"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="sn-text-accent text-xs font-semibold uppercase tracking-wider">
                  Jahresarchiv
                </p>
                <h3 className="text-lg font-bold">
                  Jahresrückblick{' '}
                  {String(stats?.yearInReview.year ?? reviewYear)}
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                {[currentYear, currentYear - 1, currentYear - 2].map((yr) => (
                  <Button
                    key={yr}
                    variant={reviewYear === yr ? 'primary' : 'secondary'}
                    onClick={() => {
                      setReviewYear(yr);
                    }}
                  >
                    {String(yr)}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                <p className="sn-text-secondary text-xs">
                  Top-Künstler des Jahres
                </p>
                <p className="mt-1 truncate text-base font-bold">
                  {stats?.yearInReview.topArtist?.artist.name ??
                    'Noch keine Wiedergaben'}
                </p>
                <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                  {stats?.yearInReview.topArtist
                    ? `${String(stats.yearInReview.topArtist.playCount)} Wiedergaben · ${formatListeningDurationHuman(stats.yearInReview.topArtist.totalListenMs)}`
                    : 'Spiele Musik ab, um Daten zu sammeln'}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                <p className="sn-text-secondary text-xs">
                  Top-Titel des Jahres
                </p>
                <p className="mt-1 truncate text-base font-bold">
                  {stats?.yearInReview.topTrack?.track.title ??
                    'Noch keine Wiedergaben'}
                </p>
                <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                  {stats?.yearInReview.topTrack
                    ? `${stats.yearInReview.topTrack.artistName} · ${String(stats.yearInReview.topTrack.playCount)} Wiedergaben`
                    : 'Spiele Musik ab, um Daten zu sammeln'}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                <p className="sn-text-secondary text-xs">Hörzeit im Jahr</p>
                <p className="sn-tabular mt-1 text-base font-bold">
                  {formatListeningDurationHuman(
                    stats?.yearInReview.totalListenMs ?? 0,
                  )}
                </p>
                <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                  {String(stats?.yearInReview.totalPlays ?? 0)} Wiedergaben ·{' '}
                  {String(stats?.yearInReview.activeDays ?? 0)} aktive Tage
                </p>
              </div>

              <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5">
                <p className="sn-text-secondary text-xs">
                  Top-Genre &amp; Spitzenmonat
                </p>
                <p className="mt-1 truncate text-base font-bold">
                  {stats?.yearInReview.topGenre ?? 'Gemischte Genres'}
                </p>
                <p className="sn-text-muted sn-tabular mt-0.5 text-xs">
                  Stärkster Monat: {stats?.yearInReview.peakMonth ?? '—'}
                </p>
              </div>
            </div>
          </section>

          {/* Top Artists & Top Tracks */}
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="sn-surface space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Top-Künstler</h3>
                <span className="sn-text-secondary text-xs">
                  Nach Hörzeit &amp; Wiedergaben
                </span>
              </div>

              {!stats || stats.topArtists.length === 0 ? (
                <p className="sn-text-secondary py-4 text-sm">
                  Noch keine Künstler-Wiedergaben in diesem Zeitraum.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--sn-border-subtle)]">
                  {stats.topArtists.map((artist, idx) => (
                    <li
                      key={artist.artist.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="sn-tabular sn-text-muted w-6 text-xs font-semibold">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {artist.artist.name}
                          </p>
                          <p className="sn-text-secondary sn-tabular text-xs">
                            {String(artist.playCount)} Wiedergaben ·{' '}
                            {formatListeningDurationHuman(artist.totalListenMs)}
                          </p>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="sn-surface space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Top-Titel</h3>
                <span className="sn-text-secondary text-xs">
                  Meistgespielte Aufnahmen
                </span>
              </div>

              {!stats || stats.topTracks.length === 0 ? (
                <p className="sn-text-secondary py-4 text-sm">
                  Noch keine Titel-Wiedergaben in diesem Zeitraum.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--sn-border-subtle)]">
                  {stats.topTracks.map((tr, idx) => {
                    const catalogTrack = trackById.get(tr.track.id) ?? tr.track;
                    return (
                      <li
                        key={tr.track.id}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="sn-tabular sn-text-muted w-6 text-xs font-semibold">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {tr.track.title}
                            </p>
                            <p className="sn-text-secondary sn-tabular truncate text-xs">
                              {tr.artistName} · {String(tr.playCount)}{' '}
                              Wiedergaben ·{' '}
                              {formatListeningDurationHuman(tr.totalListenMs)}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            player.playTrack(
                              catalogTrack,
                              metaByTrackId[catalogTrack.id],
                            );
                          }}
                        >
                          Abspielen
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Top Genres & 24-Hour Activity */}
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="sn-surface space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Top-Genres</h3>
                <span className="sn-text-secondary text-xs">
                  Verteilung nach Genre-Tags
                </span>
              </div>
              {!stats || stats.topGenres.length === 0 ? (
                <p className="sn-text-secondary py-4 text-sm">
                  Spiele Titel mit Genre-Tags ab, um deine Verteilung zu sehen.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {stats.topGenres.map((g) => (
                    <li
                      key={g.genreName}
                      className="flex items-center justify-between text-sm"
                    >
                      <span className="font-medium">{g.genreName}</span>
                      <span className="sn-text-secondary sn-tabular text-xs">
                        {String(g.playCount)} Wiedergaben ·{' '}
                        {formatListeningDurationHuman(g.totalListenMs)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="sn-surface space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">
                  24-Stunden-Hörrhythmus (UTC)
                </h3>
                <span className="sn-text-secondary text-xs">
                  Wiedergaben nach Uhrzeit
                </span>
              </div>
              <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
                {(stats?.hourOfDayDistribution ?? []).map((bucket) => (
                  <div
                    key={bucket.hour}
                    className="rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-2 text-center"
                  >
                    <p className="sn-text-muted sn-tabular text-[11px]">
                      {String(bucket.hour).padStart(2, '0')}:00
                    </p>
                    <p className="sn-tabular mt-0.5 text-xs font-semibold">
                      {String(bucket.playCount)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : subTab === 'scrobbling' ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sn-surface p-4">
              <p className="sn-text-secondary text-xs">ListenBrainz-Status</p>
              <p className="mt-1 text-lg font-bold">
                {scrobbleStatus?.settings.listenbrainzEnabled
                  ? 'Aktiv'
                  : 'Deaktiviert'}
              </p>
              <p className="sn-text-muted mt-1 text-xs">
                {scrobbleStatus?.settings.hasToken
                  ? 'Benutzer-Token hinterlegt'
                  : 'Kein Benutzer-Token gespeichert'}
              </p>
            </div>

            <div className="sn-surface p-4">
              <p className="sn-text-secondary text-xs">
                Ausstehende Warteschlange
              </p>
              <p className="sn-tabular mt-1 text-lg font-bold">
                {String(scrobbleStatus?.counts.pending ?? 0)}
              </p>
              <p className="sn-text-muted mt-1 text-xs">
                Automatischer Backoff &amp; Rate-Limit-Schutz
              </p>
            </div>

            <div className="sn-surface p-4">
              <p className="sn-text-secondary text-xs">
                Übertragen / Fehlgeschlagen
              </p>
              <p className="sn-tabular mt-1 text-lg font-bold">
                {String(scrobbleStatus?.counts.sent ?? 0)} gesendet ·{' '}
                {String(scrobbleStatus?.counts.failed ?? 0)} fehlgeschlagen
              </p>
              <p className="sn-text-muted mt-1 text-xs">
                Pro Benutzer isoliertes Scrobble-Protokoll
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              void handleSaveScrobbleSettings(e);
            }}
            className="sn-surface space-y-4 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">
                  ListenBrainz-Scrobbling konfigurieren
                </h3>
                <p className="sn-text-secondary text-xs">
                  Sendet „Läuft gerade“ und abgeschlossene Titel automatisch an
                  ListenBrainz
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={lbEnabled}
                  onChange={(e) => {
                    setLbEnabled(e.target.checked);
                  }}
                />
                <span>ListenBrainz-Scrobbling aktivieren</span>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label={
                  scrobbleStatus?.settings.hasToken
                    ? 'ListenBrainz Benutzer-Token (leer lassen zum Beibehalten)'
                    : 'ListenBrainz Benutzer-Token'
                }
                type="password"
                value={lbToken}
                onChange={(e) => {
                  setLbToken(e.target.value);
                }}
                placeholder={
                  scrobbleStatus?.settings.hasToken
                    ? '••••••••••••••••••••••••'
                    : 'ListenBrainz-Token einfügen'
                }
              />

              <Input
                label="ListenBrainz API Base URL"
                value={lbBaseUrl}
                onChange={(e) => {
                  setLbBaseUrl(e.target.value);
                }}
                placeholder="https://api.listenbrainz.org"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={isSavingScrobble}
                >
                  {isSavingScrobble ? 'Speichere…' : 'Einstellungen speichern'}
                </Button>
                {scrobbleStatus?.settings.hasToken ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isSavingScrobble}
                    onClick={() => {
                      void handleClearListenBrainzToken();
                    }}
                  >
                    Token entfernen
                  </Button>
                ) : null}
              </div>

              <Button
                type="button"
                variant="secondary"
                disabled={isFlushingQueue}
                onClick={() => {
                  void handleFlushScrobbleQueue();
                }}
              >
                {isFlushingQueue
                  ? 'Sende Warteschlange…'
                  : 'Warteschlange jetzt senden'}
              </Button>
            </div>
          </form>

          <section className="sn-surface space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                Letzte Scrobble-Einträge
              </h3>
              <Button
                variant="ghost"
                onClick={() => {
                  void scrobbleQuery.refetch();
                }}
              >
                Aktualisieren
              </Button>
            </div>

            {!scrobbleStatus || scrobbleStatus.recentQueue.length === 0 ? (
              <p className="sn-text-secondary py-3 text-sm">
                Noch keine ListenBrainz-Scrobbles in der Warteschlange.
                Aktiviere ListenBrainz oben und spiele Musik ab.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--sn-border-subtle)]">
                {scrobbleStatus.recentQueue.map((qItem) => {
                  const tr = trackById.get(qItem.trackId);
                  return (
                    <li
                      key={qItem.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">
                          {qItem.trackTitle || tr?.title || qItem.trackId}
                        </p>
                        <p className="sn-text-secondary sn-tabular text-xs">
                          {qItem.artistName} · Gespielt am{' '}
                          {new Date(qItem.listenedAtSec * 1000).toLocaleString(
                            'de-DE',
                          )}{' '}
                          · Versuche: {String(qItem.attemptCount)}
                          {qItem.lastError
                            ? ` · Letzter Fehler: ${qItem.lastError}`
                            : ''}
                        </p>
                      </div>
                      <span className="sn-text-secondary sn-tabular text-xs font-semibold uppercase">
                        {translateScrobbleStatus(qItem.status)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold">Letzte Wiedergaben</h3>
              <p className="sn-text-secondary text-xs">
                Persönlicher Wiedergabeverlauf über Web-PWA und
                OpenSubsonic-Clients
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                void historyQuery.refetch();
              }}
            >
              Verlauf aktualisieren
            </Button>
          </div>

          {items.length === 0 ? (
            <div className="sn-surface p-6 text-center">
              <p className="sn-text-secondary text-sm">
                Noch kein Wiedergabeverlauf vorhanden. Spiele einen Titel ab, um
                deine erste Hörsitzung aufzuzeichnen.
              </p>
            </div>
          ) : (
            <List ariaLabel="Wiedergabeverlauf">
              {items.map((item, idx) => (
                <TrackRow
                  key={item.entry.id}
                  index={idx + 1}
                  title={item.track.title}
                  artist={
                    metaByTrackId[item.track.id]?.artistCredit ??
                    'Sonora Künstler'
                  }
                  album={`${item.entry.clientName ?? 'Web'} · ${new Date(item.entry.playedAt).toLocaleTimeString('de-DE')}`}
                  coverSrc={
                    item.track.coverArtPath
                      ? sonoraApi.getCoverUrl(item.track.id, '128')
                      : null
                  }
                  durationSeconds={Math.max(
                    1,
                    Math.round(item.track.durationMs / 1000),
                  )}
                  codecBadge={
                    item.entry.completed ? 'VOLLSTÄNDIG' : 'LÄUFT GERADE'
                  }
                  sampleRateHz={item.track.sampleRateHz}
                  bitsPerSample={item.track.bitsPerSample}
                  isPlaying={player.currentItem?.track.id === item.track.id}
                  isFavorite={favoriteTrackIds.has(item.track.id)}
                  onPlay={() => {
                    player.playTrack(item.track, metaByTrackId[item.track.id]);
                  }}
                  onToggleFavorite={() => {
                    onToggleFavoriteTrack(item.track.id);
                  }}
                />
              ))}
            </List>
          )}
        </div>
      )}
    </div>
  );
}
