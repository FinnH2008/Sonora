# Prompt 15 — Synchronized Lyrics (LRC), ListenBrainz Scrobbling & Listening Statistics

Deliver end-to-end synchronized lyrics (`LRC`) resolution with SQLite caching, per-user ListenBrainz scrobbling with a persistent retry queue, and a comprehensive Listening Statistics & Year in Review dashboard computed from `play_history`.

## User Review & Critical Decisions

> [!IMPORTANT]
> Review the architectural decisions below before implementation begins:
> - **3-Tier Lyrics Resolution & Caching**: Lyrics resolve in strict priority order: **(1) Embedded tags** (`USLT`/`SYLT`/`LYRICS` in audio metadata) → **(2) Sidecar `.lrc` / `.txt` files** next to the audio file (protected by `resolveSafeMediaPath`) → **(3) LRCLIB API** (`https://lrclib.net/api/get`, opt-in via config/settings, rate-limited, with a polite `User-Agent`). Results (including negative lookups with TTL) are cached in SQLite (`track_lyrics_cache`) so external APIs are never spammed.
> - **Per-User ListenBrainz Queue & Rate Limits**: Each user can configure their own ListenBrainz User Token. Completed plays (and OpenSubsonic `/rest/scrobble` submissions) enqueue a durable row in `scrobble_queue`, while track start events send a non-queued `playing_now` notification. The background worker respects `X-RateLimit-Reset-In` headers and applies exponential backoff on `429`/`5xx`/network errors.
> - **Parameterized SQL Listening Stats & Year in Review**: Computed directly from `play_history` per user with time-range filters (`7d`, `30d`, `90d`, `365d`, `all`) and a selectable `year` for the **Year in Review** showcase.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Synchronized Lyrics (`LRC`)**: Parses timestamped `[mm:ss.xx]` LRC lines and plain lyrics from embedded tags, sidecar `.lrc`/`.txt` files, or LRCLIB, caching them in SQLite and highlighting the active line in real time during playback with click-to-seek.
  2. **ListenBrainz Scrobbling**: Allows each user to link their ListenBrainz account token, automatically submitting `playing_now` updates and persistent, retry-queued `single` listen payloads when tracks are played.
  3. **Listening Statistics & Year in Review**: Computes personal listening analytics from `play_history`—including total time listened, top artists, top tracks, top genres, 24-hour listening distribution, monthly activity, and a **Year in Review** summary card.
- **Target Audience / Persona**: Self-hosted music enthusiasts who want karaoke-style synchronized lyrics in the PWA and Subsonic clients, resilient open-source scrobbling to ListenBrainz that survives offline periods, and private, local listening analytics.
- **Key Value**: Full parity with modern streaming platforms (live-synced lyrics, scrobbling, and annual/all-time stats) while keeping all data self-hosted, rate-limit polite, and privacy-respecting.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Live Synchronized Lyrics in Player**:
     - Clicking the **Lyrics** button in the persistent bottom player bar opens an expandable **Synchronized Lyrics Drawer** above the transport bar.
     - Displays the lyrics source badge (`Embedded Tag`, `Sidecar .LRC`, or `LRCLIB Cached`), sync badge (`Synchronized LRC` vs. `Plain Text`), and auto-scrolls the currently active line into focus as `currentTime` advances. Clicking any timestamped line seeks the player to that exact timestamp.
  2. **Listening Statistics & Year in Review (`History & Stats` Tab)**:
     - Users switch between **Listening Stats & Year in Review**, **Recent Play History**, and **ListenBrainz Scrobbling**.
     - **Stats View**: Includes range selectors (`Last 7 Days`, `Last 30 Days`, `Last 90 Days`, `Last 365 Days`, `All Time`) and a **Year in Review** banner (highlighting Top Artist, Top Track, Total Minutes Listened, Active Days, Peak Hour, and Top Genre for the chosen year), followed by ranked Top Artists, Top Tracks, Genre Breakdown, and Hour-of-Day activity bars.
  3. **Per-User ListenBrainz Scrobbling Configuration & Queue**:
     - Users toggle ListenBrainz scrobbling on/off, enter their personal ListenBrainz User Token, inspect pending/sent/failed scrobbles in their queue, and trigger a manual **Flush Retry Queue Now** action.
- **Visual Identity & Theme**:
  - Matches Sonora's studio dark/light theme (`#0A0B0E` obsidian surface, `#E5A93C` warm amber accents, tabular monospace counters for timestamps, play counts, and durations).

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: SQLite-Backed Lyrics Cache (`track_lyrics_cache`)**
  - *Chosen Approach*: Store resolved lyrics (`source`, `is_synced`, `raw_text`, `lines_json`, `fetched_at`) keyed by `track_id` in SQLite. Embedded and sidecar lyrics are checked first; LRCLIB is only queried on a cache miss when `LRCLIB_ENABLED` / `lyrics.lrclib_enabled` is active.
  - *Why*: Guarantees sub-millisecond lyrics loading on repeat plays, works offline once cached, and strictly respects LRCLIB's community infrastructure with a polite `User-Agent: Sonora/1.0.0 (+https://github.com/sonora/sonora)` and minimum 1req/sec pacing.
