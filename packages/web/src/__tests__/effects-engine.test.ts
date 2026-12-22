import {
  AUDIO_PRESET_SCHEMA_VERSION,
  AudioEffectPresetDefinitionSchema,
  BUILT_IN_AUDIO_PRESETS,
  clampPresetParameters,
  getBuiltInAudioPresetEntry,
  normalizeAudioPresetDefinition,
} from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  applyMediaElementSpeedAndPitch,
  computeEqualPowerGains,
  computeEqFrequencyResponseCurve,
  computeReplayGainLinear,
  detectAudioPlatformCapabilities,
  createSaturator,
  generateImpulseResponseSamples,
  generateSaturationCurve,
  generateVinylCrackleSamples,
  mapInteractiveEqDragToParameters,
  renderPresetOffline,
  resolveEffectiveGraphSpec,
  resolveInteractiveEqNode,
  WebAudioEffectsController,
} from '../player/effects-engine.js';

function createSineWave(params: {
  frequencyHz: number;
  sampleRateHz: number;
  durationSec: number;
  amplitude?: number;
  phaseOffsetRad?: number;
}): Float32Array {
  const length = Math.floor(params.sampleRateHz * params.durationSec);
  const out = new Float32Array(length);
  const amp = params.amplitude ?? 0.5;
  const phase = params.phaseOffsetRad ?? 0;
  for (let i = 0; i < length; i += 1) {
    out[i] =
      amp *
      Math.sin(
        (2 * Math.PI * params.frequencyHz * i) / params.sampleRateHz + phase,
      );
  }
  return out;
}

