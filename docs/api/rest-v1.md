# Native REST API v1 (`/api/v1`) & OpenAPI 3.1

## 1. Overview

Sonora exposes its primary JSON REST API under `/api/v1`. Every endpoint (except `GET /api/v1/openapi.json`) requires authentication via either:

- `sonora_session` (`HttpOnly`, `SameSite=Lax` cookie),
- `Authorization: Bearer <api_key>`, or
- `X-API-Key: <api_key>` (plus `?apiKey=<api_key>` on media stream and cover art routes).

## 2. OpenAPI 3.1 Specification & Snapshot Check

- Live endpoint: `GET /api/v1/openapi.json`
- Committed snapshot: `docs/api/openapi.v1.json`
- CI verification: `packages/server/src/__tests__/api-v1.test.ts` compares the live `GET /api/v1/openapi.json` response against `docs/api/openapi.v1.json` to prevent undocumented API drift.

## 3. Cursor Pagination

Collection endpoints (`GET /api/v1/artists`, `GET /api/v1/albums`, `GET /api/v1/tracks`) use deterministic cursor-based pagination over SQL queries:

- Query parameters:
  - `limit`: `1..200` (default `50`)
  - `cursor`: Opaque base64url token encoding `{ sortKey, id }` (or SQL offset cursor) of the last item from the previous page.
  - Common filters & sorting: `libraryId`, `q`, `sortBy` (`default`, `alphabetical`, `recent`, `year`, `most_played`, `quality`).
- Response shape:
  ```json
  {
    "items": [...],
    "nextCursor": "eyJzb3J0S2V5Ijoi..."
  }
  ```
  When `nextCursor` is `null`, the client has reached the end of the collection.

## 4. Endpoints Summary

### Library Catalog, Folders & Search

- `GET /api/v1/libraries`: Lists enabled audio libraries with public track and album counts (`LibraryPublicSummary`).
- `GET /api/v1/folders?libraryId=&path=`: Browses relative directory hierarchies and active tracks for an enabled library (`FolderBrowseResponse`).
- `GET /api/v1/artists`: Paginated list of artists (supports `?libraryId=`, `?q=`, `?sortBy=`).
- `GET /api/v1/artists/:id`: Artist metadata, albums, and tracks.
- `GET /api/v1/albums`: Paginated list of albums (optional `?artistId=`, `?genreId=`, `?libraryId=`, `?q=`, `?year=`, `?isCompilation=`, `?sortBy=` filters).
- `GET /api/v1/albums/:id`: Album metadata, ordered album-artist credits, and tracks ordered by disc and track number.
- `GET /api/v1/tracks`: Paginated list of active tracks (optional `?albumId=`, `?artistId=`, `?genreId=`, `?libraryId=`, `?q=`, `?sortBy=` filters).
- `GET /api/v1/tracks/:id`: Track metadata, ordered artist credits (`main`, `featured`, `composer`, `remixer`), and genres.
- `GET /api/v1/tracks/:id/features`: Extracted audio features (`bpm`, `musicalKey`, `musicalScale`, `keyStrength`, `loudnessLufs`, `dynamicRangeDb`, `danceability`, `energy`, `valence`, `acousticness`, `spectralCentroidHz`) and 24-dimensional unit `L2` embedding vector.
- `GET /api/v1/tracks/:id/lyrics?refresh=true|false`: Resolves synchronized (`LRC`) or plain lyrics in priority order: (1) embedded audio tags (`USLT`/`SYLT`/`LYRICS`/`TXXX:LYRICS`), (2) sidecar `.lrc`, `.txt`, or `.info.json` files inside the library root with `fs.realpathSync` containment checks, and (3) external LRCLIB (`GET /api/get`) using a polite `User-Agent` and SQLite cache (`track_lyrics_cache`).
- `GET /api/v1/tracks/:id/similar?limit=<1..50>`: Nearest-neighbor tracks ranked by cosine similarity on the 24-D audio embeddings with human-readable `matchReasons`.
- `GET /api/v1/tracks/:id/radio?limit=<1..100>`: Generates a Track Radio queue starting with the seed track followed by artist-diversified nearest-neighbor tracks.
- `GET /api/v1/albums/:id/radio?limit=<1..100>`: Generates an Album Radio queue from the album's 24-D centroid embedding with artist diversity interleaving.
- `POST /api/v1/mix/build`: Builds a custom multi-artist / multi-album mix (`artistIds`, `albumIds`, `discoveryRatio`, `orderMode`, `limit`).
- `GET /api/v1/genres`: Genres with active track and album counts (`id`, `name`, `trackCount`, `albumCount`).
- `GET /api/v1/search?q=<query>&limit=<1..100>&libraryId=`: Full-text search across tracks (SQLite FTS5 `tracks_fts`), albums, and artists, optionally scoped to a single library.

