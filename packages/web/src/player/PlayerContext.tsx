import {
  calculateJamDriftCorrection,
  type JamDriftCorrectionResult,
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
  Sheet,
  Slider,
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
  type RepeatMode,
  setQueueTracks,
  type StreamFormatProfile,
} from './queue.js';

export interface PlayerContextValue {
  queue: QueueState;
  currentItem: QueueItem | null;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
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
  const scrobbledQueueItemIdRef = useRef<string | null>(null);
  const playingNowQueueItemIdRef = useRef<string | null>(null);
  const activeLyricLineRef = useRef<HTMLButtonElement | null>(null);

  const [queue, setQueue] = useState<QueueState>(() => createEmptyQueueState());
  const [isPlaying, setIsPlaying] = useState(false);
  const [positionSec, setPositionSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [volumePercent, setVolumeState] = useState(85);
  const [isMuted, setIsMuted] = useState(false);
  const [streamFormat, setStreamFormat] = useState<StreamFormatProfile>('raw');
  const [replayGainEnabled, setReplayGainEnabled] = useState(true);
  const [isPlayerSheetOpen, setPlayerSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<'now-playing' | 'lyrics' | 'queue'>(
    'now-playing',
  );
  const [trackLyrics, setTrackLyrics] = useState<TrackLyrics | null>(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);

  const currentItem = useMemo(() => getCurrentQueueItem(queue), [queue]);
  const nextItem = useMemo(() => peekNextQueueItem(queue), [queue]);

  const artworkTint = useMemo<ArtworkTintPreset>(() => {
    if (!currentItem) return 'amber';
    return resolveArtworkTintFromString(
      `${currentItem.track.title}-${currentItem.albumTitle ?? currentItem.track.albumId ?? ''}`,
    );
  }, [currentItem]);

  // Compute effective gain with ReplayGain linear scale
  const effectiveVolume = useMemo(() => {
    if (isMuted) return 0;
    const baseLinear = clampSliderValue(volumePercent, 0, 100) / 100;
    if (!replayGainEnabled || !currentItem) {
      return baseLinear;
    }
    const gainDb = currentItem.track.replaygainTrackGain;
    if (gainDb === null || gainDb === undefined) {
      return baseLinear;
    }
    const linearFactor = 10 ** (gainDb / 20);
    const peak = currentItem.track.replaygainTrackPeak ?? 1;
    const safeFactor =
      peak > 0 ? Math.min(linearFactor, 1 / peak) : linearFactor;
    return Math.max(0, Math.min(1, baseLinear * safeFactor));
  }, [currentItem, isMuted, replayGainEnabled, volumePercent]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = effectiveVolume;
      audioRef.current.muted = isMuted;
    }
  }, [effectiveVolume, isMuted]);

