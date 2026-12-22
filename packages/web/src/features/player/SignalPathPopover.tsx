import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon, MoonIcon, WaveIcon } from '../../components/StudioIcons.js';
import {
  Button,
  IconButton,
  SegmentedControl,
  Slider,
  Switch,
} from '../../design-system/components.js';
import {
  clampSliderValue,
  formatDurationSeconds,
} from '../../design-system/theme.js';
import type {
  ReplayGainMode,
  ResolvedAudioGraphSpec,
} from '../../player/effects-engine.js';
import type { QueueItem, StreamFormatProfile } from '../../player/queue.js';
import { getLocalizedAudioPresetMeta } from '../../utils/i18n.js';
import type { SleepTimerMode, SleepTimerOption } from './types.js';

export interface SignalPathPopoverProps {
  open: boolean;
  onClose: () => void;
  currentItem: QueueItem | null;
  streamFormat: StreamFormatProfile;
  onChangeStreamFormat: (format: StreamFormatProfile) => void;
  replayGainEnabled: boolean;
  onToggleReplayGain: () => void;
  replayGainMode?: ReplayGainMode | undefined;
  onChangeReplayGainMode?: ((mode: ReplayGainMode) => void) | undefined;
  replayGainPreampDb?: number | undefined;
  onChangeReplayGainPreampDb?: ((db: number) => void) | undefined;
  playbackSpeed?: number | undefined;
  onChangePlaybackSpeed?: ((speed: number) => void) | undefined;
  onSkipSeconds?: ((deltaSeconds: number) => void) | undefined;
  crossfadeSeconds: number;
  onChangeCrossfadeSeconds: (seconds: number) => void;
  automixEnabled: boolean;
  onToggleAutomix: (enabled: boolean) => void;
  /** False where the browser cannot overlap two tracks (iPhone/iPad PWA). */
  transitionsSupported: boolean;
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

const REPLAY_GAIN_MODES: ReadonlyArray<{
  id: ReplayGainMode;
  label: string;
}> = [
  { id: 'off', label: 'Aus' },
  { id: 'track', label: 'Titel' },
  { id: 'album', label: 'Album' },
];

const PLAYBACK_SPEED_PRESETS = [0.75, 0.9, 1.0, 1.15, 1.25, 1.5, 2.0] as const;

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
  replayGainMode: providedReplayGainMode,
  onChangeReplayGainMode,
  replayGainPreampDb = 0,
  onChangeReplayGainPreampDb,
  playbackSpeed = 1.0,
  onChangePlaybackSpeed,
  onSkipSeconds,
  crossfadeSeconds,
  onChangeCrossfadeSeconds,
  automixEnabled,
  onToggleAutomix,
  transitionsSupported,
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

  const effectiveRgMode: ReplayGainMode =
    providedReplayGainMode ?? (replayGainEnabled ? 'track' : 'off');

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
        const modals = document.querySelectorAll('[aria-modal="true"]');
        if (
          modals.length > 0 &&
          modals[modals.length - 1] !== panelRef.current
        ) {
          return;
        }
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
  const presetLabel = resolvedEffectSpec.bypassed
    ? resolvedEffectSpec.tenBandEq?.enabled
      ? '10-Band-Equalizer · Limiter bei −1 dB'
      : 'Direkt Bypass · −1,0 dBFS Limiter'
    : (activeCustomPresetName ??
      getLocalizedAudioPresetMeta(resolvedEffectSpec.presetId).name);

  const outputLabel =
    audioContextState === 'running'
      ? 'Web Audio DSP (32-Bit Float)'
      : audioContextState === 'suspended'
        ? 'Web Audio Standby'
        : 'Native Audio-Ausgabe';

  const activeGainDb =
    effectiveRgMode === 'album'
      ? (track?.replaygainAlbumGain ?? track?.replaygainTrackGain ?? null)
      : (track?.replaygainTrackGain ?? track?.replaygainAlbumGain ?? null);

