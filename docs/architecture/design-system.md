# Sonora PWA Design System (`@sonora/web`)

## 1. Visual Philosophy

The web UI follows Design System v3 ("Plattenladen", see [`/design.md`](../../design.md)). It deliberately imitates no existing product or brand.

- **Flat, warm neutrals**: canvas `#0e0e0d` (dark) / `#f7f6f3` (light), surfaces separated by hairline borders, shadows only on floating layers (menus, dialogs, player bar). No frosted glass, glow orbs, tilt cards, staggered entrances or scroll-driven effects.
- **One accent**: orange `#f26b3a` / `#c2410c` for playback, active state and focus only. Users can pick one of six fixed accents (`design-system/accent.ts`); the accent never follows the cover art.
- **Zero external font requests**: native system font stack with `tabular-nums` on durations, track numbers and bitrates.
- **Typography**: `.sn-title-lg` (28px/700, 24px on mobile), `.sn-title` (20px/650), list titles 14px/500, captions 12–13px. No uppercase letter-spaced kickers ("eyebrows") and no decorative monospace.
- **Shell geometry**: the Studio shell keeps content clear of the floating dock via `.st-shell-main` and `--st-dock-height`; Studio tokens (`--st-*`) live in `packages/web/src/studio/studio.css` and map the legacy `--sn-*` colour tokens in dark mode.

---

## 2. WCAG 2.1 AA Contrast Matrix

Ratios against `--sn-bg-canvas` of the respective theme; mirrored in `design-system/theme.ts` (`COLOR_TOKENS_SPEC`) and checked against `index.css` by a test.

| Token                 | Role                                  | Dark      | Dark Contrast    | Light     | Light Contrast   |
| --------------------- | ------------------------------------- | --------- | ---------------- | --------- | ---------------- |
| `--sn-text-primary`   | Track titles, headings, active labels | `#f4f2ee` | **17.3:1** (AAA) | `#1c1b19` | **15.9:1** (AAA) |
| `--sn-text-secondary` | Artist & album names, navigation      | `#b9b5ad` | **9.5:1** (AAA)  | `#4d4a45` | **8.2:1** (AAA)  |
| `--sn-text-muted`     | Durations, codecs, secondary hints    | `#8e8a82` | **5.6:1** (AA)   | `#6b6760` | **5.2:1** (AA)   |
| `--sn-accent`         | Play CTA, scrubber fill, active state | `#f26b3a` | **6.4:1** (AA)   | `#c2410c` | **4.8:1** (AA)   |

---

## 3. Hand-Built Component & Feature Primitives (`packages/web/src/design-system/components.tsx`, `components/`, `features/`)

