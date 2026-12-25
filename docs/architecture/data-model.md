# Sonora Data Model & Schema Architecture

This document defines the relational SQLite data model for Sonora, covering multi-user authentication, role-based access control, library roots, normalized multi-artist/album-artist catalog metadata, incremental scan tracking with soft deletion, user-owned playlists, favorites, playback history, system settings, and security audit logging.

> **Status**: Implemented across forward-only SQLite migrations `001`–`011` in `packages/db/migrations/` and modular repositories in `packages/db/src/repositories/`. Core tables (`roles` through `audit_log`) originated in `002_domain_schema.sql`; subsequent migrations added `track_audio_features` (`003`), `smart_playlists` & `user_track_ratings` (`004`), `track_lyrics_cache` & `scrobble_queue` (`005`), `jam_sessions` (`006`), `user_audio_presets` (`007`), `user_track_progress`, `user_play_queues` & catalog/library indexes (`008_plex_parity.sql`), 2-phase ingest status (`metadata_status`, `metadata_error`), `:ro`-safe metadata overlay locks (`metadata_locked_fields_json`), 64-bin `waveform_peaks_json`, album `release_type`, artist `bio`/`image_path`, curated `collections` & `collection_items`, and SSRF-protected `webhooks` (`009_ingest_and_plex_jellyfin_parity.sql`), per-user library access control (`users.library_access_mode` & `user_library_access` in `010_user_library_access.sql`), and DLNA audio-quality/DJ/spectral-upsampling metadata (`tracks.is_dj_remix`, `tracks.set_tag`, `track_audio_features.spectral_cutoff_hz`, `track_audio_features.is_upsampled_suspect` in `011_dlna_quality_and_flags.sql`).

---

## 1. Entity-Relationship Diagram (Mermaid)