  const popoverNode = (
    <div
      className="fixed inset-0 z-[84] flex items-center justify-center bg-black/60 p-4 cursor-pointer"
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
        className="sn-dialog-surface sn-dialog-enter w-full max-w-xl max-h-[84dvh] flex flex-col overflow-hidden rounded-[28px] shadow-2xl focus:outline-none cursor-default"
      >
        {/* Pinned Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 border-b border-[var(--sn-border-subtle)] px-5 pt-4 pb-3.5 sm:px-6 sm:pt-5">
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
          <IconButton
            label="Signalpfad schließen"
            variant="surface"
            onClick={onClose}
          >
            <CloseIcon className="w-4 h-4" />
          </IconButton>
        </div>

        <div
          className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 sm:px-6 space-y-5"
          style={{
            paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {/* Signal Chain Visualization */}
          {track ? (
            <section
              aria-label="Aktiver Signalpfad"
              className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[var(--sn-text-muted)]">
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

              <ol className="sn-settings-group divide-y divide-[var(--sn-border-subtle)]">
                <li className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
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

                <li className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-[var(--sn-text-secondary)]">
                    2. ReplayGain (
                    {effectiveRgMode === 'album'
                      ? 'Album'
                      : effectiveRgMode === 'track'
                        ? 'Titel'
                        : 'Aus'}
                    )
                  </span>
                  <span className="sn-tabular font-semibold text-[var(--sn-text-primary)] text-right">
                    {effectiveRgMode !== 'off'
                      ? activeGainDb !== null && activeGainDb !== undefined
                        ? `${activeGainDb >= 0 ? '+' : ''}${activeGainDb.toFixed(1)} dB (${resolvedEffectSpec.replayGainLinear.toFixed(2)}×)`
                        : 'Aktiv (Kein Tag im Titel)'
                      : 'Ausgeschaltet (1,00×)'}
                  </span>
                </li>

                <li className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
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

                <li className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-[var(--sn-text-secondary)]">
                    4. Ausgang &amp; Übergang
                  </span>
                  <span className="font-semibold text-[var(--sn-text-primary)] text-right">
                    {outputLabel} ·{' '}
                    {automixEnabled
                      ? 'Automix'
                      : crossfadeSeconds > 0
                        ? `${String(crossfadeSeconds)}s Crossfade`
                        : 'Lückenlos'}
                  </span>
                </li>
              </ol>
            </section>
          ) : null}

          {/* Streaming Quality Tiers */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--sn-text-muted)]">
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

          {/* ReplayGain-Modus (Aus | Titel | Album + Pre-Amp dB) & Crossfade */}
          <section className="space-y-3 border-t border-[var(--sn-border-subtle)] pt-4">
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[var(--sn-text-primary)]">
                    ReplayGain-Modus
                  </p>
                  <p className="text-[11px] text-[var(--sn-text-muted)]">
                    Lautstärke-Normalisierung nach Titel oder Album
                  </p>
                </div>
                <SegmentedControl<ReplayGainMode>
                  ariaLabel="ReplayGain-Modus"
                  size="sm"
                  value={effectiveRgMode}
                  onChange={(mode) => {
                    if (onChangeReplayGainMode) {
                      onChangeReplayGainMode(mode);
                    } else {
                      onToggleReplayGain();
                    }
                  }}
                  options={REPLAY_GAIN_MODES.map((m) => ({
                    value: m.id,
                    label: m.label,
                  }))}
                />
              </div>

