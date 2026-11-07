# ADR 0009: Modular API v1 Route and SQLite Repository Slices

- Status: accepted
- Date: 2026-11-07

## Context

`packages/server/src/api-v1.ts` (2,525 lines) and `packages/db/src/repositories.ts` (6,569 lines) had grown into monolithic single-file modules containing ~40 HTTP endpoints and 20 SQLite repository slices respectively. While their public TypeScript contracts (`registerApiV1Routes`, `paginateSortedItems`, `resolveCoverVariantPath`, `createRepositories`, `SonoraRepositories`) were well-defined, keeping all domains in two files made code navigation, review, and isolated maintenance harder.

## Decision

1. **Modularize `@sonora/server` REST v1 routes (`packages/server/src/api-v1/`)**:
   - `shared.ts`: `paginateSortedItems`, `resolveCoverVariantPath`, `RegisterApiV1RoutesOptions`, and `ApiV1RouteContext`.
   - `catalog-routes.ts`: OpenAPI `/api/v1/openapi.json`, artists, albums, tracks, audio features/similarity, lyrics, genres, FTS5 search, and cover art streaming.
   - `playlists-routes.ts`: track/album radio, mix builder, rule-based smart playlists, local-LLM AI playlists, and standard playlists.
   - `user-media-routes.ts`: track ratings, favorites, play history, listening stats, ListenBrainz scrobbling, and custom Web Audio presets.
   - `jam-routes.ts`: synchronized Jam sessions, SSE event stream, and QR Party Mode guest endpoints.
   - `admin-routes.ts`: media root directory browser, library management, synthetic CC0 demo seeding, scan control, system settings, and background analysis control.
   - `packages/server/src/api-v1.ts` remains the public entry facade wiring `ApiV1RouteContext` and re-exporting public helpers.

2. **Modularize `@sonora/db` SQLite repositories (`packages/db/src/repositories/`)**:
   - `shared.ts`: row interfaces, domain row mappers, JSON/validation helpers, and public input interfaces.
   - `auth-admin-repos.ts`: `roles`, `users`, `sessions`, `apiKeys`, `invitations`, `libraries`, `scanRuns`, `settings`, and `auditLog`.
   - `catalog-playlist-repos.ts`: FTS5 synchronization (`syncTrackFts`), `catalog`, `playlists`, `favorites`, and `playHistory`.
   - `discovery-repos.ts`: `audioFeatures`, `ratings`, `smartPlaylists`, `radio`, and `aiPlaylists`.
   - `media-stats-repos.ts`: `lyrics`, `scrobbling`, `stats`, and `audioPresets`.
   - `jam-repos.ts`: `jams` (collaborative sessions, invitations, suggestions, and Party Mode guest state).
   - `packages/db/src/repositories.ts` remains the public facade re-exporting all input types and composing `createRepositories(db)`.

## Consequences

- Zero breaking changes to `@sonora/server` or `@sonora/db` public exports, OpenAPI v1 specification, or runtime behavior.
- Each domain slice can be navigated, reviewed, and tested independently.
