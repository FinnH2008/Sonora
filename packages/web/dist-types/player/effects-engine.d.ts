import { type AudioEffectPresetDefinition, type BuiltInAudioPresetId } from '@sonora/core';
export interface ReplayGainMetadata {
    enabled: boolean;
    trackGainDb: number | null;
    trackPeak: number | null;
}
export interface EffectsEngineOptions {
    intensity?: number;
    bypass?: boolean;
    masterVolume?: number;
    muted?: boolean;
    replayGain?: ReplayGainMetadata;
}
export interface ResolvedAudioGraphSpec {
    presetId: BuiltInAudioPresetId;
    name: string;
    bypassed: boolean;
    intensity: number;
    playbackRate: number;
    preservesPitch: boolean;
    requiresHeadphonesHint: boolean;
    approximateLabel: string | null;
    highpassHz: number;
    lowpassHz: number;
    lowShelfHz: number;
    lowShelfGainDb: number;
    highShelfHz: number;
    highShelfGainDb: number;
    filterLfoRateHz: number;
    filterLfoDepthHz: number;
    saturationDrive: number;
    bitDepth: number;
    downsampleFactor: number;
    modDelayBaseMs: number;
    modDelayRateHz: number;
    modDelayDepthMs: number;
    modDelayMix: number;
    stereoWidth: number;
    vocalReduction: number;
    bassAnchorHz: number;
    panRotationHz: number;
    panDepth: number;
    reverbWetMix: number;
    reverbDecaySec: number;
    reverbDampingHz: number;
    reverbPreDelayMs: number;
    crackleLevel: number;
    compressorEnabled: boolean;
    compressorThresholdDb: number;
    compressorRatio: number;
    makeupLinearGain: number;
    replayGainLinear: number;
    outputGainLinear: number;
    limiter: {
        thresholdDb: number;
        kneeDb: number;
        ratio: number;
        attackSec: number;
        releaseSec: number;
    };
}
export interface PlatformAudioCapabilities {
    isIosWebKit: boolean;
    isAndroidChrome: boolean;
    isStandalonePwa: boolean;
    supportsPreservesPitch: boolean;
    backgroundAudioContextRisk: boolean;
    backgroundNotice: string | null;
}
export declare const RAMP_TIME_CONSTANT_SEC = 0.018;
/**
 * Detects browser/OS capabilities based on the iOS PWA & preservesPitch technical spike.
 */
export declare function detectAudioPlatformCapabilities(userAgent?: string, standalone?: boolean): PlatformAudioCapabilities;
/**
 * Computes ReplayGain linear multiplier safely bounded by track peak.
 */
export declare function computeReplayGainLinear(rg?: ReplayGainMetadata): number;
/**
 * Resolves a preset definition + runtime options into a clamped, deterministic audio graph specification.
 */
export declare function resolveEffectiveGraphSpec(rawDefinition: AudioEffectPresetDefinition, options?: EffectsEngineOptions): ResolvedAudioGraphSpec;
/**
 * Generates a deterministic stereo impulse response (no third-party impulse files).
 * Combines discrete early reflections with exponentially decaying damped noise.
 */
export declare function generateImpulseResponseSamples(params: {
    sampleRateHz: number;
    decaySec: number;
    dampingHz: number;
    preDelayMs?: number;
}): {
    left: Float32Array;
    right: Float32Array;
};
/**
 * Generates procedural vinyl crackle & warm tape hiss noise samples (no external files).
 */
export declare function generateVinylCrackleSamples(params: {
    sampleRateHz: number;
    durationSec?: number;
}): Float32Array;
/**
 * Generates a soft-saturation WaveShaper curve (`tanh` transfer function).
 */
export declare function generateSaturationCurve(drive: number, numSamples?: number): Float32Array;
/**
 * Self-contained AudioWorkletProcessor code for Lo-Fi bit-crush & sample-rate decimation.
 */