1. **`Button`**: `primary`, `secondary`, `ghost`, and `danger` variants; enforces `min-height: 44px` (`--sn-touch-min`) on coarse pointers and `:focus-visible` ring.
2. **`IconButton`**: Enforces accessible minimum hit targets (`44px × 44px` on coarse pointers), mandatory `label` (`aria-label`), and `aria-pressed` state.
3. **`Input`**: Accessible `<label>` binding via `useId()`, optional right action slot, and `role="alert"` error message binding.
4. **`Slider`**: Seek and volume range input with `44px` touch hit area on coarse pointers, keyboard arrow/Home/End support, `aria-valuetext` spoken progress, and tabular-numeral leading/trailing labels.
5. **`Tabs`**: Underline `role="tablist"` / `role="tab"` control with `ArrowLeft`, `ArrowRight`, `Home`, and `End` keyboard navigation.
6. **`Cover`**: Aspect-locked `1:1` album sleeve (`sm`, `md`, `lg`, `xl`, `fill`). Without artwork it renders a calm SVG fallback: one of eight muted colours (`FALLBACK_COVER_COLORS`, chosen by title hash), a small record-ring motif and up to two initials (`computeCoverInitials`).
7. **`List`, `TrackRow`, `TrackActionSheet` & `MetadataEditSheet`**: Unified media list row with `tabular-nums` track number, cover thumbnail, unboxed metadata, favorite toggle, queue action, and a single shared `···` bottom/modal action sheet (`TrackActionSheet`) covering play, queue, playlist/collection (`Sammlungen`) assignment, track radio, similar songs, rating, original download (`?download=1`), PWA offline audio caching (`sonora-offline-audio-v1`), `:ro`-safe admin metadata overlay editing (`MetadataEditSheet` with per-field lock toggles), and album/artist navigation.
8. **`WaveformSeekbar`, `EffectsStudioPanel` (10-Band EQ + 12 Studio FX) & `SignalPathSheet`**: Interactive 64-bin RMS/peak envelope waveform scrubber (`WaveformSeekbar`), 10-band parametric EQ (`32 Hz–16 kHz` + 10 built-in EQ presets) chained with 12 Studio FX profiles (`EffectsStudioPanel`: filter worlds driven by the resolved audio graph via `WorldCover`/`WorldAtmosphere`, a draggable `SoundPuck` on the cover, and the `EqCurveStage` live spectrum with ten draggable band points), ReplayGain loudness mode selector (`Aus`/`Titel`/`Album`), and playback speed control (`0.5×–2.0×`).
9. **`design-system/Sheet.tsx`**: the single glass surface (`SheetShell`) behind every menu, picker, question and dialog. On phones it springs up from the bottom edge and can be pulled down by its header; on wide screens it opens centred. It owns `role="dialog"` / `role="alertdialog"`, `aria-modal`, focus trap and restoration, Escape and backdrop dismissal. `Sheet` adds title and close button, `SheetAction` is a menu row, `Select` / `ChoiceSheet` replace the browser's own dropdown, `ConfirmDialog` asks questions. New menus must use these; `sheet.test.ts` rejects `<select>` and hand-built dialogs.
10. **`Disclosure`**: Accessible progressive-disclosure accordion (`aria-expanded` / `aria-controls`) used across Admin, Setup, and Audio FX controls.
11. **`CommandPalette` (`⌘K` / `Strg+K`) & `ShortcutsHelpDialog` (`?`)**: Keyboard-navigable overlays (`role="dialog"`, `aria-modal="true"`) with focus management built on `SheetShell` that cleanly layer above `FullscreenPlayer` (`--sn-z-sheet` vs `--sn-z-fullscreen`) without dismissing underlying modals on `Escape`.
12. **`ToastProvider` & `useToast`**: Non-intrusive `aria-live="polite"` notifications at the top (`toast.tsx`): a small record drops in, rolls aside and unfolds the text. An optional look adds the cover and a sign (`heart`, `queue`, `playlist`). Messages on the same topic replace each other; errors stay until dismissed.
13. **`Skeleton`**: Calm luminance shimmer placeholders (`row`, `cover`, `title`, `line`) that respect `prefers-reduced-motion: reduce`.
14. **Navigation (`studio/GlassDock`, `StudioTopBar`, `LibrarySegments`, `MoreSheet`)**: one floating glass dock on every screen size that combines the mini player with the tabs Jetzt hören, Mediathek, Suche and Mehr; a slim top bar (back when possible, sync with ingest ring, `⌘K`, profile); swipeable library segments; and a „Mehr“ sheet with Radio, Party, Lautsprecher, Hörverlauf, Konto & Zugänge, Verwaltung (admins), appearance and sign-out.
15. **`BrandLogo`** (`components/BrandLogo.tsx`): three self-contained SVG logo variants (`rille`, `welle`, `pegel`), switchable in the profile menu and in „Konto & Zugänge“; the choice also sets the favicon.

