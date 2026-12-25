# AGENTS.md — Sonora Engineering Charter

Project: **Sonora**, an open-source (`AGPL-3.0-only`), self-hosted, multi-user audio streaming server with a mobile-first German PWA, Web Audio DSP, Party/Jam Mode, and OpenSubsonic (`v1.16.1`) API compatibility. Audio only.

## Architecture & Package Boundaries (ADRs 0001–0009)

- **Monorepo**: `pnpm` workspaces (`packages/*`).
- **`@sonora/core`**: Single-source constants (`DEFAULT_APP_NAME`), `EnvConfigSchema`, Zod domain/API schemas, OpenAPI 3.1 generator, built-in DSP presets, and `SonoraError` hierarchy. Zero I/O.
- **`@sonora/db`**: Synchronous SQLite via `better-sqlite3` (`WAL`, `busy_timeout`, `foreign_keys = ON`), forward-only SQL migrations (`packages/db/migrations/*.sql`), FTS5 `tracks_fts`, and parameterized repository slices (`packages/db/src/repositories/*`). Never run DDL (`ALTER TABLE`) outside migrations.
- **`@sonora/scanner`**: Non-blocking filesystem walker (`setImmediate` yields), symlink/path-traversal protection (`realpathSync`), `music-metadata`, `ffmpeg` cover resizing, 24-D background audio analysis (`analyzer-worker`), and synthetic CC0 WAV fixtures (`writeSyntheticAudioFile`).
- **`@sonora/subsonic`**: Pure OpenSubsonic (`v1.16.1`) XML/JSON serializer and domain mappers (`apiKeyAuthentication` + Argon2id password auth; never store reversible passwords or accept legacy MD5 `t+s`).
- **`@sonora/server`**: Fastify 5 HTTP server, Argon2id/SHA-256 auth, HTTP `206` Range streaming, `ffmpeg` on-the-fly transcoding & effect rendering with bounded concurrency/LRU caches, Jam/Party SSE engine, and static serving of `@sonora/web` (`packages/web/dist`).
- **`@sonora/web`**: React 19 + Vite + TanStack Query mobile-first PWA (Vite root `packages/web`, static assets in `packages/web/public`), Design System v3 (`design.md`, `docs/architecture/design-system.md`), Web Audio DSP with iOS PWA background fallback (`docs/pwa-limits.md`).
- **Delivery**: Multi-stage Docker image (`node:22-bookworm-slim` + `ffmpeg`, non-root `node` user) storing SQLite/caches in `/data` and mounting master music libraries read-only (`:ro`) at `/music`.

## Working Rules

1. **Plan First**: Before editing code for any non-trivial feature, schema change, security fix, or multi-package refactor, present a concise plan (affected files, data flow/migrations, risks, tests) and wait for user approval.
2. **Small, Reviewable Steps & Subagent Audits**: Keep one concern per commit using Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`) and never touch unrelated files. Before major releases or cross-cutting fixes, use parallel read-only subagents to audit Security, Media/Performance, Frontend/PWA, and Docker/Docs.
3. **Workspace & Dependency Governance (`AGPL-3.0-only`)**:
   - Every `@sonora/*` package MUST declare all runtime imports in its own `packages/<name>/package.json` (`dependencies`)—never rely on root hoisting. Keep shared dependency versions aligned across `package.json` and workspace packages, and keep root `package.json` `"private": true` cleanly separated from dev tooling.
   - Never add a new dependency without naming it, verifying `AGPL-3.0-only` compatibility, justifying why Node.js built-ins or existing deps are insufficient, and updating `THIRD-PARTY.md`.
4. **Tests Are Part of the Task**: Every feature, endpoint, bug fix, or security rule requires Vitest unit and/or HTTP integration tests (`writeSyntheticAudioFile` or CC0 audio only—never copyrighted music). When touching Docker/UI/browser flows, ensure OpenAPI snapshots (`docs/api/openapi.v1.json`) and end-to-end verification match reality.
5. **Quality Gates Before Saying "Done"**: Run and report exact outputs of all 5 checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`. When packaging or workspace deps change, also verify the production Node entrypoint (`node packages/server/dist/bin.js` / Docker runtime stage without devDependencies).
6. **Error, Lifecycle & Performance Discipline**:
   - No `!`, `any`, or untyped `throw new Error(...)` in production code; throw `SonoraError` subclasses (`ConfigError`, `DatabaseError`, `ValidationError`, `AuthError`, `ForbiddenError`, `NotFoundError`, `RateLimitError`, `RangeNotSatisfiableError`) and log via Fastify/Pino with token/header redaction.
   - Never block HTTP handlers or the Node event loop with full-table JS scans, N+1 queries, long sync FS syscalls, or synchronous background-analysis awaits. Use SQL filtering/pagination, batched transactions, bounded queues, backpressure, timeouts, and size-capped LRU cache eviction.
   - Shutdown cleanly (`SIGINT`/`SIGTERM`): pause/abort scanners, analyzers, SSE streams, and `ffmpeg` child processes (`shell: false`) before calling `db.close()`. Assume `/music` (`MEDIA_ROOT`) can be read-only (`:ro`).
7. **Security & Self-Hosted LAN/Proxy Discipline**:
   - Parameterized SQL queries only; Argon2id + SHA-256 hashed session/API/invite tokens; constant-time comparisons; IP rate limiting and account lockout across both REST (`/api/*`) and OpenSubsonic (`/rest/*`) auth paths.
   - Canonicalize filesystem paths with `fs.realpathSync` **before** prefix blacklists or containment checks. Validate external URLs (e.g., ListenBrainz, Ollama, LRCLIB) against SSRF and never return secrets (`ai.api_key`, tokens) unredacted on `GET`.
   - Support both TLS reverse proxies (`TRUST_PROXY=true`) and plain-HTTP LAN/CasaOS setups safely: document `Secure`-cookie / HSTS implications explicitly and never assume HTTPS-only browser APIs (`navigator.clipboard`, `beforeinstallprompt`) without safe fallbacks.
8. **Frontend, PWA & German Localization (`@sonora/web`)**:
   - Wrap views/lazy routes in React Error Boundaries, keep UI copy consistently German (`<html lang="de">`, no DE/EN mix), align placeholders with container defaults (`/music` vs `/data`), ensure touch targets/mobile action controls work without hover, and keep assets self-contained in `packages/web/public` (zero external font/CDN requests).
9. **Single-Source Config & Zero Dead Remnants**: Keep app branding (`DEFAULT_APP_NAME` + `EnvConfigSchema`) and env validation centralized in `@sonora/core`, keep `.env.example` synced, and remove stale template/demo leftovers rather than shipping contradictory UI or routes.
10. **Docs & OpenAPI Sync**: Update `docs/`, `README.md`, `CHANGELOG.md`, and `docs/api/openapi.v1.json` in the same commit as behavior changes—never document unimplemented features or stale versions.
    - **Neuigkeiten in der App:** Every change people can notice gets a version bump and an entry in `packages/web/src/features/news/news.ts`, in plain German, with `demo` or `place` where it can be shown. The app opens this list after each update. The version lives in all `package.json` files and `APP_VERSION` (`@sonora/core`); tests fail when version, changelog and news disagree. The Windows app uses the same version number.
11. **Clarify Ambiguity**: Ask one precise question instead of guessing unrequested features, endpoints, or security trade-offs.
