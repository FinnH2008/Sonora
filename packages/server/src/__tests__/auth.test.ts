import { afterEach, describe, expect, it } from 'vitest';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { buildServer, redactSensitiveUrlQuery } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import {
  hashPasswordArgon2id,
  sha256Hex,
  TEST_ARGON2ID_PARAMS,
  verifyPasswordArgon2id,
} from '../crypto.js';

function extractCookieValue(
  setCookieHeader: string | string[] | undefined,
  cookieName: string,
): string | null {
  if (!setCookieHeader) return null;
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : [setCookieHeader];
  for (const header of list) {
    const prefix = `${cookieName}=`;
    if (header.startsWith(prefix)) {
      const semiIdx = header.indexOf(';');
      return semiIdx === -1
        ? header.slice(prefix.length)
        : header.slice(prefix.length, semiIdx);
    }
  }
  return null;
}

describe('@sonora/server auth, user management & first-run onboarding', () => {
  let activeDb: SqliteDatabase | undefined;

  afterEach(() => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
  });

  it('hashes and verifies passwords with Argon2id PHC format', () => {
    const hash = hashPasswordArgon2id(
      'CorrectHorseBatteryStaple!',
      TEST_ARGON2ID_PARAMS,
    );
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$[^$]+\$[^$]+$/);
    expect(verifyPasswordArgon2id('CorrectHorseBatteryStaple!', hash)).toBe(
      true,
    );
    expect(verifyPasswordArgon2id('WrongPassword!', hash)).toBe(false);
    expect(
      verifyPasswordArgon2id('CorrectHorseBatteryStaple!', 'invalid'),
    ).toBe(false);
    // Reject tampered PHC strings with excessive memory, iterations, or parallelism
    expect(
      verifyPasswordArgon2id(
        'CorrectHorseBatteryStaple!',
        hash.replace('m=1024,t=1,p=1', 'm=99999999,t=1,p=1'),
      ),
    ).toBe(false);
    expect(
      verifyPasswordArgon2id(
        'CorrectHorseBatteryStaple!',
        hash.replace('m=1024,t=1,p=1', 'm=1024,t=999,p=1'),
      ),
    ).toBe(false);
    expect(
      verifyPasswordArgon2id(
        'CorrectHorseBatteryStaple!',
        hash.replace('m=1024,t=1,p=1', 'm=1024,t=1,p=64'),
      ),
    ).toBe(false);
  });

  it('enforces atomic first-run setup lock under concurrent requests and permanently returns 404 afterwards', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const preStatus = await app.inject({
      method: 'GET',
      url: '/api/setup/status',
    });
    expect(preStatus.statusCode).toBe(200);
    expect(preStatus.json()).toEqual({
      setupRequired: true,
      setupTokenRequired: false,
    });

    // Fire 5 concurrent POST /api/setup requests
    const concurrentResponses = await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        app.inject({
          method: 'POST',
          url: '/api/setup',
          payload: {
            username: `admin_${String(idx)}`,
            password: 'AdminPassword123!',
          },
        }),
      ),
    );

    const statusCodes = concurrentResponses
      .map((r) => r.statusCode)
      .sort((a, b) => a - b);
    expect(statusCodes).toEqual([201, 404, 404, 404, 404]);

    // Subsequent GET /api/setup/status and POST /api/setup must return 404
    const postStatus = await app.inject({
      method: 'GET',
      url: '/api/setup/status',
    });
    expect(postStatus.statusCode).toBe(404);

    const secondPost = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'late_admin',
        password: 'AdminPassword123!',
      },
    });
    expect(secondPost.statusCode).toBe(404);

    await app.close();
  });

  it('requires setup token when SETUP_TOKEN_REQUIRED is enabled', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      SETUP_TOKEN_REQUIRED: 'true',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      setupToken: 'snr_setup_test_secret_token',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const missingTokenRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'founder',
        password: 'FounderPassword123!',
      },
    });
    expect(missingTokenRes.statusCode).toBe(401);

    const wrongTokenRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'founder',
        password: 'FounderPassword123!',
        setupToken: 'wrong_token',
      },
    });
    expect(wrongTokenRes.statusCode).toBe(401);

    const validTokenRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'founder',
        password: 'FounderPassword123!',
        setupToken: 'snr_setup_test_secret_token',
      },
    });
    expect(validTokenRes.statusCode).toBe(201);

    await app.close();
  });

  it('manages HttpOnly cookie sessions, session expiry, and logout revocation', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'alice',
        password: 'AliceSecretPassword123!',
      },
    });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'alice',
        password: 'AliceSecretPassword123!',
      },
    });
    expect(loginRes.statusCode).toBe(200);

    const setCookieHeader = loginRes.headers['set-cookie'];
    const rawCookieStr = Array.isArray(setCookieHeader)
      ? (setCookieHeader[0] ?? '')
      : (setCookieHeader ?? '');
    expect(rawCookieStr).toContain('HttpOnly');
    expect(rawCookieStr).toContain('SameSite=Lax');

    const sessionToken = extractCookieValue(
      setCookieHeader,
      SESSION_COOKIE_NAME,
    );
    expect(sessionToken).toBeTruthy();

    // Verify GET /api/auth/me works with cookie
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken ?? '',
      },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.username).toBe('alice');

    // Expire the session in DB and confirm 401
    const tokenHash = sha256Hex(sessionToken ?? '');
    activeDb
      .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .run('2000-01-01T00:00:00.000Z', tokenHash);

    const expiredMeRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken ?? '',
      },
    });
    expect(expiredMeRes.statusCode).toBe(401);

    // Restore future expiry, then test logout revocation
    activeDb
      .prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .run('2099-01-01T00:00:00.000Z', tokenHash);

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken ?? '',
      },
    });
    expect(logoutRes.statusCode).toBe(200);

    // Reusing the logged-out cookie token must return 401
    const afterLogoutRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken ?? '',
      },
    });
    expect(afterLogoutRes.statusCode).toBe(401);
    expect(repos.sessions.findActiveByTokenHash(tokenHash)).toBeNull();

    // Login again and verify that a stale cookie does NOT shadow a valid sessionToken query/header fallback
    const reloginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'alice',
        password: 'AliceSecretPassword123!',
      },
    });
    expect(reloginRes.statusCode).toBe(200);
    const freshToken = (reloginRes.json() as { sessionToken: string })
      .sessionToken;
    expect(freshToken).toBeTruthy();

    const withStaleCookieAndValidQuery = await app.inject({
      method: 'GET',
      url: `/api/auth/me?sessionToken=${encodeURIComponent(freshToken)}`,
      cookies: {
        [SESSION_COOKIE_NAME]: sessionToken ?? 'snr_sess_stale_cookie_token',
      },
    });
    expect(withStaleCookieAndValidQuery.statusCode).toBe(200);
    expect(withStaleCookieAndValidQuery.json().user.username).toBe('alice');

    // Conversely, a stale fallback header does NOT shadow a valid session cookie
    const withValidCookieAndStaleHeader = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: {
        [SESSION_COOKIE_NAME]: freshToken,
      },
      headers: {
        'x-sonora-session': sessionToken ?? 'snr_sess_stale_header_token',
      },
    });
    expect(withValidCookieAndStaleHeader.statusCode).toBe(200);
    expect(withValidCookieAndStaleHeader.json().user.username).toBe('alice');

    await app.close();
  });

  it('issues per-user API keys once, stores only SHA-256 hash, tracks lastUsedAt, and revokes keys', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'admin',
        password: 'AdminPassword123!',
      },
    });
    const sessionToken =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    const createKeyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      cookies: { [SESSION_COOKIE_NAME]: sessionToken },
      payload: { label: 'Subsonic Mobile App' },
    });
    expect(createKeyRes.statusCode).toBe(201);
    const createdBody = createKeyRes.json() as {
      apiKey: string;
      record: { id: string; keyPrefix: string; lastUsedAt: string | null };
    };
    expect(createdBody.apiKey).toMatch(/^snr_key_[0-9a-f]{48}$/);
    expect(createdBody.record.lastUsedAt).toBeNull();

    // Ensure raw key is not stored in SQLite
    const rawRow = activeDb
      .prepare('SELECT key_hash FROM api_keys WHERE id = ?')
      .get(createdBody.record.id) as { key_hash: string };
    expect(rawRow.key_hash).toBe(sha256Hex(createdBody.apiKey));
    expect(rawRow.key_hash).not.toBe(createdBody.apiKey);

    // Listing keys never returns plaintext apiKey
    const listKeysRes = await app.inject({
      method: 'GET',
      url: '/api/auth/api-keys',
      cookies: { [SESSION_COOKIE_NAME]: sessionToken },
    });
    expect(listKeysRes.statusCode).toBe(200);
    expect(JSON.stringify(listKeysRes.json())).not.toContain(
      createdBody.apiKey,
    );

    // Authenticate with Authorization: Bearer <apiKey>
    const bearerMeRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {
        authorization: `Bearer ${createdBody.apiKey}`,
      },
    });
    expect(bearerMeRes.statusCode).toBe(200);
    expect(bearerMeRes.json().user.username).toBe('admin');

    // Authenticate with X-API-Key header and verify lastUsedAt was updated
    const headerListRes = await app.inject({
      method: 'GET',
      url: '/api/auth/api-keys',
      headers: {
        'x-api-key': createdBody.apiKey,
      },
    });
    expect(headerListRes.statusCode).toBe(200);
    expect(headerListRes.json().apiKeys[0].lastUsedAt).toBeTruthy();

    // Revoke the API key
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/auth/api-keys/${createdBody.record.id}`,
      cookies: { [SESSION_COOKIE_NAME]: sessionToken },
    });
    expect(revokeRes.statusCode).toBe(200);

    // Subsequent requests with revoked API key must fail with 401
    const afterRevokeRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {
        authorization: `Bearer ${createdBody.apiKey}`,
      },
    });
    expect(afterRevokeRes.statusCode).toBe(401);

    await app.close();
  });

  it('enforces admin role on every admin route, supports single-use invitations, and enforces login lockout + audit logging', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'superadmin',
        password: 'SuperAdminPassword123!',
      },
    });
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    // Admin creates a standard user directly
    const createUserRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'bob',
        password: 'BobPassword123!',
        roleName: 'user',
      },
    });
    expect(createUserRes.statusCode).toBe(201);
    expect(createUserRes.json().user.roleName).toBe('user');

    // Login as standard user 'bob'
    const bobLoginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'bob',
        password: 'BobPassword123!',
      },
    });
    const bobCookie =
      extractCookieValue(
        bobLoginRes.headers['set-cookie'],
        SESSION_COOKIE_NAME,
      ) ?? '';

    // Verify role enforcement (403 Forbidden) on EVERY admin route for non-admin user 'bob'
    const adminRoutesToCheck: Array<{
      method: 'GET' | 'POST';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: 'GET', url: '/api/admin/users' },
      {
        method: 'POST',
        url: '/api/admin/users',
        payload: { username: 'hacker', password: 'HackerPassword123!' },
      },
      {
        method: 'POST',
        url: '/api/admin/invitations',
        payload: { roleName: 'user', expiresInHours: 24 },
      },
      { method: 'GET', url: '/api/admin/audit-log' },
    ];

    for (const route of adminRoutesToCheck) {
      const forbiddenRes = await app.inject(
        route.payload
          ? {
              method: route.method,
              url: route.url,
              cookies: { [SESSION_COOKIE_NAME]: bobCookie },
              payload: route.payload,
            }
          : {
              method: route.method,
              url: route.url,
              cookies: { [SESSION_COOKIE_NAME]: bobCookie },
            },
      );
      expect(forbiddenRes.statusCode).toBe(403);
    }

    // Admin creates a single-use invitation link
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/admin/invitations',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { roleName: 'user', expiresInHours: 48 },
    });
    expect(inviteRes.statusCode).toBe(201);
    const { invitationToken } = inviteRes.json() as {
      invitationToken: string;
      invitePath: string;
    };
    expect(invitationToken).toMatch(/^snr_inv_[0-9a-f]{48}$/);

    // Redeem the single-use invitation once -> 201 Created
    const redeemRes = await app.inject({
      method: 'POST',
      url: '/api/auth/invite/redeem',
      payload: {
        invitationToken,
        username: 'charlie',
        password: 'CharliePassword123!',
      },
    });
    expect(redeemRes.statusCode).toBe(201);
    expect(redeemRes.json().user.username).toBe('charlie');

    // Reusing the same single-use invitation must fail with 400
    const reuseInviteRes = await app.inject({
      method: 'POST',
      url: '/api/auth/invite/redeem',
      payload: {
        invitationToken,
        username: 'charlie_clone',
        password: 'CharliePassword123!',
      },
    });
    expect(reuseInviteRes.statusCode).toBe(400);

    // Trigger 5 failed login attempts on 'bob' to activate exponential lockout backoff
    for (let attempt = 1; attempt <= 5; attempt++) {
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          username: 'bob',
          password: 'WrongPassword!',
        },
      });
      expect(failRes.statusCode).toBe(401);
    }

    // 6th attempt even with right password while locked returns 429 RATE_LIMITED
    const lockedRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'bob',
        password: 'BobPassword123!',
      },
    });
    expect(lockedRes.statusCode).toBe(429);

    // Verify audit log entries recorded all admin and security events
    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/admin/audit-log',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(auditRes.statusCode).toBe(200);
    const actions = (
      auditRes.json() as { auditLog: Array<{ action: string }> }
    ).auditLog.map((e) => e.action);
    expect(actions).toContain('setup.admin_created');
    expect(actions).toContain('admin.user_created');
    expect(actions).toContain('admin.invitation_created');
    expect(actions).toContain('user.invite_redeemed');
    expect(actions).toContain('auth.account_locked');

    await app.close();
  });

  it('rejects forged development session tokens and redacts sensitive URL query parameters', async () => {
    expect(
      redactSensitiveUrlQuery(
        '/api/stream/track-1?format=mp3&sessionToken=snr_sess_secret&apiKey=snr_key_secret&p=pass&t=tok',
      ),
    ).toBe(
      '/api/stream/track-1?format=mp3&sessionToken=[REDACTED]&apiKey=[REDACTED]&p=[REDACTED]&t=[REDACTED]',
    );
    expect(redactSensitiveUrlQuery('/api/v1/albums')).toBe('/api/v1/albums');

    const config = parseEnvConfig({
      NODE_ENV: 'development',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'admin',
        password: 'StrongAdminPassword123!',
      },
    });
    expect(setupRes.statusCode).toBe(201);

    const devSessionRes = await app.inject({
      method: 'POST',
      url: '/api/auth/dev-session',
    });
    expect(devSessionRes.statusCode).toBe(404);

    const forgedToken = `snr_sess_${'a'.repeat(64)}`;
    const forgedMeRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {
        'x-sonora-session': forgedToken,
      },
    });
    expect(forgedMeRes.statusCode).toBe(401);

    // Without TRUST_PROXY=true, client-supplied X-Forwarded-Proto: https must not force SameSite=None
    const loginSpoofProto = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        'x-forwarded-proto': 'https',
      },
      payload: {
        username: 'admin',
        password: 'StrongAdminPassword123!',
      },
    });
    expect(loginSpoofProto.statusCode).toBe(200);
    const spoofSetCookie = String(loginSpoofProto.headers['set-cookie'] ?? '');
    expect(spoofSetCookie.toLowerCase()).toContain('samesite=lax');
    expect(spoofSetCookie.toLowerCase()).not.toContain('samesite=none');

    await app.close();
  });

  it('enforces Secure cookies, HSTS, and worker-src CSP in production by default, and allows plain HTTP cookies only with ALLOW_INSECURE_LAN_COOKIES=true', async () => {
    const strictConfig = parseEnvConfig({
      NODE_ENV: 'production',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const strictApp = await buildServer({
      config: strictConfig,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const strictSetupRes = await strictApp.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'prodadmin',
        password: 'StrongProdPassword123!',
      },
    });
    expect(strictSetupRes.statusCode).toBe(201);
    const strictCookieHeader = String(
      strictSetupRes.headers['set-cookie'] ?? '',
    );
    expect(strictCookieHeader.toLowerCase()).toContain('secure');
    expect(strictCookieHeader.toLowerCase()).toContain('httponly');
    expect(strictSetupRes.headers['strict-transport-security']).toContain(
      'max-age=63072000',
    );
    const cspHeader = String(
      strictSetupRes.headers['content-security-policy'] ?? '',
    );
    expect(cspHeader).toContain("worker-src 'self' blob:");
    expect(cspHeader).not.toContain('fonts.googleapis.com');
    expect(cspHeader).not.toContain('fonts.gstatic.com');
    await strictApp.close();
    activeDb.close();

    const lanConfig = parseEnvConfig({
      NODE_ENV: 'production',
      ALLOW_INSECURE_LAN_COOKIES: 'true',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const lanApp = await buildServer({
      config: lanConfig,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const lanSetupRes = await lanApp.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'lanadmin',
        password: 'StrongLanPassword123!',
      },
    });
    expect(lanSetupRes.statusCode).toBe(201);
    const lanCookieHeader = String(lanSetupRes.headers['set-cookie'] ?? '');
    expect(lanCookieHeader.toLowerCase()).not.toContain('secure');
    expect(lanCookieHeader.toLowerCase()).toContain('samesite=lax');
    expect(lanSetupRes.headers['strict-transport-security']).toBeUndefined();

    const lanSession = extractCookieValue(
      lanSetupRes.headers['set-cookie'],
      SESSION_COOKIE_NAME,
    );
    expect(lanSession).toBeTruthy();
    const meRes = await lanApp.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: lanSession ?? '' },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.username).toBe('lanadmin');

    await lanApp.close();
  });
});