16. **Playlist stages (`features/playlists/`)**: `CoverFlow` (draggable cover shelf, arrow keys), `LiveCollage`, `MixStage`, `JourneyStage`, `RuleWall` and `WishStage` (the magic eye `studio/MagicEye.tsx`, the face of the AI, inside a ring of covers). `PlaylistCourse` draws every playlist as a skyline of its tempo, energy or mood. Each page owns one stage; purely decorative parts are `aria-hidden` and every stage stands still under `prefers-reduced-motion: reduce`.
17. **Favourites and history stages (`features/favorites/`, `features/history/`)**: `CoverHeart` (beating heart built from covers), `TimeMachine` (draggable depth stack with a range input as keyboard and screen reader path), `DayClock` (24-hour radial chart with an `sr-only` list), `RankList`, `MonthBars` and `YearStory` (full-screen dialog, tap to page, hold to pause, no auto-advance under reduced motion). `studio/CountUp` animates key figures.
18. **Library stages (`features/collections/`, `features/folders/`, `features/radio/`)**: `CollectionFan` (cards that open when scrolled into view), `FoldersView` (zoom from the tapped folder, ancestors as index cards) and `Tuner` with `SignalLine` (draggable station dial with a range input as keyboard path; noise between stations). `studio/EditableList` is the shared reorder and remove list for playlists and collections.
19. **Party (`features/party/`)**: `LightWall` (WebGL wall with a 2D canvas fallback in `wall-painter.ts`, that morphs between the cover and the QR code; the code is woven into the cover by `weaveCode`: every module carries a dot in the cover colour with fixed dark or light luminance, finder patterns and quiet zone stay solid), `WishFlights`, `PartyScreen` (TV view with wake lock). `PartyProvider` sits inside `PlayerProvider`, so the party survives navigation; the player routes its commands to the party through `player/jam-remote.ts`.
20. **Speakers (`features/remote/`, `player/useSpeakerLink.ts`)**: there is no separate remote page. A connected speaker turns the normal player into its remote: queue, title and state stay the same, `planSpeakerOrders` turns every change into the smallest order for the speaker, and its reports flow back into the player. Filters, equalizer, tempo and transitions disappear while connected, a volume slider slides in. Parts: `SpeakerBody` (seven brand-neutral SVG bodies), `VolumeRing` (drag, with a range input as keyboard and screen reader path) and `CastSheet`. `UpnpCastProvider` is the only owner of device state and polling. Stages with oversized decoration use `overflow: clip`, because `hidden` lets focus scroll them.
21. **Account (`features/account/`)**: `BackstagePass` (draggable pendulum, stands still under reduced motion), `SwipeTry` (try-out row for swipe gestures, with selects as keyboard path), `KeyShape` (key drawn from its prefix), `SecretCode` (one-time secret that settles into place, full text for screen readers) and `CopyButton` (feedback on the button instead of a toast).
22. **Administration (`features/admin/`)**: `TapeMachine` (reels follow real scan, enrichment and analysis progress; tape area, not radius, grows), `TapeKey` (stays pressed while its job runs), `TapeCounter` (rolling digits), `AdminBlock` (explanation left, controls right) and `useAdminAction` (runs an action, refreshes its queries, reports only errors). Wording for states and log entries lives in `admin-model.ts`.
23. **Player looks (`features/player/looks/`)**: `DeviceLook` renders `SphereLook`, `ReceiverLook` or `RadioLook` from one set of controls (`useDragValue`: preview while dragging, commit on release, hold until the player reports back). `Dial` is a ring or a relative knob with full keyboard support, `LookSeek` a native range under a drawn scale, `SwipeArt` a cover that can be flicked to the next track. `TurntableLook` places the needle in the groove that is playing and scrubs by turning the record; `RidgeLook` draws the spectrum as a receding mountain range. Geometry lives in `look-model.ts`.
24. **Sign-in and first-run setup (`features/setup/`)**: `StringsStage` (canvas with six strings; the physics live in `strings-model.ts`, the loop sleeps once they are at rest, elements with `MUTE_STRINGS` do not pluck), `PartyCodeField` (eight tiles over one real input), `RisingTitle` and `StepFooter`. One string lights up per completed setup step. Under reduced motion the strings are still and only their light changes.
25. **Kopfkino (`features/spoken/`)**: the second room for podcasts and audiobooks. `SpokenGate` keeps the music shell mounted but `inert` and hidden while the room is open and loads the room lazily; `route.ts` owns the `#/kopfkino/...` addresses and remembers in the browser history how deep one went, so leaving lands exactly where the music was. `SpokenPlayer` (`player/spoken-player.ts`) is a plain `<audio>` without Web Audio, treats a book of many files as one long piece and survives leaving the room. `player/audio-turn.ts` decides whether music or speech owns sound, lock screen and media keys. Decorative parts (`Lamp` light, `OpenBook`, `Motes`) are `aria-hidden` or carry a label, and stand still under reduced motion.

## 4. Brand & Foreground Tokens

The brand colour and text hierarchy live cleanly in CSS tokens (`packages/web/src/index.css`): `brand`, `brand-hover`, `brand-light`, `brand-strong`, `brand-soft`, `brand-border`, alongside semantic surface/text tokens (`--sn-text-primary`, `--sn-text-secondary`, `--sn-text-muted`, `--sn-border-subtle`, `--sn-border-strong`). Views should use `var(--sn-text-primary)` (never hard-coded `text-white` outside guaranteed dark surfaces) so both Dark Mode and Light Mode preserve full contrast. The accent aliases (`--color-brand`, `--sn-focus-ring`) are re-declared in every `[data-theme]` scope.

## 5. State Components

| Component    | Purpose                                           | ARIA          |
| ------------ | ------------------------------------------------- | ------------- |
| `Skeleton`   | Calm loading placeholder (German labels)          | `aria-busy`   |
| `EmptyState` | Zero-data panel with optional action              | `role=status` |
| `ErrorState` | Failure panel with message and "Erneut versuchen" | `role=alert`  |

Views should use these instead of ad-hoc `<p>` blocks so that loading, empty and error states look and sound the same everywhere.

## 6. Accessibility Baseline

- A global `:focus-visible` outline covers every `button`, `a`, `select`, `summary`, checkbox, `role="tab"` and `role="button"`.
- Stacked modal overlays (`CommandPalette`, `ShortcutsHelpDialog`, `SignalPathSheet`, `ConfirmDialog`) guard `FullscreenPlayer`'s `Escape` and `Tab` listeners so dismissing a foreground overlay never unexpectedly closes the underlying player.
- On coarse pointers (phones, tablets) buttons, icon buttons, filter chips and selects have a minimum height of 44 px (`2.75rem`); text inputs use 16 px type so iOS does not zoom.
- All animations respect `prefers-reduced-motion: reduce`.
- UI copy is German throughout; `data-testid` attributes stay stable.
