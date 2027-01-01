# Native REST API v1 (`/api/v1`) & OpenAPI 3.1

## 1. Overview

Sonora exposes its primary JSON REST API under `/api/v1`. Every endpoint (except `GET /api/v1/openapi.json` and public `/api/v1/party/:inviteCode/*` guest routes) requires authentication via either:

- `sonora_session` (`HttpOnly`, `SameSite=Lax` cookie),
- `X-Sonora-Session: <session_token>` header (cookie-less LAN fallback),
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

### Library Catalog, Folders, Discovery Hubs, Radios & Search

- `GET /api/v1/libraries`: Lists enabled audio libraries with public track and album counts (`PublicLibrarySummarySchema`, omitting host `rootPath` for non-admin privacy).
- `GET /api/v1/library/ingest-status`: Returns real-time 2-phase ingest and Phase-2 metadata enrichment telemetry (`running`, `scanRunning`, `discoveredCount`, `enrichedCount`, `failedCount`, `totalActiveTracks`, `currentTrackId`, `currentTrackTitle`).
- `GET /api/v1/folders?libraryId=&path=`: Browses relative directory hierarchies and active tracks for an enabled library (`FolderBrowseResponse`). Each directory carries up to three `coverIds` for `GET /api/v1/cover/:id`.
- `GET|POST /api/v1/alarms`, `PUT|PATCH|DELETE /api/v1/alarms/{id}`, `POST /api/v1/alarms/{id}/test|snooze|stop`: Music alarms of the caller. Every response is the whole list. An alarm rings in its own `timeZone` on a UPnP speaker, starts at volume 3 and reaches `volume` after `fadeMinutes`. `weekdays` runs from 1 (Monday) to 7; an empty list rings once. `ring` shows a ringing or snoozed alarm. Touching the speaker's volume or stopping it hands control back. An alarm that is more than 15 minutes late is skipped, a missing speaker is searched for 5 minutes (`lastOutcome`).
- `GET /api/v1/galaxy?libraryId=`: Star map of all analyzed tracks the caller may see. `stars` hold `x` (-1 calm to 1 wild) and `y` (similar sound close together), `regions` the centers of the largest genres. The map is deterministic and cached until tracks or features change.
- `GET /api/v1/discover/hubs?libraryId=`: Returns personalized and catalog-wide discovery hubs (`recentlyAddedAlbums`, `mostPlayedTracks`, `forgottenGems`, `moodHubs`, `decades`, `genres`, `collections`).
- `GET /api/v1/artists`: Paginated list of artists (supports `?libraryId=`, `?codec=flac|mp3|aac|vorbis|opus|wav`, `?quality=hires|lossless|lossy`, `?q=`, `?sortBy=`).
- `GET /api/v1/artists/:id`: Artist metadata (including `bio`, `imagePath`, `metadataLockedFields`), albums, and tracks.
- `GET /api/v1/artists/:id/similar?limit=<1..50>`: Finds acoustically and stylistically similar artists using 24-D embedding centroids and shared genre overlap.
- `GET /api/v1/artists/:id/radio?limit=<1..100>`: Generates an Artist Radio queue blending the seed artist's tracks with acoustically similar catalog tracks.
- `PATCH /api/v1/artists/:id/metadata`: Admin-only `:ro`-safe artist metadata overlay editor (`name`, `sortName`, `bio`, `lockedFields`) stored in SQLite and preserved across rescans.
- `GET /api/v1/albums`: Paginated list of albums (optional `?artistId=`, `?genreId=`, `?libraryId=`, `?codec=flac|mp3|aac|vorbis|opus|wav`, `?quality=hires|lossless|lossy`, `?q=`, `?year=`, `?releaseType=album|ep|single|live|compilation|soundtrack`, `?isCompilation=`, `?sortBy=` filters).
- `GET /api/v1/albums/:id`: Album metadata (including `releaseType` and `metadataLockedFields`), ordered album-artist credits, and tracks ordered by disc and track number.
- `PATCH /api/v1/albums/:id/metadata`: Admin-only `:ro`-safe album metadata overlay editor (`title`, `sortTitle`, `releaseYear`, `releaseType`, `isCompilation`, `lockedFields`) preserved across rescans.
- `GET /api/v1/codecs?libraryId=`: Lists indexed audio codecs (`flac`, `wav`, `mp3`, `aac`, `opus`, `vorbis`) with display labels, active track counts, and album counts.
- `GET /api/v1/tracks`: Paginated list of active tracks (optional `?albumId=`, `?artistId=`, `?genreId=`, `?libraryId=`, `?codec=flac|mp3|aac|vorbis|opus|wav`, `?quality=hires|lossless|lossy`, `?q=`, `?sortBy=` filters).
- `GET /api/v1/tracks/:id`: Track metadata (including `metadataStatus`, `metadataLockedFields`, and 64-bin `waveformPeaks`), ordered artist credits (`main`, `featured`, `composer`, `remixer`), and genres.
- `PATCH /api/v1/tracks/:id/metadata`: Admin-only `:ro`-safe track metadata overlay editor (`title`, `albumTitle`, `artistName`, `trackNumber`, `discNumber`, `releaseYear`, `genres`, `lockedFields`) preserved across rescans.
- `GET /api/v1/tracks/:id/features`: Extracted audio features (`bpm`, `musicalKey`, `musicalScale`, `keyStrength`, `loudnessLufs`, `dynamicRangeDb`, `danceability`, `energy`, `valence`, `acousticness`, `spectralCentroidHz`), 24-dimensional unit `L2` embedding vector, and Automix transition points `mix` (`introSec`, `outroLeadSec`, `endLeadSec`, `firstBeatSec`, `tailBeatLeadSec`; tail values count back from the file end, `null` until measured — requesting the endpoint measures missing points on demand when analysis is enabled).
- `POST /api/v1/tracks/features/batch`: Batch lookup of `TrackAudioFeatures` for up to 200 `trackIds` (`{ items: Record<string, TrackAudioFeatures | null>, years: Record<string, number> }`; `years` holds the release year of the album where known).
- `GET /api/v1/tracks/:id/lyrics?refresh=true|false`: Resolves synchronized (`LRC`) or plain lyrics in strict embedded-first priority order: (1) embedded audio tags (`USLT`/`SYLT`/`LYRICS`/`TXXX:LYRICS`, pre-cached during Phase-2 enrichment), (2) sidecar `.lrc`, `.txt`, or `.info.json` files inside the library root with `fs.realpathSync` containment checks, and (3) external LRCLIB (`GET /api/get`) using a polite `User-Agent` and SQLite cache (`track_lyrics_cache`).
- `GET /api/v1/tracks/:id/similar?limit=<1..50>`: Nearest-neighbor tracks ranked by cosine similarity on the 24-D audio embeddings with human-readable `matchReasons`.
- `GET /api/v1/tracks/:id/radio?limit=<1..100>`: Generates a Track Radio queue starting with the seed track followed by artist-diversified nearest-neighbor tracks.
- `GET /api/v1/albums/:id/radio?limit=<1..100>`: Generates an Album Radio queue from the album's 24-D centroid embedding with artist diversity interleaving.
- `GET /api/v1/genres`: Genres with active track and album counts (`id`, `name`, `trackCount`, `albumCount`).
- `GET /api/v1/genres/:id/radio?limit=<1..100>`: Generates a Genre Radio queue ranked by acoustic centroid proximity and artist diversity.
- `GET /api/v1/radio/decade/:decade?limit=<1..100>`: Generates a Decade Radio queue (e.g., `/api/v1/radio/decade/2020`) for tracks released in the target decade (`1800–2100`).
- `POST /api/v1/mix/build`: Builds a custom multi-artist / multi-album mix (`artistIds`, `albumIds`, `discoveryRatio`, `orderMode`, `limit`).
- `POST /api/v1/mix/journey`: Computes a **Sonic Journey** (`{ startTrackId, endTrackId, steps }`) interpolating intermediate tracks along the 24-D audio embedding path from start to destination.
- `GET /api/v1/search?q=<query>&limit=<1..100>&libraryId=`: Full-text search across tracks (SQLite FTS5 `tracks_fts`), albums, and artists, optionally scoped to a single library.

