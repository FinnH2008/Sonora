# ADR 0002: Licensing Under GNU Affero General Public License v3.0 (AGPL-3.0)

- **Status**: Accepted
- **Date**: 2026-10-31

## Context

Sonora is a self-hosted, multi-user networked audio streaming server. Standard copyleft licenses such as GPL-2.0 or GPL-3.0 do not require operators who run modified versions of a server over a network to share their source code modifications with users interacting with the service remotely.

## Decision

1. License the entire Sonora repository and all `@sonora/*` workspace packages under **`AGPL-3.0-only`** (GNU Affero General Public License v3.0).
2. Enforce automated license compatibility checks in CI (`license-checker`) so only AGPL-3.0-compatible permissive or copyleft dependencies (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`, `0BSD`, `MPL-2.0`, `CC0-1.0`, `Unlicense`, `AGPL-3.0-only`, `AGPL-3.0-or-later`) may enter the dependency tree.

## Consequences

- **Positive**: Protects user and developer freedom for network-deployed instances of Sonora; prevents proprietary SaaS forks from withholding improvements.
- **Negative**: Requires strict auditing of all third-party npm dependencies (enforced via `.github/workflows/ci.yml` and `THIRD-PARTY.md`).
