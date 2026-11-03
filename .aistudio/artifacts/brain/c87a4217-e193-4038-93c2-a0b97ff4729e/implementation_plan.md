# Prompt 16 — Shared Listening Sessions (Jam)

Deliver real-time shared listening sessions (**Jam**) where a host creates a session, invited users join and hear the same track in sync with server-authoritative playback position and automatic client drift correction, hosts control transport/queue while listeners suggest tracks, and sessions enforce per-session authorization, host succession, reconnection sync, and clean teardown.

## User Review & Critical Decisions

> [!IMPORTANT]
> Review the architectural decisions below before implementation begins:
> - **Zero-Dependency Real-Time Transport (SSE + REST & Node HTTP)**: In compliance with `AGENTS.md` Rule 3 (Dependency Governance), real-time session broadcasts use **Server-Sent Events (`GET /api/v1/jams/:id/events`)** paired with authenticated **REST mutation endpoints (`POST /api/v1/jams/:id/...`)** on the same Fastify port (`3000`). No third-party WebSocket packages are needed.
> - **Server-Authoritative Playback Clock**: The server never trusts client clocks. It stores `(isPlaying, basePositionMs, anchorServerTimeMs, playbackRate, revision)` and computes the exact `currentPositionMs` at emission time (`serverTimeMs`). Clients run a deterministic drift-correction loop (hard seek when drift `> 1200 ms`, soft convergence when `250–1200 ms`, no-op below `250 ms` to prevent audio jitter).
> - **Per-Session Authorization & Roles**: Sessions are isolated and protected by explicit user invitations (`invitedUserIds`) and a cryptographic `inviteCode`. Only session members can subscribe to events or view session state; only the `host` can control playback/queue or approve suggestions; `listener` members can suggest tracks.
> - **Host Change, Reconnect & Clean Teardown**: Hosts can transfer ownership explicitly; if the host leaves while listeners remain, ownership automatically promotes the earliest-joined participant. All open event streams and heartbeat timers are torn down on session close and Fastify `onClose`.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Create & Invite**: Any authenticated user can create a **Jam Session**, invite specific users by username, or share an 8-character cryptographic **Invite Code**.
  2. **Synchronized Playback & Drift Correction**: Joined listeners automatically load the active Jam track and queue in their player, syncing play/pause state and track position against the server-authoritative clock with periodic heartbeat syncs (`jam:sync`).
  3. **Role-Based Collaboration**: The **Host** controls play, pause, seek, skip, and queue ordering. **Listeners** can browse the catalog and submit **Track Suggestions** with an optional note, which the Host can accept (enqueueing into the shared queue) or dismiss in real time.
  4. **Resilience & Lifecycle**: Supports seamless SSE reconnection with immediate state snapshot reconciliation (`jam:init`), explicit or automatic host handoff, and leak-free teardown.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Jam Lobby & Session Creation (`Jam` Navigation Tab)**:
     - Create a new Jam session (with a custom room name and initial queue from the current player or library tracks), join an existing Jam via Invite Code, or rejoin an active session you were invited to.
  2. **Live Jam Studio View**:
     - **Authoritative Now Playing Header**: Shows the live track, host badge, sync status indicator (`In Sync · Δ 18ms`), invite code copy badge, and direct user invite input.
     - **Host Transport & Shared Queue**: Host sees active transport controls (`Play/Pause`, `Seek`, `Next/Prev`, `Remove from Queue`). Listeners see a live-synced progress bar with a `Synced to Host` indicator and a `Resync Now` button.
     - **Listener Track Suggestions Panel**: Listeners pick any library track (with an optional short note) and click **Suggest Track**. Suggestions appear live for all participants; the Host gets **Accept & Queue** / **Play Next** / **Decline** buttons.
     - **Participants & Host Handoff**: Displays online/reconnecting status for every member; the Host can click **Make Host** next to any listener to transfer control, or **Leave / End Jam**.

---

## 3. Technical Architecture & Data Strategy

### Architecture & Data Flow Diagram