### Curated Collections (`Sammlungen`)

- `GET /api/v1/collections`: Lists curated collections owned by the authenticated user plus public collections (`isPublic: true`).
- `POST /api/v1/collections`: Creates a new curated collection (`{ name, description?, isPublic? }`).
- `GET /api/v1/collections/:id`: Returns collection metadata and ordered items hydrated with `album`, `artist`, or `track` entities.
- `PATCH /api/v1/collections/:id` & `DELETE /api/v1/collections/:id`: Updates or deletes a collection (owner only).
- `POST /api/v1/collections/:id/items`: Adds an `{ entityType: 'album' | 'artist' | 'track', entityId }` item to the collection.
- `PUT /api/v1/collections/:id/items/order`: Atomically reorders collection item IDs (`{ itemIds }`).
- `DELETE /api/v1/collections/:id/items/:itemId`: Removes an item from a collection.

### Multi-User Playlists, M3U8 Import/Export & Rule-Based Smart Playlists

- `GET /api/v1/playlists`: Lists playlists owned by the authenticated user plus public playlists (`isPublic: true`).
- `POST /api/v1/playlists`: Creates a new playlist owned by the authenticated user.
- `POST /api/v1/playlists/import-m3u`: Parses an M3U/M3U8 file payload (`{ name, m3uContent, description?, isPublic? }`), matches relative paths, filenames, and `#EXTINF` `Artist - Title` entries against active catalog tracks, creates the playlist, and returns `{ playlist, matchedCount, unmatchedLines }`.
- `GET /api/v1/playlists/:id/export.m3u8`: Exports an accessible playlist as a standard UTF-8 `#EXTM3U` / `#EXTINF` `.m3u8` file (`Content-Type: audio/x-mpegurl; charset=utf-8`, `Content-Disposition: attachment`).
- `GET /api/v1/playlists/:id`: Returns playlist metadata and ordered track entries (accessible to owner or when `isPublic: true`).
- `PATCH /api/v1/playlists/:id`: Updates `name`, `description`, or `isPublic` (owner only).
- `DELETE /api/v1/playlists/:id`: Deletes a playlist (owner only).
- `POST /api/v1/playlists/:id/tracks`: Appends a track to the end of the playlist (owner only).
- `PUT /api/v1/playlists/:id/tracks/all`: Replaces the content with `{ trackIds }` (1–2000) in one transaction and returns the playlist (owner only). Tracks that stay keep their entry and the date they were added.
- `PUT /api/v1/playlists/:id/tracks/order`: Atomically reorders all playlist track entry IDs in a single SQLite transaction (owner only).
- `DELETE /api/v1/playlists/:id/tracks/:entryId`: Removes a playlist entry and re-normalizes positions `0..N-1` (owner only).
- `GET /api/v1/smart-playlists`: Lists rule-based smart playlists owned by the user or marked public.
- `POST /api/v1/smart-playlists`: Creates a rule-based smart playlist (`rules` validated by `SmartPlaylistRulesSchema`) and returns the evaluated tracks.
- `POST /api/v1/smart-playlists/preview`: Evaluates a `SmartPlaylistRules` JSON payload safely in parameterized SQL without saving.
- `GET /api/v1/smart-playlists/:id`, `PATCH /api/v1/smart-playlists/:id`, & `DELETE /api/v1/smart-playlists/:id`: Inspect, update, or delete a smart playlist.
- `GET /api/v1/ai-playlists/status`: Returns `{ enabled, provider: 'openai_compatible', model, download, problem, wish }`. `download` is `{ percent }` while Sonora fetches a missing model through Ollama's `/api/pull` (at start or with the first request), else `null`; `problem` says in plain German why the last download failed. `wish` follows the caller's own running `generate` request: `{ phase, name, found, coverIds }` with `phase` `waking`, `reading` or `choosing`; from `choosing` on it holds the playlist name, the number of candidates and up to 24 cover IDs. Without a running request it is `null`.
- `GET /api/v1/occasions` (`?libraryId=`): Playlists for festive days with `trackCount` and `matchCount` (tracks that are really about the day).
- `GET /api/v1/occasions/:id` (`weihnachten`, `silvester`, `geburtstag`, `karneval`, `valentinstag`, `halloween`): Up to 120 tracks, everything about the day plus music whose measured sound fits. The selection is stable per day and `?mix=0…9999`; the next number brings tracks that were missing before. `?only=matches` leaves out the added music.
- `POST /api/v1/ai-playlists/wake`: Loads the model into memory in the background (`202`), so a wish does not wait for it. `generate` does the same first; its `ai.timeout_ms` only starts afterwards.
- `GET /api/v1/admin/ai` (admin): Effective AI settings (environment included), `engine` (`ollama`, `other` or `unreachable`), installed `models`, whether the model is `awake`, a running `download` and the last `problem`. Never returns the API key, only `hasApiKey`.
- `PATCH /api/v1/admin/ai` (admin): Changes any of `enabled`, `model`, `baseUrl`, `apiKey` (empty removes it), `timeoutMs`, `thoroughness` (`quick`, `auto`, `thorough`) and `keepAwake` (`short` = 5 minutes, `hour`, `always`). A missing Ollama model starts downloading; turning the AI off or choosing another model stops a running download and frees the memory.
- `POST /api/v1/admin/ai/models/remove` (admin): Deletes the Ollama model `{ model }` unless it is in use.
- `POST /api/v1/ai-playlists/generate`: Translates `{ prompt, limit, saveAs, isPublic }` via the configured local OpenAI-compatible endpoint (e.g., Ollama) into a Zod-validated `SmartPlaylistRules` AST (`smart_rules`) or structured `AiRankedLibraryQuery` (`ranked_query`), evaluates it safely in parameterized SQL over the requesting user's library context (never exposing raw file paths, `rawTags`, or other users' data), and optionally saves the result as a Smart Playlist or Standard Playlist. The LLM fills in a short, flat form (genres from the library, energy, mood, danceable, acoustic, plus only those fields the prompt mentions, such as years or genres to leave out) as structured output (`response_format: json_schema`, falling back to `json_object` on servers that reject it), limited to 400 tokens, and gets one repair turn for an invalid answer. Fit comes first: tracks are ranked by genre and by how close their measured sound is to the wish, and tracks far off (or, for calm and acoustic wishes, tracks and artists with loud genres) are left out, so a playlist may be shorter than `limit`. Among the best matches artists and their albums take turns and are spread over the playlist. Artists named in the wish get about 60 % of it (all of it for “nur …”) whatever they sound like, the same song appears once, and `limit` goes up to 120. If the first answer took less than 8 seconds (`thoroughness: auto`; `thorough` always, `quick` never), the LLM reads a shortlist of 20–80 candidates and strikes out what does not suit the wish; it can only drop listed tracks, and at least half of the requested length stays, and the next best matches fill the gap. `reranked: true` marks a checked result. A preview saved as a Smart Playlist keeps rule order. Artists named in the prompt and favorites are recognised without the LLM, genres are snapped to catalog spelling, and hard filters of a ranked query are relaxed step by step when fewer than half the requested tracks match; `translation` reflects the filters actually used. The genres sent to the LLM are those of the libraries the user may access.
  `draft` in the answer (`{ wish, query, flow, droppedIds }`) is what the server needs to keep working on the result; clients hand it back unchanged.