  const buildTrackStreamUrl = useCallback(
    (trackId: string, format: StreamFormatProfile): string => {
      if (format === 'raw') {
        return sonoraApi.getStreamUrl(trackId, { format: 'raw' });
      }
      const defaultBitrate = format === 'opus' ? 128 : 192;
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
        : Math.round(positionSec * 1000);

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
    [positionSec],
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
      positionSec,
      durationSec,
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
      syncFromJamState,
    }),
    [
      artworkTint,
      clearQueue,
      currentItem,
      cycleRepeat,
      durationSec,
      enqueue,
      isMuted,
      isPlayerSheetOpen,
      isPlaying,
      moveInQueue,
      nextTrack,
      playNext,
      playTrack,
      playTrackList,
      positionSec,
      prevTrack,
      queue,
      removeFromQueue,
      replayGainEnabled,
      seekToSeconds,
      selectQueueIndex,
      setVolumePercent,
      streamFormat,
      syncFromJamState,
      toggleMute,
      togglePlayPause,
      toggleShuffle,
      volumePercent,
    ],
  );

  const isCurrentStarred = currentItem
    ? favoriteTrackIds.has(currentItem.track.id)
    : false;

  const repeatLabel = (mode: RepeatMode): string => {
    if (mode === 'all') return 'Repeat All';
    if (mode === 'one') return 'Repeat One';
    return 'Repeat Off';
  };

  return (
    <PlayerContext.Provider value={value}>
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

      {/* Persistent Docked Mini-Player */}
      {currentItem ? (
        <aside
          aria-label="Docked mini audio player"
          className="sn-mini-player"
          data-art-tint={artworkTint}
        >
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <button
              type="button"
              onClick={() => {
                setPlayerSheetOpen(true);
              }}
              className="sn-row-btn flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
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
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {currentItem.track.title}
                </p>
                <p className="sn-text-secondary truncate text-xs">
                  {currentItem.artistCredit ?? 'Studio Artist'} ·{' '}
                  <span className="sn-tabular">
                    {formatDurationSeconds(positionSec)} /{' '}
                    {formatDurationSeconds(durationSec)}
                  </span>
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <IconButton
                ariaLabel={
                  isCurrentStarred
                    ? `Remove ${currentItem.track.title} from favorites`
                    : `Save ${currentItem.track.title} to favorites`
                }
                active={isCurrentStarred}
                onClick={() => {
                  onToggleFavoriteTrack(currentItem.track.id);
                }}
                className="sn-hide-mobile"
              >
                <span aria-hidden="true">{isCurrentStarred ? '★' : '☆'}</span>
              </IconButton>

              <IconButton
                ariaLabel="Previous track"
                onClick={prevTrack}
                className="sn-hide-mobile"
              >
                <span aria-hidden="true">⏮</span>
              </IconButton>

              <IconButton
                ariaLabel={
                  isPlaying
                    ? `Pause ${currentItem.track.title}`
                    : `Play ${currentItem.track.title}`
                }
                variant="surface"
                active={isPlaying}
                onClick={togglePlayPause}
              >
                <span aria-hidden="true">{isPlaying ? '⏸' : '▶'}</span>
              </IconButton>

              <IconButton ariaLabel="Next track" onClick={nextTrack}>
                <span aria-hidden="true">⏭</span>
              </IconButton>

              <Button
                variant="secondary"
                onClick={() => {
                  setSheetTab('lyrics');
                  setPlayerSheetOpen(true);
                }}
              >
                Lyrics
              </Button>

              <Button
                variant="secondary"
                onClick={() => {
                  setSheetTab('queue');
                  setPlayerSheetOpen(true);
                }}
              >
                Queue ({String(queue.items.length)})
              </Button>
            </div>
          </div>
        </aside>
      ) : null}

      {/* Expandable Full-Screen Now Playing, Synchronized Lyrics & Queue Sheet */}
      {currentItem ? (
        <Sheet
          open={isPlayerSheetOpen}
          onClose={() => {
            setPlayerSheetOpen(false);
          }}
          title={`${currentItem.track.title} — Now Playing`}
          tint={artworkTint}
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Tabs
                ariaLabel="Player sheet view"
                activeId={sheetTab}
                onChange={(id) => {
                  setSheetTab(id as 'now-playing' | 'lyrics' | 'queue');
                }}
                items={[
                  { id: 'now-playing', label: 'Now Playing' },
                  {
                    id: 'lyrics',
                    label: 'Lyrics',
                    badge:
                      trackLyrics && trackLyrics.source !== 'none'
                        ? trackLyrics.isSynced
                          ? 'LRC'
                          : 'TXT'
                        : undefined,
                  },
                  {
                    id: 'queue',
                    label: 'Up Next Queue',
                    badge: String(queue.items.length),
                  },
                ]}
              />

              <div className="flex items-center gap-2">
                <Button
                  variant={replayGainEnabled ? 'secondary' : 'ghost'}
                  onClick={() => {
                    setReplayGainEnabled(!replayGainEnabled);
                  }}
                >
                  ReplayGain: {replayGainEnabled ? 'On' : 'Off'}
                </Button>
              </div>
            </div>

            {sheetTab === 'now-playing' ? (
              <div className="space-y-5">
                <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-end">
                  <Cover
                    title={currentItem.track.title}
                    subtitle={currentItem.artistCredit ?? 'Sonora Artist'}
                    src={
                      currentItem.track.coverArtPath
                        ? sonoraApi.getCoverUrl(currentItem.track.id, '512')
                        : null
                    }
                    tint={artworkTint}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1 text-center sm:text-left">
                    <p className="sn-text-muted sn-tabular text-xs uppercase tracking-wider">
                      {currentItem.track.codec.toUpperCase()} ·{' '}
                      {currentItem.track.sampleRateHz
                        ? `${String(Math.round(currentItem.track.sampleRateHz / 100) / 10)} kHz`
                        : 'PCM'}{' '}
                      {currentItem.track.replaygainTrackGain !== null
                        ? `· RG ${currentItem.track.replaygainTrackGain > 0 ? '+' : ''}${currentItem.track.replaygainTrackGain.toFixed(1)} dB`
                        : ''}
                    </p>
                    <h3 className="mt-1 text-xl font-bold tracking-tight">
                      {currentItem.track.title}
                    </h3>
                    <p className="sn-text-secondary text-sm">
                      {currentItem.artistCredit ?? 'Sonora Studio'} ·{' '}
                      {currentItem.albumTitle ?? 'Studio Album'}
                    </p>
                  </div>
                </div>

                {/* Stream Transcoding Profile Switcher */}
                <div className="sn-surface-interactive flex flex-wrap items-center justify-between gap-2 p-3">
                  <span className="sn-text-secondary text-xs font-medium">
                    Stream Profile
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(['raw', 'opus', 'mp3', 'aac'] as const).map((fmt) => (
                      <Button
                        key={fmt}
                        variant={streamFormat === fmt ? 'primary' : 'ghost'}
                        onClick={() => {
                          setStreamFormat(fmt);
                        }}
                      >
                        {fmt === 'raw'
                          ? 'Original Direct'
                          : `${fmt.toUpperCase()} Transcode`}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Seek Slider */}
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

                {/* Primary Transport Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Button
                      variant={queue.shuffle ? 'primary' : 'secondary'}
                      onClick={toggleShuffle}
                    >
                      {queue.shuffle ? 'Shuffle On' : 'Shuffle Off'}
                    </Button>
                    <Button
                      variant={queue.repeat !== 'off' ? 'primary' : 'secondary'}
                      onClick={cycleRepeat}
                    >
                      {repeatLabel(queue.repeat)}
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    <IconButton
                      ariaLabel="Previous track"
                      variant="surface"
                      onClick={prevTrack}
                    >
                      <span aria-hidden="true">⏮</span>
                    </IconButton>

                    <Button variant="primary" onClick={togglePlayPause}>
                      {isPlaying ? 'Pause' : 'Play'}
                    </Button>

                    <IconButton
                      ariaLabel="Next track"
                      variant="surface"
                      onClick={nextTrack}
                    >
                      <span aria-hidden="true">⏭</span>
                    </IconButton>
                  </div>

                  <IconButton
                    ariaLabel={
                      isCurrentStarred
                        ? 'Remove current track from favorites'
                        : 'Add current track to favorites'
                    }
                    variant="surface"
                    active={isCurrentStarred}
                    onClick={() => {
                      onToggleFavoriteTrack(currentItem.track.id);
                    }}
                  >
                    <span aria-hidden="true">
                      {isCurrentStarred ? '★' : '☆'}
                    </span>
                  </IconButton>
                </div>

                {/* Volume Control */}
                <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <Slider
                    label="Output Level"
                    value={isMuted ? 0 : volumePercent}
                    min={0}
                    max={100}
                    step={1}
                    valueLabel={isMuted ? 'Muted' : `${String(volumePercent)}%`}
                    ariaValueText={
                      isMuted ? 'Muted' : `${String(volumePercent)} percent`
                    }
                    onChange={setVolumePercent}
                  />
                  <Button variant="secondary" onClick={toggleMute}>
                    {isMuted ? 'Unmute' : 'Mute'}
                  </Button>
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
                      Resolving lyrics from embedded tags, sidecar files, and
                      LRCLIB...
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
                      No embedded, sidecar (.lrc), or LRCLIB lyrics available
                      for &ldquo;{currentItem.track.title}&rdquo;.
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
                            {isActive ? '▶' : String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-sm font-medium ${
                                isActive ? 'sn-text-accent font-semibold' : ''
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
        </Sheet>
      ) : null}
    </PlayerContext.Provider>
  );
}
