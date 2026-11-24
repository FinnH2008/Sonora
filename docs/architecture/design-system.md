# Sonora PWA Design System (`@sonora/web`)

## 1. Visual Philosophy & Anti-Slop Principles

Sonora's web interface is engineered as an **Apple-Music-inspired hi-fi audio workbench with pro studio features**:

- **60–30–10 Surface Hierarchy**:
  - **60% Canvas (`--sn-bg-canvas`)**: Deep obsidian (`#09090b`) in Dark Mode and alabaster (`#f5f5f7`) in Light Mode.
  - **30% Structural & Liquid Glass Surfaces (`--sn-bg-surface`, `--sn-bg-elevated`, `--sn-bg-glass`)**: Hairline-bordered containers (`1px solid var(--sn-border-subtle)`), frosted glass bars (`sn-apple-glass`), and interactive controls.
  - **10% Studio Crimson Accent (`--sn-accent`) & Album-Art Ambient Tint (`--sn-art-tint`)**: Apple Music crimson (`#fa243c` dark / `#d70015` light) paired with a low-chroma tint pulled from the active album sleeve.
- **Zero External Font Requests**: Uses native system font stacks (`--font-sans`, `--font-mono`) with `font-variant-numeric: tabular-nums` enforced on all track numbers, durations, bitrates, and scrubbers.
- **Typography Scale (`v2`)**: `.sn-title-lg` (34px/700), `.sn-title` (22px/700), `.sn-headline` (17px/600), `.sn-body` (15px), `.sn-caption` (12px), and `.sn-eyebrow` (11px uppercase crimson).
- **Surface & Quality Primitives**: `.sn-hero` (spotlight stage with artwork tint), `.sn-cover-card` (hover-elevated artwork tile), `.sn-carousel` (horizontal snap row), `.sn-ambient-orb-primary` / `.sn-ambient-orb-secondary` (zero-filter radial ambient orbs tinted dynamically via `--sn-mesh-1..3`), and `.sn-chip` / `.sn-chip--accent` (compact quality & DSP pills such as `FLAC · 96 kHz`).

---

## 2. WCAG 2.1 AA Contrast Matrix

| Token                 | Role                                   | Dark Value (`#09090b`) | Dark Contrast    | Light Value (`#f5f5f7`) | Light Contrast   |
| --------------------- | -------------------------------------- | ---------------------- | ---------------- | ----------------------- | ---------------- |
| `--sn-text-primary`   | Track titles, headings, active labels  | `#f5f5f7`              | **17.4:1** (AAA) | `#1d1d1f`               | **16.8:1** (AAA) |
| `--sn-text-secondary` | Artist & album names, tabs             | `#a1a1aa`              | **7.6:1** (AAA)  | `#515154`               | **7.5:1** (AAA)  |
| `--sn-text-muted`     | Durations, codecs, secondary hints     | `#7e7e87`              | **4.8:1** (AA)   | `#6e6e73`               | **4.8:1** (AA)   |
| `--sn-accent`         | Play CTA, scrubber thumb, active track | `#fa243c`              | **5.4:1** (AA)   | `#d70015`               | **5.3:1** (AA)   |

---

## 3. Hand-Built Component & Feature Primitives (`packages/web/src/design-system/components.tsx`, `components/`, `features/`)