- `POST /api/v1/ai-playlists/refine`: Changes a playlist by a sentence such as “finde ich gut, aber am Ende ruhiger und ohne Adele”. Takes `{ message, trackIds, draft? }` (1–200 tracks; without a `draft`, as for playlists from elsewhere, their genres and sound set the direction) and returns `{ reply, understood, tracks, addedIds, removedIds, draft, promptInjectionFiltered }`. Nothing is saved. The LLM only ticks what the sentence asks for on a short form (genres and artists that come or go, length, years, calmer, happier, calm ending, …); names, numbers and directions that are literally in the sentence are read without it. The database does the rest: what fits stays in its place, tracks only go if the sentence says so or a better match exists, and `reply` states what really changed. Tracks the listener rejected do not come back. `understood: false` leaves everything as it was.
- `POST /api/v1/ai-playlists/questions/:id/answer`: For apps that run the model on their own device. With `engine: 'client'`, `generate` and `refine` answer with `{ question: { id, messages, schema, temperature, maxTokens } }` instead of asking the server's LLM. The app sends `{ content }` (or `{ problem }` to give up) here and receives the next question or the final result. One request per user is open at a time, for at most ten minutes per answer. This works even if the server has no AI.

### Per-User Favorites, Track Ratings, Resume Playback, Scrobbling & Listening Stats