### Multi-User Playlists & Rule-Based Smart Playlists

- `GET /api/v1/playlists`: Lists playlists owned by the authenticated user plus public playlists (`isPublic: true`).
- `POST /api/v1/playlists`: Creates a new playlist owned by the authenticated user.
- `GET /api/v1/playlists/:id`: Returns playlist metadata and ordered track entries (accessible to owner or when `isPublic: true`).
- `PATCH /api/v1/playlists/:id`: Updates `name`, `description`, or `isPublic` (owner only).
- `DELETE /api/v1/playlists/:id`: Deletes a playlist (owner only).
- `POST /api/v1/playlists/:id/tracks`: Appends a track to the end of the playlist (owner only).
- `PUT /api/v1/playlists/:id/tracks/order`: Atomically reorders all playlist track entry IDs in a single SQLite transaction (owner only).
- `DELETE /api/v1/playlists/:id/tracks/:entryId`: Removes a playlist entry and re-normalizes positions `0..N-1` (owner only).
- `GET /api/v1/smart-playlists`: Lists rule-based smart playlists owned by the user or marked public.
- `POST /api/v1/smart-playlists`: Creates a rule-based smart playlist (`rules` validated by `SmartPlaylistRulesSchema`) and returns the evaluated tracks.
- `POST /api/v1/smart-playlists/preview`: Evaluates a `SmartPlaylistRules` JSON payload safely in parameterized SQL without saving.
- `GET /api/v1/smart-playlists/:id`, `PATCH /api/v1/smart-playlists/:id`, & `DELETE /api/v1/smart-playlists/:id`: Inspect, update, or delete a smart playlist.
- `GET /api/v1/ai-playlists/status`: Returns `{ enabled, provider: 'openai_compatible', model }` indicating whether optional local LLM playlist generation is enabled.
- `POST /api/v1/ai-playlists/generate`: Translates `{ prompt, limit, saveAs, isPublic }` via the configured local OpenAI-compatible endpoint (e.g., Ollama) into a Zod-validated `SmartPlaylistRules` AST (`smart_rules`) or structured `AiRankedLibraryQuery` (`ranked_query`), evaluates it safely in parameterized SQL over the requesting user's library context (never exposing raw file paths, `rawTags`, or other users' data), and optionally saves the result as a Smart Playlist or Standard Playlist.

### Per-User Favorites, Track Ratings, Resume Playback, Scrobbling & Listening Stats

- `GET /api/v1/favorites`: Returns starred `favorites` along with hydrated `tracks`, `albums`, and `artists`.
- `POST /api/v1/favorites`: Stars `{ entityType: 'track' | 'album' | 'artist', entityId }`.
- `DELETE /api/v1/favorites/:entityType/:entityId`: Unstars an entity.
- `GET /api/v1/ratings`: Lists all 1–5 star track ratings (`UserTrackRating[]`) for the authenticated user.
- `PUT /api/v1/tracks/:id/rating`: Sets (`{ rating: 1..5 }`) or clears (`{ rating: null }`) the authenticated user's star rating on a track.
- `GET /api/v1/history?limit=<1..200>`: Lists recent play history items for the current user.
- `POST /api/v1/history`: Records a playback/scrobble event (`{ trackId, completed, positionMs, clientName }`) and enqueues a ListenBrainz `single` scrobble when enabled for the user.
- `GET /api/v1/history/continue?limit=<1..100>`: Lists active/unfinished track resume points (`ContinueListeningItem[]`) ordered by recency.
- `POST /api/v1/history/progress`: Persists per-track playback position (`{ trackId, positionMs, durationMs }`) for cross-device resume (`Continue Listening`).
- `GET /api/v1/player/state` & `PUT /api/v1/player/state`: Reads or updates the authenticated user's persisted active play queue (`currentTrackId`, `positionMs`, `queueTrackIds`, `clientName`) synced with OpenSubsonic `getPlayQueue`/`savePlayQueue`.
- `GET /api/v1/stats?range=7d|30d|90d|365d|all&year=YYYY`: Computes per-user listening statistics from `play_history` (`range`, `overview` [`totalPlays`, `completedPlays`, `totalListenMs`, `uniqueTracks`, `uniqueArtists`, `uniqueAlbums`, `activeDays`], `topTracks`, `topArtists`, `topGenres`, `activityByMonth`, `hourOfDayDistribution`, and `yearInReview`).
- `GET /api/v1/scrobbling/status`: Returns the authenticated user's ListenBrainz configuration (`settings`: `{ userId, listenbrainzEnabled, hasToken, listenbrainzBaseUrl, lastScrobbledAt, lastError, updatedAt }`), `counts` (`pending`, `sent`, `failed`), and `recentQueue`.
- `PUT /api/v1/scrobbling/settings`: Updates per-user ListenBrainz settings (`{ listenbrainzEnabled, listenbrainzToken, listenbrainzBaseUrl }`).
- `POST /api/v1/scrobbling/playing-now`: Sends a non-queued `playing_now` notification to ListenBrainz (`POST /1/submit-listens`) if enabled for the user.
- `POST /api/v1/scrobbling/flush`: Immediately processes due `pending` ListenBrainz scrobbles in `scrobble_queue` with exponential backoff and `X-RateLimit-Reset-In` respect.

