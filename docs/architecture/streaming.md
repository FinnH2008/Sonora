# Audio Streaming & Transcoding Architecture (`@sonora/server`)

## 1. Overview

Sonora provides authenticated audio streaming via `GET /api/stream/:trackId` (and `HEAD /api/stream/:trackId`). The endpoint supports both bit-perfect direct file streaming with RFC 9110 HTTP Range semantics and optional on-the-fly `ffmpeg` transcoding backed by an on-disk LRU cache.

## 2. Authentication & Path Containment

- **Authentication**: Requests must present a valid `sonora_session` `HttpOnly` cookie, `Authorization: Bearer <key>`, `X-API-Key: <key>`, or `?apiKey=<key>` query parameter (for HTML5 `<audio>` media elements).
- **Soft-Delete & Path-Traversal Defense**:
  - Soft-deleted tracks (`deleted_at IS NOT NULL`) return `404 Not Found`.
  - Before opening any audio file, `verifySafeLibraryFilePath` resolves both the track's `filePath` and its parent library's `rootPath` via `fs.realpathSync` and verifies strict directory containment. Any symlink escape or `..` traversal throws `403 Forbidden`.

## 3. Direct Play, Conditional Caching & HTTP Byte Ranges

When `?format=raw` (the default):

- **Headers**:
  - `Content-Type`: Canonical MIME type (`audio/flac`, `audio/mpeg`, `audio/mp4`, `audio/ogg`, `audio/opus`, `audio/wav`).
  - `Accept-Ranges: bytes`
  - `ETag`: `"<fileSha256>-<fileSizeBytes>"`
  - `Last-Modified`: UTC timestamp derived from `fileMtimeMs`.
  - `X-Sonora-Duration-Seconds`: Track duration in seconds.
  - ReplayGain metadata headers when present on the track:
    - `X-ReplayGain-Track-Gain` (e.g. `-6.50 dB`)
    - `X-ReplayGain-Track-Peak` (e.g. `0.988550`)
    - `X-ReplayGain-Album-Gain` (e.g. `-5.20 dB`)
    - `X-ReplayGain-Album-Peak` (e.g. `0.995000`)
- **Conditional Requests**:
  - When no `Range` header is present, `If-None-Match` and `If-Modified-Since` are evaluated and return `304 Not Modified` on match.
- **HTTP Byte Ranges (`parseHttpByteRange`)**:
  - Supports `Range: bytes=<start>-<end>`, open-ended `bytes=<start>-`, and suffix ranges `bytes=-<suffixLength>`.
  - Valid ranges return `206 Partial Content` with `Content-Range: bytes <start>-<end>/<total>` and `Content-Length: <end - start + 1>`, streaming only the requested slice via `fs.createReadStream(path, { start, end })`.
  - Out-of-bounds, negative, or multi-part ranges throw `RangeNotSatisfiableError`, returning `416 Range Not Satisfiable` with `Content-Range: bytes */<total>`.

## 4. Transcoding (`ffmpeg`) & Bounded Concurrency

Clients can request lossless passthrough or on-the-fly transcoding via `?format=raw|flac|hires|opus|mp3|aac&maxBitrate=<32..9216>`:

- **Profiles (`TRANSCODE_PROFILES`)**:
  - `opus`: `libopus` in Ogg container (`audio/ogg; codecs=opus`, default `256k` VBR, max `512k`, `libopus` capped at `510k`).
  - `mp3`: `libmp3lame` (`audio/mpeg`, default `320k`, max `320k`).
  - `aac`: `aac` in fragmented MP4 (`audio/mp4`, default `256k`, max `512k`, `-movflags frag_keyframe+empty_moov+default_base_moof`).
  - `flac` / `hires`: Lossless direct-play passthrough (`X-Sonora-Stream-Quality: Hi-Res-Lossless`); `maxBitrate` `1411`, `4608`, or `9216` with `format=raw` also triggers lossless passthrough instead of lossy transcoding.