- `GET /api/v1/favorites`: Returns starred `favorites` along with hydrated `tracks`, `albums`, and `artists`.
- `POST /api/v1/favorites`: Stars `{ entityType: 'track' | 'album' | 'artist', entityId }`.
- `DELETE /api/v1/favorites/:entityType/:entityId`: Unstars an entity.
- `GET /api/v1/ratings`: Lists all 1–5 star track ratings (`UserTrackRating[]`) for the authenticated user.
- `PUT /api/v1/tracks/:id/rating`: Sets (`{ rating: 1..5 }`) or clears (`{ rating: null }`) the authenticated user's star rating on a track.
- `GET /api/v1/history?limit=<1..200>`: Lists recent play history items for the current user.
- `POST /api/v1/history`: Records a playback/scrobble event (`{ trackId, completed, positionMs, clientName }`). A second report for the title that is still playing (`completed: false`, then `completed: true`) updates the same entry. Enqueues a ListenBrainz `single` scrobble when enabled for the user.
- `GET /api/v1/history/continue?limit=<1..100>`: Lists active/unfinished track resume points (`ContinueListeningItem[]`) ordered by recency.
- `POST /api/v1/history/progress`: Persists per-track playback position (`{ trackId, positionMs, durationMs }`) for cross-device resume (`Continue Listening`).
- `GET /api/v1/player/state` & `PUT /api/v1/player/state`: Reads or updates the authenticated user's persisted active play queue (`currentTrackId`, `positionMs`, `queueTrackIds`, `clientName`) synced with OpenSubsonic `getPlayQueue`/`savePlayQueue`.
- `GET /api/v1/stats?range=7d|30d|90d|365d|all&year=YYYY`: Computes per-user listening statistics from `play_history` (`range`, `overview` [`totalPlays`, `completedPlays`, `totalListenMs`, `uniqueTracks`, `uniqueArtists`, `uniqueAlbums`, `activeDays`], `topTracks`, `topArtists`, `topGenres`, `activityByMonth`, `hourOfDayDistribution`, and `yearInReview`).
- `GET /api/v1/scrobbling/status`: Returns the authenticated user's ListenBrainz configuration (`settings`: `{ userId, listenbrainzEnabled, hasToken, listenbrainzBaseUrl, lastScrobbledAt, lastError, updatedAt }`), `counts` (`pending`, `sent`, `failed`), and `recentQueue`.
- `PUT /api/v1/scrobbling/settings`: Updates per-user ListenBrainz settings (`{ listenbrainzEnabled, listenbrainzToken, listenbrainzBaseUrl }`).
- `POST /api/v1/scrobbling/playing-now`: Sends a non-queued `playing_now` notification to ListenBrainz (`POST /1/submit-listens`) if enabled for the user.
- `POST /api/v1/scrobbling/flush`: Immediately processes due `pending` ListenBrainz scrobbles in `scrobble_queue` with exponential backoff and `X-RateLimit-Reset-In` respect.

### Shared Listening Sessions (`Jam` & QR Party Mode)

