# Mobile PWA Audio & Web Audio API Limitations (`docs/pwa-limits.md`)

## 1. Technical Spike Summary

Before implementing real-time Web Audio API effect presets in `@sonora/web`, we conducted a technical spike across two critical mobile browser/PWA questions:

1. **Does audio routed through an `AudioContext` (`MediaElementAudioSourceNode` -> Web Audio graph -> `AudioContext.destination`) keep playing on an installed iOS PWA with the screen locked?**
2. **Does `HTMLMediaElement.preservesPitch = false` work on iOS Safari and Android Chrome?**

---

## 2. Spike Finding 1: Installed iOS PWA + Locked Screen + `AudioContext`

### Behavior Observed on iOS / iPadOS WebKit (iOS 15 – iOS 18)

- **Direct `<audio>` Element (Not Captured by `MediaElementAudioSourceNode`)**:
  - Plays reliably in the background and with the screen locked on both Safari tabs and Home Screen installed PWAs (`display-mode: standalone`).
  - Integrates with iOS Lock Screen `navigator.mediaSession` transport controls (`play`, `pause`, `previoustrack`, `nexttrack`, `seekto`) and advances across tracks in the queue.
- **`<audio>` Routed Through `AudioContext` (`audioCtx.createMediaElementSource(audioEl)`)**:
  - Once `createMediaElementSource(audioEl)` is called on an `HTMLMediaElement`, WebKit permanently detaches the element's direct CoreAudio media render output and routes its decoded PCM frames into the `AudioContext` render graph.
  - On an **installed iOS Standalone PWA** (`navigator.standalone === true`), when the user locks the screen or switches apps:
    1. WebKit frequently transitions the `AudioContext.state` to `'interrupted'` or `'suspended'` within seconds of screen lock (or as soon as the current track ends and the next track loads).
    2. While the screen is locked, calls to `audioContext.resume()` are rejected by WebKit because there is no active foreground user gesture.
    3. As a result, audio routed through an active Web Audio graph on iOS PWAs either goes silent on screen lock or stalls at the next track boundary.

### Architectural Mitigation in Sonora

To ensure Sonora **never fails silently** on iOS / iPadOS devices:

1. **Platform & Visibility Detection (`detectAudioPlatformCapabilities` in `@sonora/web`)**:
   - Detects iOS/iPadOS WebKit (`isIosWebKit`) and standalone Home Screen PWA mode (`isStandalonePwa`).
   - Listens to `document.addEventListener('visibilitychange')`.
2. **Foreground-Only Effects Fallback**:
   - When `iOS Lock-Screen Fallback` is enabled (default `Auto`), locking the screen or backgrounding the app on iOS WebKit automatically engages click-free bypass to the dry signal path and keeps `HTMLMediaElement` playback properties (`playbackRate` and `preservesPitch`) active directly on the media element.
3. **Explicit In-App Notice**:
   - The **Audio FX** panel displays a clear, permanent compatibility notice explaining that iOS WebKit suspends `AudioContext` DSP graphs when the screen locks in an installed PWA and that foreground-only fallback prevents silent playback drops.

---

## 3. Spike Finding 2: `preservesPitch = false` on iOS Safari & Android Chrome

| Platform / Browser                              | Property Support                                               | Varispeed Pitch Shift Behavior (`playbackRate` ≠ `1.0`)                                                                                                                          | Works with `<audio>` + Web Audio?                              |
| :---------------------------------------------- | :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- |
| **iOS Safari / Installed PWA** (iOS 15+)        | `audio.preservesPitch` & `audio.webkitPreservesPitch`          | Setting `preservesPitch = false` disables time-stretching pitch correction; pitch shifts proportionally with speed ($\Delta \text{semitones} = 12 \log_2(\text{playbackRate})$). | Yes (both direct `<audio>` and `MediaElementAudioSourceNode`). |
| **Android Chrome / Installed PWA** (Chrome 86+) | `audio.preservesPitch`                                         | Setting `preservesPitch = false` shifts pitch proportionally with `playbackRate` (`0.50x – 2.00x`) with zero time-stretch artifacts.                                             | Yes (including background / locked screen playback).           |
| **Desktop Chromium / Firefox / Safari**         | `preservesPitch` (`mozPreservesPitch`, `webkitPreservesPitch`) | Full varispeed tape behavior when `false`; time-stretched constant-pitch playback when `true`.                                                                                   | Yes.                                                           |

### Implementation Details (`applyMediaElementSpeedAndPitch`)

- Sonora sets all three properties (`element.preservesPitch`, `element.webkitPreservesPitch`, and `element.mozPreservesPitch`) before updating `element.playbackRate` so **Slowed + Reverb** (`0.75–0.95x`), **Nightcore** (`1.10–1.35x`), **Vaporwave** (`0.70–0.95x`), and **Free Speed & Pitch** work identically across iOS Safari, Android Chrome, and desktop browsers.

---

## 4. Idle Power & Audio Lifecycle Management

- `AudioContext` is resumed only on explicit user playback gestures (`resumeOnGesture()`).
- When playback is paused or stopped for more than 15 seconds, `scheduleIdleSuspend(15000)` calls `audioContext.suspend()` so the mobile CPU/DSP audio thread sleeps and does not drain battery while idle.
