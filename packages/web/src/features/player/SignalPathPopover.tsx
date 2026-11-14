import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { sonoraApi } from '../../client.js';
import { CloseIcon, MoonIcon, WaveIcon } from '../../components/StudioIcons.js';
import {
  Button,
  IconButton,
  Skeleton,
  Slider,
} from '../../design-system/components.js';
import {
  clampSliderValue,
  formatDurationSeconds,
} from '../../design-system/theme.js';
import type { ResolvedAudioGraphSpec } from '../../player/effects-engine.js';
import type { QueueItem, StreamFormatProfile } from '../../player/queue.js';
import {
  getLocalizedAudioPresetMeta,
  translateMusicalKeyDe,
} from '../../utils/i18n.js';
import type { SleepTimerMode, SleepTimerOption } from './types.js';

export interface SignalPathPopoverProps {
  open: boolean;
  onClose: () => void;
  currentItem: QueueItem | null;
  streamFormat: StreamFormatProfile;
  onChangeStreamFormat: (format: StreamFormatProfile) => void;
  replayGainEnabled: boolean;
  onToggleReplayGain: () => void;
  crossfadeSeconds: number;
  onChangeCrossfadeSeconds: (seconds: number) => void;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  onSetSleepTimer: (option: SleepTimerOption) => void;
  resolvedEffectSpec: ResolvedAudioGraphSpec;
  activeCustomPresetName: string | null;
  audioContextState: AudioContextState | 'uninitialized';
}

const STREAM_TIERS: ReadonlyArray<{
  id: StreamFormatProfile;
  title: string;
  sub: string;
}> = [
  { id: 'raw', title: 'Lossless', sub: 'Original · 24-Bit' },
  { id: 'opus', title: 'Studio Opus', sub: '512 kbps' },
  { id: 'aac', title: 'Apple AAC', sub: '320 kbps' },
  { id: 'mp3', title: 'MP3 320', sub: 'Universal' },
];

const SLEEP_OPTIONS: ReadonlyArray<{
  id: SleepTimerOption;
  label: string;
}> = [
  { id: 'off', label: 'Aus' },
  { id: 15, label: '15 Min.' },
  { id: 30, label: '30 Min.' },
  { id: 45, label: '45 Min.' },
  { id: 60, label: '60 Min.' },
  { id: 'end-of-track', label: 'Titelende' },
];

