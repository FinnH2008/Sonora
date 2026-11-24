# Sonora Operations, Backup & Restore, Database Migration & Observability Guide

This guide covers day-2 operations for self-hosting **Sonora**: online backups, disaster recovery, database migrations, container upgrades, structured logging, and optional Prometheus metrics.

---

## 1. Persistent Data Layout

In a standard Docker Compose deployment, Sonora stores all persistent state in a single read-write volume (`/data`) and mounts one or more audio directories read-only (`/music:ro`, plus optional `/media/*` or `/mnt/*` mounts):

| Path (Container)                     | Environment Variable              | Contents                                                                                                      | Backup Priority                           |
| :----------------------------------- | :-------------------------------- | :------------------------------------------------------------------------------------------------------------ | :---------------------------------------- |
| `/data/sonora.db` (+ `-wal`, `-shm`) | `DATABASE_PATH`                   | SQLite database (users, sessions, API keys, playlists, resume/queue state, history, catalog, settings, audit) | **Critical**                              |
| `/data/covers/`                      | `COVER_CACHE_DIR`                 | Extracted album/track cover art and `256px`/`512px` JPEG thumbnails                                           | **Recommended** (regenerated on rescan)   |
| `/data/transcode-cache/`             | `TRANSCODE_CACHE_DIR`             | LRU cache of transcoded `.opus`/`.mp3`/`.m4a` streams                                                         | **Ephemeral** (safe to omit from backups) |
| `/data/render-cache/`                | `RENDER_CACHE_DIR`                | LRU cache of server-side DSP effect preset renders                                                            | **Ephemeral** (safe to omit from backups) |
| `/music/` (+ `/media/`, `/mnt/`)     | `MEDIA_ROOT`, `EXTRA_MEDIA_ROOTS` | Master audio files mounted `:ro` (auto-discovered by onboarding & `LibrarySyncService`, watched for changes)  | **Critical** (managed on host NAS/disk)   |

---

## 2. Backup & Restore Procedures

### 2.1 Online Hot Backup (Zero Downtime)

Because Sonora configures SQLite in `WAL` (Write-Ahead Logging) mode (`PRAGMA journal_mode = WAL`), **never copy `sonora.db` alone with `cp` while the server is writing** without checkpointing or using SQLite's online backup API.

#### Option A: Using SQLite Online Backup API (Recommended Online Backup)

```bash
mkdir -p backups
docker compose exec -T sonora node --input-type=module -e '
  import { createRequire } from "node:module";
  const require = createRequire("/app/packages/db/package.json");
  const Database = require("better-sqlite3");
  const db = new Database(process.env.DATABASE_PATH || "/data/sonora.db", { readonly: true });
  await db.backup("/data/sonora-backup.db");
  db.close();
  console.log("Backup complete");
'
docker compose cp sonora:/data/sonora-backup.db "./backups/sonora-$(date +%Y%m%d-%H%M%S).db"
```

#### Option B: Cold Snapshot Backup

```bash
docker compose stop sonora
docker compose run --rm --no-deps -v "$(pwd)/backups:/backups" --entrypoint sh sonora -c \
  'tar -czf "/backups/sonora-data-$(date +%Y%m%d-%H%M%S).tar.gz" -C /data sonora.db covers'
docker compose start sonora
```

_(When binding `./data:/data` directly instead of the default named `sonora_data` volume, you can also archive `./data/sonora.db` and `./data/covers` directly on the host while the container is stopped.)_

### 2.2 Restore Procedure

1. Stop the running Sonora container:
   ```bash
   docker compose down
   ```
2. Remove any stale `-wal` and `-shm` files before replacing `/data/sonora.db` in the persistent `/data` volume (adjust `./data` if using a bind mount, or restore into the named `sonora_data` volume):
   ```bash
   rm -f ./data/sonora.db-wal ./data/sonora.db-shm
   cp ./backups/sonora-YYYYMMDD-HHMMSS.db ./data/sonora.db
   ```
3. Start the container and verify health:
   ```bash
   docker compose up -d
   curl -fsS http://localhost:3000/healthz
   ```

---

## 3. Database Migrations & Container Upgrade Guide

### 3.1 Forward-Only SQL Migrations (`@sonora/db`)

- Migrations live as forward-only SQL files in `packages/db/migrations/*.sql` (loaded and executed by `packages/db/src/index.ts`) and are tracked in the `_migrations` table (`id`, `name`, `applied_at`).
- On startup, Sonora wraps each unapplied migration in an atomic SQLite transaction (`BEGIN IMMEDIATE ... COMMIT`).
- If any migration fails, the transaction rolls back cleanly and the server exits before accepting HTTP traffic.
- Note for read-only media mounts (`/music:ro`): all database files and caches must remain writable under `/data`; Sonora never writes into `/music`. For plain-HTTP LAN deployments (e.g. Portainer without HTTPS), configure `ALLOW_INSECURE_LAN_COOKIES=true` (keep `false` behind an HTTPS reverse proxy with `TRUST_PROXY=true`).

### 3.2 Upgrading Sonora to a New Release

1. Take an online backup of `sonora.db` (see Section 2.1).
2. Pull the new image tag (or git tag) and recreate the container:
   ```bash
   docker compose pull
   docker compose up -d
   ```
3. Inspect startup logs to confirm migrations and health check:
   ```bash
   docker compose logs --tail=50 sonora
   curl -fsS http://localhost:3000/healthz
   ```

---

## 4. Observability: Structured Logs & Prometheus Metrics

### 4.1 Structured JSON Logs (`Pino`)

- Controlled via `LOG_LEVEL` (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`; default `info`).
- Sensitive request and response headers (`authorization`, `cookie`, `x-api-key`, `x-sonora-session`, `set-cookie`) as well as sensitive URL query parameters (`sessionToken`, `apiKey`, `p`, `t`, `s`, `invitationToken`, `setupToken`) are automatically redacted as `"[REDACTED]"` via `redactSensitiveUrlQuery`.

### 4.2 Optional Prometheus Metrics (`GET /metrics`)

- Disabled by default (`METRICS_ENABLED="false"`).
- Set `METRICS_ENABLED="true"` in `.env` or `docker-compose.yml` to expose `GET /metrics` in Prometheus text format (`0.0.4`):
  - `sonora_info{app_name="Sonora"} 1`
  - `sonora_users_total`
  - `sonora_libraries_total`
  - `sonora_tracks_active_total`
  - `sonora_albums_total`
  - `sonora_artists_total`
  - `sonora_scan_runs_total`
  - `sonora_http_requests_total{method="GET",status_class="2xx"}`
