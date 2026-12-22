# ADR 0005: Real-Time Client-Side Web Audio API Effect Presets

- **Status**: Accepted
- **Date**: 2026-11-04

## Context

Users want real-time studio and aesthetic audio effects (**Slowed + Reverb**, **Nightcore**, **Lo-Fi**, **8D Audio**, **Bass Boost**, **Vaporwave**, **Underwater**, **Telephone/Radio**, **Concert Hall / Cathedral**, **Mono & Karaoke-lite**, and **Free Speed & Pitch**) inside the Sonora PWA without server-side transcoding overhead, third-party impulse response binaries, or loudness spikes.

## Decisions

1. **Versioned, Serializable Preset Schema (`@sonora/core`)**:
   - Every preset is represented by `AudioEffectPresetDefinitionSchema` (`version: 1`) with strongly typed parameter descriptors (`min`, `max`, `step`, `defaultValue`, `unit`) and `clampPresetParameters` enforcement.
   - Custom user presets are persisted per user in SQLite (`user_audio_presets` table in migration `007_audio_effect_presets.sql`) and exposed via `/api/v1/audio-presets`.

2. **Procedural Impulse Responses & Lo-Fi `AudioWorklet` (Zero External Assets)**:
   - Convolution reverb (`ConvolverNode` for Slowed + Reverb, 8D Audio, Underwater, and Concert Hall / Cathedral) uses deterministically generated stereo impulse responses (`generateImpulseResponseSamples`) combining staggered early reflections with exponentially decaying damped noise (`dampingHz`).
   - Lo-Fi vinyl crackle (`generateVinylCrackleSamples`) and soft saturation (`WaveShaperNode` `tanh` curve) are generated procedurally in memory.
   - Bit-crush (`6–16 bit`) and sample-rate decimation (`1–12x`) run in a dedicated `AudioWorkletProcessor` (`sonora-bitcrusher-processor`, served as `/worklets/bitcrusher.js` because the CSP blocks scripts from blobs) with graceful fallback when `AudioWorklet` is unavailable (it needs HTTPS or localhost).
   - Saturation curves and impulse responses are swapped through `SoftSwap`: each node exists twice, the silent one is refilled and cross-faded in, so switching and dragging stay click-free. Saturation is level-compensated (`createSaturator`).

3. **Click-Free Transitions, ReplayGain Integration & Brickwall Limiter**:
   - All node parameter updates, intensity adjustments (`0–100%`), and A/B bypass toggles use exponential target ramping (`AudioParam.setTargetAtTime` with $\tau = 18\text{ ms}$) to eliminate clicks and pops.
   - Output gain combines the track's ReplayGain (`replaygainTrackGain` bounded by `1 / replaygainTrackPeak`) with per-preset `makeupGainDb` compensation so switching presets causes no loudness jumps.
   - Every signal chain terminates in a brickwall `DynamicsCompressorNode` limiter (`threshold: -1.0 dB`, `knee: 0 dB`, `ratio: 20:1`, `attack: 1 ms`, `release: 80 ms`) to prevent digital clipping.

4. **iOS PWA Foreground-Only Fallback**:
   - Per the technical spike documented in `docs/pwa-limits.md`, iOS WebKit suspends `AudioContext` graphs when an installed PWA locks the screen. Sonora provides an automatic foreground-only fallback with an explicit in-app notice so playback never fails silently.
