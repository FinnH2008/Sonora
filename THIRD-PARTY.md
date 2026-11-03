# Third-Party Dependencies & License Compliance (`AGPL-3.0-only`)

Sonora is distributed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** (see [`LICENSE`](./LICENSE) and [ADR 0002](./docs/adr/0002-agplv3-license.md)).

Every direct runtime and development dependency in the monorepo has been audited for compatibility with `AGPL-3.0-only`. Permissive licenses (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `0BSD`) and `Apache-2.0` (compatible with GPLv3/AGPLv3 under FSF & SPDX guidelines) are permitted.

---

## 1. Runtime Dependencies

| Package                 | Version     | SPDX License   | AGPL-3.0 Compatible | Purpose in Sonora                                                  |
| :---------------------- | :---------- | :------------- | :------------------ | :----------------------------------------------------------------- |
| `@fastify/cookie`       | `^11.1.5`   | `MIT`          | Yes                 | Cookie parsing and signing for `sonora_session` (`@sonora/server`) |
| `@fastify/static`       | `^10.1.8`   | `MIT`          | Yes                 | Static asset serving for the compiled `@sonora/web` PWA            |
| `@google/genai`         | `^2.4.0`    | `Apache-2.0`   | Yes                 | Workspace environment template dependency                          |
| `@noble/hashes`         | `^2.4.0`    | `MIT`          | Yes                 | Audited RFC 9106 Argon2id password hashing (`@sonora/server`)      |
| `@tailwindcss/vite`     | `^4.3.3`    | `MIT`          | Yes                 | Tailwind CSS v4 Vite compilation (`@sonora/web`)                   |
| `@tanstack/react-query` | `^5.105.0`  | `MIT`          | Yes                 | Client-side API caching and state synchronization (`@sonora/web`)  |
| `@vitejs/plugin-react`  | `^6.1.1`    | `MIT`          | Yes                 | React 19 Vite compiler plugin (`@sonora/web`)                      |
| `better-sqlite3`        | `^13.0.3`   | `MIT`          | Yes                 | Synchronous SQLite driver with WAL & FTS5 (`@sonora/db`)           |
| `dotenv`                | `^17.2.3`   | `BSD-2-Clause` | Yes                 | Local `.env` file loader                                           |
| `express`               | `^4.21.2`   | `MIT`          | Yes                 | Workspace environment compatibility package                        |
| `fastify`               | `^5.12.7`   | `MIT`          | Yes                 | HTTP server and structured Pino logging (`@sonora/server`)         |
| `lucide-react`          | `^0.546.0`  | `ISC`          | Yes                 | Icon primitives (`@sonora/web`)                                    |
| `motion`                | `^12.23.24` | `MIT`          | Yes                 | UI animation utilities (`@sonora/web`)                             |
| `music-metadata`        | `^12.3.3`   | `MIT`          | Yes                 | Pure-JavaScript audio tag & cover art parser (`@sonora/scanner`)   |
| `react`                 | `^19.0.1`   | `MIT`          | Yes                 | UI component library (`@sonora/web`)                               |
| `react-dom`             | `^19.0.1`   | `MIT`          | Yes                 | DOM renderer for React 19 (`@sonora/web`)                          |
| `vite`                  | `^8.3.0`    | `MIT`          | Yes                 | Frontend bundler (`@sonora/web`)                                   |
| `zod`                   | `^4.6.7`    | `MIT`          | Yes                 | Runtime schema validation and OpenAPI generation (`@sonora/core`)  |

---

## 2. Development & Build Dependencies

| Package                 | Version    | SPDX License | AGPL-3.0 Compatible | Purpose in Sonora                           |
| :---------------------- | :--------- | :----------- | :------------------ | :------------------------------------------ |
| `@eslint/js`            | `^10.0.1`  | `MIT`        | Yes                 | ESLint core rules                           |
| `@types/better-sqlite3` | `^9.6.0`   | `MIT`        | Yes                 | TypeScript definitions for `better-sqlite3` |
| `@types/express`        | `^4.17.21` | `MIT`        | Yes                 | TypeScript definitions                      |
| `@types/node`           | `^22.14.0` | `MIT`        | Yes                 | TypeScript definitions for Node.js 22       |
| `@types/react`          | `^19.3.0`  | `MIT`        | Yes                 | TypeScript definitions for React 19         |
| `@types/react-dom`      | `^19.3.0`  | `MIT`        | Yes                 | TypeScript definitions for React DOM 19     |
| `autoprefixer`          | `^10.4.21` | `MIT`        | Yes                 | CSS vendor prefixing                        |
| `esbuild`               | `^0.25.0`  | `MIT`        | Yes                 | Fast TypeScript/JS bundler used by Vite/tsx |
| `eslint`                | `^10.14.0` | `MIT`        | Yes                 | Static code analysis                        |
| `prettier`              | `^3.9.10`  | `MIT`        | Yes                 | Code formatting                             |
| `tailwindcss`           | `^4.3.3`   | `MIT`        | Yes                 | Utility CSS compiler                        |
| `tsx`                   | `^4.21.0`  | `MIT`        | Yes                 | TypeScript execution for local development  |
| `typescript`            | `^5.8.2`   | `Apache-2.0` | Yes                 | TypeScript compiler (`tsc -b`)              |
| `typescript-eslint`     | `^8.72.1`  | `MIT`        | Yes                 | TypeScript ESLint parser and rules          |
| `vitest`                | `^5.0.5`   | `MIT`        | Yes                 | Unit and integration test runner            |

---

## 3. External System Binaries

| Binary               | Invocation Method                                               | License                                  | Notes                                                                                                                            |
| :------------------- | :-------------------------------------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `ffmpeg` / `ffprobe` | External subprocess (`child_process.spawn` with `shell: false`) | `LGPL-2.1-or-later` / `GPL-2.0-or-later` | Installed in the container OS (`apt-get install ffmpeg`) and invoked strictly over process boundaries (`stdout`/`stderr` pipes). |