export declare const LOFI_BITCRUSHER_WORKLET_CODE = "\nclass SonoraBitcrusherProcessor extends AudioWorkletProcessor {\n  static get parameterDescriptors() {\n    return [\n      { name: 'bitDepth', defaultValue: 16, minValue: 6, maxValue: 16, automationRate: 'k-rate' },\n      { name: 'downsampleFactor', defaultValue: 1, minValue: 1, maxValue: 16, automationRate: 'k-rate' },\n      { name: 'mix', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }\n    ];\n  }\n  constructor() {\n    super();\n    this._phase = 0;\n    this._heldSamples = [0, 0];\n  }\n  process(inputs, outputs, parameters) {\n    const input = inputs[0];\n    const output = outputs[0];\n    if (!input || !output || input.length === 0) return true;\n    const bitDepth = Math.max(6, Math.min(16, parameters.bitDepth[0] ?? 16));\n    const factor = Math.max(1, Math.round(parameters.downsampleFactor[0] ?? 1));\n    const mix = Math.max(0, Math.min(1, parameters.mix[0] ?? 0));\n    const step = Math.pow(0.5, bitDepth);\n    const frameCount = output[0].length;\n    for (let i = 0; i < frameCount; i++) {\n      this._phase++;\n      const shouldSample = this._phase >= factor;\n      if (shouldSample) {\n        this._phase = 0;\n      }\n      for (let ch = 0; ch < output.length; ch++) {\n        const inChan = input[Math.min(ch, input.length - 1)];\n        const dry = inChan ? inChan[i] : 0;\n        if (shouldSample) {\n          this._heldSamples[ch] = step * Math.floor(dry / step + 0.5);\n        }\n        const wet = this._heldSamples[ch] ?? dry;\n        output[ch][i] = dry * (1 - mix) + wet * mix;\n      }\n    }\n    return true;\n  }\n}\nregisterProcessor('sonora-bitcrusher-processor', SonoraBitcrusherProcessor);\n";
/**
 * Sets playbackRate and preservesPitch across Safari/WebKit, Firefox, and Chromium.
 */
export declare function applyMediaElementSpeedAndPitch(element: HTMLMediaElement, playbackRate: number, preservesPitch: boolean): void;
/**
 * Offline DSP processor that executes the resolved Web Audio effect graph on PCM buffers.
 * Used both by our `OfflineAudioContext` test suite and when native `OfflineAudioContext`
 * renders preset verification buffers.
 */
export declare function processPcmBufferWithGraphSpec(params: {
    inputLeft: Float32Array;
    inputRight?: Float32Array | undefined;
    sampleRateHz: number;
    spec: ResolvedAudioGraphSpec;
}): {
    left: Float32Array;
    right: Float32Array;
    durationSec: number;
    peakAmplitude: number;
    rmsAmplitude: number;
};
/**
 * Renders a preset definition through an OfflineAudioContext (or deterministic offline DSP
 * when running in headless Node.js unit tests) and returns the processed stereo buffer metrics.
 */
export declare function renderPresetOffline(params: {
    definition: AudioEffectPresetDefinition;
    options?: EffectsEngineOptions | undefined;
    inputLeft: Float32Array;
    inputRight?: Float32Array | undefined;
    sampleRateHz?: number | undefined;
}): Promise<{
    spec: ResolvedAudioGraphSpec;
    left: Float32Array;
    right: Float32Array;
    durationSec: number;
    peakAmplitude: number;
    rmsAmplitude: number;
}>;
/**
 * Real-time Web Audio API effects graph controller for the Sonora PWA player.
 * Connects primary & secondary (gapless/crossfade) `<audio>` elements through a
 * click-free, ReplayGain-compensated, brickwall-limited DSP chain.
 */
export declare class WebAudioEffectsController {
    private ctx;
    private attachedElements;
    private inputBus;
    private dryBypassGain;
    private wetEffectGain;
    private highpassFilter;
    private lowShelfFilter;
    private lowpassFilter;
    private highShelfFilter;
    private filterLfo;
    private filterLfoGain;
    private waveShaper;
    private modDelayNode;
    private modDryGain;
    private modWetGain;
    private modLfo;
    private modLfoGain;
    private spatialPanner;
    private panLfo;
    private panLfoGain;
    private preDelayNode;
    private convolverNode;
    private reverbDryGain;
    private reverbWetGain;
    private compressorNode;
    private crackleSource;
    private crackleGain;
    private bitcrusherWorklet;
    private masterGainNode;
    private limiterNode;
    private lastIrSignature;
    private workletLoaded;
    private idleSuspendTimer;
    private currentSpec;
    getCurrentSpec(): ResolvedAudioGraphSpec | null;
    getAudioContextState(): AudioContextState | 'uninitialized';
    private ensureGraph;
    private initBitcrusherWorkletIfSupported;
    attachMediaElements(primary: HTMLAudioElement | null, secondary: HTMLAudioElement | null): void;
    resumeOnGesture(): Promise<void>;
    scheduleIdleSuspend(delayMs?: number): void;
    applyPreset(definition: AudioEffectPresetDefinition, options: EffectsEngineOptions, mediaElements: Array<HTMLAudioElement | null>): ResolvedAudioGraphSpec;
}
//# sourceMappingURL=effects-engine.d.ts.map