import {
  type AudioEffectPresetDefinition,
  BUILT_IN_TEN_BAND_EQ_PRESETS,
  type BuiltInAudioPresetId,
  ConfigError,
  type CustomAudioPreset,
  type InternetRadioStation,
  calculateJamDriftCorrection,
  clampNumberToRange,
  getBuiltInAudioPresetEntry,
  type JamDriftCorrectionResult,
  normalizeAudioPresetDefinition,
  type TenBandEqState,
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
import { useToast } from '../design-system/components.js';
import {
  type ArtworkTintPreset,
  clampSliderValue,
} from '../design-system/theme.js';
import {
  type ExtractedCoverPalette,
  extractPaletteFromImageUrl,
  getFallbackCoverPalette,
} from '../features/player/cover-colors.js';
import { FullscreenPlayer } from '../features/player/FullscreenPlayer.js';
import { MiniPlayer } from '../features/player/MiniPlayer.js';
import { SignalPathPopover } from '../features/player/SignalPathPopover.js';
import {
  type EqPresetCategory,
  type FullscreenStageTab,
  resolveFullscreenStageLayout,
  type SleepTimerMode,
  type SleepTimerOption,
} from '../features/player/types.js';
import {
  loadCrossfadeSeconds,
  loadPlayerPrefs,
  saveCrossfadeSeconds,
  savePlayerPrefs,
} from '../prefs.js';
import {
  computeEqualPowerGains,
  DEFAULT_TEN_BAND_EQ_STATE,
  detectAudioPlatformCapabilities,
  mapInteractiveEqDragToParameters,
  type ReplayGainMode,
  type ResolvedAudioGraphSpec,
  resolveEffectiveGraphSpec,
  resolveInteractiveEqNode,
  WebAudioEffectsController,
} from './effects-engine.js';
import {
  advanceQueueTrack,
  computeNextShuffleIndex,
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
  setQueueShuffle,
  setQueueTracks,
  type StreamFormatProfile,
} from './queue.js';

export {
  type EqPresetCategory,
  type ExtractedCoverPalette,
  type FullscreenStageTab,
  resolveFullscreenStageLayout,
  type SleepTimerMode,
  type SleepTimerOption,
};

export interface PlayerContextValue {
  queue: QueueState;
  currentItem: QueueItem | null;
  activeRadioStation: InternetRadioStation | null;
  isPlaying: boolean;
  /** Reads the live playback position without subscribing to per-tick updates. */
  getPositionSec: () => number;
  volumePercent: number;
  isMuted: boolean;
  streamFormat: StreamFormatProfile;
  replayGainEnabled: boolean;
  replayGainMode: ReplayGainMode;
  setReplayGainMode: (mode: ReplayGainMode) => void;
  replayGainPreampDb: number;
  setReplayGainPreampDb: (db: number) => void;
  playbackSpeed: number;
  setPlaybackSpeed: (speed: number) => void;
  tenBandEq: TenBandEqState;
  setTenBandEq: (
    next: TenBandEqState | ((prev: TenBandEqState) => TenBandEqState),
  ) => void;
  applyTenBandEqPreset: (presetId: string) => void;
  crossfadeSeconds: number;
  setCrossfadeSeconds: (seconds: number) => void;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSec: number | null;
  setSleepTimer: (option: SleepTimerOption) => void;
  artworkTint: ArtworkTintPreset;
  coverPalette: ExtractedCoverPalette;
  isPlayerSheetOpen: boolean;
  setPlayerSheetOpen: (open: boolean) => void;
  openFullscreenAtTab: (tab: FullscreenStageTab) => void;
  isSignalPathOpen: boolean;
  setSignalPathOpen: (open: boolean) => void;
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
  playRadioStation: (station: InternetRadioStation) => void;
  stopRadio: () => void;
  enqueue: (
    track: Track,
    meta?: { artistCredit?: string; albumTitle?: string },
  ) => void;
  enqueueMany: (
    tracks: Track[],
    metaByTrackId?: Record<
      string,
      { artistCredit?: string; albumTitle?: string }
    >,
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
  sampleSpectrumBars: (barCount?: number) => Float32Array;
  sampleWaveformData: (pointCount?: number) => Float32Array;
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
  sleepTimerRemainingSec: number | null;
}

const PlayerTimeContext = createContext<PlayerTimeValue>({
  positionSec: 0,
  durationSec: 0,
  sleepTimerRemainingSec: null,
});

/** Subscribes to the per-tick playback clock; use only in components that render progress. */
export function usePlayerTime(): PlayerTimeValue {
  return useContext(PlayerTimeContext);
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new ConfigError('usePlayer must be used within a PlayerProvider');
  }
  return ctx;
}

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
  const deck0Ref = useRef<HTMLAudioElement | null>(null);
  const deck1Ref = useRef<HTMLAudioElement | null>(null);
  const activeDeckIndexRef = useRef<0 | 1>(0);
  const deckLoadedKeysRef = useRef<[string | null, string | null]>([
    null,
    null,
  ]);
  const crossfadeInProgressRef = useRef(false);
  const crossfadeTimerRef = useRef<number | null>(null);
  const crossfadeRafRef = useRef<number | null>(null);

  const effectsControllerRef = useRef<WebAudioEffectsController | null>(null);
  if (!effectsControllerRef.current) {
    effectsControllerRef.current = new WebAudioEffectsController();
  }

  const scrobbledQueueItemIdRef = useRef<string | null>(null);
  const playingNowQueueItemIdRef = useRef<string | null>(null);
  const activeLyricLineRef = useRef<HTMLButtonElement | null>(null);

  const [queue, setQueue] = useState<QueueState>(() => createEmptyQueueState());
  const queueRef = useRef<QueueState>(queue);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const [activeRadioStation, setActiveRadioStation] =
    useState<InternetRadioStation | null>(null);
  const activeRadioStationRef = useRef<InternetRadioStation | null>(
    activeRadioStation,
  );
  activeRadioStationRef.current = activeRadioStation;

  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const fallbackTranscodeAttemptedRef = useRef<string | null>(null);
  const activeDeckReadyRef = useRef(false);
  const [activeDeckReadyVersion, setActiveDeckReadyVersion] = useState(0);
  const [positionSec, setPositionSecState] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const positionSecRef = useRef(0);
  const durationSecRef = useRef(0);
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

  useEffect(() => {
    durationSecRef.current = durationSec;
  }, [durationSec]);

  const getDeckElement = useCallback(
    (index: 0 | 1): HTMLAudioElement | null =>
      index === 0 ? deck0Ref.current : deck1Ref.current,
    [],
  );

  const getActiveAudioElement = useCallback(
    (): HTMLAudioElement | null => getDeckElement(activeDeckIndexRef.current),
    [getDeckElement],
  );

  const getStandbyDeckIndex = useCallback(
    (active: 0 | 1 = activeDeckIndexRef.current): 0 | 1 =>
      active === 0 ? 1 : 0,
    [],
  );

  const getPositionSec = useCallback(() => {
    const audio = getActiveAudioElement();
    return audio ? audio.currentTime : positionSecRef.current;
  }, [getActiveAudioElement]);

  const [initialPrefs] = useState(() => loadPlayerPrefs());
  const [volumePercent, setVolumeState] = useState(initialPrefs.volumePercent);
  const [isMuted, setIsMuted] = useState(initialPrefs.isMuted);
  const [streamFormat, setStreamFormat] = useState<StreamFormatProfile>(
    initialPrefs.streamFormat,
  );
  const [replayGainEnabled, setReplayGainEnabledState] = useState(
    initialPrefs.replayGainEnabled,
  );
  const [replayGainMode, setReplayGainModeState] = useState<ReplayGainMode>(
    initialPrefs.replayGainEnabled ? 'track' : 'off',
  );
  const [replayGainPreampDb, setReplayGainPreampDbState] = useState(0);
  const [playbackSpeed, setPlaybackSpeedState] = useState(1.0);
  const [tenBandEq, setTenBandEq] = useState<TenBandEqState>(
    DEFAULT_TEN_BAND_EQ_STATE,
  );
  const [crossfadeSeconds, setCrossfadeSecondsState] = useState(() =>
    loadCrossfadeSeconds(),
  );
  const [crossfadeVersion, setCrossfadeVersion] = useState(0);

  const setReplayGainEnabled = useCallback((enabled: boolean) => {
    setReplayGainEnabledState(enabled);
    setReplayGainModeState(enabled ? 'track' : 'off');
  }, []);

  const setReplayGainMode = useCallback((mode: ReplayGainMode) => {
    setReplayGainModeState(mode);
    setReplayGainEnabledState(mode !== 'off');
  }, []);

  const setReplayGainPreampDb = useCallback((db: number) => {
    setReplayGainPreampDbState(clampNumberToRange(db, -12, 12, 0));
  }, []);

  const setPlaybackSpeed = useCallback((speed: number) => {
    setPlaybackSpeedState(clampNumberToRange(speed, 0.5, 2.0, 1.0));
  }, []);

  const applyTenBandEqPreset = useCallback((presetId: string) => {
    void effectsControllerRef.current?.resumeOnGesture();
    const found = BUILT_IN_TEN_BAND_EQ_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setTenBandEq({
      enabled: found.id !== 'flat',
      preampDb: found.preampDb,
      bands: [...found.bands],
    });
  }, []);

  const volumePercentRef = useRef(volumePercent);
  const isMutedRef = useRef(isMuted);
  const streamFormatRef = useRef(streamFormat);
  const crossfadeSecondsRef = useRef(crossfadeSeconds);

  useEffect(() => {
    volumePercentRef.current = volumePercent;
  }, [volumePercent]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    streamFormatRef.current = streamFormat;
  }, [streamFormat]);

  useEffect(() => {
    crossfadeSecondsRef.current = crossfadeSeconds;
  }, [crossfadeSeconds]);

  useEffect(() => {
    savePlayerPrefs({
      volumePercent,
      isMuted,
      streamFormat,
      replayGainEnabled,
    });
  }, [volumePercent, isMuted, streamFormat, replayGainEnabled]);

  useEffect(() => {
    saveCrossfadeSeconds(crossfadeSeconds);
  }, [crossfadeSeconds]);

  const setCrossfadeSeconds = useCallback((seconds: number) => {
    setCrossfadeSecondsState(clampSliderValue(Math.round(seconds), 0, 8));
  }, []);

  // Sleep Timer state (snapshot in PlayerContext, live countdown in PlayerTimeContext)
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepTimerEndsAtMs, setSleepTimerEndsAtMs] = useState<number | null>(
    null,
  );
  const [sleepTimerSnapshotSec, setSleepTimerSnapshotSec] = useState<
    number | null
  >(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<
    number | null
  >(null);
  const sleepTimerModeRef = useRef<SleepTimerMode>(sleepTimerMode);
  useEffect(() => {
    sleepTimerModeRef.current = sleepTimerMode;
  }, [sleepTimerMode]);

  const [isPlayerSheetOpen, setPlayerSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<FullscreenStageTab>('now-playing');
  const [isSignalPathOpen, setSignalPathOpen] = useState(false);
  const [trackLyrics, setTrackLyrics] = useState<TrackLyrics | null>(null);
  const [lyricsOffsetMs, setLyricsOffsetMs] = useState(0);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const loadedLyricsTrackIdRef = useRef<string | null>(null);

  const openFullscreenAtTab = useCallback((tab: FullscreenStageTab) => {
    setSheetTab(tab);
    setPlayerSheetOpen(true);
  }, []);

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
  const [foregroundOnlyFallback] = useState(true);
  const [isBackgrounded, setIsBackgrounded] = useState(false);

  const platformCaps = useMemo(() => detectAudioPlatformCapabilities(), []);
  const currentItem = useMemo(() => getCurrentQueueItem(queue), [queue]);
  const nextItem = useMemo(() => peekNextQueueItem(queue), [queue]);
  const currentItemRef = useRef<QueueItem | null>(currentItem);
  useEffect(() => {
    currentItemRef.current = currentItem;
  }, [currentItem]);

  const [coverPalette, setCoverPalette] = useState<ExtractedCoverPalette>(() =>
    getFallbackCoverPalette('default'),
  );
  const artworkTint = coverPalette.tintPreset;

  useEffect(() => {
    if (!currentItem) {
      setCoverPalette(getFallbackCoverPalette('default'));
      return;
    }

    const seed = `${currentItem.track.title}-${currentItem.albumTitle ?? currentItem.track.albumId ?? ''}`;
    const fallback = getFallbackCoverPalette(seed);
    setCoverPalette(fallback);

    if (!currentItem.track.coverArtPath) {
      return;
    }

    const abortController = new AbortController();
    const coverSrc = sonoraApi.getCoverUrl(currentItem.track.id, '128');
    void extractPaletteFromImageUrl(
      coverSrc,
      seed,
      abortController.signal,
    ).then((extracted) => {
      if (!abortController.signal.aborted) {
        setCoverPalette(extracted);
      }
    });

    return () => {
      abortController.abort();
    };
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
      const activeEl = getActiveAudioElement();
      if (!hidden && activeEl && !activeEl.paused) {
        void effectsControllerRef.current?.resumeOnGesture();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [getActiveAudioElement]);

  const effectiveBypass =
    isEffectBypassed ||
    (foregroundOnlyFallback &&
      isBackgrounded &&
      platformCaps.backgroundAudioContextRisk);

  // Pure graph specification (never mutates Web Audio nodes during render)
  const resolvedEffectSpec = useMemo<ResolvedAudioGraphSpec>(() => {
    return resolveEffectiveGraphSpec(activePreset, {
      intensity: clampSliderValue(effectIntensityPercent, 0, 100) / 100,
      bypass: effectiveBypass,
      masterVolume: clampSliderValue(volumePercent, 0, 100) / 100,
      muted: isMuted,
      playbackSpeed,
      tenBandEq,
      replayGain: {
        enabled: replayGainEnabled && replayGainMode !== 'off',
        mode: replayGainMode,
        preampDb: replayGainPreampDb,
        trackGainDb: currentItem?.track.replaygainTrackGain ?? null,
        trackPeak: currentItem?.track.replaygainTrackPeak ?? null,
        albumGainDb: currentItem?.track.replaygainAlbumGain ?? null,
        albumPeak: currentItem?.track.replaygainAlbumPeak ?? null,
      },
    });
  }, [
    activePreset,
    currentItem,
    effectIntensityPercent,
    effectiveBypass,
    isMuted,
    playbackSpeed,
    replayGainEnabled,
    replayGainMode,
    replayGainPreampDb,
    tenBandEq,
    volumePercent,
  ]);

  const activePresetRef = useRef(activePreset);
  const resolvedEffectSpecRef = useRef(resolvedEffectSpec);
  useEffect(() => {
    activePresetRef.current = activePreset;
    resolvedEffectSpecRef.current = resolvedEffectSpec;
  }, [activePreset, resolvedEffectSpec]);

  const reapplyActiveEffectsToDecks = useCallback(() => {
    const controller = effectsControllerRef.current;
    if (!controller) return;
    const activeEl = getActiveAudioElement();
    const standbyIdx = getStandbyDeckIndex();
    const standbyEl = getDeckElement(standbyIdx);
    const requiresDspGraph =
      !resolvedEffectSpec.bypassed ||
      resolvedEffectSpec.tenBandEq.enabled ||
      (!platformCaps.backgroundAudioContextRisk &&
        Math.abs(resolvedEffectSpec.replayGainLinear - 1) > 0.005);
    if (requiresDspGraph || controller.hasInitializedGraph()) {
      controller.attachMediaElements(activeEl, standbyEl);
      if (!crossfadeInProgressRef.current) {
        controller.setActiveMediaElement(activeEl, standbyEl);
      }
    }
    controller.applyPreset(
      activePreset,
      {
        intensity: clampSliderValue(effectIntensityPercent, 0, 100) / 100,
        bypass: effectiveBypass,
        masterVolume: clampSliderValue(volumePercent, 0, 100) / 100,
        muted: isMuted,
        playbackSpeed,
        tenBandEq,
        replayGain: {
          enabled: replayGainEnabled && replayGainMode !== 'off',
          mode: replayGainMode,
          preampDb: replayGainPreampDb,
          trackGainDb: currentItem?.track.replaygainTrackGain ?? null,
          trackPeak: currentItem?.track.replaygainTrackPeak ?? null,
          albumGainDb: currentItem?.track.replaygainAlbumGain ?? null,
          albumPeak: currentItem?.track.replaygainAlbumPeak ?? null,
        },
      },
      [deck0Ref.current, deck1Ref.current],
    );
  }, [
    activePreset,
    currentItem,
    effectIntensityPercent,
    effectiveBypass,
    getActiveAudioElement,
    getDeckElement,
    getStandbyDeckIndex,
    isMuted,
    platformCaps.backgroundAudioContextRisk,
    playbackSpeed,
    replayGainEnabled,
    replayGainMode,
    replayGainPreampDb,
    resolvedEffectSpec.bypassed,
    resolvedEffectSpec.replayGainLinear,
    resolvedEffectSpec.tenBandEq.enabled,
    tenBandEq,
    volumePercent,
  ]);

  const reapplyActiveEffectsRef = useRef(reapplyActiveEffectsToDecks);
  reapplyActiveEffectsRef.current = reapplyActiveEffectsToDecks;

  // Lazily attach <audio> elements to WebAudioEffectsController only when DSP/EQ/ReplayGain is active.
  // Keeping <audio> uncaptured when effects are off guarantees reliable iOS Safari/PWA background playback.
  useEffect(() => {
    reapplyActiveEffectsToDecks();
  }, [reapplyActiveEffectsToDecks]);

  const syncDeckVolumes = useCallback(() => {
    const ctxState = effectsControllerRef.current?.getAudioContextState();
    const activeEl = getActiveAudioElement();
    const standbyEl = getDeckElement(getStandbyDeckIndex());
    const outputGain = clampNumberToRange(
      resolvedEffectSpecRef.current.outputGainLinear,
      0,
      1,
      1,
    );

    if (activeEl) {
      if (!crossfadeInProgressRef.current) {
        activeEl.volume = ctxState === 'uninitialized' ? outputGain : 1;
      }
      activeEl.muted = isMutedRef.current;
    }
    if (standbyEl) {
      if (!crossfadeInProgressRef.current) {
        standbyEl.volume = ctxState === 'uninitialized' ? outputGain : 1;
      }
      standbyEl.muted = isMutedRef.current;
    }
  }, [getActiveAudioElement, getDeckElement, getStandbyDeckIndex]);

  useEffect(() => {
    syncDeckVolumes();
  }, [
    isMuted,
    resolvedEffectSpec.outputGainLinear,
    syncDeckVolumes,
    volumePercent,
  ]);

  const cancelActiveCrossfade = useCallback(() => {
    if (crossfadeTimerRef.current !== null) {
      window.clearTimeout(crossfadeTimerRef.current);
      crossfadeTimerRef.current = null;
    }
    if (crossfadeRafRef.current !== null) {
      window.cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = null;
    }

    const activeIdx = activeDeckIndexRef.current;
    const standbyIdx = activeIdx === 0 ? 1 : 0;
    const activeEl = getDeckElement(activeIdx);
    const standbyEl = getDeckElement(standbyIdx);

    if (standbyEl && crossfadeInProgressRef.current) {
      standbyEl.pause();
    }
    effectsControllerRef.current?.setActiveMediaElement(activeEl, standbyEl);
    crossfadeInProgressRef.current = false;
    syncDeckVolumes();
  }, [getDeckElement, syncDeckVolumes]);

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

  // Cleanup active crossfade timers / animation frames on unmount
  useEffect(() => {
    return () => {
      if (crossfadeTimerRef.current !== null) {
        window.clearTimeout(crossfadeTimerRef.current);
      }
      if (crossfadeRafRef.current !== null) {
        window.cancelAnimationFrame(crossfadeRafRef.current);
      }
    };
  }, []);

  const buildTrackStreamUrl = useCallback(
    (
      trackId: string,
      format: StreamFormatProfile,
      trackMeta?: Pick<Track, 'codec' | 'filePath'>,
    ): string => {
      if (format === 'raw') {
        const isAppleWebKit =
          platformCaps.isIosWebKit ||
          (typeof navigator !== 'undefined' &&
            /AppleWebKit/i.test(navigator.userAgent) &&
            !/Chrome|Chromium|Edg|OPR|Firefox/i.test(navigator.userAgent));
        if (isAppleWebKit && trackMeta) {
          const codecLower = (trackMeta.codec ?? '').toLowerCase();
          const pathLower = trackMeta.filePath.toLowerCase();
          if (
            codecLower === 'vorbis' ||
            codecLower === 'opus' ||
            codecLower === 'wavpack' ||
            codecLower === 'dsd' ||
            /\.(ogg|opus|wv|dsf|dff|wma|ape)$/i.test(pathLower)
          ) {
            return sonoraApi.getStreamUrl(trackId, {
              format: 'aac',
              maxBitrate: 320,
            });
          }
        }
        return sonoraApi.getStreamUrl(trackId, {
          format: 'raw',
          maxBitrate: 9216,
        });
      }
      if (format === 'opus' && platformCaps.isIosWebKit) {
        return sonoraApi.getStreamUrl(trackId, {
          format: 'aac',
          maxBitrate: 320,
        });
      }
      const defaultBitrate = format === 'opus' ? 512 : 320;
      return sonoraApi.getStreamUrl(trackId, {
        format,
        maxBitrate: defaultBitrate,
      });
    },
    [platformCaps.isIosWebKit],
  );

  // Sync active deck source ONLY when activeRadioStation, currentItem or streamFormat changes
  useEffect(() => {
    const activeIdx = activeDeckIndexRef.current;
    const audio = getDeckElement(activeIdx);
    if (!audio) return;

    if (activeRadioStation) {
      cancelActiveCrossfade();
      activeDeckReadyRef.current = false;
      const standbyIdx = getStandbyDeckIndex(activeIdx);
      const standbyEl = getDeckElement(standbyIdx);
      if (standbyEl) {
        standbyEl.pause();
        standbyEl.removeAttribute('src');
        deckLoadedKeysRef.current[standbyIdx] = null;
      }

      const radioUrl = sonoraApi.getRadioStreamUrl(activeRadioStation.id);
      const loadKey = `radio:${activeRadioStation.id}:${radioUrl}`;
      const targetHref =
        typeof window !== 'undefined'
          ? new URL(radioUrl, window.location.origin).href
          : radioUrl;

      if (
        deckLoadedKeysRef.current[activeIdx] !== loadKey ||
        audio.src !== targetHref
      ) {
        deckLoadedKeysRef.current[activeIdx] = loadKey;
        setPositionSec(0);
        setDurationSec(0);
        audio.src = radioUrl;
        audio.load();
      }
      return;
    }

    if (!currentItem) {
      cancelActiveCrossfade();
      activeDeckReadyRef.current = false;
      deckLoadedKeysRef.current = [null, null];
      for (const deck of [deck0Ref.current, deck1Ref.current]) {
        if (deck) {
          deck.pause();
          deck.removeAttribute('src');
        }
      }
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

    const streamUrl = buildTrackStreamUrl(
      currentItem.track.id,
      streamFormat,
      currentItem.track,
    );
    const loadKey = `${currentItem.queueItemId}:${streamUrl}`;
    const targetHref =
      typeof window !== 'undefined'
        ? new URL(streamUrl, window.location.origin).href
        : streamUrl;

    if (
      deckLoadedKeysRef.current[activeIdx] !== loadKey ||
      audio.src !== targetHref
    ) {
      activeDeckReadyRef.current = false;
      deckLoadedKeysRef.current[activeIdx] = loadKey;
      setPositionSec(Math.floor(pendingSeekSecRef.current ?? 0));
      audio.src = streamUrl;
      audio.load();
    }
  }, [
    activeRadioStation,
    buildTrackStreamUrl,
    cancelActiveCrossfade,
    currentItem,
    getDeckElement,
    getStandbyDeckIndex,
    setPositionSec,
    streamFormat,
  ]);

  // Sync play/pause on the active deck without resetting position
  useEffect(() => {
    const audio = getActiveAudioElement();
    if (!audio || (!currentItem && !activeRadioStation)) return;

    if (isPlaying) {
      if (audio.paused) {
        void audio.play().catch(() => {
          setIsPlaying(false);
        });
      }
    } else if (!audio.paused) {
      audio.pause();
    }
  }, [
    activeRadioStation,
    currentItem,
    getActiveAudioElement,
    isPlaying,
    streamFormat,
  ]);

  // Preload the predicted next track onto the standby deck only after the active deck has buffered enough
  useEffect(() => {
    if (crossfadeInProgressRef.current) return;
    const standbyIdx = getStandbyDeckIndex();
    const preload = getDeckElement(standbyIdx);
    if (!preload) return;

    if (
      activeRadioStation ||
      platformCaps.backgroundAudioContextRisk ||
      !nextItem ||
      queue.repeat === 'one' ||
      (currentItem && nextItem.queueItemId === currentItem.queueItemId)
    ) {
      deckLoadedKeysRef.current[standbyIdx] = null;
      preload.pause();
      preload.removeAttribute('src');
      return;
    }

    if (!activeDeckReadyRef.current) {
      return;
    }

    const nextUrl = buildTrackStreamUrl(
      nextItem.track.id,
      streamFormat,
      nextItem.track,
    );
    const loadKey = `${nextItem.queueItemId}:${nextUrl}`;
    const targetHref =
      typeof window !== 'undefined'
        ? new URL(nextUrl, window.location.origin).href
        : nextUrl;

    if (
      deckLoadedKeysRef.current[standbyIdx] !== loadKey ||
      preload.src !== targetHref
    ) {
      deckLoadedKeysRef.current[standbyIdx] = loadKey;
      preload.src = nextUrl;
      preload.load();
    }
  }, [
    activeDeckReadyVersion,
    activeRadioStation,
    buildTrackStreamUrl,
    crossfadeVersion,
    currentItem,
    getDeckElement,
    getStandbyDeckIndex,
    nextItem,
    platformCaps.backgroundAudioContextRisk,
    queue.repeat,
    streamFormat,
  ]);

  // Lazy-fetch synchronized/plain lyrics only when FullscreenPlayer is open or lyrics tab is active
  const loadCurrentTrackLyrics = useCallback(
    (trackId: string, refresh = false) => {
      loadedLyricsTrackIdRef.current = trackId;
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
    if (activeRadioStation || !currentItem) {
      loadedLyricsTrackIdRef.current = null;
      setTrackLyrics(null);
      setIsLoadingLyrics(false);
      return;
    }
    if (loadedLyricsTrackIdRef.current !== currentItem.track.id) {
      setTrackLyrics(null);
      setLyricsOffsetMs(0);
    }
    if (!isPlayerSheetOpen && sheetTab !== 'lyrics') {
      return;
    }
    if (loadedLyricsTrackIdRef.current === currentItem.track.id) {
      return;
    }
    loadCurrentTrackLyrics(currentItem.track.id, false);
  }, [
    activeRadioStation,
    currentItem,
    isPlayerSheetOpen,
    loadCurrentTrackLyrics,
    sheetTab,
  ]);

  // Dispatch ListenBrainz playing_now notification once per queue item when playing
  useEffect(() => {
    if (activeRadioStation || !currentItem || !isPlaying) return;
    if (playingNowQueueItemIdRef.current === currentItem.queueItemId) return;
    playingNowQueueItemIdRef.current = currentItem.queueItemId;
    void sonoraApi.submitScrobblePlayingNow(currentItem.track.id).catch(() => {
      // Non-fatal if ListenBrainz is disabled or offline
    });
  }, [activeRadioStation, currentItem, isPlaying]);

  const adjustLyricsOffset = useCallback((deltaMs: number | 'reset') => {
    if (deltaMs === 'reset') {
      setLyricsOffsetMs(0);
      return;
    }
    setLyricsOffsetMs((prev) =>
      Math.max(-10_000, Math.min(10_000, prev + deltaMs)),
    );
  }, []);

  const activeLyricIndex = useMemo(() => {
    if (
      !trackLyrics ||
      !trackLyrics.isSynced ||
      trackLyrics.lines.length === 0
    ) {
      return -1;
    }
    const posMs = positionSec * 1000 + lyricsOffsetMs;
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
  }, [lyricsOffsetMs, positionSec, trackLyrics]);

  // Sleep timer countdown interval
  const setSleepTimer = useCallback(
    (option: SleepTimerOption) => {
      if (option === 'off') {
        setSleepTimerMode('off');
        setSleepTimerEndsAtMs(null);
        setSleepTimerSnapshotSec(null);
        setSleepTimerRemainingSec(null);
        pushToast('Schlaf-Timer deaktiviert', 'info');
        return;
      }
      if (option === 'end-of-track') {
        setSleepTimerMode('end-of-track');
        setSleepTimerEndsAtMs(null);
        setSleepTimerSnapshotSec(null);
        setSleepTimerRemainingSec(null);
        pushToast('Schlaf-Timer: Stoppt nach diesem Titel', 'info');
        return;
      }
      const endsAt = Date.now() + option * 60_000;
      const initialSec = option * 60;
      setSleepTimerMode('timed');
      setSleepTimerEndsAtMs(endsAt);
      setSleepTimerSnapshotSec(initialSec);
      setSleepTimerRemainingSec(initialSec);
      pushToast(`Schlaf-Timer: ${String(option)} Minuten`, 'info');
    },
    [pushToast],
  );

  useEffect(() => {
    if (sleepTimerMode !== 'timed' || sleepTimerEndsAtMs === null) {
      return;
    }
    const updateCountdown = () => {
      const remMs = sleepTimerEndsAtMs - Date.now();
      if (remMs <= 0) {
        cancelActiveCrossfade();
        const activeEl = getActiveAudioElement();
        activeEl?.pause();
        setIsPlaying(false);
        setSleepTimerMode('off');
        setSleepTimerEndsAtMs(null);
        setSleepTimerSnapshotSec(null);
        setSleepTimerRemainingSec(null);
        pushToast('Schlaf-Timer abgelaufen — Wiedergabe pausiert', 'info');
        return;
      }
      setSleepTimerRemainingSec(Math.ceil(remMs / 1000));
    };

    updateCountdown();
    const timer = window.setInterval(updateCountdown, 500);
    return () => {
      window.clearInterval(timer);
    };
  }, [
    cancelActiveCrossfade,
    getActiveAudioElement,
    pushToast,
    sleepTimerEndsAtMs,
    sleepTimerMode,
  ]);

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
          : Math.round(durationSecRef.current * 1000),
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
    [onHistoryRecorded],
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
      const activeAudio = getActiveAudioElement();
      const posMs = Math.max(
        0,
        Math.round((activeAudio?.currentTime ?? positionSecRef.current) * 1000),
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
    [currentItem, getActiveAudioElement, queue.items],
  );

  // Hydrate last cross-device queue & position once on authenticated mount (paused)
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

  // Debounced cross-device queue persistence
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

  // Flush progress when app goes to background or unloads
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    const flushOnHide = () => {
      if (jamSyncActiveRef.current) return;
      const cur = currentItemRef.current;
      if (cur && !activeRadioStationRef.current) {
        const activeAudio = getActiveAudioElement();
        const posMs = Math.max(
          0,
          Math.round(
            (activeAudio?.currentTime ?? positionSecRef.current) * 1000,
          ),
        );
        if (posMs >= 1000) {
          flushPlaybackProgress(cur, posMs, false);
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
  }, [flushPlaybackProgress, getActiveAudioElement, persistPlayerQueueState]);

  const playTrack = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
      cancelActiveCrossfade();
      void effectsControllerRef.current?.resumeOnGesture();
      activeRadioStationRef.current = null;
      setActiveRadioStation(null);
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
    [cancelActiveCrossfade],
  );

  const playTrackAtPosition = useCallback(
    (
      track: Track,
      positionMs: number,
      meta?: { artistCredit?: string; albumTitle?: string },
    ) => {
      cancelActiveCrossfade();
      void effectsControllerRef.current?.resumeOnGesture();
      activeRadioStationRef.current = null;
      setActiveRadioStation(null);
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
    [cancelActiveCrossfade, setPositionSec],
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
      cancelActiveCrossfade();
      void effectsControllerRef.current?.resumeOnGesture();
      activeRadioStationRef.current = null;
      setActiveRadioStation(null);
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      pendingSeekSecRef.current = null;
      setQueue((prev) =>
        setQueueTracks(prev, tracks, startIndex, metaByTrackId),
      );
      setIsPlaying(true);
    },
    [cancelActiveCrossfade],
  );

  const playRadioStation = useCallback(
    (station: InternetRadioStation) => {
      cancelActiveCrossfade();
      void effectsControllerRef.current?.resumeOnGesture();
      jamSyncActiveRef.current = false;
      pendingSeekSecRef.current = null;
      setPlayerSheetOpen(false);
      setPositionSec(0);
      setDurationSec(0);
      activeRadioStationRef.current = station;
      setActiveRadioStation(station);
      setIsPlaying(true);
    },
    [cancelActiveCrossfade, setPositionSec],
  );

  const stopRadio = useCallback(() => {
    cancelActiveCrossfade();
    deckLoadedKeysRef.current = [null, null];
    for (const deck of [deck0Ref.current, deck1Ref.current]) {
      if (deck) {
        deck.pause();
        deck.removeAttribute('src');
        deck.load();
      }
    }
    activeRadioStationRef.current = null;
    setActiveRadioStation(null);
    setPositionSec(0);
    setDurationSec(0);
    setIsPlaying(false);
  }, [cancelActiveCrossfade, setPositionSec]);

  const enqueue = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      setQueue((prev) => {
        const next = enqueueTrack(prev, track, meta);
        if (prev.items.length === 0) {
          activeRadioStationRef.current = null;
          setActiveRadioStation(null);
          void effectsControllerRef.current?.resumeOnGesture();
          setIsPlaying(true);
        }
        return next;
      });
      pushToast(`„${track.title}“ zur Warteschlange hinzugefügt`, 'info');
    },
    [pushToast],
  );

  const enqueueMany = useCallback(
    (
      tracks: Track[],
      metaByTrackId?: Record<
        string,
        { artistCredit?: string; albumTitle?: string }
      >,
    ) => {
      if (tracks.length === 0) return;
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      setQueue((prev) => {
        let next = prev;
        for (const t of tracks) {
          next = enqueueTrack(next, t, metaByTrackId?.[t.id]);
        }
        if (prev.items.length === 0) {
          activeRadioStationRef.current = null;
          setActiveRadioStation(null);
          void effectsControllerRef.current?.resumeOnGesture();
          setIsPlaying(true);
        }
        return next;
      });
      pushToast(
        `${String(tracks.length)} Titel zur Warteschlange hinzugefügt`,
        'info',
      );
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
          activeRadioStationRef.current = null;
          setActiveRadioStation(null);
          void effectsControllerRef.current?.resumeOnGesture();
          setIsPlaying(true);
        }
        return next;
      });
      pushToast(`„${track.title}“ läuft als Nächstes`, 'info');
    },
    [pushToast],
  );

  const playCurrent = useCallback(() => {
    const audio = getActiveAudioElement();
    const activeIdx = activeDeckIndexRef.current;
    const radioStation = activeRadioStationRef.current;
    if (radioStation) {
      if (!audio) return;
      void effectsControllerRef.current?.resumeOnGesture();
      const radioUrl = sonoraApi.getRadioStreamUrl(radioStation.id);
      const nextLoadKey = `radio:${radioStation.id}:${radioUrl}`;
      if (deckLoadedKeysRef.current[activeIdx] !== nextLoadKey) {
        deckLoadedKeysRef.current[activeIdx] = nextLoadKey;
        audio.src = radioUrl;
        audio.load();
      }
      setIsPlaying(true);
      void audio.play().catch(() => {
        setIsPlaying(false);
      });
      return;
    }

    if (!currentItemRef.current || !audio) return;
    void effectsControllerRef.current?.resumeOnGesture();
    setIsPlaying(true);
    void audio.play().catch(() => {
      setIsPlaying(false);
    });
  }, [getActiveAudioElement]);

  const pauseCurrent = useCallback(() => {
    const audio = getActiveAudioElement();
    if (!audio) return;
    cancelActiveCrossfade();
    audio.pause();
    if (activeRadioStationRef.current) {
      const activeIdx = activeDeckIndexRef.current;
      audio.removeAttribute('src');
      audio.load();
      deckLoadedKeysRef.current[activeIdx] = null;
    }
    setIsPlaying(false);
  }, [cancelActiveCrossfade, getActiveAudioElement]);

  const togglePlayPause = useCallback(() => {
    if (!activeRadioStationRef.current && !currentItemRef.current) return;
    if (isPlaying) {
      pauseCurrent();
    } else {
      playCurrent();
    }
  }, [isPlaying, pauseCurrent, playCurrent]);

  const nextTrack = useCallback(() => {
    cancelActiveCrossfade();
    void effectsControllerRef.current?.resumeOnGesture();
    activeRadioStationRef.current = null;
    setActiveRadioStation(null);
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
  }, [cancelActiveCrossfade]);

  const prevTrack = useCallback(() => {
    cancelActiveCrossfade();
    void effectsControllerRef.current?.resumeOnGesture();
    activeRadioStationRef.current = null;
    setActiveRadioStation(null);
    pendingSeekSecRef.current = null;
    const audio = getActiveAudioElement();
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
  }, [cancelActiveCrossfade, getActiveAudioElement, setPositionSec]);

  const seekToSeconds = useCallback(
    (seconds: number) => {
      if (activeRadioStationRef.current) return;
      cancelActiveCrossfade();
      pendingSeekSecRef.current = null;
      const clamped = clampSliderValue(
        seconds,
        0,
        Math.max(1, durationSecRef.current),
      );
      setPositionSec(clamped);
      const audio = getActiveAudioElement();
      if (audio) {
        audio.currentTime = clamped;
      }
    },
    [cancelActiveCrossfade, getActiveAudioElement, setPositionSec],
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

  const selectQueueIndex = useCallback(
    (index: number) => {
      cancelActiveCrossfade();
      void effectsControllerRef.current?.resumeOnGesture();
      activeRadioStationRef.current = null;
      setActiveRadioStation(null);
      pendingSeekSecRef.current = null;
      queueStartedByUserRef.current = true;
      hasHydratedPlayerStateRef.current = true;
      jamSyncActiveRef.current = false;
      setQueue((prev) => {
        if (index < 0 || index >= prev.items.length) return prev;
        return {
          ...prev,
          currentIndex: index,
          upcomingShuffleIndex: prev.shuffle
            ? computeNextShuffleIndex(prev.items.length, index)
            : null,
        };
      });
      setIsPlaying(true);
    },
    [cancelActiveCrossfade],
  );

  const removeFromQueue = useCallback((queueItemId: string) => {
    setQueue((prev) => removeQueueItem(prev, queueItemId));
  }, []);

  const moveInQueue = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => moveQueueItem(prev, fromIndex, toIndex));
  }, []);

  const clearQueue = useCallback(() => {
    cancelActiveCrossfade();
    pendingSeekSecRef.current = null;
    queueStartedByUserRef.current = true;
    hasHydratedPlayerStateRef.current = true;
    jamSyncActiveRef.current = false;
    setQueue((prev) => ({
      ...prev,
      items: [],
      currentIndex: -1,
      upcomingShuffleIndex: null,
    }));
    if (!activeRadioStationRef.current) {
      setIsPlaying(false);
    }
  }, [cancelActiveCrossfade]);

  const toggleShuffle = useCallback(() => {
    setQueue((prev) => setQueueShuffle(prev, !prev.shuffle));
  }, []);

  const cycleRepeat = useCallback(() => {
    setQueue((prev) => ({ ...prev, repeat: cycleRepeatMode(prev.repeat) }));
  }, []);

  // DSP Presets & Studio EQ Callbacks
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

  const applyEqStageNorm = useCallback((normX: number, normY: number) => {
    const cx = clampNumberToRange(normX, 0, 1, 0.5);
    const cy = clampNumberToRange(normY, 0, 1, 0.5);
    void effectsControllerRef.current?.resumeOnGesture();
    setActivePreset((prev) => {
      const baseDef =
        prev.presetId === 'off'
          ? getBuiltInAudioPresetEntry('bass-boost').defaultDefinition
          : prev;
      const mapped = mapInteractiveEqDragToParameters(baseDef.presetId, cx, cy);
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
  }, []);

  const nudgeEqNode = useCallback(
    (deltaX: number, deltaY: number) => {
      const node = resolveInteractiveEqNode(
        activePresetRef.current,
        resolvedEffectSpecRef.current,
      );
      applyEqStageNorm(node.normX + deltaX, node.normY + deltaY);
    },
    [applyEqStageNorm],
  );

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

  const handleSaveCustomPreset = useCallback(
    async (name: string) => {
      const trimmed = name.trim() || `${activePreset.name} (Eigenes)`;
      try {
        const { preset } = await sonoraApi.createCustomAudioPreset({
          name: trimmed,
          definition: {
            ...activePreset,
            name: trimmed,
          },
        });
        setCustomPresets((prev) => [
          preset,
          ...prev.filter((p) => p.id !== preset.id),
        ]);
        setActiveCustomPresetId(preset.id);
        setActivePreset(preset.definition);
        pushToast(`Klangprofil „${preset.name}“ gespeichert`, 'success');
      } catch (err: unknown) {
        pushToast(
          err instanceof Error
            ? err.message
            : 'Klangprofil konnte nicht gespeichert werden',
          'danger',
        );
      }
    },
    [activePreset, pushToast],
  );

  const handleUpdateCustomPreset = useCallback(
    async (presetId: string, newName: string) => {
      const cleanName = newName.trim();
      if (!cleanName) return;
      try {
        const { preset } = await sonoraApi.updateCustomAudioPreset(presetId, {
          name: cleanName,
          definition: {
            ...activePreset,
            name: cleanName,
          },
        });
        setCustomPresets((prev) =>
          prev.map((item) => (item.id === preset.id ? preset : item)),
        );
        if (activeCustomPresetId === preset.id) {
          setActivePreset(preset.definition);
        }
        pushToast(`Klangprofil „${preset.name}“ aktualisiert`, 'success');
      } catch (err: unknown) {
        pushToast(
          err instanceof Error
            ? err.message
            : 'Klangprofil konnte nicht aktualisiert werden',
          'danger',
        );
      }
    },
    [activeCustomPresetId, activePreset, pushToast],
  );

  const handleDeleteCustomPreset = useCallback(
    async (preset: CustomAudioPreset) => {
      try {
        await sonoraApi.deleteCustomAudioPreset(preset.id);
        setCustomPresets((prev) => prev.filter((p) => p.id !== preset.id));
        if (activeCustomPresetId === preset.id) {
          setActiveCustomPresetId(null);
        }
        pushToast(`Klangprofil „${preset.name}“ entfernt`, 'info');
      } catch (err: unknown) {
        pushToast(
          err instanceof Error
            ? err.message
            : 'Klangprofil konnte nicht entfernt werden',
          'danger',
        );
      }
    },
    [activeCustomPresetId, pushToast],
  );

  const sampleSpectrumBars = useCallback((barCount = 32): Float32Array => {
    const safe = Math.max(4, Math.min(64, Math.floor(barCount)));
    return (
      effectsControllerRef.current?.sampleSpectrumBars(safe) ??
      new Float32Array(safe)
    );
  }, []);

  const sampleWaveformData = useCallback((pointCount = 128): Float32Array => {
    const safe = Math.max(16, Math.min(512, Math.floor(pointCount)));
    return (
      effectsControllerRef.current?.sampleWaveformData(safe) ??
      new Float32Array(safe)
    );
  }, []);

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
      cancelActiveCrossfade();
      activeRadioStationRef.current = null;
      setActiveRadioStation(null);
      jamSyncActiveRef.current = true;
      queueStartedByUserRef.current = true;
      pendingSeekSecRef.current = null;
      if (params.tracks.length === 0) {
        setQueue((prev) => ({
          ...prev,
          items: [],
          currentIndex: -1,
          upcomingShuffleIndex: null,
        }));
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
      const audio = getActiveAudioElement();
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
    [cancelActiveCrossfade, getActiveAudioElement, setPositionSec],
  );

  // Sync lock-screen scrub bar position via Media Session API
  const syncMediaSessionPosition = useCallback(
    (audio?: HTMLAudioElement | null) => {
      if (
        typeof navigator === 'undefined' ||
        !('mediaSession' in navigator) ||
        typeof navigator.mediaSession.setPositionState !== 'function'
      ) {
        return;
      }
      const el = audio ?? getActiveAudioElement();
      const rawDuration =
        el && Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : durationSecRef.current;
      if (!Number.isFinite(rawDuration) || rawDuration <= 0) return;
      const rawPos =
        el && Number.isFinite(el.currentTime)
          ? el.currentTime
          : positionSecRef.current;
      const clampedPos = Math.max(0, Math.min(rawPos, rawDuration));
      const rate =
        el && Number.isFinite(el.playbackRate) && el.playbackRate > 0
          ? el.playbackRate
          : 1;
      try {
        navigator.mediaSession.setPositionState({
          duration: rawDuration,
          playbackRate: rate,
          position: clampedPos,
        });
      } catch {
        // Ignore browsers that reject setPositionState transiently
      }
    },
    [getActiveAudioElement],
  );

  // Media Session API integration for lockscreen & hardware controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    if (activeRadioStation) {
      if (typeof MediaMetadata !== 'undefined') {
        const safeArtwork = activeRadioStation.faviconUrl?.startsWith(
          'https://',
        )
          ? [{ src: activeRadioStation.faviconUrl, sizes: '512x512' }]
          : [];
        ms.metadata = new MediaMetadata({
          title: activeRadioStation.name,
          artist: activeRadioStation.genre ?? 'Internet-Radio',
          album: activeRadioStation.country ?? 'Live-Stream',
          artwork: safeArtwork,
        });
      }
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      try {
        ms.setActionHandler('play', () => {
          playCurrent();
        });
        ms.setActionHandler('pause', () => {
          pauseCurrent();
        });
        ms.setActionHandler('stop', () => {
          stopRadio();
        });
      } catch {
        // Ignore unsupported mediaSession handlers on older browsers
      }
      return;
    }

    if (!currentItem) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    const resolveAbsoluteUrl = (pathUrl: string): string => {
      if (typeof window === 'undefined') return pathUrl;
      try {
        return new URL(pathUrl, window.location.origin).href;
      } catch {
        return pathUrl;
      }
    };

    const artwork: MediaImage[] = currentItem.track.coverArtPath
      ? [
          {
            src: resolveAbsoluteUrl(
              sonoraApi.getCoverUrl(currentItem.track.id, '128'),
            ),
            sizes: '128x128',
            type: 'image/jpeg',
          },
          {
            src: resolveAbsoluteUrl(
              sonoraApi.getCoverUrl(currentItem.track.id, '512'),
            ),
            sizes: '512x512',
            type: 'image/jpeg',
          },
        ]
      : [];

    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: currentItem.track.title,
        artist: currentItem.artistCredit ?? 'Sonora Künstler',
        album: currentItem.albumTitle ?? 'Sonora Mediathek',
        artwork,
      });
    }

    ms.playbackState = isPlaying ? 'playing' : 'paused';
    syncMediaSessionPosition();

    try {
      ms.setActionHandler('play', () => {
        playCurrent();
      });
      ms.setActionHandler('pause', () => {
        pauseCurrent();
      });
      ms.setActionHandler('previoustrack', () => {
        prevTrack();
      });
      ms.setActionHandler('nexttrack', () => {
        nextTrack();
      });
      ms.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset ?? 10;
        const el = getActiveAudioElement();
        const current = el ? el.currentTime : positionSecRef.current;
        seekToSeconds(Math.max(0, current - offset));
      });
      ms.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset ?? 10;
        const el = getActiveAudioElement();
        const current = el ? el.currentTime : positionSecRef.current;
        seekToSeconds(current + offset);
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
    activeRadioStation,
    currentItem,
    getActiveAudioElement,
    isPlaying,
    nextTrack,
    pauseCurrent,
    playCurrent,
    prevTrack,
    seekToSeconds,
    stopRadio,
    syncMediaSessionPosition,
  ]);

  const applyPendingSeekToElement = useCallback(
    (el: HTMLAudioElement) => {
      const pendingSeek = pendingSeekSecRef.current;
      if (pendingSeek === null) return;
      const cur = currentItemRef.current;
      const maxDur =
        Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : cur
            ? Math.max(1, cur.track.durationMs / 1000)
            : Math.max(1, durationSecRef.current);
      const clamped = clampSliderValue(
        pendingSeek,
        0,
        Math.max(0, maxDur - 0.5),
      );
      try {
        el.currentTime = clamped;
        pendingSeekSecRef.current = null;
        setPositionSec(Math.floor(clamped));
      } catch {
        // Retry when audio buffer becomes seekable on canplay
      }
    },
    [setPositionSec],
  );

  // Trigger equal-power crossfade from active outgoing deck to standby incoming deck
  const beginDeckCrossfade = useCallback(
    (
      outgoingIdx: 0 | 1,
      outgoingEl: HTMLAudioElement,
      remainingSec: number,
    ) => {
      const currentQueue = queueRef.current;
      if (currentQueue.repeat === 'one') return;
      const upcomingItem = peekNextQueueItem(currentQueue);
      if (!upcomingItem) return;

      const advanceRes = advanceQueueTrack(currentQueue, 'next', {
        autoEnded: true,
      });
      if (advanceRes.wrappedOrStopped) return;
      const chosenNextItem = getCurrentQueueItem(advanceRes.state);
      if (!chosenNextItem) return;

      const incomingIdx: 0 | 1 = outgoingIdx === 0 ? 1 : 0;
      const incomingEl = getDeckElement(incomingIdx);
      if (!incomingEl) return;

      const streamUrl = buildTrackStreamUrl(
        chosenNextItem.track.id,
        streamFormatRef.current,
      );
      const loadKey = `${chosenNextItem.queueItemId}:${streamUrl}`;
      const targetHref =
        typeof window !== 'undefined'
          ? new URL(streamUrl, window.location.origin).href
          : streamUrl;

      if (
        deckLoadedKeysRef.current[incomingIdx] !== loadKey ||
        incomingEl.src !== targetHref
      ) {
        deckLoadedKeysRef.current[incomingIdx] = loadKey;
        incomingEl.src = streamUrl;
        incomingEl.load();
      }
      try {
        incomingEl.currentTime = 0;
      } catch {
        // Seek reset may wait until metadata loads
      }

      const fadeSec = clampNumberToRange(
        Math.min(crossfadeSecondsRef.current, remainingSec),
        0.25,
        8,
        2,
      );

      crossfadeInProgressRef.current = true;
      const outgoingItem = currentItemRef.current;
      if (outgoingItem) {
        const playedMs = Math.max(0, Math.round(outgoingEl.currentTime * 1000));
        recordScrobble(outgoingItem, true, playedMs);
        flushPlaybackProgress(outgoingItem, playedMs, true);
      }
      scrobbledQueueItemIdRef.current = null;
      playingNowQueueItemIdRef.current = null;

      activeDeckIndexRef.current = incomingIdx;

      const controller = effectsControllerRef.current;
      const graphRunning =
        controller?.getAudioContextState() === 'running' &&
        controller.startDeckCrossfade(outgoingEl, incomingEl, fadeSec);

      if (graphRunning) {
        outgoingEl.volume = 1;
        incomingEl.volume = 1;
      } else {
        const baseVol = clampNumberToRange(
          resolvedEffectSpecRef.current.outputGainLinear,
          0,
          1,
          1,
        );
        const startMs = performance.now();
        const stepFade = (now: number) => {
          if (!crossfadeInProgressRef.current) return;
          const progress = clampNumberToRange(
            (now - startMs) / (fadeSec * 1000),
            0,
            1,
            1,
          );
          const { outgoingGain, incomingGain } =
            computeEqualPowerGains(progress);
          outgoingEl.volume = clampNumberToRange(
            outgoingGain * baseVol,
            0,
            1,
            0,
          );
          incomingEl.volume = clampNumberToRange(
            incomingGain * baseVol,
            0,
            1,
            baseVol,
          );
          if (progress < 1) {
            crossfadeRafRef.current = window.requestAnimationFrame(stepFade);
          }
        };
        crossfadeRafRef.current = window.requestAnimationFrame(stepFade);
      }

      incomingEl.muted = isMutedRef.current;
      void incomingEl.play().catch(() => {
        // Playback start may wait on browser readiness
      });

      setQueue(advanceRes.state);
      setIsPlaying(true);

      crossfadeTimerRef.current = window.setTimeout(
        () => {
          if (crossfadeRafRef.current !== null) {
            window.cancelAnimationFrame(crossfadeRafRef.current);
            crossfadeRafRef.current = null;
          }
          crossfadeTimerRef.current = null;
          crossfadeInProgressRef.current = false;
          effectsControllerRef.current?.setActiveMediaElement(
            incomingEl,
            outgoingEl,
          );
          outgoingEl.pause();
          outgoingEl.removeAttribute('src');
          deckLoadedKeysRef.current[outgoingIdx] = null;
          syncDeckVolumes();
          setCrossfadeVersion((v) => v + 1);
        },
        Math.ceil(fadeSec * 1000) + 80,
      );
    },
    [
      buildTrackStreamUrl,
      flushPlaybackProgress,
      getDeckElement,
      recordScrobble,
      syncDeckVolumes,
    ],
  );

  const handleDeckTimeUpdate = useCallback(
    (deckIndex: 0 | 1, el: HTMLAudioElement) => {
      if (deckIndex !== activeDeckIndexRef.current) return;
      if (activeRadioStationRef.current) return;
      const sec = Math.floor(el.currentTime);
      setPositionSec(sec);

      const cur = currentItemRef.current;
      const curDuration = durationSecRef.current;
      if (
        cur &&
        curDuration > 0 &&
        el.currentTime >= Math.min(30, curDuration * 0.5)
      ) {
        recordScrobble(cur, false, el.currentTime * 1000);
      }
      if (
        cur &&
        !jamSyncActiveRef.current &&
        el.currentTime >= 2 &&
        Date.now() - lastProgressSavedAtRef.current >= 10_000
      ) {
        flushPlaybackProgress(cur, el.currentTime * 1000, false);
      }

      const xfadeSec = crossfadeSecondsRef.current;
      const isHidden =
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden';
      if (
        xfadeSec > 0 &&
        !platformCaps.backgroundAudioContextRisk &&
        !isHidden &&
        !crossfadeInProgressRef.current &&
        !jamSyncActiveRef.current &&
        sleepTimerModeRef.current !== 'end-of-track' &&
        Number.isFinite(el.duration) &&
        el.duration > xfadeSec + 1.5
      ) {
        const remaining = el.duration - el.currentTime;
        if (remaining > 0.1 && remaining <= xfadeSec) {
          beginDeckCrossfade(deckIndex, el, remaining);
        }
      }
    },
    [
      beginDeckCrossfade,
      flushPlaybackProgress,
      platformCaps.backgroundAudioContextRisk,
      recordScrobble,
      setPositionSec,
    ],
  );

  const handleDeckEnded = useCallback(
    (deckIndex: 0 | 1, el: HTMLAudioElement) => {
      if (deckIndex !== activeDeckIndexRef.current) return;
      if (activeRadioStationRef.current) {
        setIsPlaying(false);
        return;
      }

      const cur = currentItemRef.current;
      if (cur) {
        const completedMs =
          cur.track.durationMs || durationSecRef.current * 1000;
        recordScrobble(cur, true, completedMs);
        flushPlaybackProgress(cur, completedMs, true);
      }

      if (sleepTimerModeRef.current === 'end-of-track') {
        setIsPlaying(false);
        setSleepTimerMode('off');
        setSleepTimerEndsAtMs(null);
        setSleepTimerSnapshotSec(null);
        setSleepTimerRemainingSec(null);
        pushToast('Schlaf-Timer beendet — Wiedergabe gestoppt', 'info');
        return;
      }

      const currentQueue = queueRef.current;
      if (currentQueue.repeat === 'one') {
        el.currentTime = 0;
        setPositionSec(0);
        void el.play().catch(() => {
          setIsPlaying(false);
        });
        return;
      }

      const advanceRes = advanceQueueTrack(currentQueue, 'next', {
        autoEnded: true,
      });
      if (advanceRes.wrappedOrStopped) {
        setQueue(advanceRes.state);
        setIsPlaying(false);
        return;
      }

      const nextQueued = getCurrentQueueItem(advanceRes.state);
      const isBackgroundOrIos =
        platformCaps.backgroundAudioContextRisk ||
        (typeof document !== 'undefined' &&
          document.visibilityState === 'hidden');

      if (nextQueued && isBackgroundOrIos) {
        // On iOS Safari/PWA or when backgrounded, switching to a second <audio> element
        // fails without a foreground gesture. Reuse the active element synchronously inside `ended`.
        const nextUrl = buildTrackStreamUrl(
          nextQueued.track.id,
          streamFormatRef.current,
        );
        const nextLoadKey = `${nextQueued.queueItemId}:${nextUrl}`;
        deckLoadedKeysRef.current[deckIndex] = nextLoadKey;
        el.src = nextUrl;
        el.load();
        setPositionSec(0);
        setQueue(advanceRes.state);
        setIsPlaying(true);
        void el.play().catch(() => {
          setIsPlaying(false);
        });
        return;
      }

      const standbyIdx = getStandbyDeckIndex(deckIndex);
      const standbyEl = getDeckElement(standbyIdx);

      if (nextQueued && standbyEl) {
        const nextUrl = buildTrackStreamUrl(
          nextQueued.track.id,
          streamFormatRef.current,
        );
        const nextLoadKey = `${nextQueued.queueItemId}:${nextUrl}`;
        if (deckLoadedKeysRef.current[standbyIdx] === nextLoadKey) {
          activeDeckIndexRef.current = standbyIdx;
          effectsControllerRef.current?.setActiveMediaElement(standbyEl, el);
          deckLoadedKeysRef.current[deckIndex] = null;
          el.pause();
          el.removeAttribute('src');
          syncDeckVolumes();
          setQueue(advanceRes.state);
          setIsPlaying(true);
          void standbyEl.play().catch(() => {
            setIsPlaying(false);
          });
          return;
        }
      }

      setQueue(advanceRes.state);
      setIsPlaying(true);
    },
    [
      buildTrackStreamUrl,
      flushPlaybackProgress,
      getDeckElement,
      getStandbyDeckIndex,
      platformCaps.backgroundAudioContextRisk,
      pushToast,
      recordScrobble,
      setPositionSec,
      syncDeckVolumes,
    ],
  );

  const renderDeckElement = (deckIndex: 0 | 1) => (
    <audio
      ref={deckIndex === 0 ? deck0Ref : deck1Ref}
      preload="auto"
      playsInline
      className="hidden"
      onTimeUpdate={(e) => {
        handleDeckTimeUpdate(deckIndex, e.currentTarget);
      }}
      onLoadedMetadata={(e) => {
        if (deckIndex !== activeDeckIndexRef.current) return;
        if (activeRadioStationRef.current) return;
        const el = e.currentTarget;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setDurationSec(Math.max(1, Math.round(el.duration)));
        }
        reapplyActiveEffectsRef.current();
        syncDeckVolumes();
        applyPendingSeekToElement(el);
        syncMediaSessionPosition(el);
      }}
      onCanPlay={(e) => {
        if (deckIndex !== activeDeckIndexRef.current) return;
        if (activeRadioStationRef.current) return;
        applyPendingSeekToElement(e.currentTarget);
        if (!activeDeckReadyRef.current) {
          activeDeckReadyRef.current = true;
          setActiveDeckReadyVersion((v) => v + 1);
        }
      }}
      onError={(e) => {
        if (deckIndex !== activeDeckIndexRef.current) return;
        if (activeRadioStationRef.current) return;
        const cur = currentItemRef.current;
        if (!cur) return;
        const el = e.currentTarget;
        if (
          el.src.includes('format=raw') &&
          fallbackTranscodeAttemptedRef.current !== cur.queueItemId
        ) {
          fallbackTranscodeAttemptedRef.current = cur.queueItemId;
          const aacUrl = sonoraApi.getStreamUrl(cur.track.id, {
            format: 'aac',
            maxBitrate: 320,
          });
          deckLoadedKeysRef.current[deckIndex] = `${cur.queueItemId}:${aacUrl}`;
          el.src = aacUrl;
          el.load();
          if (isPlayingRef.current) {
            void el.play().catch(() => {
              setIsPlaying(false);
            });
          }
        }
      }}
      onPlay={(e) => {
        if (deckIndex !== activeDeckIndexRef.current) return;
        setIsPlaying(true);
        reapplyActiveEffectsRef.current();
        syncDeckVolumes();
        void effectsControllerRef.current?.resumeOnGesture();
        syncMediaSessionPosition(e.currentTarget);
      }}
      onPause={(e) => {
        if (deckIndex !== activeDeckIndexRef.current) return;
        if (crossfadeInProgressRef.current) return;
        setIsPlaying(false);
        if (activeRadioStationRef.current) return;
        syncMediaSessionPosition(e.currentTarget);
        const cur = currentItemRef.current;
        if (cur && !jamSyncActiveRef.current) {
          const posMs = Math.max(
            0,
            Math.round(e.currentTarget.currentTime * 1000),
          );
          if (posMs >= 1000) {
            flushPlaybackProgress(cur, posMs, true);
          }
          persistPlayerQueueState(true);
        }
      }}
      onEnded={(e) => {
        handleDeckEnded(deckIndex, e.currentTarget);
      }}
    />
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      currentItem,
      activeRadioStation,
      isPlaying,
      getPositionSec,
      volumePercent,
      isMuted,
      streamFormat,
      replayGainEnabled,
      replayGainMode,
      setReplayGainMode,
      replayGainPreampDb,
      setReplayGainPreampDb,
      playbackSpeed,
      setPlaybackSpeed,
      tenBandEq,
      setTenBandEq,
      applyTenBandEqPreset,
      crossfadeSeconds,
      setCrossfadeSeconds,
      sleepTimerMode,
      sleepTimerRemainingSec: sleepTimerSnapshotSec,
      setSleepTimer,
      artworkTint,
      coverPalette,
      isPlayerSheetOpen,
      setPlayerSheetOpen,
      openFullscreenAtTab,
      isSignalPathOpen,
      setSignalPathOpen,
      playTrack,
      playTrackAtPosition,
      playTrackList,
      playRadioStation,
      stopRadio,
      enqueue,
      enqueueMany,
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
      sampleSpectrumBars,
      sampleWaveformData,
      syncFromJamState,
    }),
    [
      activeCustomPresetId,
      activePreset,
      activeRadioStation,
      applyTenBandEqPreset,
      artworkTint,
      clearQueue,
      coverPalette,
      crossfadeSeconds,
      currentItem,
      customPresets,
      cycleRepeat,
      effectIntensityPercent,
      enqueue,
      enqueueMany,
      getPositionSec,
      isEffectBypassed,
      isMuted,
      isPlayerSheetOpen,
      isPlaying,
      isSignalPathOpen,
      moveInQueue,
      nextTrack,
      openFullscreenAtTab,
      playbackSpeed,
      playNext,
      playRadioStation,
      playTrack,
      playTrackAtPosition,
      playTrackList,
      prevTrack,
      queue,
      removeFromQueue,
      replayGainEnabled,
      replayGainMode,
      replayGainPreampDb,
      resetPresetParameters,
      resolvedEffectSpec,
      sampleSpectrumBars,
      sampleWaveformData,
      seekToSeconds,
      selectBuiltInPreset,
      selectCustomPreset,
      selectQueueIndex,
      setCrossfadeSeconds,
      setEffectIntensityPercent,
      setPlaybackSpeed,
      setReplayGainEnabled,
      setReplayGainMode,
      setReplayGainPreampDb,
      setSleepTimer,
      setVolumePercent,
      sleepTimerMode,
      sleepTimerSnapshotSec,
      stopRadio,
      streamFormat,
      syncFromJamState,
      tenBandEq,
      toggleEffectBypass,
      toggleMute,
      togglePlayPause,
      toggleShuffle,
      updatePresetParameter,
      volumePercent,
    ],
  );

  const timeValue = useMemo<PlayerTimeValue>(
    () => ({ positionSec, durationSec, sleepTimerRemainingSec }),
    [positionSec, durationSec, sleepTimerRemainingSec],
  );

  const isCurrentStarred = currentItem
    ? favoriteTrackIds.has(currentItem.track.id)
    : false;
  const activeCustomPresetName = activeCustomPresetId
    ? (customPresets.find((c) => c.id === activeCustomPresetId)?.name ?? null)
    : null;

  const handleOpenFullscreen = useCallback(() => {
    setPlayerSheetOpen(true);
  }, []);
  const handleOpenSignalPath = useCallback(() => {
    setSignalPathOpen(true);
  }, []);

  return (
    <PlayerContext.Provider value={value}>
      <PlayerTimeContext.Provider value={timeValue}>
        {renderDeckElement(0)}
        {renderDeckElement(1)}

        {children}

        <MiniPlayer
          currentItem={currentItem}
          activeRadioStation={activeRadioStation}
          queue={queue}
          isPlaying={isPlaying}
          positionSec={positionSec}
          durationSec={durationSec}
          volumePercent={volumePercent}
          isMuted={isMuted}
          streamFormat={streamFormat}
          artworkTint={artworkTint}
          isCurrentStarred={isCurrentStarred}
          activePresetId={activePreset.presetId}
          activeCustomPresetName={activeCustomPresetName}
          isEffectBypassed={isEffectBypassed}
          sleepTimerMode={sleepTimerMode}
          sleepTimerRemainingSec={sleepTimerRemainingSec}
          onOpenFullscreen={handleOpenFullscreen}
          onOpenFullscreenAtTab={openFullscreenAtTab}
          onOpenSignalPath={handleOpenSignalPath}
          onToggleFavoriteTrack={onToggleFavoriteTrack}
          onTogglePlayPause={togglePlayPause}
          onStopRadio={stopRadio}
          onNextTrack={nextTrack}
          onPrevTrack={prevTrack}
          onToggleShuffle={toggleShuffle}
          onCycleRepeat={cycleRepeat}
          onSeekToSeconds={seekToSeconds}
          onSetVolumePercent={setVolumePercent}
          onToggleMute={toggleMute}
        />

        {isPlayerSheetOpen && currentItem && !activeRadioStation ? (
          <FullscreenPlayer
            open={isPlayerSheetOpen}
            onClose={() => {
              setPlayerSheetOpen(false);
            }}
            sheetTab={sheetTab}
            onChangeSheetTab={setSheetTab}
            onOpenSignalPath={() => {
              setSignalPathOpen(true);
            }}
            currentItem={currentItem}
            nextItem={nextItem}
            queue={queue}
            isPlaying={isPlaying}
            positionSec={positionSec}
            durationSec={durationSec}
            volumePercent={volumePercent}
            isMuted={isMuted}
            streamFormat={streamFormat}
            artworkTint={artworkTint}
            coverPalette={coverPalette}
            isCurrentStarred={isCurrentStarred}
            crossfadeSeconds={crossfadeSeconds}
            sleepTimerMode={sleepTimerMode}
            sleepTimerRemainingSec={sleepTimerRemainingSec}
            trackLyrics={trackLyrics}
            isLoadingLyrics={isLoadingLyrics}
            activeLyricIndex={activeLyricIndex}
            activeLyricLineRef={activeLyricLineRef}
            lyricsOffsetMs={lyricsOffsetMs}
            onAdjustLyricsOffset={adjustLyricsOffset}
            activePreset={activePreset}
            activeCustomPresetId={activeCustomPresetId}
            customPresets={customPresets}
            effectIntensityPercent={effectIntensityPercent}
            isEffectBypassed={isEffectBypassed}
            resolvedEffectSpec={resolvedEffectSpec}
            platformCaps={platformCaps}
            sampleSpectrumBars={sampleSpectrumBars}
            sampleWaveformData={sampleWaveformData}
            tenBandEq={tenBandEq}
            onSetTenBandEq={setTenBandEq}
            onApplyTenBandEqPreset={applyTenBandEqPreset}
            onToggleFavoriteTrack={onToggleFavoriteTrack}
            onTogglePlayPause={togglePlayPause}
            onNextTrack={nextTrack}
            onPrevTrack={prevTrack}
            onToggleShuffle={toggleShuffle}
            onCycleRepeat={cycleRepeat}
            onSeekToSeconds={seekToSeconds}
            onSetVolumePercent={setVolumePercent}
            onToggleMute={toggleMute}
            onRefreshLyrics={() => {
              loadCurrentTrackLyrics(currentItem.track.id, true);
            }}
            onSelectQueueIndex={selectQueueIndex}
            onMoveQueueItem={moveInQueue}
            onRemoveQueueItem={removeFromQueue}
            onClearQueue={clearQueue}
            onSelectBuiltInPreset={selectBuiltInPreset}
            onSelectCustomPreset={selectCustomPreset}
            onUpdatePresetParameter={updatePresetParameter}
            onNudgeEqNode={nudgeEqNode}
            onApplyEqStageNorm={applyEqStageNorm}
            onResetPresetParameters={resetPresetParameters}
            onSetEffectIntensityPercent={setEffectIntensityPercent}
            onToggleEffectBypass={toggleEffectBypass}
            onCreateCustomPreset={handleSaveCustomPreset}
            onUpdateCustomPreset={handleUpdateCustomPreset}
            onDeleteCustomPreset={handleDeleteCustomPreset}
          />
        ) : null}

        <SignalPathPopover
          open={isSignalPathOpen}
          onClose={() => {
            setSignalPathOpen(false);
          }}
          currentItem={currentItem}
          streamFormat={streamFormat}
          onChangeStreamFormat={setStreamFormat}
          replayGainEnabled={replayGainEnabled}
          onToggleReplayGain={() => {
            setReplayGainEnabled(!replayGainEnabled);
          }}
          replayGainMode={replayGainMode}
          onChangeReplayGainMode={setReplayGainMode}
          replayGainPreampDb={replayGainPreampDb}
          onChangeReplayGainPreampDb={setReplayGainPreampDb}
          playbackSpeed={playbackSpeed}
          onChangePlaybackSpeed={setPlaybackSpeed}
          onSkipSeconds={(deltaSeconds) => {
            seekToSeconds(getPositionSec() + deltaSeconds);
          }}
          crossfadeSeconds={crossfadeSeconds}
          onChangeCrossfadeSeconds={setCrossfadeSeconds}
          sleepTimerMode={sleepTimerMode}
          sleepTimerRemainingSec={sleepTimerRemainingSec}
          onSetSleepTimer={setSleepTimer}
          resolvedEffectSpec={resolvedEffectSpec}
          activeCustomPresetName={activeCustomPresetName}
          audioContextState={
            effectsControllerRef.current?.getAudioContextState() ??
            'uninitialized'
          }
        />
      </PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
}
