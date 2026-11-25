import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import {
  createOnlineMetadataClient,
  createSyntheticPngBuffer,
  enrichMissingArtistImages,
} from '../index.js';
import { isFreeLicense } from '../online-metadata.js';

interface MockOptions {
  license?: string;
  artistName?: string;
  calls?: string[];
}

function createMockFetch(options: MockOptions = {}): typeof fetch {
  const png = createSyntheticPngBuffer();
  return (async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    options.calls?.push(url);
    const json = (body: unknown): Response =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    if (url.includes('/ws/2/artist/?query=')) {
      return json({
        artists: [
          { id: 'mbid-artist-1', name: options.artistName ?? 'Test Artist' },
        ],
      });
    }
    if (url.includes('/ws/2/artist/mbid-artist-1')) {
      return json({
        id: 'mbid-artist-1',
        relations: [
          {
            type: 'wikidata',
            url: { resource: 'https://www.wikidata.org/wiki/Q42' },
          },
        ],
      });
    }
    if (url.includes('Special:EntityData/Q42.json')) {
      return json({
        entities: {
          Q42: {
            claims: {
              P18: [
                {
                  rank: 'normal',
                  mainsnak: { datavalue: { value: 'Test Artist 2020.jpg' } },
                },
              ],
            },
          },
        },
      });
    }
    if (url.includes('commons.wikimedia.org/w/api.php')) {
      return json({
        query: {
          pages: {
            '1': {
              imageinfo: [
                {
                  thumburl:
                    'https://upload.wikimedia.org/thumb/Test_Artist_2020.jpg',
                  descriptionurl:
                    'https://commons.wikimedia.org/wiki/File:Test_Artist_2020.jpg',
                  extmetadata: {
                    LicenseShortName: {
                      value: options.license ?? 'CC BY-SA 4.0',
                    },
                    Artist: { value: '<a href="x">Jane Photographer</a>' },
                  },
                },
              ],
            },
          },
        },
      });
    }
    if (url.startsWith('https://upload.wikimedia.org/')) {
      return new Response(new Uint8Array(png), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

describe('online artist portraits (Wikidata / Wikimedia Commons)', () => {
  let tempRoot: string;
  let db: SqliteDatabase;
  let repos: SonoraRepositories;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-artist-img-'));
    fs.mkdirSync(path.join(tempRoot, 'covers'), { recursive: true });
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  function seedArtist(name: string): void {
    const lib =
      repos.libraries.listLibraries()[0] ??
      repos.libraries.createLibrary({
        name: 'Lib',
        rootPath: '/music/artist-img',
      });
    repos.catalog.ingestSkeletonTracksBatch([
      {
        libraryId: lib.id,
        filePath: `${name}/Album/01.flac`,
        fileSizeBytes: 1000,
        fileMtimeMs: 1000,
        fileHashSha256: `hash-${name}`,
        codec: 'flac',
        container: 'FLAC',
        title: 'Track',
        albumTitle: 'Album',
        artistName: name,
      },
    ]);
  }

  it('accepts only freely licensed Commons files', () => {
    expect(isFreeLicense('CC BY-SA 4.0')).toBe(true);
    expect(isFreeLicense('CC0')).toBe(true);
    expect(isFreeLicense('Public domain')).toBe(true);
    expect(isFreeLicense('Fair use')).toBe(false);
    expect(isFreeLicense('')).toBe(false);
  });

  it('resolves MusicBrainz → Wikidata P18 → Commons with attribution', async () => {
    const client = createOnlineMetadataClient({
      fetchImpl: createMockFetch(),
      minIntervalMs: 0,
    });
    const result = await client.lookupArtistImage({
      artistName: 'Test Artist',
    });
    expect(result?.ext).toBe('.png');
    expect(result?.attribution).toContain('Jane Photographer');
    expect(result?.attribution).toContain('CC BY-SA 4.0');
    expect(result?.attribution).toContain('commons.wikimedia.org/wiki/File:');
  });

  it('rejects non-free licenses and inexact artist names', async () => {
    const nonFree = createOnlineMetadataClient({
      fetchImpl: createMockFetch({ license: 'Fair use' }),
      minIntervalMs: 0,
    });
    expect(
      await nonFree.lookupArtistImage({ artistName: 'Test Artist' }),
    ).toBeNull();

    const wrongName = createOnlineMetadataClient({
      fetchImpl: createMockFetch({ artistName: 'Someone Else' }),
      minIntervalMs: 0,
    });
    expect(
      await wrongName.lookupArtistImage({ artistName: 'Test Artist' }),
    ).toBeNull();
  });

  it('stores portraits only when lookup is enabled and does not retry failures', async () => {
    seedArtist('Test Artist');
    const calls: string[] = [];
    const client = createOnlineMetadataClient({
      fetchImpl: createMockFetch({ calls }),
      minIntervalMs: 0,
    });
    const coverCacheDir = path.join(tempRoot, 'covers');

    // Disabled by default → no network, nothing stored
    expect(
      await enrichMissingArtistImages({ repos, client, coverCacheDir }),
    ).toBe(0);
    expect(calls).toHaveLength(0);

    repos.settings.setSetting('metadata.lookup_enabled', true);
    expect(
      await enrichMissingArtistImages({ repos, client, coverCacheDir }),
    ).toBe(1);
    const artist = repos.catalog
      .listArtists({ limit: 10, offset: 0 })
      .find((a) => a.name === 'Test Artist');
    expect(artist?.imagePath).toMatch(/-orig\.png$/);
    expect(artist?.imageAttribution).toContain('Jane Photographer');
    expect(
      fs.existsSync(path.join(coverCacheDir, artist?.imagePath ?? 'x')),
    ).toBe(true);

    // Failed lookup is remembered (no endless retries) until requeued
    seedArtist('Nobody');
    const failing = createOnlineMetadataClient({
      fetchImpl: createMockFetch({ license: 'Fair use', artistName: 'Nobody' }),
      minIntervalMs: 0,
    });
    expect(
      await enrichMissingArtistImages({
        repos,
        client: failing,
        coverCacheDir,
      }),
    ).toBe(0);
    expect(
      repos.catalog.listArtistsNeedingImage({
        limit: 10,
        checkedBeforeIso: new Date(Date.now() - 1000).toISOString(),
      }),
    ).toHaveLength(0);
    expect(repos.catalog.requeueArtistsMissingImages()).toBe(1);
  });
});