- `GET /api/v1/jams`: Lists active Jam sessions where the authenticated user is a joined participant or explicitly invited, along with optional `lanBaseUrl` (`http://<RFC-1918-IP>:<port>`) for local Wi-Fi Party QR links.
- `POST /api/v1/jams`: Creates a new Jam session (`{ name, initialTrackIds? (max MAX_JAM_QUEUE_ITEMS = 2000), currentTrackId?, invitedUserIds?, isPlaying?, positionMs? }`) with the creator as `host` and an 8-character cryptographic `inviteCode`; returns `{ session, lanBaseUrl }`.
- `POST /api/v1/jams/join`: Joins an active Jam session using its `inviteCode`; returns `{ session, lanBaseUrl }`.
- `GET /api/v1/jams/:id`: Returns `{ session, lanBaseUrl }` with full authoritative Jam session state (`currentPositionMs` computed from `(isPlaying, basePositionMs, anchorServerTimeMs, playbackRate)` at `serverTimeMs`), participant roster, and track suggestions. Requires session membership or invitation.
- `POST /api/v1/jams/:id/invite`: Host invites a server user by `userId` or `username`.
- `POST /api/v1/jams/:id/join`: Joins a Jam session as an invited user or by presenting the session's `inviteCode`.
- `POST /api/v1/jams/:id/leave`: Leaves a Jam session. If the `host` leaves while listeners remain, the earliest-joined participant is automatically promoted to `host`; if no participants remain, the session is closed and torn down.
- `POST /api/v1/jams/:id/host`: Host transfers host control (`{ newHostUserId }`) to another active participant.
- `POST /api/v1/jams/:id/control`: Host-only playback and shared queue mutations (`play`, `pause`, `seek`, `next`, `previous`, `select_queue_index`, `set_queue` [max `MAX_JAM_QUEUE_ITEMS = 2000`], `append_queue`, `play_next_queue`, `move_queue_item`, `remove_queue_index`).
- `PUT /api/v1/jams/:id/party-permissions`: Host/Admin live configuration of QR Party Mode permissions (`guestAccessEnabled`, `queueMode: 'vote' | 'direct' | 'approval'`, default `vote`, `maxTracksPerGuest`, `cooldownSeconds`, `allowGuestPlayPause`, `allowGuestSkip`, `allowGuestRemoveTrack`, `sessionTimeoutMinutes`).
- `POST /api/v1/jams/:id/party-guests/:guestId/manage`: Host/Admin management of connected QR party guests (`action: 'reset_quota' | 'toggle_block' | 'remove'`).
- `POST /api/v1/jams/:id/votes`: Adds or withdraws the caller's vote (`{ trackId, isOn }`) for an upcoming track. Needs `queueMode: 'vote'`; upcoming tracks are ordered by votes, ties keep their order, and a track loses its votes once it plays.
- `POST /api/v1/jams/:id/reactions`: Sends one of the fixed emoji reactions (`{ reaction }`) to every connected screen as a `jam:reaction` event. Reactions are never stored.
- `POST /api/v1/party/:inviteCode/reactions`: The same for guests (`{ guestId, reaction }`).
- `POST /api/v1/party/:inviteCode/join`: Public QR-code guest onboarding (`{ nickname, guestId? }`) returning live `PartyGuestStateResponse`.
- `GET /api/v1/party/:inviteCode/state`: Public QR-code guest state endpoint (`?guestId=&q=`) returning live Now Playing state, shared queue, remaining song quota, active cooldown seconds, and searchable catalog tracks.
- `POST /api/v1/party/:inviteCode/action`: Public QR-code guest queue & transport actions (`add_track`, `play`, `pause`, `next`, `remove_queue_index`, `vote`) enforcing `maxTracksPerGuest`, `cooldownSeconds`, `sessionTimeoutMinutes`, and guest transport flags.
- `GET /api/v1/party/:inviteCode/cover/:id?size=128|256|512|original`: Public guest-scoped cover art endpoint verifying an active party session with `guestAccessEnabled === true`, per-IP rate limits, active enabled track/album lookup, and `fs.realpathSync` containment inside `COVER_CACHE_DIR`.
- Party guest endpoints return `PartyGuestSession` and `PartyGuestTrack` (`id`, `title`, `artistName`, `albumTitle`, `albumId`, `durationMs`, `hasCover`) and vote counts without names, never the full `Track` or `JamSession`. Search, wishes, and covers are limited to the libraries the host may access.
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

### Audio Streaming, Original Download & Cover Art

- `GET /api/stream/:trackId?format=raw|flac|hires|opus|mp3|aac&maxBitrate=<32..9216>&download=1`: Streams or transcodes an active track with HTTP `206 Partial Content` byte-range support, ReplayGain headers (`X-ReplayGain-*`), on-demand priority Phase-2 enrichment (`prioritizeTrack`), and optional original/derived file download (`?download=1` -> `Content-Disposition: attachment`).
- `GET /api/v1/cover/:id?size=128|256|512|original`: Resolves `:id` as an album ID, track ID, or artist ID, verifies path containment inside `COVER_CACHE_DIR` via `fs.realpathSync`, and streams the cached cover art image with `ETag` and `304 Not Modified` support.

### Podcasts & Audiobooks (`/api/v1/spoken/*`)

Kept apart from the music catalog. Followed podcasts, LibriVox books on the shelf, and all positions belong to one account; books from the audiobook folder are there for everyone, whatever libraries an account may see.

