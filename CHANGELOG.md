# Changelog

All notable changes to **Sonora** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.1.0] - 2026-11-08

### Added

- **Docker & Real Music Library Integration (`Dockerfile`, `docker-compose.yml`, `@sonora/server`, `@sonora/db`)**:
  - Unified container volume paths (`/data` for SQLite + cover/transcode/render caches, `/music` for read-only master audio files via `MUSIC_HOST_PATH`).
  - Automatic startup registration and background scan of `/music` (`MEDIA_ROOT`) in `bin.ts` when setup is complete and audio files are present.
  - Recursive audio file counting (`countAudioFilesRecursive`) in `GET /api/v1/admin/fs/browse` so nested `Artist/Album/Track` folders display accurate song counts.
  - Idempotent library registration (`POST /api/v1/admin/libraries`) and administrative library deletion (`DELETE /api/v1/admin/libraries/:id`) with transactional cleanup of `tracks_fts` and orphaned albums/artists/genres.
- **Dedicated Party Mode & Admin Remote Views (`@sonora/web`)**:
  - Separated **Party-Modus** (QR guest jukebox with song quota and cooldown controls) and **Admin Remote** (live host control deck with interactive position scrubber and queue management) into distinct navigation views (`JamView.tsx`, `views/jam/JamLobby.tsx`, `views/jam/PartyGuestMobileView.tsx`).
- **Design System v2 & Mobile Shell (`@sonora/web`, `docs/architecture/design-system.md`)**:
  - Added spatial radius, elevation, motion, and z-index tokens (`--sn-radius-*`, `--sn-shadow-*`, `--sn-ease-*`, `--sn-z-*`), `EmptyState` and `ErrorState` components, a 5-item iOS-style mobile bottom tab bar, a "Heute für dich" catalog spotlight hero with Hi-Res/Lossless badges, and mini-player quick-dock indicators.

### Removed

- Removed all sample/demo library seeding options from production UI workflows (`AuthSetupView`, `CatalogViews`, `AccountAndAdminView`, `App.tsx`) and added automatic startup cleanup of any legacy `demo-studio-library` entries.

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
