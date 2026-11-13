import {
  type AudioEffectPresetDefinition,
  BUILT_IN_AUDIO_PRESETS,
  type BuiltInAudioPresetId,
  type CustomAudioPreset,
  calculateJamDriftCorrection,
  getBuiltInAudioPresetEntry,
  type JamDriftCorrectionResult,
  normalizeAudioPresetDefinition,
  type Track,
  type TrackLyrics,
} from '@sonora/core';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { sonoraApi } from '../client.js';
import {
  Button,
  Cover,
  IconButton,
  Input,
  Slider,
  formatTrackHiResBadge,
  HiResBadge,
  isTrackHiRes,
  Tabs,
  useToast,
} from '../design-system/components.js';
import {
  type ArtworkTintPreset,
  clampSliderValue,
  formatDurationAccessible,
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../design-system/theme.js';
import {
  computeEqFrequencyResponseCurve,
  detectAudioPlatformCapabilities,
  mapInteractiveEqDragToParameters,
  type ResolvedAudioGraphSpec,
  resolveInteractiveEqNode,
  WebAudioEffectsController,
} from './effects-engine.js';
import {
  advanceQueueTrack,
  createEmptyQueueState,
  cycleRepeatMode,
  enqueueTrack,
  getCurrentQueueItem,
  moveQueueItem,
  peekNextQueueItem,
  playNextInQueue,
  type QueueItem,
  type QueueState,
  removeQueueItem,
  setQueueTracks,
  type StreamFormatProfile,
} from './queue.js';
import { loadPlayerPrefs, savePlayerPrefs } from '../prefs.js';

export interface PlayerContextValue {
  queue: QueueState;
  currentItem: QueueItem | null;
  isPlaying: boolean;
  /** Reads the live playback position without subscribing to per-tick updates. */
  getPositionSec: () => number;
  volumePercent: number;
  isMuted: boolean;
  streamFormat: StreamFormatProfile;
  replayGainEnabled: boolean;
  artworkTint: ArtworkTintPreset;
  isPlayerSheetOpen: boolean;
  setPlayerSheetOpen: (open: boolean) => void;
  playTrack: (
    track: Track,
    meta?: { artistCredit?: string; albumTitle?: string },
  ) => void;
  playTrackAtPosition: (
    track: Track,
    positionMs: number,
    meta?: { artistCredit?: string; albumTitle?: string },
  ) => void;
  playTrackList: (
    tracks: Track[],
    startIndex?: number,
    metaByTrackId?: Record<
      string,
      { artistCredit?: string; albumTitle?: string }
    >,
  ) => void;
  enqueue: (
    track: Track,
    meta?: { artistCredit?: string; albumTitle?: string },
  ) => void;
  playNext: (
    track: Track,
    meta?: { artistCredit?: string; albumTitle?: string },
  ) => void;
  togglePlayPause: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekToSeconds: (seconds: number) => void;
  setVolumePercent: (percent: number) => void;
  toggleMute: () => void;
  selectQueueIndex: (index: number) => void;
  removeFromQueue: (queueItemId: string) => void;
  moveInQueue: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setStreamFormat: (format: StreamFormatProfile) => void;
  setReplayGainEnabled: (enabled: boolean) => void;
  activePreset: AudioEffectPresetDefinition;
  activeCustomPresetId: string | null;
  effectIntensityPercent: number;
  isEffectBypassed: boolean;
  resolvedEffectSpec: ResolvedAudioGraphSpec;
  customPresets: CustomAudioPreset[];
  selectBuiltInPreset: (presetId: BuiltInAudioPresetId) => void;
  selectCustomPreset: (customPreset: CustomAudioPreset) => void;
  updatePresetParameter: (key: string, value: number) => void;
  resetPresetParameters: () => void;
  setEffectIntensityPercent: (percent: number) => void;
  toggleEffectBypass: () => void;
  syncFromJamState: (params: {
    tracks: Track[];
    currentIndex: number;
    isPlaying: boolean;
    serverPositionMs: number;
    elapsedSinceReceiptMs: number;
    playbackRate: number;
    forceSeek?: boolean;
  }) => JamDriftCorrectionResult | null;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export interface PlayerTimeValue {
  positionSec: number;
  durationSec: number;
}

const PlayerTimeContext = createContext<PlayerTimeValue>({
  positionSec: 0,
  durationSec: 0,
});

/** Subscribes to the per-tick playback clock; use only in components that render progress. */
export function usePlayerTime(): PlayerTimeValue {
  return useContext(PlayerTimeContext);
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayer must be used within a PlayerProvider');
  }
  return ctx;
}

export type FullscreenStageTab = 'now-playing' | 'lyrics' | 'queue' | 'effects';

export function resolveFullscreenStageLayout(tab: FullscreenStageTab): {
  hasSidePanel: boolean;
  activePanel: 'lyrics' | 'queue' | 'effects' | null;
} {
  if (tab === 'now-playing') {
    return { hasSidePanel: false, activePanel: null };
  }
  return { hasSidePanel: true, activePanel: tab };
}

export type EqPresetCategory = 'all' | 'atmosphere' | 'energy' | 'vintage';

const PRESET_STUDIO_META: Record<
  BuiltInAudioPresetId,
  {
    category: Exclude<EqPresetCategory, 'all'> | 'neutral';
    subtitleDe: string;
    badge: string;
  }
> = {
  off: {
    category: 'neutral',
    subtitleDe: 'Unverfälschter Referenzklang',
    badge: 'Flat 0 dB',
  },
  'bass-boost': {
    category: 'energy',
    subtitleDe: 'Tiefbass-Punch & Sub-Kompression',
    badge: '+Bass dB',
  },
  'slowed-reverb': {
    category: 'atmosphere',
    subtitleDe: 'Verlangsamt + weiter Konzerthall',
    badge: 'Slow + Hall',
  },
  nightcore: {
    category: 'energy',
    subtitleDe: 'Schnelleres Tempo & brillante Höhen',
    badge: 'Hi-Speed',
  },
  '8d-audio': {
    category: 'atmosphere',
    subtitleDe: '360° Stereo-Orbit (Kopfhörer)',
    badge: '3D Orbit',
  },
  'concert-hall': {
    category: 'atmosphere',
    subtitleDe: 'Akustischer Raum & Studio-Ambience',
    badge: 'Raumhall',
  },
  lofi: {
    category: 'vintage',
    subtitleDe: 'Warmer Bandfilter & Vinyl-Charakter',
    badge: 'Warm Tape',
  },
  vaporwave: {
    category: 'vintage',
    subtitleDe: '80s Chorus-Detune & tiefer Pitch',
    badge: '80s Lush',
  },
  underwater: {
    category: 'atmosphere',
    subtitleDe: 'Tiefpass-Filter & sanfte Resonanz',
    badge: 'Deep LPF',
  },
  'telephone-radio': {
    category: 'vintage',
    subtitleDe: 'Mitten-Bandpass & Röhren-Sättigung',
    badge: 'Radio Mid',
  },
  'mono-karaoke': {
    category: 'vintage',
    subtitleDe: 'Mitten-Absenkung für Karaoke-Mix',
    badge: 'Instrumental',
  },
  'manual-speed-pitch': {
    category: 'energy',
    subtitleDe: 'Freie Geschwindigkeit & Tonhöhe',
    badge: 'Custom Speed',
  },
};

export interface PlayerProviderProps {
  children: ReactNode;
  favoriteTrackIds: Set<string>;
  onToggleFavoriteTrack: (trackId: string) => void;
  onHistoryRecorded?: () => void;
}

export function PlayerProvider({
  children,
  favoriteTrackIds,
  onToggleFavoriteTrack,
  onHistoryRecorded,
}: PlayerProviderProps) {
  const { pushToast } = useToast();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const effectsControllerRef = useRef<WebAudioEffectsController | null>(null);
  if (!effectsControllerRef.current) {
    effectsControllerRef.current = new WebAudioEffectsController();
  }
  const scrobbledQueueItemIdRef = useRef<string | null>(null);
  const playingNowQueueItemIdRef = useRef<string | null>(null);
  const activeLyricLineRef = useRef<HTMLButtonElement | null>(null);

  const [queue, setQueue] = useState<QueueState>(() => createEmptyQueueState());
  const [isPlaying, setIsPlaying] = useState(false);
  const [positionSec, setPositionSecState] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const positionSecRef = useRef(0);
  const pendingSeekSecRef = useRef<number | null>(null);
  const hasHydratedPlayerStateRef = useRef(false);
  const queueStartedByUserRef = useRef(false);
  const jamSyncActiveRef = useRef(false);
  const lastProgressSavedAtRef = useRef(0);
  const lastSavedPlayerStateSigRef = useRef('');
  const setPositionSec = useCallback((seconds: number) => {
    positionSecRef.current = seconds;
    setPositionSecState(seconds);
  }, []);
  const getPositionSec = useCallback(() => {
    const audio = audioRef.current;
    return audio ? audio.currentTime : positionSecRef.current;
  }, []);
  const [initialPrefs] = useState(() => loadPlayerPrefs());
  const [volumePercent, setVolumeState] = useState(initialPrefs.volumePercent);
  const [isMuted, setIsMuted] = useState(initialPrefs.isMuted);
  const [streamFormat, setStreamFormat] = useState<StreamFormatProfile>(
    initialPrefs.streamFormat,
  );
  const [replayGainEnabled, setReplayGainEnabled] = useState(
    initialPrefs.replayGainEnabled,
  );

  useEffect(() => {
    savePlayerPrefs({
      volumePercent,
      isMuted,
      streamFormat,
      replayGainEnabled,
    });
  }, [volumePercent, isMuted, streamFormat, replayGainEnabled]);
  const [crossfadeSeconds, setCrossfadeSeconds] = useState(0);
  const [isPlayerSheetOpen, setPlayerSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<FullscreenStageTab>('now-playing');
  const [trackLyrics, setTrackLyrics] = useState<TrackLyrics | null>(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);

  // Real-time Web Audio Effect Preset State
  const [activePreset, setActivePreset] = useState<AudioEffectPresetDefinition>(
    () => getBuiltInAudioPresetEntry('off').defaultDefinition,
  );
  const [activeCustomPresetId, setActiveCustomPresetId] = useState<
    string | null
  >(null);
  const [effectIntensityPercent, setEffectIntensityPercentState] =
    useState(100);
  const [isEffectBypassed, setIsEffectBypassed] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomAudioPreset[]>([]);
  const [customPresetNameInput, setCustomPresetNameInput] = useState('');
  const [editingCustomPresetId, setEditingCustomPresetId] = useState<
    string | null
  >(null);
  const [editingCustomPresetName, setEditingCustomPresetName] = useState('');
  const [renderOutputFormat, setRenderOutputFormat] = useState<
    'mp3' | 'flac' | 'wav' | 'opus' | 'aac'
  >('mp3');
  const [isSavingCustomPreset, setIsSavingCustomPreset] = useState(false);
  const [foregroundOnlyFallback] = useState(true);
  const [isBackgrounded, setIsBackgrounded] = useState(false);
  const [eqSubTab, setEqSubTab] = useState<'sound' | 'faders' | 'export'>(
    'sound',
  );
  const [eqCategory, setEqCategory] = useState<EqPresetCategory>('all');
  const [isDraggingEqNode, setIsDraggingEqNode] = useState(false);
  const [dragPointerNorm, setDragPointerNorm] = useState<{
    normX: number;
    normY: number;
  } | null>(null);
  const [spectrumBars, setSpectrumBars] = useState<number[]>(() =>
    new Array<number>(32).fill(0),
  );
  const eqStageRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!isPlayerSheetOpen || sheetTab !== 'effects' || !isPlaying) {
      return;
    }
    let rafId = 0;
    let lastTick = 0;
    const tick = (now: number) => {
      if (now - lastTick >= 45) {
        lastTick = now;
        const controller = effectsControllerRef.current;
        if (controller) {
          setSpectrumBars(Array.from(controller.sampleSpectrumBars(32)));
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlayerSheetOpen, sheetTab, isPlaying]);

  const applyEqStagePointer = useCallback(
    (clientX: number, clientY: number) => {
      const svg = eqStageRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const padX = 24;
      const padY = 18;
      const plotW = 372;
      const plotH = 120;

      let svgX = ((clientX - rect.left) / rect.width) * 420;
      let svgY = ((clientY - rect.top) / rect.height) * 156;
      const ctm = svg.getScreenCTM?.();
      if (ctm && ctm.a !== 0 && ctm.d !== 0) {
        const inv = ctm.inverse();
        svgX = clientX * inv.a + clientY * inv.c + inv.e;
        svgY = clientX * inv.b + clientY * inv.d + inv.f;
      }

      const normX = Math.max(0, Math.min(1, (svgX - padX) / plotW));
      const normY = Math.max(0, Math.min(1, (svgY - padY) / plotH));
      setDragPointerNorm({ normX, normY });
      void effectsControllerRef.current?.resumeOnGesture();
      setActivePreset((prev) => {
        const baseDef =
          prev.presetId === 'off'
            ? getBuiltInAudioPresetEntry('bass-boost').defaultDefinition
            : prev;
        const mapped = mapInteractiveEqDragToParameters(
          baseDef.presetId,
          normX,
          normY,
        );
        return normalizeAudioPresetDefinition({
          ...baseDef,
          presetId: mapped.targetPresetId,
          parameters: {
            ...baseDef.parameters,
            ...mapped.updates,
          },
        });
      });
      setActiveCustomPresetId(null);
      setIsEffectBypassed(false);
    },
    [],
  );

  const platformCaps = useMemo(() => detectAudioPlatformCapabilities(), []);

  const currentItem = useMemo(() => getCurrentQueueItem(queue), [queue]);
  const nextItem = useMemo(() => peekNextQueueItem(queue), [queue]);

  const artworkTint = useMemo<ArtworkTintPreset>(() => {
    if (!currentItem) return 'amber';
    return resolveArtworkTintFromString(
      `${currentItem.track.title}-${currentItem.albumTitle ?? currentItem.track.albumId ?? ''}`,
    );
  }, [currentItem]);

  // Load user-saved custom audio presets on mount
  const refreshCustomPresets = useCallback(() => {
    void sonoraApi
      .listAudioPresets()
      .then((res) => {
        setCustomPresets(res.customPresets);
      })
      .catch(() => {
        // Ignore if unauthenticated during initial setup screen
      });
  }, []);

  useEffect(() => {
    refreshCustomPresets();
  }, [refreshCustomPresets]);

  // Monitor page visibility for iOS / background foreground-only fallback
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      const hidden = document.visibilityState === 'hidden';
      setIsBackgrounded(hidden);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const effectiveBypass =
    isEffectBypassed ||
    (foregroundOnlyFallback &&
      isBackgrounded &&
      platformCaps.backgroundAudioContextRisk);

  // Apply Web Audio preset graph & MediaElement playbackRate / preservesPitch
  const resolvedEffectSpec = useMemo(() => {
    const controller = effectsControllerRef.current;
    const rgMeta = {
      enabled: replayGainEnabled,
      trackGainDb: currentItem?.track.replaygainTrackGain ?? null,
      trackPeak: currentItem?.track.replaygainTrackPeak ?? null,
    };
    const masterVol = clampSliderValue(volumePercent, 0, 100) / 100;
    if (controller) {
      return controller.applyPreset(
        activePreset,
        {
          intensity: clampSliderValue(effectIntensityPercent, 0, 100) / 100,
          bypass: effectiveBypass,
          masterVolume: masterVol,
          muted: isMuted,
          replayGain: rgMeta,
        },
        [audioRef.current, preloadAudioRef.current],
      );
    }
    return {
      presetId: activePreset.presetId,
      name: activePreset.name,
      bypassed: true,
      intensity: 1,
      playbackRate: 1,
      preservesPitch: true,
      requiresHeadphonesHint: false,
      approximateLabel: null,
      highpassHz: 20,
      lowpassHz: 20000,
      lowShelfHz: 85,
      lowShelfGainDb: 0,
      highShelfHz: 6500,
      highShelfGainDb: 0,
      filterLfoRateHz: 0,
      filterLfoDepthHz: 0,
      saturationDrive: 0,
      bitDepth: 16,
      downsampleFactor: 1,
      modDelayBaseMs: 0,
      modDelayRateHz: 0,
      modDelayDepthMs: 0,
      modDelayMix: 0,
      stereoWidth: 1,
      vocalReduction: 0,
      bassAnchorHz: 140,
      panRotationHz: 0,
      panDepth: 0,
      reverbWetMix: 0,
      reverbDecaySec: 2,
      reverbDampingHz: 6000,
      reverbPreDelayMs: 12,
      crackleLevel: 0,
      compressorEnabled: false,
      compressorThresholdDb: -18,
      compressorRatio: 1,
      makeupLinearGain: 1,
      replayGainLinear: 1,
      outputGainLinear: masterVol,
      limiter: {
        thresholdDb: -1,
        kneeDb: 0,
        ratio: 20,
        attackSec: 0.001,
        releaseSec: 0.08,
      },
    };
  }, [
    activePreset,
    currentItem,
    effectIntensityPercent,
    effectiveBypass,
    isMuted,
    replayGainEnabled,
    volumePercent,
  ]);

  // Attach primary & secondary <audio> elements to WebAudioEffectsController and sync state
  useEffect(() => {
    const controller = effectsControllerRef.current;
    if (!controller) return;
    controller.attachMediaElements(audioRef.current, preloadAudioRef.current);
    controller.applyPreset(
      activePreset,
      {
        intensity: clampSliderValue(effectIntensityPercent, 0, 100) / 100,
        bypass: effectiveBypass,
        masterVolume: clampSliderValue(volumePercent, 0, 100) / 100,
        muted: isMuted,
        replayGain: {
          enabled: replayGainEnabled,
          trackGainDb: currentItem?.track.replaygainTrackGain ?? null,
          trackPeak: currentItem?.track.replaygainTrackPeak ?? null,
        },
      },
      [audioRef.current, preloadAudioRef.current],
    );
  }, [
    activePreset,
    currentItem,
    effectIntensityPercent,
    effectiveBypass,
    isMuted,
    replayGainEnabled,
    volumePercent,
  ]);

  // Resume AudioContext on active playback; suspend after idle timeout when paused
  useEffect(() => {
    const controller = effectsControllerRef.current;
    if (!controller) return;
    if (isPlaying) {
      void controller.resumeOnGesture();
    } else {
      controller.scheduleIdleSuspend(15000);
    }
  }, [isPlaying]);

  useEffect(() => {
    if (audioRef.current) {
      const ctxState = effectsControllerRef.current?.getAudioContextState();
      if (ctxState === 'uninitialized') {
        audioRef.current.volume = Math.min(
          1,
          Math.max(0, resolvedEffectSpec.outputGainLinear),
        );
      } else {
        // Master gain node inside Web Audio graph handles ReplayGain + makeup + volume
        audioRef.current.volume = 1;
      }
      audioRef.current.muted = isMuted;
    }
  }, [isMuted, resolvedEffectSpec.outputGainLinear]);

  const buildTrackStreamUrl = useCallback(
    (trackId: string, format: StreamFormatProfile): string => {
      if (format === 'raw') {
        return sonoraApi.getStreamUrl(trackId, {
          format: 'raw',
          maxBitrate: 9216,
        });
      }
      const defaultBitrate = format === 'opus' ? 512 : 320;
      return sonoraApi.getStreamUrl(trackId, {
        format,
        maxBitrate: defaultBitrate,
      });
    },
    [],
  );

  const lastLoadedTrackKeyRef = useRef<string | null>(null);

  // Sync primary audio source ONLY when currentItem or streamFormat changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentItem) {
      lastLoadedTrackKeyRef.current = null;
      audio.pause();
      audio.removeAttribute('src');
      setPositionSec(0);
      setDurationSec(0);
      setIsPlaying(false);
      return;
    }

    const fallbackDuration = Math.max(
      1,
      Math.round(currentItem.track.durationMs / 1000),
    );
    setDurationSec(fallbackDuration);

    const streamUrl = buildTrackStreamUrl(currentItem.track.id, streamFormat);
    const loadKey = `${currentItem.queueItemId}:${streamUrl}`;
    const targetHref = new URL(streamUrl, window.location.origin).href;

    if (lastLoadedTrackKeyRef.current !== loadKey || audio.src !== targetHref) {
      lastLoadedTrackKeyRef.current = loadKey;
      setPositionSec(Math.floor(pendingSeekSecRef.current ?? 0));
      audio.src = streamUrl;
      audio.load();
    }
  }, [buildTrackStreamUrl, currentItem, setPositionSec, streamFormat]);

  // Sync play/pause element state separately so pausing/resuming never resets position
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentItem) return;

    if (isPlaying) {
      if (audio.paused) {
        void audio.play().catch(() => {
          setIsPlaying(false);
        });
      }
    } else if (!audio.paused) {
      audio.pause();
    }
  }, [currentItem, isPlaying, streamFormat]);

  // Gapless preloading of the next track in queue
  useEffect(() => {
    const preload = preloadAudioRef.current;
    if (!preload) return;
    if (
      !nextItem ||
      (currentItem && nextItem.track.id === currentItem.track.id)
    ) {
      preload.removeAttribute('src');
      return;
    }
    const nextUrl = buildTrackStreamUrl(nextItem.track.id, streamFormat);
    preload.src = nextUrl;
    preload.load();
  }, [buildTrackStreamUrl, currentItem, nextItem, streamFormat]);

  // Fetch synchronized/plain lyrics when current track changes
  const loadCurrentTrackLyrics = useCallback(
    (trackId: string, refresh = false) => {
      setIsLoadingLyrics(true);
      void sonoraApi
        .getTrackLyrics(trackId, refresh)
        .then((res) => {
          setTrackLyrics(res.lyrics);
        })
        .catch(() => {
          setTrackLyrics(null);
        })
        .finally(() => {
          setIsLoadingLyrics(false);
        });
    },
    [],
  );

  useEffect(() => {
    if (!currentItem) {
      setTrackLyrics(null);
      setIsLoadingLyrics(false);
      return;
    }
    loadCurrentTrackLyrics(currentItem.track.id, false);
  }, [currentItem, loadCurrentTrackLyrics]);

  // Dispatch ListenBrainz playing_now notification once per queue item when playing
  useEffect(() => {
    if (!currentItem || !isPlaying) return;
    if (playingNowQueueItemIdRef.current === currentItem.queueItemId) return;
    playingNowQueueItemIdRef.current = currentItem.queueItemId;
    void sonoraApi.submitScrobblePlayingNow(currentItem.track.id).catch(() => {
      // Non-fatal if ListenBrainz is disabled or offline
    });
  }, [currentItem, isPlaying]);

  const activeLyricIndex = useMemo(() => {
    if (
      !trackLyrics ||
      !trackLyrics.isSynced ||
      trackLyrics.lines.length === 0
    ) {
      return -1;
    }
    const posMs = positionSec * 1000;
    let activeIdx = -1;
    for (let i = 0; i < trackLyrics.lines.length; i += 1) {
      const line = trackLyrics.lines[i];
      if (line && line.timeMs <= posMs) {
        activeIdx = i;
      } else {
        break;
      }
    }
    return activeIdx;
  }, [positionSec, trackLyrics]);

  useEffect(() => {
    if (sheetTab === 'lyrics' && activeLyricLineRef.current) {
      activeLyricLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLyricIndex, sheetTab]);

  useEffect(() => {
    if (!isPlayerSheetOpen || typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPlayerSheetOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPlayerSheetOpen]);

  // Scrobble / Play History recording
  const recordScrobble = useCallback(
    (item: QueueItem, completed: boolean, posMs: number) => {
      if (scrobbledQueueItemIdRef.current === item.queueItemId && !completed) {
        return;
      }
      scrobbledQueueItemIdRef.current = item.queueItemId;
      void sonoraApi
        .recordPlay({
          trackId: item.track.id,
          completed,
          positionMs: Math.max(0, Math.round(posMs)),
          clientName: 'Sonora Web PWA',
        })
        .then(() => {
          onHistoryRecorded?.();
        })
        .catch(() => {
          // Ignore transient offline scrobble error
        });
    },
    [onHistoryRecorded],
  );

  const flushPlaybackProgress = useCallback(
    (item: QueueItem | null, posMs: number, notifyHistory = false) => {
      if (!item || jamSyncActiveRef.current) return;
      const clampedPosMs = Math.max(0, Math.round(posMs));
      const durMs = Math.max(
        clampedPosMs,
        item.track.durationMs > 0
          ? item.track.durationMs
          : Math.round(durationSec * 1000),
      );
      lastProgressSavedAtRef.current = Date.now();
      void sonoraApi
        .savePlaybackProgress({
          trackId: item.track.id,
          positionMs: clampedPosMs,
          durationMs: durMs,
        })
        .then(() => {
          if (notifyHistory) {
            onHistoryRecorded?.();
          }
        })
        .catch(() => {
          // Ignore transient offline progress errors
        });
    },
    [durationSec, onHistoryRecorded],
  );

  const persistPlayerQueueState = useCallback(
    (force = false) => {
      if (!hasHydratedPlayerStateRef.current || jamSyncActiveRef.current) {
        return;
      }
      const queueTrackIds = queue.items
        .map((item) => item.track.id)
        .slice(0, 500);
      const currentTrackId = currentItem ? currentItem.track.id : null;
      const posMs = Math.max(
        0,
        Math.round(
          (audioRef.current?.currentTime ?? positionSecRef.current) * 1000,
        ),
      );
      const sig = `${currentTrackId ?? 'none'}|${queueTrackIds.join(',')}|${String(Math.floor(posMs / 2000))}`;
      if (!force && lastSavedPlayerStateSigRef.current === sig) {
        return;
      }
      lastSavedPlayerStateSigRef.current = sig;
      void sonoraApi
        .savePlayerState({
          currentTrackId,
          positionMs: posMs,
          queueTrackIds,
          clientName: 'Sonora Web PWA',
        })
        .catch(() => {
          // Ignore transient offline player-state save errors
        });
    },
    [currentItem, queue.items],
  );

  // Hydrate last cross-device queue & position once on authenticated mount (paused, never autoplay)
  useEffect(() => {
    let cancelled = false;
    void sonoraApi
      .getPlayerState()
      .then((state) => {
        if (cancelled) return;
        hasHydratedPlayerStateRef.current = true;
        if (queueStartedByUserRef.current || state.queueTracks.length === 0) {
          return;
        }
        const targetIdx = state.currentTrackId
          ? Math.max(
              0,
              state.queueTracks.findIndex((t) => t.id === state.currentTrackId),
            )
          : 0;
        const resumeSec = Math.max(0, state.positionMs / 1000);
        const hydratedSig = `${state.queueTracks[targetIdx]?.id ?? 'none'}|${state.queueTracks
          .map((t) => t.id)
          .slice(0, 500)
          .join(
            ',',
          )}|${String(Math.floor(Math.max(0, state.positionMs) / 2000))}`;
        lastSavedPlayerStateSigRef.current = hydratedSig;
        pendingSeekSecRef.current = resumeSec > 0 ? resumeSec : null;
        setPositionSec(Math.floor(resumeSec));
        setQueue((prev) =>
          prev.items.length > 0
            ? prev
            : setQueueTracks(prev, state.queueTracks, targetIdx),
        );
        setIsPlaying(false);
      })
      .catch(() => {
        hasHydratedPlayerStateRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [setPositionSec]);

  // Debounced cross-device queue persistence on queue / track changes
  useEffect(() => {
    if (!hasHydratedPlayerStateRef.current || jamSyncActiveRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      persistPlayerQueueState(false);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [currentItem, persistPlayerQueueState, queue.items]);

  // Flush exact progress & queue state when switching away or closing app
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    const flushOnHide = () => {
      if (jamSyncActiveRef.current) return;
      if (currentItem) {
        const posMs = Math.max(
          0,
          Math.round(
            (audioRef.current?.currentTime ?? positionSecRef.current) * 1000,
          ),
        );
        if (posMs >= 1000) {
          flushPlaybackProgress(currentItem, posMs, false);
        }
      }
      persistPlayerQueueState(true);
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnHide();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('pagehide', flushOnHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('pagehide', flushOnHide);
    };
  }, [currentItem, flushPlaybackProgress, persistPlayerQueueState]);

  const playTrack = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      pendingSeekSecRef.current = null;
      setQueue((prev) =>
        setQueueTracks(
          prev,
          [track],
          0,
          meta ? { [track.id]: meta } : undefined,
        ),
      );
      setIsPlaying(true);
    },
    [],
  );

  const playTrackAtPosition = useCallback(
    (
      track: Track,
      positionMs: number,
      meta?: { artistCredit?: string; albumTitle?: string },
    ) => {
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      const targetSec = Math.max(0, positionMs / 1000);
      pendingSeekSecRef.current = targetSec > 0 ? targetSec : null;
      setPositionSec(Math.floor(targetSec));
      setQueue((prev) =>
        setQueueTracks(
          prev,
          [track],
          0,
          meta ? { [track.id]: meta } : undefined,
        ),
      );
      setIsPlaying(true);
    },
    [setPositionSec],
  );

  const playTrackList = useCallback(
    (
      tracks: Track[],
      startIndex = 0,
      metaByTrackId?: Record<
        string,
        { artistCredit?: string; albumTitle?: string }
      >,
    ) => {
      if (tracks.length === 0) return;
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      pendingSeekSecRef.current = null;
      setQueue((prev) =>
        setQueueTracks(prev, tracks, startIndex, metaByTrackId),
      );
      setIsPlaying(true);
    },
    [],
  );

  const enqueue = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      setQueue((prev) => {
        const next = enqueueTrack(prev, track, meta);
        if (prev.items.length === 0) {
          setIsPlaying(true);
        }
        return next;
      });
      pushToast(`„${track.title}“ zur Warteschlange hinzugefügt`, 'info');
    },
    [pushToast],
  );

  const playNext = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      setQueue((prev) => {
        const next = playNextInQueue(prev, track, meta);
        if (prev.items.length === 0) {
          setIsPlaying(true);
        }
        return next;
      });
      pushToast(`„${track.title}“ läuft als Nächstes`, 'info');
    },
    [pushToast],
  );

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!currentItem || !audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      setIsPlaying(true);
      void audio.play().catch(() => {
        setIsPlaying(false);
      });
    }
  }, [currentItem, isPlaying]);

  const nextTrack = useCallback(() => {
    pendingSeekSecRef.current = null;
    setQueue((prev) => {
      const { state, wrappedOrStopped } = advanceQueueTrack(prev, 'next');
      if (wrappedOrStopped) {
        setIsPlaying(false);
      } else {
        setIsPlaying(true);
      }
      return state;
    });
  }, []);

  const prevTrack = useCallback(() => {
    pendingSeekSecRef.current = null;
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setPositionSec(0);
      return;
    }
    setQueue((prev) => {
      const { state } = advanceQueueTrack(prev, 'prev');
      setIsPlaying(true);
      return state;
    });
  }, [setPositionSec]);

  const seekToSeconds = useCallback(
    (seconds: number) => {
      pendingSeekSecRef.current = null;
      const clamped = clampSliderValue(seconds, 0, Math.max(1, durationSec));
      setPositionSec(clamped);
      if (audioRef.current) {
        audioRef.current.currentTime = clamped;
      }
    },
    [durationSec, setPositionSec],
  );

  const setVolumePercent = useCallback((percent: number) => {
    const clamped = clampSliderValue(percent, 0, 100);
    setVolumeState(clamped);
    if (clamped > 0) {
      setIsMuted(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const selectQueueIndex = useCallback((index: number) => {
    pendingSeekSecRef.current = null;
    queueStartedByUserRef.current = true;
    hasHydratedPlayerStateRef.current = true;
    jamSyncActiveRef.current = false;
    setQueue((prev) => {
      if (index < 0 || index >= prev.items.length) return prev;
      return { ...prev, currentIndex: index };
    });
    setIsPlaying(true);
  }, []);

  const removeFromQueue = useCallback((queueItemId: string) => {
    setQueue((prev) => removeQueueItem(prev, queueItemId));
  }, []);

  const moveInQueue = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => moveQueueItem(prev, fromIndex, toIndex));
  }, []);

  const clearQueue = useCallback(() => {
    pendingSeekSecRef.current = null;
    queueStartedByUserRef.current = true;
    hasHydratedPlayerStateRef.current = true;
    jamSyncActiveRef.current = false;
    setQueue((prev) => ({ ...prev, items: [], currentIndex: -1 }));
    setIsPlaying(false);
  }, []);

  const toggleShuffle = useCallback(() => {
    setQueue((prev) => ({ ...prev, shuffle: !prev.shuffle }));
  }, []);

  const cycleRepeat = useCallback(() => {
    setQueue((prev) => ({ ...prev, repeat: cycleRepeatMode(prev.repeat) }));
  }, []);

  const selectBuiltInPreset = useCallback((presetId: BuiltInAudioPresetId) => {
    void effectsControllerRef.current?.resumeOnGesture();
    const entry = getBuiltInAudioPresetEntry(presetId);
    setActivePreset(entry.defaultDefinition);
    setActiveCustomPresetId(null);
    setIsEffectBypassed(false);
  }, []);

  const selectCustomPreset = useCallback((customPreset: CustomAudioPreset) => {
    void effectsControllerRef.current?.resumeOnGesture();
    setActivePreset(normalizeAudioPresetDefinition(customPreset.definition));
    setActiveCustomPresetId(customPreset.id);
    setIsEffectBypassed(false);
  }, []);

  const updatePresetParameter = useCallback((key: string, value: number) => {
    void effectsControllerRef.current?.resumeOnGesture();
    setActivePreset((prev) =>
      normalizeAudioPresetDefinition({
        ...prev,
        parameters: {
          ...prev.parameters,
          [key]: value,
        },
      }),
    );
  }, []);

  const resetPresetParameters = useCallback(() => {
    setActivePreset((prev) => {
      const entry = getBuiltInAudioPresetEntry(prev.presetId);
      return entry.defaultDefinition;
    });
    setActiveCustomPresetId(null);
  }, []);

  const setEffectIntensityPercent = useCallback((percent: number) => {
    setEffectIntensityPercentState(clampSliderValue(percent, 0, 100));
  }, []);

  const toggleEffectBypass = useCallback(() => {
    setIsEffectBypassed((prev) => !prev);
  }, []);

  const handleSaveCustomPreset = useCallback(() => {
    const trimmed =
      customPresetNameInput.trim() || `${activePreset.name} (Eigenes)`;
    setIsSavingCustomPreset(true);
    void sonoraApi
      .createCustomAudioPreset({
        name: trimmed,
        definition: {
          ...activePreset,
          name: trimmed,
        },
      })
      .then(({ preset }) => {
        setCustomPresets((prev) => [
          preset,
          ...prev.filter((p) => p.id !== preset.id),
        ]);
        setActiveCustomPresetId(preset.id);
        setActivePreset(preset.definition);
        setCustomPresetNameInput('');
        pushToast(`Klangprofil „${preset.name}“ gespeichert`, 'success');
      })
      .catch((err: unknown) => {
        pushToast(
          err instanceof Error
            ? err.message
            : 'Klangprofil konnte nicht gespeichert werden',
          'danger',
        );
      })
      .finally(() => {
        setIsSavingCustomPreset(false);
      });
  }, [activePreset, customPresetNameInput, pushToast]);

  const handleUpdateCustomPreset = useCallback(
    (presetId: string, newName: string) => {
      const cleanName = newName.trim();
      if (!cleanName) return;
      void sonoraApi
        .updateCustomAudioPreset(presetId, {
          name: cleanName,
          definition: {
            ...activePreset,
            name: cleanName,
          },
        })
        .then(({ preset }) => {
          setCustomPresets((prev) =>
            prev.map((item) => (item.id === preset.id ? preset : item)),
          );
          if (activeCustomPresetId === preset.id) {
            setActivePreset(preset.definition);
          }
          setEditingCustomPresetId(null);
          setEditingCustomPresetName('');
          pushToast(`Klangprofil „${preset.name}“ aktualisiert`, 'success');
        })
        .catch((err: unknown) => {
          pushToast(
            err instanceof Error
              ? err.message
              : 'Klangprofil konnte nicht aktualisiert werden',
            'danger',
          );
        });
    },
    [activeCustomPresetId, activePreset, pushToast],
  );

  const handleDeleteCustomPreset = useCallback(
    (preset: CustomAudioPreset) => {
      void sonoraApi
        .deleteCustomAudioPreset(preset.id)
        .then(() => {
          setCustomPresets((prev) => prev.filter((p) => p.id !== preset.id));
          if (activeCustomPresetId === preset.id) {
            setActiveCustomPresetId(null);
          }
          pushToast(`Klangprofil „${preset.name}“ entfernt`, 'info');
        })
        .catch((err: unknown) => {
          pushToast(
            err instanceof Error
              ? err.message
              : 'Klangprofil konnte nicht entfernt werden',
            'danger',
          );
        });
    },
    [activeCustomPresetId, pushToast],
  );

  const syncFromJamState = useCallback(
    (params: {
      tracks: Track[];
      currentIndex: number;
      isPlaying: boolean;
      serverPositionMs: number;
      elapsedSinceReceiptMs: number;
      playbackRate: number;
      forceSeek?: boolean;
    }): JamDriftCorrectionResult | null => {
      jamSyncActiveRef.current = true;
      queueStartedByUserRef.current = true;
      pendingSeekSecRef.current = null;
      if (params.tracks.length === 0) {
        setQueue((prev) => ({ ...prev, items: [], currentIndex: -1 }));
        setIsPlaying(false);
        return null;
      }

      const safeIndex = Math.min(
        Math.max(0, params.currentIndex),
        params.tracks.length - 1,
      );
      const targetTrack = params.tracks[safeIndex];
      let queueChanged = false;

      setQueue((prev) => {
        const sameIds =
          prev.items.length === params.tracks.length &&
          prev.items.every(
            (item, idx) => item.track.id === params.tracks[idx]?.id,
          );
        if (!sameIds) {
          queueChanged = true;
          return setQueueTracks(prev, params.tracks, safeIndex);
        }
        if (prev.currentIndex !== safeIndex) {
          queueChanged = true;
          return { ...prev, currentIndex: safeIndex };
        }
        return prev;
      });

      setIsPlaying(params.isPlaying);
      const audio = audioRef.current;
      const localPositionMs = audio
        ? Math.round(audio.currentTime * 1000)
        : Math.round(positionSecRef.current * 1000);

      const correction = calculateJamDriftCorrection({
        localPositionMs,
        serverPositionMs: params.serverPositionMs,
        elapsedSinceReceiptMs: params.elapsedSinceReceiptMs,
        isPlaying: params.isPlaying,
        playbackRate: params.playbackRate,
        trackDurationMs: targetTrack?.durationMs ?? null,
      });

      if (
        params.forceSeek ||
        queueChanged ||
        correction.action === 'hard_seek' ||
        correction.action === 'soft_seek'
      ) {
        const targetSec = Math.max(0, correction.expectedPositionMs / 1000);
        setPositionSec(Math.floor(targetSec));
        if (audio) {
          try {
            audio.currentTime = targetSec;
          } catch {
            // Audio metadata may still be loading
          }
        }
      }

      if (audio) {
        if (params.isPlaying && audio.paused) {
          void audio.play().catch(() => {
            // Browser autoplay policy if user hasn't interacted yet
          });
        } else if (!params.isPlaying && !audio.paused) {
          audio.pause();
        }
      }

      return correction;
    },
    [setPositionSec],
  );

  // Media Session API integration for lockscreen & hardware headphone controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    if (!currentItem) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    const coverUrl = currentItem.track.coverArtPath
      ? sonoraApi.getCoverUrl(currentItem.track.id, '512')
      : undefined;

    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: currentItem.track.title,
        artist: currentItem.artistCredit ?? 'Sonora Künstler',
        album: currentItem.albumTitle ?? 'Sonora Mediathek',
        artwork: coverUrl
          ? [{ src: coverUrl, sizes: '512x512', type: 'image/jpeg' }]
          : [],
      });
    }

    ms.playbackState = isPlaying ? 'playing' : 'paused';

    try {
      ms.setActionHandler('play', () => {
        togglePlayPause();
      });
      ms.setActionHandler('pause', () => {
        togglePlayPause();
      });
      ms.setActionHandler('previoustrack', () => {
        prevTrack();
      });
      ms.setActionHandler('nexttrack', () => {
        nextTrack();
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekToSeconds(details.seekTime);
        }
      });
    } catch {
      // Ignore unsupported mediaSession handlers on older browsers
    }
  }, [
    currentItem,
    isPlaying,
    nextTrack,
    prevTrack,
    seekToSeconds,
    togglePlayPause,
  ]);

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      currentItem,
      isPlaying,
      getPositionSec,
      volumePercent,
      isMuted,
      streamFormat,
      replayGainEnabled,
      artworkTint,
      isPlayerSheetOpen,
      setPlayerSheetOpen,
      playTrack,
      playTrackAtPosition,
      playTrackList,
      enqueue,
      playNext,
      togglePlayPause,
      nextTrack,
      prevTrack,
      seekToSeconds,
      setVolumePercent,
      toggleMute,
      selectQueueIndex,
      removeFromQueue,
      moveInQueue,
      clearQueue,
      toggleShuffle,
      cycleRepeat,
      setStreamFormat,
      setReplayGainEnabled,
      activePreset,
      activeCustomPresetId,
      effectIntensityPercent,
      isEffectBypassed,
      resolvedEffectSpec,
      customPresets,
      selectBuiltInPreset,
      selectCustomPreset,
      updatePresetParameter,
      resetPresetParameters,
      setEffectIntensityPercent,
      toggleEffectBypass,
      syncFromJamState,
    }),
    [
      activeCustomPresetId,
      activePreset,
      artworkTint,
      clearQueue,
      currentItem,
      customPresets,
      cycleRepeat,
      effectIntensityPercent,
      enqueue,
      isEffectBypassed,
      isMuted,
      isPlayerSheetOpen,
      isPlaying,
      moveInQueue,
      nextTrack,
      playNext,
      playTrack,
      playTrackAtPosition,
      getPositionSec,
      playTrackList,
      prevTrack,
      queue,
      removeFromQueue,
      replayGainEnabled,
      resetPresetParameters,
      resolvedEffectSpec,
      seekToSeconds,
      selectBuiltInPreset,
      selectCustomPreset,
      selectQueueIndex,
      setEffectIntensityPercent,
      setVolumePercent,
      streamFormat,
      syncFromJamState,
      toggleEffectBypass,
      toggleMute,
      togglePlayPause,
      toggleShuffle,
      updatePresetParameter,
      volumePercent,
    ],
  );

  const timeValue = useMemo<PlayerTimeValue>(
    () => ({ positionSec, durationSec }),
    [positionSec, durationSec],
  );

  const isCurrentStarred = currentItem
    ? favoriteTrackIds.has(currentItem.track.id)
    : false;

  const applyPendingSeekToElement = (el: HTMLAudioElement) => {
    const pendingSeek = pendingSeekSecRef.current;
    if (pendingSeek === null) return;
    const maxDur =
      Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : currentItem
          ? Math.max(1, currentItem.track.durationMs / 1000)
          : Math.max(1, durationSec);
    const clamped = clampSliderValue(pendingSeek, 0, Math.max(0, maxDur - 0.5));
    try {
      el.currentTime = clamped;
      pendingSeekSecRef.current = null;
      setPositionSec(Math.floor(clamped));
    } catch {
      // Retry when audio buffer becomes seekable on canplay
    }
  };

  return (
    <PlayerContext.Provider value={value}>
      <PlayerTimeContext.Provider value={timeValue}>
        {/* Primary & Gapless Preload Audio Elements */}
        <audio
          ref={audioRef}
          preload="auto"
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            const sec = Math.floor(el.currentTime);
            setPositionSec(sec);
            if (
              currentItem &&
              durationSec > 0 &&
              el.currentTime >= Math.min(30, durationSec * 0.5)
            ) {
              recordScrobble(currentItem, false, el.currentTime * 1000);
            }
            if (
              currentItem &&
              !jamSyncActiveRef.current &&
              el.currentTime >= 2 &&
              Date.now() - lastProgressSavedAtRef.current >= 10_000
            ) {
              flushPlaybackProgress(currentItem, el.currentTime * 1000, false);
            }
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setDurationSec(Math.max(1, Math.round(el.duration)));
            }
            applyPendingSeekToElement(el);
          }}
          onCanPlay={(e) => {
            applyPendingSeekToElement(e.currentTarget);
          }}
          onPlay={() => {
            setIsPlaying(true);
          }}
          onPause={() => {
            setIsPlaying(false);
            if (currentItem && !jamSyncActiveRef.current) {
              const posMs = Math.max(
                0,
                Math.round(
                  (audioRef.current?.currentTime ?? positionSecRef.current) *
                    1000,
                ),
              );
              if (posMs >= 1000) {
                flushPlaybackProgress(currentItem, posMs, true);
              }
              persistPlayerQueueState(true);
            }
          }}
          onEnded={() => {
            if (currentItem) {
              const completedMs =
                currentItem.track.durationMs || durationSec * 1000;
              recordScrobble(currentItem, true, completedMs);
              flushPlaybackProgress(currentItem, completedMs, true);
            }
            if (queue.repeat === 'one' && audioRef.current) {
              audioRef.current.currentTime = 0;
              void audioRef.current.play().catch(() => {
                setIsPlaying(false);
              });
              return;
            }
            setQueue((prev) => {
              const { state, wrappedOrStopped } = advanceQueueTrack(
                prev,
                'next',
                { autoEnded: true },
              );
              if (wrappedOrStopped) {
                setIsPlaying(false);
              } else {
                setIsPlaying(true);
              }
              return state;
            });
          }}
        />
        <audio ref={preloadAudioRef} preload="auto" className="hidden" />

        {children}

        {/* Persistent Fixed Bottom Apple Music Liquid Glass Player Bar */}
        <footer
          aria-label="Kompakt-Audioplayer"
          className="sn-mini-player fixed bottom-0 left-0 right-0 min-h-20 z-50 px-4 sm:px-8 flex items-center justify-between gap-4"
          data-art-tint={artworkTint}
        >
          {currentItem ? (
            <>
              {/* Left: Artwork & Track Identity */}
              <div className="flex items-center gap-3.5 min-w-0 flex-1 sm:w-1/4 sm:flex-none">
                <button
                  type="button"
                  onClick={() => {
                    setPlayerSheetOpen(true);
                  }}
                  className="sn-row-btn flex min-w-0 flex-1 items-center gap-3.5 rounded-xl text-left cursor-pointer group"
                  aria-label={`Vollbildplayer öffnen für ${currentItem.track.title}`}
                >
                  <Cover
                    title={currentItem.track.title}
                    subtitle={currentItem.artistCredit ?? 'Sonora Studio'}
                    src={
                      currentItem.track.coverArtPath
                        ? sonoraApi.getCoverUrl(currentItem.track.id, '128')
                        : null
                    }
                    tint={artworkTint}
                    size="sm"
                    className="w-12 h-12 rounded-[10px] shrink-0 shadow-md group-hover:scale-[1.03] transition-transform"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {isPlaying ? (
                        <span
                          className="inline-flex items-end gap-0.5 h-3 shrink-0"
                          aria-hidden="true"
                        >
                          <span className="w-0.5 bg-brand eq-bar-1 rounded-full" />
                          <span className="w-0.5 bg-brand eq-bar-2 rounded-full" />
                          <span className="w-0.5 bg-brand eq-bar-3 rounded-full" />
                        </span>
                      ) : null}
                      <h4 className="font-semibold text-white text-[13px] truncate group-hover:text-brand transition-colors">
                        {currentItem.track.title}
                      </h4>
                      {streamFormat === 'raw' &&
                      isTrackHiRes(currentItem.track) ? (
                        <HiResBadge
                          active={isPlaying}
                          label="HI-RES"
                          detail={formatTrackHiResBadge(currentItem.track)}
                        />
                      ) : null}
                    </div>
                    <p className="text-[12px] text-studio-muted truncate">
                      {currentItem.artistCredit ?? 'Künstler'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={
                    isCurrentStarred
                      ? `${currentItem.track.title} aus den Favoriten entfernen`
                      : `${currentItem.track.title} zu den Favoriten hinzufügen`
                  }
                  onClick={() => {
                    onToggleFavoriteTrack(currentItem.track.id);
                  }}
                  className={`sn-hide-mobile transition shrink-0 ml-1 cursor-pointer ${
                    isCurrentStarred
                      ? 'text-brand hover:text-brand-hover'
                      : 'text-studio-muted hover:text-white'
                  }`}
                >
                  <svg
                    className="w-4 h-4 fill-current"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                  </svg>
                </button>
              </div>

              {/* Center: Apple Music Transport & Scrubber */}
              <div className="flex flex-col items-center max-w-xl shrink-0 sm:flex-1 px-1 sm:px-4">
                <div className="flex items-center gap-4 sm:gap-6 mb-0 sm:mb-1.5">
                  <button
                    type="button"
                    aria-label="Zufallswiedergabe umschalten"
                    onClick={toggleShuffle}
                    className={`hidden sm:inline-flex transition cursor-pointer ${
                      queue.shuffle
                        ? 'text-brand'
                        : 'text-studio-muted hover:text-white'
                    }`}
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
                        d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
                      />
                    </svg>
                  </button>

                  <button
                    type="button"
                    aria-label="Vorheriger Titel"
                    onClick={prevTrack}
                    className="hidden sm:inline-flex text-studio-light hover:text-white transition cursor-pointer"
                  >
                    <svg
                      className="w-5 h-5 fill-current"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    aria-label={
                      isPlaying
                        ? `${currentItem.track.title} pausieren`
                        : `${currentItem.track.title} abspielen`
                    }
                    onClick={togglePlayPause}
                    className="w-9 h-9 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:scale-105 active:scale-95 transition-all duration-200 flex items-center justify-center shadow-md cursor-pointer"
                  >
                    {isPlaying ? (
                      <svg
                        className="w-4 h-4 fill-current"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                      </svg>
                    ) : (
                      <svg
                        className="w-4 h-4 fill-current ml-0.5"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label="Nächster Titel"
                    onClick={nextTrack}
                    className="text-studio-light hover:text-white transition cursor-pointer"
                  >
                    <svg
                      className="w-5 h-5 fill-current"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    aria-label="Wiederholungsmodus wechseln"
                    onClick={cycleRepeat}
                    className={`hidden sm:inline-flex transition cursor-pointer ${
                      queue.repeat !== 'off'
                        ? 'text-brand'
                        : 'text-studio-muted hover:text-white'
                    }`}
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
                        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                      />
                    </svg>
                  </button>
                </div>

                <div className="hidden sm:flex w-full items-center gap-2.5">
                  <span className="text-[11px] font-medium tabular-nums text-studio-muted w-8 text-right">
                    {formatDurationSeconds(positionSec)}
                  </span>
                  <div className="relative flex-1 flex items-center">
                    <input
                      type="range"
                      aria-label="Wiedergabeposition"
                      min={0}
                      max={Math.max(1, durationSec)}
                      step={1}
                      value={clampSliderValue(
                        positionSec,
                        0,
                        Math.max(1, durationSec),
                      )}
                      onChange={(e) => {
                        seekToSeconds(Number(e.target.value));
                      }}
                      className="w-full h-1 bg-white/15 rounded-full appearance-none cursor-pointer accent-white hover:accent-brand"
                    />
                  </div>
                  <span className="text-[11px] font-medium tabular-nums text-studio-muted w-8">
                    {formatDurationSeconds(durationSec)}
                  </span>
                </div>
              </div>

              {/* Right: Hi-Res / Lossless Pill, Volume & Full-Screen Toggle */}
              <div className="flex items-center justify-end gap-3 sm:w-1/4 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSheetTab('effects');
                    setPlayerSheetOpen(true);
                  }}
                  title="Hi-Res Audio & Klang-Qualität"
                  className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-bold tracking-wider uppercase transition cursor-pointer ${
                    isPlaying &&
                    streamFormat === 'raw' &&
                    isTrackHiRes(currentItem.track)
                      ? 'sn-hires-badge--active sn-hires-active'
                      : 'sn-hires-badge'
                  }`}
                >
                  <svg
                    className={`w-3.5 h-3.5 ${
                      isPlaying &&
                      streamFormat === 'raw' &&
                      isTrackHiRes(currentItem.track)
                        ? 'sn-hires-wave'
                        : ''
                    }`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M2 12c2.5-4 5.5-4 8 0s5.5 4 8 0 4-4 4-4"
                    />
                  </svg>
                  <span>
                    {activePreset.presetId !== 'off' && !isEffectBypassed
                      ? getBuiltInAudioPresetEntry(activePreset.presetId)
                          .shortLabel
                      : streamFormat === 'raw' &&
                          isTrackHiRes(currentItem.track)
                        ? formatTrackHiResBadge(currentItem.track)
                        : streamFormat === 'opus'
                          ? 'OPUS 512K'
                          : `${streamFormat.toUpperCase()} 320K`}
                  </span>
                </button>

                <div className="hidden xl:inline-flex items-center gap-1 rounded-full bg-white/[0.05] border border-white/[0.08] p-0.5">
                  <button
                    type="button"
                    aria-label="Lyrics im Vollbild öffnen"
                    title="Lyrics anzeigen"
                    onClick={() => {
                      setSheetTab('lyrics');
                      setPlayerSheetOpen(true);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      isPlayerSheetOpen && sheetTab === 'lyrics'
                        ? 'bg-brand text-white'
                        : 'text-studio-muted hover:text-white'
                    }`}
                  >
                    Lyrics
                  </button>
                  <button
                    type="button"
                    aria-label="Warteschlange im Vollbild öffnen"
                    title="Warteschlange anzeigen"
                    onClick={() => {
                      setSheetTab('queue');
                      setPlayerSheetOpen(true);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      isPlayerSheetOpen && sheetTab === 'queue'
                        ? 'bg-brand text-white'
                        : 'text-studio-muted hover:text-white'
                    }`}
                  >
                    Liste ({String(queue.items.length)})
                  </button>
                  <button
                    type="button"
                    aria-label="Klang & EQ im Vollbild öffnen"
                    title="Klang & EQ öffnen"
                    onClick={() => {
                      setSheetTab('effects');
                      setPlayerSheetOpen(true);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                      isPlayerSheetOpen && sheetTab === 'effects'
                        ? 'bg-brand text-white'
                        : 'text-studio-muted hover:text-white'
                    }`}
                  >
                    EQ
                  </button>
                </div>

                <div className="hidden lg:flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={isMuted ? 'Ton einschalten' : 'Stummschalten'}
                    onClick={toggleMute}
                    className="text-studio-muted hover:text-white transition cursor-pointer"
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
                        d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                      />
                    </svg>
                  </button>
                  <input
                    type="range"
                    aria-label="Lautstärke"
                    min={0}
                    max={100}
                    step={1}
                    value={isMuted ? 0 : volumePercent}
                    onChange={(e) => {
                      setVolumePercent(Number(e.target.value));
                    }}
                    className="w-20 h-1 bg-white/15 rounded-full appearance-none cursor-pointer accent-white hover:accent-brand"
                  />
                </div>

                <button
                  type="button"
                  aria-label="Vollbild-Player öffnen"
                  onClick={() => {
                    setPlayerSheetOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white transition cursor-pointer"
                  title="Vollbild-Player öffnen"
                >
                  <svg
                    className="w-3.5 h-3.5 text-brand"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
                    />
                  </svg>
                  <span className="hidden sm:inline text-[11px]">Vollbild</span>
                </button>
              </div>
            </>
          ) : (
            /* Standby Apple Music Player Bar when no track is loaded yet */
            <>
              <div className="flex items-center gap-3.5 flex-1 sm:w-1/3 min-w-0">
                <img
                  src="/sonora-logo.png"
                  alt=""
                  className="w-11 h-11 rounded-[10px] object-cover shadow-md border border-white/10 shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="font-semibold text-white text-[13px] truncate">
                      Bereit für Wiedergabe
                    </h4>
                    <HiResBadge label="HI-RES READY" />
                  </div>
                  <p className="text-[12px] text-studio-muted truncate">
                    Wähle ein Album oder einen Titel zum Abspielen
                  </p>
                </div>
              </div>

              <div className="hidden sm:flex flex-col items-center max-w-xl flex-1 px-4 opacity-40">
                <div className="flex items-center gap-6 mb-1.5">
                  <span className="text-studio-muted">
                    <svg
                      className="w-5 h-5 fill-current"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                    </svg>
                  </span>
                  <span className="w-9 h-9 rounded-full bg-[var(--sn-bg-interactive)] text-studio-muted flex items-center justify-center">
                    <svg
                      className="w-4 h-4 fill-current ml-0.5"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                  <span className="text-studio-muted">
                    <svg
                      className="w-5 h-5 fill-current"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                    </svg>
                  </span>
                </div>
                <div className="w-full flex items-center gap-2.5">
                  <span className="text-[11px] tabular-nums text-studio-muted w-7 text-right">
                    0:00
                  </span>
                  <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden" />
                  <span className="text-[11px] tabular-nums text-studio-muted w-7">
                    0:00
                  </span>
                </div>
              </div>

              <div className="hidden sm:flex items-center justify-end gap-3 sm:w-1/3">
                <span className="hidden md:inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider sn-hires-badge border px-2.5 py-1 rounded-md">
                  Hi-Res Lossless · 9.216 kbps
                </span>
              </div>
            </>
          )}
        </footer>

        {/* APPLE MUSIC IMMERSIVE SPLIT-STAGE FULL-SCREEN PLAYER (VOLLBILD-PLAYER) */}
        {currentItem && isPlayerSheetOpen ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${currentItem.track.title} — Wiedergabe`}
            data-art-tint={artworkTint}
            className="sn-fullscreen-enter sn-fullscreen-shell fixed inset-0 z-[70] flex flex-col overflow-hidden"
          >
            {/* Apple Music Multi-Orb Dynamic Artwork Mesh Background */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden z-0"
            >
              <div
                className="sn-orb-float absolute -top-28 left-1/5 w-[44rem] h-[44rem] rounded-full opacity-35 blur-[140px]"
                style={{ background: 'var(--sn-mesh-1)' }}
              />
              <div
                className="sn-orb-float-slow absolute bottom-[-10rem] right-1/5 w-[40rem] h-[40rem] rounded-full opacity-30 blur-[150px]"
                style={{ background: 'var(--sn-mesh-2)' }}
              />
              <div
                className="sn-orb-float absolute top-1/3 right-1/3 w-[30rem] h-[30rem] rounded-full opacity-20 blur-[130px]"
                style={{ background: 'var(--sn-mesh-3)' }}
              />
            </div>

            {/* Unified Apple Glass Top Bar */}
            <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 sm:px-10 h-16 shrink-0 border-b border-white/[0.06]">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label="Vollbild minimieren"
                  onClick={() => {
                    setPlayerSheetOpen(false);
                  }}
                  className="sn-topbar-dock inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full hover:bg-white/[0.12] active:scale-95 text-xs font-semibold text-white transition-all cursor-pointer"
                >
                  <svg
                    className="w-4 h-4 text-studio-muted"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.2"
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                  <span>Minimieren</span>
                </button>

                <div
                  className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold tracking-wide transition-all ${
                    isPlaying &&
                    streamFormat === 'raw' &&
                    isTrackHiRes(currentItem.track)
                      ? 'sn-hires-active sn-hires-badge--active'
                      : 'sn-topbar-dock text-studio-light'
                  }`}
                >
                  <svg
                    className={`w-3.5 h-3.5 ${
                      isPlaying &&
                      streamFormat === 'raw' &&
                      isTrackHiRes(currentItem.track)
                        ? 'sn-hires-wave'
                        : 'text-brand'
                    }`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M2 12c2.5-4 5.5-4 8 0s5.5 4 8 0 4-4 4-4"
                    />
                  </svg>
                  <span>
                    {streamFormat === 'raw'
                      ? `Lossless · ${currentItem.track.codec.toUpperCase()} ${
                          currentItem.track.sampleRateHz
                            ? `${String(Math.round(currentItem.track.sampleRateHz / 100) / 10)} kHz`
                            : '24-Bit'
                        }`
                      : streamFormat === 'opus'
                        ? 'Studio Opus · 512 kbps'
                        : `${streamFormat.toUpperCase()} · 320 kbps`}
                  </span>
                </div>
              </div>

              <Tabs
                ariaLabel="Vollbild-Ansicht"
                activeId={sheetTab}
                onChange={(id) => {
                  setSheetTab(id as FullscreenStageTab);
                }}
                items={[
                  { id: 'now-playing', label: 'Cover' },
                  {
                    id: 'lyrics',
                    label: 'Lyrics',
                    badge:
                      trackLyrics && trackLyrics.source !== 'none'
                        ? trackLyrics.isSynced
                          ? 'Live'
                          : 'Text'
                        : undefined,
                  },
                  {
                    id: 'queue',
                    label: 'Als Nächstes',
                    badge: String(queue.items.length),
                  },
                  {
                    id: 'effects',
                    label: 'Klang & EQ',
                    badge:
                      activePreset.presetId !== 'off'
                        ? isEffectBypassed
                          ? 'Aus'
                          : getBuiltInAudioPresetEntry(activePreset.presetId)
                              .shortLabel
                        : undefined,
                  },
                ]}
              />
            </header>

            {/* Split-Stage Main Viewport: Left Player Stage + Right Context Panel */}
            {(() => {
              const stage = resolveFullscreenStageLayout(sheetTab);
              const remainingSec = Math.max(0, durationSec - positionSec);

              return (
                <div className="relative z-10 flex-1 overflow-y-auto px-5 sm:px-10 py-6 sm:py-8">
                  <div
                    className={`mx-auto w-full max-w-6xl min-h-[calc(100dvh-7.5rem)] items-center ${
                      stage.hasSidePanel
                        ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12'
                        : 'flex flex-col justify-center max-w-xl'
                    }`}
                  >
                    {/* LEFT STAGE: Always-Anchored Apple Music Artwork & Transport */}
                    <div
                      className={`${
                        stage.hasSidePanel
                          ? 'hidden lg:flex lg:col-span-5'
                          : 'flex w-full'
                      } flex-col justify-center space-y-6`}
                    >
                      {/* Floating Album Artwork */}
                      <div className="flex flex-col items-center justify-center">
                        <div
                          className={`relative ${
                            stage.hasSidePanel
                              ? 'w-64 h-64 xl:w-80 xl:h-80'
                              : 'w-64 h-64 sm:w-80 sm:h-80 lg:w-96 lg:h-96'
                          } rounded-[28px] overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.55)] ring-1 ring-white/15 transition-all duration-500 ease-out ${
                            isPlaying ? 'scale-100' : 'scale-[0.93] opacity-85'
                          }`}
                        >
                          <Cover
                            title={currentItem.track.title}
                            subtitle={
                              currentItem.artistCredit ?? 'Sonora Studio'
                            }
                            src={
                              currentItem.track.coverArtPath
                                ? sonoraApi.getCoverUrl(
                                    currentItem.track.id,
                                    '512',
                                  )
                                : null
                            }
                            tint={artworkTint}
                            size="fill"
                            className="border-0 rounded-none"
                          />
                        </div>
                      </div>

                      {/* Track Identity & Favorite Heart */}
                      <div className="flex items-start justify-between gap-4 pt-1">
                        <div className="min-w-0 flex-1">
                          <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight truncate">
                            {currentItem.track.title}
                          </h2>
                          <p className="text-base sm:text-lg font-medium text-studio-muted truncate mt-0.5">
                            {currentItem.artistCredit ?? 'Künstler'}
                            {currentItem.albumTitle
                              ? ` — ${currentItem.albumTitle}`
                              : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          aria-label={
                            isCurrentStarred
                              ? 'Aus Favoriten entfernen'
                              : 'Zu Favoriten hinzufügen'
                          }
                          onClick={() => {
                            onToggleFavoriteTrack(currentItem.track.id);
                          }}
                          className={`p-2.5 rounded-full transition shrink-0 cursor-pointer ${
                            isCurrentStarred
                              ? 'bg-brand text-white shadow-lg shadow-brand/30'
                              : 'sn-topbar-dock text-studio-muted hover:text-white'
                          }`}
                        >
                          <svg
                            className="w-5 h-5 fill-current"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                          </svg>
                        </button>
                      </div>

                      {/* Flat Apple Music Scrubber with Elapsed, Quality Pill & Remaining Time */}
                      <div className="space-y-1.5">
                        <input
                          type="range"
                          aria-label="Wiedergabeposition"
                          aria-valuetext={`${formatDurationAccessible(positionSec)} von ${formatDurationAccessible(durationSec)}`}
                          min={0}
                          max={Math.max(1, durationSec)}
                          step={1}
                          value={clampSliderValue(
                            positionSec,
                            0,
                            Math.max(1, durationSec),
                          )}
                          onChange={(e) => {
                            seekToSeconds(Number(e.target.value));
                          }}
                          className="sn-slider"
                        />
                        <div className="flex items-center justify-between text-[11px] font-medium sn-tabular text-studio-muted">
                          <span>{formatDurationSeconds(positionSec)}</span>
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.06] text-[10px] font-semibold uppercase tracking-wider text-studio-light">
                            {currentItem.track.codec.toUpperCase()}
                            {currentItem.track.sampleRateHz
                              ? ` · ${String(Math.round(currentItem.track.sampleRateHz / 100) / 10)} kHz`
                              : ''}
                            {activePreset.presetId !== 'off' &&
                            !isEffectBypassed
                              ? ` · ${getBuiltInAudioPresetEntry(activePreset.presetId).shortLabel}`
                              : ''}
                          </span>
                          <span>-{formatDurationSeconds(remainingSec)}</span>
                        </div>
                      </div>

                      {/* Apple Music 5-Button Transport Row */}
                      <div className="flex items-center justify-between px-3">
                        <button
                          type="button"
                          aria-label="Zufallswiedergabe umschalten"
                          onClick={toggleShuffle}
                          className={`p-2.5 rounded-full transition cursor-pointer ${
                            queue.shuffle
                              ? 'text-brand bg-brand/15'
                              : 'text-studio-muted hover:text-white'
                          }`}
                        >
                          <svg
                            className="w-5 h-5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="2"
                              d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
                            />
                          </svg>
                        </button>

                        <button
                          type="button"
                          aria-label="Vorheriger Titel"
                          onClick={prevTrack}
                          className="p-2.5 text-studio-light hover:text-white active:scale-90 transition cursor-pointer"
                        >
                          <svg
                            className="w-9 h-9 fill-current"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          aria-label={isPlaying ? 'Pause' : 'Wiedergabe'}
                          onClick={togglePlayPause}
                          className="w-16 h-16 rounded-full bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] hover:scale-105 active:scale-95 transition flex items-center justify-center shadow-2xl cursor-pointer"
                        >
                          {isPlaying ? (
                            <svg
                              className="w-7 h-7 fill-current"
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                            >
                              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                            </svg>
                          ) : (
                            <svg
                              className="w-7 h-7 fill-current ml-0.5"
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                            >
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          )}
                        </button>

                        <button
                          type="button"
                          aria-label="Nächster Titel"
                          onClick={nextTrack}
                          className="p-2.5 text-studio-light hover:text-white active:scale-90 transition cursor-pointer"
                        >
                          <svg
                            className="w-9 h-9 fill-current"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          aria-label="Wiederholungsmodus wechseln"
                          onClick={cycleRepeat}
                          className={`relative p-2.5 rounded-full transition cursor-pointer ${
                            queue.repeat !== 'off'
                              ? 'text-brand bg-brand/15'
                              : 'text-studio-muted hover:text-white'
                          }`}
                        >
                          <svg
                            className="w-5 h-5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="2"
                              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                            />
                          </svg>
                          {queue.repeat === 'one' ? (
                            <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-brand text-white text-[9px] font-bold flex items-center justify-center">
                              1
                            </span>
                          ) : null}
                        </button>
                      </div>

                      {/* Sleek Apple Music Volume Bar */}
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          aria-label={
                            isMuted ? 'Ton einschalten' : 'Stummschalten'
                          }
                          onClick={toggleMute}
                          className="text-studio-muted hover:text-white transition cursor-pointer"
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
                              d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                            />
                          </svg>
                        </button>
                        <input
                          type="range"
                          aria-label="Lautstärke"
                          min={0}
                          max={100}
                          step={1}
                          value={isMuted ? 0 : volumePercent}
                          onChange={(e) => {
                            setVolumePercent(Number(e.target.value));
                          }}
                          className="sn-slider flex-1"
                        />
                        <span className="text-xs font-medium sn-tabular text-studio-muted w-9 text-right">
                          {isMuted ? '0%' : `${String(volumePercent)}%`}
                        </span>
                      </div>

                      {/* Apple Music Bottom Pill Mode Dock (Lyrics · Als Nächstes · Klang & EQ) */}
                      <div className="flex items-center justify-center gap-2 pt-1">
                        {(
                          [
                            { id: 'lyrics', label: 'Lyrics' },
                            {
                              id: 'queue',
                              label: `Als Nächstes (${String(queue.items.length)})`,
                            },
                            {
                              id: 'effects',
                              label:
                                activePreset.presetId !== 'off' &&
                                !isEffectBypassed
                                  ? `Klang · ${getBuiltInAudioPresetEntry(activePreset.presetId).shortLabel}`
                                  : 'Klang & EQ',
                            },
                          ] as const
                        ).map((pill) => {
                          const isActive = sheetTab === pill.id;
                          return (
                            <button
                              key={pill.id}
                              type="button"
                              onClick={() => {
                                setSheetTab(isActive ? 'now-playing' : pill.id);
                              }}
                              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                                isActive
                                  ? 'sn-topbar-active-pill text-white'
                                  : 'sn-topbar-dock text-studio-light hover:text-white'
                              }`}
                            >
                              {pill.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* RIGHT STAGE: Contextual Side Panel (Lyrics | Als Nächstes | Klang & EQ) */}
                    {stage.hasSidePanel ? (
                      <div
                        key={stage.activePanel}
                        className={`sn-page-enter lg:col-span-7 ${
                          stage.activePanel === 'lyrics'
                            ? 'relative flex flex-col max-h-[calc(100dvh-7.5rem)]'
                            : 'sn-fullscreen-panel p-5 sm:p-7 max-h-[calc(100dvh-7.5rem)] overflow-y-auto'
                        }`}
                      >
                        {stage.activePanel === 'lyrics' ? (
                          /* ============================================================
                             PANEL 1: APPLE MUSIC LIVE LYRICS STAGE
                             ============================================================ */
                          <div className="relative flex flex-col h-full max-h-[calc(100dvh-7.5rem)]">
                            {/* Subtle Floating Apple Music Top-Right Refresh Pill */}
                            <div className="flex items-center justify-end gap-2 pb-1">
                              {trackLyrics?.source &&
                              trackLyrics.source !== 'none' ? (
                                <span className="rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-studio-muted">
                                  {trackLyrics.isSynced
                                    ? 'Live-Sync'
                                    : 'Songtext'}
                                </span>
                              ) : null}
                              <button
                                type="button"
                                disabled={isLoadingLyrics}
                                onClick={() => {
                                  loadCurrentTrackLyrics(
                                    currentItem.track.id,
                                    true,
                                  );
                                }}
                                className="sn-topbar-dock rounded-full px-3 py-1 text-xs font-semibold text-studio-light hover:text-white transition cursor-pointer disabled:opacity-40"
                              >
                                {isLoadingLyrics ? 'Suche…' : '↻ Aktualisieren'}
                              </button>
                            </div>

                            <div
                              className="sn-lyrics-viewport flex-1 overflow-y-auto px-2 sm:px-6 py-10 sm:py-14"
                              role="region"
                              aria-label="Synchronisierte Songtexte"
                            >
                              {isLoadingLyrics ? (
                                <div className="py-24 text-center">
                                  <p className="text-lg font-bold text-studio-muted animate-pulse">
                                    • • •
                                  </p>
                                </div>
                              ) : trackLyrics &&
                                trackLyrics.isSynced &&
                                trackLyrics.lines.length > 0 ? (
                                <div className="space-y-6 sm:space-y-7 pb-24">
                                  {/* Apple Music Instrumental / Intro Dots before first sung line */}
                                  {activeLyricIndex < 0 ? (
                                    <div
                                      aria-hidden="true"
                                      className="flex items-center gap-2.5 py-2 text-2xl font-black text-white animate-pulse"
                                    >
                                      <span className="h-3 w-3 rounded-full bg-white" />
                                      <span className="h-3 w-3 rounded-full bg-white/75" />
                                      <span className="h-3 w-3 rounded-full bg-white/50" />
                                    </div>
                                  ) : null}

                                  {trackLyrics.lines.map((line, idx) => {
                                    const isActive = idx === activeLyricIndex;
                                    const distance =
                                      activeLyricIndex < 0
                                        ? idx + 1
                                        : Math.abs(idx - activeLyricIndex);
                                    const lineSec = Math.floor(
                                      line.timeMs / 1000,
                                    );
                                    const depthClass = isActive
                                      ? 'text-white opacity-100 scale-[1.03] blur-0 drop-shadow-[0_4px_24px_rgba(255,255,255,0.22)]'
                                      : distance === 1
                                        ? 'text-white opacity-45 blur-[0.4px] hover:opacity-95 hover:blur-0 hover:scale-[1.01]'
                                        : distance === 2
                                          ? 'text-white opacity-30 blur-[0.9px] hover:opacity-95 hover:blur-0 hover:scale-[1.01]'
                                          : 'text-white opacity-20 blur-[1.4px] hover:opacity-95 hover:blur-0 hover:scale-[1.01]';

                                    return (
                                      <button
                                        key={`${String(line.timeMs)}-${String(idx)}`}
                                        ref={
                                          isActive ? activeLyricLineRef : null
                                        }
                                        type="button"
                                        onClick={() => {
                                          seekToSeconds(lineSec);
                                        }}
                                        className={`sn-lyric-line block w-full py-1 text-left cursor-pointer focus-visible:outline-none ${depthClass}`}
                                      >
                                        <span className="block text-2xl sm:text-3xl lg:text-[34px] font-extrabold leading-[1.18] tracking-tight">
                                          {line.text || '• • •'}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : trackLyrics?.rawLyrics ? (
                                <div className="space-y-4 pb-20">
                                  {trackLyrics.rawLyrics
                                    .split(/\r?\n/)
                                    .map((rawLine, idx) => {
                                      const trimmed = rawLine.trim();
                                      if (!trimmed) {
                                        return (
                                          <div
                                            key={`gap-${String(idx)}`}
                                            className="h-5"
                                            aria-hidden="true"
                                          />
                                        );
                                      }
                                      return (
                                        <p
                                          key={`line-${String(idx)}`}
                                          className="text-xl sm:text-2xl lg:text-[28px] font-extrabold leading-[1.24] tracking-tight text-white/90 hover:text-white transition-opacity"
                                        >
                                          {trimmed}
                                        </p>
                                      );
                                    })}
                                </div>
                              ) : (
                                <div className="py-24 text-center space-y-2">
                                  <p className="text-xl font-bold text-white">
                                    Kein Songtext verfügbar
                                  </p>
                                  <p className="text-sm text-studio-muted max-w-sm mx-auto">
                                    Für „{currentItem.track.title}“ wurden weder
                                    eingebettete Lyrics noch eine .lrc-Datei
                                    oder ein LRCLIB-Eintrag gefunden.
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : stage.activePanel === 'queue' ? (
                          /* ============================================================
                             PANEL 2: APPLE MUSIC "ALS NÄCHSTES" QUEUE WITH ALBUM COVERS
                             ============================================================ */
                          <div className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3.5">
                              <div>
                                <h3 className="text-base font-bold text-white">
                                  Als Nächstes
                                </h3>
                                <p className="text-xs text-studio-muted sn-tabular">
                                  {String(queue.items.length)} Titel in der
                                  Warteschlange
                                </p>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={toggleShuffle}
                                  className={`px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                                    queue.shuffle
                                      ? 'bg-brand text-white'
                                      : 'sn-topbar-dock text-studio-light hover:text-white'
                                  }`}
                                >
                                  Zufall
                                </button>
                                <button
                                  type="button"
                                  onClick={cycleRepeat}
                                  className={`px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                                    queue.repeat !== 'off'
                                      ? 'bg-brand text-white'
                                      : 'sn-topbar-dock text-studio-light hover:text-white'
                                  }`}
                                >
                                  {queue.repeat === 'one'
                                    ? 'Wiederholen: 1'
                                    : queue.repeat === 'all'
                                      ? 'Wiederholen: Alle'
                                      : 'Wiederholen'}
                                </button>
                                <Button
                                  variant="ghost"
                                  disabled={queue.items.length === 0}
                                  onClick={clearQueue}
                                >
                                  Leeren
                                </Button>
                              </div>
                            </div>

                            <ul className="space-y-1.5">
                              {queue.items.map((item, idx) => {
                                const isActive = idx === queue.currentIndex;
                                return (
                                  <li
                                    key={item.queueItemId}
                                    className={`flex items-center justify-between gap-3 rounded-2xl px-3 py-2 transition ${
                                      isActive
                                        ? 'bg-white/[0.09] border border-white/10'
                                        : 'hover:bg-white/[0.05]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        selectQueueIndex(idx);
                                      }}
                                      className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                                    >
                                      <Cover
                                        title={item.track.title}
                                        subtitle={
                                          item.artistCredit ?? 'Künstler'
                                        }
                                        src={
                                          item.track.coverArtPath
                                            ? sonoraApi.getCoverUrl(
                                                item.track.id,
                                                '128',
                                              )
                                            : null
                                        }
                                        size="sm"
                                        className="w-10 h-10 rounded-lg shrink-0"
                                      />
                                      <div className="min-w-0 flex-1">
                                        <p
                                          className={`truncate text-sm font-semibold ${
                                            isActive
                                              ? 'text-brand'
                                              : 'text-white'
                                          }`}
                                        >
                                          {item.track.title}
                                        </p>
                                        <p className="text-xs text-studio-muted truncate">
                                          {item.artistCredit ?? 'Künstler'} ·{' '}
                                          <span className="sn-tabular">
                                            {formatDurationSeconds(
                                              Math.round(
                                                item.track.durationMs / 1000,
                                              ),
                                            )}
                                          </span>
                                        </p>
                                      </div>
                                    </button>

                                    <div className="flex items-center gap-1 shrink-0">
                                      <IconButton
                                        ariaLabel={`${item.track.title} nach oben`}
                                        disabled={idx === 0}
                                        onClick={() => {
                                          moveInQueue(idx, idx - 1);
                                        }}
                                      >
                                        <span aria-hidden="true">↑</span>
                                      </IconButton>
                                      <IconButton
                                        ariaLabel={`${item.track.title} nach unten`}
                                        disabled={
                                          idx === queue.items.length - 1
                                        }
                                        onClick={() => {
                                          moveInQueue(idx, idx + 1);
                                        }}
                                      >
                                        <span aria-hidden="true">↓</span>
                                      </IconButton>
                                      <IconButton
                                        ariaLabel={`${item.track.title} entfernen`}
                                        onClick={() => {
                                          removeFromQueue(item.queueItemId);
                                        }}
                                      >
                                        <span aria-hidden="true">✕</span>
                                      </IconButton>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ) : (
                          /* ============================================================
                             PANEL 3: INTERAKTIVES APPLE-STYLE "KLANG & STUDIO-EQ"
                             ============================================================ */
                          (() => {
                            const eqPoints = computeEqFrequencyResponseCurve(
                              resolvedEffectSpec,
                              48,
                            );
                            const nodeInfo = resolveInteractiveEqNode(
                              activePreset,
                              resolvedEffectSpec,
                            );
                            const padX = 24;
                            const padY = 18;
                            const plotW = 372;
                            const plotH = 120;
                            const zeroY = padY + plotH / 2;
                            const curveCoords = eqPoints.map((pt) => ({
                              x: Number((padX + pt.normX * plotW).toFixed(1)),
                              y: Number((padY + pt.normY * plotH).toFixed(1)),
                            }));
                            const linePath = curveCoords
                              .map(
                                (c, idx) =>
                                  `${idx === 0 ? 'M' : 'L'} ${String(c.x)} ${String(c.y)}`,
                              )
                              .join(' ');
                            const areaPath = `${linePath} L ${String(padX + plotW)} ${String(zeroY)} L ${String(padX)} ${String(zeroY)} Z`;
                            const effectiveNormX =
                              isDraggingEqNode && dragPointerNorm
                                ? dragPointerNorm.normX
                                : nodeInfo.normX;
                            const effectiveNormY =
                              isDraggingEqNode && dragPointerNorm
                                ? dragPointerNorm.normY
                                : nodeInfo.normY;
                            const nodeX = Number(
                              (padX + effectiveNormX * plotW).toFixed(1),
                            );
                            const nodeY = Number(
                              (padY + effectiveNormY * plotH).toFixed(1),
                            );
                            const visiblePresets =
                              BUILT_IN_AUDIO_PRESETS.filter(
                                (entry) =>
                                  eqCategory === 'all' ||
                                  entry.presetId === 'off' ||
                                  PRESET_STUDIO_META[entry.presetId]
                                    .category === eqCategory,
                              );
                            const activeSpecs = getBuiltInAudioPresetEntry(
                              activePreset.presetId,
                            ).parameterSpecs;

                            return (
                              <div className="space-y-4">
                                {/* Header */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <h3 className="text-base font-bold text-white">
                                        Klang &amp; Studio-EQ
                                      </h3>
                                      <span className="rounded-full bg-brand/15 px-2.5 py-0.5 text-[11px] font-bold text-brand">
                                        {activePreset.name}
                                      </span>
                                    </div>
                                    <p className="text-xs text-studio-muted mt-0.5">
                                      {
                                        PRESET_STUDIO_META[
                                          activePreset.presetId
                                        ].subtitleDe
                                      }
                                      {isEffectBypassed
                                        ? ' · Bypass aktiv'
                                        : ''}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Button
                                      variant={
                                        isEffectBypassed
                                          ? 'primary'
                                          : 'secondary'
                                      }
                                      onClick={toggleEffectBypass}
                                    >
                                      {isEffectBypassed
                                        ? 'Bypass: Ein'
                                        : 'A/B Vergleich'}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      disabled={activePreset.presetId === 'off'}
                                      onClick={resetPresetParameters}
                                    >
                                      Zurücksetzen
                                    </Button>
                                  </div>
                                </div>

                                {/* INTERACTIVE FREQUENCY CURVE & LIVE SPECTRUM STAGE */}
                                <div className="sn-eq-stage p-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2">
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`h-2 w-2 rounded-full ${
                                          !isEffectBypassed &&
                                          activePreset.presetId !== 'off'
                                            ? 'bg-brand shadow-[0_0_8px_rgba(250,45,72,0.8)]'
                                            : 'bg-[var(--sn-text-muted)]'
                                        }`}
                                      />
                                      <span className="text-[11px] font-semibold uppercase tracking-wider text-studio-muted">
                                        Interaktive Frequenzkurve
                                      </span>
                                    </div>
                                    <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-white sn-tabular">
                                      {nodeInfo.hudText}
                                    </span>
                                  </div>

                                  <svg
                                    ref={eqStageRef}
                                    viewBox="0 0 420 156"
                                    preserveAspectRatio="none"
                                    className="w-full h-36 select-none cursor-crosshair"
                                    role="application"
                                    aria-label={`Interaktive EQ-Frequenzkurve (${nodeInfo.xLabel} / ${nodeInfo.yLabel})`}
                                    onPointerDown={(e) => {
                                      e.currentTarget.setPointerCapture(
                                        e.pointerId,
                                      );
                                      setIsDraggingEqNode(true);
                                      applyEqStagePointer(e.clientX, e.clientY);
                                    }}
                                    onPointerMove={(e) => {
                                      if (!isDraggingEqNode) return;
                                      applyEqStagePointer(e.clientX, e.clientY);
                                    }}
                                    onPointerUp={(e) => {
                                      if (
                                        e.currentTarget.hasPointerCapture(
                                          e.pointerId,
                                        )
                                      ) {
                                        e.currentTarget.releasePointerCapture(
                                          e.pointerId,
                                        );
                                      }
                                      setIsDraggingEqNode(false);
                                      setDragPointerNorm(null);
                                    }}
                                    onPointerCancel={() => {
                                      setIsDraggingEqNode(false);
                                      setDragPointerNorm(null);
                                    }}
                                  >
                                    <defs>
                                      <linearGradient
                                        id="snEqFillGrad"
                                        x1="0"
                                        y1="0"
                                        x2="0"
                                        y2="1"
                                      >
                                        <stop
                                          offset="0%"
                                          stopColor="rgb(250, 45, 72)"
                                          stopOpacity="0.38"
                                        />
                                        <stop
                                          offset="50%"
                                          stopColor="rgb(250, 45, 72)"
                                          stopOpacity="0.08"
                                        />
                                        <stop
                                          offset="100%"
                                          stopColor="rgb(56, 189, 248)"
                                          stopOpacity="0.22"
                                        />
                                      </linearGradient>
                                    </defs>

                                    {/* Horizontal dB reference lines (+12dB, 0dB, -12dB) */}
                                    <line
                                      x1={padX}
                                      y1={padY}
                                      x2={padX + plotW}
                                      y2={padY}
                                      stroke="var(--sn-border-subtle)"
                                      strokeDasharray="3 3"
                                    />
                                    <line
                                      x1={padX}
                                      y1={zeroY}
                                      x2={padX + plotW}
                                      y2={zeroY}
                                      stroke="var(--sn-border-strong)"
                                    />
                                    <line
                                      x1={padX}
                                      y1={padY + plotH}
                                      x2={padX + plotW}
                                      y2={padY + plotH}
                                      stroke="var(--sn-border-subtle)"
                                      strokeDasharray="3 3"
                                    />

                                    {/* Vertical logarithmic frequency grid lines */}
                                    {[0, 0.233, 0.566, 0.9, 1].map((nx) => {
                                      const gx = Number(
                                        (padX + nx * plotW).toFixed(1),
                                      );
                                      return (
                                        <line
                                          key={nx}
                                          x1={gx}
                                          y1={padY}
                                          x2={gx}
                                          y2={padY + plotH}
                                          stroke="var(--sn-border-subtle)"
                                        />
                                      );
                                    })}

                                    {/* Live FFT Spectrum Bars behind the curve */}
                                    {spectrumBars.map((level, idx) => {
                                      const barW = plotW / spectrumBars.length;
                                      const bx = padX + idx * barW + 1.5;
                                      const barH = Math.max(
                                        2,
                                        Math.round(level * (plotH - 8)),
                                      );
                                      const by = padY + plotH - barH;
                                      return (
                                        <rect
                                          key={idx}
                                          x={bx}
                                          y={by}
                                          width={Math.max(2, barW - 3)}
                                          height={barH}
                                          rx={2}
                                          fill="rgba(250, 45, 72, 0.18)"
                                        />
                                      );
                                    })}

                                    {/* Filled EQ curve area & stroke */}
                                    <path
                                      d={areaPath}
                                      fill="url(#snEqFillGrad)"
                                    />
                                    <path
                                      d={linePath}
                                      fill="none"
                                      stroke="rgb(250, 45, 72)"
                                      strokeWidth="2.6"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />

                                    {/* Interactive Control Node Crosshair + Glowing Handle */}
                                    <line
                                      x1={nodeX}
                                      y1={padY}
                                      x2={nodeX}
                                      y2={padY + plotH}
                                      stroke="rgba(250, 45, 72, 0.28)"
                                      strokeDasharray="2 2"
                                    />
                                    <g className="sn-eq-node">
                                      <circle
                                        cx={nodeX}
                                        cy={nodeY}
                                        r={isDraggingEqNode ? 13 : 10}
                                        fill="rgba(250, 45, 72, 0.25)"
                                      />
                                      <circle
                                        cx={nodeX}
                                        cy={nodeY}
                                        r={6}
                                        fill="rgb(250, 45, 72)"
                                        stroke="#ffffff"
                                        strokeWidth="2"
                                      />
                                    </g>

                                    {/* Frequency Axis Labels */}
                                    <text
                                      x={padX}
                                      y={151}
                                      fill="var(--sn-text-muted)"
                                      fontSize="9"
                                    >
                                      20 Hz
                                    </text>
                                    <text
                                      x={padX + plotW * 0.233 - 12}
                                      y={151}
                                      fill="var(--sn-text-muted)"
                                      fontSize="9"
                                    >
                                      100 Hz
                                    </text>
                                    <text
                                      x={padX + plotW * 0.566 - 10}
                                      y={151}
                                      fill="var(--sn-text-muted)"
                                      fontSize="9"
                                    >
                                      1 kHz
                                    </text>
                                    <text
                                      x={padX + plotW * 0.9 - 14}
                                      y={151}
                                      fill="var(--sn-text-muted)"
                                      fontSize="9"
                                    >
                                      10 kHz
                                    </text>
                                    <text
                                      x={padX + plotW - 24}
                                      y={151}
                                      fill="var(--sn-text-muted)"
                                      fontSize="9"
                                    >
                                      20 kHz
                                    </text>
                                  </svg>

                                  {/* Live Signal Telemetry Strip + Interactive Axis Hint */}
                                  <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 border-t border-white/[0.06] pt-2.5">
                                    <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                                      <p className="text-[10px] uppercase tracking-wider text-studio-muted">
                                        Tempo / Pitch
                                      </p>
                                      <p className="text-xs font-bold text-white sn-tabular">
                                        {String(
                                          Number(
                                            resolvedEffectSpec.playbackRate.toFixed(
                                              2,
                                            ),
                                          ),
                                        )}
                                        ×{' '}
                                        {resolvedEffectSpec.preservesPitch
                                          ? 'Pitch Fix'
                                          : 'Tape'}
                                      </p>
                                    </div>
                                    <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                                      <p className="text-[10px] uppercase tracking-wider text-studio-muted">
                                        Bass / Tiefpass
                                      </p>
                                      <p className="text-xs font-bold text-white sn-tabular">
                                        {resolvedEffectSpec.lowShelfGainDb >= 0
                                          ? `+${String(Number(resolvedEffectSpec.lowShelfGainDb.toFixed(1)))}`
                                          : String(
                                              Number(
                                                resolvedEffectSpec.lowShelfGainDb.toFixed(
                                                  1,
                                                ),
                                              ),
                                            )}{' '}
                                        dB ·{' '}
                                        {resolvedEffectSpec.lowpassHz >= 1000
                                          ? `${String(Number((resolvedEffectSpec.lowpassHz / 1000).toFixed(1)))} kHz`
                                          : `${String(Math.round(resolvedEffectSpec.lowpassHz))} Hz`}
                                      </p>
                                    </div>
                                    <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                                      <p className="text-[10px] uppercase tracking-wider text-studio-muted">
                                        Raumhall
                                      </p>
                                      <p className="text-xs font-bold text-white sn-tabular">
                                        {String(
                                          Math.round(
                                            resolvedEffectSpec.reverbWetMix *
                                              100,
                                          ),
                                        )}
                                        % Mix ·{' '}
                                        {String(
                                          Number(
                                            resolvedEffectSpec.reverbDecaySec.toFixed(
                                              1,
                                            ),
                                          ),
                                        )}
                                        s
                                      </p>
                                    </div>
                                    <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                                      <p className="text-[10px] uppercase tracking-wider text-studio-muted">
                                        Stereo / Orbit
                                      </p>
                                      <p className="text-xs font-bold text-white sn-tabular">
                                        {resolvedEffectSpec.panDepth > 0
                                          ? `${String(Math.round(resolvedEffectSpec.panDepth * 100))}% 8D`
                                          : `${String(Math.round(resolvedEffectSpec.stereoWidth * 100))}% Weite`}
                                      </p>
                                    </div>
                                  </div>
                                </div>

                                {/* 3-MODE SUB-NAVIGATION (KLANGBILD | FEINREGLER | QUALITÄT & EXPORT) */}
                                <div
                                  className="sn-fs-dock grid grid-cols-3 p-1"
                                  role="tablist"
                                  aria-label="EQ Studio Bereich"
                                >
                                  {(
                                    [
                                      { id: 'sound', label: 'Klangbild' },
                                      {
                                        id: 'faders',
                                        label: `Feinregler${activeSpecs.length > 0 ? ` (${String(activeSpecs.length)})` : ''}`,
                                      },
                                      {
                                        id: 'export',
                                        label: 'Qualität & Export',
                                      },
                                    ] as const
                                  ).map((tab) => {
                                    const active = eqSubTab === tab.id;
                                    return (
                                      <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={active}
                                        onClick={() => {
                                          setEqSubTab(tab.id);
                                        }}
                                        className={`sn-fs-dock-btn text-center ${
                                          active ? 'sn-fs-dock-btn-active' : ''
                                        }`}
                                      >
                                        {tab.label}
                                      </button>
                                    );
                                  })}
                                </div>

                                {/* SUB-TAB 1: KLANGBILD (KATEGORIEN, PRESET-KARTEN & HAUPTREGLER) */}
                                {eqSubTab === 'sound' ? (
                                  <div className="space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <span className="text-xs font-semibold uppercase tracking-wider text-studio-muted">
                                        Klangcharakter wählen
                                      </span>
                                      <div className="flex flex-wrap items-center gap-1">
                                        {(
                                          [
                                            { id: 'all', label: 'Alle' },
                                            {
                                              id: 'atmosphere',
                                              label: 'Atmosphäre',
                                            },
                                            { id: 'energy', label: 'Energie' },
                                            { id: 'vintage', label: 'Vintage' },
                                          ] as const
                                        ).map((cat) => (
                                          <button
                                            key={cat.id}
                                            type="button"
                                            onClick={() => {
                                              setEqCategory(cat.id);
                                            }}
                                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                                              eqCategory === cat.id
                                                ? 'bg-brand text-white'
                                                : 'bg-white/[0.04] text-studio-muted hover:text-white'
                                            }`}
                                          >
                                            {cat.label}
                                          </button>
                                        ))}
                                      </div>
                                    </div>

                                    <div
                                      className="grid grid-cols-2 sm:grid-cols-3 gap-2"
                                      role="group"
                                      aria-label="Klangprofile"
                                    >
                                      {visiblePresets.map((entry) => {
                                        const isSelected =
                                          activePreset.presetId ===
                                            entry.presetId &&
                                          activeCustomPresetId === null;
                                        const meta =
                                          PRESET_STUDIO_META[entry.presetId];
                                        return (
                                          <button
                                            key={entry.presetId}
                                            type="button"
                                            onClick={() => {
                                              selectBuiltInPreset(
                                                entry.presetId,
                                              );
                                            }}
                                            className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                                              isSelected
                                                ? 'border-brand bg-brand/15 text-white shadow-[0_0_20px_rgba(250,45,72,0.16)]'
                                                : 'border-[var(--sn-border-subtle)] bg-white/[0.03] text-studio-light hover:text-white'
                                            }`}
                                          >
                                            <div className="flex items-center justify-between gap-1">
                                              <p className="text-xs font-bold truncate">
                                                {entry.name}
                                              </p>
                                              <span
                                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                                  isSelected
                                                    ? 'bg-brand text-white'
                                                    : 'bg-white/[0.06] text-studio-muted'
                                                }`}
                                              >
                                                {meta.badge}
                                              </span>
                                            </div>
                                            <p className="text-[11px] text-studio-muted truncate mt-1">
                                              {meta.subtitleDe}
                                            </p>
                                          </button>
                                        );
                                      })}
                                    </div>

                                    <div className="grid gap-4 pt-1 sm:grid-cols-2">
                                      <Slider
                                        label="Effekt-Stärke (Dry / Wet)"
                                        value={effectIntensityPercent}
                                        min={0}
                                        max={100}
                                        step={1}
                                        valueLabel={`${String(effectIntensityPercent)}%`}
                                        ariaValueText={`${String(effectIntensityPercent)} Prozent`}
                                        onChange={setEffectIntensityPercent}
                                      />
                                      <Slider
                                        label="Crossfade-Übergang"
                                        value={crossfadeSeconds}
                                        min={0}
                                        max={8}
                                        step={1}
                                        valueLabel={
                                          crossfadeSeconds === 0
                                            ? 'Aus (Gapless)'
                                            : `${String(crossfadeSeconds)} s`
                                        }
                                        ariaValueText={
                                          crossfadeSeconds === 0
                                            ? 'Gapless'
                                            : `${String(crossfadeSeconds)} Sekunden`
                                        }
                                        onChange={(val) => {
                                          setCrossfadeSeconds(
                                            clampSliderValue(val, 0, 8),
                                          );
                                        }}
                                      />
                                    </div>
                                  </div>
                                ) : eqSubTab === 'faders' ? (
                                  /* SUB-TAB 2: FEINREGLER (PARAMETER-FADER & REPLAYGAIN) */
                                  <div className="space-y-4">
                                    {activeSpecs.length > 0 ? (
                                      <div className="space-y-3">
                                        <div className="flex items-center justify-between">
                                          <span className="text-xs font-semibold uppercase tracking-wider text-studio-muted">
                                            Parameter für {activePreset.name}
                                          </span>
                                          <span className="text-[11px] text-studio-muted">
                                            Tipp: Punkt im Graphen oben direkt
                                            ziehen
                                          </span>
                                        </div>
                                        <div className="grid gap-3.5 sm:grid-cols-2">
                                          {activeSpecs.map((spec) => {
                                            const rawVal =
                                              activePreset.parameters[
                                                spec.key
                                              ] ?? spec.defaultValue;
                                            const formattedVal =
                                              spec.unit === '%'
                                                ? `${String(Math.round(rawVal * 100))}%`
                                                : spec.unit
                                                  ? `${String(Number(rawVal.toFixed(2)))} ${spec.unit}`
                                                  : String(
                                                      Number(rawVal.toFixed(2)),
                                                    );
                                            return (
                                              <Slider
                                                key={`${activePreset.presetId}-${spec.key}`}
                                                label={spec.label}
                                                value={rawVal}
                                                min={spec.min}
                                                max={spec.max}
                                                step={spec.step}
                                                valueLabel={formattedVal}
                                                ariaValueText={`${spec.label}: ${formattedVal}`}
                                                onChange={(val) => {
                                                  updatePresetParameter(
                                                    spec.key,
                                                    val,
                                                  );
                                                }}
                                              />
                                            );
                                          })}
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-white/[0.03] p-4 text-center space-y-2">
                                        <p className="text-sm font-semibold text-white">
                                          Neutraler Studio-Modus aktiv
                                        </p>
                                        <p className="text-xs text-studio-muted">
                                          Ziehe den leuchtenden Punkt in der
                                          Frequenzkurve oben oder wähle ein
                                          Klangprofil, um präzise Studio-Regler
                                          freizuschalten.
                                        </p>
                                        <div className="pt-1">
                                          <Button
                                            variant="secondary"
                                            onClick={() => {
                                              selectBuiltInPreset('bass-boost');
                                            }}
                                          >
                                            Bass Boost aktivieren
                                          </Button>
                                        </div>
                                      </div>
                                    )}

                                    <div className="flex items-center justify-between rounded-xl border border-[var(--sn-border-subtle)] bg-white/[0.03] px-3.5 py-2.5">
                                      <div>
                                        <p className="text-xs font-bold text-white">
                                          ReplayGain Lautstärke-Ausgleich
                                        </p>
                                        <p className="text-[11px] text-studio-muted">
                                          Gleicht Lautstärkesprünge zwischen
                                          verschiedenen Alben automatisch aus
                                        </p>
                                      </div>
                                      <Button
                                        variant={
                                          replayGainEnabled
                                            ? 'primary'
                                            : 'secondary'
                                        }
                                        onClick={() => {
                                          setReplayGainEnabled((prev) => !prev);
                                        }}
                                      >
                                        {replayGainEnabled ? 'Aktiv' : 'Aus'}
                                      </Button>
                                    </div>
                                  </div>
                                ) : (
                                  /* SUB-TAB 3: QUALITÄT, EIGENE PROFILE & TRACK-EXPORT */
                                  <div className="space-y-4">
                                    {/* Streaming-Qualität */}
                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold uppercase tracking-wider text-studio-muted">
                                          Streaming-Qualität
                                        </span>
                                        <span className="text-xs font-semibold text-brand sn-tabular">
                                          {streamFormat === 'raw'
                                            ? 'Lossless Direct (bis 9.216 kbps)'
                                            : streamFormat === 'opus'
                                              ? '512 kbps Studio Opus'
                                              : '320 kbps'}
                                        </span>
                                      </div>
                                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        {(
                                          [
                                            {
                                              id: 'raw',
                                              title: 'Lossless',
                                              sub: 'Original · 24-Bit',
                                            },
                                            {
                                              id: 'opus',
                                              title: 'Studio Opus',
                                              sub: '512 kbps',
                                            },
                                            {
                                              id: 'aac',
                                              title: 'Apple AAC',
                                              sub: '320 kbps',
                                            },
                                            {
                                              id: 'mp3',
                                              title: 'MP3 320',
                                              sub: 'Universal',
                                            },
                                          ] as const
                                        ).map((tier) => {
                                          const active =
                                            streamFormat === tier.id;
                                          return (
                                            <button
                                              key={tier.id}
                                              type="button"
                                              onClick={() => {
                                                setStreamFormat(tier.id);
                                              }}
                                              className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                                                active
                                                  ? 'border-brand bg-brand/15 text-white'
                                                  : 'border-[var(--sn-border-subtle)] bg-white/[0.03] text-studio-light hover:text-white'
                                              }`}
                                            >
                                              <p className="text-xs font-bold">
                                                {tier.title}
                                              </p>
                                              <p className="text-[11px] text-studio-muted sn-tabular">
                                                {tier.sub}
                                              </p>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>

                                    {/* Eigene Profile speichern & verwalten */}
                                    <div className="space-y-3 border-t border-white/[0.06] pt-3.5">
                                      <div className="flex flex-wrap items-end gap-2">
                                        <div className="min-w-[180px] flex-1">
                                          <Input
                                            label="Eigenes Klangprofil speichern"
                                            placeholder={`z. B. Mein ${activePreset.name}`}
                                            value={customPresetNameInput}
                                            onChange={(e) => {
                                              setCustomPresetNameInput(
                                                e.target.value,
                                              );
                                            }}
                                          />
                                        </div>
                                        <Button
                                          variant="secondary"
                                          disabled={isSavingCustomPreset}
                                          onClick={handleSaveCustomPreset}
                                        >
                                          {isSavingCustomPreset
                                            ? 'Speichere…'
                                            : 'Profil sichern'}
                                        </Button>
                                      </div>

                                      {customPresets.length > 0 ? (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                          {customPresets.map((item) => {
                                            const isSelected =
                                              activeCustomPresetId === item.id;
                                            const isEditing =
                                              editingCustomPresetId === item.id;
                                            return isEditing ? (
                                              <div
                                                key={item.id}
                                                className="flex w-full items-center gap-2 pt-1"
                                              >
                                                <Input
                                                  label="Profil umbenennen"
                                                  value={
                                                    editingCustomPresetName
                                                  }
                                                  onChange={(e) => {
                                                    setEditingCustomPresetName(
                                                      e.target.value,
                                                    );
                                                  }}
                                                />
                                                <Button
                                                  variant="primary"
                                                  onClick={() => {
                                                    handleUpdateCustomPreset(
                                                      item.id,
                                                      editingCustomPresetName,
                                                    );
                                                  }}
                                                >
                                                  OK
                                                </Button>
                                                <Button
                                                  variant="ghost"
                                                  onClick={() => {
                                                    setEditingCustomPresetId(
                                                      null,
                                                    );
                                                  }}
                                                >
                                                  Abbrechen
                                                </Button>
                                              </div>
                                            ) : (
                                              <div
                                                key={item.id}
                                                className="inline-flex items-center gap-1 rounded-full border border-[var(--sn-border-subtle)] bg-white/[0.04] pl-3 pr-1.5 py-1 text-xs"
                                              >
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    selectCustomPreset(item);
                                                  }}
                                                  className={`font-semibold cursor-pointer ${
                                                    isSelected
                                                      ? 'text-brand'
                                                      : 'text-white'
                                                  }`}
                                                >
                                                  {item.name}
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setEditingCustomPresetId(
                                                      item.id,
                                                    );
                                                    setEditingCustomPresetName(
                                                      item.name,
                                                    );
                                                  }}
                                                  className="px-1.5 text-[11px] text-studio-muted hover:text-white cursor-pointer"
                                                  title="Umbenennen"
                                                >
                                                  ✎
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    handleDeleteCustomPreset(
                                                      item,
                                                    );
                                                  }}
                                                  className="px-1.5 text-[11px] text-studio-muted hover:text-[var(--sn-danger)] cursor-pointer"
                                                  title="Löschen"
                                                >
                                                  ✕
                                                </button>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : null}

                                      {/* Audio-Render Download */}
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                                        <div className="flex items-center gap-1">
                                          {(
                                            [
                                              'mp3',
                                              'flac',
                                              'wav',
                                              'opus',
                                              'aac',
                                            ] as const
                                          ).map((fmt) => (
                                            <button
                                              key={fmt}
                                              type="button"
                                              onClick={() => {
                                                setRenderOutputFormat(fmt);
                                              }}
                                              className={`rounded-lg px-2 py-1 text-[11px] font-semibold uppercase transition cursor-pointer ${
                                                renderOutputFormat === fmt
                                                  ? 'bg-brand text-white'
                                                  : 'sn-topbar-dock text-studio-muted hover:text-white'
                                              }`}
                                            >
                                              {fmt}
                                            </button>
                                          ))}
                                        </div>

                                        <a
                                          href={sonoraApi.getTrackRenderUrl(
                                            currentItem.track.id,
                                            {
                                              preset: activeCustomPresetId
                                                ? `custom:${activeCustomPresetId}`
                                                : activePreset.presetId,
                                              format: renderOutputFormat,
                                              intensity: Number(
                                                (
                                                  effectIntensityPercent / 100
                                                ).toFixed(2),
                                              ),
                                              download: true,
                                            },
                                          )}
                                          download
                                          className="sn-btn sn-btn-primary text-xs"
                                        >
                                          Mit Effekt herunterladen (
                                          {renderOutputFormat.toUpperCase()})
                                        </a>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : null}
      </PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
}
