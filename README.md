# Sonora

**Sonora** is an open-source (`AGPL-3.0-only`), self-hosted, multi-user audio streaming server with a Progressive Web App (PWA) and OpenSubsonic (`v1.16.1`) API compatibility. Audio only.

```
┌────────────────────────────────────────────────────────────────────────────┐
│                     Sonora Studio PWA & OpenSubsonic                       │
│  • 6-Step First-Run Onboarding Wizard + Mounted Volume Folder Picker       │
│  • Lossless HTTP 206 Range Streaming + On-the-Fly ffmpeg Transcoding       │
│  • Gapless HTML5 Audio Queue + Web Audio ReplayGain Normalization          │
│  • OpenSubsonic (/rest) Compatible with Amperfy, Symfonium, Feishin, DSub  │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 1. Quickstart (60 Seconds to First Track)

### Option A: Docker Compose (Recommended for Self-Hosting)

1. Clone the repository and place your audio files into `./music` (or set `MUSIC_HOST_PATH=/path/to/your/music` in `.env`):
   ```bash
   git clone https://github.com/FinnH2008/Sonora---Audio.git
   cd Sonora---Audio
   mkdir -p music data
   ```
2. Launch the server:
   ```bash
   docker compose up -d --build
   ```
3. Open **`http://localhost:3000`** in your browser:
   - Complete the **First-Run Onboarding Wizard** (create your administrator account, connect your `/music` folder, and start the scan).
   - Once the administrator account is created, `/api/setup` is permanently locked (`404 Not Found`).

### Option B: Local Node.js 22 Development

Prerequisites: **Node.js 22+**, **pnpm** (`corepack enable`), and **ffmpeg** on `PATH`.

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

Open **`http://localhost:3000`**.

---

## 2. Screenshots & Feature Tour

### First-Run Onboarding Wizard

![Sonora First-Run Onboarding Wizard](./docs/screenshots/onboarding-wizard.png)

### Studio Catalog & Gapless Queue Player

![Sonora Studio Catalog and Audio Player](./docs/screenshots/studio-player.png)

### 5-Tab Server Administration Console

![Sonora Server Administration Console](./docs/screenshots/admin-console.png)

| Area                               | Highlights                                                                                                                                                                                                                                                               |
| :--------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **First-Run Wizard**               | 6 guided steps: Welcome → Create Admin (live password strength meter) → Mounted Volume Browser (`MEDIA_ROOT`) → First Scan with live progress → Transcoding & Metadata defaults → PWA Home Screen Install guide.                                                         |
| **Catalog & FTS5 Search**          | Browse Albums (multi-disc aware), Artists (with featured credits), Genres, and instant SQLite FTS5 full-text search across tracks, albums, and artists.                                                                                                                  |
| **Studio Queue Player**            | Deterministic queue state machine (`Play Next`, `Add to Queue`, reorder, remove, shuffle, repeat), gapless next-track preloading, Web Audio ReplayGain normalization, Media Session lock-screen controls, and keyboard shortcuts (`Space`, `M`, `N`, `P`, `L`, `←`/`→`). |
| **Playlists, Favorites & History** | Multi-user playlists (private or public, atomic drag/button reordering), starred tracks/albums/artists, and automatic scrobble history.                                                                                                                                  |
| **OpenSubsonic API Keys**          | Generate per-device API keys (`snr_key_...`, stored as SHA-256) for native mobile/desktop clients (`Amperfy`, `Symfonium`, `Feishin`, `Supersonic`) or REST automation.                                                                                                  |
| **Admin Console**                  | Visual `MEDIA_ROOT` folder picker, incremental scanner control with per-file error inspector, user management & single-use 72h invitations, per-user API key revocation, server settings editor, and filterable security audit log.                                      |

---

## 3. Configuration Reference (`.env`)

All configuration is validated at startup via `EnvConfigSchema` in `@sonora/core`. See [`.env.example`](./.env.example).

