# ADR 0007: Authentication Hardening, Proxy Trust & Request Log Redaction

- **Status**: Accepted
- **Date**: 2026-11-06

## Context

A security and governance review identified four areas requiring hardening:

1. Unauthenticated development preview routes (`/api/auth/dev-session` and automatic session creation for `snr_sess_<64hex>` tokens in `development` mode) risked unauthorized administrator access if a non-container instance ran with the default `NODE_ENV=development`.
2. Query-string authentication parameters (`?sessionToken=`, `?apiKey=`, and OpenSubsonic `?p=` / `?t=`) and `X-Sonora-Session` headers were not censored in Pino request logs.
3. The in-memory login rate-limit map (`ipLoginAttempts`) was unbounded, and `X-Forwarded-Proto` was honored even when `trustProxy` was not configured.
4. `verifyPasswordArgon2id` parsed `m`, `t`, and `p` parameters from stored PHC hashes without upper bounds.

## Decision

1. **Remove Unauthenticated Preview Backdoors**:
   - Removed `POST /api/auth/dev-session` and automatic `snr_sess_*` session creation in `development` mode. Every environment now requires explicit first-run onboarding (`/api/setup`) and authenticated login (`/api/auth/login`).
2. **Redact Query Tokens & Session Headers in Pino Logs**:
   - Added `redactSensitiveUrlQuery` to the Fastify `req` serializer to replace `sessionToken`, `apiKey`, `p`, and `t` query values with `[REDACTED]`, and added `req.headers["x-sonora-session"]` and `res.headers["x-sonora-session"]` to Pino's `redact.paths`.
3. **Configurable `TRUST_PROXY` & Bounded Rate Limiter**:
   - Added `TRUST_PROXY` (`default: false`) to `EnvConfigSchema` and passed it to Fastify (`trustProxy`). `X-Forwarded-Proto` is only honored when `TRUST_PROXY=true`, and expired entries in `ipLoginAttempts` are pruned when the map reaches `1024` keys.
4. **Argon2id Parameter Bounds**:
   - `verifyPasswordArgon2id` enforces strict integer bounds (`1024 <= m <= 131072` KiB, `1 <= t <= 10`, `1 <= p <= 8`) before invoking Argon2id.
