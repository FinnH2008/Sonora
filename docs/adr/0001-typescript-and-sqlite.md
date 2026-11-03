# ADR 0001: End-to-End TypeScript Monorepo and SQLite (`better-sqlite3`)

- **Status**: Accepted
- **Date**: 2026-10-31

## Context

`AGENTS.md` originally specified a Rust (`Axum`, `Tokio`, `SQLx`) backend paired with a TypeScript/React frontend. However, the Google AI Studio execution sandbox runs a Node.js 22 Linux container (`v22.23.4`) without a Rust (`cargo` / `rustc`) toolchain, and requires the live application to serve HTTP traffic on port 3000.

We also needed to verify whether the native `better-sqlite3` addon and `ffmpeg` binary run inside the AI Studio sandbox without a C++ compiler (`g++` is not installed).

## Verification Findings in Sandbox

1. **`better-sqlite3`**: Installed `better-sqlite3@^13.0.3` and executed an in-memory query (`SELECT 1 AS ok`). Prebuilt Linux x64 binaries for Node 22 load and execute natively without requiring `g++`.
2. **`ffmpeg`**: Verified `/usr/bin/ffmpeg` (`ffmpeg version 4.4.2`) is pre-installed and executable directly in the sandbox.
3. **`pnpm`**: Enabled via `corepack enable` (`pnpm 12.16.1`).

## Decision

1. Use an end-to-end **TypeScript (`pnpm` workspace)** architecture across six packages:
   - `@sonora/core` (Zod schemas, single-source config, domain types, typed errors; zero I/O)
   - `@sonora/db` (`better-sqlite3` single driver, forward-only SQL migrations, typed repositories)
   - `@sonora/scanner` (library scanner, tag parser, path-traversal protection, cover cache)
   - `@sonora/subsonic` (OpenSubsonic `/rest` API compatibility layer)
   - `@sonora/server` (Fastify HTTP server, auth, streaming/transcoding, `/api/v1` + OpenAPI 3.1)
   - `@sonora/web` (Vite + React 19 + TanStack Query mobile-first PWA)
2. Standardize on **`better-sqlite3`** as the single synchronous SQLite driver across development, tests (`:memory:`), and the production Docker image.

## Consequences

- **Positive**: Shared domain types and Zod validation schemas between `@sonora/core`, `@sonora/server`, and `@sonora/web`; deterministic synchronous SQLite transactions; sub-second test execution in Vitest; native execution in the AI Studio preview on port 3000.
- **Negative**: CPU-bound audio tag parsing and filesystem scans must yield to the Node.js event loop so HTTP requests are never blocked during background library scans.