- **Command Injection & Timeout Safety**: `buildFfmpegArgs` returns an explicit `string[]` passed to `child_process.spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false })` with a `300 s` live transcode timeout (`DEFAULT_LIVE_TRANSCODE_TIMEOUT_MS`). All source metadata tags and embedded cover video streams (`-vn -map_metadata -1`) are stripped from transcoded streams.
- **Bounded Concurrency & Queue (`AsyncSemaphore`)**: Concurrent `ffmpeg` processes are capped by `MAX_CONCURRENT_TRANSCODES` (default `2`) with a bounded waiting queue (`maxQueueSize = 64`), rejecting overflow with `429 RateLimitError`.
- **Disconnect Cleanup**: If the HTTP client aborts or closes the socket before `ffmpeg` finishes, `liveHandle.abort()` sends `SIGTERM` (followed by `SIGKILL` after 500 ms if needed), deletes the partial `.tmp` file, and immediately releases the concurrency slot.

## 5. On-Disk LRU Transcode Cache (`TranscodeCache`)

- **Cache Key**: `sha256("${track.fileSha256}:${format}:${bitrateKbps}")`.
- **Atomic Write**: During a live transcode (`X-Sonora-Transcode-Cache: MISS`), stdout chunks are teed to a `.tmp` file in `TRANSCODE_CACHE_DIR`. Only when `ffmpeg` exits cleanly with code `0` is the `.tmp` file atomically renamed to `<key>.<ext>` and registered in the LRU index.
- **Seekable Cache Hits**: Subsequent requests (`X-Sonora-Transcode-Cache: HIT`) are served directly from the cached file on disk via `serveSeekableFile`, enabling full `206 Partial Content` byte-range seeking and `304 Not Modified` caching on transcoded audio.
- **LRU Eviction**: Whenever a new entry causes `totalSizeBytes` to exceed `TRANSCODE_CACHE_MAX_BYTES` (default 512 MiB), least-recently-accessed files are evicted and unlinked until total size is within budget.

## 6. Server-Side Audio Effect Preset Rendering (`effect-render.ts`)

For offline downloads and third-party OpenSubsonic clients that cannot run browser Web Audio effects, Sonora supports server-side rendering via `GET /api/v1/tracks/:id/render?preset=...` and `/rest/stream?id=...&preset=...`:

- **Deterministic `ffmpeg` Filter Chain Mapping (`buildPresetFfmpegFilterChain`)**:
  - Maps all 12 built-in presets (`off`, `slowed-reverb`, `nightcore`, `lofi`, `8d-audio`, `bass-boost`, `vaporwave`, `underwater`, `telephone-radio`, `concert-hall`, `mono-karaoke`, `manual-speed-pitch`) and user custom presets into clamped, shell-safe `-af` filter chains (`asetrate`, `aresample`, `atempo`, `highpass`, `lowpass`, `bass`, `treble`, `acrusher`, `vibrato`, `apulsator`, `stereotools`, `pan`, `aecho` / `afir` with procedurally generated stereo impulse response WAV buffers).
  - Appends ReplayGain + makeup gain compensation (`volume=<dB>dB`) and a mandatory brickwall ceiling limiter (`alimiter=limit=0.891:attack=5:release=50:level=disabled`, `-1.0 dBFS`).
- **Cached Derived Files (Never Live-Piped)**:
  - Because `asetrate`/`atempo` alter total audio duration, rendering always writes atomically to a `.tmp` file in `RENDER_CACHE_DIR` and commits to `<sha256>.<ext>` before serving via `serveSeekableFile`. This guarantees exact `Content-Length` and deterministic RFC 9110 `206 Partial Content` (`Range: bytes=...`) seeking.
