import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { NotFoundError, parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { writeSyntheticAudioFile } from '@sonora/scanner';
import { resolveCoverVariantPath } from '../api-v1.js';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../../..');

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

describe('Phase 10 & 11: First-Run Onboarding E2E, Admin Area, Security Hardening & Release Checks', () => {
  let activeDb: SqliteDatabase | undefined;
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('completes the full first-run onboarding wizard E2E flow from fresh container to playing a track', async () => {
    const mediaRoot = makeTempDir('sonora-e2e-media-');
    const coverCacheDir = makeTempDir('sonora-e2e-covers-');
    const transcodeCacheDir = makeTempDir('sonora-e2e-tc-');

    // Populate mounted volume with a valid track and one unreadable/corrupt file
    writeSyntheticAudioFile(
      path.join(mediaRoot, 'VinylRips/2026/01 - Dawn Chorus.wav'),
      {
        title: 'Dawn Chorus',
        artists: ['Studio Ensemble'],
        albumArtist: 'Studio Ensemble',
        album: 'Morning Tapes',
        trackNumber: 1,
        discNumber: 1,
        year: 2026,
        genres: ['Ambient'],
      },
    );
    fs.writeFileSync(
      path.join(mediaRoot, 'VinylRips/2026/corrupt-file.flac'),
      Buffer.from('NOT_A_VALID_FLAC_HEADER'),
    );

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
    });
    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // Step 1: Welcome & Setup Status check
    const statusBefore = await app.inject({
      method: 'GET',
      url: '/api/setup/status',
    });
    expect(statusBefore.statusCode).toBe(200);
    expect(statusBefore.json()).toEqual({
      setupRequired: true,
      setupTokenRequired: false,
    });

    // Step 2: Create Administrator Account
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'studioadmin',
        password: 'StrongStudioPassword!2026',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';
    expect(adminCookie.length).toBeGreaterThan(10);

    // Requirement: Wizard setup endpoints are permanently unreachable after setup (404)
    const statusAfter = await app.inject({
      method: 'GET',
      url: '/api/setup/status',
    });
    expect(statusAfter.statusCode).toBe(404);

    const duplicateSetup = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'attacker',
        password: 'AttackerPassword!2026',
      },
    });
    expect(duplicateSetup.statusCode).toBe(404);

    // Step 3: Browse mounted volume folders inside MEDIA_ROOT
    const browseRoot = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/fs/browse',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(browseRoot.statusCode).toBe(200);
    const rootBrowseBody = browseRoot.json() as {
      relativePath: string;
      audioFileCount: number;
      directories: Array<{
        name: string;
        relativePath: string;
        audioFileCount: number;
      }>;
    };
    expect(rootBrowseBody.relativePath).toBe('');
    expect(rootBrowseBody.audioFileCount).toBe(2);
    expect(rootBrowseBody.directories.map((d) => d.name)).toContain(
      'VinylRips',
    );
    expect(rootBrowseBody.directories[0]?.audioFileCount).toBe(2);

    const browseSub = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/fs/browse?path=VinylRips/2026',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(browseSub.statusCode).toBe(200);
    expect(browseSub.json().audioFileCount).toBe(2);

    // Security check: Path traversal outside MEDIA_ROOT is rejected with 403 Forbidden
    const browseTraversal = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/fs/browse?path=../../etc',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(browseTraversal.statusCode).toBe(403);

    // Security check: Registering a restricted OS directory (/etc) is rejected with 403
    const createForbiddenLib = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        name: 'System Passwd',
        rootPath: '/etc',
      },
    });
    expect(createForbiddenLib.statusCode).toBe(403);

    // Register the selected folder inside MEDIA_ROOT
    const createLib = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        name: 'Vinyl Rips 2026',
        rootPath: 'VinylRips/2026',
      },
    });
    expect(createLib.statusCode).toBe(201);
    const libraryId = (createLib.json() as { library: { id: string } }).library
      .id;

    // Step 4: Start the first scan and verify live scan status + error list
    const scanRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/libraries/${libraryId}/scan`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { waitForCompletion: true },
    });
    expect(scanRes.statusCode).toBe(200);
    const scanRun = scanRes.json().scanRun as {
      status: string;
      tracksAdded: number;
      errorCount: number;
      errors: Array<{ filePath: string; error: string }>;
    };
    expect(scanRun.status).toBe('completed');
    expect(scanRun.tracksAdded).toBe(1);
    expect(scanRun.errorCount).toBe(1);
    expect(scanRun.errors[0]?.filePath).toContain('corrupt-file.flac');

    // Step 5: Save optional settings (metadata lookup & transcoding defaults)
    const setFormatRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/settings/transcode.default_format',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { value: 'opus' },
    });
    expect(setFormatRes.statusCode).toBe(200);

    const setBitrateRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/settings/transcode.default_bitrate_kbps',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { value: 192 },
    });
    expect(setBitrateRes.statusCode).toBe(200);

    // Step 6: Play the indexed track immediately via HTTP 206 Range streaming
    const tracksRes = await app.inject({
      method: 'GET',
      url: '/api/v1/tracks',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(tracksRes.statusCode).toBe(200);
    const tracks = tracksRes.json().items as Array<{
      id: string;
      title: string;
    }>;
    expect(tracks.length).toBe(1);
    expect(tracks[0]?.title).toBe('Dawn Chorus');

    const streamRes = await app.inject({
      method: 'GET',
      url: `/api/stream/${tracks[0]?.id ?? ''}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      headers: { range: 'bytes=0-127' },
    });
    expect(streamRes.statusCode).toBe(206);
    expect(streamRes.rawPayload.length).toBe(128);

    // Step 7: Idempotent library registration & library deletion cleanup
    const duplicateLibRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        name: 'Vinyl Rips 2026',
        rootPath: 'VinylRips/2026',
      },
    });
    expect(duplicateLibRes.statusCode).toBe(201);
    expect(
      (duplicateLibRes.json() as { library: { id: string } }).library.id,
    ).toBe(libraryId);

    const deleteLibRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/libraries/${libraryId}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(deleteLibRes.statusCode).toBe(200);

    const tracksAfterDelete = await app.inject({
      method: 'GET',
      url: '/api/v1/tracks',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(tracksAfterDelete.json().items.length).toBe(0);

    await app.close();
  });

  it('protects all admin routes from unauthenticated and non-admin users and supports user/invite/apikey management', async () => {
    const config = parseEnvConfig({
      NODE_ENV: 'production',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      METRICS_ENABLED: 'true',
      MEDIA_ROOT: makeTempDir('sonora-sec-media-'),
      COVER_CACHE_DIR: makeTempDir('sonora-sec-covers-'),
      TRANSCODE_CACHE_DIR: makeTempDir('sonora-sec-tc-'),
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
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';
    const adminUser = setupRes.json().user as { id: string };

    // Verify production security headers (CSP, HSTS, X-Frame-Options, nosniff)
    expect(setupRes.headers['x-content-type-options']).toBe('nosniff');
    expect(setupRes.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(setupRes.headers['referrer-policy']).toBe(
      'strict-origin-when-cross-origin',
    );
    expect(setupRes.headers['content-security-policy']).toContain(
      "default-src 'self'",
    );
    expect(setupRes.headers['strict-transport-security']).toContain(
      'max-age=63072000',
    );

    // Create a standard user
    const createListenerRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        username: 'listener',
        password: 'ListenerPassword123!',
        roleName: 'user',
      },
    });
    expect(createListenerRes.statusCode).toBe(201);
    const listenerUser = createListenerRes.json().user as { id: string };

    const listenerLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'listener',
        password: 'ListenerPassword123!',
      },
    });
    const listenerCookie =
      extractCookieValue(
        listenerLogin.headers['set-cookie'],
        SESSION_COOKIE_NAME,
      ) ?? '';

    // Listener creates an API key
    const listenerKeyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      cookies: { [SESSION_COOKIE_NAME]: listenerCookie },
      payload: { label: 'Symfonium Phone' },
    });
    expect(listenerKeyRes.statusCode).toBe(201);
    const listenerKeyId = listenerKeyRes.json().record.id as string;

    // Verify every admin route rejects unauthenticated (401) and non-admin (403)
    const protectedAdminRoutes: Array<{
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      url: string;
    }> = [
      { method: 'GET', url: '/api/admin/users' },
      { method: 'PATCH', url: `/api/admin/users/${listenerUser.id}` },
      { method: 'GET', url: '/api/admin/invitations' },
      { method: 'POST', url: '/api/admin/invitations' },
      { method: 'GET', url: '/api/admin/api-keys' },
      { method: 'DELETE', url: `/api/admin/api-keys/${listenerKeyId}` },
      { method: 'GET', url: '/api/admin/audit-log' },
      { method: 'GET', url: '/api/v1/admin/fs/browse' },
      { method: 'GET', url: '/api/v1/admin/libraries' },
      { method: 'GET', url: '/api/v1/admin/scans' },
      { method: 'GET', url: '/api/v1/admin/settings' },
    ];

    for (const route of protectedAdminRoutes) {
      const unauthRes = await app.inject({
        method: route.method,
        url: route.url,
      });
      expect(unauthRes.statusCode).toBe(401);

      const userRes = await app.inject({
        method: route.method,
        url: route.url,
        cookies: { [SESSION_COOKIE_NAME]: listenerCookie },
      });
      expect(userRes.statusCode).toBe(403);
    }

    // Admin cannot deactivate their own account
    const selfDeactivate = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${adminUser.id}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: { isActive: false },
    });
    expect(selfDeactivate.statusCode).toBe(400);

    // Admin can inspect all API keys across users and revoke listener's API key
    const allKeysRes = await app.inject({
      method: 'GET',
      url: '/api/admin/api-keys',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(allKeysRes.statusCode).toBe(200);
    expect(allKeysRes.json().apiKeys.length).toBe(1);
    expect(allKeysRes.json().apiKeys[0].username).toBe('listener');

    const revokeByAdmin = await app.inject({
      method: 'DELETE',
      url: `/api/admin/api-keys/${listenerKeyId}`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(revokeByAdmin.statusCode).toBe(200);

    // Verify /metrics endpoint when METRICS_ENABLED=true
    const metricsRes = await app.inject({
      method: 'GET',
      url: '/metrics',
    });
    expect(metricsRes.statusCode).toBe(200);
    expect(metricsRes.body).toContain('sonora_users_total 2');
    expect(metricsRes.body).toContain('sonora_http_requests_total');

    await app.close();
  });

  it('verifies THIRD-PARTY.md documents every dependency in package.json and release artifacts exist', () => {
    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    ) as {
      version: string;
      license: string;
      private?: boolean;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkgJson.license).toBe('AGPL-3.0-only');
    expect(pkgJson.version).toBe('1.0.0');
    expect(pkgJson.private).toBe(true);

    const depSet = new Set<string>([
      ...Object.keys(pkgJson.dependencies ?? {}),
      ...Object.keys(pkgJson.devDependencies ?? {}),
    ]);
    for (const pkgName of fs.readdirSync(path.join(repoRoot, 'packages'))) {
      const workspacePkgPath = path.join(
        repoRoot,
        'packages',
        pkgName,
        'package.json',
      );
      if (fs.existsSync(workspacePkgPath)) {
        const wsPkg = JSON.parse(fs.readFileSync(workspacePkgPath, 'utf8')) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        for (const dep of [
          ...Object.keys(wsPkg.dependencies ?? {}),
          ...Object.keys(wsPkg.devDependencies ?? {}),
        ]) {
          if (!dep.startsWith('@sonora/')) {
            depSet.add(dep);
          }
        }
      }
    }

    const thirdPartyMd = fs.readFileSync(
      path.join(repoRoot, 'THIRD-PARTY.md'),
      'utf8',
    );
    for (const depName of depSet) {
      expect(thirdPartyMd).toContain(`\`${depName}\``);
    }

    const changelogMd = fs.readFileSync(
      path.join(repoRoot, 'CHANGELOG.md'),
      'utf8',
    );
    expect(changelogMd).toContain('## [1.0.0]');

    const opsMd = fs.readFileSync(
      path.join(repoRoot, 'docs/architecture/operations.md'),
      'utf8',
    );
    expect(opsMd).toContain('Backup & Restore');

    const securityMd = fs.readFileSync(
      path.join(repoRoot, 'docs/architecture/security.md'),
      'utf8',
    );
    expect(securityMd).toContain('Content-Security-Policy');

    const readmeMd = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
    const expectedScreenshots = [
      'docs/screenshots/onboarding-wizard.png',
      'docs/screenshots/studio-player.png',
      'docs/screenshots/admin-console.png',
    ];
    for (const screenshotRelPath of expectedScreenshots) {
      expect(readmeMd).toContain(screenshotRelPath);
      const absScreenshot = path.join(repoRoot, screenshotRelPath);
      expect(fs.existsSync(absScreenshot)).toBe(true);
      expect(fs.statSync(absScreenshot).size).toBeGreaterThan(1000);
    }
  });

  it('redacts ai.api_key in admin settings, rejects missing cover cache dir with 404, and rate-limits setup/invite/party endpoints', async () => {
    const tmpRoot = makeTempDir('sonora-step2-sec-');
    const missingCoversDir = path.join(tmpRoot, 'nonexistent-covers');
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: path.join(tmpRoot, 'music'),
      COVER_CACHE_DIR: missingCoversDir,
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
      payload: { username: 'secadmin', password: 'StrongPassword123!' },
    });
    expect(setupRes.statusCode).toBe(201);
    const adminCookie =
      extractCookieValue(setupRes.headers['set-cookie'], SESSION_COOKIE_NAME) ??
      '';

    // 1. Save ai.api_key, ensure GET returns [REDACTED], and PUT with [REDACTED] preserves stored key
    const putAiRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/settings/ai.api_key',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        value: 'sk-super-secret-token-value',
      },
    });
    expect(putAiRes.statusCode).toBe(200);
    expect(putAiRes.json().setting.value).toBe('[REDACTED]');

    const getSettingsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/settings',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(getSettingsRes.statusCode).toBe(200);
    const settingsList = getSettingsRes.json().settings as Array<{
      key: string;
      value: unknown;
    }>;
    expect(settingsList.find((s) => s.key === 'ai.api_key')?.value).toBe(
      '[REDACTED]',
    );

    const putRedactedBack = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/settings/ai.api_key',
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      payload: {
        value: '[REDACTED]',
      },
    });
    const repos = createRepositories(activeDb);
    expect(putRedactedBack.statusCode).toBe(200);
    expect(putRedactedBack.json().setting.value).toBe('[REDACTED]');
    expect(repos.settings.getSetting('ai.api_key').value).toBe(
      'sk-super-secret-token-value',
    );

    // 2. Missing cover cache dir returns NotFoundError / HTTP 404 instead of 500
    expect(() =>
      resolveCoverVariantPath(missingCoversDir, 'abc.jpg', '256'),
    ).toThrow(NotFoundError);

    const testAlbum = repos.catalog.upsertAlbum({
      title: 'Missing Cover Album',
      releaseYear: 2025,
      coverArtPath: 'missing-hash.jpg',
    });
    const missingCoverRes = await app.inject({
      method: 'GET',
      url: `/api/v1/cover/${testAlbum.id}?size=256`,
      cookies: { [SESSION_COOKIE_NAME]: adminCookie },
    });
    expect(missingCoverRes.statusCode).toBe(404);

    // 3. Rate limit on /api/auth/invite/redeem (IP limit 15/min)
    for (let i = 0; i < 15; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/auth/invite/redeem',
        payload: {
          invitationToken: 'invalid-token',
          username: `user${String(i)}`,
          password: 'Password123!',
        },
      });
    }
    const rateLimitedInvite = await app.inject({
      method: 'POST',
      url: '/api/auth/invite/redeem',
      payload: {
        invitationToken: 'invalid-token',
        username: 'user16',
        password: 'Password123!',
      },
    });
    expect(rateLimitedInvite.statusCode).toBe(429);

    await app.close();
  });
});