### Shared Listening Sessions (`Jam` & QR Party Mode)

- `GET /api/v1/jams`: Lists active Jam sessions where the authenticated user is a joined participant or explicitly invited.
- `POST /api/v1/jams`: Creates a new Jam session (`{ name, initialTrackIds? (max MAX_JAM_QUEUE_ITEMS = 2000), currentTrackId?, invitedUserIds?, isPlaying?, positionMs? }`) with the creator as `host` and an 8-character cryptographic `inviteCode`.
- `POST /api/v1/jams/join`: Joins an active Jam session using its `inviteCode`.
- `GET /api/v1/jams/:id`: Returns full authoritative Jam session state (`currentPositionMs` computed from `(isPlaying, basePositionMs, anchorServerTimeMs, playbackRate)` at `serverTimeMs`), participant roster, and track suggestions. Requires session membership or invitation.
- `POST /api/v1/jams/:id/invite`: Host invites a server user by `userId` or `username`.
- `POST /api/v1/jams/:id/join`: Joins a Jam session as an invited user or by presenting the session's `inviteCode`.
- `POST /api/v1/jams/:id/leave`: Leaves a Jam session. If the `host` leaves while listeners remain, the earliest-joined participant is automatically promoted to `host`; if no participants remain, the session is closed and torn down.
- `POST /api/v1/jams/:id/host`: Host transfers host control (`{ newHostUserId }`) to another active participant.
- `POST /api/v1/jams/:id/control`: Host-only playback and shared queue mutations (`play`, `pause`, `seek`, `next`, `previous`, `select_queue_index`, `set_queue` [max `MAX_JAM_QUEUE_ITEMS = 2000`], `append_queue`, `play_next_queue`, `move_queue_item`, `remove_queue_index`).
- `PUT /api/v1/jams/:id/party-permissions`: Host/Admin live configuration of QR Party Mode permissions (`guestAccessEnabled`, `queueMode: 'direct' | 'approval'`, `maxTracksPerGuest`, `cooldownSeconds`, `allowGuestPlayPause`, `allowGuestSkip`, `allowGuestRemoveTrack`, `sessionTimeoutMinutes`).
- `POST /api/v1/jams/:id/party-guests/:guestId/manage`: Host/Admin management of connected QR party guests (`action: 'reset_quota' | 'toggle_block' | 'remove'`).
- `POST /api/v1/party/:inviteCode/join`: Public QR-code guest onboarding (`{ nickname, guestId? }`) returning live `PartyGuestStateResponse`.
- `GET /api/v1/party/:inviteCode/state`: Public QR-code guest state endpoint (`?guestId=&q=`) returning live Now Playing state, shared queue, remaining song quota, active cooldown seconds, and searchable catalog tracks.
- `POST /api/v1/party/:inviteCode/action`: Public QR-code guest queue & transport actions (`add_track`, `play`, `pause`, `next`, `remove_queue_index`) enforcing `maxTracksPerGuest`, `cooldownSeconds`, `sessionTimeoutMinutes`, and guest transport flags.
- `GET /api/v1/party/:inviteCode/cover/:id?size=128|256|512|original`: Public guest-scoped cover art endpoint verifying an active party session with `guestAccessEnabled === true`, per-IP rate limits, active enabled track/album lookup, and `fs.realpathSync` containment inside `COVER_CACHE_DIR`.
- `POST /api/v1/jams/:id/suggestions`: Session members suggest a catalog track (`{ trackId, note? }`) to the host.
- `POST /api/v1/jams/:id/suggestions/:suggestionId/resolve`: Host accepts (`decision: 'accept'`, optionally `playNext: true`) or rejects (`decision: 'reject'`) a track suggestion.
- `DELETE /api/v1/jams/:id`: Host closes the session, broadcasting `jam:closed` and terminating all open SSE connections.
- `GET /api/v1/jams/:id/events`: Authenticated `text/event-stream` (SSE) endpoint for session members. Emits `jam:init` upon connection/reconnection, `jam:state` on transport/queue changes, periodic `jam:sync` heartbeats for client drift correction (`calculateJamDriftCorrection`), `jam:participants`, `jam:suggestions`, `jam:host_changed`, and `jam:closed`.

