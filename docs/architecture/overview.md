# Sonora Architecture Overview

Sonora is structured as a modular `pnpm` workspace monorepo where domain schemas, database persistence, media scanning, OpenSubsonic protocol translation, HTTP routing, and the Progressive Web App (PWA) are strictly decoupled.

## Workspace Packages

```mermaid
graph TD
  Web["@sonora/web (Vite + React 19 PWA)"] -->|REST /api/v1 & /api/stream| Server["@sonora/server (Fastify)"]
  SubClient["OpenSubsonic Clients"] -->|/rest/*| Server
  Server --> Subsonic["@sonora/subsonic (OpenSubsonic Adapter)"]
  Server --> Scanner["@sonora/scanner (Tag & Cover Scanner)"]
  Server --> DB["@sonora/db (SQLite + Migrations + Repos)"]
  Scanner --> DB
  Web --> Core["@sonora/core (Zod Schemas, Config, Errors)"]
  Server --> Core
  Subsonic --> Core
  Scanner --> Core
  DB --> Core
```

### 1. `@sonora/core`

- **Responsibility**: Single-source project name (`DEFAULT_APP_NAME = 'Sonora'`), environment configuration schema (`EnvConfigSchema`), domain and REST v1 schemas (`zod`), OpenAPI 3.1 generator (`buildOpenApiV1Spec`), built-in 10-band EQ (`BUILT_IN_TEN_BAND_EQ_PRESETS`) and 12 Studio FX preset catalogs (`BUILT_IN_AUDIO_PRESETS`), pure SSRF URL validator (`validateExternalServiceUrl`), and typed error hierarchy (`SonoraError`, `ConfigError`, `DatabaseError`, `ValidationError`, `NotFoundError`, `AuthError`, `ForbiddenError`, `RateLimitError`, `RangeNotSatisfiableError`).
- **Constraints**: Zero I/O, zero filesystem or network dependencies.

### 2. `@sonora/db`

- **Responsibility**: Manages the `better-sqlite3` connection (WAL mode, `busy_timeout = 5000`, `foreign_keys = ON`), forward-only numbered SQL migrations (`001`–`010` in `packages/db/migrations/*.sql`), full-text search index (`tracks_fts`), per-user library permissions (`users.library_access_mode` & `user_library_access`), and typed repository slices (`packages/db/src/repositories/{shared,auth-admin-repos,catalog-playlist-repos,discovery-repos,media-stats-repos,jam-repos,collections-webhooks-repos}.ts`) composed via `createRepositories(db)` using parameterized queries exclusively.

### 3. `@sonora/scanner`

- **Responsibility**: Implements **2-phase instant-playable audio ingestion** and background feature analysis without blocking the HTTP event loop:
  - **Phase 1 (`scanLibrary` / `streamLibraryAudioFiles`)**: Streams audio files via `Dirent` filtering with `setImmediate` yields, canonical `fs.realpath` containment and symlink-loop protection, fast `(file_mtime_ms, file_size_bytes)` incremental skip checks, SHA-256 move/rename detection, and transactional skeleton track insertion (`metadataStatus: 'discovered'`) so tracks are immediately playable and searchable via `tracks_fts`.
  - **Phase 2 (`BackgroundEnrichmentManager`)**: Enriches discovered tracks in bounded worker batches with strict **Embedded-First** metadata and lyrics priority (skipping `.nfo`/`.cue`/`.info.json` metadata sidecars when embedded tags are complete and skipping `.lrc`/`.txt` sidecars when embedded lyrics exist), pre-populates `track_lyrics_cache`, parses `artist.nfo`/`artist.jpg`, caches original and `ffmpeg`-resized (`256px`, `512px`) cover art, optionally fills missing tags/covers/artist bios via polite rate-limited MusicBrainz & Cover Art Archive fallback (asking with embedded release, release group, barcode, recording or ISRC identifiers before searching by name; afterwards `packages/scanner/src/album-matcher.ts` compares the complete track list of each album by title, length and position and adopts a release only when it clearly fits) (`packages/scanner/src/online-metadata.ts` with SSRF checks when `metadata.lookup_enabled` is enabled), respects per-entity `metadataLockedFields`, and supports on-demand priority enrichment (`prioritizeTrack`) when a track is streamed.
  - **Audio Feature & Waveform Analyzer (`BackgroundAnalysisManager`)**: Extracts BPM, musical key/scale, LUFS loudness, mood descriptors, 24-dimensional unit `L2` embeddings, and 64-bin normalized `waveformPeaks` inside an isolated worker subprocess (`analyzer-worker`).

### 4. `@sonora/subsonic`