- `GET /api/v1/spoken/home`: Begun books and episodes, new episodes, followed podcasts, the bookshelf, and the audiobook folder. Also looks for new books if the last look was more than two minutes ago.
- `PUT /api/v1/spoken/progress`: `{ kind: 'book' | 'episode', id, positionSec, isFinished }`. For books the position counts from the start of the whole book. Answers `{ progress }` as stored.
- `POST /api/v1/spoken/refresh`: Reads the folder and all due feeds again in the background (`202`).
- `GET /api/v1/spoken/podcasts/search?q=`: Searches Apple's open podcast directory; without `q`, what is popular in Germany.
- `POST /api/v1/spoken/podcasts`: Reads a podcast by `feedUrl` or `directoryId`. `PUT` and `DELETE /api/v1/spoken/podcasts/:id/subscription` follow and unfollow it. Followed feeds are read about once an hour.
- `GET /api/v1/spoken/podcasts/:id?limit&offset`, `GET /api/v1/spoken/podcasts/:id/cover`, `GET /api/v1/spoken/episodes/:id`
- `GET /api/v1/spoken/episodes/:id/audio`: Relays the sound from its provider with `Range` support. Nothing is stored.
- `GET /api/v1/spoken/books/search?q=&language=de|en`: Searches the free audiobooks by LibriVox at the Internet Archive.
- `POST /api/v1/spoken/books`: Reads a LibriVox book by `identifier`. `PUT` and `DELETE /api/v1/spoken/books/:id/shelf` put it on the own shelf and take it down.
- `GET /api/v1/spoken/books/:id`, `GET /api/v1/spoken/books/:id/cover`
- `GET /api/v1/spoken/books/:id/parts/:index/audio`: One file of a book with `Range` support.
- `GET /api/v1/spoken/art?url=`: Pictures of search results, only from `mzstatic.com` and `archive.org`.
- `PUT /api/v1/spoken/folder` (admin only): `{ path }` picks the audiobook folder, `null` returns to `AUDIOBOOKS_ROOT`.

### Admin Control (`requireAdmin`) & Per-User Library Permissions

Catalog, search, folder, codec, discovery hub, radio, mix, smart playlist, HTTP audio stream/render, cover art (`/api/v1/cover/:id`), and OpenSubsonic (`/rest/*`) endpoints enforce each user's configured library permissions (`libraryAccessMode: 'all' | 'restricted'`), returning `403 Forbidden` (or OpenSubsonic error `50`) for entities belonging exclusively to unassigned libraries.

- `POST /api/auth/password`: Changes your own password (`{ currentPassword, newPassword }`) and signs out every other device of the account. A wrong current password answers `400`, not `401`, because the session stays valid.
- `POST /api/admin/users/:id/password`: Gives another account a new password (`{ password }`) and signs it out everywhere; lifts a lockout.
- `GET /api/admin/users`, `GET /api/admin/users/:id/libraries`, & `PUT /api/admin/users/:id/libraries`: List users with their active `libraryAccessMode` / `allowedLibraryIds` and inspect or update per-user library restrictions (`{ mode: 'all' | 'restricted', libraryIds }` — administrator accounts always retain `'all'` access).

