# Changelog

All notable changes to **Sonora** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added

- **Command Palette (`⌘K` / `Strg+K`) & Keyboard Shortcuts Dialog (`?`) (`@sonora/web`)**:
  - Added global `CommandPalette` (`features/command/CommandPalette.tsx`) with debounced live catalog search (`sonoraApi.search`), local matches, quick navigation, studio actions, all 12 localized DSP presets, and instant `?party=CODE` / `party:CODE` detection.
  - Added `ShortcutsHelpDialog` (`features/command/ShortcutsHelpDialog.tsx`) and `?` shortcut mapping (`resolvePlayerShortcut` in `shortcuts.ts`), plus stacked modal `Escape`/`Tab` isolation in `FullscreenPlayer`.
- **Interactive Fullscreen Stage, Canvas Cover Color Extraction & Harmonic Sorting (`@sonora/web`)**:
  - Added `extractPaletteFromImageUrl` & `BoundedCoverPaletteCache` (`features/player/cover-colors.ts`) to drive dynamic `--sn-mesh-1..3` & `--sn-art-tint` CSS variables from active album artwork with deterministic hash fallback.
  - Added 3-way stage mode (`Cover` · `Plattenspieler` via `VinylTurntableStage` · `Live-Spektrum` via Hi-DPI `SpectrumCanvas`) inside `FullscreenPlayer`.
  - Added Camelot-wheel harmonic playlist sorting (`sortPlaylistEntriesHarmonically`, `toCamelotPosition`) and a **Stimmungs- & Tempo-Verlauf** SVG sparkline (`buildPlaylistFlowProfile`) in `StandardPlaylistsTab`.
- **Modularized Dual-Deck Player, Signal Path & Audio FX (`@sonora/web`)**:
  - Decomposed `PlayerContext` into focused UI modules (`MiniPlayer`, `FullscreenPlayer`, `LyricsPanel`, `QueuePanel`, `EffectsStudioPanel`, `SignalPathPopover`), added equal-power dual-deck crossfade (`crossfadeSeconds`), Web Audio A/B bypass toggle, sleep timer (`15/30/45/60` min & end-of-track), and a 2-mode **Einfach** / **Pro** Audio FX interface with interactive 5-band EQ keyboard/pointer stage (`Home` reset + arrow nudges).
- **Accessible Design Primitives & Modularized Studio Views (`@sonora/web`)**:
  - Extracted `StudioShellChrome` (`StudioSidebar`, `StudioTopbar`, `LibrarySwitcherBar`, `StudioMobileBottomTabs`), added `ConfirmDialog`, `Disclosure`, unified `TrackActionSheet`, localized DSP/key/smart-rule helpers (`utils/i18n.ts`), modularized onboarding wizard steps (`MountDiscoveryStep`, `ScanProgressStep`, `QualityProfileStep`, `SetupSummaryStep`), modularized Admin sections (`features/admin/*`), catalog views (`features/catalog/*` with `.sn-carousel` shelf & collapsible filters), playlists/stats (`features/playlists/*` with 24h local-timezone heatmap & year selector), and unified Party/Remote views (`HostSessionCockpit`, `TrackPickerCard`, unauthenticated guest back-button guard).

- **Sidecar Metadata, Extended Cover Discovery & Force Rescan (`@sonora/{scanner,server,web}`)**:
  - Extended `@sonora/scanner` to parse sidecar folder and track metadata files (`.nfo` XML with CDATA & key-value, `.cue` sheets, `.info.json`/`.json`, `.lrc`/`.txt`), expand fallback cover matching (`<trackBasename>.*`, folder-name art, `artwork`/`poster`/`thumb`/`default`/subfolder images) respecting `metadata.prefer_embedded_art`, probe `:stream_tags` via `ffprobe`, and expose `forceRescan` (`POST /api/v1/admin/libraries/:id/scan` & **"Metadaten & Cover neu einlesen"**).
  - Resolved Tier-2 sidecar lyrics from scanned `rawTags.sidecarLyrics` in `resolveTrackLyrics` (`packages/server/src/lyrics.ts`) and bypassed stale `'none'` cache entries when sidecar lyrics are available.

### Changed & Fixed

- **Party/Jam Queue Capacity & Performance (`@sonora/{core,db,web}`)**:
  - Raised Jam initial & `set_queue` validation limit from `200` to shared `MAX_JAM_QUEUE_ITEMS` (`2000`) in `@sonora/core`, eliminated per-track N+1 queries during Jam creation/`set_queue` via chunked `getActiveEnabledTracksByIds` in `@sonora/db`, honored `seedWithCatalog` toggle & bounded queue windowing (`buildInitialJamQueue`) in `JamView`, and added queue windowing (`100` items anchored near the active track) in `HostSessionCockpit` and `PartyGuestMobileView`.
