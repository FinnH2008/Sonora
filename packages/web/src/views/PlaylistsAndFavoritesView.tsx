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
  Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  IconButton,
  Input,
  List,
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
  currentUserId,
  playlists,
  favoriteTrackIds,
  onToggleFavoriteTrack,
}: {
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
  } = useCatalogLookup();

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
    'Late-night ambient & modern classical piano under 105 BPM',
  );
  const [aiLimit, setAiLimit] = useState<number>(25);
  const [aiSaveAs, setAiSaveAs] = useState<AiPlaylistSaveMode>('none');
  const [aiIsPublic, setAiIsPublic] = useState<boolean>(false);
  const [aiResult, setAiResult] = useState<GenerateAiPlaylistResponse | null>(
    null,
  );
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function handleGenerateAiPlaylist(e: FormEvent) {
    e.preventDefault();
    setAiError(null);
    const trimmed = aiPrompt.trim();
    if (trimmed.length < 3) {
      const msg = 'Enter a natural-language description (at least 3 chars).';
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
        `Translated "${res.translation.name}" (${String(res.tracks.length)} tracks via ${res.translation.strategy.kind})`,
        'success',
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to generate AI playlist';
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
      pushToast('Add at least one rule condition first', 'danger');
      return;
    }
    setIsPreviewingSmart(true);
    try {
      const rules = buildCurrentSmartRules();
      const res = await sonoraApi.previewSmartPlaylist(rules);
      setPreviewTracks(res.tracks);
      pushToast(
        `Evaluated rules safely in SQL: ${String(res.tracks.length)} matching tracks`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to preview smart playlist',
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
      pushToast('Smart Playlist name is required', 'danger');
      return;
    }
    if (smartConditions.length === 0) {
      pushToast('Add at least one rule condition', 'danger');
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
        `Saved Smart Playlist "${created.smartPlaylist.name}" (${String(created.tracks.length)} tracks)`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to save smart playlist',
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
      pushToast(`Deleted Smart Playlist "${sp.name}"`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to delete smart playlist',
        'danger',
      );
    }
  }

  async function handleBuildMix() {
    if (selectedMixArtistIds.length === 0 && selectedMixAlbumIds.length === 0) {
      pushToast('Select at least one artist or album seed', 'danger');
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
        `Built Studio Mix (${String(res.items.length)} tracks, ${mixOrderMode.replace('_', ' ')})`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to build mix',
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
      pushToast('Playlist name is required', 'danger');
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
      pushToast(`Created playlist "${created.playlist.name}"`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to create playlist',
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
      pushToast(`Deleted playlist "${name}"`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to delete playlist',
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
        `Playlist is now ${!playlist.isPublic ? 'public' : 'private'}`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to update playlist',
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
      pushToast('Track added to playlist', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to add track',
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
      pushToast('Track removed from playlist', 'info');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to remove track',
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
        err instanceof Error ? err.message : 'Failed to reorder tracks',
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
      {/* Sub-navigation between Standard Playlists, Rule-Based Smart Playlists, and Mix Builder */}
      <div className="sn-surface flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="text-lg font-bold">
            Playlists, Smart Rules & Studio Mix Builder
          </h2>
          <p className="sn-text-secondary text-xs">
            Curate manual playlists, evaluate dynamic SQL smart playlists, or
            blend multi-artist/album mixes with acoustic embeddings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={subTab === 'standard' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('standard');
            }}
          >
            Standard Playlists ({String(playlists.length)})
          </Button>
          <Button
            variant={subTab === 'smart' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('smart');
            }}
          >
            Smart Playlists ({String(smartPlaylists.length)})
          </Button>
          <Button
            variant={subTab === 'mix' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('mix');
            }}
          >
            Mix Builder
          </Button>
          <Button
            variant={subTab === 'ai' ? 'primary' : 'secondary'}
            onClick={() => {
              setSubTab('ai');
            }}
          >
            AI Playlist (Local LLM)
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
                  OpenAI-Compatible Local LLM (Ollama)
                </p>
                <h3 className="text-base font-bold">
                  Natural-Language Playlist Translator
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
                  ? `Enabled · ${aiStatusQuery.data.model}`
                  : 'Off by Default'}
              </span>
            </div>

            <p className="sn-text-secondary text-xs">
              Translates your description into a validated Smart Playlist rule
              AST or ranked query over your own library. Raw file paths, other
              users&apos; data, and free-form SQL are never exposed.
            </p>

            {!aiStatusQuery.data?.enabled ? (
              <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3.5 text-xs">
                <p className="font-semibold">
                  Local LLM Playlists are currently disabled (off by default).
                </p>
                <p className="sn-text-secondary mt-1">
                  An administrator can enable <code>ai.enabled</code> and
                  configure the local Ollama / OpenAI-compatible endpoint in{' '}
                  <strong>Admin &rarr; Server Settings</strong>.
                </p>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <p className="sn-text-muted text-[11px] font-semibold uppercase">
                Quick Studio Prompts
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Late-night ambient & modern classical piano under 105 BPM',
                  'Upbeat electronic studio cuts >= 120 BPM from 2020 onwards',
                  'C major acoustic piano tracks with calm energy',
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
              label="Natural-Language Music Prompt"
              placeholder="Describe mood, tempo, genre, era, or key…"
              value={aiPrompt}
              onChange={(e) => {
                setAiPrompt(e.target.value);
              }}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Save Translation As
                </span>
                <select
                  aria-label="Save AI playlist mode"
                  value={aiSaveAs}
                  onChange={(e) => {
                    setAiSaveAs(e.target.value as AiPlaylistSaveMode);
                  }}
                  className="w-full rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-2 text-xs"
                >
                  <option value="none">Preview Only (Do Not Save)</option>
                  <option value="smart_playlist">
                    Save as Dynamic Smart Playlist
                  </option>
                  <option value="playlist">Save as Standard Playlist</option>
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Max Tracks (Limit)
                </span>
                <input
                  type="number"
                  aria-label="AI playlist max tracks"
                  min={1}
                  max={100}
                  value={aiLimit}
                  onChange={(e) => {
                    setAiLimit(
                      Math.max(1, Math.min(100, Number(e.target.value) || 25)),
                    );
                  }}
                  className="w-full rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-2 text-xs"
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
                <span>Share saved playlist publicly with server users</span>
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
                ? 'Translating with Local LLM…'
                : 'Generate with Local LLM'}
            </Button>
          </form>

          <div className="space-y-4">
            {!aiResult ? (
              <div className="sn-surface p-8 text-center">
                <p className="sn-text-secondary text-sm">
                  Enter a natural-language prompt and click &ldquo;Generate with
                  Local LLM&rdquo; to inspect the validated rule AST / ranked
                  query and preview matching tracks.
                </p>
              </div>
            ) : (
              <div className="sn-surface space-y-4 p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                        {aiResult.translation.strategy.kind === 'smart_rules'
                          ? 'Validated Smart Playlist Rule AST'
                          : 'Validated Ranked Library Query'}
                      </span>
                      {aiResult.promptInjectionFiltered ? (
                        <span className="rounded border border-[var(--sn-border-strong)] px-2 py-0.5 text-[10px] font-semibold uppercase">
                          Prompt-Injection Sanitized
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
                      Play AI Mix ({String(aiResult.tracks.length)})
                    </Button>
                  ) : null}
                </div>

                <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3 text-xs">
                  <p className="sn-text-muted mb-1 text-[10px] font-semibold uppercase">
                    Structured Query Contract (Zero Free-Form SQL)
                  </p>
                  <pre className="sn-tabular overflow-x-auto text-[11px]">
                    {JSON.stringify(aiResult.translation.strategy, null, 2)}
                  </pre>
                </div>

                {aiResult.tracks.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    No tracks matched the translated criteria.
                  </p>
                ) : (
                  <List ariaLabel="AI generated playlist tracks">
                    {aiResult.tracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        index={idx + 1}
                        title={track.title}
                        artist={
                          metaByTrackId[track.id]?.artistCredit ??
                          'Sonora Studio'
                        }
                        album={
                          metaByTrackId[track.id]?.albumTitle ?? 'Master Audio'
                        }
                        durationSeconds={Math.max(
                          1,
                          Math.round(track.durationMs / 1000),
                        )}
                        codecBadge={track.codec.toUpperCase()}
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
          {/* Left: Rule Builder + Save Form */}
          <div className="space-y-6">
            <form
              onSubmit={handleCreateSmartPlaylist}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                    Parameterized SQL Rule Engine
                  </p>
                  <h3 className="text-lg font-bold">
                    Build Rule-Based Smart Playlist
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
                  + Add Condition
                </Button>
              </div>

              {/* Quick Studio Rule Templates */}
              <div className="space-y-1.5">
                <p className="sn-text-muted text-xs font-semibold uppercase">
                  Quick Studio Rule Presets
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSmartName('Electronic & Ambient Cuts');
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
                      setSmartName('Upbeat Tempo (>= 110 BPM)');
                      setSmartMatch('all');
                      setSmartConditions([
                        { field: 'bpm', operator: 'gte', value: 110 },
                      ]);
                      setSmartSortBy('bpm_desc');
                    }}
                  >
                    Upbeat &gt;= 110 BPM
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSmartName('High Rated & Starred');
                      setSmartMatch('any');
                      setSmartConditions([
                        { field: 'rating', operator: 'gte', value: 4 },
                        { field: 'isFavorite', operator: 'eq', value: true },
                      ]);
                      setSmartSortBy('rating_desc');
                    }}
                  >
                    Rated &gt;= 4★ or Starred
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSmartName('Fresh Studio Additions');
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
                    Recently Added (30d)
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="sn-text-secondary font-medium">
                    Combinator
                  </span>
                  <select
                    aria-label="Rule combinator"
                    value={smartMatch}
                    onChange={(e) => {
                      setSmartMatch(e.target.value === 'any' ? 'any' : 'all');
                    }}
                    className="w-full rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-2 text-xs"
                  >
                    <option value="all">Match ALL conditions (AND)</option>
                    <option value="any">Match ANY condition (OR)</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="sn-text-secondary font-medium">Sort By</span>
                  <select
                    aria-label="Smart playlist sort field"
                    value={smartSortBy}
                    onChange={(e) => {
                      setSmartSortBy(e.target.value as SmartPlaylistSortBy);
                    }}
                    className="w-full rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-2 text-xs"
                  >
                    <option value="recently_added">
                      Recently Added (Newest)
                    </option>
                    <option value="title_asc">Title (A–Z)</option>
                    <option value="year_desc">Release Year (Newest)</option>
                    <option value="rating_desc">
                      User Rating (★ High–Low)
                    </option>
                    <option value="play_count_desc">
                      Play Count (Most Played)
                    </option>
                    <option value="bpm_desc">Tempo (BPM High–Low)</option>
                    <option value="bpm_asc">Tempo (BPM Low–High)</option>
                    <option value="energy_desc">Energy (High–Low)</option>
                    <option value="danceability_desc">
                      Danceability (High–Low)
                    </option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="sn-text-secondary font-medium">
                    Max Tracks (Limit)
                  </span>
                  <input
                    type="number"
                    aria-label="Smart playlist max tracks"
                    min={1}
                    max={200}
                    value={smartLimit}
                    onChange={(e) => {
                      setSmartLimit(Number(e.target.value) || 50);
                    }}
                    className="w-full rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-2 text-xs"
                  />
                </label>
              </div>

              {/* Dynamic Rule Conditions List */}
              <div className="space-y-2.5">
                {smartConditions.map((cond, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--sn-border-subtle)] p-3"
                  >
                    <select
                      aria-label={`Condition ${String(idx + 1)} field`}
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
                      <option value="year">Release Year</option>
                      <option value="rating">User Rating (1–5★)</option>
                      <option value="playCount">User Play Count</option>
                      <option value="recentlyAddedDays">
                        Recently Added (Days)
                      </option>
                      <option value="isFavorite">Starred Favorite</option>
                      <option value="bpm">Tempo (BPM)</option>
                      <option value="musicalKey">Musical Key</option>
                      <option value="musicalScale">Musical Scale</option>
                      <option value="loudnessLufs">Loudness (LUFS)</option>
                      <option value="danceability">Danceability (0–1)</option>
                      <option value="energy">Energy (0–1)</option>
                      <option value="valence">Valence / Mood (0–1)</option>
                      <option value="acousticness">Acousticness (0–1)</option>
                    </select>

                    {/* Field-specific operator and value controls */}
                    {cond.field === 'genre' ? (
                      <>
                        <select
                          aria-label={`Condition ${String(idx + 1)} operator`}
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
                          <option value="contains">contains</option>
                          <option value="is">is</option>
                          <option value="is_not">is not</option>
                        </select>
                        <input
                          type="text"
                          aria-label={`Condition ${String(idx + 1)} genre value`}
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
                          within last
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          aria-label={`Condition ${String(idx + 1)} days value`}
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
                        <span className="sn-text-secondary text-xs">days</span>
                      </>
                    ) : null}

                    {cond.field === 'isFavorite' ? (
                      <select
                        aria-label={`Condition ${String(idx + 1)} favorite value`}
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
                        <option value="true">is Starred (true)</option>
                        <option value="false">is Not Starred (false)</option>
                      </select>
                    ) : null}

                    {cond.field === 'musicalKey' ? (
                      <>
                        <select
                          aria-label={`Condition ${String(idx + 1)} key operator`}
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
                          <option value="is">is</option>
                          <option value="is_not">is not</option>
                        </select>
                        <select
                          aria-label={`Condition ${String(idx + 1)} musical key`}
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
                        aria-label={`Condition ${String(idx + 1)} musical scale`}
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
                        <option value="major">major</option>
                        <option value="minor">minor</option>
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
                          aria-label={`Condition ${String(idx + 1)} numeric operator`}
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
                            <option value="between">between</option>
                          ) : null}
                        </select>
                        <input
                          type="number"
                          step="any"
                          aria-label={`Condition ${String(idx + 1)} numeric value`}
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
                            <span className="sn-text-muted text-xs">and</span>
                            <input
                              type="number"
                              step="any"
                              aria-label={`Condition ${String(idx + 1)} max value`}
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
                        ariaLabel={`Remove condition ${String(idx + 1)}`}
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
                  label="Smart Playlist Name"
                  placeholder="Dynamic Studio Techno >= 120 BPM"
                  value={smartName}
                  onChange={(e) => {
                    setSmartName(e.target.value);
                  }}
                />
                <Input
                  label="Description (optional)"
                  placeholder="Auto-updated from acoustic features & tags"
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
                <span>Share smart playlist publicly with all server users</span>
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
                    ? 'Evaluating SQL Rules…'
                    : 'Preview Rule Matches'}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={isSavingSmart}
                >
                  {isSavingSmart ? 'Saving…' : 'Save Smart Playlist'}
                </Button>
              </div>
            </form>

            {/* Saved Smart Playlists List */}
            <section className="space-y-3">
              <h3 className="text-base font-semibold">
                Saved Smart Playlists ({String(smartPlaylists.length)})
              </h3>
              {smartPlaylists.length === 0 ? (
                <div className="sn-surface p-5 text-center">
                  <p className="sn-text-secondary text-sm">
                    No smart playlists saved yet. Build or choose a preset above
                    and click &ldquo;Save Smart Playlist&rdquo;.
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
                            {String(sp.rules.conditions.length)} rule
                            {sp.rules.conditions.length === 1 ? '' : 's'} (
                            {sp.rules.match.toUpperCase()}) · Sort by{' '}
                            {sp.rules.sortBy}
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
                            Open & Evaluate
                          </Button>
                          {sp.ownerUserId === currentUserId ? (
                            <Button
                              variant="danger"
                              onClick={() => {
                                void handleDeleteSmartPlaylist(sp);
                              }}
                            >
                              Delete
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

          {/* Right: Live Evaluated Smart Playlist / Rule Preview */}
          <div className="space-y-5">
            {previewTracks !== null ? (
              <div className="sn-surface space-y-4 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      Live Rule Preview
                    </p>
                    <h3 className="text-xl font-bold">
                      {String(previewTracks.length)} Matching Tracks
                    </h3>
                  </div>
                  {previewTracks.length > 0 ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        player.playTrackList(previewTracks, 0, metaByTrackId);
                      }}
                    >
                      Play Preview ({String(previewTracks.length)})
                    </Button>
                  ) : null}
                </div>
                {previewTracks.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    No catalog tracks matched all rule conditions. Try loosening
                    thresholds or switching combinator to ANY (OR).
                  </p>
                ) : (
                  <List ariaLabel="Smart playlist preview tracks">
                    {previewTracks.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        index={idx + 1}
                        title={track.title}
                        artist={
                          metaByTrackId[track.id]?.artistCredit ??
                          'Sonora Studio'
                        }
                        album={metaByTrackId[track.id]?.albumTitle}
                        durationSeconds={Math.max(
                          1,
                          Math.round(track.durationMs / 1000),
                        )}
                        codecBadge={track.codec.toUpperCase()}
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
                      Dynamic Smart Playlist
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
                      Play Smart Playlist (
                      {String(activeSmartDetail.tracks.length)})
                    </Button>
                  ) : null}
                </div>

                {activeSmartDetail.tracks.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    No tracks currently match this smart playlist&apos;s rules.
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
                          'Sonora Studio'
                        }
                        album={metaByTrackId[track.id]?.albumTitle}
                        durationSeconds={Math.max(
                          1,
                          Math.round(track.durationMs / 1000),
                        )}
                        codecBadge={track.codec.toUpperCase()}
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
                  Click &ldquo;Preview Rule Matches&rdquo; to evaluate your
                  conditions in real time, or select a saved Smart Playlist on
                  the left.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'mix' ? (
        <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
          {/* Left: Artist & Album Mix Seed Selector */}
          <div className="sn-surface space-y-5 p-5">
            <div>
              <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                Harmonic & Embedding Mix Engine
              </p>
              <h3 className="text-lg font-bold">Artist & Album Mix Builder</h3>
              <p className="sn-text-secondary text-xs">
                Combine multiple artists and albums, blend in nearest-neighbor
                discovery tracks, and sequence transitions by harmonic Camelot
                key compatibility or energy.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase">
                  Seed Artists ({String(selectedMixArtistIds.length)} selected)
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
                      ? 'Clear Artists'
                      : 'Select All Artists'}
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
                  Seed Albums ({String(selectedMixAlbumIds.length)} selected)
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
                      ? 'Clear Albums'
                      : 'Select All Albums'}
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
                  Discovery Blend Ratio (
                  {String(Math.round(mixDiscoveryRatio * 100))}%)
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
                  className="w-full accent-[var(--sn-accent)]"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="sn-text-secondary font-medium">
                  Ordering Mode
                </span>
                <select
                  aria-label="Mix ordering mode"
                  value={mixOrderMode}
                  onChange={(e) => {
                    setMixOrderMode(e.target.value as MixOrderMode);
                  }}
                  className="w-full rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2.5 py-2 text-xs"
                >
                  <option value="harmonic_flow">
                    Harmonic Flow (Key & BPM Transitions)
                  </option>
                  <option value="interleaved">
                    Artist-Diversified Interleaved
                  </option>
                  <option value="high_energy">
                    High Energy First (Energy + Danceability)
                  </option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs">
                <span className="sn-text-secondary">Max Tracks:</span>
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
                  className="w-20 rounded-lg border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] px-2 py-1.5 text-xs"
                />
              </label>

              <Button
                variant="primary"
                disabled={isBuildingMix}
                onClick={() => {
                  void handleBuildMix();
                }}
              >
                {isBuildingMix ? 'Building Studio Mix…' : 'Build Studio Mix'}
              </Button>
            </div>
          </div>

          {/* Right: Generated Mix Output */}
          <div className="space-y-4">
            {!builtMixItems ? (
              <div className="sn-surface p-8 text-center">
                <p className="sn-text-secondary text-sm">
                  Select one or more seed artists or albums on the left and
                  click &ldquo;Build Studio Mix&rdquo; to generate a custom
                  session.
                </p>
              </div>
            ) : (
              <div className="sn-surface space-y-4 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      Generated Mix Queue
                    </p>
                    <h3 className="text-xl font-bold">
                      {String(builtMixItems.length)} Sequenced Tracks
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
                      Play Mix ({String(builtMixItems.length)})
                    </Button>
                  ) : null}
                </div>

                <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                  {builtMixItems.map((item, idx) => (
                    <li
                      key={`${item.track.id}-${String(idx)}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="sn-tabular sn-text-muted text-xs">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <p className="truncate text-sm font-semibold">
                            {item.track.title}
                          </p>
                          <span className="sn-text-accent rounded-full border border-[var(--sn-border-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase">
                            {item.source}
                          </span>
                        </div>
                        <p className="sn-text-secondary truncate text-xs">
                          {metaByTrackId[item.track.id]?.artistCredit ??
                            'Sonora Studio'}{' '}
                          · {item.reason}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          const tracks = builtMixItems.map((it) => it.track);
                          player.playTrackList(tracks, idx, metaByTrackId);
                        }}
                      >
                        Play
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
          {/* Left Column: Create + List Playlists */}
          <div className="space-y-6">
            <form
              onSubmit={handleCreatePlaylist}
              className="sn-surface space-y-4 p-5"
              noValidate
            >
              <h2 className="text-lg font-bold">Create Playlist</h2>
              <Input
                label="Playlist Name"
                placeholder="Late Night Studio Cuts"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                }}
              />
              <Input
                label="Description (optional)"
                placeholder="Warm analog synth & piano sessions"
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
                <span>Share publicly with all users on this server</span>
              </label>
              <Button type="submit" variant="primary" disabled={isCreating}>
                {isCreating ? 'Creating…' : 'Create Playlist'}
              </Button>
            </form>

            <section className="space-y-3">
              <h3 className="text-base font-semibold">
                Accessible Playlists ({String(playlists.length)})
              </h3>
              {playlists.length === 0 ? (
                <div className="sn-surface p-5 text-center">
                  <p className="sn-text-secondary text-sm">
                    No playlists created yet.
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
                            {pl.isPublic ? 'Public' : 'Private'}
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
                            Open
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Right Column: Selected Playlist Detail */}
          <div className="space-y-5">
            {!selectedPlaylistId || !activeDetail ? (
              <div className="sn-surface p-8 text-center">
                <p className="sn-text-secondary text-sm">
                  Select a playlist on the left or create a new one to manage
                  and reorder tracks.
                </p>
              </div>
            ) : (
              <div className="sn-surface space-y-5 p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                      {activeDetail.playlist.isPublic
                        ? 'Public Playlist'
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
                      Play Playlist ({String(activeDetail.entries.length)})
                    </Button>
                    {isOwner ? (
                      <>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            void handleToggleVisibility(activeDetail.playlist);
                          }}
                        >
                          Make{' '}
                          {activeDetail.playlist.isPublic
                            ? 'Private'
                            : 'Public'}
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
                          Delete
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>

                {activeDetail.entries.length === 0 ? (
                  <p className="sn-text-secondary text-sm">
                    This playlist has no tracks yet. Add tracks from the quick
                    catalog picker below.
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
                            <span className="sn-tabular sn-text-muted w-6 text-xs">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">
                                {item.track.title}
                              </p>
                              <p className="sn-text-secondary truncate text-xs">
                                {metaByTrackId[item.track.id]?.artistCredit ??
                                  'Sonora Studio'}{' '}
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
                                  ? `Unstar ${item.track.title}`
                                  : `Star ${item.track.title}`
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
                                  ariaLabel={`Move ${item.track.title} up`}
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
                                  ariaLabel={`Move ${item.track.title} down`}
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
                                  ariaLabel={`Remove ${item.track.title} from playlist`}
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
                      Quick Add from Catalog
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
  tracks,
  albums,
  artists,
  onToggleFavorite,
  onSelectAlbum,
  onSelectArtist,
}: {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  onToggleFavorite: (entityType: FavoriteEntityType, entityId: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectArtist: (artistId: string) => void;
}) {
  const player = usePlayer();
  const { metaByTrackId } = useCatalogLookup();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Starred Favorites</h2>
          <p className="sn-text-secondary text-xs">
            Synchronized with OpenSubsonic getStarred2 / star / unstar
          </p>
        </div>
        {tracks.length > 0 ? (
          <Button
            variant="primary"
            onClick={() => {
              player.playTrackList(tracks, 0, metaByTrackId);
            }}
          >
            Play Starred Tracks ({String(tracks.length)})
          </Button>
        ) : null}
      </div>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">
          Starred Tracks ({String(tracks.length)})
        </h3>
        {tracks.length === 0 ? (
          <p className="sn-text-secondary text-sm">
            No tracks starred yet. Click the ★ button on any track or in the
            player to save it here.
          </p>
        ) : (
          <List ariaLabel="Starred tracks">
            {tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                index={idx + 1}
                title={track.title}
                artist={
                  metaByTrackId[track.id]?.artistCredit ?? 'Sonora Studio'
                }
                album={metaByTrackId[track.id]?.albumTitle}
                durationSeconds={Math.max(
                  1,
                  Math.round(track.durationMs / 1000),
                )}
                codecBadge={track.codec.toUpperCase()}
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
          Starred Albums ({String(albums.length)})
        </h3>
        {albums.length === 0 ? (
          <p className="sn-text-secondary text-sm">No albums starred yet.</p>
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
                    Open
                  </Button>
                  <IconButton
                    ariaLabel={`Unstar ${al.title}`}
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
          Starred Artists ({String(artists.length)})
        </h3>
        {artists.length === 0 ? (
          <p className="sn-text-secondary text-sm">No artists starred yet.</p>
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
                    View
                  </Button>
                  <IconButton
                    ariaLabel={`Unstar ${ar.name}`}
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

export function PlayHistoryView({
  favoriteTrackIds,
  onToggleFavoriteTrack,
}: {
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
}) {
  const player = usePlayer();
  const { metaByTrackId } = useCatalogLookup();

  const historyQuery = useQuery({
    queryKey: ['history'],
    queryFn: () => sonoraApi.listHistory(50),
  });

  const items = historyQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold">Play History & Scrobbles</h2>
          <p className="sn-text-secondary text-xs">
            Per-user playback log recorded from Web PWA and OpenSubsonic
            scrobble clients
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            void historyQuery.refetch();
          }}
        >
          Refresh History
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="sn-surface p-6 text-center">
          <p className="sn-text-secondary text-sm">
            No playback history recorded yet. Play any track to log a listening
            session.
          </p>
        </div>
      ) : (
        <List ariaLabel="Play history entries">
          {items.map((item, idx) => (
            <TrackRow
              key={item.entry.id}
              index={idx + 1}
              title={item.track.title}
              artist={
                metaByTrackId[item.track.id]?.artistCredit ?? 'Sonora Studio'
              }
              album={`${item.entry.clientName ?? 'Web'} · ${new Date(item.entry.playedAt).toLocaleTimeString()}`}
              durationSeconds={Math.max(
                1,
                Math.round(item.track.durationMs / 1000),
              )}
              codecBadge={item.entry.completed ? 'COMPLETE' : 'NOW PLAYING'}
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
  );
}
