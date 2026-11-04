import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type AudioPresetsListResponse,
  type CustomAudioPreset,
  getBuiltInAudioPresetEntry,
  parseEnvConfig,
} from '@sonora/core';
import { createDatabase, runMigrations } from '@sonora/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer, TEST_ARGON2ID_PARAMS } from '../index.js';

describe('REST v1 Custom Audio Effect Presets (/api/v1/audio-presets)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-presets-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('lists built-in presets and allows authenticated users to create, rename, update, and delete custom presets with ownership checks', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: path.join(tempDir, 'media'),
      COVER_CACHE_DIR: path.join(tempDir, 'covers'),
      TRANSCODE_CACHE_DIR: path.join(tempDir, 'transcodes'),
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    // 1. Setup admin user (Alice) and second user (Bob)
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: {
        username: 'alice',
        password: 'AliceStrongPassword!2026',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const aliceCookie = setupRes.headers['set-cookie'];
    expect(aliceCookie).toBeDefined();
    const aliceCookieHeader = Array.isArray(aliceCookie)
      ? (aliceCookie[0] ?? '')
      : (aliceCookie ?? '');

    const createBobRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: aliceCookieHeader },
      payload: {
        username: 'bob',
        password: 'BobStrongPassword!2026',
        roleName: 'user',
      },
    });
    expect(createBobRes.statusCode).toBe(201);

    const bobLoginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        username: 'bob',
        password: 'BobStrongPassword!2026',
      },
    });
    expect(bobLoginRes.statusCode).toBe(200);
    const bobCookie = bobLoginRes.headers['set-cookie'];
    const bobCookieHeader = Array.isArray(bobCookie)
      ? (bobCookie[0] ?? '')
      : (bobCookie ?? '');

    // 2. List audio presets initially
    const listInitialRes = await app.inject({
      method: 'GET',
      url: '/api/v1/audio-presets',
      headers: { cookie: aliceCookieHeader },
    });
    expect(listInitialRes.statusCode).toBe(200);
    const initialBody = listInitialRes.json<AudioPresetsListResponse>();
    expect(initialBody.builtInPresets.length).toBe(12);
    expect(initialBody.customPresets).toEqual([]);

    // 3. Alice creates a custom Slowed + Reverb preset with an out-of-range parameter to verify server-side clamping
    const slowedBase =
      getBuiltInAudioPresetEntry('slowed-reverb').defaultDefinition;
    const createPresetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/audio-presets',
      headers: { cookie: aliceCookieHeader },
      payload: {
        name: 'Midnight Tape Drift',
        definition: {
          ...slowedBase,
          parameters: {
            playbackRate: 0.5, // will clamp to 0.75 min for slowed-reverb
            wetMix: 0.52,
            reverbDecaySec: 4.4,
            lowpassHz: 4100,
          },
        },
      },
    });
    expect(createPresetRes.statusCode).toBe(201);
    const createdPreset = createPresetRes.json<{
      preset: CustomAudioPreset;
    }>().preset;
    expect(createdPreset.name).toBe('Midnight Tape Drift');
    expect(createdPreset.basePresetId).toBe('slowed-reverb');
    expect(createdPreset.definition.parameters['playbackRate']).toBe(0.75);
    expect(createdPreset.definition.parameters['wetMix']).toBeCloseTo(0.52, 2);

    // 4. Bob cannot see, rename, or delete Alice's custom preset
    const bobListRes = await app.inject({
      method: 'GET',
      url: '/api/v1/audio-presets',
      headers: { cookie: bobCookieHeader },
    });
    expect(bobListRes.json<AudioPresetsListResponse>().customPresets).toEqual(
      [],
    );

    const bobPatchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/audio-presets/${createdPreset.id}`,
      headers: { cookie: bobCookieHeader },
      payload: { name: 'Hijacked Preset' },
    });
    expect(bobPatchRes.statusCode).toBe(403);

    const bobDeleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/audio-presets/${createdPreset.id}`,
      headers: { cookie: bobCookieHeader },
    });
    expect(bobDeleteRes.statusCode).toBe(403);

    // 5. Alice renames her custom preset
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/audio-presets/${createdPreset.id}`,
      headers: { cookie: aliceCookieHeader },
      payload: {
        name: 'Late Night Cathedral Slowed',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json<{ preset: CustomAudioPreset }>().preset.name).toBe(
      'Late Night Cathedral Slowed',
    );

    // 6. Alice deletes her custom preset
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/audio-presets/${createdPreset.id}`,
      headers: { cookie: aliceCookieHeader },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json<{ deleted: boolean }>().deleted).toBe(true);

    const listAfterDeleteRes = await app.inject({
      method: 'GET',
      url: '/api/v1/audio-presets',
      headers: { cookie: aliceCookieHeader },
    });
    expect(
      listAfterDeleteRes.json<AudioPresetsListResponse>().customPresets,
    ).toEqual([]);

    await app.close();
    db.close();
  });
});