- **UI Deduplication, Contrast & Accessibility Polish (`@sonora/{web}`)**:
  - Removed duplicate manual folder actions in `VolumesAndLibrariesSection` and redundant `"Titel"` sidebar badge in `StudioShellChrome`, disabled scan buttons cleanly during active runs (`isScanRunning`), surfaced compilation track artist credits in `useCatalogLookup`, anchored album quick-play buttons inside `.sn-cover-frame` (`HomeCatalogView`, `AlbumsView`), and replaced residual hard-coded `text-white` classes in `TrackRow`, `ConfirmDialog`, `Disclosure`, and shell chrome with semantic `--sn-text-primary` / `--sn-text-secondary` tokens; normalized `Tabs` props cleanly across views (`TitlesView`); and ensured `<CommandPalette>`, `<ShortcutsHelpDialog>`, and `<SignalPathPopover>` do not dismiss `<FullscreenPlayer>` on `Escape`.

---

## [1.2.0] - 2026-11-13

### Added

- **Multi-Root Mount Discovery & Auto-Sync (`@sonora/{core,server}`, `Dockerfile`, `docker-compose.yml`)**:
  - Added `EXTRA_MEDIA_ROOTS`, `AUTO_CREATE_DEFAULT_LIBRARY`, `FS_WATCHER_ENABLED`, and `FS_WATCHER_DEBOUNCE_MS` configuration flags to `EnvConfigSchema`.
  - Added `discoverAudioMountCandidates` & `LibrarySyncService` to auto-discover mounted volumes across `MEDIA_ROOT` (`/music`), `EXTRA_MEDIA_ROOTS`, `/media`, and `/mnt` (with `fs.realpathSync` containment and `EACCES`/`EPERM` status reporting via `GET /api/v1/admin/fs/roots`), browse any allowed mount root via `GET /api/v1/admin/fs/browse?root=&path=`, watch mounted directories within strict directory/depth bounds, and schedule periodic rescans (`scan.watcher_enabled`, `scan.schedule_interval_minutes`).
- **Plex-Parity Folder Browser, Catalog Filtering & Cross-Device Playback (`@sonora/{core,db,server,web}`)**:
  - Added SQLite migration `008_plex_parity.sql` (`user_track_progress`, `user_play_queues`, and library/created-at catalog indexes).
  - Added `GET /api/v1/libraries`, `GET /api/v1/folders`, `libraryId`/`q`/`sortBy`/`year`/`isCompilation` SQL filtering/sorting on albums, artists, tracks, and search, `GET /api/v1/history/continue`, `POST /api/v1/history/progress`, and `GET/PUT /api/v1/player/state`.
- **OpenSubsonic (`v1.16.1`) & QR Party Cover Parity (`@sonora/{subsonic,server}`)**:
  - Extended `/rest/*` with `startScan`/`getScanStatus`, `getIndexes`, `getMusicDirectory` (including directory IDs `dir:<libId>:<base64url>`), `getGenres`, expanded `getAlbumList`/`getAlbumList2` types, `getRandomSongs`, `getSongsByGenre`, `getTopSongs`, `getArtistInfo2`/`getAlbumInfo`/`getAlbumInfo2`, `getSimilarSongs`/`getSimilarSongs2`, `search2`/`search3`, `getStarred`/`getStarred2`, `setRating`, `getPlayQueue`/`savePlayQueue`, and `getLyrics`/`getLyricsBySongId`.
  - Added `GET /api/v1/party/:inviteCode/cover/:id` so QR Party guests see album artwork without requiring a main session cookie.
- **UI, Onboarding & PWA Service Worker (`@sonora/web`, `packages/web/public/sw.js`)**:
  - Completely redesigned `AuthSetupView` first-run onboarding with interactive volume cards, permission diagnostics, multi-mount folder picker, library auto-scan telemetry, and clean 3-step setup clarity.
  - Added `FolderBrowserView` (`Ordner`) and **Mediathek-Umschalter** bar across catalog/playlists/titles/history views, `Weiterspielen` resume rail, and live Auto-Sync watcher status in Admin.
  - Added `packages/web/public/sw.js` for clean PWA registration and offline shell caching.

### Changed & Fixed

- **100% German UI & Light/Dark WCAG AA Contrast (`@sonora/web`)**:
  - Eliminated remaining English labels/aria-labels, fixed Light-mode contrast on active pills/badges/icons/buttons (including mobile tab icons and top-dock pills), ensured `.sn-hover-reveal` controls remain usable on touch devices, and cleared stale detail state when switching libraries.