```
┌────────────────────────────────────────────────────────────────────────────┐
│                            @sonora/web (PWA)                               │
│  ┌─────────────────────────┐  ┌──────────────────────┐  ┌───────────────┐  │
│  │ JamView (Lobby, Shared  │  │ EventSource Client   │  │ PlayerContext │  │
│  │ Queue, Suggestions,     │◄─┤ GET /jams/:id/events ├─►│ Drift Correct │  │
│  │ Participant Roster)     │  │ (Auto-Reconnect)     │  │ (<audio> sync)│  │
│  └────────────┬────────────┘  └──────────▲───────────┘  └───────────────┘  │
└───────────────┼──────────────────────────┼─────────────────────────────────┘
                │ POST /jams/:id/control   │ SSE: jam:init, jam:state,
                │ POST /jams/:id/suggest   │      jam:sync, jam:participants,
                ▼                          │      jam:suggestions, jam:closed
┌──────────────────────────────────────────┴─────────────────────────────────┐
│                         @sonora/server (Fastify)                           │
│  ┌─────────────────────────┐  ┌──────────────────────┐  ┌───────────────┐  │
│  │ JamSessionManager       │  │ Authoritative Clock  │  │ Per-Session   │  │
│  │ (SSE Subscriber Registry│  │ pos = base +         │  │ Auth Guard &  │  │
│  │  & Clean Teardown)      │  │ (now - anchor) * rate│  │ Role Checks   │  │
│  └────────────┬────────────┘  └──────────┬───────────┘  └───────┬───────┘  │
└───────────────┼──────────────────────────┼──────────────────────┼──────────┘
                │                          │                      │
                ▼                          ▼                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   @sonora/db (SQLite Migration 006)                        │
│  [jam_sessions]         [jam_participants]         [jam_suggestions]       │
└────────────────────────────────────────────────────────────────────────────┘
```

### Pure Clock & Drift Functions (`packages/core` / `packages/server/src/jam.ts`)

- `computeAuthoritativePositionMs(state, nowMs)`:
  - When `isPlaying === false` or `!currentTrackId`, returns `state.basePositionMs`.
  - When `isPlaying === true`, computes `state.basePositionMs + Math.max(0, nowMs - state.anchorServerTimeMs) * state.playbackRate`, clamped to `[0, trackDurationMs]` when known.
- `calculateDriftCorrection(localPositionMs, serverPositionMs, elapsedSinceReceiptMs, isPlaying, playbackRate)`:
  - Computes `expectedPositionMs = isPlaying ? serverPositionMs + elapsedSinceReceiptMs * playbackRate : serverPositionMs`.
  - Computes `driftMs = localPositionMs - expectedPositionMs` and `absDriftMs = Math.abs(driftMs)`.
  - Returns `{ action: 'none' | 'soft_seek' | 'hard_seek', targetPositionMs, driftMs }` with thresholds:
    - `absDriftMs < 250`: `'none'` (prevent micro-stutters)
    - `250 <= absDriftMs <= 1200`: `'soft_seek'`
    - `absDriftMs > 1200`: `'hard_seek'`

### Data Model & Migration (`packages/db/migrations/006_jam_sessions.sql`)

1. **`jam_sessions`**:
   - `id TEXT PRIMARY KEY`
   - `name TEXT NOT NULL`
   - `host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `invite_code TEXT NOT NULL UNIQUE`
   - `status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed'))`
   - `current_track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL`
   - `queue_track_ids_json TEXT NOT NULL DEFAULT '[]'`
   - `current_index INTEGER NOT NULL DEFAULT 0`
   - `is_playing INTEGER NOT NULL DEFAULT 0 CHECK (is_playing IN (0, 1))`
   - `base_position_ms INTEGER NOT NULL DEFAULT 0`
   - `anchor_server_time_ms INTEGER NOT NULL DEFAULT 0`
   - `playback_rate REAL NOT NULL DEFAULT 1.0`
   - `revision INTEGER NOT NULL DEFAULT 1`
   - `invited_user_ids_json TEXT NOT NULL DEFAULT '[]'`
   - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
