# ADR 0004: Background Audio Feature Analysis Pipeline & Similarity Search (`AGPL-3.0-only`)

- **Status**: Accepted
- **Date**: 2026-11-01

## Context

Sonora requires a background audio analysis pipeline that extracts per-track acoustic and musical descriptors—tempo (`BPM`), tonal key and scale (`C`–`B`, `major`/`minor`), integrated loudness (`LUFS`), dynamic range (`dB`), mood/danceability descriptors (`danceability`, `energy`, `valence`, `acousticness`), and a fixed-length unit-normalized embedding vector—to power nearest-neighbor track similarity (`GET /api/v1/tracks/{id}/similar`), track/album radio, and feature-based smart playlists.

We evaluated three candidate architectures against Sonora's engineering charter (`AGENTS.md`):

### Option 1: `essentia.js` (WebAssembly in Node.js `worker_threads`)

- **License**: `AGPL-3.0-only` (matches Sonora's `AGPL-3.0-only` license).
- **Mechanism**: Loads the Emscripten-compiled `essentia-wasm` module inside a Node.js `worker_thread` after decoding audio into memory.
- **Pros**: Cross-platform JavaScript/WASM package without native C++ compilation on the host.
- **Cons**:
  1. `essentia.js` ships a ~15 MB WASM bundle and requires holding full decoded `Float32Array` PCM buffers in WASM linear memory inside the **same OS process** as the Fastify HTTP server. If a corrupted or multi-hour audio file triggers an Emscripten abort or V8/WASM out-of-memory condition, the main server process can be terminated.
  2. `AGENTS.md` Rule 3 (Dependency governance) prohibits adding large external npm dependencies when existing tools (`ffmpeg` + Node.js standard library) and an isolated worker process can fulfill the requirement cleanly.

### Option 2: Separate Worker Process (`child_process` + `ffmpeg` PCM DSP & Pluggable Native Essentia Binary) _(Selected)_

- **License**: Native Essentia (`essentia_streaming_extractor_music`) is licensed under **`AGPL-3.0-only`**, which is 100% compatible with Sonora's **`AGPL-3.0-only`** license (ADR 0002).
- **Mechanism**:
  1. `BackgroundAnalysisManager` runs analysis jobs in a **separate OS worker process** (`analyzer-worker.ts` spawned via `child_process`, `shell: false`) with configurable inter-track throttling (`AUDIO_ANALYSIS_THROTTLE_MS`).
  2. If the operator configures `ESSENTIA_BINARY_PATH` pointing to the native `essentia_streaming_extractor_music` binary (`AGPL-3.0-only`), the worker invokes it in a child process (`shell: false`), parses its JSON descriptors (`rhythm.bpm`, `tonal.key_key`, `tonal.key_scale`, `lowlevel.loudness_ebu128.integrated`, `rhythm.danceability`, spectral bands), and constructs the 24-dimensional unit `L2`-normalized embedding vector.
  3. By default (zero external binary beyond `ffmpeg`), the isolated worker process streams mono `16000 Hz` 16-bit PCM from `ffmpeg` (`-vn -ac 1 -ar 16000 -f s16le pipe:1` with `shell: false`) and executes Sonora's deterministic DSP extractor (`sonora-dsp-v1`):
     - **Tempo (`bpm`)**: Onset flux envelope + autocorrelation lag search across `60`–`200` BPM.
     - **Tonal Key & Scale (`musicalKey`, `musicalScale`, `keyStrength`)**: 12-pitch-class Goertzel/chroma energy accumulation correlated against Krumhansl-Schmuckler major and minor key profiles.
     - **Loudness & Dynamics (`loudnessLufs`, `dynamicRangeDb`)**: Gated RMS loudness (`LUFS` approximation) and peak-to-RMS crest factor.
     - **Mood & Danceability Descriptors (`danceability`, `energy`, `valence`, `acousticness`)**: Normalized `[0, 1]` ratings from a small logistic regression over 41 timbre, noise, onset and pulse features (`sound-profile.ts`, `sound-model.ts`), fitted to genre-labelled free music. Loudness is left out on purpose. The same model rates tracks when the Essentia binary is configured. Method, accuracy and recalibration: [`sound-model.md`](../architecture/sound-model.md).
     - **What is measured**: Up to 10 minutes are decoded; tempo, key and sound come from 45 seconds around the middle, so a quiet intro does not decide. `ANALYSIS_VERSION` re-measures the whole library in the background after a change.
     - **24-D Unit Embedding Vector (`embedding`)**: Combines the 12 L2-normalized pitch-class chroma dimensions, 6 spectral sub-band energy & flux ratios, and 6 normalized rhythmic/mood descriptors, normalized to unit length (`||v||_2 = 1.0`).
- **Pros**: Complete OS process isolation; zero new npm dependencies; works out-of-the-box in the standard `node:22-bookworm-slim + ffmpeg` Docker image while supporting native `AGPL-3.0` Essentia binaries.

### Option 3: `ffmpeg` `ebur128` / `astats` Audio Filter Only

- **Mechanism**: Runs `ffmpeg -af ebur128,astats -f null -` and parses `stderr`.
- **Pros**: Zero custom DSP code.
- **Cons**: Only reports loudness (`I`, `LRA`, `TP`) and basic time-domain statistics (RMS, zero crossings). Cannot extract musical tempo (`BPM`), tonal key/scale, danceability, or a multi-dimensional tonal/timbral embedding vector for similarity search.

## Decision

We adopt **Option 2**:

1. Audio feature extraction runs in an isolated worker subprocess (`analyzer-worker`), throttled by `AUDIO_ANALYSIS_THROTTLE_MS` (default `50` ms) and toggleable via `AUDIO_ANALYSIS_ENABLED` / server setting `analysis.enabled`.
2. Extracted features and the 24-D unit-normalized embedding vector are persisted in the `track_audio_features` SQLite table alongside `file_hash_sha256` so interrupted runs resume without re-analyzing unchanged files.
3. `GET /api/v1/tracks/{id}/similar` computes cosine similarity (`u · v`) across normalized embeddings combined with harmonic key compatibility and tempo proximity, returning ranked tracks and human-readable `matchReasons`.

## Consequences

- **Positive**: Crash and memory isolation from the HTTP streaming server; resumable incremental analysis tied to `file_hash_sha256`; deterministic feature extraction verified with synthetic audio fixtures.
- **Negative**: Exact cosine nearest-neighbor scan in SQLite/memory scales linearly `O(N)` up to ~100k tracks (~5–15 ms for 50k tracks of 24 floats); if libraries exceed 250k tracks in the future, an HNSW or `sqlite-vec` index can be added without changing the API contract.