- **Security, Media Lifecycle & Party Guest Isolation (`@sonora/{core,db,scanner,server,subsonic,web}`)**:
  - Extended SSRF validation (`url-security.ts`) for trailing dots, NAT64 (`64:ff9b:*`), and deprecated IPv4-compatible IPv6 addresses; added multi-hop/dangling symlink canonicalization (`canonicalizeLibraryTarget`), additional blocked OS prefixes (`/`, `/lib`, `/lib64`, `/run`, `/var/cache`, `/var/run`), case-insensitive secret suffix masking, FTS5 null-byte stripping, and `LIKE ESCAPE` escaping.
  - Enforced strict CSP `script-src 'self'`, removed session-cookie fallback on `/rest/*`, added `sanitizeSessionForPartyGuest` isolation for QR Party guests, fixed Light-theme Party UI variables, added cache-only `HEAD` probes and bounded `AsyncSemaphore(maxConcurrency, 64)` queue limits on `ffmpeg` transcoding/rendering, and wired deterministic `preClose`/`SIGINT`/`SIGTERM` teardown.
- **Production Docker Image & Documentation (`Dockerfile`, `docker-compose.yml`, `packages/core/src/openapi.ts`, `docs/*`)**:
  - Added a dedicated `prod-deps` stage (`pnpm install --prod --frozen-lockfile`) with pre-created `node:node`-owned package directories so the Docker runtime image contains zero devDependencies; forwarded all `EnvConfigSchema` runtime flags in `docker-compose.yml`; and synced `docs/api/openapi.v1.json`, `README.md`, `SECURITY.md`, `THIRD-PARTY.md`, and `docs/*`.

---

## [1.1.1] - 2026-11-12

### Fixed & Hardened

- **Packaging, SQLite Lifecycle & Graceful Shutdown (`package.json`, `@sonora/{db,scanner,server}`, `THIRD-PARTY.md`)**:
  - Declared explicit runtime dependencies per workspace package (`zod`, `@fastify/cookie`, `music-metadata`), added root `"private": true`, and removed misleading `@types/*` runtime dependencies.
  - Enabled SQLite `PRAGMA busy_timeout = 5000`, aborted orphaned `running` scan runs cleanly on restart, kept background track analysis non-blocking, bounded `ffprobe`/`ffmpeg` subprocesses with `45 s` / `300 s` timeouts and `AbortSignal` queue eviction, guarded `:ro` `MEDIA_ROOT` against unintended writes, and wired idempotent `SIGINT`/`SIGTERM` shutdown.
- **Security, Rate Limiting & SSRF Protection (`@sonora/{core,server}`)**:
  - Added sliding-window IP rate limiting across `/api/setup`, `/api/auth/invite/redeem`, and OpenSubsonic `/rest/*` (`u` + `p` auth) alongside exponential account lockouts.
  - Added external service URL & DNS SSRF validation (`validateExternalServiceUrl` / `redirect: 'error'`) for ListenBrainz and Ollama/AI endpoints, redacted sensitive settings (`ai.api_key`, tokens/secrets) on `GET /api/v1/admin/settings`, enforced `fs.realpathSync` containment before blacklist checks on library registration, and closed the `maxBitrate < 1411` transcode bypass when `format=raw` is omitted.
- **Portainer / LAN-HTTP Support (`@sonora/core`, `@sonora/server`, `@sonora/web`, `docker-compose.yml`)**:
  - Added opt-in `ALLOW_INSECURE_LAN_COOKIES` (`false` by default) to allow session cookies over plain HTTP LAN deployments while keeping strict `Secure` + HSTS defaults under HTTPS.
  - Updated CSP to allow `worker-src 'self' blob:` without external font CDNs and added synchronous `document.execCommand('copy')` fallbacks for non-HTTPS LAN origins.
- **PWA & Frontend Stability (`@sonora/web`)**:
  - Added `fetchAllPaginated` cursor pagination in catalog lookup, album filtering, and Jam picker views (removing the 100-item cutoff).
  - Decoupled `<audio>` source loading from `isPlaying` in `PlayerContext` so pause/resume preserves playback position.
  - Added React `ErrorBoundary` wrappers around root and lazy views, hydrated SQLite admin settings cleanly on mount, deduplicated onboarding library additions, supplied missing `packages/web/public/icon-512.png`, raised Toast stacking above the fullscreen player (`z-[90]`), set `<html lang="de">` with `viewport-fit=cover` safe-area insets, and unified Admin/Toast UI copy in German.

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
