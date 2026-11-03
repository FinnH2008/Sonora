# AGENTS.md — Sonora Engineering Charter

Project: **Sonora**, an open-source (`AGPL-3.0-only`), self-hosted, multi-user music streaming server with a mobile-first PWA and OpenSubsonic API compatibility. Audio only.

## Approved Stack (ADR 0001)

- **Monorepo**: `pnpm` workspaces (`@sonora/core`, `@sonora/db`, `@sonora/scanner`, `@sonora/subsonic`, `@sonora/server`, `@sonora/web`).
- **Backend**: TypeScript, Node.js 22, Fastify (`@sonora/server`), SQLite via `better-sqlite3` with SQL migrations (`@sonora/db`), `zod` for runtime validation (`@sonora/core`), `ffmpeg` called as an external binary (`@sonora/scanner`).
- **Frontend**: TypeScript, React 19, Vite, TanStack Query, hand-built design system (`@sonora/web`).
- **Delivery**: Single multi-stage Docker image (`node:22-bookworm-slim` + `ffmpeg`, non-root user); `@sonora/server` serves the built `@sonora/web` PWA statically.

## Working Rules

1. **Plan first**: Before writing code, write a short plan (files, data flow, risks, tests) and wait for approval.
2. **Small, reviewable steps**: One concern per commit, conventional commit messages. Never touch unrelated files.
3. **Dependency governance**: No new dependency without naming it, its license (must be AGPL-compatible), and why the standard library or an existing dependency is not enough.
4. **Tests are part of the task**: Unit tests for logic, integration tests for HTTP endpoints, no feature without tests. Test audio fixtures must be generated in code or CC0, never copyrighted music.
5. **Quality gates before saying "done"**: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`. Report the output.
6. **Error and config discipline**: No non-null assertions (`!`) or untyped errors in production code; use typed error classes (`SonoraError` hierarchy) and central Fastify error handling with structured Pino logging. No secrets or absolute paths in the repository; configuration via environment variables and `.env.example`.
7. **Security by default**: Parameterized SQL queries only, Argon2id for passwords, hashed API keys and session tokens, rate limiting on auth, path-traversal protection for every file path, validate all input.
8. **Clarify ambiguity**: If requirements are ambiguous, ask one precise question instead of guessing. Do not invent features, endpoints, or config that were not requested.
9. **Document as you go**: Update `docs/` (architecture, API, decisions as short ADRs) in the same commit as the code change.
10. **Single-source project name**: Keep the project name configurable in one place (`DEFAULT_APP_NAME` + `EnvConfigSchema` in `@sonora/core`), never hard-coded across files.
