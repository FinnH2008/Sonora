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

- **Responsibility**: Single-source project name (`DEFAULT_APP_NAME = 'Sonora'`), environment configuration schema (`EnvConfigSchema`), domain schemas (`zod`), and typed error hierarchy (`SonoraError`, `ConfigError`, `DatabaseError`, `ValidationError`, `NotFoundError`, `AuthError`, `ForbiddenError`).
- **Constraints**: Zero I/O, zero filesystem or network dependencies.

### 2. `@sonora/db`

- **Responsibility**: Manages the `better-sqlite3` connection (WAL mode, `foreign_keys = ON`), forward-only numbered SQL migrations (`packages/db/migrations/*.sql`), full-text search index (`tracks_fts`), and typed repository slices (`packages/db/src/repositories/{shared,auth-admin-repos,catalog-playlist-repos,discovery-repos,media-stats-repos,jam-repos}.ts`) composed via `createRepositories(db)` using parameterized queries exclusively.

### 3. `@sonora/scanner`

- **Responsibility**: Walks configured library roots asynchronously (`walkLibraryAudioFiles`) without blocking the HTTP event loop (`setImmediate` yields). Validates every path against path traversal (`resolveSafeMediaPath`) and symlink loops (canonical `realpath` set tracking), parses tags via `music-metadata` across FLAC, MP3, AAC/M4A, Ogg Vorbis, Opus, and WAV, caches original and `ffmpeg`-resized (`256px`, `512px`) cover artwork, and performs incremental rescans using `(file_mtime_ms, file_size_bytes, file_hash_sha256)` to detect added, updated, moved, and soft-deleted tracks with per-file error reporting in `scan_runs`.

### 4. `@sonora/subsonic`

- **Responsibility**: Implements the OpenSubsonic `v1.16.1` compatibility layer (`/rest/*`) in JSON, JSONP, and XML formats across browsing, directory hierarchy (`getIndexes`/`getMusicDirectory`), playlists, play queue sync (`getPlayQueue`/`savePlayQueue`), structured/LRC lyrics, similarity, scan control, and `apiKeyAuthentication`.

### 5. `@sonora/server`

- **Responsibility**: Fastify HTTP application exposing:
  - `GET /healthz`: Minimal liveness check (`{ status: "ok", appName }`).
  - `/api/setup/*`, `/api/auth/*`, & `/api/admin/*`: First-run setup lock, Argon2id password auth, HttpOnly cookie sessions, rate limiting, user/invite administration, and hashed API keys.
  - `/api/stream/:trackId` & `/api/v1/tracks/:id/render`: Authenticated HTTP Range streaming and bounded `ffmpeg` transcoding/effect rendering with on-disk LRU caches.
  - `/api/v1/*` & `/api/v1/openapi.json`: Native REST API organized into domain route modules (`packages/server/src/api-v1/{shared,catalog-routes,playlists-routes,user-media-routes,jam-routes,admin-routes}.ts`) and generated OpenAPI 3.1 specification.
  - `LibrarySyncService` (`packages/server/src/library-sync.ts`): Automatic discovery of mounted audio volumes (`/music`, `EXTRA_MEDIA_ROOTS`, `/media`, `/mnt`), startup auto-registration (`AUTO_CREATE_DEFAULT_LIBRARY`), debounced native `fs.watch` triggers, and configurable periodic rescan scheduling.
  - `/rest/*`: OpenSubsonic protocol routes.

### 6. `@sonora/web`

- **Responsibility**: Mobile-first German React 19 + TanStack Query PWA with CSS variable design tokens v2 (`docs/architecture/design-system.md`), Light/Dark WCAG AA palettes, decoupled playback clock (`PlayerTimeContext`), Web Audio DSP & 10-band parametric EQ engine, cross-device playback resume, multi-library switcher & folder browser (`Ordner`), separated Party Mode (`party`) and Admin Remote (`remote`) views (`views/jam/{JamLobby,PartyGuestMobileView}.tsx`), mobile bottom tab bar, first-run multi-volume onboarding wizard, and admin console.