- **Responsibility**: Implements the OpenSubsonic `v1.16.1` compatibility layer (`/rest/*`) in JSON, JSONP, and XML formats across browsing, directory hierarchy (`getIndexes`/`getMusicDirectory`), playlists, play queue sync (`getPlayQueue`/`savePlayQueue`), structured/LRC lyrics, similarity, scan control, and `apiKeyAuthentication`.

### 5. `@sonora/server`

- **Responsibility**: Fastify HTTP application exposing:
  - `GET /healthz`: Minimal liveness check (`{ status: "ok", appName }`).
  - `/api/setup/*`, `/api/auth/*`, & `/api/admin/*`: First-run setup lock, Argon2id password auth, HttpOnly cookie + `X-Sonora-Session` header sessions, rate limiting, user/invite & per-user library access administration (`GET/PUT /api/admin/users/:id/libraries`), and hashed API keys.
  - `/api/stream/:trackId` (`?download=1`) & `/api/v1/tracks/:id/render`: Authenticated HTTP `206` Range streaming, per-user library access checks, original file download, on-demand Phase-2 enrichment prioritization, and bounded `ffmpeg` transcoding/effect rendering with on-disk LRU caches.
  - `/api/v1/*` & `/api/v1/openapi.json`: Native REST API organized into domain route modules (`packages/server/src/api-v1/{shared,catalog-routes,collections-routes,playlists-routes,user-media-routes,jam-routes,admin-routes}.ts`) covering catalog browsing with per-user library scoping, `:ro`-safe metadata overlay editing with field locks, curated collections, discovery hubs, track/album/artist/genre/decade radios, Sonic Journey, M3U/M3U8 import/export, and generated OpenAPI 3.1 specification.
  - `LibrarySyncService` (`packages/server/src/library-sync.ts`) & `WebhookDispatcher` (`packages/server/src/webhooks.ts`): Automatic discovery of mounted audio volumes (`/music`, `EXTRA_MEDIA_ROOTS`, `/media`, `/mnt`), startup auto-registration (`AUTO_CREATE_DEFAULT_LIBRARY`), debounced native `fs.watch` triggers, periodic rescan scheduling, and SSRF-protected outbound HMAC-SHA256 webhook delivery (`track.play`, `track.scrobble`, `scan.completed`).
  - `SpokenService` (`packages/server/src/spoken/*`, `/api/v1/spoken/*`): Podcasts and audiobooks, apart from the music catalog. `PodcastFeeds` reads followed feeds hourly with conditional requests and a tolerant RSS reader of its own; `PodcastDirectory` searches Apple's open directory; `librivox.ts` searches and opens free audiobooks at the Internet Archive; `AudiobookShelf` keeps the books in line with `AUDIOBOOKS_ROOT` or the folder picked in the app (`spoken.audiobook_folder`), which every music scan leaves out. Sound from the web is relayed with `Range` support and never stored.
  - `/rest/*`: OpenSubsonic protocol routes.
  - `/dlna/*` (`packages/server/src/dlna.ts`): UPnP `MediaServer:1` (`DMS-1.50`) HTTP/SOAP/GENA (`SUBSCRIBE`/`UNSUBSCRIBE`) + SSDP UDP multicast discovery (`239.255.255.250`) filtering virtual Docker/VPN interfaces, LAN-restricted access guard, 6-branch `ContentDirectory:1` tree (`1. Playlists`, `2. Lossless Archiv`, `3. Nach Audio-Qualität` incl. DSD `.dsf`/`.dff`, `4. Flags & Status` incl. FFT spectral brickwall upsampling detection, `5. DJ-Remixe & Edits` separated by BPM/Set-Tag, `6. Ordnerstruktur`), and seekable DLNA audio/cover streaming.

### 6. `@sonora/web`

- **Responsibility**: Mobile-first German React 19 + TanStack Query PWA with CSS variable design tokens v2 (`docs/architecture/design-system.md`), Light/Dark WCAG AA palettes, decoupled playback clock (`PlayerTimeContext`), Web Audio DSP with **10-band parametric EQ (`32 Hz–16 kHz` + 10 EQ presets)** & **12 Studio FX presets**, **64-bin `WaveformSeekbar`**, **ReplayGain modes (`Aus`/`Titel`/`Album`)**, **Playback Speed (`0.5×–2.0×`)**, cross-device playback resume, multi-library switcher, folder browser (`Ordner`), format filter chips in `TitlesView`, curated collections (`Sammlungen`), discovery hubs, artist/genre/decade radios, Sonic Journey, M3U/M3U8 import & export, `:ro`-safe `MetadataEditSheet`, PWA offline audio cache (`sonora-offline-audio-v1`), unified **Party & Remote** view (zero duplicate navigation paths), mobile bottom tab bar, first-run multi-volume onboarding wizard, and modular admin console (`DlnaSection`, `WebhooksSection`, `ScanRunsSection`).