- **Decision 2: Durable SQLite Scrobble Queue (`scrobble_queue`) with Exponential Backoff**
  - *Chosen Approach*: Store outbound ListenBrainz `single` listens in SQLite with `attempt_count`, `next_attempt_at`, and `last_error`.
  - *Why*: If the user's home server loses internet connectivity or ListenBrainz returns `429 Too Many Requests` / `503`, scrobbles are never lost and are retried with exponential backoff (`baseDelay * 2^attempt`) respecting `X-RateLimit-Reset-In`.
- **Decision 3: Direct SQLite Aggregation for Listening Stats**
  - *Chosen Approach*: Compute top tracks, top artists, total listen time (`COALESCE(NULLIF(position_ms, 0), tracks.duration_ms)`), genre shares, and Year in Review directly from `play_history` using indexed parameterized queries.
  - *Why*: Eliminates stale summary tables and reflects newly recorded plays immediately.

---

## 4. Technical Architecture & Data Strategy

### Architecture & Data Flow Diagram

```
┌────────────────────────────────────────────────────────────────────────────┐
│                            @sonora/web (PWA)                               │
│  ┌─────────────────────────┐  ┌──────────────────────┐  ┌───────────────┐  │
│  │ Player Bar Lyrics Sheet │  │ Listening Stats &    │  │ ListenBrainz  │  │
│  │ (Auto-scroll + Seek)    │  │ Year in Review View  │  │ Settings/Queue│  │
│  └────────────┬────────────┘  └──────────┬───────────┘  └───────┬───────┘  │
└───────────────┼──────────────────────────┼──────────────────────┼──────────┘
                │ GET /tracks/:id/lyrics   │ GET /api/v1/stats    │ GET/PUT /scrobbling
                ▼                          ▼                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                         @sonora/server (Fastify)                           │
│  ┌─────────────────────────┐  ┌──────────────────────┐  ┌───────────────┐  │
│  │ Lyrics Resolver Service │  │ Stats Query Handler  │  │ ListenBrainz  │  │
│  │ 1. Embedded raw_tags    │  │ Parameterized SQLite │  │ Scrobbler &   │  │
│  │ 2. Sidecar .lrc/.txt    │  │ Aggregations over    │  │ Retry Worker  │  │
│  │ 3. LRCLIB + User-Agent  │  │ play_history         │  │ (Rate-Limited)│  │
│  └────────────┬────────────┘  └──────────┬───────────┘  └───────┬───────┘  │
└───────────────┼──────────────────────────┼──────────────────────┼──────────┘
                │                          │                      │
                ▼                          ▼                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   @sonora/db (SQLite Migration 005)                        │
│  [track_lyrics_cache]          [play_history]        [user_scrobble_config]│
│                                                      [scrobble_queue]      │
└────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & Migration (`005_lyrics_scrobbling_stats.sql`)

1. **`track_lyrics_cache`**:
   - `track_id TEXT PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE`
   - `source TEXT NOT NULL CHECK (source IN ('embedded', 'sidecar', 'lrclib', 'none'))`
   - `is_synced INTEGER NOT NULL DEFAULT 0 CHECK (is_synced IN (0, 1))`
   - `raw_lyrics TEXT`
   - `synced_lines_json TEXT NOT NULL DEFAULT '[]'`
   - ` instrumental INTEGER NOT NULL DEFAULT 0 CHECK (instrumental IN (0, 1))`
   - `fetched_at TEXT NOT NULL`
2. **`user_scrobble_settings`**:
   - `user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE`
   - `listenbrainz_enabled INTEGER NOT NULL DEFAULT 0 CHECK (listenbrainz_enabled IN (0, 1))`
   - `listenbrainz_token TEXT`
   - `listenbrainz_base_url TEXT NOT NULL DEFAULT 'https://api.listenbrainz.org'`
   - `last_scrobbled_at TEXT`
   - `last_error TEXT`
   - `updated_at TEXT NOT NULL`
3. **`scrobble_queue`**:
   - `id TEXT PRIMARY KEY`
   - `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE`
   - `listened_at_sec INTEGER NOT NULL`
   - `payload_json TEXT NOT NULL`
   - `status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed'))`
   - `attempt_count INTEGER NOT NULL DEFAULT 0`
   - `next_attempt_at TEXT NOT NULL`
   - `last_error TEXT`
   - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`

### Verification & Test Plan

- **Unit & Integration Tests (`packages/server/src/__tests__/lyrics-scrobbling-stats.test.ts`)**:
  - Test LRC parsing (`[mm:ss.xx]`, `[offset:+/-ms]`, multi-timestamp lines, plain fallback).
  - Test 3-tier lyrics resolution: (1) embedded `USLT`/`LYRICS` tag in synthetic WAV fixture, (2) sidecar `.lrc` file in media root, (3) mocked LRCLIB HTTP server verifying `User-Agent` header and SQLite caching (second request hits cache without calling LRCLIB).
  - Test ListenBrainz scrobbling with a mocked ListenBrainz HTTP server: verify `playing_now` notification, `single` scrobble queuing on `POST /api/v1/history`, retry backoff when the mock server returns `503` or `429` with `X-RateLimit-Reset-In`, and transition to `sent` on retry flush.
  - Test `GET /api/v1/stats` and Year in Review calculations across multiple recorded plays, verifying top artists, top tracks, total listen time, and multi-user isolation.
- **Quality Gates**: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, plus headless Chromium verification via `playwright-cli`.