```mermaid
erDiagram
  users ||--o{ user_library_access : "scopes"
  libraries ||--o{ user_library_access : "grants"
  roles ||--o{ users : "assigns role"
  users ||--o{ sessions : "authenticates via"
  users ||--o{ api_keys : "owns hashed"
  users ||--o{ invitations : "creates / redeems"
  users ||--o{ playlists : "owns"
  users ||--o{ favorites : "stars"
  users ||--o{ play_history : "records"
  users ||--o{ scan_runs : "triggers"
  users ||--o{ audit_log : "performs"
  users ||--o{ settings : "updates"

  libraries ||--o{ tracks : "contains"
  libraries ||--o{ scan_runs : "scans"

  artists ||--o{ albums : "primary album artist"
  artists ||--o{ album_artists : "credited on album"
  albums ||--o{ album_artists : "has album artists"

  albums ||--o{ tracks : "groups"
  artists ||--o{ tracks : "primary track artist"
  tracks ||--o{ track_artists : "has track artists"
  artists ||--o{ track_artists : "credited on track"

  tracks ||--o{ track_genres : "tagged with"
  genres ||--o{ track_genres : "classifies"

  playlists ||--o{ playlist_tracks : "orders"
  tracks ||--o{ playlist_tracks : "included in"

  tracks ||--o{ favorites : "starred track"
  albums ||--o{ favorites : "starred album"
  artists ||--o{ favorites : "starred artist"

  tracks ||--o{ play_history : "scrobbled in"

  roles {
    TEXT name PK "admin | user"
    TEXT description
    TEXT created_at
  }

  users {
    TEXT id PK "UUID v4"
    TEXT username UK "COLLATE NOCASE"
    TEXT password_hash "Argon2id PHC string"
    TEXT role_name FK "REFERENCES roles(name)"
    TEXT library_access_mode "all | restricted"
    INTEGER is_active "1 = active, 0 = disabled"
    INTEGER failed_login_count "rate-limit backoff counter"
    TEXT locked_until "ISO-8601 lockout timestamp"
    TEXT created_at
    TEXT updated_at
  }

  user_library_access {
    TEXT user_id PK,FK "ON DELETE CASCADE"
    TEXT library_id PK,FK "ON DELETE CASCADE"
    TEXT created_at
  }

  sessions {
    TEXT id PK "UUID v4"
    TEXT user_id FK "ON DELETE CASCADE"
    TEXT token_hash UK "SHA-256 hex digest"
    TEXT ip_address
    TEXT user_agent
    TEXT expires_at "ISO-8601"
    TEXT revoked_at "nullable ISO-8601"
    TEXT last_used_at "ISO-8601"
    TEXT created_at
  }

  api_keys {
    TEXT id PK "UUID v4"
    TEXT user_id FK "ON DELETE CASCADE"
    TEXT label "Human-readable client label"
    TEXT key_prefix "First 8 chars for UI identification"
    TEXT key_hash UK "SHA-256 hex digest"
    TEXT last_used_at "nullable ISO-8601"
    TEXT revoked_at "nullable ISO-8601"
    TEXT created_at
  }

  invitations {
    TEXT id PK "UUID v4"
    TEXT token_hash UK "SHA-256 hex digest of single-use invite"
    TEXT role_name FK "REFERENCES roles(name)"
    TEXT created_by_user_id FK "ON DELETE SET NULL"
    TEXT used_by_user_id FK "ON DELETE SET NULL"
    TEXT expires_at "ISO-8601"
    TEXT used_at "nullable ISO-8601"
    TEXT created_at
  }

  libraries {
    TEXT id PK "UUID v4"
    TEXT name UK
    TEXT root_path UK "Canonical relative/mounted root"
    INTEGER is_enabled "1 = enabled"
    TEXT last_scanned_at "nullable ISO-8601"
    TEXT created_at
    TEXT updated_at
  }

  artists {
    TEXT id PK "UUID v4"
    TEXT name "Display name"
    TEXT normalized_name "Lowercase NFC normalized key"
    TEXT sort_name
    TEXT mbid "MusicBrainz Artist ID (nullable)"
    TEXT bio "Optional biography / artist.nfo overlay"
    TEXT image_path "Cached artist image path"
    TEXT metadata_locked_fields_json "JSON array of locked overlay fields"
    TEXT created_at
    TEXT updated_at
  }

  albums {
    TEXT id PK "UUID v4"
    TEXT title
    TEXT normalized_title "Lowercase NFC normalized key"
    TEXT sort_title
    TEXT album_artist_id FK "REFERENCES artists(id) ON DELETE SET NULL"
    INTEGER release_year
    INTEGER is_compilation "0 or 1"
    TEXT release_type "album | ep | single | live | compilation | soundtrack"
    TEXT mbid "MusicBrainz Release ID (nullable)"
    TEXT mb_release_group_id "MusicBrainz Release Group ID (nullable)"
    TEXT cover_art_path "Cached cover path"
    REAL replaygain_album_gain "dB"
    REAL replaygain_album_peak
    TEXT metadata_locked_fields_json "JSON array of locked overlay fields"
    INTEGER match_checked_tracks "Track count at the last MusicBrainz comparison (nullable)"
    TEXT matched_at "Confirmed track by track (nullable)"
    TEXT created_at
    TEXT updated_at
  }

  album_artists {
    TEXT album_id PK,FK "ON DELETE CASCADE"
    TEXT artist_id PK,FK "ON DELETE CASCADE"
    INTEGER position "0-based credit order"
  }

  tracks {
    TEXT id PK "UUID v4"
    TEXT library_id FK "ON DELETE CASCADE"
    TEXT album_id FK "ON DELETE SET NULL"
    TEXT primary_artist_id FK "ON DELETE SET NULL"
    TEXT title
    INTEGER track_number
    INTEGER disc_number "Default 1"
    INTEGER duration_ms
    TEXT file_path "Relative to library.root_path"
    INTEGER file_size_bytes
    INTEGER file_mtime_ms "Filesystem mtime in ms"
    TEXT file_hash_sha256 "SHA-256 content hash for move/change detection"
    TEXT codec "flac | mp3 | aac | vorbis | opus | wav"
    TEXT container
    INTEGER bitrate_kbps
    INTEGER sample_rate_hz
    INTEGER channels
    INTEGER bits_per_sample
    TEXT mbid "MusicBrainz Recording ID"
    TEXT mb_release_track_id
    REAL replaygain_track_gain "dB"
    REAL replaygain_track_peak
    REAL replaygain_album_gain "dB"
    REAL replaygain_album_peak
    TEXT raw_tags_json "JSON object of additional tags"
    TEXT cover_art_path
    TEXT metadata_status "discovered | enriched | failed"
    TEXT metadata_error "Nullable enrichment error message"
    TEXT metadata_locked_fields_json "JSON array of locked overlay fields"
    TEXT waveform_peaks_json "JSON array of 64 normalized waveform peaks"
    TEXT deleted_at "Nullable ISO-8601 for soft deletion"
    TEXT created_at
    TEXT updated_at
  }

  track_artists {
    TEXT track_id PK,FK "ON DELETE CASCADE"
    TEXT artist_id PK,FK "ON DELETE CASCADE"
    TEXT role PK "main | featured | composer | remixer"
    INTEGER position "0-based order"
  }

  genres {
    TEXT id PK "UUID v4"
    TEXT name UK "COLLATE NOCASE"
  }

  track_genres {
    TEXT track_id PK,FK "ON DELETE CASCADE"
    TEXT genre_id PK,FK "ON DELETE CASCADE"
  }

  playlists {
    TEXT id PK "UUID v4"
    TEXT owner_user_id FK "ON DELETE CASCADE"
    TEXT name
    TEXT description
    INTEGER is_public "0 or 1"
    TEXT created_at
    TEXT updated_at
  }

  playlist_tracks {
    TEXT id PK "UUID v4"
    TEXT playlist_id FK "ON DELETE CASCADE"
    TEXT track_id FK "ON DELETE CASCADE"
    INTEGER position "0-based dense ordering"
    TEXT added_at
  }

  favorites {
    TEXT id PK "UUID v4"
    TEXT user_id FK "ON DELETE CASCADE"
    TEXT entity_type "track | album | artist"
    TEXT track_id FK "Nullable, ON DELETE CASCADE"
    TEXT album_id FK "Nullable, ON DELETE CASCADE"
    TEXT artist_id FK "Nullable, ON DELETE CASCADE"
    TEXT created_at
  }

  play_history {
    TEXT id PK "UUID v4"
    TEXT user_id FK "ON DELETE CASCADE"
    TEXT track_id FK "ON DELETE CASCADE"
    TEXT played_at "ISO-8601"
    INTEGER completed "1 = scrobbled, 0 = partial"
    INTEGER position_ms
    TEXT client_name
  }

  scan_runs {
    TEXT id PK "UUID v4"
    TEXT library_id FK "ON DELETE CASCADE"
    TEXT triggered_by_user_id FK "ON DELETE SET NULL"
    TEXT status "running | completed | failed | cancelled"
    INTEGER files_scanned
    INTEGER tracks_added
    INTEGER tracks_updated
    INTEGER tracks_moved
    INTEGER tracks_soft_deleted
    INTEGER error_count
    TEXT errors_json "JSON array of per-file scan errors"
    TEXT started_at
    TEXT finished_at
  }

  settings {
    TEXT key PK
    TEXT value_json "JSON-serialized setting value"
    TEXT updated_by_user_id FK "ON DELETE SET NULL"
    TEXT updated_at
  }

  audit_log {
    TEXT id PK "UUID v4"
    TEXT actor_user_id FK "Nullable, ON DELETE SET NULL"
    TEXT action "e.g. setup.admin_created, user.invited, apikey.revoked"
    TEXT target_type
    TEXT target_id
    TEXT ip_address
    TEXT metadata_json
    TEXT created_at
  }
```