- `GET /api/v1/admin/backups`: Lists all backups, newest first, with folder, free space, the running job (`job.progress` from 0 to 1), the last error, and `bootId`, which changes with every start.
- `POST /api/v1/admin/backups`: Starts a backup and answers `202` at once; `409` while another one runs.
- `GET /api/v1/admin/backups/:id/download`, `DELETE /api/v1/admin/backups/:id`: Downloads or deletes one backup.
- `POST /api/v1/admin/backups/upload?name=<file name>`: Takes a `.db.gz` or `.db` as raw body (`application/octet-stream`) and puts it on the shelf after checking it.
- `POST /api/v1/admin/backups/:id/restore`: Saves the present state, puts the chosen one in its place, and restarts Sonora (`202`).
- `GET /api/v1/admin/fs/roots`: Discovers configured media roots (`MEDIA_ROOT`, `EXTRA_MEDIA_ROOTS`), container mount candidates (`/music`, `/media`, `/mnt` and readable subdirectories), permission status (`exists`, `readable`, `errorCode` for `EACCES`/`EPERM`), audio file counts, already connected library IDs, and the configured `MUSIC_HOST_PATH` as `musicHostPath`.
- `GET /api/v1/admin/fs/browse?root=<rootIdOrPath>&path=<subpath>`: Browses directories inside any allowed mounted root or registered library with `fs.realpathSync` containment checks and recursive audio file counts.
- `GET /api/v1/admin/libraries`, `POST /api/v1/admin/libraries`, `PATCH /api/v1/admin/libraries/:id`, & `DELETE /api/v1/admin/libraries/:id`: List (including full `rootPath`), idempotently register (with optional `autoScan`), enable/disable, and delete library root directories (cleaning up associated tracks, `tracks_fts` entries, and orphaned albums/artists/genres).
- `POST /api/v1/admin/libraries/:id/scan`: Triggers a 2-phase incremental (or `{ forceRescan: true }` full metadata/sidecar/cover re-read preserving `metadataLockedFields`) library scan via `BackgroundScanManager` and logs `admin.scan_triggered` to `audit_log`.
- `GET /api/v1/admin/scans` & `GET /api/v1/admin/scans/:id`: Inspect scan run history, active scan progress, live Auto-Sync watcher/schedule status (`syncStatus`), and per-file scan errors.
- `GET /api/v1/admin/enrichment/status` & `POST /api/v1/admin/enrichment/run`: Inspect Phase-2 background metadata & cover enrichment progress (`running`, `discoveredCount`, `enrichedCount`, `failedCount`, `totalActiveTracks`, `currentTrackId`, `currentTrackTitle`, `albums` = `{matched, total, problem}` with the number of albums confirmed against MusicBrainz, and `progress` = `{kind, done, total, elapsedMs}` of the current run or `null`) and re-queue either tracks missing `coverArtPath` (`missingCoversOnly: true`) or all active tracks in enabled libraries (`missingCoversOnly: false`) for Phase-2 re-enrichment; pass `localOnly: true` to force embedded-tag, embedded/folder-cover, and local-sidecar (`.nfo`/`.cue`/`.info.json`/`.lrc`/`artist.jpg`) re-reads only without MusicBrainz/Cover Art Archive/Wikimedia network calls (`requeuedCount`, `requeuedArtistCount`, `localOnly`). `retag: true` re-reads all files, merges split albums and then compares the complete track list of every album with MusicBrainz, even while `metadata.lookup_enabled=false`; fields edited by hand stay, and nothing is written to music files. Artist portraits are fetched only with `metadata.lookup_enabled=true` and `localOnly=false` from freely licensed (CC / Public Domain / GFDL) Wikimedia Commons files via MusicBrainz → Wikidata `P18` (exact artist-name match only); the credit is exposed as `imageAttribution` on artists (cleared when a local `artist.jpg` replaces it). Failed lookups are retried after 30 days.
- `GET /api/v1/admin/analysis/status`, `POST /api/v1/admin/analysis/start`, & `POST /api/v1/admin/analysis/pause`: Inspect, trigger/resume, and pause background audio feature, 24-D embedding & 64-bin waveform analysis.
- `GET /api/v1/admin/webhooks`, `POST /api/v1/admin/webhooks`, `PATCH /api/v1/admin/webhooks/:id`, & `DELETE /api/v1/admin/webhooks/:id`: Manage SSRF-validated outbound HTTPS webhooks (`events`: `track.play`, `track.scrobble`, `scan.completed`) with redacted secrets (`hasSecret: true`) and HMAC-SHA256 `X-Sonora-Signature` delivery.
- `GET /api/v1/admin/dlna/status` & `PUT /api/v1/admin/dlna/settings`: Inspect and live-configure the DLNA / UPnP `MediaServer:1` (`enabled`, `lanOnly`, `friendlyName`, `advertiseHost`, SSDP status, and indexed codec summaries).
- `GET /api/v1/admin/lan-https` & `PUT /api/v1/admin/lan-https` (`{ enabled }`): Status and switch of the encrypted home network address with Sonora's own certificate. `502` if the port is taken.
- `GET /api/v1/lan-https` & `GET /api/v1/lan-https/certificate` (public): Port of that address or `null`, and the certificate to trust on own devices.
- `GET /api/v1/admin/settings` & `PUT /api/v1/admin/settings/:key`: Inspect and update server settings (`setup.locked` is protected from modification; sensitive keys like `ai.api_key` and keys ending in `.api_key`, `.apikey`, `.token`, `.secret`, or `.password` are redacted case-insensitively on `GET`/`PUT`; `scan.watcher_enabled` and `scan.schedule_interval_minutes` configure live `LibrarySyncService`; enabling `metadata.lookup_enabled` automatically re-queues coverless tracks for background enrichment; `ai.*` configures optional local LLM playlists).

### Internet Radio & Live HTTP Relay

- `GET /api/v1/radio-stations`: Lists saved Internet Radio stations with optional SQL filtering (`favoriteOnly`, `genre`, `codec`, `q`, `limit`, `offset`) and genre summary counts (`{ items, total, genres }`).
- `GET /api/v1/radio-stations/directory`: Queries the open Radio Browser community directory (`q`, `tag`, `countryCode`, `codec`, `limit<=50`) with `hidebroken=true`, filtering out HLS `.m3u8` and private/invalid URLs so all returned stations support direct live HTTP audio playback.
- `POST /api/v1/radio-stations`: Validates stream/homepage/favicon URLs against SSRF (private/loopback/cloud-metadata/non-HTTP(S) schemes) and saves a radio station (also published automatically under UPnP/DLNA `7. Internet-Radio`).
- `PATCH /api/v1/radio-stations/:id` & `DELETE /api/v1/radio-stations/:id`: Updates metadata/favorite flag (SSRF-validating updated URLs) or deletes a saved radio station.
- `GET /api/v1/radio-stations/:id/stream`: Authenticated live HTTP audio relay supporting instant `HEAD` probes, bounded concurrency (`16`), SSRF-validated redirects (up to 5 hops) & `.pls`/`.m3u` playlist resolution (rejecting `.m3u8` HLS manifests), and clean upstream socket abort on disconnect.

### UPnP Control Point / Remote (`/api/v1/upnp/*`)