              {effectiveRgMode !== 'off' && onChangeReplayGainPreampDb ? (
                <div className="space-y-1 border-t border-[var(--sn-border-subtle)] pt-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--sn-text-secondary)]">
                      ReplayGain Vorverstärkung (Pre-Amp)
                    </span>
                    <span className="sn-tabular font-semibold text-brand">
                      {replayGainPreampDb > 0 ? '+' : ''}
                      {replayGainPreampDb.toFixed(1)} dB
                    </span>
                  </div>
                  <Slider
                    label="ReplayGain Pre-Amp"
                    value={replayGainPreampDb}
                    min={-12}
                    max={12}
                    step={0.5}
                    ariaValueText={`${replayGainPreampDb > 0 ? '+' : ''}${replayGainPreampDb.toFixed(1)} dB`}
                    onChange={(val) => {
                      onChangeReplayGainPreampDb(
                        clampSliderValue(val, -12, 12),
                      );
                    }}
                  />
                </div>
              ) : null}
            </div>

            {/* Wiedergabegeschwindigkeit (0.75×..2.0×) + −15s/+30s Skip */}
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[var(--sn-text-primary)]">
                    Wiedergabegeschwindigkeit &amp; Zeitsprung
                  </p>
                  <p className="text-[11px] text-[var(--sn-text-muted)]">
                    Tonhöhenstabiles Tempo ({playbackSpeed.toFixed(2)}×) &amp;
                    Schnellsprung
                  </p>
                </div>
                {onSkipSeconds ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        onSkipSeconds(-15);
                      }}
                    >
                      −15s
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        onSkipSeconds(30);
                      }}
                    >
                      +30s
                    </Button>
                  </div>
                ) : null}
              </div>

              {onChangePlaybackSpeed ? (
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Wiedergabegeschwindigkeit"
                >
                  {PLAYBACK_SPEED_PRESETS.map((spd) => {
                    const selected = Math.abs(playbackSpeed - spd) < 0.02;
                    return (
                      <button
                        key={spd}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          onChangePlaybackSpeed(spd);
                        }}
                        className={`sn-filter-pill sn-tabular ${
                          selected ? 'sn-filter-pill--active' : ''
                        }`}
                      >
                        {String(spd)}×
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="space-y-3 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3.5 py-3">
              <Switch
                checked={automixEnabled}
                onChange={onToggleAutomix}
                label="Automix"
                description={
                  transitionsSupported
                    ? 'Übergänge wie ein DJ: Outro erkennen, Tempo angleichen, Bass tauschen. Titel eines Albums bleiben lückenlos.'
                    : 'Auf iPhone und iPad nicht verfügbar – Safari kann dort keine zwei Titel überlagern.'
                }
              />
              {automixEnabled ? null : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--sn-text-primary)]">
                      Überblendung
                    </span>
                    <span className="text-xs font-semibold text-brand sn-tabular">
                      {crossfadeSeconds === 0
                        ? 'Aus (Lückenlos)'
                        : `${String(crossfadeSeconds)} Sekunden`}
                    </span>
                  </div>
                  <Slider
                    label="Überblendung"
                    value={crossfadeSeconds}
                    min={0}
                    max={8}
                    step={1}
                    ariaValueText={
                      crossfadeSeconds === 0
                        ? 'Lückenlos ohne Überblendung'
                        : `${String(crossfadeSeconds)} Sekunden Überblendung`
                    }
                    onChange={(val) => {
                      onChangeCrossfadeSeconds(clampSliderValue(val, 0, 8));
                    }}
                  />
                </div>
              )}
            </div>
          </section>

          {/* Sleep Timer */}
          <section className="space-y-2.5 border-t border-[var(--sn-border-subtle)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <MoonIcon className="w-4 h-4 text-brand" />
                <span className="text-xs font-semibold text-[var(--sn-text-muted)]">
                  Schlaf-Timer
                </span>
              </div>
              <span className="text-xs font-semibold text-[var(--sn-text-primary)] sn-tabular">
                {sleepTimerMode === 'end-of-track'
                  ? 'Stoppt nach Titelende'
                  : sleepTimerMode === 'timed' &&
                      sleepTimerRemainingSec !== null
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
                    className={`sn-filter-pill ${
                      selected ? 'sn-filter-pill--active' : ''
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
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(popoverNode, document.body)
    : popoverNode;
}
