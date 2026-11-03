# ADR 0003: OpenSubsonic Authentication via `apiKey` and Argon2id (Rejecting Legacy MD5 Token+Salt)

- **Status**: Accepted
- **Date**: 2026-10-31

## Context

The legacy Subsonic REST API (`<= 1.16.1`) introduced a token+salt authentication scheme (`?u=<username>&t=<token>&s=<salt>`) where the client computes:

```text
t = md5(plaintext_password + s)
```

For a server to verify `md5(plaintext_password + s)`, the server **must store every user's password in plaintext or reversible encryption** in its database. Storing plaintext or reversibly encrypted user passwords directly violates Sonora's security architecture (Working Rule 7: Argon2id password hashing and SHA-256 hashed API keys).

Modern OpenSubsonic clients support two alternatives that do not require reversible password storage:

1. The OpenSubsonic **`apiKeyAuthentication` extension** (`?apiKey=<key>`), where the client passes a revocable API key that the server hashes with SHA-256 and compares against `api_keys.key_hash`.
2. Standard Subsonic password parameters (`?u=<username>&p=<password>` or hex-encoded `p=enc:<hex>`), where the server verifies the password directly against the user's `users.password_hash` using Argon2id over TLS.

## Decision

1. Sonora advertises `{ "name": "apiKeyAuthentication", "versions": [1] }` and `{ "name": "formPost", "versions": [1] }` in `getOpenSubsonicExtensions`.
2. Sonora's `/rest/*` adapter authenticates requests via:
   - `?apiKey=<snr_key_...>` (or `Authorization: Bearer <snr_key_...>` / `X-API-Key: <snr_key_...>`) verified in constant time against SHA-256 `api_keys.key_hash`,
   - Active `sonora_session` cookie, or
   - `?u=<username>&p=<password>` (including `p=enc:<hex>`) verified against Argon2id `users.password_hash`.
3. Requests supplying legacy MD5 token+salt parameters (`t` and `s` without `apiKey` or `p`) are explicitly rejected with OpenSubsonic error code **`41`** (`Token authentication not supported for Argon2id users; use OpenSubsonic apiKey or password authentication`).

## Consequences

- **Positive**: Zero plaintext or reversibly encrypted credentials ever exist in SQLite; users can generate and revoke per-device OpenSubsonic API keys (`snr_key_...`).
- **Negative**: Legacy Subsonic clients that force MD5 `t`+`s` without supporting `apiKeyAuthentication` or password mode must be configured to use password mode (`p=`) or upgraded to an OpenSubsonic-compatible client (e.g., Symfonium, Tempo, Ultrasonic, Feishin, Supersonic).
