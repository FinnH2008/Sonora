# Contributing to Sonora

Thank you for contributing to **Sonora**. All contributors must adhere to our engineering charter in [`AGENTS.md`](./AGENTS.md) and our [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

---

## 1. Monorepo Architecture (`pnpm` Workspaces)

| Package            | Path                | Responsibility                                                                                                                          |
| :----------------- | :------------------ | :-------------------------------------------------------------------------------------------------------------------------------------- |
| `@sonora/core`     | `packages/core`     | Single-source constants (`DEFAULT_APP_NAME`), `EnvConfigSchema`, Zod domain/API schemas, OpenAPI 3.1 generator, `SonoraError` hierarchy |
| `@sonora/db`       | `packages/db`       | `better-sqlite3` connection factory (`WAL`, `foreign_keys = ON`), forward-only transactional SQL migrations, parameterized repositories |
| `@sonora/scanner`  | `packages/scanner`  | Incremental directory walker, `music-metadata` tag parser, `ffmpeg` cover art resize, synthetic CC0 WAV fixture generator               |
| `@sonora/subsonic` | `packages/subsonic` | Pure OpenSubsonic (`v1.16.1`) XML & JSON response serializer and domain-to-Subsonic mappers                                             |
| `@sonora/server`   | `packages/server`   | Fastify HTTP server, Argon2id auth, REST API v1, HTTP 206 Range streaming, `ffmpeg` transcoding + LRU cache, `/rest/*` routes           |
| `@sonora/web`      | `packages/web`      | React 19 + Vite PWA, hand-built studio design system, deterministic queue reducer, HTML5 `<audio>` + Web Audio ReplayGain player        |

---

## 2. Local Development Setup

### Prerequisites

- **Node.js**: `>= 22.0.0`
- **Package Manager**: `pnpm` (`corepack enable`)
- **Audio Binary**: `ffmpeg` and `ffprobe` installed on `PATH`

### Running Locally

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

---

## 3. Engineering & Security Rules (`AGENTS.md`)

1. **Plan First**: Before writing code for any non-trivial change, write a short plan (files, data flow, risks, tests) and wait for review.
2. **One Concern Per Commit**: Use Conventional Commit messages (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`). Never touch unrelated files.
3. **Strict Type & Error Discipline**:
   - No non-null assertions (`!`) or untyped errors (`throw new Error(...)`) in production code.
   - Always throw typed subclasses of `SonoraError` (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `RateLimitError`).
4. **Security by Default**:
   - Parameterized SQLite queries only (`db.prepare(...)` with `?` placeholders).
   - Never pass user or file paths to a shell (`child_process.spawn` with `shell: false` only).
   - Canonicalize and verify path containment with `fs.realpathSync` / `resolveSafeMediaPath`.
5. **Dependency Governance (`AGPL-3.0-only`)**:
   - Do not add a new dependency without naming its SPDX license (must be compatible with `AGPL-3.0-only`), explaining why Node.js built-ins or existing packages are insufficient, and adding it to [`THIRD-PARTY.md`](./THIRD-PARTY.md).
6. **Tests & Synthetic Audio Fixtures**:
   - Every feature requires unit and HTTP integration tests (`vitest`).
   - Test audio files must be generated in code via `writeSyntheticAudioFile` (`@sonora/scanner`) or licensed under CC0—never commit copyrighted music.

---

## 4. Quality Gates (Required Before Every PR)

All five checks must pass with zero errors or warnings before a change is merged:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```
