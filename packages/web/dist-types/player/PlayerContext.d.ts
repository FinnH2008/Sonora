import { type AudioEffectPresetDefinition, type BuiltInAudioPresetId, type CustomAudioPreset, type JamDriftCorrectionResult, type Track } from '@sonora/core';
import { type ReactNode } from 'react';
import { type ArtworkTintPreset } from '../design-system/theme.js';
import { type ResolvedAudioGraphSpec } from './effects-engine.js';
import { type QueueItem, type QueueState, type StreamFormatProfile } from './queue.js';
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
    playTrack: (track: Track, meta?: {
        artistCredit?: string;
        albumTitle?: string;
    }) => void;
    playTrackList: (tracks: Track[], startIndex?: number, metaByTrackId?: Record<string, {
        artistCredit?: string;
        albumTitle?: string;
    }>) => void;
    enqueue: (track: Track, meta?: {
        artistCredit?: string;
        albumTitle?: string;
    }) => void;
    playNext: (track: Track, meta?: {
        artistCredit?: string;
        albumTitle?: string;
    }) => void;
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
export declare function usePlayer(): PlayerContextValue;
export interface PlayerProviderProps {
    children: ReactNode;
    favoriteTrackIds: Set<string>;
    onToggleFavoriteTrack: (trackId: string) => void;
    onHistoryRecorded?: () => void;
}
export declare function PlayerProvider({ children, favoriteTrackIds, onToggleFavoriteTrack, onHistoryRecorded, }: PlayerProviderProps): import("react").JSX.Element;
//# sourceMappingURL=PlayerContext.d.ts.map