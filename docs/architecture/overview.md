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
  Subsonic --> DB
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

- **Responsibility**: Implements the OpenSubsonic `/rest/*` compatibility layer in both JSON and XML formats, authenticating via the `apiKeyAuthentication` OpenSubsonic extension.

### 5. `@sonora/server`

- **Responsibility**: Fastify HTTP application exposing:
  - `GET /healthz`: Minimal liveness check (`{ status: "ok", appName }`).
  - `/api/setup/*` & `/api/v1/auth/*`: First-run setup lock, Argon2id password auth, HttpOnly cookie sessions, rate limiting, and hashed API keys.
  - `/api/stream/:trackId`: Authenticated HTTP Range streaming and bounded `ffmpeg` transcoding with on-disk LRU cache.
  - `/api/v1/*` & `/api/v1/openapi.json`: Native REST API organized into domain route modules (`packages/server/src/api-v1/{shared,catalog-routes,playlists-routes,user-media-routes,jam-routes,admin-routes}.ts`) and generated OpenAPI 3.1 specification.
  - `/rest/*`: OpenSubsonic protocol routes.

### 6. `@sonora/web`

- **Responsibility**: Mobile-first React 19 + TanStack Query PWA with CSS variable design tokens v2 (`docs/architecture/design-system.md`), decoupled playback clock (`PlayerTimeContext`), Web Audio DSP & 10-band parametric EQ engine, separated Party Mode (`party`) and Admin Remote (`remote`) views (`views/jam/{JamLobby,PartyGuestMobileView}.tsx`), mobile bottom tab bar, gapless/preload playback engine with Media Session API, first-run onboarding wizard, library browser (`TitlesView`, `CatalogViews`), and admin console.