### Per-User Web Audio Effect Presets

- `GET /api/v1/audio-presets`: Returns `{ builtInPresets, customPresets }`, containing all versioned (`version: 1`) built-in Web Audio effect preset definitions (`off`, `slowed-reverb`, `nightcore`, `lofi`, `8d-audio`, `bass-boost`, `vaporwave`, `underwater`, `telephone-radio`, `concert-hall`, `mono-karaoke`, `manual-speed-pitch`) and the authenticated user's saved custom presets.
- `POST /api/v1/audio-presets`: Validates and clamps `{ name, definition }` via `CreateCustomAudioPresetRequestSchema` and persists a per-user custom audio preset in `user_audio_presets`.
- `PATCH /api/v1/audio-presets/:id`: Renames or updates the parameter definition of a user-owned custom audio preset (owner only).
- `DELETE /api/v1/audio-presets/:id`: Deletes a user-owned custom audio preset (owner only).
- `GET /api/v1/tracks/:id/render?preset=<id>&format=mp3|opus|aac|flac|wav&bitrate=<32..320>&intensity=<0..1>&download=1`: Renders a track through the specified built-in or user-owned custom audio effect preset using `ffmpeg` into a size-limited LRU disk cache (`RENDER_CACHE_DIR`) behind a bounded job queue (`MAX_CONCURRENT_RENDERS`, `MAX_RENDER_QUEUE_SIZE`), and serves the seekable derived file with full HTTP `Range: bytes=...` (`206 Partial Content`), `X-Sonora-Render-Cache: HIT|MISS`, and optional `Content-Disposition: attachment` headers.

### Cover Art

- `GET /api/v1/cover/:id?size=128|256|512|original`: Resolves `:id` as an album ID or track ID, verifies path containment inside `COVER_CACHE_DIR` via `fs.realpathSync`, and streams the cached cover art image with `ETag` and `304 Not Modified` support.

### Admin Control (`requireAdmin`)

- `GET /api/v1/admin/fs/roots`: Discovers configured media roots (`MEDIA_ROOT`, `EXTRA_MEDIA_ROOTS`), container mount candidates (`/music`, `/media`, `/mnt` and readable subdirectories), permission status (`exists`, `readable`, `errorCode` for `EACCES`/`EPERM`), audio file counts, and already connected library IDs.
- `GET /api/v1/admin/fs/browse?root=<rootIdOrPath>&path=<subpath>`: Browses directories inside any allowed mounted root or registered library with `fs.realpathSync` containment checks and recursive audio file counts.
- `GET /api/v1/admin/libraries`, `POST /api/v1/admin/libraries`, `PATCH /api/v1/admin/libraries/:id`, & `DELETE /api/v1/admin/libraries/:id`: List, idempotently register (with optional `autoScan`), enable/disable, and delete library root directories (cleaning up associated tracks, `tracks_fts` entries, and orphaned albums/artists/genres).
- `POST /api/v1/admin/libraries/:id/scan`: Triggers an incremental (or `{ forceRescan: true }` full metadata/sidecar/cover re-read) library scan via `BackgroundScanManager` and logs `admin.scan_triggered` to `audit_log`.
- `GET /api/v1/admin/scans` & `GET /api/v1/admin/scans/:id`: Inspect scan run history, active scan progress, live Auto-Sync watcher/schedule status (`syncStatus`), and per-file scan errors.
- `GET /api/v1/admin/analysis/status`, `POST /api/v1/admin/analysis/start`, & `POST /api/v1/admin/analysis/pause`: Inspect, trigger/resume, and pause background audio feature & embedding analysis.
- `GET /api/v1/admin/settings` & `PUT /api/v1/admin/settings/:key`: Inspect and update server settings (`setup.locked` is protected from modification; sensitive keys like `ai.api_key` and keys ending in `.api_key`, `.apikey`, `.token`, `.secret`, or `.password` are redacted case-insensitively on `GET`/`PUT`; `scan.watcher_enabled` and `scan.schedule_interval_minutes` configure live `LibrarySyncService`; `ai.*` configures optional local LLM playlists).