| Variable                    | Default                    | Description                                                                                                                      |
| :-------------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `APP_NAME`                  | `"Sonora"`                 | Single-source application brand name displayed across UI, OpenAPI, and `/healthz`.                                               |
| `NODE_ENV`                  | `"development"`            | Runtime mode: `development`, `production`, or `test`. In `production`, enables `Secure` cookies and `Strict-Transport-Security`. |
| `HOST`                      | `"0.0.0.0"`                | HTTP bind address.                                                                                                               |
| `PORT`                      | `3000`                     | HTTP listen port.                                                                                                                |
| `DATABASE_PATH`             | `"./data/sonora.db"`       | Path to the SQLite database file (or `:memory:` for tests).                                                                      |
| `MEDIA_ROOT`                | `"./music"`                | Root directory for mounted audio libraries. The Admin Folder Browser is strictly jailed to this directory.                       |
| `LOG_LEVEL`                 | `"info"`                   | Pino structured log level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`).                                        |
| `SETUP_TOKEN_REQUIRED`      | `"false"`                  | When `true`, prints a one-time setup token to startup logs required by `POST /api/setup`.                                        |
| `SESSION_TTL_HOURS`         | `168`                      | Browser session cookie lifetime in hours (`168` = 7 days).                                                                       |
| `MAX_CONCURRENT_TRANSCODES` | `2`                        | Maximum simultaneous `ffmpeg` transcoding processes (`1`–`32`).                                                                  |
| `TRANSCODE_CACHE_DIR`       | `"./data/transcode-cache"` | On-disk directory for cached transcoded streams.                                                                                 |
| `TRANSCODE_CACHE_MAX_BYTES` | `536870912`                | Maximum LRU transcode cache size in bytes (`512 MiB`).                                                                           |
| `COVER_CACHE_DIR`           | `"./data/covers"`          | On-disk directory for extracted cover art and `256`/`512` thumbnails.                                                            |
| `METRICS_ENABLED`           | `"false"`                  | When `true`, exposes Prometheus metrics at `GET /metrics`.                                                                       |

---

## 4. Reverse Proxy Examples (TLS & Streaming)

### Caddy (`Caddyfile`)

```caddyfile
music.example.com {
    header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
    reverse_proxy localhost:3000 {
        flush_interval -1
    }
}
```

### Nginx (`nginx.conf`)

```nginx
server {
    listen 443 ssl http2;
    server_name music.example.com;

    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Disable proxy buffering for HTTP 206 audio range streaming & transcoding
        proxy_buffering off;
        proxy_request_buffering off;
    }
}
```

---

## 5. Frequently Asked Questions (FAQ)

- **How do I connect a mobile app like Symfonium or Amperfy?**
  Sign in to the Sonora Web UI, open the **API Keys** tab, generate a key for your device, and configure your OpenSubsonic client with your server URL and `?apiKey=snr_key_...` (or Bearer authentication).
- **What happens if I move or rename audio files on disk?**
  Sonora's incremental scanner computes a `SHA-256` content hash and matches moved files by `(file_size_bytes, file_hash_sha256)`, updating `file_path` in place so your playlists, favorites, and play history remain intact.
- **Can I reset the first-run wizard after setup?**
  For security, `/api/setup` is permanently locked once an admin exists. Use the **Admin** tab to manage users, libraries, invitations, and settings.
- **How do I back up my server?**
  See the [Operations, Backup & Upgrade Guide](./docs/architecture/operations.md) for zero-downtime online SQLite backups.

---

## 6. Architecture, Documentation & Contributing

- [Engineering Charter (`AGENTS.md`)](./AGENTS.md)
- [Contributing Guide (`CONTRIBUTING.md`)](./CONTRIBUTING.md)
- [Architecture Overview](./docs/architecture/overview.md)
- [Data Model & ERD](./docs/architecture/data-model.md)
- [Security Architecture & Review Findings](./docs/architecture/security.md)
- [Audio Streaming & Transcoding Pipeline](./docs/architecture/streaming.md)
- [Design System & PWA Client Architecture](./docs/architecture/design-system.md)
- [Operations, Backup & Upgrade Guide](./docs/architecture/operations.md)
- [REST API v1 & OpenSubsonic Reference](./docs/api/rest-v1.md)
- [Third-Party License Inventory (`THIRD-PARTY.md`)](./THIRD-PARTY.md)
- [Changelog (`CHANGELOG.md`)](./CHANGELOG.md)

### Quality Gates for Contributors

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

---

## 7. License

Licensed under the [GNU Affero General Public License v3.0 (`AGPL-3.0-only`)](./LICENSE).
