# Security Policy

## Supported Versions

| Version | Supported |
| :------ | :-------- |
| `1.2.x` | Yes       |

## Security Architecture Baseline

- **Parameterized SQL Only**: All SQLite queries in `@sonora/db` use prepared statements (`db.prepare(...)`). Dynamic SQL string concatenation of user input is strictly prohibited.
- **Password & Secret Hashing**: User passwords are hashed with Argon2id (`m=19456`, `t=2`, `p=1`). API keys and session tokens are randomly generated with `crypto.randomBytes(32)` and stored exclusively as SHA-256 digests (`token_hash` / `key_hash`).
- **Path-Traversal & Symlink Protection**: Every file path in `@sonora/scanner` and `@sonora/server` is validated against configured library roots (`resolveSafeMediaPath`) before filesystem access.
- **Subprocess Safety**: `ffmpeg` is invoked exclusively via `child_process.spawn` with explicit argument arrays (`shell: false`), never via shell command strings.
- **First-Run Setup Lock**: `POST /api/setup` is permanently locked and returns `404` as soon as the first administrator account is created.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues. Instead, use GitHub Private Vulnerability Reporting on the repository's **Security** tab. See [`docs/architecture/security.md`](./docs/architecture/security.md) for the full threat model.