---

## 2. Table Descriptions, Constraints & Indexes

### 2.1 Identity, Roles & Authentication (`roles`, `users`, `sessions`, `api_keys`, `invitations`)

- **`roles`**: Canonical lookup table seeded in migration `002` with `'admin'` and `'user'`. Enforces valid roles via foreign key `users.role_name REFERENCES roles(name)`.
- **`users`**:
  - `username TEXT NOT NULL UNIQUE COLLATE NOCASE`: Prevents duplicate accounts differing only by letter case.
  - `password_hash TEXT NOT NULL`: Stores the Argon2id PHC string (`$argon2id$v=19$m=19456,t=2,p=1$...`).
  - `library_access_mode TEXT NOT NULL DEFAULT 'all' CHECK (library_access_mode IN ('all', 'restricted'))`: Controls whether a standard user can access all enabled libraries or only those explicitly mapped in `user_library_access` (`admin` accounts always retain full access).
  - `failed_login_count INTEGER NOT NULL DEFAULT 0` and `locked_until TEXT`: Persist login rate-limit and backoff state across server restarts.
- **`user_library_access`**:
  - Junction table `(user_id, library_id, created_at)` with `PRIMARY KEY (user_id, library_id)` and `ON DELETE CASCADE` foreign keys, indexed by `idx_user_library_access_library (library_id)`.
