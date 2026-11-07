# ADR 0008: Web client performance, persistence and theming

- Status: accepted
- Date: 2026-11-07

## Context

The PWA re-rendered every `usePlayer()` consumer on each audio `timeupdate`, global key listeners were re-registered on every render, the Light theme was unreadable in components using Tailwind's `white`/`studio` palette (and did not reach the docked player or `<body>` because `data-theme` lived only on the shell wrapper), user preferences were lost on reload, the "Titel" entry only showed favorites, "Weiterspielen" used fabricated progress values, and the whole client shipped as one ~860 kB chunk.

## Decision

- **Playback clock isolation**: `PlayerContext` no longer exposes `positionSec`/`durationSec`. Components that render progress use `usePlayerTime()` (separate context); imperative readers use `getPositionSec()`.
- **Listeners**: global shortcuts (Ctrl/Cmd+K, Ctrl/Cmd+B, Escape, Space, M, ←/→) are registered once and read the latest handlers through a ref. Player keys are ignored on interactive targets (`src/shortcuts.ts`).
- **Persistence**: `src/prefs.ts` stores theme, sidebar state, volume, mute, stream format and ReplayGain in `localStorage` (`sonora.ui.prefs.v1`, `sonora.player.prefs.v1`). Values are validated and clamped on read; storage failures degrade silently to defaults. No server-side storage and no secrets are involved.
- **Theming**: the active theme is mirrored onto `<html data-theme>`. In Light mode the Tailwind variables `--color-white` and `--color-studio-*` are remapped, so existing `text-white`, `bg-white/[x]` and `text-studio-*` utilities become dark-on-light. Brand/scrim surfaces re-pin `--color-white: #fff`.
- **Library UX**: "Titel" is a library view (filter, sort, play all/shuffle, queue) with a "Favoriten" tab. "Weiterspielen" is built from `GET /api/v1/history` (deduplicated per track, real progress) and falls back to plain catalog tracks without progress.
- **Bundle**: secondary views are `React.lazy` chunks; `react`, `@tanstack/*` and `motion` are separate vendor chunks. No new dependency was added.

## Consequences

- Progress UI re-renders at most in the components that display it.
- Preferences are per browser, not per account.
- Light-mode fixes rely on the Tailwind v4 variable-based utilities; hard-coded hex colours must still use the `--sn-*` tokens.