- **Bounded Job Queue & LRU Disk Cache**:
  - `BoundedRenderQueue` enforces `MAX_CONCURRENT_RENDERS` (default `2`), `MAX_RENDER_QUEUE_SIZE` (default `16`, rejecting overflow with `429 RATE_LIMITED`), and deduplicates concurrent requests for the same cache key.
  - `EffectRenderCache` enforces `RENDER_CACHE_MAX_BYTES` (default `512 MiB`) with automatic LRU eviction.
- **User-Scoped Access & Shell Safety**:
  - Built-in presets are available to any authenticated user; custom preset IDs (`<uuid>` or `custom:<uuid>`) are resolved strictly via `repos.audioPresets.getByIdForUser(id, userId)` so users can never render another user's custom preset.
  - `ffmpeg` is spawned with `shell: false` and explicit `string[]` arguments; user strings are never interpolated into filter expressions.

## 7. DLNA / UPnP `MediaServer:1` Streaming (`dlna.ts`)

- **Local-Network Access Guard & LAN Detection**: Controlled by `DLNA_ENABLED` and `DLNA_LAN_ONLY` (live-configurable via `PUT /api/v1/admin/dlna/settings`). When `lanOnly` is enabled, HTTP `/dlna/*` requests and SSDP `M-SEARCH` queries from non-private/public IPs are rejected (`403 Forbidden`). `detectPrimaryLanIpv4` skips virtual container/VPN NICs (`docker*`, `br-*`, `veth*`, `virbr*`, `tailscale*`, `wg*`) and `/dlna/device.xml` advertises explicit `<URLBase>` + UPnP/1.0 headers (`SERVER`, `EXT:`) and accepts `application/soap+xml`, `SUBSCRIBE`, and `UNSUBSCRIBE` on `/dlna/event/{content-directory,connection-manager}` (omitting browser CSP/HSTS headers on `/dlna/*`).
- **6-Branch `ContentDirectory:1` Hierarchy**: Root container `0` exposes six structured branches: `1. Playlists` (`root:playlists` -> `playlists:app` & `playlists:smart` incl. dynamic recent/most-played and public DB smart playlists), `2. Lossless Archiv` (`root:lossless` -> verified FLAC/WAV/ALAC/AIFF/DSF/DFF excluding DJ remixes and upsampled suspects across albums/artists/genres/A–Z tracks), `3. Nach Audio-Qualität` (`root:quality` -> `qual:dsd`, `qual:hires`, `qual:cd`, `qual:lossy`), `4. Flags & Status` (`root:flags` -> `flag:fav`, `flag:unmatched`, `flag:upsampled`), `5. DJ-Remixe & Edits` (`root:dj` -> `dj:bpm` sorted ascending by BPM, `dj:genre` set-tags & genres, `dj:all`), and `6. Ordnerstruktur` (`root:folders` physical fallback).
- **Seekable DLNA Media Delivery**: `GET /dlna/stream/:trackIdOrFile` delegates to `serveTrackStream` (including `.dsf` `audio/dsf` and `.dff` `audio/dff` DSD masters) with `transferMode.dlna.org: Streaming`, `contentFeatures.dlna.org` (`DLNA.ORG_OP=01`), RFC 9110 `206 Partial Content` byte ranges, and on-demand Phase-2 enrichment prioritization.

## Slow Listeners and Recovery

- **Live transcodes never wait for the listener.** `ffmpeg` writes at full speed into the temporary cache file while `GrowingFileReader` serves the bytes that are already there. A paused or slow client therefore holds no transcode slot. If the cache folder cannot be written, the stream falls back to a direct pipe for ten minutes.
- **AAC is sent in one-second fragments** (`-frag_duration 1000000`), so playback starts right away.
- **The player watches itself** (`packages/web/src/player/stream-guard.ts`): if neither the position nor the buffer moves, it reloads the track at the same position after 8, 9 and 14 seconds and stops with a message after that. Load errors are retried three times. Tracks saved on the device are then played from there (`/api/stream/:trackId?offline=1`, answered by the service worker only).
