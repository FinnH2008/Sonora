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

1. **Lazy Web Audio Graph Attachment (`WebAudioEffectsController` + `PlayerContext`)**:
   - Sonora keeps `<audio playsInline>` on the direct CoreAudio media path without calling `createMediaElementSource()` as long as DSP effects (`presetId === 'off'`), 10-band EQ, and ReplayGain are disabled.
   - `AudioContext` is lazily created only when the user actively enables DSP/EQ/ReplayGain, and `resumeOnGesture()` handles both `'suspended'` and iOS WebKit's `'interrupted'` state when returning to the foreground.
2. **Single-Element Lock-Screen Track Transitions**:
   - On iOS WebKit (and whenever `document.visibilityState === 'hidden'`), Sonora avoids preloading or switching to a second `<audio>` deck and instead reuses the active `<audio>` element synchronously inside `ended`, keeping the iOS audio session alive across tracks.
3. **Complete `navigator.mediaSession` Integration**:
   - Explicit `play` and `pause` handlers (never toggled), `previoustrack`, `nexttrack`, `seekbackward`, `seekforward`, `seekto`, `setPositionState()`, and absolute cover artwork URLs.
   - The same applies to crossfade and **Automix**: both need two overlapping `<audio>` decks, so they are skipped on iOS/iPadOS WebKit and while the page is hidden; the playback popover says so instead of offering a switch that does nothing.
4. **Way back to direct playback (`useDirectSound`, iOS only)**:
   - A captured `<audio>` element can never leave its `AudioContext`. When no filter or EQ is selected any more, the next tap replaces both elements and closes the context, at the same position.
   - WebKit can report `running` while nothing is audible. `SoundWatch` therefore looks at the output samples: 2.5 s of pure zeros while a loaded track should play replaces context and elements, once on its own and again with every tap.
   - `navigator.audioSession.type = 'playback'` keeps filtered music audible with the ring switch off.
   - `seekbackward`/`seekforward` stay unset on iOS, because the lock screen would show them instead of previous/next.
5. **Platform & Visibility Detection + Foreground-Only Effects Fallback**:
   - Detects iOS/iPadOS WebKit (`isIosWebKit`) and standalone Home Screen PWA mode (`isStandalonePwa`), listens to `visibilitychange`, and displays a clear in-app notice in **Klang & EQ** when DSP is enabled on iOS.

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
