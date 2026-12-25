# Sonora Operations, Backup & Restore, Database Migration & Observability Guide

This guide covers day-2 operations for self-hosting **Sonora**: online backups, disaster recovery, database migrations, container upgrades, structured logging, and optional Prometheus metrics.

---

## 1. Persistent Data Layout

In a standard Docker Compose deployment, Sonora stores all persistent state in a single read-write volume (`/data`) and mounts one or more audio directories read-only (`/music:ro`, plus optional `/media/*` or `/mnt/*` mounts):

| Path (Container)                     | Environment Variable              | Contents                                                                                                      | Backup Priority                           |
| :----------------------------------- | :-------------------------------- | :------------------------------------------------------------------------------------------------------------ | :---------------------------------------- |
| `/data/sonora.db` (+ `-wal`, `-shm`) | `DATABASE_PATH`                   | SQLite database (users, sessions, API keys, playlists, resume/queue state, history, catalog, settings, audit) | **Critical**                              |
| `/data/backups/`                     | `BACKUP_DIR`                      | Nightly and pre-update copies of the database, gzipped                                                        | Keep a copy on another disk               |
| `/data/covers/`                      | `COVER_CACHE_DIR`                 | Extracted album/track cover art and `256px`/`512px` JPEG thumbnails                                           | **Recommended** (regenerated on rescan)   |
| `/data/transcode-cache/`             | `TRANSCODE_CACHE_DIR`             | LRU cache of transcoded `.opus`/`.mp3`/`.m4a` streams                                                         | **Ephemeral** (safe to omit from backups) |
| `/data/render-cache/`                | `RENDER_CACHE_DIR`                | LRU cache of server-side DSP effect preset renders                                                            | **Ephemeral** (safe to omit from backups) |
| `/audiobooks/`                       | `AUDIOBOOKS_ROOT`                 | Audiobooks mounted `:ro`, one folder per book; read at start, when someone opens the shelf, and on demand     | **Critical** (managed on host NAS/disk)   |
| `/music/` (+ `/media/`, `/mnt/`)     | `MEDIA_ROOT`, `EXTRA_MEDIA_ROOTS` | Master audio files mounted `:ro` (auto-discovered by onboarding & `LibrarySyncService`, watched for changes)  | **Critical** (managed on host NAS/disk)   |

---

## 2. Backup & Restore

Sonora backs up its database by itself (`packages/server/src/backup.ts`). Everything below is also in the app under **Verwaltung → Sicherung**.

### 2.1 What Is Saved, When, and Where

- **Contents**: the whole SQLite database (accounts, playlists, favorites, history, settings, catalog), copied with SQLite's online backup while the server keeps running, then gzipped. Music files are never part of it. Cover art lives in `/data/covers` and is rebuilt by a rescan; only covers someone uploaded by hand are lost if that folder is gone.
- **Every night** at 04:00 server time (`TZ`), or within ten minutes of the next start if the server was off. The last `BACKUP_KEEP` nights stay (default `7`, `0` turns this off).
- **Before every update**, as soon as a new version or new migrations meet an existing database. The last three stay.
- **Before every restore**, so a restore can be undone. The last two stay.
- **On request** and **uploaded** ones stay until someone deletes them.
- **Location**: `BACKUP_DIR`, by default `backups` next to the database (`/data/backups`). Files are named `sonora_<UTC time>_<reason>_<version>.db.gz` and readable only by the server's user (`0600`), because they contain password hashes and keys. A `.db` or `.db.gz` file copied into the folder by hand shows up as well.

A backup on the same disk does not survive that disk. Mount a folder from another one at `/data/backups`, or download a copy now and then.

A failed backup (for example a full disk) never stops the server. The reason is in the log and in the app; the next attempt follows after an hour.

### 2.2 Restore

In the app: pick a backup, **Zurück zu diesem Stand**. Sonora checks the file (`PRAGMA quick_check`, no migrations from a newer version), saves the present state, lays the old one next to the database as `sonora.db.restore`, and restarts itself. The swap happens before the database is opened, so a crash in between is picked up by the next start. No Docker restart policy is needed.

By hand, when the app no longer starts:

```bash
docker compose stop sonora
gunzip -c ./data/backups/sonora_<...>.db.gz > ./data/sonora.db.restore
docker compose start sonora
```

_(Paths for a bind mount `./data:/data`. With the named volume `sonora_data`, run the same commands in a helper container that mounts it. The file must belong to the user the container runs as.)_

### 2.3 Moving to a New Server

Download a backup from the old server, set up the new one with any account, upload the backup there and restore it. Mount the music at the same container path as before, otherwise adjust the libraries and rescan.

---

## 3. Database Migrations & Container Upgrade Guide

### 3.1 Forward-Only SQL Migrations (`@sonora/db`)

- Migrations live as forward-only SQL files in `packages/db/migrations/*.sql` (loaded and executed by `packages/db/src/index.ts`) and are tracked in the `_migrations` table (`id`, `name`, `applied_at`).
- On startup, Sonora wraps each unapplied migration in an atomic SQLite transaction (`BEGIN IMMEDIATE ... COMMIT`).
- If any migration fails, the transaction rolls back cleanly and the server exits before accepting HTTP traffic.
- Note for read-only media mounts (`/music:ro`): all database files and caches must remain writable under `/data`; Sonora never writes into `/music`. For plain-HTTP LAN deployments (e.g. Portainer without HTTPS), configure `ALLOW_INSECURE_LAN_COOKIES=true` (keep `false` behind an HTTPS reverse proxy with `TRUST_PROXY=true`).

### 3.2 Upgrading Sonora to a New Release

1. Nothing to prepare: the new version saves the database before it changes anything (see Section 2.1).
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

### 3.3 Going Back to an Earlier Release

Every release is published under its own number (`ghcr.io/finnh2008/sonora:<x.y.z>`, from 1.8.0 on) and never overwritten; `latest` follows `main`.

1. Set `SONORA_VERSION` to the old number and recreate the container.
2. Restore the backup **Vor einem Update** that carries this number (see Section 2.2). Migrations only go forward, so the older release should not keep working on the newer database.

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
