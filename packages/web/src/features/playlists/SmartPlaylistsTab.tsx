import type {
  Playlist,
  SmartPlaylist,
  SmartPlaylistCondition,
  SmartPlaylistRules,
  SmartPlaylistSortBy,
  Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { type FormEvent, useId, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { TabPanelTransition } from '../../components/MotionPrimitives.js';
import {
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  WandIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  ConfirmDialog,
  Disclosure,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  List,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import {
  clampConditionValue,
  createDefaultCondition,
  isNumericCondition,
  isNumericConditionField,
  isStudioConditionField,
  MUSICAL_KEYS,
  normalizeSmartCondition,
  NUMERIC_CONDITION_BOUNDS,
  type NumericConditionField,
  resolveBetweenValueTo,
  summarizeSmartConditionDe,
  translateSmartSortLabel,
} from './smart-rule-utils.js';

type SmartWizardStep = 1 | 2 | 3 | 4;

export interface SmartPlaylistsTabProps {
  currentUserId: string;
  playlists: Playlist[];
  metaByTrackId: Record<string, { artistCredit?: string; albumTitle?: string }>;
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
  onAddTrackToAnyPlaylist: (
    playlistId: string,
    trackId: string,
  ) => Promise<void>;
  onSelectAlbum?: ((albumId: string) => void) | undefined;
  onSelectArtist?: ((artistId: string) => void) | undefined;
}

const SMART_WIZARD_STEPS: ReadonlyArray<{
  step: SmartWizardStep;
  label: string;
}> = [
  { step: 1, label: '1. Vorlage' },
  { step: 2, label: '2. Regeln' },
  { step: 3, label: '3. Vorschau' },
  { step: 4, label: '4. Speichern' },
];

export function SmartPlaylistsTab({
  currentUserId,
  playlists,
  metaByTrackId,
  favoriteTrackIds,
  onToggleFavoriteTrack,
  onAddTrackToAnyPlaylist,
  onSelectAlbum,
  onSelectArtist,
}: SmartPlaylistsTabProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();
  const wizardTabId = useId();
  const prefersReducedMotion = useReducedMotion();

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

  const [wizardStep, setWizardStep] = useState<SmartWizardStep>(1);
  const [editingSmartId, setEditingSmartId] = useState<string | null>(null);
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
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isPreviewingSmart, setIsPreviewingSmart] = useState(false);
  const [isSavingSmart, setIsSavingSmart] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<SmartPlaylist | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  function buildCurrentSmartRules(): SmartPlaylistRules {
    const normalizedConditions = smartConditions.map(normalizeSmartCondition);
    return {
      version: 1,
      match: smartMatch,
      conditions: normalizedConditions,
      sortBy: smartSortBy,
      limit: Math.max(1, Math.min(200, Math.round(smartLimit) || 50)),
    };
  }

  function applyStarterTemplate(preset: {
    name: string;
    match: 'all' | 'any';
    conditions: SmartPlaylistCondition[];
    sortBy: SmartPlaylistSortBy;
  }) {
    setEditingSmartId(null);
    setSmartName(preset.name);
    setSmartMatch(preset.match);
    setSmartConditions(preset.conditions);
    setSmartSortBy(preset.sortBy);
    setPreviewTracks(null);
    setPreviewError(null);
    setWizardStep(2);
  }

  function startEditingSmartPlaylist(sp: SmartPlaylist) {
    setEditingSmartId(sp.id);
    setSmartName(sp.name);
    setSmartDesc(sp.description ?? '');
    setSmartPublic(sp.isPublic);
    setSmartMatch(sp.rules.match);
    setSmartConditions(sp.rules.conditions);
    setSmartSortBy(sp.rules.sortBy);
    setSmartLimit(sp.rules.limit);
    setPreviewTracks(null);
    setPreviewError(null);
    setWizardStep(2);
  }

  function resetWizard() {
    setEditingSmartId(null);
    setSmartName('');
    setSmartDesc('');
    setSmartPublic(false);
    setSmartMatch('all');
    setSmartConditions([createDefaultCondition('recentlyAddedDays')]);
    setSmartSortBy('recently_added');
    setSmartLimit(50);
    setPreviewTracks(null);
    setPreviewError(null);
    setWizardStep(1);
  }

  async function handlePreviewSmartRules(advanceStep = false) {
    if (smartConditions.length === 0) {
      pushToast('Bitte zuerst mindestens eine Regel hinzufügen', 'danger');
      return;
    }
    setIsPreviewingSmart(true);
    setPreviewError(null);
    try {
      const rules = buildCurrentSmartRules();
      setSmartConditions(rules.conditions);
      const res = await sonoraApi.previewSmartPlaylist(rules);
      setPreviewTracks(res.tracks);
      if (advanceStep) {
        setWizardStep(3);
      }
      pushToast(
        `Regeln ausgewertet: ${String(res.tracks.length)} passende Titel`,
        'success',
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Vorschau der Smart-Playlist fehlgeschlagen';
      setPreviewError(msg);
      pushToast(msg, 'danger');
    } finally {
      setIsPreviewingSmart(false);
    }
  }

  async function handleSaveSmartPlaylist(e: FormEvent) {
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
      const rules = buildCurrentSmartRules();
      if (editingSmartId) {
        const updated = await sonoraApi.updateSmartPlaylist(editingSmartId, {
          name: trimmed,
          description: smartDesc.trim() || null,
          isPublic: smartPublic,
          rules,
        });
        await queryClient.invalidateQueries({ queryKey: ['smart-playlists'] });
        await queryClient.invalidateQueries({
          queryKey: ['smart-playlists', 'detail', updated.smartPlaylist.id],
        });
        setSelectedSmartId(updated.smartPlaylist.id);
        setPreviewTracks(null);
        setEditingSmartId(null);
        setWizardStep(1);
        pushToast(
          `Smart-Playlist „${updated.smartPlaylist.name}“ aktualisiert (${String(updated.tracks.length)} Titel)`,
          'success',
        );
      } else {
        const created = await sonoraApi.createSmartPlaylist({
          name: trimmed,
          description: smartDesc.trim() || null,
          isPublic: smartPublic,
          rules,
        });
        await queryClient.invalidateQueries({ queryKey: ['smart-playlists'] });
        setSelectedSmartId(created.smartPlaylist.id);
        setPreviewTracks(null);
        setSmartName('');
        setSmartDesc('');
        setSmartPublic(false);
        setWizardStep(1);
        pushToast(
          `Smart-Playlist „${created.smartPlaylist.name}“ gespeichert (${String(created.tracks.length)} Titel)`,
          'success',
        );
      }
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

  async function handleConfirmDeleteSmartPlaylist() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await sonoraApi.deleteSmartPlaylist(deleteTarget.id);
      if (selectedSmartId === deleteTarget.id) {
        setSelectedSmartId(null);
      }
      if (editingSmartId === deleteTarget.id) {
        resetWizard();
      }
      await queryClient.invalidateQueries({ queryKey: ['smart-playlists'] });
      pushToast(`Smart-Playlist „${deleteTarget.name}“ gelöscht`, 'info');
      setDeleteTarget(null);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Smart-Playlist konnte nicht gelöscht werden',
        'danger',
      );
    } finally {
      setIsDeleting(false);
    }
  }

  function handleNumericOperatorChange(
    idx: number,
    cond: SmartPlaylistCondition,
    op: 'eq' | 'gte' | 'lte' | 'between',
  ) {
    if (!isNumericCondition(cond)) return;
    const field: NumericConditionField = cond.field;
    setSmartConditions((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (op === 'between') {
          const range = resolveBetweenValueTo(field, cond.value, cond.valueTo);
          return {
            field,
            operator: 'between',
            value: range.value,
            valueTo: range.valueTo,
          } as SmartPlaylistCondition;
        }
        return {
          field,
          operator: op,
          value: clampConditionValue(field, cond.value),
        } as SmartPlaylistCondition;
      }),
    );
  }

  function handleNumericValueChange(
    idx: number,
    cond: SmartPlaylistCondition,
    nextVal: number,
  ) {
    if (!isNumericCondition(cond)) return;
    const field: NumericConditionField = cond.field;
    const clamped = clampConditionValue(field, nextVal);
    setSmartConditions((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (cond.operator === 'between') {
          const nextValueTo = Math.max(
            clamped,
            clampConditionValue(field, cond.valueTo ?? clamped),
          );
          return {
            field,
            operator: 'between',
            value: clamped,
            valueTo: nextValueTo,
          } as SmartPlaylistCondition;
        }
        return {
          field,
          operator: cond.operator,
          value: clamped,
        } as SmartPlaylistCondition;
      }),
    );
  }

  function handleNumericValueToChange(
    idx: number,
    cond: SmartPlaylistCondition,
    nextMax: number,
  ) {
    if (!isNumericCondition(cond)) return;
    const field: NumericConditionField = cond.field;
    const clampedMax = clampConditionValue(field, nextMax);
    setSmartConditions((prev) =>
      prev.map((item, i) =>
        i === idx
          ? ({
              ...cond,
              value: Math.min(cond.value, clampedMax),
              valueTo: Math.max(cond.value, clampedMax),
            } as SmartPlaylistCondition)
          : item,
      ),
    );
  }

  const smartPlaylists = smartPlaylistsQuery.data?.smartPlaylists ?? [];
  const activeSmartDetail = smartDetailQuery.data;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
      {/* Links: 4-Schritt Regel-Assistent + gespeicherte Smart-Playlists */}
      <div className="space-y-6">
        <div className="sn-surface space-y-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold">
              {editingSmartId
                ? `Regeln von „${smartName || 'Smart-Playlist'}“ anpassen`
                : 'Smart-Playlist Schritt für Schritt'}
            </h3>
            {editingSmartId ? (
              <Button variant="ghost" onClick={resetWizard}>
                Bearbeitung abbrechen
              </Button>
            ) : null}
          </div>

          {/* Step Indicator Bar */}
          <div
            role="tablist"
            aria-label="Schritte des Smart-Playlist-Assistenten"
            className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-1.5"
          >
            {SMART_WIZARD_STEPS.map((entry) => {
              const active = wizardStep === entry.step;
              return (
                <button
                  key={entry.step}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (entry.step === 3 && previewTracks === null) {
                      void handlePreviewSmartRules(true);
                    } else {
                      setWizardStep(entry.step);
                    }
                  }}
                  className={`relative min-h-[40px] rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--sn-accent-contrast)]'
                      : 'sn-text-secondary hover:text-[var(--sn-text-primary)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId={`smart-wizard-step-${wizardTabId}`}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-lg bg-[var(--sn-accent)] shadow-sm"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 420, damping: 32 }
                      }
                    />
                  ) : null}
                  <span className="relative z-10">{entry.label}</span>
                </button>
              );
            })}
          </div>

          <TabPanelTransition activeKey={String(wizardStep)}>
            {wizardStep === 1 ? (
              <div className="space-y-4">
                <p className="sn-text-secondary text-xs leading-relaxed">
                  Starte mit einer bewährten Vorlage oder baue deine Regeln ab
                  Schritt 2 komplett frei zusammen. Smart-Playlists
                  aktualisieren sich bei neuen Alben automatisch.
                </p>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      applyStarterTemplate({
                        name: 'Frisch hinzugefügt (30 Tage)',
                        match: 'all',
                        conditions: [
                          {
                            field: 'recentlyAddedDays',
                            operator: 'within_days',
                            value: 30,
                          },
                        ],
                        sortBy: 'recently_added',
                      });
                    }}
                    className="sn-surface-interactive p-3.5 text-left space-y-1 cursor-pointer"
                  >
                    <p className="text-sm font-semibold">
                      Frisch in der Mediathek
                    </p>
                    <p className="sn-text-muted text-xs">
                      Alle Alben &amp; Titel der letzten 30 Tage
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      applyStarterTemplate({
                        name: 'Top bewertet & Favoriten',
                        match: 'any',
                        conditions: [
                          { field: 'rating', operator: 'gte', value: 4 },
                          { field: 'isFavorite', operator: 'eq', value: true },
                        ],
                        sortBy: 'rating_desc',
                      });
                    }}
                    className="sn-surface-interactive p-3.5 text-left space-y-1 cursor-pointer"
                  >
                    <p className="text-sm font-semibold">Lieblingssongs</p>
                    <p className="sn-text-muted text-xs">
                      Bewertung ≥ 4 ★ oder als Favorit markiert
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      applyStarterTemplate({
                        name: 'Treibendes Tempo (≥ 115 BPM)',
                        match: 'all',
                        conditions: [
                          { field: 'bpm', operator: 'gte', value: 115 },
                          { field: 'energy', operator: 'gte', value: 0.6 },
                        ],
                        sortBy: 'bpm_desc',
                      });
                    }}
                    className="sn-surface-interactive p-3.5 text-left space-y-1 cursor-pointer"
                  >
                    <p className="text-sm font-semibold">Energie &amp; Tempo</p>
                    <p className="sn-text-muted text-xs">
                      Ab 115 BPM mit mindestens 60 % Energie
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      applyStarterTemplate({
                        name: 'Electronic & Ambient-Titel',
                        match: 'any',
                        conditions: [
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
                        ],
                        sortBy: 'recently_added',
                      });
                    }}
                    className="sn-surface-interactive p-3.5 text-left space-y-1 cursor-pointer"
                  >
                    <p className="text-sm font-semibold">Genre-Fokus</p>
                    <p className="sn-text-muted text-xs">
                      Electronic oder Ambient dynamisch gesammelt
                    </p>
                  </button>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    variant="primary"
                    onClick={() => {
                      setWizardStep(2);
                    }}
                  >
                    <span>Weiter zu Schritt 2 (Regeln)</span>
                    <ChevronRightIcon className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ) : null}

            {wizardStep === 2 ? (
              <div className="space-y-4">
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
                      <option value="all">Alle Bedingungen (UND)</option>
                      <option value="any">Mindestens eine (ODER)</option>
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
                        Zuletzt hinzugefügt
                      </option>
                      <option value="title_asc">Titel (A–Z)</option>
                      <option value="year_desc">Erscheinungsjahr</option>
                      <option value="rating_desc">Bewertung (★)</option>
                      <option value="play_count_desc">Wiedergaben</option>
                      <option value="bpm_desc">Tempo (BPM absteigend)</option>
                      <option value="bpm_asc">Tempo (BPM aufsteigend)</option>
                      <option value="energy_desc">
                        Energie (hoch–niedrig)
                      </option>
                      <option value="danceability_desc">Tanzbarkeit</option>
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
                  {smartConditions.map((cond, idx) => {
                    const numericField = isNumericConditionField(cond.field)
                      ? cond.field
                      : null;
                    const bounds = numericField
                      ? NUMERIC_CONDITION_BOUNDS[numericField]
                      : null;
                    const includeStudioOptions = isStudioConditionField(
                      cond.field,
                    );

                    return (
                      <div
                        key={idx}
                        className="space-y-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3"
                      >
                        <div className="flex flex-wrap items-center gap-2">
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
                            className="sn-input w-auto text-xs font-semibold"
                          >
                            <option value="genre">Genre</option>
                            <option value="year">Erscheinungsjahr</option>
                            <option value="rating">Bewertung (1–5 ★)</option>
                            <option value="recentlyAddedDays">
                              Zuletzt hinzugefügt (Tage)
                            </option>
                            <option value="isFavorite">Favorit</option>
                            <option value="bpm">Tempo (BPM)</option>
                            <option value="energy">Energie (%)</option>
                            <option value="valence">Stimmung (%)</option>
                            <option value="danceability">
                              Tanzbarkeit (%)
                            </option>
                            <option value="acousticness">Akustik (%)</option>
                            {includeStudioOptions ? (
                              <>
                                <option value="playCount">Wiedergaben</option>
                                <option value="musicalKey">Tonart</option>
                                <option value="musicalScale">
                                  Tongeschlecht
                                </option>
                                <option value="loudnessLufs">
                                  Lautheit (LUFS)
                                </option>
                              </>
                            ) : null}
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
                                      i === idx
                                        ? { ...cond, operator: op }
                                        : item,
                                    ),
                                  );
                                }}
                                className="sn-input w-auto text-xs"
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
                                      i === idx
                                        ? { ...cond, value: val }
                                        : item,
                                    ),
                                  );
                                }}
                                className="sn-input min-w-[8rem] flex-1 text-xs"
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
                                      i === idx
                                        ? { ...cond, value: val }
                                        : item,
                                    ),
                                  );
                                }}
                                className="sn-input w-24 text-xs"
                              />
                              <span className="sn-text-secondary text-xs">
                                Tagen
                              </span>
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
                              className="sn-input w-auto text-xs"
                            >
                              <option value="true">Nur Favoriten</option>
                              <option value="false">Keine Favoriten</option>
                            </select>
                          ) : null}

                          {cond.field === 'musicalKey' ? (
                            <>
                              <select
                                aria-label={`Bedingung ${String(idx + 1)} Tonart-Operator`}
                                value={cond.operator}
                                onChange={(e) => {
                                  const op =
                                    e.target.value === 'is_not'
                                      ? 'is_not'
                                      : 'is';
                                  setSmartConditions((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...cond, operator: op }
                                        : item,
                                    ),
                                  );
                                }}
                                className="sn-input w-auto text-xs"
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
                                      i === idx
                                        ? { ...cond, value: val }
                                        : item,
                                    ),
                                  );
                                }}
                                className="sn-input w-auto text-xs"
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
                                  e.target.value === 'minor'
                                    ? 'minor'
                                    : 'major';
                                setSmartConditions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...cond, value: val } : item,
                                  ),
                                );
                              }}
                              className="sn-input w-auto text-xs"
                            >
                              <option value="major">Dur</option>
                              <option value="minor">Moll</option>
                            </select>
                          ) : null}

                          {numericField && bounds ? (
                            <>
                              <select
                                aria-label={`Bedingung ${String(idx + 1)} Vergleichsoperator`}
                                value={cond.operator}
                                onChange={(e) => {
                                  const op = e.target.value as
                                    'eq' | 'gte' | 'lte' | 'between';
                                  handleNumericOperatorChange(idx, cond, op);
                                }}
                                className="sn-input w-auto text-xs"
                              >
                                <option value="gte">mindestens (≥)</option>
                                <option value="lte">höchstens (≤)</option>
                                {numericField === 'year' ||
                                numericField === 'rating' ||
                                numericField === 'playCount' ? (
                                  <option value="eq">genau (=)</option>
                                ) : null}
                                {numericField !== 'rating' &&
                                numericField !== 'playCount' ? (
                                  <option value="between">zwischen</option>
                                ) : null}
                              </select>

                              {bounds.isRatioUnit ? (
                                <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[12rem]">
                                  <input
                                    type="range"
                                    aria-label={`Bedingung ${String(idx + 1)} Prozentwert`}
                                    min={0}
                                    max={100}
                                    step={5}
                                    value={Math.round(Number(cond.value) * 100)}
                                    onChange={(e) => {
                                      handleNumericValueChange(
                                        idx,
                                        cond,
                                        Number(e.target.value) / 100,
                                      );
                                    }}
                                    className="sn-slider flex-1 min-w-[6rem]"
                                  />
                                  <span className="sn-tabular text-xs font-semibold w-10 text-right">
                                    {String(
                                      Math.round(Number(cond.value) * 100),
                                    )}
                                    %
                                  </span>
                                  {cond.operator === 'between' ? (
                                    <>
                                      <span className="sn-text-muted text-xs">
                                        bis
                                      </span>
                                      <input
                                        type="range"
                                        aria-label={`Bedingung ${String(idx + 1)} Maximal-Prozentwert`}
                                        min={0}
                                        max={100}
                                        step={5}
                                        value={Math.round(
                                          Number(
                                            'valueTo' in cond &&
                                              cond.valueTo !== undefined
                                              ? cond.valueTo
                                              : cond.value,
                                          ) * 100,
                                        )}
                                        onChange={(e) => {
                                          handleNumericValueToChange(
                                            idx,
                                            cond,
                                            Number(e.target.value) / 100,
                                          );
                                        }}
                                        className="sn-slider flex-1 min-w-[6rem]"
                                      />
                                      <span className="sn-tabular text-xs font-semibold w-10 text-right">
                                        {String(
                                          Math.round(
                                            Number(
                                              'valueTo' in cond &&
                                                cond.valueTo !== undefined
                                                ? cond.valueTo
                                                : cond.value,
                                            ) * 100,
                                          ),
                                        )}
                                        %
                                      </span>
                                    </>
                                  ) : null}
                                </div>
                              ) : (
                                <>
                                  <input
                                    type="number"
                                    min={bounds.min}
                                    max={bounds.max}
                                    step={bounds.step}
                                    aria-label={`Bedingung ${String(idx + 1)} Zahlenwert`}
                                    value={Number(cond.value)}
                                    onChange={(e) => {
                                      handleNumericValueChange(
                                        idx,
                                        cond,
                                        Number(e.target.value),
                                      );
                                    }}
                                    className="sn-input w-24 text-xs"
                                  />
                                  {cond.operator === 'between' ? (
                                    <>
                                      <span className="sn-text-muted text-xs">
                                        und
                                      </span>
                                      <input
                                        type="number"
                                        min={bounds.min}
                                        max={bounds.max}
                                        step={bounds.step}
                                        aria-label={`Bedingung ${String(idx + 1)} Maximalwert`}
                                        value={Number(
                                          'valueTo' in cond &&
                                            cond.valueTo !== undefined
                                            ? cond.valueTo
                                            : cond.value,
                                        )}
                                        onChange={(e) => {
                                          handleNumericValueToChange(
                                            idx,
                                            cond,
                                            Number(e.target.value),
                                          );
                                        }}
                                        className="sn-input w-24 text-xs"
                                      />
                                    </>
                                  ) : null}
                                </>
                              )}
                            </>
                          ) : null}

                          {smartConditions.length > 1 ? (
                            <IconButton
                              label={`Bedingung ${String(idx + 1)} entfernen`}
                              onClick={() => {
                                setSmartConditions((prev) =>
                                  prev.filter((_, i) => i !== idx),
                                );
                              }}
                            >
                              <CloseIcon className="w-4 h-4" />
                            </IconButton>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSmartConditions((prev) => [
                        ...prev,
                        createDefaultCondition('bpm'),
                      ]);
                    }}
                  >
                    <PlusIcon className="w-4 h-4" />
                    <span>Regel hinzufügen</span>
                  </Button>
                </div>

                <Disclosure
                  title="Studio-Merkmale hinzufügen (Tonart, LUFS, Wiedergaben)"
                  summary="Optionale Audio-Analyse-Filter für DJs & Kuratoren"
                >
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { field: 'musicalKey', label: '+ Tonart (C–B)' },
                        {
                          field: 'musicalScale',
                          label: '+ Tongeschlecht (Dur/Moll)',
                        },
                        { field: 'loudnessLufs', label: '+ Lautheit (LUFS)' },
                        { field: 'playCount', label: '+ Wiedergaben' },
                        { field: 'acousticness', label: '+ Akustik (%)' },
                      ] as const
                    ).map((entry) => (
                      <Button
                        key={entry.field}
                        variant="secondary"
                        onClick={() => {
                          setSmartConditions((prev) => [
                            ...prev,
                            createDefaultCondition(entry.field),
                          ]);
                        }}
                      >
                        {entry.label}
                      </Button>
                    ))}
                  </div>
                </Disclosure>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setWizardStep(1);
                    }}
                  >
                    Zurück
                  </Button>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      disabled={isPreviewingSmart}
                      onClick={() => {
                        void handlePreviewSmartRules(true);
                      }}
                    >
                      {isPreviewingSmart
                        ? 'Werte Regeln aus…'
                        : 'Regeltreffer prüfen →'}
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => {
                        setWizardStep(4);
                      }}
                    >
                      <span>Weiter zum Speichern</span>
                      <ChevronRightIcon className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            {wizardStep === 3 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {smartConditions.map((cond, idx) => (
                      <span key={idx} className="sn-chip">
                        {summarizeSmartConditionDe(
                          normalizeSmartCondition(cond),
                        )}
                      </span>
                    ))}
                  </div>
                  <Button
                    variant="secondary"
                    disabled={isPreviewingSmart}
                    onClick={() => {
                      void handlePreviewSmartRules(false);
                    }}
                  >
                    {isPreviewingSmart ? 'Lädt…' : 'Neu auswerten'}
                  </Button>
                </div>

                <p className="sn-text-secondary text-xs">
                  Die passenden Titel deiner Regelkombination siehst du direkt
                  in der <strong>Live-Regelvorschau</strong> (rechts). Wenn die
                  Auswahl stimmt, kannst du die Smart-Playlist im nächsten
                  Schritt speichern.
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setWizardStep(2);
                    }}
                  >
                    Regeln anpassen
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setWizardStep(4);
                    }}
                  >
                    <span>Weiter zum Speichern</span>
                    <ChevronRightIcon className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ) : null}

            {wizardStep === 4 ? (
              <form
                onSubmit={handleSaveSmartPlaylist}
                className="space-y-4"
                noValidate
              >
                <div className="flex flex-wrap gap-1.5">
                  {smartConditions.map((cond, idx) => (
                    <span key={idx} className="sn-chip">
                      {summarizeSmartConditionDe(normalizeSmartCondition(cond))}
                    </span>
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

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setWizardStep(2);
                    }}
                  >
                    Zurück zu Regeln
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={isSavingSmart}
                  >
                    <WandIcon className="w-4 h-4" />
                    <span>
                      {isSavingSmart
                        ? 'Speichere…'
                        : editingSmartId
                          ? 'Änderungen speichern'
                          : 'Smart-Playlist speichern'}
                    </span>
                  </Button>
                </div>
              </form>
            ) : null}
          </TabPanelTransition>
        </div>

        {/* Gespeicherte Smart-Playlists */}
        <section className="sn-surface space-y-3 p-5">
          <h3 className="text-base font-semibold">
            Gespeicherte Smart-Playlists ({String(smartPlaylists.length)})
          </h3>
          {smartPlaylistsQuery.isLoading ? (
            <Skeleton variant="row" count={3} />
          ) : smartPlaylistsQuery.isError ? (
            <ErrorState
              title="Smart-Playlists konnten nicht geladen werden"
              onRetry={() => {
                void smartPlaylistsQuery.refetch();
              }}
            />
          ) : smartPlaylists.length === 0 ? (
            <EmptyState
              title="Noch keine Smart-Playlists gespeichert"
              description="Wähle oben eine Vorlage aus und speichere deine erste dynamische Sammlung."
            />
          ) : (
            <ul className="space-y-2.5">
              {smartPlaylists.map((sp) => {
                const isSelected = selectedSmartId === sp.id;
                const isOwner = sp.ownerUserId === currentUserId;
                return (
                  <li
                    key={sp.id}
                    className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                      isSelected
                        ? 'border-[var(--sn-accent)] bg-[var(--sn-bg-interactive)]'
                        : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{sp.name}</p>
                      <p className="sn-text-secondary text-xs">
                        {String(sp.rules.conditions.length)}{' '}
                        {sp.rules.conditions.length === 1 ? 'Regel' : 'Regeln'}{' '}
                        ({sp.rules.match === 'all' ? 'UND' : 'ODER'}) ·{' '}
                        {translateSmartSortLabel(sp.rules.sortBy)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant={isSelected ? 'primary' : 'secondary'}
                        onClick={() => {
                          setSelectedSmartId(sp.id);
                          setPreviewTracks(null);
                        }}
                      >
                        Öffnen
                      </Button>
                      {isOwner ? (
                        <>
                          <IconButton
                            label={`Smart-Playlist ${sp.name} bearbeiten`}
                            onClick={() => {
                              startEditingSmartPlaylist(sp);
                            }}
                          >
                            <EditIcon className="w-4 h-4" />
                          </IconButton>
                          <IconButton
                            label={`Smart-Playlist ${sp.name} löschen`}
                            onClick={() => {
                              setDeleteTarget(sp);
                            }}
                          >
                            <TrashIcon className="w-4 h-4" />
                          </IconButton>
                        </>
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
        {previewError ? (
          <div
            role="alert"
            className="sn-surface border border-[var(--sn-danger)] p-4 text-xs sn-text-danger"
          >
            {previewError}
          </div>
        ) : null}
        {previewTracks !== null ? (
          <div className="sn-surface space-y-4 p-5 sm:p-6">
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
                  <PlayIcon className="w-4 h-4" />
                  <span>Abspielen ({String(previewTracks.length)})</span>
                </Button>
              ) : null}
            </div>
            {previewTracks.length === 0 ? (
              <EmptyState
                title="Keine Treffer für diese Regeln"
                description="Lockere die Grenzwerte oder wechsle die Verknüpfung in Schritt 2 auf „Mindestens eine (ODER)“."
              />
            ) : (
              <List ariaLabel="Smart-Playlist Vorschau-Titel">
                {previewTracks.map((track, idx) => (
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
                    tint={resolveArtworkTintFromString(track.title)}
                    durationSeconds={Math.max(
                      1,
                      Math.round(track.durationMs / 1000),
                    )}
                    isPlaying={player.currentItem?.track.id === track.id}
                    isFavorite={favoriteTrackIds.has(track.id)}
                    onPlay={() => {
                      player.playTrackList(previewTracks, idx, metaByTrackId);
                    }}
                    onToggleFavorite={() => {
                      onToggleFavoriteTrack(track.id);
                    }}
                    onAddToQueue={() => {
                      player.enqueue(track, metaByTrackId[track.id]);
                    }}
                    onPlayNext={() => {
                      player.playNext(track, metaByTrackId[track.id]);
                    }}
                    onOpenMenu={() => {
                      setActionTrack(track);
                    }}
                  />
                ))}
              </List>
            )}
          </div>
        ) : selectedSmartId && smartDetailQuery.isLoading ? (
          <div className="sn-surface p-6 space-y-4">
            <Skeleton variant="title" />
            <Skeleton variant="row" count={5} />
          </div>
        ) : selectedSmartId && smartDetailQuery.isError ? (
          <ErrorState
            title="Smart-Playlist konnte nicht ausgewertet werden"
            message={
              smartDetailQuery.error instanceof Error
                ? smartDetailQuery.error.message
                : undefined
            }
            onRetry={() => {
              void smartDetailQuery.refetch();
            }}
          />
        ) : activeSmartDetail ? (
          <div className="sn-surface space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="sn-text-accent text-xs font-semibold uppercase tracking-widest">
                  Dynamische Smart-Playlist
                </p>
                <h3 className="text-xl font-bold truncate">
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
                  <PlayIcon className="w-4 h-4" />
                  <span>
                    Abspielen ({String(activeSmartDetail.tracks.length)})
                  </span>
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {activeSmartDetail.smartPlaylist.rules.conditions.map(
                (cond, idx) => (
                  <span key={idx} className="sn-chip">
                    {summarizeSmartConditionDe(cond)}
                  </span>
                ),
              )}
            </div>

            {activeSmartDetail.tracks.length === 0 ? (
              <EmptyState
                title="Derzeit keine passenden Titel"
                description="Bearbeite die Regeln dieser Smart-Playlist, um weitere Titel aufzunehmen."
              />
            ) : (
              <List ariaLabel={activeSmartDetail.smartPlaylist.name}>
                {activeSmartDetail.tracks.map((track, idx) => (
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
                    tint={resolveArtworkTintFromString(track.title)}
                    durationSeconds={Math.max(
                      1,
                      Math.round(track.durationMs / 1000),
                    )}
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
                    onAddToQueue={() => {
                      player.enqueue(track, metaByTrackId[track.id]);
                    }}
                    onPlayNext={() => {
                      player.playNext(track, metaByTrackId[track.id]);
                    }}
                    onOpenMenu={() => {
                      setActionTrack(track);
                    }}
                  />
                ))}
              </List>
            )}
          </div>
        ) : (
          <EmptyState
            title="Live-Vorschau & Detailansicht"
            description="Prüfe deine Regeln im Assistenten oder wähle eine gespeicherte Smart-Playlist aus."
          />
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Smart-Playlist wirklich löschen?"
        description={
          deleteTarget
            ? `Die dynamische Smart-Playlist „${deleteTarget.name}“ wird dauerhaft entfernt.`
            : ''
        }
        confirmLabel="Smart-Playlist löschen"
        cancelLabel="Abbrechen"
        variant="danger"
        busy={isDeleting}
        onCancel={() => {
          setDeleteTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmDeleteSmartPlaylist();
        }}
      />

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
