# Sonora PWA Design System (`@sonora/web`)

## 1. Visual Philosophy & Anti-Slop Principles

Sonora's web interface is engineered as a **calm, content-first hi-fi audio workbench**:

- **60–30–10 Surface Hierarchy**:
  - **60% Canvas (`--sn-bg-canvas`)**: Warm obsidian (`#0c0d10`) in Dark Mode and archival paper (`#f7f6f2`) in Light Mode.
  - **30% Structural Surfaces (`--sn-bg-elevated` / `--sn-bg-interactive`)**: Hairline-bordered containers (`1px solid var(--sn-border-subtle)`) and interactive controls.
  - **10% Studio Accent (`--sn-accent`) & Album-Art Ambient Tint (`--sn-art-tint`)**: Warm studio amber (`#e07a3c` dark / `#b85318` light) paired with a low-chroma tint pulled from the active album sleeve.
- **Zero External Font Requests**: Uses native system font stacks (`--sn-font-sans`, `--sn-font-display`, `--sn-font-mono`) with `font-variant-numeric: tabular-nums` enforced on all track numbers, durations, bitrates, and scrubbers.
- **Unboxed Metadata**: Track subtitles (`Artist · Album · Codec`) use clean typographic middle-dots (`·`) rather than pill badges.

---

## 2. WCAG 2.1 AA Contrast Matrix

| Token                 | Role                                   | Dark Value (`#0c0d10`) | Dark Contrast    | Light Value (`#f7f6f2`) | Light Contrast   |
| --------------------- | -------------------------------------- | ---------------------- | ---------------- | ----------------------- | ---------------- |
| `--sn-text-primary`   | Track titles, headings, active labels  | `#f4f3ef`              | **16.8:1** (AAA) | `#141518`               | **16.4:1** (AAA) |
| `--sn-text-secondary` | Artist & album names, tabs             | `#a6aab4`              | **7.9:1** (AAA)  | `#4e525c`               | **7.4:1** (AAA)  |
| `--sn-text-muted`     | Durations, codecs, secondary hints     | `#7b808c`              | **4.7:1** (AA)   | `#666b76`               | **4.8:1** (AA)   |
| `--sn-accent`         | Play CTA, scrubber thumb, active track | `#e07a3c`              | **6.8:1** (AA)   | `#b85318`               | **5.1:1** (AA)   |

---

## 3. Hand-Built Component Primitives (`packages/web/src/design-system/components.tsx`)

1. **`Button`**: `primary`, `secondary`, `ghost`, and `danger` variants; enforces `min-height: 44px` (`--sn-touch-min`) and `:focus-visible` ring.
2. **`IconButton`**: Enforces `44px × 44px` minimum hit target, mandatory `label` (`aria-label`), and `aria-pressed` state.
3. **`Input`**: Accessible `<label>` binding via `useId()`, optional right action slot, and `role="alert"` error message binding.
4. **`Slider`**: Seek and volume range input with `44px` touch hit area, keyboard arrow/Home/End support, `aria-valuetext` spoken progress, and tabular-numeral leading/trailing labels.
5. **`Tabs`**: Segmented `role="tablist"` / `role="tab"` control with `ArrowLeft`, `ArrowRight`, `Home`, and `End` keyboard navigation.
6. **`Cover`**: Aspect-locked `1:1` album sleeve (`sm`, `md`, `lg`, `xl`) with deterministic SVG vinyl/sleeve fallback and ambient tint support (`amber`, `cobalt`, `emerald`, `rose`, `slate`).
7. **`List` & `TrackRow`**: Media list row with `tabular-nums` track number, cover thumbnail, unboxed metadata, favorite toggle, and queue action.
8. **`Sheet`**: Bottom modal dialog (`role="dialog"`, `aria-modal="true"`) with Escape key dismissal, backdrop click, safe-area bottom inset, and ambient album-art gradient.
9. **`ToastProvider` & `useToast`**: Non-intrusive `aria-live="polite"` notifications with explicit dismiss button.
10. **`Skeleton`**: Calm luminance shimmer placeholders (`row`, `cover`, `title`, `line`) that respect `prefers-reduced-motion: reduce`.

## 4. Brand Tokens

The brand colour lives only in `packages/web/src/index.css` (`@theme`): `brand`, `brand-hover`, `brand-light`, `brand-strong`, `brand-soft`, `brand-border`. Components use Tailwind utilities such as `bg-brand/20`, `text-brand-light` or `from-brand to-brand-strong`; hard-coded hex values for the brand colour are not allowed in views. The only exception is the artwork tint palette in `Cover`, which is derived from album metadata.

## 5. State Components

| Component    | Purpose                                           | ARIA          |
| ------------ | ------------------------------------------------- | ------------- |
| `Skeleton`   | Calm loading placeholder (German labels)          | `aria-busy`   |
| `EmptyState` | Zero-data panel with optional action              | `role=status` |
| `ErrorState` | Failure panel with message and "Erneut versuchen" | `role=alert`  |

Views should use these instead of ad-hoc `<p>` blocks so that loading, empty and error states look and sound the same everywhere.

## 6. Accessibility Baseline

- A global `:focus-visible` outline covers every `button`, `a`, `select`, `summary`, checkbox, `role="tab"` and `role="button"`.
- On coarse pointers (phones, tablets) buttons, tabs and selects have a minimum height of 40 px.
- All animations respect `prefers-reduced-motion: reduce`.
- UI copy is German throughout; `data-testid` attributes stay stable.