1. **`Button`**: `primary`, `secondary`, `ghost`, and `danger` variants; enforces `min-height: 44px` (`--sn-touch-min`) on coarse pointers and `:focus-visible` ring.
2. **`IconButton`**: Enforces accessible minimum hit targets (`44px × 44px` on coarse pointers), mandatory `label` (`aria-label`), and `aria-pressed` state.
3. **`Input`**: Accessible `<label>` binding via `useId()`, optional right action slot, and `role="alert"` error message binding.
4. **`Slider`**: Seek and volume range input with `44px` touch hit area on coarse pointers, keyboard arrow/Home/End support, `aria-valuetext` spoken progress, and tabular-numeral leading/trailing labels.
5. **`Tabs`**: Segmented `role="tablist"` / `role="tab"` control with `ArrowLeft`, `ArrowRight`, `Home`, and `End` keyboard navigation.
6. **`Cover` & Canvas Palette Extraction (`features/player/cover-colors.ts`)**: Aspect-locked `1:1` album sleeve (`sm`, `md`, `lg`, `xl`) with deterministic SVG vinyl/sleeve fallback paired with a bounded 48-entry LRU `16×16` canvas color extractor (`--sn-mesh-1..3`, `--sn-art-tint`, `--sn-art-border`).
7. **`List`, `TrackRow`, `TrackActionSheet` & `MetadataEditSheet`**: Unified media list row with `tabular-nums` track number, cover thumbnail, unboxed metadata, favorite toggle, queue action, and a single shared `···` bottom/modal action sheet (`TrackActionSheet`) covering play, queue, playlist/collection (`Sammlungen`) assignment, track radio, similar songs, rating, original download (`?download=1`), PWA offline audio caching (`sonora-offline-audio-v1`), `:ro`-safe admin metadata overlay editing (`MetadataEditSheet` with per-field lock toggles), and album/artist navigation.
8. **`WaveformSeekbar`, `EffectsStudioPanel` (10-Band EQ + 12 Studio FX) & `SignalPathPopover`**: Interactive 64-bin RMS/peak envelope waveform scrubber (`WaveformSeekbar`), 10-band parametric EQ (`32 Hz–16 kHz` + 10 built-in EQ presets) chained with 12 Studio FX profiles (`EffectsStudioPanel`), ReplayGain loudness mode selector (`Aus`/`Titel`/`Album`), and playback speed control (`0.5×–2.0×`).
9. **`Sheet` & `ConfirmDialog`**: Accessible modal dialogs (`role="dialog"` / `role="alertdialog"`, `aria-modal="true"`) with focus trap, focus restoration, Escape dismissal, and backdrop click guards.
10. **`Disclosure`**: Accessible progressive-disclosure accordion (`aria-expanded` / `aria-controls`) used across Admin, Setup, Smart Playlists, and Audio FX controls.
11. **`CommandPalette` (`⌘K` / `Strg+K`) & `ShortcutsHelpDialog` (`?`)**: Keyboard-navigable overlays (`role="dialog"`, `aria-modal="true"`) with focus management that cleanly layer above `FullscreenPlayer` (`z-[80]` / `z-[85]` vs `z-[70]`) without dismissing underlying modals on `Escape`.
12. **`ToastProvider` & `useToast`**: Non-intrusive `aria-live="polite"` notifications stacked at `z-[90]` with explicit dismiss button.
13. **`Skeleton`**: Calm luminance shimmer placeholders (`row`, `cover`, `title`, `line`) that respect `prefers-reduced-motion: reduce`.
14. **Unified Navigation (`StudioSidebar` & `StudioMobileBottomTabs`)**: Consolidates live listening and remote control into a single **Party & Remote** destination (zero duplicate navigation paths) alongside **Sammlungen** (`CollectionsView`), **Discovery Hubs**, **Sonic Journey**, and **M3U/M3U8 Import & Export**.

## 4. Brand & Foreground Tokens

The brand colour and text hierarchy live cleanly in CSS tokens (`packages/web/src/index.css`): `brand`, `brand-hover`, `brand-light`, `brand-strong`, `brand-soft`, `brand-border`, alongside semantic surface/text tokens (`--sn-text-primary`, `--sn-text-secondary`, `--sn-text-muted`, `--sn-border-subtle`, `--sn-border-strong`). Views should use `var(--sn-text-primary)` (never hard-coded `text-white` outside guaranteed dark/crimson surfaces) so both Dark Mode and Light Mode preserve full contrast. Artwork tints (`--sn-mesh-*`, `--sn-art-tint`) derive dynamically from the active cover image or deterministic fallback hash.

## 5. State Components

| Component    | Purpose                                           | ARIA          |
| ------------ | ------------------------------------------------- | ------------- |
| `Skeleton`   | Calm loading placeholder (German labels)          | `aria-busy`   |
| `EmptyState` | Zero-data panel with optional action              | `role=status` |
| `ErrorState` | Failure panel with message and "Erneut versuchen" | `role=alert`  |

Views should use these instead of ad-hoc `<p>` blocks so that loading, empty and error states look and sound the same everywhere.

## 6. Accessibility Baseline

- A global `:focus-visible` outline covers every `button`, `a`, `select`, `summary`, checkbox, `role="tab"` and `role="button"`.
- Stacked modal overlays (`CommandPalette`, `ShortcutsHelpDialog`, `SignalPathPopover`, `ConfirmDialog`) guard `FullscreenPlayer`'s `Escape` and `Tab` listeners so dismissing a foreground overlay never unexpectedly closes the underlying player.
- On coarse pointers (phones, tablets) buttons, tabs and selects have a minimum height of 44 px (`2.75rem`).
- All animations respect `prefers-reduced-motion: reduce`.
- UI copy is German throughout; `data-testid` attributes stay stable.