- `GET /api/v1/upnp/renderers`, `POST /api/v1/upnp/renderers/discover`, `POST /api/v1/upnp/renderers/register`: List, SSDP-discover, or manually register LAN MediaRenderers (RFC 1918 hosts only).
- `GET /api/v1/upnp/renderers/{id}/status`: Transport state, volume, mute, position, current title, and `queueIndex`/`queueLength` of the Sonora queue the renderer plays (`null`/`0` without one).
- `POST /api/v1/upnp/renderers/{id}/cast`: Cast one track or radio station; replaces any Sonora queue on that renderer.
- `POST /api/v1/upnp/renderers/{id}/cast-queue`: Cast up to 200 tracks. Sonora keeps the queue server-side, polls the renderer (every 2 s), preloads the next title via `SetNextAVTransportURI` where supported, and otherwise loads and plays it itself once the current title has run out. A stop from the remote or mid-title on the device, a single cast, or a foreign URI on the device ends the queue.
- `POST /api/v1/upnp/renderers/{id}/command`: `play`, `pause`, `stop`, `next`, `previous`, `seek`, `volume`, `mute`. With an active queue, `next`/`previous` move through it (`previous` restarts the title after 5 s; `next` on the last title returns `400`); otherwise they are sent as UPnP `Next`/`Previous`.

### DLNA / UPnP MediaServer:1 (`/dlna/*`)

- `GET /dlna/device.xml`, `GET /dlna/scpd/{content-directory,connection-manager}.xml`, `POST /dlna/control/{content-directory,connection-manager}`, `SUBSCRIBE`/`UNSUBSCRIBE /dlna/event/{content-directory,connection-manager}`: UPnP `MediaServer:1` (`DMS-1.50`) discovery (`<URLBase>`, `SERVER`, `EXT:`), GENA eventing, `application/soap+xml` support, connection protocol negotiation (incl. `audio/dsf` and `audio/dff`), and 7-branch `ContentDirectory:1` Browse/BrowseMetadata/Search (`root:playlists`, `root:lossless`, `root:quality`, `root:flags`, `root:dj`, `root:folders`, `root:radio` -> `radio:all`, `radio:favorites`, `radio:lossless`, `radio:genres`). Restricted to private/LAN client IPs when `DLNA_LAN_ONLY=true`.
- `GET /dlna/stream/:trackIdOrFile` & `GET /dlna/cover/:entityId`: Seekable HTTP `206` lossless & DSD (`.dsf`/`.dff`) DLNA audio streaming (with `transferMode.dlna.org`, `contentFeatures.dlna.org`, and on-demand priority Phase-2 enrichment) and resized cover artwork delivery.
- `GET /dlna/radio/:stationIdOrFile`: LAN-restricted UPnP/DLNA live Internet Radio relay (instant `HEAD` support, `transferMode.dlna.org: Streaming`, `DLNA.ORG_OP=00`, omitting `size`/`duration` for hardware renderers such as Devialet Phantom II).

## Errors

Every failure answers with `{ "error": { "code", "message" } }`. The message is German and written for the person using the app; branch on `code` and the HTTP status.

| Status | Code                                               | Meaning                                                                                  |
| ------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `400`  | `VALIDATION_ERROR`                                 | Missing, malformed, or impossible input, including broken JSON                           |
| `401`  | `AUTH_ERROR`                                       | Not signed in, or the session or API key is invalid                                      |
| `403`  | `FORBIDDEN`                                        | Signed in, but not allowed                                                               |
| `404`  | `NOT_FOUND`                                        | The entity does not exist (any more)                                                     |
| `416`  | `RANGE_NOT_SATISFIABLE`                            | Byte range outside the file                                                              |
| `429`  | `RATE_LIMITED`                                     | Too many attempts or a full render/transcode queue                                       |
| `500`  | `INTERNAL_ERROR`, `DATABASE_ERROR`, `CONFIG_ERROR` | Sonora itself failed; details are only in the server log                                 |
| `502`  | `UPSTREAM_ERROR`                                   | A radio station, the station directory, the local AI, or a speaker did not answer usably |

## Last.fm

`GET|PUT|DELETE /api/v1/lastfm`, `POST /api/v1/lastfm/connect|finish|flush`: Verbindung des eigenen Kontos. Die Schlüssel trägt der Verwalter unter den Einstellungen `lastfm.api_key` und `lastfm.shared.secret` ein; sie werden beim Lesen geschwärzt.

## AcoustID

`POST /api/v1/tracks/{id}/recognize` (Verwalter): bis zu fünf Vorschläge zum Klang der Datei. Braucht die Einstellung `acoustid.api_key`.

## Chromecast

Cast-Geräte erscheinen unter `/api/v1/upnp/renderers` mit dem Profil `chromecast` und werden über dieselben Endpunkte gesteuert. `POST /api/v1/upnp/renderers/register` nimmt für sie `{"descriptionUrl": "cast://192.168.1.20"}` (nur private IPv4, nur Admins). Die Geräte selbst holen Musik über `GET /cast/media/:token` und Cover über `GET /cast/cover/:token`: ohne Anmeldung, nur aus dem Heimnetz, je Schlüssel genau ein Titel, verfällt nach einer Stunde ohne Zugriff.
