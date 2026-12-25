# ADR 0006: Natural-Language Playlists via Local OpenAI-Compatible LLM (Ollama)

- **Status**: Accepted
- **Date**: 2026-11-02

## Context

Users of a self-hosted music server benefit from natural-language playlist curation (e.g., _"Late-night ambient & modern classical piano under 105 BPM"_), while maintaining full local privacy, zero mandatory external dependencies, and strict protection against SQL injection, cross-user data leakage, and indirect prompt injection via audio tags.

## Decision

1. **Off by Default & Zero New Dependencies**:
   - The feature is disabled by default (`AI_PLAYLISTS_ENABLED=false` and `ai.enabled=false`). Sonora operates completely without an LLM unless an administrator explicitly enables `ai.enabled` and configures `ai.base_url` (default `http://127.0.0.1:11434/v1`) and `ai.model` (default `llama3.2`).
   - Communication with the OpenAI-compatible `/v1/chat/completions` endpoint uses Node.js 22 native `fetch` and `AbortSignal.timeout`.

2. **Strict Data Boundary (No Raw File Paths or Other Users' Data)**:
   - `repos.aiPlaylists.getUserLibraryVocabulary(userId)` queries only high-level catalog vocabulary (`genres.name`, `artists.name`, `albums.title`, `tracks.title`, `minYear`, `maxYear`, `totalTracks`) and the _requesting user's own_ favorite and rated track counts.
   - `tracks.file_path`, `tracks.raw_tags_json`, `tracks.file_hash_sha256`, and other users' ratings, favorites, playlists, or play history are never queried or transmitted to the LLM.

3. **Prompt-Injection Defense for Track & Tag Text**:
   - Audio file metadata (`title`, `artist`, `album`, `genre`) is untrusted input. Before building the LLM system prompt, every vocabulary string and user prompt passes through `sanitizeUntrustedCatalogText`, which strips control/bidi characters, chat-template tokens (`<|im_start|>`, `[INST]`, `<<SYS>>`), role spoofing (`system:`, `assistant:`, `developer:`), instruction-override phrases (`ignore previous instructions`, `system prompt`), SQL keywords, and path-like substrings.
   - Sanitized catalog vocabulary is enclosed in `<untrusted_catalog_vocabulary>` tags with explicit system instructions treating all enclosed strings as passive data.

4. **Structured AST Translation Only (Never Free-Form SQL)**:
   - The LLM output is parsed and validated by `AiPlaylistTranslationSchema` (`zod`), which permits only:
     - `strategy.kind === 'smart_rules'` (`SmartPlaylistRulesSchema`, evaluated by `repos.smartPlaylists.evaluateRules` using parameterized `?` SQL).
     - `strategy.kind === 'ranked_query'` (`AiRankedLibraryQuerySchema`, evaluated by `repos.aiPlaylists.evaluateRankedQuery` using parameterized `?` SQL and deterministic acoustic/metadata scoring).
   - Any LLM response containing raw SQL patterns or failing schema validation is rejected with `400 VALIDATION_ERROR`.

## Amendment (2026-12-19): Tiny Default Model and Shortlist Curation

- The default model is now `qwen2.5:1.5b` (~1 GB, Apache-2.0) with a `60000` ms per-request timeout, defined once in `@sonora/core` (`DEFAULT_AI_LLM_MODEL`, `DEFAULT_AI_LLM_TIMEOUT_MS`).
- Translation requests ask for structured output (`response_format: json_schema` generated from `AiPlaylistTranslationSchema`), so constrained decoding keeps tiny models on the schema; servers that reject it fall back to `json_object`. One repair turn is allowed for schema-invalid answers; answers containing raw SQL are still rejected without repair.
- A second, failure-tolerant step re-ranks a database shortlist (twice the requested limit, 20–80 candidates, sanitized `artist - title (genre, year, BPM, energy)` lines, never paths). The LLM answers with candidate numbers only (`{"picks": number[]}`), so it cannot invent tracks; unusable answers keep the deterministic order.
- After validation, `groundTranslationInPrompt` drops fields the request does not support (artists not named in the prompt; year, rating, favorite and key filters without a matching word) and snaps genres to catalog spelling. If a ranked query still returns fewer than half the requested tracks, `relaxedRankedQueries` loosens hard filters step by step and the response reports the filters actually used.
- We deliberately do not send the whole library as text: it would exceed small context windows, slow CPU inference and invite made-up titles. The vocabulary stays a compact, user-scoped profile.

## Amendment (2026-12-22): Ollama Ships With the Docker Stack

- `docker compose up -d` now starts Ollama (bound to `127.0.0.1`) and a one-shot service that downloads the model; the former `ai` profile is gone. The stack sets `AI_PLAYLISTS_ENABLED=true` and a `120000` ms timeout, because the first answer took about 70 seconds on a single CPU core.
- The application default stays off, so installations without the stack are unaffected. `ai.enabled` in the settings still wins over the environment. `docker compose up -d sonora` runs Sonora without Ollama.

## Amendment (2026-12-24): Gemma 4 E2B, a Short Form and Self-Loading Models

- The default model is now `gemma4:e2b` (4.6 GB, Apache-2.0). Measured on four CPU cores with German wishes, `qwen2.5:1.5b` often picked unsuitable genres and sometimes never stopped writing until the timeout; `qwen3:4b-instruct` understood the wishes but was slower and listed artists nobody had named. Gemma 4 E2B chose fitting genres and moods.
- The model fills in a flat form instead of the nested `AiPlaylistTranslation`: `genres` (an enum of the library's genres), four levels (`any`, `low`, `medium`, `high`) and only those further fields the wish mentions. `ai-wish.ts` turns the form into `smart_rules` or a `ranked_query`. With that a wish takes about 11 to 18 seconds on four CPU cores instead of 70 to 115 seconds.
- Artists named in the wish are found in the database, favorites by the wording. The model no longer receives artists, albums, titles or listening counts, only genres and the wish.
- Every request has a token limit and `reasoning_effort: "none"`. Re-ranking runs only when the first answer took less than 8 seconds.
- Sonora loads a missing model itself through Ollama's `/api/pull`, at start and when a request finds it missing. The one-shot `ollama-pull` service is gone. Other OpenAI-compatible servers are recognised by the missing `/api/version` and get a plain error message.
- Loading 4.6 GB from a slow disk can take longer than the request timeout. `generate` therefore wakes the model first (up to five minutes) and starts the timeout afterwards; opening “Beschreiben” already wakes it. How long it stays loaded is a setting (`ai.keep_awake`), applied with an empty `/api/generate`, because the OpenAI interface has no `keep_alive`.
- Ties used to go to the most recently added album, so whole albums played in a row. Matches with the same score are now shuffled (`sortBy: mixed`), picked in turn by artist and album, and spread out again after the LLM has ordered them.
- Existing stacks still pass the former default as `AI_LLM_MODEL`, although nobody chose it. `FORMER_DEFAULT_AI_LLM_MODEL` in the environment therefore counts as the current default; `ai.model` in the settings always wins.
