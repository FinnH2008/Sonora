import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEnvConfig } from '@sonora/core';
import { writeSyntheticAudioFile } from '@sonora/scanner';
import { type SonoraRuntime, startSonora } from '../runtime.js';

describe('startSonora', () => {
  let directory: string;
  let runtime: SonoraRuntime | null = null;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-runtime-'));
  });

  afterEach(async () => {
    await runtime?.close();
    runtime = null;
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function start(): Promise<SonoraRuntime> {
    return startSonora({
      ...parseEnvConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        DATABASE_PATH: path.join(directory, 'sonora.db'),
        MEDIA_ROOT: path.join(directory, 'music'),
        COVER_CACHE_DIR: path.join(directory, 'covers'),
        TRANSCODE_CACHE_DIR: path.join(directory, 'transcodes'),
        RENDER_CACHE_DIR: path.join(directory, 'renders'),
        AUDIO_ANALYSIS_ENABLED: 'false',
      }),
      PORT: 0,
    });
  }

  it('listens, reads a library on request and keeps it after a restart', async () => {
    const music = path.join(directory, 'music');
    fs.mkdirSync(music);
    writeSyntheticAudioFile(path.join(music, 'song.wav'));
    runtime = await start();
    const address = runtime.app.server.address();
    expect(typeof address === 'object' && address?.port).toBeGreaterThan(0);

    const library = runtime.repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: music,
      isEnabled: true,
    });
    await runtime.scanLibrary(library.id);
    await vi.waitFor(() => {
      expect(
        runtime?.repos.libraries.listPublicLibrarySummaries()[0]?.trackCount,
      ).toBe(1);
    });

    const [first, second] = await Promise.all([
      runtime.close(),
      runtime.close(),
    ]);
    expect([first, second]).toEqual([true, true]);
    expect(runtime.db.open).toBe(false);

    runtime = await start();
    expect(runtime.repos.libraries.listLibraries()).toHaveLength(1);
  });
});
