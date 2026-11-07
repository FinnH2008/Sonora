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
  detectAudioPlatformCapabilities,
  type ResolvedAudioGraphSpec,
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
  const [sheetTab, setSheetTab] = useState<
    'now-playing' | 'effects' | 'lyrics' | 'queue'
  >('now-playing');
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
  const [foregroundOnlyFallback, setForegroundOnlyFallback] = useState(true);
  const [isBackgrounded, setIsBackgrounded] = useState(false);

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

  // Sync primary audio source when currentItem or streamFormat changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentItem) {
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
    setPositionSec(0);

    const streamUrl = buildTrackStreamUrl(currentItem.track.id, streamFormat);
    if (audio.src !== new URL(streamUrl, window.location.origin).href) {
      audio.src = streamUrl;
      audio.load();
    }

    if (isPlaying) {
      void audio.play().catch(() => {
        setIsPlaying(false);
      });
    }
  }, [buildTrackStreamUrl, currentItem, isPlaying, streamFormat]);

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
        block: 'nearest',
      });
    }
  }, [activeLyricIndex, sheetTab]);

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

  const playTrack = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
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
      setQueue((prev) =>
        setQueueTracks(prev, tracks, startIndex, metaByTrackId),
      );
      setIsPlaying(true);
    },
    [],
  );

  const enqueue = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
      setQueue((prev) => {
        const next = enqueueTrack(prev, track, meta);
        if (prev.items.length === 0) {
          setIsPlaying(true);
        }
        return next;
      });
      pushToast(`Queued "${track.title}"`, 'info');
    },
    [pushToast],
  );

  const playNext = useCallback(
    (track: Track, meta?: { artistCredit?: string; albumTitle?: string }) => {
      setQueue((prev) => {
        const next = playNextInQueue(prev, track, meta);
        if (prev.items.length === 0) {
          setIsPlaying(true);
        }
        return next;
      });
      pushToast(`Playing "${track.title}" next`, 'info');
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
  }, []);

  const seekToSeconds = useCallback(
    (seconds: number) => {
      const clamped = clampSliderValue(seconds, 0, Math.max(1, durationSec));
      setPositionSec(clamped);
      if (audioRef.current) {
        audioRef.current.currentTime = clamped;
      }
    },
    [durationSec],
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
      customPresetNameInput.trim() || `${activePreset.name} Custom`;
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
        pushToast(`Saved custom preset "${preset.name}"`, 'success');
      })
      .catch((err: unknown) => {
        pushToast(
          err instanceof Error ? err.message : 'Failed to save custom preset',
          'error',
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
          pushToast(`Updated custom preset "${preset.name}"`, 'success');
        })
        .catch((err: unknown) => {
          pushToast(
            err instanceof Error
              ? err.message
              : 'Failed to update custom preset',
            'error',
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
          pushToast(`Deleted custom preset "${preset.name}"`, 'info');
        })
        .catch((err: unknown) => {
          pushToast(
            err instanceof Error
              ? err.message
              : 'Failed to delete custom preset',
            'error',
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
    [],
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
        artist: currentItem.artistCredit ?? 'Sonora Artist',
        album: currentItem.albumTitle ?? 'Sonora Library',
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
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setDurationSec(Math.max(1, Math.round(el.duration)));
            }
          }}
          onPlay={() => {
            setIsPlaying(true);
          }}
          onPause={() => {
            setIsPlaying(false);
          }}
          onEnded={() => {
            if (currentItem) {
              recordScrobble(
                currentItem,
                true,
                currentItem.track.durationMs || durationSec * 1000,
              );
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
          aria-label="Docked mini audio player"
          className="sn-mini-player fixed bottom-0 left-0 right-0 h-20 z-50 px-4 sm:px-8 flex items-center justify-between gap-4"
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
                  aria-label={`Open full player for ${currentItem.track.title}`}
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
                      ? `Remove ${currentItem.track.title} from favorites`
                      : `Save ${currentItem.track.title} to favorites`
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
                    aria-label="Toggle shuffle"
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
                    aria-label="Previous track"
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
                        ? `Pause ${currentItem.track.title}`
                        : `Play ${currentItem.track.title}`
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
                    aria-label="Next track"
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
                    aria-label="Cycle repeat mode"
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
                      aria-label="Seek playback position"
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
                  className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-400/12 hover:bg-amber-400/20 border border-amber-400/30 text-[10px] font-bold tracking-wider uppercase text-amber-300 transition cursor-pointer ${
                    isPlaying &&
                    streamFormat === 'raw' &&
                    isTrackHiRes(currentItem.track)
                      ? 'sn-hires-active'
                      : ''
                  }`}
                >
                  <svg
                    className={`w-3.5 h-3.5 text-amber-300 ${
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

                <div className="hidden lg:flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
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
                    aria-label="Master volume"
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
                  aria-label="Open full player sheet"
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
                  <span className="w-9 h-9 rounded-full bg-white/20 text-white flex items-center justify-center">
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
                <span className="hidden md:inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300 bg-amber-400/12 border border-amber-400/30 px-2.5 py-1 rounded-md">
                  Hi-Res Lossless · 9.216 kbps
                </span>
              </div>
            </>
          )}
        </footer>

        {/* APPLE MUSIC IMMERSIVE FULL-SCREEN PLAYER (VOLLBILD-PLAYER) */}
        {currentItem && isPlayerSheetOpen ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${currentItem.track.title} — Now Playing`}
            data-art-tint={artworkTint}
            className="sn-fullscreen-enter fixed inset-0 z-[70] bg-[#09090b]/95 backdrop-blur-3xl flex flex-col overflow-hidden"
          >
            {/* Apple Music Multi-Orb Dynamic Artwork Mesh Background */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden z-0"
            >
              <div
                className="sn-orb-float absolute -top-28 left-1/5 w-[44rem] h-[44rem] rounded-full opacity-40 blur-[140px]"
                style={{ background: 'var(--sn-mesh-1)' }}
              />
              <div
                className="sn-orb-float-slow absolute bottom-[-10rem] right-1/5 w-[40rem] h-[40rem] rounded-full opacity-35 blur-[150px]"
                style={{ background: 'var(--sn-mesh-2)' }}
              />
              <div
                className="sn-orb-float absolute top-1/3 right-1/3 w-[30rem] h-[30rem] rounded-full opacity-25 blur-[130px]"
                style={{ background: 'var(--sn-mesh-3)' }}
              />
            </div>

            {/* Full-Screen Top Bar */}
            <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 sm:px-10 h-16 shrink-0">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => {
                    setPlayerSheetOpen(false);
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.16] active:scale-95 text-xs font-semibold text-white transition-all cursor-pointer"
                >
                  <svg
                    className="w-4 h-4 text-white/80"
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
                  <span>Vollbild schließen</span>
                </button>

                <div
                  className={`hidden md:flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold tracking-wide transition-all ${
                    isPlaying &&
                    streamFormat === 'raw' &&
                    isTrackHiRes(currentItem.track)
                      ? 'sn-hires-active bg-amber-400/15 border-amber-300/60 text-amber-200'
                      : 'bg-white/[0.08] border-white/10 text-white/80'
                  }`}
                >
                  <svg
                    className={`w-3.5 h-3.5 ${
                      isPlaying &&
                      streamFormat === 'raw' &&
                      isTrackHiRes(currentItem.track)
                        ? 'text-amber-300 sn-hires-wave'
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
                      ? `Hi-Res Lossless · ${currentItem.track.codec.toUpperCase()} ${
                          currentItem.track.sampleRateHz
                            ? `${String(Math.round(currentItem.track.sampleRateHz / 100) / 10)} kHz`
                            : '24-Bit / 192 kHz'
                        }`
                      : streamFormat === 'opus'
                        ? 'Studio Opus · 512 kbps'
                        : `${streamFormat.toUpperCase()} · 320 kbps`}
                  </span>
                </div>
              </div>

              <Tabs
                ariaLabel="Player sheet view"
                activeId={sheetTab}
                onChange={(id) => {
                  setSheetTab(
                    id as 'now-playing' | 'effects' | 'lyrics' | 'queue',
                  );
                }}
                items={[
                  { id: 'now-playing', label: 'Wiedergabe' },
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
                    id: 'effects',
                    label: 'Klang & EQ',
                    badge:
                      activePreset.presetId !== 'off'
                        ? isEffectBypassed
                          ? 'Aus'
                          : `${String(effectIntensityPercent)}%`
                        : undefined,
                  },
                  {
                    id: 'queue',
                    label: 'Nächste Titel',
                    badge: String(queue.items.length),
                  },
                ]}
              />
            </header>

            {/* Full-Screen Main Content */}
            <div className="relative z-10 flex-1 overflow-y-auto px-5 sm:px-10 py-6 sm:py-10">
              <div
                key={sheetTab}
                className="sn-page-enter mx-auto w-full max-w-5xl"
              >
                {sheetTab === 'now-playing' ? (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-center min-h-[68vh]">
                    {/* Left: Floating Apple Music Album Artwork */}
                    <div className="lg:col-span-6 flex flex-col items-center justify-center">
                      <div
                        className={`relative w-64 h-64 sm:w-80 sm:h-80 lg:w-[25rem] lg:h-[25rem] rounded-[28px] overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.75)] ring-1 ring-white/15 transition-all duration-500 ease-out ${
                          isPlaying ? 'scale-100' : 'scale-[0.93] opacity-85'
                        }`}
                      >
                        <Cover
                          title={currentItem.track.title}
                          subtitle={currentItem.artistCredit ?? 'Sonora Artist'}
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

                    {/* Right: Apple Music Track Controls & Sound Profile */}
                    <div className="lg:col-span-6 flex flex-col justify-center space-y-7">
                      {/* Track Identity & Favorite */}
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div>
                            <h2 className="text-2xl sm:text-4xl font-bold text-white tracking-tight truncate">
                              {currentItem.track.title}
                            </h2>
                            <p className="text-lg sm:text-xl font-medium text-white/75 truncate mt-1">
                              {currentItem.artistCredit ?? 'Sonora Studio'}
                              {currentItem.albumTitle
                                ? ` — ${currentItem.albumTitle}`
                                : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {streamFormat === 'raw' &&
                            isTrackHiRes(currentItem.track) ? (
                              <HiResBadge
                                active={isPlaying}
                                label={formatTrackHiResBadge(currentItem.track)}
                              />
                            ) : null}
                            <span className="inline-flex items-center gap-1.5 rounded bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-white/80 sn-tabular">
                              {currentItem.track.codec.toUpperCase()}
                              {currentItem.track.sampleRateHz
                                ? ` · ${String(Math.round(currentItem.track.sampleRateHz / 100) / 10)} kHz`
                                : ' · 24-Bit'}
                              {streamFormat === 'raw'
                                ? ' · Bit-Perfect Direct'
                                : streamFormat === 'opus'
                                  ? ' · 512 kbps Opus'
                                  : ' · 320 kbps'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label={
                            isCurrentStarred
                              ? 'Remove current track from favorites'
                              : 'Add current track to favorites'
                          }
                          onClick={() => {
                            onToggleFavoriteTrack(currentItem.track.id);
                          }}
                          className={`p-3 rounded-full transition shrink-0 cursor-pointer ${
                            isCurrentStarred
                              ? 'bg-brand text-white shadow-lg shadow-brand/30'
                              : 'bg-white/[0.1] text-white/75 hover:bg-white/[0.18] hover:text-white'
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

                      {/* Clean Playback Scrubber */}
                      <Slider
                        label="Playback Position"
                        value={positionSec}
                        min={0}
                        max={Math.max(1, durationSec)}
                        step={1}
                        valueLabel={`${formatDurationSeconds(positionSec)} / ${formatDurationSeconds(durationSec)}`}
                        ariaValueText={`${formatDurationAccessible(positionSec)} of ${formatDurationAccessible(durationSec)}`}
                        onChange={seekToSeconds}
                      />

                      {/* Apple Music Transport Row */}
                      <div className="flex items-center justify-between px-2 py-1">
                        <button
                          type="button"
                          aria-label="Toggle shuffle"
                          onClick={toggleShuffle}
                          className={`p-2.5 rounded-full transition cursor-pointer ${
                            queue.shuffle
                              ? 'text-white bg-white/20'
                              : 'text-white/60 hover:text-white'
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
                          aria-label="Previous track"
                          onClick={prevTrack}
                          className="p-2.5 text-white/85 hover:text-white active:scale-90 transition cursor-pointer"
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
                          aria-label={isPlaying ? 'Pause' : 'Play'}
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
                          aria-label="Next track"
                          onClick={nextTrack}
                          className="p-2.5 text-white/85 hover:text-white active:scale-90 transition cursor-pointer"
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
                          aria-label="Cycle repeat mode"
                          onClick={cycleRepeat}
                          className={`p-2.5 rounded-full transition cursor-pointer ${
                            queue.repeat !== 'off'
                              ? 'text-white bg-white/20'
                              : 'text-white/60 hover:text-white'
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
                        </button>
                      </div>

                      {/* Apple Music Volume Bar */}
                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          aria-label={isMuted ? 'Unmute' : 'Mute'}
                          onClick={toggleMute}
                          className="text-white/60 hover:text-white transition cursor-pointer"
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
                              d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
                            />
                          </svg>
                        </button>
                        <input
                          type="range"
                          aria-label="Output Level"
                          min={0}
                          max={100}
                          step={1}
                          value={isMuted ? 0 : volumePercent}
                          onChange={(e) => {
                            setVolumePercent(Number(e.target.value));
                          }}
                          className="flex-1 h-1.5 bg-white/20 rounded-full appearance-none cursor-pointer accent-white"
                        />
                        <span className="text-xs font-medium tabular-nums text-white/70 w-10 text-right">
                          {isMuted ? '0%' : `${String(volumePercent)}%`}
                        </span>
                      </div>

                      {/* Frosted Glass Sound Profile Strip */}
                      <div
                        className="rounded-2xl bg-white/[0.07] backdrop-blur-xl border border-white/10 p-4 space-y-3"
                        aria-label="Quick audio effect preset picker"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-white/70">
                            Klangprofil:{' '}
                            <strong className="text-white font-semibold">
                              {activePreset.name}
                            </strong>
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={toggleEffectBypass}
                              className="text-xs font-medium text-white/60 hover:text-white transition cursor-pointer"
                            >
                              {isEffectBypassed
                                ? 'Bypass aktiv'
                                : 'A/B Vergleich'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSheetTab('effects');
                              }}
                              className="text-xs font-semibold text-brand hover:underline cursor-pointer"
                            >
                              Klang &amp; EQ →
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {BUILT_IN_AUDIO_PRESETS.slice(0, 6).map((entry) => {
                            const isSelected =
                              activePreset.presetId === entry.presetId &&
                              activeCustomPresetId === null;
                            return (
                              <button
                                key={entry.presetId}
                                type="button"
                                onClick={() => {
                                  selectBuiltInPreset(entry.presetId);
                                }}
                                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-[var(--sn-text-primary)] text-[var(--sn-bg-canvas)] shadow-sm'
                                    : 'bg-white/[0.08] hover:bg-white/[0.15] text-white/85'
                                }`}
                              >
                                {entry.shortLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : sheetTab === 'effects' ? (
                  /* Full Real-Time Web Audio Effect Presets & Parameter Studio Tab */
                  <div className="space-y-4">
                    {/* Live Streaming Resolution & Hi-Res Selector */}
                    <div className="sn-surface space-y-3 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-semibold">
                            Streaming-Auflösung &amp; Hi-Res Lossless
                          </h4>
                          <p className="sn-text-secondary text-xs">
                            Wähle zwischen unkomprimiertem Hi-Res Master (bis
                            24-Bit / 192 kHz · 9.216 kbps) und adaptiven
                            Hochbitraten-Streams.
                          </p>
                        </div>
                        <span className="sn-tabular rounded-md bg-brand/15 px-2.5 py-1 text-xs font-bold text-brand">
                          {streamFormat === 'raw'
                            ? '9.216 kbps · Hi-Res Lossless'
                            : streamFormat === 'opus'
                              ? '512 kbps · Studio Opus'
                              : '320 kbps · Extreme'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {(
                          [
                            {
                              id: 'raw',
                              title: 'Hi-Res Lossless',
                              sub: 'Bis 9.216 kbps · 24-Bit / 192 kHz',
                            },
                            {
                              id: 'opus',
                              title: 'Studio Opus',
                              sub: '512 kbps · Ultra Low-Latency',
                            },
                            {
                              id: 'aac',
                              title: 'Apple AAC',
                              sub: '320 kbps · AirPlay / iOS',
                            },
                            {
                              id: 'mp3',
                              title: 'Extreme MP3',
                              sub: '320 kbps · Universal',
                            },
                          ] as const
                        ).map((tier) => {
                          const active = streamFormat === tier.id;
                          return (
                            <button
                              key={tier.id}
                              type="button"
                              onClick={() => {
                                setStreamFormat(tier.id);
                              }}
                              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                                active
                                  ? 'border-brand bg-brand/15 text-white'
                                  : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] text-white/80 hover:text-white'
                              }`}
                            >
                              <p className="text-xs font-bold">{tier.title}</p>
                              <p className="text-[11px] text-studio-muted mt-0.5 sn-tabular">
                                {tier.sub}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Preset Catalog Grid */}
                    <div className="sn-surface space-y-3 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-semibold">
                            Built-In Web Audio Effect Presets (v1)
                          </h4>
                          <p className="sn-text-secondary text-xs">
                            Procedural DSP graph with ReplayGain compensation,
                            click-free parameter ramping, and brickwall ceiling
                            limiter (-1.0 dBFS).
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant={isEffectBypassed ? 'primary' : 'secondary'}
                            onClick={toggleEffectBypass}
                          >
                            {isEffectBypassed
                              ? 'A/B Bypass: ON (Dry Signal)'
                              : 'A/B Bypass: OFF (FX Active)'}
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={resetPresetParameters}
                            disabled={activePreset.presetId === 'off'}
                          >
                            Reset Parameters
                          </Button>
                        </div>
                      </div>

                      <div
                        className="grid gap-2 sm:grid-cols-3"
                        role="group"
                        aria-label="Built-in audio effect presets"
                      >
                        {BUILT_IN_AUDIO_PRESETS.map((entry) => {
                          const isSelected =
                            activePreset.presetId === entry.presetId &&
                            activeCustomPresetId === null;
                          return (
                            <button
                              key={entry.presetId}
                              type="button"
                              onClick={() => {
                                selectBuiltInPreset(entry.presetId);
                              }}
                              className={`sn-row-btn flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                                isSelected
                                  ? 'border-[var(--sn-accent-primary)] bg-[var(--sn-bg-elevated)]'
                                  : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)]'
                              }`}
                            >
                              <div className="flex w-full items-center justify-between gap-1">
                                <span className="text-xs font-semibold">
                                  {entry.name}
                                </span>
                                {!entry.preservesPitch ? (
                                  <span className="sn-tabular rounded bg-[var(--sn-bg-primary)] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[var(--sn-text-secondary)]">
                                    Varispeed
                                  </span>
                                ) : null}
                              </div>
                              <span className="sn-text-secondary mt-1 line-clamp-2 text-[11px]">
                                {entry.description}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Contextual Notices: 8D Headphones Hint, Karaoke-lite Approximate Notice, iOS Lock-Screen Notice */}
                    {activePreset.requiresHeadphonesHint ? (
                      <div
                        role="status"
                        className="rounded-xl border border-[var(--sn-accent-primary)] bg-[var(--sn-bg-elevated)] p-3 text-xs"
                      >
                        <p className="font-semibold text-[var(--sn-accent-primary)]">
                          Headphones Recommended for 8D Spatial Audio
                        </p>
                        <p className="sn-text-secondary mt-0.5">
                          8D Audio uses an LFO-modulated stereo panner and early
                          room reflections that require left/right ear
                          isolation.
                        </p>
                      </div>
                    ) : null}

                    {activePreset.approximateLabel ? (
                      <div
                        role="note"
                        className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3 text-xs"
                      >
                        <p className="font-semibold">
                          Approximate Center-Channel Vocal Reduction
                        </p>
                        <p className="sn-text-secondary mt-0.5">
                          {activePreset.approximateLabel}
                        </p>
                      </div>
                    ) : null}

                    <div
                      role="region"
                      aria-label="iOS and background playback notice"
                      className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold">
                            Mobile PWA Lock-Screen Compatibility (iOS WebKit
                            &amp; Android Chrome)
                          </p>
                          <p className="sn-text-secondary mt-0.5">
                            <code>preservesPitch = false</code> works natively
                            on iOS Safari and Android Chrome. On installed iOS
                            PWAs, WebKit may suspend <code>AudioContext</code>{' '}
                            graphs when the screen locks; foreground-only
                            fallback automatically bypasses Web Audio in
                            background so music never stops silently.
                          </p>
                        </div>
                        <Button
                          variant={
                            foregroundOnlyFallback ? 'secondary' : 'ghost'
                          }
                          onClick={() => {
                            setForegroundOnlyFallback((prev) => !prev);
                          }}
                        >
                          iOS Lock-Screen Fallback:{' '}
                          {foregroundOnlyFallback ? 'Auto' : 'Off'}
                        </Button>
                      </div>
                    </div>

                    {/* Master Effect Intensity & Gapless/Crossfade Controls */}
                    <div className="sn-surface grid gap-4 p-4 sm:grid-cols-2">
                      <Slider
                        label="Effect Intensity (Dry/Wet Scale)"
                        value={effectIntensityPercent}
                        min={0}
                        max={100}
                        step={1}
                        valueLabel={`${String(effectIntensityPercent)}%`}
                        ariaValueText={`${String(effectIntensityPercent)} percent intensity`}
                        onChange={setEffectIntensityPercent}
                      />
                      <Slider
                        label="Gapless / Crossfade Overlap"
                        value={crossfadeSeconds}
                        min={0}
                        max={8}
                        step={1}
                        valueLabel={
                          crossfadeSeconds === 0
                            ? '0s (Gapless)'
                            : `${String(crossfadeSeconds)}s Crossfade`
                        }
                        ariaValueText={
                          crossfadeSeconds === 0
                            ? 'Gapless playback'
                            : `${String(crossfadeSeconds)} seconds crossfade`
                        }
                        onChange={(val) => {
                          setCrossfadeSeconds(clampSliderValue(val, 0, 8));
                        }}
                      />
                    </div>

                    {/* Per-Preset Parameter Sliders */}
                    <div
                      className="sn-surface space-y-3 p-4"
                      aria-label="Preset parameter sliders"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold">
                          {activePreset.name} — Parameter Controls
                        </h4>
                        <span className="sn-tabular sn-text-muted text-xs">
                          Speed: {resolvedEffectSpec.playbackRate.toFixed(2)}x ·
                          Pitch Lock:{' '}
                          {resolvedEffectSpec.preservesPitch
                            ? 'Independent'
                            : 'Follows Speed'}
                        </span>
                      </div>

                      {getBuiltInAudioPresetEntry(activePreset.presetId)
                        .parameterSpecs.length === 0 ? (
                        <p className="sn-text-secondary text-xs">
                          Select any effect preset above to adjust its real-time
                          DSP parameters.
                        </p>
                      ) : (
                        <div className="grid gap-3.5 sm:grid-cols-2">
                          {getBuiltInAudioPresetEntry(
                            activePreset.presetId,
                          ).parameterSpecs.map((spec) => {
                            const rawVal =
                              activePreset.parameters[spec.key] ??
                              spec.defaultValue;
                            const formattedVal =
                              spec.unit === '%'
                                ? `${String(Math.round(rawVal * 100))}%`
                                : spec.unit
                                  ? `${String(Number(rawVal.toFixed(2)))} ${spec.unit}`
                                  : String(Number(rawVal.toFixed(2)));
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
                                  updatePresetParameter(spec.key, val);
                                }}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* User Custom Presets (Save, Rename, Delete via REST API) */}
                    <div
                      className="sn-surface space-y-3 p-4"
                      aria-label="Custom user audio presets"
                    >
                      <div>
                        <h4 className="text-sm font-semibold">
                          Saved Custom Presets ({String(customPresets.length)})
                        </h4>
                        <p className="sn-text-secondary text-xs">
                          Save your current preset parameters to your Sonora
                          user account for instant recall across devices.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-[200px] flex-1">
                          <Input
                            label="Custom Preset Name"
                            placeholder={`e.g. My ${activePreset.name}`}
                            value={customPresetNameInput}
                            onChange={(e) => {
                              setCustomPresetNameInput(e.target.value);
                            }}
                          />
                        </div>
                        <Button
                          variant="primary"
                          disabled={isSavingCustomPreset}
                          onClick={handleSaveCustomPreset}
                        >
                          {isSavingCustomPreset
                            ? 'Saving...'
                            : 'Save Custom Preset'}
                        </Button>
                      </div>

                      {customPresets.length > 0 ? (
                        <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                          {customPresets.map((item) => {
                            const isSelected = activeCustomPresetId === item.id;
                            const isEditing = editingCustomPresetId === item.id;
                            return (
                              <li
                                key={item.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                              >
                                {isEditing ? (
                                  <div className="flex flex-1 items-center gap-2">
                                    <Input
                                      label="Rename Preset"
                                      value={editingCustomPresetName}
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
                                      Save Name
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      onClick={() => {
                                        setEditingCustomPresetId(null);
                                      }}
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        selectCustomPreset(item);
                                      }}
                                      className="sn-row-btn flex min-w-0 flex-1 flex-col items-start text-left"
                                    >
                                      <span
                                        className={`text-sm font-medium ${
                                          isSelected
                                            ? 'sn-text-accent font-semibold'
                                            : ''
                                        }`}
                                      >
                                        {item.name}
                                      </span>
                                      <span className="sn-text-secondary text-xs">
                                        Base:{' '}
                                        {
                                          getBuiltInAudioPresetEntry(
                                            item.basePresetId,
                                          ).name
                                        }
                                      </span>
                                    </button>
                                    <div className="flex items-center gap-1.5">
                                      <Button
                                        variant={
                                          isSelected ? 'primary' : 'secondary'
                                        }
                                        onClick={() => {
                                          selectCustomPreset(item);
                                        }}
                                      >
                                        {isSelected ? 'Active' : 'Load'}
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        onClick={() => {
                                          setEditingCustomPresetId(item.id);
                                          setEditingCustomPresetName(item.name);
                                        }}
                                      >
                                        Rename
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        onClick={() => {
                                          handleDeleteCustomPreset(item);
                                        }}
                                      >
                                        Delete
                                      </Button>
                                    </div>
                                  </>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="sn-text-muted text-xs">
                          No custom presets saved yet. Adjust any preset above
                          and click &ldquo;Save Custom Preset&rdquo;.
                        </p>
                      )}
                    </div>

                    {/* Server-Side Render & Download (ffmpeg) */}
                    <div
                      className="sn-surface space-y-3 p-4"
                      aria-label="Server-side ffmpeg effect rendering"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-semibold">
                            Server-Side Render &amp; Download (
                            <code>ffmpeg</code>)
                          </h4>
                          <p className="sn-text-secondary text-xs">
                            Render &ldquo;{currentItem.track.title}&rdquo;
                            through the server-side <code>ffmpeg</code> filter
                            chain for{' '}
                            <strong>
                              {activeCustomPresetId
                                ? (customPresets.find(
                                    (p) => p.id === activeCustomPresetId,
                                  )?.name ?? activePreset.name)
                                : activePreset.name}
                            </strong>{' '}
                            into a seekable cached file for offline downloads or
                            OpenSubsonic clients.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(['mp3', 'flac', 'wav', 'opus', 'aac'] as const).map(
                            (fmt) => (
                              <button
                                key={fmt}
                                type="button"
                                onClick={() => {
                                  setRenderOutputFormat(fmt);
                                }}
                                className={`rounded-lg border px-2.5 py-1 text-xs font-medium uppercase transition-colors ${
                                  renderOutputFormat === fmt
                                    ? 'border-[var(--sn-accent-primary)] bg-[var(--sn-bg-elevated)] text-[var(--sn-accent-primary)]'
                                    : 'border-[var(--sn-border-subtle)] sn-text-secondary hover:text-[var(--sn-text-primary)]'
                                }`}
                              >
                                {fmt}
                              </button>
                            ),
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <code className="sn-text-muted truncate rounded bg-[var(--sn-bg-elevated)] px-2 py-1 text-[11px]">
                          GET /api/v1/tracks/{currentItem.track.id.slice(0, 8)}
                          …/render?preset=
                          {activeCustomPresetId
                            ? `custom:${activeCustomPresetId}`
                            : activePreset.presetId}
                          &amp;format={renderOutputFormat}
                        </code>
                        <a
                          href={sonoraApi.getTrackRenderUrl(
                            currentItem.track.id,
                            {
                              preset: activeCustomPresetId
                                ? `custom:${activeCustomPresetId}`
                                : activePreset.presetId,
                              format: renderOutputFormat,
                              intensity: Number(
                                (effectIntensityPercent / 100).toFixed(2),
                              ),
                              download: true,
                            },
                          )}
                          download
                          className="inline-flex items-center gap-2 rounded-lg bg-[var(--sn-accent-primary)] px-3.5 py-2 text-xs font-semibold text-black transition-opacity hover:opacity-90"
                        >
                          <span>
                            Download Rendered {renderOutputFormat.toUpperCase()}{' '}
                            ({activePreset.name})
                          </span>
                        </a>
                      </div>
                    </div>
                  </div>
                ) : sheetTab === 'lyrics' ? (
                  /* Synchronized Lyrics & Plain Lyrics Tab */
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold">
                          Synchronized Lyrics (LRC)
                        </h4>
                        <p className="sn-text-secondary text-xs">
                          Source:{' '}
                          {trackLyrics?.source === 'embedded'
                            ? 'Embedded Audio Tag'
                            : trackLyrics?.source === 'sidecar'
                              ? 'Sidecar .lrc / .txt File'
                              : trackLyrics?.source === 'lrclib'
                                ? 'LRCLIB Community Database'
                                : 'No lyrics found'}{' '}
                          ·{' '}
                          {trackLyrics?.isSynced
                            ? `${String(trackLyrics.lines.length)} timestamped lines (click a line to seek)`
                            : trackLyrics?.rawLyrics
                              ? 'Unsynchronized plain text'
                              : 'Checks embedded tags, sidecar .lrc, and LRCLIB'}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        disabled={isLoadingLyrics}
                        onClick={() => {
                          loadCurrentTrackLyrics(currentItem.track.id, true);
                        }}
                      >
                        {isLoadingLyrics ? 'Resolving...' : 'Refresh Lyrics'}
                      </Button>
                    </div>

                    {isLoadingLyrics ? (
                      <div className="sn-surface p-6 text-center">
                        <p className="sn-text-secondary text-sm">
                          Resolving lyrics from embedded tags, sidecar files,
                          and LRCLIB...
                        </p>
                      </div>
                    ) : trackLyrics &&
                      trackLyrics.isSynced &&
                      trackLyrics.lines.length > 0 ? (
                      <div
                        className="max-h-80 space-y-1.5 overflow-y-auto rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3"
                        role="region"
                        aria-label="Synchronized lyrics lines"
                      >
                        {trackLyrics.lines.map((line, idx) => {
                          const isActive = idx === activeLyricIndex;
                          const lineSec = Math.floor(line.timeMs / 1000);
                          return (
                            <button
                              key={`${String(line.timeMs)}-${String(idx)}`}
                              ref={isActive ? activeLyricLineRef : null}
                              type="button"
                              onClick={() => {
                                seekToSeconds(lineSec);
                              }}
                              className={`sn-row-btn flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                                isActive
                                  ? 'bg-[var(--sn-bg-surface)] font-semibold text-[var(--sn-accent-primary)]'
                                  : 'sn-text-secondary hover:text-[var(--sn-text-primary)]'
                              }`}
                            >
                              <span className="sn-tabular sn-text-muted w-12 shrink-0 text-xs">
                                {formatDurationSeconds(lineSec)}
                              </span>
                              <span className="flex-1 text-sm">
                                {line.text || '♪'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : trackLyrics?.rawLyrics ? (
                      <div
                        className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-4 text-sm leading-relaxed"
                        role="region"
                        aria-label="Plain track lyrics"
                      >
                        {trackLyrics.rawLyrics}
                      </div>
                    ) : (
                      <div className="sn-surface p-6 text-center">
                        <p className="sn-text-secondary text-sm">
                          No embedded, sidecar (.lrc), or LRCLIB lyrics
                          available for &ldquo;{currentItem.track.title}&rdquo;.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Queue Management Tab */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="sn-text-secondary text-xs">
                        {String(queue.items.length)} tracks in playback queue
                      </p>
                      <Button
                        variant="ghost"
                        disabled={queue.items.length === 0}
                        onClick={clearQueue}
                      >
                        Clear Queue
                      </Button>
                    </div>

                    <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)]">
                      {queue.items.map((item, idx) => {
                        const isActive = idx === queue.currentIndex;
                        return (
                          <li
                            key={item.queueItemId}
                            className="flex items-center justify-between gap-2 px-3 py-2"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                selectQueueIndex(idx);
                              }}
                              className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 text-left"
                            >
                              <span className="sn-tabular sn-text-muted w-6 text-xs">
                                {isActive
                                  ? '▶'
                                  : String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p
                                  className={`truncate text-sm font-medium ${
                                    isActive
                                      ? 'sn-text-accent font-semibold'
                                      : ''
                                  }`}
                                >
                                  {item.track.title}
                                </p>
                                <p className="sn-text-secondary truncate text-xs">
                                  {item.artistCredit ?? 'Sonora Studio'} ·{' '}
                                  {formatDurationSeconds(
                                    Math.round(item.track.durationMs / 1000),
                                  )}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-1">
                              <IconButton
                                ariaLabel={`Move ${item.track.title} up`}
                                disabled={idx === 0}
                                onClick={() => {
                                  moveInQueue(idx, idx - 1);
                                }}
                              >
                                <span aria-hidden="true">↑</span>
                              </IconButton>
                              <IconButton
                                ariaLabel={`Move ${item.track.title} down`}
                                disabled={idx === queue.items.length - 1}
                                onClick={() => {
                                  moveInQueue(idx, idx + 1);
                                }}
                              >
                                <span aria-hidden="true">↓</span>
                              </IconButton>
                              <IconButton
                                ariaLabel={`Remove ${item.track.title} from queue`}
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
                )}
              </div>
            </div>
          </div>
        ) : null}
      </PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
}