- **`sessions`**:
  - Web browser sessions backed by `HttpOnly`, `SameSite=Lax`, `Secure` cookies.
  - Only `token_hash` (SHA-256 hex digest of the opaque session token) is stored.
  - **Indexes**: `idx_sessions_user_id (user_id)`, `idx_sessions_expires_at (expires_at)`.
- **`api_keys`**:
  - Per-user keys for OpenSubsonic (`/rest/*`) and external API clients.
  - Stores `key_prefix` (first 8 characters for display in the UI) and `key_hash` (`UNIQUE`, SHA-256 hex digest). The raw key is returned only once at creation time.
  - Supports immediate revocation via `revoked_at` and tracks `last_used_at`.
  - **Indexes**: `idx_api_keys_user_id (user_id)`.
- **`invitations`**:
  - Supports single-use invitation links created by admins. Stores `token_hash` (SHA-256), `expires_at`, and `used_at`.

### 2.2 Libraries & Scan Runs (`libraries`, `scan_runs`)

- **`libraries`**:
  - Stores configured root directories (`root_path TEXT NOT NULL UNIQUE`).
- **`scan_runs`**:
  - Records every background scan execution against a library (`status IN ('running', 'completed', 'failed', 'cancelled')`), counters (`files_scanned`, `tracks_added`, `tracks_updated`, `tracks_moved`, `tracks_soft_deleted`, `error_count`), and `errors_json` (structured array of `{ filePath, error }` entries so broken files never abort a scan).
  - **Indexes**: `idx_scan_runs_library_started (library_id, started_at DESC)`.

### 2.3 Audio Catalog, 2-Phase Ingest, Metadata Locks & Soft Deletion (`artists`, `albums`, `album_artists`, `tracks`, `track_artists`, `genres`, `track_genres`)

- **`artists`**:
  - Deduplicated by `(normalized_name, COALESCE(mbid, ''))` so artists with a MusicBrainz ID (`mbid`) are uniquely identified even when two artists share a name, while untagged artists deduplicate cleanly by normalized name.
  - Includes `bio`, `image_path`, and `metadata_locked_fields_json` for `:ro`-safe metadata overlay editing.
  - **Indexes**: `idx_artists_normalized_name (normalized_name)`, `idx_artists_mbid (mbid) WHERE mbid IS NOT NULL`.
- **`albums`**:
  - Linked to primary `album_artist_id REFERENCES artists(id) ON DELETE SET NULL`, with multi-album-artist support via `album_artists (album_id, artist_id, position)`.
  - Includes `is_compilation INTEGER NOT NULL DEFAULT 0 CHECK (is_compilation IN (0, 1))`, `release_type TEXT NOT NULL DEFAULT 'album' CHECK (release_type IN ('album', 'ep', 'single', 'live', 'compilation', 'soundtrack'))`, `mbid`, `mb_release_group_id`, `cover_art_path`, album-level ReplayGain fields (`replaygain_album_gain`, `replaygain_album_peak`), and `metadata_locked_fields_json`.
  - `match_checked_tracks` holds the number of tracks at the last comparison with MusicBrainz, so an album is compared again only when tracks were added or removed. `matched_at` is set once its complete track list was confirmed; later re-reads then keep type, release group and numbers from that match.
  - Split albums are merged in the background (`mergeSplitAlbums`): same title and lead artist in one folder, or matching gaps across folders. Two complete editions stay separate. A folder of one title by three or more artists becomes a compilation by "Various Artists".
  - **Indexes**: `idx_albums_album_artist_id (album_artist_id)`, `idx_albums_normalized_title (normalized_title)`, `idx_albums_mbid (mbid) WHERE mbid IS NOT NULL`, `idx_albums_release_year (release_year DESC)`, `idx_albums_release_type (release_type)`.
