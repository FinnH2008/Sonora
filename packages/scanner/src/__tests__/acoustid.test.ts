import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { identifyByFingerprint, parseAcoustIdResponse } from '../acoustid.js';
import { writeSyntheticAudioFile } from '../index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-acoustid-'));
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const answer = {
  status: 'ok',
  results: [
    {
      score: 0.97,
      recordings: [
        {
          id: 'rec-1',
          title: 'Stück',
          artists: [{ name: 'Testband' }],
          releasegroups: [
            {
              title: 'Sampler',
              type: 'Album',
              secondarytypes: ['Compilation'],
            },
            { title: 'Das Album', type: 'Album' },
          ],
        },
        { id: 'rec-2', title: 'Stück', artists: [{ name: 'Testband' }] },
        { id: 'rec-3' },
      ],
    },
  ],
};

describe('AcoustID', () => {
  it('nimmt das reguläre Album und lässt Doppelte weg', () => {
    expect(parseAcoustIdResponse(answer)).toEqual([
      {
        score: 0.97,
        recordingMbid: 'rec-1',
        title: 'Stück',
        artists: ['Testband'],
        album: 'Das Album',
      },
    ]);
    expect(() => parseAcoustIdResponse({ status: 'error' })).toThrow('Dienste');
  });

  it('schickt den Fingerabdruck der Datei', async () => {
    const file = path.join(dir, 'a.wav');
    writeSyntheticAudioFile(file, { title: 'x', durationMs: 31_000 });
    let body = new URLSearchParams();
    const matches = await identifyByFingerprint(file, {
      apiKey: 'key',
      durationMs: 31_000,
      fetchImpl: async (_url, init) => {
        body = init?.body as URLSearchParams;
        return new Response(JSON.stringify(answer));
      },
    });
    expect(matches).toHaveLength(1);
    expect(body.get('client')).toBe('key');
    expect(body.get('duration')).toBe('31');
    expect(body.get('fingerprint')?.length).toBeGreaterThan(20);
  });
});