describe('Web Audio Effect Presets & OfflineAudioContext DSP Engine', () => {
  it('validates all built-in versioned preset definitions and clamps out-of-range parameters', () => {
    expect(BUILT_IN_AUDIO_PRESETS.length).toBe(12);

    for (const entry of BUILT_IN_AUDIO_PRESETS) {
      const parsed = AudioEffectPresetDefinitionSchema.safeParse(
        entry.defaultDefinition,
      );
      expect(parsed.success).toBe(true);
      expect(entry.defaultDefinition.version).toBe(AUDIO_PRESET_SCHEMA_VERSION);
    }

    // Clamp extreme out-of-range parameters on Slowed + Reverb
    const clampedSlowed = clampPresetParameters('slowed-reverb', {
      playbackRate: 0.1, // below min 0.75
      wetMix: 5.0, // above max 1.0
      reverbDecaySec: 99, // above max 6.0
      lowpassHz: 100, // below min 1500
    });
    expect(clampedSlowed['playbackRate']).toBe(0.75);
    expect(clampedSlowed['wetMix']).toBe(1.0);
    expect(clampedSlowed['reverbDecaySec']).toBe(6.0);
    expect(clampedSlowed['lowpassHz']).toBe(1500);

    // Clamp extreme out-of-range parameters on Nightcore
    const clampedNightcore = clampPresetParameters('nightcore', {
      playbackRate: 3.0, // above max 1.35
      highShelfGainDb: -99, // below min -3
    });
    expect(clampedNightcore['playbackRate']).toBe(1.35);
    expect(clampedNightcore['highShelfGainDb']).toBe(-3);

    // Contextual metadata: 8D requires headphones hint; Mono/Karaoke-lite has approximate label
    const eightD = getBuiltInAudioPresetEntry('8d-audio');
    expect(eightD.requiresHeadphonesHint).toBe(true);

    const karaoke = getBuiltInAudioPresetEntry('mono-karaoke');
    expect(karaoke.approximateLabel).toContain('Approximate');
  });

  it('builds deterministic graph specifications for every preset with ReplayGain and A/B bypass', () => {
    for (const entry of BUILT_IN_AUDIO_PRESETS) {
      const activeSpec = resolveEffectiveGraphSpec(entry.defaultDefinition, {
        intensity: 1,
        bypass: false,
        masterVolume: 0.85,
        replayGain: {
          enabled: true,
          trackGainDb: -4.2,
          trackPeak: 0.91,
        },
      });

      expect(activeSpec.limiter.thresholdDb).toBe(-1.0);
      expect(activeSpec.limiter.ratio).toBe(20);
      expect(activeSpec.outputGainLinear).toBeGreaterThan(0);
      expect(activeSpec.outputGainLinear).toBeLessThanOrEqual(2.0);

      // Verify A/B bypass returns neutral playbackRate and filter cutoffs without clipping
      const bypassedSpec = resolveEffectiveGraphSpec(entry.defaultDefinition, {
        intensity: 1,
        bypass: true,
        masterVolume: 0.85,
      });
      expect(bypassedSpec.bypassed).toBe(true);
      expect(bypassedSpec.playbackRate).toBe(1.0);
      expect(bypassedSpec.lowpassHz).toBe(20000);
      expect(bypassedSpec.highpassHz).toBe(20);
    }

    // Verify ReplayGain peak protection
    const rgSafe = computeReplayGainLinear({
      enabled: true,
      trackGainDb: 6.0, // ~2.0x linear
      trackPeak: 0.8, // max safe scale is 1 / 0.8 = 1.25
    });
    expect(rgSafe).toBeCloseTo(1.25, 3);
  });

  it('generates procedural stereo impulse responses, vinyl crackle, and saturation curves without external files', () => {
    const ir = generateImpulseResponseSamples({
      sampleRateHz: 16000,
      decaySec: 2.0,
      dampingHz: 4500,
      preDelayMs: 20,
    });
    expect(ir.left.length).toBeGreaterThan(32000);
    expect(ir.right.length).toBe(ir.left.length);
    for (let i = 0; i < ir.left.length; i += 1) {
      expect(Math.abs(ir.left[i] ?? 0)).toBeLessThan(1.0);
      expect(Math.abs(ir.right[i] ?? 0)).toBeLessThan(1.0);
    }

    const crackle = generateVinylCrackleSamples({
      sampleRateHz: 16000,
      durationSec: 1.0,
    });
    expect(crackle.length).toBe(16000);
    for (let i = 0; i < crackle.length; i += 1) {
      expect(Math.abs(crackle[i] ?? 0)).toBeLessThan(1.0);
    }

    const curve = generateSaturationCurve(0.6, 512);
    expect(curve.length).toBe(512);
    expect(curve[0]).toBeCloseTo(-(curve[511] ?? 0), 5);
    expect(curve[511]).toBeLessThanOrEqual(1);
    // Bei normalem Musikpegel bleibt die Lautstärke gleich, egal wie stark verzerrt.
    for (const drive of [0.1, 0.32, 0.48, 1]) {
      expect(createSaturator(drive)(0.2)).toBeCloseTo(0.2, 5);
    }
  });

  it('OfflineAudioContext test: verifies Nightcore and Slowed+Reverb duration ratios and preservesPitch=false', async () => {
    const sampleRateHz = 16000;
    const inputTone = createSineWave({
      frequencyHz: 440,
      sampleRateHz,
      durationSec: 1.0,
      amplitude: 0.5,
    });

    const nightcoreDef = normalizeAudioPresetDefinition({
      presetId: 'nightcore',
      parameters: { playbackRate: 1.25, highShelfGainDb: 1.5 },
    });
    const nightcoreOut = await renderPresetOffline({
      definition: nightcoreDef,
      inputLeft: inputTone,
      sampleRateHz,
    });

    expect(nightcoreOut.spec.preservesPitch).toBe(false);
    expect(nightcoreOut.spec.playbackRate).toBeCloseTo(1.25, 3);
    // 1.0s input at 1.25x speed renders to 0.80s output duration
    expect(nightcoreOut.durationSec).toBeCloseTo(0.8, 2);

    const slowedDef = normalizeAudioPresetDefinition({
      presetId: 'slowed-reverb',
      parameters: {
        playbackRate: 0.8,
        wetMix: 0.35,
        reverbDecaySec: 2.5,
        lowpassHz: 5000,
      },
    });
    const slowedOut = await renderPresetOffline({
      definition: slowedDef,
      inputLeft: inputTone,
      sampleRateHz,
    });

    expect(slowedOut.spec.preservesPitch).toBe(false);
    expect(slowedOut.spec.playbackRate).toBeCloseTo(0.8, 3);
    // 1.0s input at 0.80x speed renders to 1.25s output duration
    expect(slowedOut.durationSec).toBeCloseTo(1.25, 2);
  });

  it('OfflineAudioContext test: verifies low-pass high-frequency attenuation in Underwater and Lo-Fi presets', async () => {
    const sampleRateHz = 24000;
    const lowFreqSine = createSineWave({
      frequencyHz: 180,
      sampleRateHz,
      durationSec: 0.5,
      amplitude: 0.5,
    });
    const highFreqSine = createSineWave({
      frequencyHz: 7500,
      sampleRateHz,
      durationSec: 0.5,
      amplitude: 0.5,
    });

    const underwaterDef =
      getBuiltInAudioPresetEntry('underwater').defaultDefinition;

    const lowOut = await renderPresetOffline({
      definition: underwaterDef,
      inputLeft: lowFreqSine,
      sampleRateHz,
    });
    const highOut = await renderPresetOffline({
      definition: underwaterDef,
      inputLeft: highFreqSine,
      sampleRateHz,
    });

    // High-frequency 7.5 kHz tone must be strongly attenuated (< 15% of low-frequency RMS)
    expect(highOut.rmsAmplitude).toBeLessThan(lowOut.rmsAmplitude * 0.15);

    // Lo-Fi preset also attenuates 7.5 kHz relative to 400 Hz passband
    const lofiDef = getBuiltInAudioPresetEntry('lofi').defaultDefinition;
    const midFreqSine = createSineWave({
      frequencyHz: 400,
      sampleRateHz,
      durationSec: 0.5,
      amplitude: 0.5,
    });
    const lofiMidOut = await renderPresetOffline({
      definition: lofiDef,
      inputLeft: midFreqSine,
      sampleRateHz,
    });
    const lofiHighOut = await renderPresetOffline({
      definition: lofiDef,
      inputLeft: highFreqSine,
      sampleRateHz,
    });
    expect(lofiHighOut.rmsAmplitude).toBeLessThan(
      lofiMidOut.rmsAmplitude * 0.45,
    );
  });

  it('OfflineAudioContext test: enforces brickwall limiter ceiling so hot signals never clip above 0 dBFS', async () => {
    const sampleRateHz = 16000;
    // Extreme +12 dBFS hot input signal (amplitude = 4.0)
    const hotInput = createSineWave({
      frequencyHz: 110,
      sampleRateHz,
      durationSec: 0.5,
      amplitude: 4.0,
    });

    for (const presetId of [
      'off',
      'bass-boost',
      'telephone-radio',
      'lofi',
      'concert-hall',
    ] as const) {
      const def = getBuiltInAudioPresetEntry(presetId).defaultDefinition;
      const rendered = await renderPresetOffline({
        definition: def,
        inputLeft: hotInput,
        sampleRateHz,
      });

      // Limiter ceiling is -1.0 dBFS (~0.89125 linear), strictly < 1.0 (never clips)
      expect(rendered.peakAmplitude).toBeLessThanOrEqual(0.9);
      expect(rendered.peakAmplitude).toBeGreaterThan(0.1);
    }
  });

  it('OfflineAudioContext test: Mono & Karaoke-lite attenuates center-panned vocals while preserving stereo sides', async () => {
    const sampleRateHz = 16000;
    // Center-panned 1 kHz vocal signal (L === R)
    const centerVocal = createSineWave({
      frequencyHz: 1000,
      sampleRateHz,
      durationSec: 0.4,
      amplitude: 0.5,
    });
    // Hard-panned stereo side signal (L = -R)
    const sideRight = createSineWave({
      frequencyHz: 1000,
      sampleRateHz,
      durationSec: 0.4,
      amplitude: 0.5,
      phaseOffsetRad: Math.PI,
    });

    const karaokeFullDef = normalizeAudioPresetDefinition({
      presetId: 'mono-karaoke',
      parameters: { vocalReduction: 1.0, bassAnchorHz: 120 },
    });

    const centerOut = await renderPresetOffline({
      definition: karaokeFullDef,
      inputLeft: centerVocal,
      inputRight: centerVocal,
      sampleRateHz,
    });
    const sideOut = await renderPresetOffline({
      definition: karaokeFullDef,
      inputLeft: centerVocal,
      inputRight: sideRight,
      sampleRateHz,
    });

    // Center-panned 1 kHz vocal is strongly cancelled compared to out-of-phase stereo sides
    expect(centerOut.rmsAmplitude).toBeLessThan(sideOut.rmsAmplitude * 0.25);
  });

  it('detects iOS WebKit PWA background AudioContext risk and applies preservesPitch vendor properties', () => {
    const iosPwa = detectAudioPlatformCapabilities(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      true,
    );
    expect(iosPwa.isIosWebKit).toBe(true);
    expect(iosPwa.isStandalonePwa).toBe(true);
    expect(iosPwa.backgroundAudioContextRisk).toBe(true);
    expect(iosPwa.backgroundNotice).toContain('iPhone und iPad');

    const androidChrome = detectAudioPlatformCapabilities(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
      true,
    );
    expect(androidChrome.isAndroidChrome).toBe(true);
    expect(androidChrome.isIosWebKit).toBe(false);
    expect(androidChrome.backgroundAudioContextRisk).toBe(false);

    const mockMediaEl = {
      playbackRate: 1.0,
      preservesPitch: true,
      webkitPreservesPitch: true,
      mozPreservesPitch: true,
    } as unknown as HTMLMediaElement & {
      webkitPreservesPitch: boolean;
      mozPreservesPitch: boolean;
    };

    applyMediaElementSpeedAndPitch(mockMediaEl, 0.84, false);
    expect(mockMediaEl.playbackRate).toBeCloseTo(0.84, 3);
    expect(mockMediaEl.preservesPitch).toBe(false);
    expect(mockMediaEl.webkitPreservesPitch).toBe(false);
    expect(mockMediaEl.mozPreservesPitch).toBe(false);
  });

  it('computes logarithmic EQ frequency response curves and interactive drag parameter mappings', () => {
    const offDef = getBuiltInAudioPresetEntry('off').defaultDefinition;
    const offSpec = resolveEffectiveGraphSpec(offDef);
    const flatCurve = computeEqFrequencyResponseCurve(offSpec, 32);
    expect(flatCurve).toHaveLength(32);
    expect(flatCurve[0]?.freqHz).toBeCloseTo(20, 1);
    expect(flatCurve[31]?.freqHz).toBeCloseTo(20000, 0);
    for (const pt of flatCurve) {
      expect(pt.gainDb).toBe(0);
      expect(pt.normY).toBeCloseTo(0.5, 3);
    }

    const bassDef = getBuiltInAudioPresetEntry('bass-boost').defaultDefinition;
    const bassSpec = resolveEffectiveGraphSpec(bassDef);
    const bassCurve = computeEqFrequencyResponseCurve(bassSpec, 32);
    // Low frequencies (20 Hz) should have positive dB gain, high frequencies (~20 kHz) near 0 dB
    expect(bassCurve[0]?.gainDb).toBeGreaterThan(4);
    expect(bassCurve[31]?.gainDb).toBeLessThan(0.5);

    const node = resolveInteractiveEqNode(bassDef, bassSpec);
    expect(node.normX).toBeGreaterThan(0.05);
    expect(node.normX).toBeLessThan(0.95);
    expect(node.hudText).toContain('Hz');

    // Dragging on 'off' switches to 'bass-boost' and maps X/Y to lowShelfHz & lowShelfGainDb
    const mappedFromOff = mapInteractiveEqDragToParameters('off', 0.5, 0.2);
    expect(mappedFromOff.targetPresetId).toBe('bass-boost');
    expect(mappedFromOff.updates['lowShelfHz']).toBeGreaterThanOrEqual(40);
    expect(mappedFromOff.updates['lowShelfGainDb']).toBeGreaterThan(4);

    // Dragging on 'slowed-reverb' updates lowpassHz and wetMix
    const mappedSlowed = mapInteractiveEqDragToParameters(
      'slowed-reverb',
      0.4,
      0.3,
    );
    expect(mappedSlowed.targetPresetId).toBe('slowed-reverb');
    expect(mappedSlowed.updates['lowpassHz']).toBeGreaterThanOrEqual(1500);
    expect(mappedSlowed.updates['wetMix']).toBeGreaterThan(0.3);

    // Verify 1:1 cursor-to-node round-trip across all presets (no mouse offset)
    for (const entry of BUILT_IN_AUDIO_PRESETS) {
      if (entry.presetId === 'off') continue;
      for (const [dragX, dragY] of [
        [0.25, 0.25],
        [0.65, 0.7],
      ] as const) {
        const mapped = mapInteractiveEqDragToParameters(
          entry.presetId,
          dragX,
          dragY,
        );
        const updatedDef = normalizeAudioPresetDefinition({
          ...entry.defaultDefinition,
          presetId: mapped.targetPresetId,
          parameters: {
            ...entry.defaultDefinition.parameters,
            ...mapped.updates,
          },
        });
        const updatedSpec = resolveEffectiveGraphSpec(updatedDef);
        const resolvedNode = resolveInteractiveEqNode(updatedDef, updatedSpec);
        expect(resolvedNode.normX).toBeCloseTo(dragX, 1);
        expect(resolvedNode.normY).toBeCloseTo(dragY, 1);
      }
    }
  });

  it('computes equal-power crossfade gains maintaining constant power sum across transition', () => {
    const start = computeEqualPowerGains(0);
    expect(start.outgoingGain).toBeCloseTo(1, 5);
    expect(start.incomingGain).toBeCloseTo(0, 5);

    const mid = computeEqualPowerGains(0.5);
    expect(mid.outgoingGain).toBeCloseTo(Math.SQRT1_2, 4);
    expect(mid.incomingGain).toBeCloseTo(Math.SQRT1_2, 4);
    expect(
      mid.outgoingGain * mid.outgoingGain + mid.incomingGain * mid.incomingGain,
    ).toBeCloseTo(1, 4);

    const end = computeEqualPowerGains(1);
    expect(end.outgoingGain).toBeCloseTo(0, 5);
    expect(end.incomingGain).toBeCloseTo(1, 5);
  });

  it('wires dual-deck GainNodes, 512-bin AnalyserNode, equal-power curves, and guarded M/S matrix in WebAudioEffectsController', () => {
    function createMockAudioParam(initial = 0) {
      const targetCalls: Array<{
        value: number;
        time: number;
        tc: number;
      }> = [];
      const curveCalls: Array<{
        values: Float32Array;
        time: number;
        dur: number;
      }> = [];
      return {
        value: initial,
        targetCalls,
        curveCalls,
        setTargetAtTime: (value: number, time: number, tc: number) => {
          targetCalls.push({ value, time, tc });
        },
        cancelScheduledValues: () => undefined,
        setValueAtTime: (value: number) => {
          void value;
        },
        setValueCurveAtTime: (
          values: Float32Array,
          time: number,
          dur: number,
        ) => {
          curveCalls.push({ values, time, dur });
        },
        linearRampToValueAtTime: () => undefined,
      };
    }

    function createMockAudioContext(options: { withSplitMerger: boolean }) {
      const gains: Array<{
        gain: ReturnType<typeof createMockAudioParam>;
        connect: (target: unknown) => unknown;
      }> = [];
      const makeGain = () => {
        const node = {
          gain: createMockAudioParam(1),
          connect: (target: unknown) => target,
        };
        gains.push(node);
        return node;
      };
      const fakeCtx: Record<string, unknown> = {
        sampleRate: 48000,
        currentTime: 2.0,
        state: 'running',
        destination: {},
        resume: async () => undefined,
        suspend: async () => undefined,
        createGain: makeGain,
        createBiquadFilter: () => ({
          type: 'lowpass',
          frequency: createMockAudioParam(1000),
          Q: createMockAudioParam(1),
          gain: createMockAudioParam(0),
          connect: (target: unknown) => target,
        }),
        createOscillator: () => ({
          type: 'sine',
          frequency: createMockAudioParam(1),
          connect: (target: unknown) => target,
          start: () => undefined,
        }),
        createWaveShaper: () => ({
          oversample: 'none',
          curve: null as Float32Array | null,
          connect: (target: unknown) => target,
        }),
        createDelay: () => ({
          delayTime: createMockAudioParam(0),
          connect: (target: unknown) => target,
        }),
        createStereoPanner: () => ({
          pan: createMockAudioParam(0),
          connect: (target: unknown) => target,
        }),
        createConvolver: () => ({
          buffer: null,
          connect: (target: unknown) => target,
        }),
        createDynamicsCompressor: () => ({
          threshold: createMockAudioParam(-12),
          knee: createMockAudioParam(0),
          ratio: createMockAudioParam(1),
          attack: createMockAudioParam(0.01),
          release: createMockAudioParam(0.1),
          connect: (target: unknown) => target,
        }),
        createBufferSource: () => ({
          buffer: null,
          loop: false,
          connect: (target: unknown) => target,
          start: () => undefined,
        }),
        createBuffer: (_ch: number, len: number) => ({
          getChannelData: () => new Float32Array(len),
        }),
        createAnalyser: () => {
          const analyser = {
            fftSize: 2048,
            smoothingTimeConstant: 0.8,
            get frequencyBinCount() {
              return Math.floor(analyser.fftSize / 2);
            },
            getByteFrequencyData: (arr: Uint8Array) => {
              arr.fill(128);
            },
            getFloatTimeDomainData: (arr: Float32Array) => {
              for (let i = 0; i < arr.length; i += 1) {
                arr[i] = i % 2 === 0 ? 0.5 : -0.5;
              }
            },
            connect: (target: unknown) => target,
          };
          return analyser;
        },
        createMediaElementSource: () => ({
          connect: (target: unknown) => target,
        }),
      };
      if (options.withSplitMerger) {
        fakeCtx['createChannelSplitter'] = () => ({
          connect: (target: unknown) => target,
        });
        fakeCtx['createChannelMerger'] = () => ({
          connect: (target: unknown) => target,
        });
      }
      return { fakeCtx, gains };
    }

    const originalWindow = (globalThis as { window?: unknown }).window;

    try {
      const { fakeCtx } = createMockAudioContext({ withSplitMerger: true });
      (globalThis as { window?: unknown }).window = {
        AudioContext: function FakeAudioContext() {
          return fakeCtx;
        },
      };

      const controller = new WebAudioEffectsController();
      const deck0 = {
        playbackRate: 1,
        preservesPitch: true,
      } as HTMLAudioElement;
      const deck1 = {
        playbackRate: 1,
        preservesPitch: true,
      } as HTMLAudioElement;

      controller.attachMediaElements(deck0, deck1);
      expect(controller.getAnalyserFftSize()).toBe(512);

      const deck0Gain = controller.getDeckGain(deck0) as unknown as {
        gain: {
          value: number;
          curveCalls: Array<{ values: Float32Array; dur: number }>;
        };
      };
      const deck1Gain = controller.getDeckGain(deck1) as unknown as {
        gain: {
          value: number;
          curveCalls: Array<{ values: Float32Array; dur: number }>;
        };
      };
      expect(deck0Gain.gain.value).toBe(1);
      expect(deck1Gain.gain.value).toBe(0);

      // Equal-power crossfade schedules curves onto both deck GainNodes
      expect(controller.startDeckCrossfade(deck0, deck1, 3.0)).toBe(true);
      expect(deck0Gain.gain.curveCalls).toHaveLength(1);
      expect(deck1Gain.gain.curveCalls).toHaveLength(1);
      expect(deck0Gain.gain.curveCalls[0]?.values[0]).toBeCloseTo(1, 3);
      expect(deck0Gain.gain.curveCalls[0]?.values[64]).toBeCloseTo(0, 3);
      expect(deck1Gain.gain.curveCalls[0]?.values[0]).toBeCloseTo(0, 3);
      expect(deck1Gain.gain.curveCalls[0]?.values[64]).toBeCloseTo(1, 3);

      // Spectrum sampling works cleanly against the 512 FFT AnalyserNode
      const bars = controller.sampleSpectrumBars(16);
      expect(bars).toHaveLength(16);
      expect(bars[0]).toBeCloseTo(128 / 255, 3);

      // Apply Mono & Karaoke preset across M/S matrix + Speed update
      const karaokeDef =
        getBuiltInAudioPresetEntry('mono-karaoke').defaultDefinition;
      controller.applyPreset(
        karaokeDef,
        { intensity: 1, bypass: false, masterVolume: 0.9 },
        [deck0, deck1],
      );
      expect(controller.getCurrentSpec()?.vocalReduction).toBeGreaterThan(0);

      // Guarded M/S fallback when createChannelSplitter/Merger are absent
      const fallbackEnv = createMockAudioContext({ withSplitMerger: false });
      (globalThis as { window?: unknown }).window = {
        AudioContext: function FallbackAudioContext() {
          return fallbackEnv.fakeCtx;
        },
      };
      const fallbackController = new WebAudioEffectsController();
      expect(() => {
        fallbackController.attachMediaElements(deck0, null);
        fallbackController.applyPreset(
          karaokeDef,
          { intensity: 1, bypass: false, masterVolume: 0.8 },
          [deck0],
        );
      }).not.toThrow();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });

  it('keeps AudioContext uninitialized when DSP/EQ/ReplayGain are off and resumes iOS interrupted state', async () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    let ctxCreations = 0;
    let resumeCalls = 0;
    const fakeState: { current: string } = { current: 'interrupted' };

    const makeGain = () => ({
      gain: {
        value: 1,
        setTargetAtTime: () => {},
        cancelScheduledValues: () => {},
      },
      connect: () => {},
      disconnect: () => {},
    });
    const makeFilter = () => ({
      type: 'peaking',
      frequency: { value: 1000, setTargetAtTime: () => {} },
      Q: { value: 1, setTargetAtTime: () => {} },
      gain: { value: 0, setTargetAtTime: () => {} },
      connect: () => {},
      disconnect: () => {},
    });

    const fakeCtx = {
      get state() {
        return fakeState.current;
      },
      currentTime: 0,
      sampleRate: 44100,
      destination: {},
      resume: () => {
        resumeCalls += 1;
        fakeState.current = 'running';
        return Promise.resolve();
      },
      suspend: () => Promise.resolve(),
      createGain: makeGain,
      createBiquadFilter: makeFilter,
      createDelay: () => ({
        delayTime: { value: 0, setTargetAtTime: () => {} },
        connect: () => {},
      }),
      createConvolver: () => ({ buffer: null, connect: () => {} }),
      createWaveShaper: () => ({
        curve: null,
        oversample: 'none',
        connect: () => {},
      }),
      createDynamicsCompressor: () => ({
        threshold: { value: 0, setTargetAtTime: () => {} },
        knee: { value: 0, setTargetAtTime: () => {} },
        ratio: { value: 1, setTargetAtTime: () => {} },
        attack: { value: 0, setTargetAtTime: () => {} },
        release: { value: 0, setTargetAtTime: () => {} },
        connect: () => {},
      }),
      createStereoPanner: () => ({
        pan: { value: 0, setTargetAtTime: () => {} },
        connect: () => {},
      }),
      createAnalyser: () => ({
        fftSize: 1024,
        frequencyBinCount: 512,
        smoothingTimeConstant: 0.72,
        connect: () => {},
        getByteFrequencyData: () => {},
        getByteTimeDomainData: () => {},
      }),
      createBuffer: (_channels: number, length: number) => {
        const buf = new Float32Array(length);
        return { getChannelData: () => buf };
      },
      createBufferSource: () => ({
        buffer: null,
        loop: false,
        connect: () => {},
        start: () => {},
      }),
      createOscillator: () => ({
        type: 'sine',
        frequency: { value: 0.25, setTargetAtTime: () => {} },
        connect: () => {},
        start: () => {},
      }),
      createMediaElementSource: () => ({ connect: () => {} }),
    };

    try {
      (globalThis as { window?: unknown }).window = {
        AudioContext: function LazySpyAudioContext() {
          ctxCreations += 1;
          return fakeCtx;
        },
      };

      const controller = new WebAudioEffectsController();
      const deck = {
        playbackRate: 1,
        preservesPitch: true,
      } as HTMLAudioElement;
      const offDef = getBuiltInAudioPresetEntry('off').defaultDefinition;

      // With DSP, EQ, and ReplayGain off, AudioContext must stay uninitialized for iOS background playback
      controller.applyPreset(
        offDef,
        { intensity: 1, bypass: false, masterVolume: 0.9 },
        [deck],
      );
      await controller.resumeOnGesture();
      expect(ctxCreations).toBe(0);
      expect(controller.hasInitializedGraph()).toBe(false);
      expect(controller.getAudioContextState()).toBe('uninitialized');

      // Enabling a DSP preset lazily initializes AudioContext
      const slowedDef =
        getBuiltInAudioPresetEntry('slowed-reverb').defaultDefinition;
      controller.applyPreset(
        slowedDef,
        { intensity: 0.8, bypass: false, masterVolume: 0.9 },
        [deck],
      );
      expect(ctxCreations).toBe(1);
      expect(controller.hasInitializedGraph()).toBe(true);

      // Resuming handles iOS WebKit's 'interrupted' state
      await controller.resumeOnGesture();
      expect(resumeCalls).toBe(1);
      expect(controller.getAudioContextState()).toBe('running');
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });

  it('keeps playbackSpeed active under DSP bypass, respects disableReplayGainGraph, and initializes masterGainNode at outputGainLinear', () => {
    const bassBoost =
      getBuiltInAudioPresetEntry('bass-boost').defaultDefinition;
    const bypassedWithSpeed = resolveEffectiveGraphSpec(bassBoost, {
      intensity: 1,
      bypass: true,
      masterVolume: 0.5,
      playbackSpeed: 1.25,
    });
    expect(bypassedWithSpeed.bypassed).toBe(true);
    expect(bypassedWithSpeed.playbackRate).toBeCloseTo(1.25, 3);
    expect(bypassedWithSpeed.preservesPitch).toBe(true);

    const originalWindow = globalThis.window;
    let ctxCreations = 0;

    const makeGain = () => {
      const valueAssignments: number[] = [];
      const targetCalls: number[] = [];
      const node = {
        valueAssignments,
        targetCalls,
        gain: {
          _value: 1,
          get value() {
            return this._value;
          },
          set value(next: number) {
            valueAssignments.push(next);
            this._value = next;
          },
          setTargetAtTime: (target: number) => {
            targetCalls.push(target);
            node.gain._value = target;
          },
          cancelScheduledValues: () => {},
        },
        connect: () => {},
        disconnect: () => {},
      };
      return node;
    };

    const createdGains: Array<ReturnType<typeof makeGain>> = [];

    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      sampleRate: 44100,
      destination: {},
      resume: () => Promise.resolve(),
      suspend: () => Promise.resolve(),
      createGain: () => {
        const g = makeGain();
        createdGains.push(g);
        return g;
      },
      createBiquadFilter: () => ({
        type: 'peaking',
        frequency: { value: 1000, setTargetAtTime: () => {} },
        Q: { value: 1, setTargetAtTime: () => {} },
        gain: { value: 0, setTargetAtTime: () => {} },
        connect: () => {},
        disconnect: () => {},
      }),
      createDelay: () => ({
        delayTime: { value: 0, setTargetAtTime: () => {} },
        connect: () => {},
      }),
      createConvolver: () => ({ buffer: null, connect: () => {} }),
      createWaveShaper: () => ({
        curve: null,
        oversample: 'none',
        connect: () => {},
      }),
      createDynamicsCompressor: () => ({
        threshold: { value: 0, setTargetAtTime: () => {} },
        knee: { value: 0, setTargetAtTime: () => {} },
        ratio: { value: 1, setTargetAtTime: () => {} },
        attack: { value: 0, setTargetAtTime: () => {} },
        release: { value: 0, setTargetAtTime: () => {} },
        connect: () => {},
      }),
      createStereoPanner: () => ({
        pan: { value: 0, setTargetAtTime: () => {} },
        connect: () => {},
      }),
      createAnalyser: () => ({
        fftSize: 512,
        frequencyBinCount: 256,
        smoothingTimeConstant: 0.8,
        connect: () => {},
        getByteFrequencyData: () => {},
        getFloatTimeDomainData: () => {},
      }),
      createBuffer: (_c: number, len: number) => {
        const b = new Float32Array(len);
        return { getChannelData: () => b };
      },
      createBufferSource: () => ({
        buffer: null,
        loop: false,
        connect: () => {},
        start: () => {},
      }),
      createOscillator: () => ({
        type: 'sine',
        frequency: { value: 0.25, setTargetAtTime: () => {} },
        connect: () => {},
        start: () => {},
      }),
      createMediaElementSource: () => ({ connect: () => {} }),
    };

    try {
      (globalThis as { window?: unknown }).window = {
        AudioContext: function SpyCtx() {
          ctxCreations += 1;
          return fakeCtx;
        },
      };

      const offDef = getBuiltInAudioPresetEntry('off').defaultDefinition;
      const deck = {
        playbackRate: 1,
        preservesPitch: true,
      } as HTMLAudioElement;

      const controller = new WebAudioEffectsController();
      // iOS risk mode skips graph creation when only ReplayGain differs from 1
      controller.applyPreset(
        offDef,
        {
          intensity: 1,
          bypass: false,
          masterVolume: 0.35,
          disableReplayGainGraph: true,
          replayGain: {
            enabled: true,
            mode: 'track',
            trackGainDb: -4,
            trackPeak: 0.9,
          },
        },
        [deck],
      );
      expect(ctxCreations).toBe(0);

      // Enabling DSP initializes masterGainNode at resolved outputGainLinear (never 1.0 blast)
      const resolvedSpec = controller.applyPreset(
        bassBoost,
        {
          intensity: 1,
          bypass: false,
          masterVolume: 0.35,
        },
        [deck],
      );
      expect(ctxCreations).toBe(1);
      expect(resolvedSpec.outputGainLinear).toBeGreaterThan(0.1);
      expect(resolvedSpec.outputGainLinear).toBeLessThan(0.45);
      expect(
        createdGains.some(
          (g) =>
            g.valueAssignments[0] !== undefined &&
            Math.abs(g.valueAssignments[0] - resolvedSpec.outputGainLinear) <
              1e-6,
        ),
      ).toBe(true);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });
});