- **`tracks`**:
  - Uniquely identified on disk by `UNIQUE (library_id, file_path)`.
  - Stores technical stream properties (`duration_ms`, `codec`, `container`, `bitrate_kbps`, `sample_rate_hz`, `channels`, `bits_per_sample`), MusicBrainz IDs (`mbid`, `mb_release_track_id`), ReplayGain values (`replaygain_track_gain`, `replaygain_track_peak`, `replaygain_album_gain`, `replaygain_album_peak`), `raw_tags_json`, 2-phase ingest status (`metadata_status IN ('discovered', 'enriched', 'failed')`, `metadata_error`), `:ro`-safe locked overlay fields (`metadata_locked_fields_json`), 64-bin normalized waveform envelopes (`waveform_peaks_json`), DJ classification flags (`is_dj_remix`, `set_tag`), and paired `track_audio_features` spectral brickwall diagnostics (`spectral_cutoff_hz`, `is_upsampled_suspect`).
  - **Change & Move Detection**: Stores `file_size_bytes`, `file_mtime_ms`, and `file_hash_sha256`. During incremental scans:
    1. If `(file_path, file_size_bytes, file_mtime_ms)` match an active row, the file is skipped immediately without hashing or tag parsing.
    2. If `file_mtime_ms` or `file_size_bytes` changed, `file_hash_sha256` is computed and tags are re-read (preserving any fields listed in `metadata_locked_fields_json`).
    3. If a new path appears whose `(file_size_bytes, file_hash_sha256)` matches a missing path from the same library, the existing `tracks` row is updated in-place (`file_path` updated, `deleted_at = NULL`), preserving all playlist references, favorites, and play history!
  - **Soft Deletion (`deleted_at`)**: When a file disappears from disk, `deleted_at` is set to the current ISO-8601 timestamp rather than deleting the row. Active catalog queries filter `WHERE tracks.deleted_at IS NULL`, while historical play counts and playlists stay intact if a drive is temporarily unmounted or a file is restored later.
  - **Indexes**:
    - `idx_tracks_library_path (library_id, file_path)` (UNIQUE)
    - `idx_tracks_album_disc_track (album_id, disc_number, track_number)`
    - `idx_tracks_album_format` (covers the format columns, so album lists can derive `quality` without reading track rows)
    - `idx_tracks_primary_artist (primary_artist_id)`
    - `idx_tracks_hash_size (library_id, file_size_bytes, file_hash_sha256)` (fast move detection)
    - `idx_tracks_active (deleted_at) WHERE deleted_at IS NULL`
    - `idx_tracks_enrichment_pending (library_id, metadata_status, created_at ASC) WHERE deleted_at IS NULL AND metadata_status = 'discovered'`
    - `idx_tracks_album_added (album_id, library_id, created_at) WHERE deleted_at IS NULL`
    - `idx_tracks_active_lookup (id, library_id, album_id, primary_artist_id, duration_ms) WHERE deleted_at IS NULL` (joins that need no full track row)
    - `idx_tracks_artist_active (primary_artist_id) WHERE deleted_at IS NULL`
- **`track_artists`**:
  - Junction table `(track_id, artist_id, role, position)` supporting multiple artists per track (`main`, `featured`, `composer`, `remixer`) in display order.
- **`genres` & `track_genres`**:
  - Normalized case-insensitive genre names (`name TEXT NOT NULL UNIQUE COLLATE NOCASE`) joined via `track_genres (track_id, genre_id)`.
- **Full-Text Search (`tracks_fts`)**:
  - SQLite FTS5 virtual table indexing track title, artist names, album title, and genre names for instant search across `/api/v1/search` and `/rest/search3` (populated immediately during Phase-1 skeleton discovery and updated on Phase-2 enrichment).

### 2.4 Multi-User Playlists, Curated Collections, Favorites & Play History (`playlists`, `playlist_tracks`, `collections`, `collection_items`, `favorites`, `play_history`)

- **`playlists` & `playlist_tracks`**:
  - Every playlist is owned by a specific user (`owner_user_id NOT NULL REFERENCES users(id) ON DELETE CASCADE`) with an `is_public` flag.
  - `playlist_tracks` stores an explicit integer `position` (`0, 1, 2, ...`) with index `idx_playlist_tracks_order (playlist_id, position)` for deterministic ordering and reordering.
- **`collections` & `collection_items`**:
  - Curated boxsets/collections (`Sammlungen`) owned by `owner_user_id` with an `is_public` flag.
  - `collection_items` supports polymorphic references (`entity_type IN ('album', 'artist', 'track')`) with true foreign keys (`album_id`, `artist_id`, `track_id`), a strict `CHECK` constraint enforcing that exactly one target column is non-null, partial `UNIQUE` indexes preventing duplicate entries per collection, and deterministic `position` ordering (`idx_collection_items_order`).
