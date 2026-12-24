# Third-Party Dependencies & License Compliance (`AGPL-3.0-only`)

Sonora is distributed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)** (see [`LICENSE`](./LICENSE) and [ADR 0002](./docs/adr/0002-agplv3-license.md)).

Every direct and transitive production dependency in the monorepo has been audited for compatibility with `AGPL-3.0-only`. In CI (`license-checker`), permissive licenses (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `0BSD`, `BlueOak-1.0.0`, `CC0-1.0`, `CC-BY-4.0`, `Unlicense`), `MPL-2.0`, `Python-2.0`, `Apache-2.0` (compatible with GPLv3/AGPLv3 under FSF & SPDX guidelines), and `AGPL-3.0-only` / `AGPL-3.0-or-later` are permitted.

---

## 1. Runtime Dependencies

| Package                 | Version     | SPDX License | AGPL-3.0 Compatible | Purpose in Sonora                                                  |
| :---------------------- | :---------- | :----------- | :------------------ | :----------------------------------------------------------------- |
| `@fastify/cookie`       | `^11.1.5`   | `MIT`        | Yes                 | Cookie parsing and signing for `sonora_session` (`@sonora/server`) |
| `@fastify/static`       | `^11.0.0`   | `MIT`        | Yes                 | Static asset serving for the compiled `@sonora/web` PWA            |
| `@noble/hashes`         | `^2.4.0`    | `MIT`        | Yes                 | Audited RFC 9106 Argon2id password hashing (`@sonora/server`)      |
| `@tanstack/react-query` | `^5.105.0`  | `MIT`        | Yes                 | Client-side API caching and state synchronization (`@sonora/web`)  |
| `better-sqlite3`        | `^13.0.3`   | `MIT`        | Yes                 | Synchronous SQLite driver with WAL & FTS5 (`@sonora/db`)           |
| `fastify`               | `^5.12.7`   | `MIT`        | Yes                 | HTTP server and structured Pino logging (`@sonora/server`)         |
| `motion`                | `^12.23.24` | `MIT`        | Yes                 | UI animation utilities (`@sonora/web`)                             |
| `music-metadata`        | `^12.3.3`   | `MIT`        | Yes                 | Pure-JavaScript audio tag & cover art parser (`@sonora/scanner`)   |
| `react`                 | `^19.0.1`   | `MIT`        | Yes                 | UI component library (`@sonora/web`)                               |
| `react-dom`             | `^19.0.1`   | `MIT`        | Yes                 | DOM renderer for React 19 (`@sonora/web`)                          |
| `zod`                   | `^4.6.7`    | `MIT`        | Yes                 | Runtime schema validation and OpenAPI generation (`@sonora/core`)  |

---

## 2. Development & Build Dependencies

| Package                 | Version    | SPDX License | AGPL-3.0 Compatible | Purpose in Sonora                           |
| :---------------------- | :--------- | :----------- | :------------------ | :------------------------------------------ |
| `@eslint/js`            | `^10.0.1`  | `MIT`        | Yes                 | ESLint core rules                           |
| `@tailwindcss/vite`     | `^4.3.3`   | `MIT`        | Yes                 | Tailwind CSS v4 Vite compilation (build)    |
| `@types/better-sqlite3` | `^9.6.0`   | `MIT`        | Yes                 | TypeScript definitions for `better-sqlite3` |
| `@types/node`           | `^22.14.0` | `MIT`        | Yes                 | TypeScript definitions for Node.js 22       |
| `@types/react`          | `^19.3.0`  | `MIT`        | Yes                 | TypeScript definitions for React 19         |
| `@types/react-dom`      | `^19.3.0`  | `MIT`        | Yes                 | TypeScript definitions for React DOM 19     |
| `@vitejs/plugin-react`  | `^6.1.1`   | `MIT`        | Yes                 | React 19 Vite compiler plugin (build)       |
| `autoprefixer`          | `^10.4.21` | `MIT`        | Yes                 | CSS vendor prefixing                        |
| `esbuild`               | `^0.25.0`  | `MIT`        | Yes                 | Fast TypeScript/JS bundler used by Vite/tsx |
| `eslint`                | `^10.14.0` | `MIT`        | Yes                 | Static code analysis                        |
| `prettier`              | `^3.9.10`  | `MIT`        | Yes                 | Code formatting                             |
| `tailwindcss`           | `^4.3.3`   | `MIT`        | Yes                 | Utility CSS compiler                        |
| `tsx`                   | `^4.21.0`  | `MIT`        | Yes                 | TypeScript execution for local development  |
| `typescript`            | `^5.8.2`   | `Apache-2.0` | Yes                 | TypeScript compiler (`tsc -b`)              |
| `typescript-eslint`     | `^8.72.1`  | `MIT`        | Yes                 | TypeScript ESLint parser and rules          |
| `vite`                  | `^8.3.0`   | `MIT`        | Yes                 | Frontend bundler (`@sonora/web` build step) |
| `vitest`                | `^5.0.5`   | `MIT`        | Yes                 | Unit and integration test runner            |

