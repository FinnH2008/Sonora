# Changelog

All notable changes to **Sonora** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.0] - 2026-11-01

### Added

- **First-Run Onboarding Wizard (`@sonora/web`, `@sonora/server`)**:
  - 6-step guided onboarding flow: Welcome, Administrator Account Creation with live 5-level password strength feedback, Mounted Volume Folder Browser (`GET /api/v1/admin/fs/browse`), Initial Library Scan with live progress, Optional Transcoding & Metadata Settings, and PWA Home Screen installation instructions (`beforeinstallprompt` + iOS Safari guide).
  - Permanent first-run setup lock (`setup.locked` + `users.countAdmins() > 0`) returning `404 Not Found` on `/api/setup` and `/api/setup/status` immediately after the administrator account is created.
- **Expanded Admin Area (`@sonora/web`, `@sonora/server`, `@sonora/db`)**:
  - Server-side directory browser jailed to `MEDIA_ROOT` with `fs.realpathSync` symlink escape protection.
  - Per-file scanner error inspector (`scan_runs.errors`) in the Admin Console.
  - User account activation/suspension (`PATCH /api/admin/users/:id`) and single-use invitation tracking (`GET /api/admin/invitations`).
  - Per-user API key inspection and administrative revocation (`GET /api/admin/api-keys`, `DELETE /api/admin/api-keys/:id`).
  - Server runtime settings management (`GET/PUT /api/v1/admin/settings`) and filterable security audit log (`GET /api/admin/audit-log`).
- **PWA Web Client & Deterministic Queue Player (`@sonora/web`)**:
  - Pure deterministic queue reducer (`setQueue`, `playNext`, `addToQueue`, `removeAt`, `moveItem`, `clearUpcoming`, `toggleShuffle`, `cycleRepeat`).
  - HTML5 `<audio>` streaming engine with gapless next-track preloading, Web Audio API ReplayGain loudness normalization (`replaygainTrackGain`), Media Session API lock-screen integration, and keyboard shortcuts (`Space`, `M`, `N`, `P`, `L`, `←`/`→`).
  - Offline-ready Service Worker (`sw.js`) and Web App Manifest (`manifest.webmanifest`).
- **OpenSubsonic API v1.16.1 Compatibility (`@sonora/subsonic`, `@sonora/server`)**:
  - Dual JSON and XML responses across `/rest/*.view` and `/rest/*` endpoints (`ping`, `getLicense`, `getMusicFolders`, `getIndexes`, `getArtists`, `getArtist`, `getAlbum`, `getSong`, `getAlbumList2`, `getRandomSongs`, `search3`, `getPlaylists`, `getPlaylist`, `createPlaylist`, `updatePlaylist`, `deletePlaylist`, `star`, `unstar`, `getStarred2`, `scrobble`, `stream`, `getCoverArt`).
- **Audio Streaming & Transcoding Pipeline (`@sonora/server`)**:
  - RFC 9110 HTTP `206 Partial Content` byte-range streaming with `ETag` and `Last-Modified` caching.
  - On-the-fly `ffmpeg` transcoding (`opus`, `mp3`, `aac`) with concurrency semaphore (`MAX_CONCURRENT_TRANSCODES`) and on-disk LRU transcode cache (`TRANSCODE_CACHE_MAX_BYTES`).
- **Incremental Audio Scanner (`@sonora/scanner`)**:
  - Fast `mtime + size` skip path, SHA-256 rename/move detection, soft-delete and restore preserving playlist/favorite references, multi-artist and ReplayGain extraction, and cover art thumbnail generation.
- **Security Hardening & Observability**:
  - HTTP security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, and production `Strict-Transport-Security`).
  - Structured Pino log redaction for `authorization`, `cookie`, `x-api-key`, and `set-cookie` headers.
  - Optional Prometheus metrics endpoint (`GET /metrics` when `METRICS_ENABLED=true`).
  - Complete operational, backup/restore, security, and third-party license documentation (`THIRD-PARTY.md`, `docs/architecture/security.md`, `docs/architecture/operations.md`).
  - Multi-arch (`linux/amd64`, `linux/arm64`) Docker release workflow (`.github/workflows/release.yml`).

---

## [0.1.0] - 2026-10-15

### Added

- Initial monorepo foundation (`@sonora/core`, `@sonora/db`, `@sonora/scanner`, `@sonora/subsonic`, `@sonora/server`, `@sonora/web`), SQLite WAL migrations, and `GET /healthz`.