- **`favorites`**:
  - Scoped per user (`user_id NOT NULL REFERENCES users(id) ON DELETE CASCADE`).
  - Supports starring tracks, albums, and artists (`entity_type IN ('track', 'album', 'artist')`) with explicit foreign key columns (`track_id`, `album_id`, `artist_id`) and a `CHECK` constraint enforcing that exactly one target column is non-null:
    ```sql
    CHECK (
      (entity_type = 'track'  AND track_id IS NOT NULL AND album_id IS NULL AND artist_id IS NULL) OR
      (entity_type = 'album'  AND album_id IS NOT NULL AND track_id IS NULL AND artist_id IS NULL) OR
      (entity_type = 'artist' AND artist_id IS NOT NULL AND track_id IS NULL AND album_id IS NULL)
    )
    ```
  - Partial unique indexes (`idx_favorites_user_track`, `idx_favorites_user_album`, `idx_favorites_user_artist`) prevent duplicate stars while maintaining true SQLite `FOREIGN KEY` cascading deletes.
- **`play_history`**:
  - Scoped per user (`user_id NOT NULL REFERENCES users(id) ON DELETE CASCADE`) and track (`track_id NOT NULL REFERENCES tracks(id) ON DELETE CASCADE`).
  - **Indexes**: `idx_play_history_user_played (user_id, played_at DESC)`, `idx_play_history_track (track_id)`, `idx_play_history_user_track_plays (user_id, track_id, played_at, position_ms, completed)` (statistics and start page).
  - **One row per listen**: Players report a title once it counts as heard (30 seconds or half of it) and again when it ends. `playHistory.recordPlay` updates the user's latest row when it is the same track from the same client, still unfinished and less than six hours old. Migration `023` moved older repeats into `play_history_repeats`, which nothing reads; it only keeps the original rows.

### 2.5 System Settings, Webhooks & Audit Log (`settings`, `webhooks`, `audit_log`)

- **`settings`**: Key-value JSON store for instance-wide settings (e.g., transcoding defaults, setup lock state, metadata lookup flags).
- **`webhooks`**: Outbound SSRF-validated webhook registrations (`id`, `name`, `url`, `secret`, `events_json`, `is_enabled`, `last_status_code`, `last_error`, `last_delivered_at`, `created_by_user_id`, `created_at`, `updated_at`) indexed by `idx_webhooks_enabled (is_enabled)`.
- **`audit_log`**: Append-only security and admin action log (`actor_user_id`, `action`, `target_type`, `target_id`, `ip_address`, `metadata_json`, `created_at`) indexed by `idx_audit_log_created_at (created_at DESC)`.

---

## 3. Design Rationale

1. **True Foreign Key Enforcement for Polymorphic Favorites**: Instead of an untyped `entity_id TEXT` column (which bypasses SQLite `FOREIGN KEY` constraints), `favorites` uses nullable `track_id`, `album_id`, and `artist_id` foreign keys guarded by a `CHECK` constraint and partial `UNIQUE` indexes.
2. **Soft Deletion & Move Resilience**: Storing `deleted_at` and `(file_size_bytes, file_hash_sha256)` on `tracks` ensures renaming a folder or remounting a volume never wipes out user playlists, starred tracks, or play history.
3. **Query Planner Statistics**: The server runs `ANALYZE` at startup and after scans that changed something (`refreshQueryStatistics`). Without row counts SQLite picks slow plans on servers with a single large library.
4. **Forward-Only Migrations**: All schema changes are applied sequentially via numbered `.sql` files in `packages/db/migrations/` inside atomic SQLite transactions with `PRAGMA foreign_keys = ON`.

---

## Podcasts & Audiobooks (`024_spoken_word.sql`)

Spoken audio has its own tables and never touches `tracks`, `albums`, or `artists`.

- `podcasts` (one row per feed, with `etag`/`last_modified` for conditional requests) → `podcast_episodes` (unique by `podcast_id` + `guid`, chapters as JSON). `podcast_subscriptions` says who follows what. Podcasts nobody follows or has begun are removed after a week.
- `audiobooks` (`source` = `folder` or `librivox`) → `audiobook_parts` (one row per file with its duration). Chapters are JSON with their start counted from the beginning of the whole book. `signature` lets the scanner skip unchanged folders; `is_available = 0` hides a book whose files are gone without losing anyone's place, and a moved folder is recognized by title, author, and length.
- `audiobook_shelf` holds the LibriVox books of each account; books from the folder are on every shelf.
- `audiobook_progress` and `podcast_progress` hold one position per account and item. The last device to report wins.