2. **`jam_participants`**:
   - `session_id TEXT NOT NULL REFERENCES jam_sessions(id) ON DELETE CASCADE`
   - `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `role TEXT NOT NULL CHECK (role IN ('host', 'listener'))`
   - `joined_at TEXT NOT NULL`
   - `last_seen_at TEXT NOT NULL`
   - `PRIMARY KEY (session_id, user_id)`
3. **`jam_suggestions`**:
   - `id TEXT PRIMARY KEY`
   - `session_id TEXT NOT NULL REFERENCES jam_sessions(id) ON DELETE CASCADE`
   - `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
   - `track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE`
   - `note TEXT`
   - `status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected'))`
   - `created_at TEXT NOT NULL`, `resolved_at TEXT`

### REST & SSE Endpoints (`packages/server/src/api-v1.ts` & `packages/server/src/jam.ts`)

- `GET /api/v1/jams` — List active Jam sessions where the authenticated user is a participant or explicitly invited.
- `POST /api/v1/jams` — Create a new Jam session (`{ name, initialTrackIds?, currentTrackId? }`).
- `GET /api/v1/jams/:id` — Get full authoritative Jam session state (requires session membership or invitation).
- `POST /api/v1/jams/:id/invite` — Host invites a user by `username` or `userId`.
- `POST /api/v1/jams/:id/join` — Join by session ID (requires user to be in `invitedUserIds` or provide valid `inviteCode`).
- `POST /api/v1/jams/join` — Join by `inviteCode` (`{ inviteCode }`).
- `POST /api/v1/jams/:id/leave` — Leave session (triggers automatic host succession if host leaves and listeners remain, or closes session if empty).
- `POST /api/v1/jams/:id/host` — Host transfers host role to another participant (`{ newHostUserId }`).
- `POST /api/v1/jams/:id/control` — Host-only playback/queue mutation (`play`, `pause`, `seek`, `next`, `previous`, `set_queue`, `append_queue`, `remove_queue_item`, `select_queue_index`).
- `POST /api/v1/jams/:id/suggestions` — Member suggests a track (`{ trackId, note? }`).
- `POST /api/v1/jams/:id/suggestions/:suggestionId/resolve` — Host approves (`accept`, optionally `playNext: true`) or rejects (`reject`) a suggestion.
- `DELETE /api/v1/jams/:id` — Host closes and tears down the session.
- `GET /api/v1/jams/:id/events` — Authenticated SSE stream emitting `jam:init`, `jam:state`, `jam:sync`, `jam:participants`, `jam:suggestions`, `jam:host_changed`, and `jam:closed`.

---

## 4. Verification & Test Plan

- **Unit & Integration Tests (`packages/server/src/__tests__/jam.test.ts`)**:
  1. **Pure Clock & Drift Unit Tests**: Verify `computeAuthoritativePositionMs` across play/pause/seek transitions and `calculateDriftCorrection` across `<250ms` (no-op), `250–1200ms` (soft seek), and `>1200ms` (hard seek) thresholds.
  2. **Per-Session Authorization**: Verify uninvited users receive `403 FORBIDDEN` when attempting to view, join without code, subscribe to SSE, or suggest tracks; verify invited users and users with a valid `inviteCode` can join.
  3. **Role Enforcement (Host vs. Listener)**: Verify host can play, pause, seek, and advance tracks while listeners receive `403 FORBIDDEN` on `/control`; verify listeners can suggest tracks and host can accept them into the shared queue.
  4. **Host Change & Succession**: Verify explicit host transfer (`POST /api/v1/jams/:id/host`) swaps roles and permissions; verify that when the host leaves (`POST /api/v1/jams/:id/leave`), the next participant automatically becomes `host`.
  5. **Real-Time SSE Stream, Reconnect & Clean Teardown**: Connect a real HTTP client to `GET /api/v1/jams/:id/events`, verify initial `jam:init` snapshot, trigger host `play`/`seek` and verify real-time `jam:state` broadcast with advancing server-authoritative position, disconnect and reconnect to verify state reconciliation, and close the session to verify `jam:closed` and stream termination.
- **Quality Gates**: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, plus headless Chromium verification via `playwright-cli`.