export function SignalPathPopover({
  open,
  onClose,
  currentItem,
  streamFormat,
  onChangeStreamFormat,
  replayGainEnabled,
  onToggleReplayGain,
  crossfadeSeconds,
  onChangeCrossfadeSeconds,
  sleepTimerMode,
  sleepTimerRemainingSec,
  onSetSleepTimer,
  resolvedEffectSpec,
  activeCustomPresetName,
  audioContextState,
}: SignalPathPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const trackId = currentItem?.track.id ?? null;
  const featuresQuery = useQuery({
    queryKey: ['track', 'features', trackId],
    queryFn: () =>
      trackId ? sonoraApi.getTrackFeatures(trackId) : Promise.resolve(null),
    enabled: open && Boolean(trackId),
    staleTime: 120_000,
  });

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const focusTimer = window.setTimeout(() => {
      panelRef.current?.focus();
    }, 0);

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown, true);
      prevFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  const track = currentItem?.track ?? null;
  const features = featuresQuery.data?.features ?? null;
  const speedRatio = resolvedEffectSpec.playbackRate;
  const liveBpm =
    features?.bpm && features.bpm > 0
      ? Math.round(features.bpm * speedRatio)
      : null;
  const keyLabel = translateMusicalKeyDe(
    features?.musicalKey,
    features?.musicalScale,
  );
  const presetLabel = resolvedEffectSpec.bypassed
    ? 'Direkt Bypass · −1,0 dBFS Limiter'
    : (activeCustomPresetName ??
      getLocalizedAudioPresetMeta(resolvedEffectSpec.presetId).name);

  const outputLabel =
    audioContextState === 'running'
      ? 'Web Audio DSP (32-Bit Float)'
      : audioContextState === 'suspended'
        ? 'Web Audio Standby'
        : 'Native Audio-Ausgabe';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-md p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Signalpfad, Qualität & Schlaf-Timer"
        tabIndex={-1}
        className="w-full max-w-xl max-h-[88dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[var(--sn-border-strong)] bg-[var(--sn-bg-elevated)] p-5 sm:p-6 shadow-2xl space-y-5 focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--sn-border-subtle)] pb-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <WaveIcon className="w-4 h-4 text-brand shrink-0" />
              <h2 className="text-base font-bold text-[var(--sn-text-primary)] truncate">
                Signalpfad &amp; Wiedergabe-Qualität
              </h2>
            </div>
            <p className="text-xs text-[var(--sn-text-muted)] mt-0.5 truncate">
              {track
                ? `${track.title} · ${track.codec.toUpperCase()}`
                : 'Globale Audio-Einstellungen & Schlaf-Timer'}
            </p>
          </div>
          <IconButton label="Signalpfad schließen" onClick={onClose}>
            <CloseIcon className="w-4 h-4" />
          </IconButton>
        </div>

        {/* Signal Chain Visualization */}
        {track ? (
          <section
            aria-label="Aktiver Signalpfad"
            className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--sn-text-muted)]">
                Signal-Kette
              </span>
              <span className="sn-chip sn-chip--accent">
                {streamFormat === 'raw'
                  ? 'Lossless Bitstream'
                  : streamFormat === 'opus'
                    ? 'Opus 512 kbps'
                    : `${streamFormat.toUpperCase()} 320 kbps`}
              </span>
            </div>

            <ol className="space-y-2">
              <li className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] px-3 py-2 text-xs">
                <span className="font-semibold text-[var(--sn-text-secondary)]">
                  1. Quelle
                </span>
                <span className="sn-tabular font-semibold text-[var(--sn-text-primary)] text-right">
                  {track.codec.toUpperCase()}
                  {track.sampleRateHz
                    ? ` · ${String(Math.round(track.sampleRateHz / 100) / 10)} kHz`
                    : ''}
                  {track.bitsPerSample
                    ? ` · ${String(track.bitsPerSample)} Bit`
                    : ''}
                  {track.bitrateKbps
                    ? ` · ${String(Math.round(track.bitrateKbps))} kbps`
                    : ''}
                </span>
              </li>

              <li className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] px-3 py-2 text-xs">
                <span className="font-semibold text-[var(--sn-text-secondary)]">
                  2. ReplayGain
                </span>
                <span className="sn-tabular font-semibold text-[var(--sn-text-primary)] text-right">
                  {replayGainEnabled
                    ? track.replaygainTrackGain !== null &&
                      track.replaygainTrackGain !== undefined
                      ? `${track.replaygainTrackGain >= 0 ? '+' : ''}${track.replaygainTrackGain.toFixed(1)} dB (${resolvedEffectSpec.replayGainLinear.toFixed(2)}×)`
                      : 'Aktiv (Kein Tag im Titel)'
                    : 'Ausgeschaltet (1,00×)'}
                </span>
              </li>

              <li className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] px-3 py-2 text-xs">
                <span className="font-semibold text-[var(--sn-text-secondary)]">
                  3. Web Audio DSP
                </span>
                <span className="font-semibold text-[var(--sn-text-primary)] text-right truncate max-w-[16rem]">
                  {presetLabel}
                  {!resolvedEffectSpec.bypassed
                    ? ` (${String(Math.round(resolvedEffectSpec.intensity * 100))} %)`
                    : ''}
                </span>
              </li>

              <li className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] px-3 py-2 text-xs">
                <span className="font-semibold text-[var(--sn-text-secondary)]">
                  4. Ausgang &amp; Übergang
                </span>
                <span className="font-semibold text-[var(--sn-text-primary)] text-right">
                  {outputLabel} ·{' '}
                  {crossfadeSeconds > 0
                    ? `${String(crossfadeSeconds)}s Crossfade`
                    : 'Gapless'}
                </span>
              </li>
            </ol>

            {/* Lazy Track Audio-DNA Profile */}
            <div className="pt-1 border-t border-[var(--sn-border-subtle)] space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--sn-text-muted)]">
                Audio-DNA dieses Titels
              </p>
              {featuresQuery.isLoading ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : features ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-xl border border-[var(--sn-border-subtle)] px-2.5 py-2">
                    <p className="text-[10px] uppercase text-[var(--sn-text-muted)]">
                      {Math.abs(speedRatio - 1) > 0.01 ? 'Live-BPM' : 'Tempo'}
                    </p>
                    <p className="sn-tabular text-xs font-bold text-[var(--sn-text-primary)]">
                      {liveBpm ? `${String(liveBpm)} BPM` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--sn-border-subtle)] px-2.5 py-2">
                    <p className="text-[10px] uppercase text-[var(--sn-text-muted)]">
                      Tonart
                    </p>
                    <p className="sn-tabular text-xs font-bold text-[var(--sn-text-primary)]">
                      {keyLabel ?? '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--sn-border-subtle)] px-2.5 py-2">
                    <p className="text-[10px] uppercase text-[var(--sn-text-muted)]">
                      Lautheit
                    </p>
                    <p className="sn-tabular text-xs font-bold text-[var(--sn-text-primary)]">
                      {features.loudnessLufs !== null &&
                      features.loudnessLufs !== undefined
                        ? `${features.loudnessLufs.toFixed(1)} LUFS`
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--sn-border-subtle)] px-2.5 py-2">
                    <p className="text-[10px] uppercase text-[var(--sn-text-muted)]">
                      Energie
                    </p>
                    <p className="sn-tabular text-xs font-bold text-[var(--sn-text-primary)]">
                      {features.energy !== null && features.energy !== undefined
                        ? `${String(Math.round(features.energy * 100))} %`
                        : '—'}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[var(--sn-text-muted)]">
                  Für diesen Titel wurden noch keine Audio-Merkmale analysiert.
                </p>
              )}
            </div>
          </section>
        ) : null}

        {/* Streaming Quality Tiers */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--sn-text-muted)]">
              Streaming-Qualität
            </span>
            <span className="text-xs font-semibold text-brand sn-tabular">
              {streamFormat === 'raw'
                ? 'Lossless Original'
                : streamFormat === 'opus'
                  ? '512 kbps Studio Opus'
                  : '320 kbps'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {STREAM_TIERS.map((tier) => {
              const active = streamFormat === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onChangeStreamFormat(tier.id);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                    active
                      ? 'border-brand bg-brand/15 text-[var(--sn-text-primary)]'
                      : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)]'
                  }`}
                >
                  <p className="text-xs font-bold">{tier.title}</p>
                  <p className="text-[11px] text-[var(--sn-text-muted)] sn-tabular">
                    {tier.sub}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* ReplayGain & Equal-Power Crossfade */}
        <section className="space-y-3 border-t border-[var(--sn-border-subtle)] pt-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--sn-text-primary)]">
                ReplayGain Lautstärke-Ausgleich
              </p>
              <p className="text-[11px] text-[var(--sn-text-muted)]">
                Gleicht Lautstärkesprünge zwischen verschiedenen Alben aus
              </p>
            </div>
            <Button
              variant={replayGainEnabled ? 'primary' : 'secondary'}
              onClick={onToggleReplayGain}
            >
              {replayGainEnabled ? 'Aktiv' : 'Aus'}
            </Button>
          </div>

          <div className="space-y-1.5 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3.5 py-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--sn-text-primary)]">
                Equal-Power Crossfade
              </span>
              <span className="text-xs font-semibold text-brand sn-tabular">
                {crossfadeSeconds === 0
                  ? 'Aus (Gapless)'
                  : `${String(crossfadeSeconds)} Sekunden`}
              </span>
            </div>
            <Slider
              label="Crossfade-Übergang"
              value={crossfadeSeconds}
              min={0}
              max={8}
              step={1}
              ariaValueText={
                crossfadeSeconds === 0
                  ? 'Gapless ohne Überblendung'
                  : `${String(crossfadeSeconds)} Sekunden Crossfade`
              }
              onChange={(val) => {
                onChangeCrossfadeSeconds(clampSliderValue(val, 0, 8));
              }}
            />
          </div>
        </section>

        {/* Sleep Timer */}
        <section className="space-y-2.5 border-t border-[var(--sn-border-subtle)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <MoonIcon className="w-4 h-4 text-brand" />
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--sn-text-muted)]">
                Schlaf-Timer
              </span>
            </div>
            <span className="text-xs font-semibold text-[var(--sn-text-primary)] sn-tabular">
              {sleepTimerMode === 'end-of-track'
                ? 'Stoppt nach Titelende'
                : sleepTimerMode === 'timed' && sleepTimerRemainingSec !== null
                  ? `Noch ${formatDurationSeconds(sleepTimerRemainingSec)}`
                  : 'Aus'}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SLEEP_OPTIONS.map((opt) => {
              const selected =
                (opt.id === 'off' && sleepTimerMode === 'off') ||
                (opt.id === 'end-of-track' &&
                  sleepTimerMode === 'end-of-track') ||
                (typeof opt.id === 'number' &&
                  sleepTimerMode === 'timed' &&
                  sleepTimerRemainingSec !== null &&
                  Math.abs(sleepTimerRemainingSec - opt.id * 60) <= 60);
              return (
                <button
                  key={String(opt.id)}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    onSetSleepTimer(opt.id);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    selected
                      ? 'bg-brand text-[var(--sn-accent-contrast)]'
                      : 'border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] text-[var(--sn-text-secondary)] hover:text-[var(--sn-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
