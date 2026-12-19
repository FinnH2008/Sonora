import type {
  AiPlaylistSaveMode,
  GenerateAiPlaylistResponse,
  Playlist,
  Track,
} from '@sonora/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { sonoraApi } from '../../client.js';
import {
  PlayIcon,
  SparklesIcon,
  WandIcon,
} from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Button,
  Disclosure,
  EmptyState,
  ErrorState,
  Input,
  List,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { usePlayer } from '../../player/PlayerContext.js';
import {
  describeAiPlaylistErrorDe,
  summarizeAiStrategyDe,
} from './smart-rule-utils.js';

const AI_SAMPLE_PROMPTS = [
  'Ruhiger Ambient & modernes Klavier unter 105 BPM',
  'Treibende Elektronik ab 120 BPM ab 2020',
  'Akustisches Klavier in C-Dur mit ruhiger Energie',
] as const;

export interface AiPlaylistTabProps {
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

export function AiPlaylistTab({
  playlists,
  metaByTrackId,
  favoriteTrackIds,
  onToggleFavoriteTrack,
  onAddTrackToAnyPlaylist,
  onSelectAlbum,
  onSelectArtist,
}: AiPlaylistTabProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const player = usePlayer();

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
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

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
        `Erstellt: „${res.translation.name}“ (${String(res.tracks.length)} Titel)`,
        'success',
      );
    } catch (err) {
      const msg = describeAiPlaylistErrorDe(
        err instanceof Error ? err.message : '',
      );
      setAiError(msg);
      pushToast(msg, 'danger');
    } finally {
      setIsGeneratingAi(false);
    }
  }

  const ruleSummaryChips = aiResult
    ? summarizeAiStrategyDe(aiResult.translation.strategy)
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
      <form
        onSubmit={handleGenerateAiPlaylist}
        className="sn-surface space-y-4 p-5"
        noValidate
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold">
            Playlist-Assistent in natürlicher Sprache
          </h3>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${
              aiStatusQuery.data?.enabled
                ? 'sn-badge-accent'
                : 'sn-badge-neutral'
            }`}
          >
            {aiStatusQuery.data?.enabled
              ? `Aktiv · ${aiStatusQuery.data.model}`
              : 'Standardmäßig aus'}
          </span>
        </div>

        <p className="sn-text-secondary text-xs leading-relaxed">
          Übersetzt deine Beschreibung in geprüfte Smart-Playlist-Kriterien oder
          eine gewichtete Abfrage über deine eigene Mediathek. Dateipfade,
          fremde Nutzerdaten und freies SQL werden niemals weitergegeben.
        </p>

        {!aiStatusQuery.data?.enabled ? (
          <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-3.5 text-xs">
            <p className="font-semibold">
              Lokale KI-Playlists sind aktuell deaktiviert.
            </p>
            <p className="sn-text-secondary mt-1">
              Ein Administrator kann den lokalen Ollama- bzw. OpenAI-kompatiblen
              Endpunkt unter <strong>Verwaltung → Einstellungen</strong>{' '}
              aktivieren.
            </p>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <p className="sn-text-muted text-[11px] font-semibold">
            Schnell-Prompts
          </p>
          <div className="flex flex-wrap gap-1.5">
            {AI_SAMPLE_PROMPTS.map((sample) => {
              const active = aiPrompt === sample;
              return (
                <button
                  key={sample}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setAiPrompt(sample);
                  }}
                  className={`sn-filter-pill text-left ${
                    active ? 'sn-filter-pill--active' : ''
                  }`}
                >
                  {sample}
                </button>
              );
            })}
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
              <option value="playlist">Als Standard-Playlist speichern</option>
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
          <WandIcon className="w-4 h-4" />
          <span>
            {isGeneratingAi
              ? 'KI stellt die Playlist zusammen…'
              : 'Mit lokaler KI erstellen'}
          </span>
        </Button>
        {isGeneratingAi ? (
          <p className="sn-text-secondary text-xs" role="status">
            Das Modell läuft auf deinem Server und braucht ohne Grafikkarte
            meist 10–30 Sekunden.
          </p>
        ) : null}
      </form>

      <div className="space-y-4">
        {isGeneratingAi ? (
          <div className="sn-surface p-6 space-y-4">
            <Skeleton variant="title" />
            <Skeleton variant="row" count={5} />
          </div>
        ) : aiError && !aiResult ? (
          <ErrorState
            title="KI-Vorschlag konnte nicht erstellt werden"
            message={aiError}
          />
        ) : !aiResult ? (
          <EmptyState
            title="Noch kein KI-Mix erzeugt"
            description="Wähle links einen Schnell-Prompt oder formuliere deine Stimmung in eigenen Worten."
          />
        ) : (
          <div className="sn-surface space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="sn-text-accent inline-flex items-center gap-1 text-xs font-semibold">
                    <SparklesIcon className="w-3.5 h-3.5" />
                    <span>
                      {aiResult.translation.strategy.kind === 'smart_rules'
                        ? 'Geprüfte Smart-Regeln'
                        : 'Gewichtete Katalog-Abfrage'}
                    </span>
                  </span>
                  {aiResult.reranked ? (
                    <span className="sn-chip">Von der KI ausgewählt</span>
                  ) : null}
                  {aiResult.promptInjectionFiltered ? (
                    <span className="sn-chip">Sicherheitsfilter aktiv</span>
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
                  <PlayIcon className="w-4 h-4" />
                  <span>
                    KI-Mix abspielen ({String(aiResult.tracks.length)})
                  </span>
                </Button>
              ) : null}
            </div>

            {ruleSummaryChips.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {ruleSummaryChips.map((chip, idx) => (
                  <span key={`${chip}-${String(idx)}`} className="sn-chip">
                    {chip}
                  </span>
                ))}
              </div>
            ) : null}

            <Disclosure
              title="Technischer Abfrage-Vertrag (JSON)"
              summary="Optional einsehen – geprüftes Regelschema ohne freies SQL"
            >
              <pre className="sn-tabular overflow-x-auto text-[11px]">
                {JSON.stringify(aiResult.translation.strategy, null, 2)}
              </pre>
            </Disclosure>

            {aiResult.tracks.length === 0 ? (
              <EmptyState
                title="Keine Titel gefunden"
                description="Keine Aufnahmen entsprachen den übersetzten Kriterien. Probiere eine etwas offenere Beschreibung."
              />
            ) : (
              <List ariaLabel="KI-generierte Playlist-Titel">
                {aiResult.tracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    index={idx + 1}
                    title={track.title}
                    artist={
                      metaByTrackId[track.id]?.artistCredit ??
                      'Unbekannter Künstler'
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
                    isFavorite={favoriteTrackIds.has(track.id)}
                    isPlaying={player.currentItem?.track.id === track.id}
                    onPlay={() => {
                      player.playTrackList(aiResult.tracks, idx, metaByTrackId);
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
        )}
      </div>

      <TrackActionSheet
        track={actionTrack}
        artistCredit={
          actionTrack
            ? (metaByTrackId[actionTrack.id]?.artistCredit ??
              'Unbekannter Künstler')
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