---

## 3. Bundled Fonts

| Font          | Version (Fontsource) | SPDX License | AGPL-3.0 Compatible | Purpose in Sonora                                                                                                                  |
| :------------ | :------------------- | :----------- | :------------------ | :--------------------------------------------------------------------------------------------------------------------------------- |
| `Inter`       | `5.3.2` (variable)   | `OFL-1.1`    | Yes                 | UI body text, self-hosted in `packages/web/public/fonts` (Latin subset); license text in `OFL-Inter.txt`; no external font request |
| `Inter Tight` | `5.3.1` (variable)   | `OFL-1.1`    | Yes                 | Display headings of the Studio design; license text in `OFL-InterTight.txt`                                                        |

---

## 4. External System Binaries

| Binary               | Invocation Method                                                                                          | License                                  | Notes                                                                                                                            |
| :------------------- | :--------------------------------------------------------------------------------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `ffmpeg` / `ffprobe` | External subprocess (`child_process.spawn` with `shell: false`)                                            | `LGPL-2.1-or-later` / `GPL-2.0-or-later` | Installed in the container OS (`apt-get install ffmpeg`) and invoked strictly over process boundaries (`stdout`/`stderr` pipes). |
| `ollama` (optional)  | Separate container of the Compose stack, HTTP only (OpenAI-compatible `/v1/chat/completions`, `/api/pull`) | `MIT` (model `gemma4:e2b`: `Apache-2.0`) | Not bundled or linked; Sonora asks Ollama to download the model. Sonora talks to it via native `fetch` over the local network.   |

---

## 5. Demo Videos

The videos in `docs/videos` show and play music that is not part of Sonora. It is dedicated to the public domain and is not shipped in the Docker image.

| Work                                                                                                            | Artist          | License   | Use                                                         |
| :-------------------------------------------------------------------------------------------------------------- | :-------------- | :-------- | :---------------------------------------------------------- |
| [Winter Lofi](https://freemusicarchive.org/music/holiznacc0/winter-lofi)                                        | HoliznaCC0      | `CC0-1.0` | Music of the explainer video ("Winter Blues"), demo library |
| [Spring at last (LOFI TAPE)](https://freemusicarchive.org/music/holiznacc0/spring-at-last-lofi-tape)            | HoliznaCC0      | `CC0-1.0` | Demo library                                                |
| [Power Pop!](https://freemusicarchive.org/music/holiznacc0/power-pop)                                           | HoliznaCC0      | `CC0-1.0` | Music of the marketing video ("Retro Synths"), demo library |
| [Only In The Milky Way Part 1](https://freemusicarchive.org/music/holiznacc0/only-in-the-milky-way-part-1)      | HoliznaCC0      | `CC0-1.0` | Demo library                                                |
| [Amethyst - Chiptunes!](https://freemusicarchive.org/music/holiznacc0/amethyst-chiptunes)                       | HoliznaCC0      | `CC0-1.0` | Demo library                                                |
| [City Slacker](https://freemusicarchive.org/music/holiznacc0/city-slacker)                                      | HoliznaCC0      | `CC0-1.0` | Demo library                                                |
| [Forager](https://freemusicarchive.org/music/holiznacc0/forager)                                                | HoliznaCC0      | `CC0-1.0` | Demo library                                                |
| [Gamer Beats!](https://freemusicarchive.org/music/holiznacc0/gamer-beats)                                       | HoliznaCC0      | `CC0-1.0` | Demo library                                                |
| [Gamer Soundtrack : Beginnings](https://freemusicarchive.org/music/holiznacc0/gamer-soundtrack-beginnings)      | HoliznaCC0      | `CC0-1.0` | Demo library                                                |
| [The Open Goldberg Variations](https://freemusicarchive.org/music/Kimiko_Ishizaka/The_Open_Goldberg_Variations) | Kimiko Ishizaka | `CC0-1.0` | Demo library                                                |
| [It's time for adventure !](https://freemusicarchive.org/music/Komiku/Its_time_for_adventure_)                  | Komiku          | `CC0-1.0` | Demo library                                                |
| [Helice Awesome Dance Adventure !!](https://freemusicarchive.org/music/Komiku/Helice_Awesome_Dance_Adventure_)  | Komiku          | `CC0-1.0` | Demo library                                                |

The narration of the explainer video is AI-generated with [Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign) (`Apache-2.0`). The voice was designed from a text description and does not imitate a real person.
