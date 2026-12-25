import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import {
  BackgroundEnrichmentManager,
  createSyntheticPngBuffer,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';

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

describe('Plex & Jellyfin Feature Parity HTTP Integration Tests', () => {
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
        fs.rmSync(dir, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 50,
        });
      }
    }
  });

  it('verifies library rootPath privacy, ingest-status & enrichment status, collections CRUD, metadata overlay locks across forceRescan, discovery/radios/sonic journey, M3U8 export/import, original download, and SSRF-protected webhooks', async () => {
    const mediaRoot = makeTempDir('sonora-parity-media-');
    const coverCacheDir = makeTempDir('sonora-parity-covers-');
    const transcodeCacheDir = makeTempDir('sonora-parity-tc-');

    writeSyntheticAudioFile(
      path.join(mediaRoot, 'Floating Points/Cascade/01 - Vocoder.wav'),
      {
        title: 'Vocoder',
        artists: ['Floating Points'],
        albumArtist: 'Floating Points',
        album: 'Cascade',
        trackNumber: 1,
        discNumber: 1,
        year: 2024,
        genres: ['Electronic', 'House'],
        durationMs: 300,
        frequencyHz: 440,
        pulseBpm: 126,
      },
    );

    writeSyntheticAudioFile(
      path.join(mediaRoot, 'Four Tet/Three/01 - Loved.wav'),
      {
        title: 'Loved',
        artists: ['Four Tet'],
        albumArtist: 'Four Tet',
        album: 'Three',
        trackNumber: 1,
        discNumber: 1,
        year: 2024,
        genres: ['Electronic', 'Ambient'],
        durationMs: 300,
        frequencyHz: 528,
        pulseBpm: 118,
      },
    );

    writeSyntheticAudioFile(
      path.join(mediaRoot, 'Caribou/Honey/01 - Broke My Heart.wav'),
      {
        title: 'Broke My Heart',
        artists: ['Caribou'],
        albumArtist: 'Caribou',
        album: 'Honey',
        trackNumber: 1,
        discNumber: 1,
        year: 2024,
        genres: ['Electronic', 'House'],
        durationMs: 300,
        frequencyHz: 660,
        pulseBpm: 128,
      },
    );

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'true',
      AUDIO_ANALYSIS_THROTTLE_MS: '0',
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

    try {
      // Setup admin user
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'parityadmin',
          password: 'ParityAdminPassword!2026',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const adminCookie =
        extractCookieValue(
          setupRes.headers['set-cookie'],
          SESSION_COOKIE_NAME,
        ) ?? '';
      expect(adminCookie.length).toBeGreaterThan(10);

      // Create library and run initial synchronous scan
      const createLibRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Club Archive',
          rootPath: mediaRoot,
        },
      });
      expect(createLibRes.statusCode).toBe(201);
      const libraryId = (createLibRes.json() as { library: { id: string } })
        .library.id;

      const scanRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/libraries/${libraryId}/scan`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { waitForCompletion: true },
      });
      expect(scanRes.statusCode).toBe(200);
      expect(scanRes.json().scanRun.tracksAdded).toBe(3);

      // 1. Privacy check: GET /api/v1/libraries omits rootPath, GET /api/v1/admin/libraries includes rootPath
      const pubLibsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(pubLibsRes.statusCode).toBe(200);
      const pubLib = (
        pubLibsRes.json() as {
          libraries: Array<Record<string, unknown>>;
        }
      ).libraries[0];
      expect(pubLib).toBeDefined();
      expect(pubLib?.id).toBe(libraryId);
      expect(pubLib).not.toHaveProperty('rootPath');

      const adminLibsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(adminLibsRes.statusCode).toBe(200);
      const adminLib = (
        adminLibsRes.json() as {
          libraries: Array<{ id: string; rootPath: string }>;
        }
      ).libraries[0];
      expect(adminLib?.id).toBe(libraryId);
      expect(typeof adminLib?.rootPath).toBe('string');
      expect((adminLib?.rootPath ?? '').length).toBeGreaterThan(0);

      // 2. Ingest status & Enrichment status return valid EnrichmentStatus counts
      const ingestStatusRes = await app.inject({
        method: 'GET',
        url: '/api/v1/library/ingest-status',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(ingestStatusRes.statusCode).toBe(200);
      const ingestStatus = ingestStatusRes.json() as {
        running: boolean;
        scanRunning: boolean;
        discoveredCount: number;
        enrichedCount: number;
        failedCount: number;
        totalActiveTracks: number;
      };
      expect(ingestStatus.totalActiveTracks).toBe(3);
      expect(ingestStatus.enrichedCount).toBe(3);
      expect(ingestStatus.discoveredCount).toBe(0);
      expect(ingestStatus.failedCount).toBe(0);
      expect(typeof ingestStatus.scanRunning).toBe('boolean');

      const adminEnrichRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/enrichment/status',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(adminEnrichRes.statusCode).toBe(200);
      const adminEnrich = adminEnrichRes.json() as {
        enrichedCount: number;
        totalActiveTracks: number;
      };
      expect(adminEnrich.enrichedCount).toBe(3);
      expect(adminEnrich.totalActiveTracks).toBe(3);

      // Fetch catalog items for subsequent tests
      const tracksList = repos.catalog.listActiveTracks();
      const albumsList = repos.catalog.listAlbums();
      const artistsList = repos.catalog.listArtists();
      const genresList = repos.catalog.listGenresWithCounts();
      expect(tracksList).toHaveLength(3);
      expect(albumsList).toHaveLength(3);
      expect(artistsList).toHaveLength(3);
      expect(genresList.length).toBeGreaterThanOrEqual(2);

      const track1 = tracksList[0];
      const track2 = tracksList[1];
      const track3 = tracksList[2];
      const album1 = albumsList[0];
      const artist1 = artistsList[0];
      if (!track1 || !track2 || !track3 || !album1 || !artist1) {
        throw new Error('Expected seeded tracks, album, and artist');
      }

      // 3. Collections CRUD (create, add album/artist/track, reorder, get, patch, remove item, delete)
      const createColRes = await app.inject({
        method: 'POST',
        url: '/api/v1/collections',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Late Night Essentials',
          description: 'Curated club & ambient selections',
          isPublic: true,
        },
      });
      expect(createColRes.statusCode).toBe(201);
      const collectionId = (
        createColRes.json() as { collection: { id: string; name: string } }
      ).collection.id;

      const addAlbumItemRes = await app.inject({
        method: 'POST',
        url: `/api/v1/collections/${collectionId}/items`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { entityType: 'album', entityId: album1.id },
      });
      expect(addAlbumItemRes.statusCode).toBe(201);
      const albumItemId = (addAlbumItemRes.json() as { item: { id: string } })
        .item.id;

      const addArtistItemRes = await app.inject({
        method: 'POST',
        url: `/api/v1/collections/${collectionId}/items`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { entityType: 'artist', entityId: artist1.id },
      });
      expect(addArtistItemRes.statusCode).toBe(201);
      const artistItemId = (addArtistItemRes.json() as { item: { id: string } })
        .item.id;

      const addTrackItemRes = await app.inject({
        method: 'POST',
        url: `/api/v1/collections/${collectionId}/items`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { entityType: 'track', entityId: track1.id },
      });
      expect(addTrackItemRes.statusCode).toBe(201);
      const trackItemId = (addTrackItemRes.json() as { item: { id: string } })
        .item.id;

      const reorderColRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/collections/${collectionId}/items/order`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { itemIds: [trackItemId, artistItemId, albumItemId] },
      });
      expect(reorderColRes.statusCode).toBe(200);
      const reorderedItems = (
        reorderColRes.json() as {
          items: Array<{ item: { id: string }; entityType: string }>;
        }
      ).items;
      expect(reorderedItems.map((i) => i.item.id)).toEqual([
        trackItemId,
        artistItemId,
        albumItemId,
      ]);

      const getColRes = await app.inject({
        method: 'GET',
        url: `/api/v1/collections/${collectionId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(getColRes.statusCode).toBe(200);
      expect(getColRes.json().collection.itemCount).toBe(3);

      const patchColRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/collections/${collectionId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Updated Late Night Boxset',
          isPublic: false,
        },
      });
      expect(patchColRes.statusCode).toBe(200);
      expect(patchColRes.json().collection.name).toBe(
        'Updated Late Night Boxset',
      );
      expect(patchColRes.json().collection.isPublic).toBe(false);

      const removeColItemRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/collections/${collectionId}/items/${artistItemId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(removeColItemRes.statusCode).toBe(200);

      const deleteColRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/collections/${collectionId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(deleteColRes.statusCode).toBe(200);

      // 4. Admin Metadata Overlay Editor + Lock survival across forceRescan
      const patchTrackMetaRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/tracks/${track1.id}/metadata`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          title: 'Vocoder (Club Dub Overlay)',
          genres: ['UK Bass', 'Techno'],
        },
      });
      expect(patchTrackMetaRes.statusCode).toBe(200);
      expect(patchTrackMetaRes.json().track.title).toBe(
        'Vocoder (Club Dub Overlay)',
      );
      expect(patchTrackMetaRes.json().track.metadataLockedFields).toEqual(
        expect.arrayContaining(['title', 'genres']),
      );

      const patchAlbumMetaRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/albums/${album1.id}/metadata`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          title: 'Cascade Deluxe EP',
          releaseType: 'ep',
          releaseYear: 2025,
        },
      });
      expect(patchAlbumMetaRes.statusCode).toBe(200);
      expect(patchAlbumMetaRes.json().album.title).toBe('Cascade Deluxe EP');
      expect(patchAlbumMetaRes.json().album.releaseType).toBe('ep');
      expect(patchAlbumMetaRes.json().album.releaseYear).toBe(2025);
      expect(patchAlbumMetaRes.json().album.metadataLockedFields).toEqual(
        expect.arrayContaining(['title', 'releaseType', 'releaseYear']),
      );

      const patchArtistMetaRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/artists/${artist1.id}/metadata`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          bio: 'Curated biography stored in SQLite overlay.',
          sortName: 'Points, Floating',
        },
      });
      expect(patchArtistMetaRes.statusCode).toBe(200);
      expect(patchArtistMetaRes.json().artist.bio).toBe(
        'Curated biography stored in SQLite overlay.',
      );
      expect(patchArtistMetaRes.json().artist.sortName).toBe(
        'Points, Floating',
      );
      expect(patchArtistMetaRes.json().artist.metadataLockedFields).toEqual(
        expect.arrayContaining(['bio', 'sortName']),
      );

      // Force rescan via HTTP and verify locked track/album/artist fields survive
      const forceRescanRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/libraries/${libraryId}/scan`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { waitForCompletion: true, forceRescan: true },
      });
      expect(forceRescanRes.statusCode).toBe(200);

      const trackAfterScan = await app.inject({
        method: 'GET',
        url: `/api/v1/tracks/${track1.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(trackAfterScan.statusCode).toBe(200);
      expect(trackAfterScan.json().track.title).toBe(
        'Vocoder (Club Dub Overlay)',
      );
      expect(
        (trackAfterScan.json().genres as Array<{ name: string }>).map(
          (g) => g.name,
        ),
      ).toEqual(['Techno', 'UK Bass']);

      const albumAfterScan = await app.inject({
        method: 'GET',
        url: `/api/v1/albums/${album1.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(albumAfterScan.statusCode).toBe(200);
      expect(albumAfterScan.json().album.title).toBe('Cascade Deluxe EP');
      expect(albumAfterScan.json().album.releaseType).toBe('ep');
      expect(albumAfterScan.json().album.releaseYear).toBe(2025);

      const artistAfterScan = await app.inject({
        method: 'GET',
        url: `/api/v1/artists/${artist1.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(artistAfterScan.statusCode).toBe(200);
      expect(artistAfterScan.json().artist.bio).toBe(
        'Curated biography stored in SQLite overlay.',
      );

      // 5. Discovery & Radios ( first run analysis so 24-D embeddings & features exist )
      const startAnalysisRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/analysis/start',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { waitForCompletion: true, throttleMs: 0 },
      });
      expect(startAnalysisRes.statusCode).toBe(200);

      const hubsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/discover/hubs',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(hubsRes.statusCode).toBe(200);
      const hubsBody = hubsRes.json() as {
        recentlyAddedAlbums: unknown[];
        rediscoverAlbums: unknown[];
        topGenres: unknown[];
        decades: Array<{ decade: number; trackCount: number }>;
      };
      expect(Array.isArray(hubsBody.recentlyAddedAlbums)).toBe(true);
      expect(hubsBody.recentlyAddedAlbums.length).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(hubsBody.decades)).toBe(true);

      const similarArtistsRes = await app.inject({
        method: 'GET',
        url: `/api/v1/artists/${artist1.id}/similar`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(similarArtistsRes.statusCode).toBe(200);
      expect(similarArtistsRes.json().seedArtist.id).toBe(artist1.id);
      expect(Array.isArray(similarArtistsRes.json().items)).toBe(true);

      const artistRadioRes = await app.inject({
        method: 'GET',
        url: `/api/v1/artists/${artist1.id}/radio?limit=10`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(artistRadioRes.statusCode).toBe(200);
      expect(artistRadioRes.json().items.length).toBeGreaterThanOrEqual(1);

      const activeGenre = repos.catalog.listGenresWithCounts()[0];
      if (!activeGenre) {
        throw new Error('Expected at least one active genre');
      }
      const genreRadioRes = await app.inject({
        method: 'GET',
        url: `/api/v1/genres/${encodeURIComponent(activeGenre.id)}/radio?limit=10`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(genreRadioRes.statusCode).toBe(200);
      expect(genreRadioRes.json().items.length).toBeGreaterThanOrEqual(1);

      const decadeRadioRes = await app.inject({
        method: 'GET',
        url: '/api/v1/radio/decade/2020?limit=10',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(decadeRadioRes.statusCode).toBe(200);
      expect(decadeRadioRes.json().items.length).toBeGreaterThanOrEqual(1);

      const journeyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/mix/journey',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          startTrackId: track1.id,
          endTrackId: track3.id,
          steps: 3,
        },
      });
      expect(journeyRes.statusCode).toBe(200);
      expect(journeyRes.json().startTrack.id).toBe(track1.id);
      expect(journeyRes.json().endTrack.id).toBe(track3.id);
      expect(journeyRes.json().items.length).toBeGreaterThanOrEqual(2);

      const batchFeaturesRes = await app.inject({
        method: 'POST',
        url: '/api/v1/tracks/features/batch',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          trackIds: [track1.id, track2.id, track3.id],
        },
      });
      expect(batchFeaturesRes.statusCode).toBe(200);
      expect(
        Object.keys(batchFeaturesRes.json().items as Record<string, unknown>),
      ).toHaveLength(3);
      expect(
        Object.values(batchFeaturesRes.json().years as Record<string, number>),
      ).toEqual([2024, 2024, 2024]);

      // 6. M3U8 Export & Import
      const createPlRes = await app.inject({
        method: 'POST',
        url: '/api/v1/playlists',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Exportable Set',
          isPublic: true,
        },
      });
      expect(createPlRes.statusCode).toBe(201);
      const playlistId = createPlRes.json().playlist.id as string;

      await app.inject({
        method: 'POST',
        url: `/api/v1/playlists/${playlistId}/tracks`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { trackId: track1.id },
      });
      await app.inject({
        method: 'POST',
        url: `/api/v1/playlists/${playlistId}/tracks`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { trackId: track2.id },
      });

      const exportM3uRes = await app.inject({
        method: 'GET',
        url: `/api/v1/playlists/${playlistId}/export.m3u8`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(exportM3uRes.statusCode).toBe(200);
      expect(exportM3uRes.body.startsWith('#EXTM3U')).toBe(true);
      expect(exportM3uRes.body).toContain('#EXTINF:');

      const importM3uRes = await app.inject({
        method: 'POST',
        url: '/api/v1/playlists/import-m3u',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Reimported Set',
          m3uContent: exportM3uRes.body,
          isPublic: false,
        },
      });
      expect(importM3uRes.statusCode).toBe(201);
      expect(importM3uRes.json().matchedCount).toBe(2);
      expect(importM3uRes.json().playlist.name).toBe('Reimported Set');

      // 7. Original File Download
      const downloadRes = await app.inject({
        method: 'GET',
        url: `/api/stream/${track1.id}?download=1`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(downloadRes.statusCode).toBe(200);
      expect(downloadRes.headers['content-disposition']).toContain(
        'attachment;',
      );

      // 8. Admin Webhooks (SSRF protection, secret redaction, PATCH, DELETE)
      for (const ssrfUrl of [
        'http://169.254.169.254/latest',
        'http://127.0.0.1:8080/hook',
      ]) {
        const ssrfWebhookRes = await app.inject({
          method: 'POST',
          url: '/api/v1/admin/webhooks',
          cookies: { [SESSION_COOKIE_NAME]: adminCookie },
          payload: {
            name: 'SSRF Hook',
            url: ssrfUrl,
            events: ['scan.completed'],
          },
        });
        expect(ssrfWebhookRes.statusCode).toBe(400);
      }

      const createWebhookRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/webhooks',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Public Webhook Receiver',
          url: 'https://93.184.216.34/webhooks/sonora',
          secret: 'super-secret-hmac-key-2026',
          events: ['scan.completed', 'track.play'],
          isEnabled: true,
        },
      });
      expect(createWebhookRes.statusCode).toBe(201);
      const createdWebhook = createWebhookRes.json().webhook as {
        id: string;
        name: string;
        url: string;
        hasSecret: boolean;
        secret?: string;
        events: string[];
        isEnabled: boolean;
      };
      expect(createdWebhook.hasSecret).toBe(true);
      expect(createdWebhook.secret).toBeUndefined();
      expect(createdWebhook.events).toEqual(['scan.completed', 'track.play']);

      const patchWebhookRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/webhooks/${createdWebhook.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Updated Webhook Receiver',
          isEnabled: false,
        },
      });
      expect(patchWebhookRes.statusCode).toBe(200);
      expect(patchWebhookRes.json().webhook.name).toBe(
        'Updated Webhook Receiver',
      );
      expect(patchWebhookRes.json().webhook.isEnabled).toBe(false);
      expect(patchWebhookRes.json().webhook.hasSecret).toBe(true);

      const deleteWebhookRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/webhooks/${createdWebhook.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(deleteWebhookRes.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  }, 30_000);

  it('automatically re-enriches missing covers when metadata.lookup_enabled turns on, supports POST /api/v1/admin/enrichment/run, and falls back from album to track covers', async () => {
    const tempDir = makeTempDir('sonora-cover-rerun-');
    const mediaRoot = path.join(tempDir, 'music');
    const dataDir = path.join(tempDir, 'data');
    const coverCacheDir = path.join(dataDir, 'covers');
    fs.mkdirSync(mediaRoot, { recursive: true });
    fs.mkdirSync(coverCacheDir, { recursive: true });

    const pngBytes = createSyntheticPngBuffer();
    const albumDir = path.join(mediaRoot, 'Four Tet', 'There Is Love in You');
    fs.mkdirSync(albumDir, { recursive: true });
    writeSyntheticAudioFile(path.join(albumDir, '01 - Angel Echoes.wav'), {
      title: 'Angel Echoes',
      artists: ['Four Tet'],
      albumArtist: 'Four Tet',
      album: 'There Is Love in You',
      durationMs: 220,
    });

    const db = createDatabase(':memory:');
    activeDb = db;
    runMigrations(db);
    const repos = createRepositories(db);
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: path.join(dataDir, 'transcode'),
      PUBLIC_BASE_URL: 'http://127.0.0.1:3000',
      TRUST_PROXY: 'false',
      FS_WATCHER_ENABLED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });

    let onlineFetchCount = 0;
    const fakeFetch: typeof fetch = async (input) => {
      onlineFetchCount += 1;
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/ws/2/release/')) {
        return new Response(
          JSON.stringify({
            releases: [
              {
                id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
                title: 'There Is Love in You',
                status: 'Official',
                date: '2010-01-25',
                'release-group': {
                  id: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
                  'primary-type': 'Album',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/ws/2/artist/')) {
        return new Response(JSON.stringify({ artists: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('coverartarchive.org')) {
        return new Response(new Uint8Array(pngBytes), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const enrichmentManager = new BackgroundEnrichmentManager({
      db,
      coverCacheDir,
      onlineLookupFetch: fakeFetch,
      onlineLookupMinIntervalMs: 0,
    });

    const app = await buildServer({
      config,
      db,
      staticDir: '/non-existent-static-dir',
      enrichmentManager,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      const regRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'admin', password: 'StrongPassword123!' },
      });
      expect(regRes.statusCode).toBe(201);
      const adminCookie = extractCookieValue(
        regRes.headers['set-cookie'],
        SESSION_COOKIE_NAME,
      );
      if (!adminCookie) throw new Error('Expected admin cookie');

      const libRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { name: 'Covers Lib', rootPath: mediaRoot },
      });
      expect(libRes.statusCode).toBe(201);
      const libId = libRes.json().library.id as string;

      // Scan with lookup_enabled=false -> track becomes enriched with coverArtPath=null
      const scanRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/libraries/${libId}/scan`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { waitForCompletion: true },
      });
      expect(scanRes.statusCode).toBe(200);
      await enrichmentManager.waitForIdle();

      const beforeTracks = repos.catalog.listActiveTracks({ libraryId: libId });
      expect(beforeTracks[0]?.coverArtPath).toBeNull();

      // 1. Turning metadata.lookup_enabled on auto-requeues coverless tracks
      const settingRes = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/settings/metadata.lookup_enabled',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { value: true },
      });
      expect(settingRes.statusCode).toBe(200);
      await enrichmentManager.waitForIdle();

      const afterAutoTracks = repos.catalog.listActiveTracks({
        libraryId: libId,
      });
      expect(afterAutoTracks[0]?.coverArtPath).not.toBeNull();

      // 2. Clear track+album cover and trigger POST /api/v1/admin/enrichment/run explicitly
      db.prepare('UPDATE tracks SET cover_art_path = NULL WHERE id = ?').run(
        afterAutoTracks[0]?.id ?? '',
      );
      db.prepare('UPDATE albums SET cover_art_path = NULL WHERE id = ?').run(
        afterAutoTracks[0]?.albumId ?? '',
      );

      const runRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/enrichment/run',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          libraryId: libId,
          missingCoversOnly: true,
          waitForCompletion: true,
        },
      });
      expect(runRes.statusCode).toBe(200);
      expect(runRes.json().requeuedCount).toBe(1);

      const afterManualTracks = repos.catalog.listActiveTracks({
        libraryId: libId,
      });
      const track = afterManualTracks[0];
      expect(track?.coverArtPath).not.toBeNull();

      // 3. Even if album.cover_art_path is null, GET /api/v1/covers/:albumId falls back to track cover
      if (track?.albumId) {
        db.prepare('UPDATE albums SET cover_art_path = NULL WHERE id = ?').run(
          track.albumId,
        );
        const albumCoverRes = await app.inject({
          method: 'GET',
          url: `/api/v1/cover/${track.albumId}`,
          cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        });
        expect(albumCoverRes.statusCode).toBe(200);
      }

      // 4. Local-only metadata re-read updates tracks (even those WITH covers) without hitting external fetch
      const callsBeforeLocalOnly = onlineFetchCount;
      writeSyntheticAudioFile(path.join(albumDir, '01 - Angel Echoes.wav'), {
        title: 'Angel Echoes (Local Master)',
        artists: ['Four Tet'],
        albumArtist: 'Four Tet',
        album: 'There Is Love in You',
        genres: ['Electronic'],
        durationMs: 220,
      });

      const localOnlyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/enrichment/run',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          libraryId: libId,
          missingCoversOnly: false,
          localOnly: true,
          waitForCompletion: true,
        },
      });
      expect(localOnlyRes.statusCode).toBe(200);
      expect(localOnlyRes.json().requeuedCount).toBe(1);
      expect(localOnlyRes.json().requeuedArtistCount).toBe(0);
      expect(localOnlyRes.json().localOnly).toBe(true);
      expect(onlineFetchCount).toBe(callsBeforeLocalOnly);

      const afterLocalTracks = repos.catalog.listActiveTracks({
        libraryId: libId,
      });
      expect(afterLocalTracks[0]?.title).toBe('Angel Echoes (Local Master)');

      // 5. "Alles neu taggen" re-reads the files, then compares every album
      const retagRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/enrichment/run',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { retag: true },
      });
      expect(retagRes.statusCode).toBe(202);
      expect(retagRes.json()).toMatchObject({
        requeuedCount: 1,
        status: { albums: { matched: 0, total: 1 } },
      });
      await enrichmentManager.waitForIdle();
      await enrichmentManager.matchAlbums();
      expect(onlineFetchCount).toBeGreaterThan(callsBeforeLocalOnly);
      expect(repos.albumMatches.countOpenAlbums()).toBe(0);
    } finally {
      await app.close();
    }
  }, 30_000);
});
