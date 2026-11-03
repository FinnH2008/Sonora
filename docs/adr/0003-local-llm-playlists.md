# ADR 0003: Natural-Language Playlists via Local OpenAI-Compatible LLM (Ollama)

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
