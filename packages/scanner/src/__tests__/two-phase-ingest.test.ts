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
  BackgroundAnalysisManager,
  BackgroundEnrichmentManager,
  createSyntheticPngBuffer,
  enrichPendingTracksInline,
  scanLibrary,
  writeSyntheticAudioFile,
} from '../index.js';

describe('@sonora/scanner two-phase ingest & enrichment', () => {
  let tempRoot: string;
  let mediaRoot: string;
  let coverCacheDir: string;
  let db: SqliteDatabase;
  let repos: SonoraRepositories;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-two-phase-'));
    mediaRoot = path.join(tempRoot, 'music');
    coverCacheDir = path.join(tempRoot, 'covers');
    fs.mkdirSync(mediaRoot, { recursive: true });
    fs.mkdirSync(coverCacheDir, { recursive: true });

    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('ingests Phase 1 skeleton tracks immediately searchable via FTS5, then enriches metadata, hash, cover, and duration in Phase 2', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Two-Phase Test Library',
      rootPath: mediaRoot,
    });

    const trackPath = path.join(
      mediaRoot,
      'Moderat',
      'MORE D4TA',
      '01 - Fast Land.wav',
    );
    writeSyntheticAudioFile(trackPath, {
      title: 'Fast Land (Embedded Edition)',
      artists: ['Moderat'],
      albumArtist: 'Moderat',
      album: 'MORE D4TA',
      trackNumber: 1,
      discNumber: 1,
      year: 2022,
      genres: ['Electronic', 'IDM'],
      pictureBytes: createSyntheticPngBuffer(),
      pictureMimeType: 'image/png',
    });

    // Phase 1: fast skeleton discovery without inline tag parsing
    const phase1Run = await scanLibrary(repos, library.id, {
      coverCacheDir,
      enrichInline: false,
    });
    expect(phase1Run.status).toBe('completed');
    expect(phase1Run.tracksAdded).toBe(1);

    const discoveredTracks = repos.catalog.listActiveTracks({
      libraryId: library.id,
    });
    expect(discoveredTracks).toHaveLength(1);
    const skeleton = discoveredTracks[0];
    expect(skeleton).toBeDefined();
    if (!skeleton) return;

    expect(skeleton.metadataStatus).toBe('discovered');
    expect(skeleton.durationMs).toBe(0);
    expect(skeleton.fileHashSha256.startsWith('pending:')).toBe(true);
    expect(skeleton.title).toBe('Fast Land');

    // Verify FTS5 search works immediately in Phase 1
    const ftsHitsPhase1 = repos.catalog.searchTracks('Fast', 10, library.id);
    expect(ftsHitsPhase1.map((t) => t.id)).toContain(skeleton.id);

    // Phase 2: BackgroundEnrichmentManager enriches pending tracks
    const enrichmentManager = new BackgroundEnrichmentManager({
      db,
      coverCacheDir,
      concurrency: 2,
    });
    const enrichedCount = await enrichmentManager.enrichLibraryPending(
      library.id,
    );
    expect(enrichedCount).toBe(1);
    await enrichmentManager.close();

    const enrichedTrack = repos.catalog.getTrackById(skeleton.id);
    expect(enrichedTrack.metadataStatus).toBe('enriched');
    expect(enrichedTrack.title).toBe('Fast Land (Embedded Edition)');
    expect(enrichedTrack.durationMs).toBeGreaterThan(0);
    expect(enrichedTrack.fileHashSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(enrichedTrack.coverArtPath).not.toBeNull();

    const genres = repos.catalog.getTrackGenres(skeleton.id);
    expect(genres.map((g) => g.name)).toEqual(['Electronic', 'IDM']);
  });

  it('enforces strict embedded-first metadata and lyrics priority over conflicting folder sidecars (.nfo / .lrc)', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Embedded Priority Library',
      rootPath: mediaRoot,
    });

    const albumDir = path.join(mediaRoot, 'Bicep', 'Isles');
    fs.mkdirSync(albumDir, { recursive: true });

    const trackPath = path.join(albumDir, '01 - Atlas.wav');
    writeSyntheticAudioFile(trackPath, {
      title: 'Atlas',
      artists: ['Bicep'],
      albumArtist: 'Bicep',
      album: 'Isles',
      trackNumber: 1,
      discNumber: 1,
      year: 2021,
      genres: ['Breakbeat', 'Electronica'],
      lyrics: '[00:01.00] Embedded synced lyrics line',
    });

    // Conflicting sidecar files in the same folder
    fs.writeFileSync(
      path.join(albumDir, 'album.nfo'),
      `<?xml version="1.0" encoding="UTF-8"?>
<album>
  <title>Conflicting NFO Album</title>
  <artist>Conflicting NFO Artist</artist>
  <year>1999</year>
  <genre>Polka</genre>
</album>`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(albumDir, '01 - Atlas.lrc'),
      '[00:01.00] Conflicting sidecar LRC line',
      'utf8',
    );

    const scanRun = await scanLibrary(repos, library.id, {
      coverCacheDir,
      enrichInline: true,
    });
    expect(scanRun.status).toBe('completed');
    expect(scanRun.tracksAdded).toBe(1);

    const tracks = repos.catalog.listActiveTracks({ libraryId: library.id });
    expect(tracks).toHaveLength(1);
    const track = tracks[0];
    expect(track).toBeDefined();
    if (!track) return;

    expect(track.metadataStatus).toBe('enriched');
    expect(track.title).toBe('Atlas');

    const album = track.albumId
      ? repos.catalog.getAlbumById(track.albumId)
      : null;
    expect(album?.title).toBe('Isles');
    expect(album?.releaseYear).toBe(2021);

    const credits = repos.catalog.getTrackArtists(track.id);
    expect(credits.map((c) => c.artistName)).toEqual(['Bicep']);

    const genres = repos.catalog.getTrackGenres(track.id);
    expect(genres.map((g) => g.name)).toEqual(['Breakbeat', 'Electronica']);

    const cachedLyrics = repos.lyrics.getCached(track.id);
    expect(cachedLyrics).not.toBeNull();
    expect(cachedLyrics?.source).toBe('embedded');
    expect(cachedLyrics?.isSynced).toBe(true);
    expect(cachedLyrics?.rawLyrics).toContain('Embedded synced lyrics line');
    expect(cachedLyrics?.rawLyrics).not.toContain('Conflicting sidecar LRC');
  });

  it('preserves locked track title and genres across forceRescan', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Metadata Lock Library',
      rootPath: mediaRoot,
    });

    const trackPath = path.join(
      mediaRoot,
      'Jon Hopkins',
      'Immunity',
      '01 - We Disappear.wav',
    );
    writeSyntheticAudioFile(trackPath, {
      title: 'We Disappear',
      artists: ['Jon Hopkins'],
      albumArtist: 'Jon Hopkins',
      album: 'Immunity',
      trackNumber: 1,
      year: 2013,
      genres: ['Ambient'],
    });

    await scanLibrary(repos, library.id, { coverCacheDir, enrichInline: true });
    const initialTrack = repos.catalog.listActiveTracks({
      libraryId: library.id,
    })[0];
    expect(initialTrack).toBeDefined();
    if (!initialTrack) return;

    // Lock title and genres via catalog overlay editor
    const updatedDetail = repos.catalog.updateTrackMetadata(initialTrack.id, {
      title: 'We Disappear (Director Cut)',
      genres: ['Glitch', 'Microhouse'],
    });
    expect(updatedDetail.track.title).toBe('We Disappear (Director Cut)');
    expect(updatedDetail.track.metadataLockedFields).toEqual(
      expect.arrayContaining(['title', 'genres']),
    );
    expect(updatedDetail.genres.map((g) => g.name)).toEqual([
      'Glitch',
      'Microhouse',
    ]);

    // Trigger a full forceRescan that re-reads the underlying file tags
    const rescanRun = await scanLibrary(repos, library.id, {
      coverCacheDir,
      forceRescan: true,
      enrichInline: true,
    });
    expect(rescanRun.status).toBe('completed');

    const afterRescan = repos.catalog.getTrackById(initialTrack.id);
    expect(afterRescan.title).toBe('We Disappear (Director Cut)');
    expect(afterRescan.metadataLockedFields).toEqual(
      expect.arrayContaining(['title', 'genres']),
    );
    const afterGenres = repos.catalog.getTrackGenres(initialTrack.id);
    expect(afterGenres.map((g) => g.name)).toEqual(['Glitch', 'Microhouse']);
  });

  it('populates 64 normalized waveformPeaks in [0, 1] when BackgroundAnalysisManager.analyzeTrackById runs', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Waveform Analysis Library',
      rootPath: mediaRoot,
    });

    const trackPath = path.join(
      mediaRoot,
      'Rival Consoles',
      'Persona',
      '01 - Unfolding.wav',
    );
    writeSyntheticAudioFile(trackPath, {
      title: 'Unfolding',
      artists: ['Rival Consoles'],
      album: 'Persona',
      durationMs: 400,
      frequencyHz: 440,
      pulseBpm: 124,
    });

    await scanLibrary(repos, library.id, { coverCacheDir, enrichInline: true });
    const track = repos.catalog.listActiveTracks({ libraryId: library.id })[0];
    expect(track).toBeDefined();
    if (!track) return;

    const analysisManager = new BackgroundAnalysisManager(repos, {
      enabled: true,
      throttleMs: 0,
    });
    const features = await analysisManager.analyzeTrackById(track.id);
    await analysisManager.shutdown();

    expect(features.status).toBe('completed');

    const refreshedTrack = repos.catalog.getTrackById(track.id);
    const peaks = refreshedTrack.waveformPeaks ?? [];
    expect(peaks).toHaveLength(64);
    for (const peak of peaks) {
      expect(typeof peak).toBe('number');
      expect(peak).toBeGreaterThanOrEqual(0);
      expect(peak).toBeLessThanOrEqual(1);
    }
    expect(Math.max(...peaks)).toBeGreaterThan(0);
  });

  it('fetches MusicBrainz + Cover Art Archive metadata ONLY when metadata.lookup_enabled=true and local embedded/sidecar data is missing', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Online Fallback Library',
      rootPath: mediaRoot,
    });

    const pngBytes = createSyntheticPngBuffer();

    // Track 1: Missing cover, year, genres, MBIDs, artist bio -> should trigger online lookup when enabled
    writeSyntheticAudioFile(
      path.join(
        mediaRoot,
        'Boards of Canada',
        'Geogaddi',
        '01 - Music Is Math.wav',
      ),
      {
        title: 'Music Is Math',
        artists: ['Boards of Canada'],
        albumArtist: 'Boards of Canada',
        album: 'Geogaddi',
        durationMs: 250,
      },
    );

    // Track 2: Complete embedded tags (cover, year, genres) + local artist.nfo bio -> 0 online lookups!
    const completeDir = path.join(mediaRoot, 'Jon Hopkins', 'Immunity');
    fs.mkdirSync(completeDir, { recursive: true });
    fs.writeFileSync(
      path.join(completeDir, 'artist.nfo'),
      '<artist><biography>Lokale Künstler-Biografie vorhanden.</biography></artist>',
      'utf8',
    );
    writeSyntheticAudioFile(path.join(completeDir, '01 - We Disappear.wav'), {
      title: 'We Disappear',
      artists: ['Jon Hopkins'],
      albumArtist: 'Jon Hopkins',
      album: 'Immunity',
      year: 2013,
      genres: ['Electronic'],
      pictureBytes: pngBytes,
      durationMs: 250,
    });

    await scanLibrary(repos, library.id, {
      coverCacheDir,
      enrichInline: false,
    });

    const fetchedUrls: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchedUrls.push(url);

      if (url.includes('/ws/2/release/')) {
        return new Response(
          JSON.stringify({
            releases: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                title: 'Geogaddi',
                date: '2002-02-18',
                'release-group': {
                  id: '22222222-2222-4222-8222-222222222222',
                  'primary-type': 'Album',
                },
                tags: [
                  { name: 'ambient', count: 10 },
                  { name: 'idm', count: 8 },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('/ws/2/artist/')) {
        return new Response(
          JSON.stringify({
            artists: [
              {
                id: '33333333-3333-4333-8333-333333333333',
                name: 'Boards of Canada',
                type: 'Group',
                area: { name: 'Scotland' },
                'life-span': { begin: '1986' },
                tags: [{ name: 'electronic', count: 12 }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('coverartarchive.org')) {
        return new Response(new Uint8Array(pngBytes), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }

      return new Response('Not Found', { status: 404 });
    };

    // First verify strict Embedded-First when metadata.lookup_enabled is false (default)
    repos.settings.setSetting('metadata.lookup_enabled', false, null);
    await enrichPendingTracksInline({
      db,
      repos,
      libraryId: library.id,
      coverCacheDir,
      onlineLookupFetch: fakeFetch,
      onlineLookupMinIntervalMs: 0,
    });
    expect(fetchedUrls).toHaveLength(0);

    // Re-queue tracks to test metadata.lookup_enabled=true on both complete & incomplete tracks
    db.prepare(
      "UPDATE tracks SET metadata_status = 'discovered' WHERE library_id = ?",
    ).run(library.id);
    repos.settings.setSetting('metadata.lookup_enabled', true, null);

    await enrichPendingTracksInline({
      db,
      repos,
      libraryId: library.id,
      coverCacheDir,
      onlineLookupFetch: fakeFetch,
      onlineLookupMinIntervalMs: 0,
    });

    // Jon Hopkins had complete embedded tags + cover + artist.nfo -> 0 lookups for Jon Hopkins
    expect(fetchedUrls.some((u) => u.includes('Jon'))).toBe(false);
    // Boards of Canada missed cover/year/genres/bio -> MusicBrainz + CAA consulted
    expect(fetchedUrls.some((u) => u.includes('/ws/2/release/'))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('/ws/2/artist/'))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('coverartarchive.org'))).toBe(
      true,
    );

    const tracks = repos.catalog.listActiveTracks({ libraryId: library.id });
    const bocTrack = tracks.find((t) => t.title === 'Music Is Math');
    expect(bocTrack?.coverArtPath).not.toBeNull();
    expect(bocTrack?.albumId).not.toBeNull();
    if (bocTrack?.albumId) {
      const album = repos.catalog.getAlbumById(bocTrack.albumId);
      expect(album.releaseYear).toBe(2002);
      expect(album.mbid).toBe('11111111-1111-4111-8111-111111111111');
      expect(album.coverArtPath).not.toBeNull();
    }
    if (bocTrack?.primaryArtistId) {
      const artist = repos.catalog.getArtistById(bocTrack.primaryArtistId);
      expect(artist.bio).toContain('Band / Gruppe');
      expect(artist.bio).toContain('Scotland');
    }
  });

  it('finds covers inside Artwork/Covers subfolders, handles Unknown Album via recording search, retries secondary releases/4-hop redirects, and does not starve sibling tracks in onlineAlbumCache', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Advanced Cover Lookup Library',
      rootPath: mediaRoot,
    });

    const pngBytes = createSyntheticPngBuffer();

    // 1. Subfolder cover discovery (Artwork/front.png)
    const artworkTrackDir = path.join(mediaRoot, 'Bicep', 'Isles');
    fs.mkdirSync(path.join(artworkTrackDir, 'Artwork'), { recursive: true });
    fs.writeFileSync(
      path.join(artworkTrackDir, 'Artwork', 'front.png'),
      pngBytes,
    );
    writeSyntheticAudioFile(path.join(artworkTrackDir, '01 - Atlas.wav'), {
      title: 'Atlas',
      artists: ['Bicep'],
      albumArtist: 'Bicep',
      album: 'Isles',
      year: 2021,
      genres: ['Electronic'],
      durationMs: 220,
    });

    // 2. Sibling album tracks where Track 1 has embedded cover (needCover=false, missing year/genres)
    //    and Track 2 has NO cover (needCover=true) -> must NOT cache cover=null from Track 1!
    const sharedAlbumDir = path.join(mediaRoot, 'Caribou', 'Suddenly');
    fs.mkdirSync(sharedAlbumDir, { recursive: true });
    writeSyntheticAudioFile(path.join(sharedAlbumDir, '01 - Sister.wav'), {
      title: 'Sister',
      artists: ['Caribou'],
      albumArtist: 'Caribou',
      album: 'Suddenly (Deluxe Edition)',
      pictureBytes: pngBytes,
      durationMs: 220,
    });
    writeSyntheticAudioFile(
      path.join(sharedAlbumDir, '02 - Never Come Back.wav'),
      {
        title: 'Never Come Back',
        artists: ['Caribou'],
        albumArtist: 'Caribou',
        album: 'Suddenly (Deluxe Edition)',
        durationMs: 220,
      },
    );

    // 3. Loose track with Unknown Album -> recording search fallback
    writeSyntheticAudioFile(
      path.join(mediaRoot, 'Loose', 'Aphex Twin - Alberto Balsalm.wav'),
      {
        title: 'Alberto Balsalm',
        artists: ['Aphex Twin'],
        album: 'Unknown Album',
        durationMs: 220,
      },
    );

    repos.settings.setSetting('metadata.lookup_enabled', true, null);
    await scanLibrary(repos, library.id, {
      coverCacheDir,
      enrichInline: false,
    });

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('/ws/2/release/')) {
        if (url.includes(encodeURIComponent('Deluxe Edition'))) {
          return new Response(JSON.stringify({ releases: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('Suddenly')) {
          return new Response(
            JSON.stringify({
              releases: [
                {
                  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
                  title: 'Suddenly',
                  status: 'Official',
                  date: '2020-02-28',
                  score: 100,
                  'release-group': {
                    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
                    'primary-type': 'Album',
                  },
                  tags: [{ name: 'electronic', count: 5 }],
                },
                {
                  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
                  title: 'Suddenly',
                  status: 'Official',
                  score: 95,
                  'release-group': {
                    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
      }

      if (url.includes('/ws/2/recording/') && url.includes('Alberto')) {
        return new Response(
          JSON.stringify({
            recordings: [
              {
                id: 'rec-1',
                title: 'Alberto Balsalm',
                score: 98,
                releases: [
                  {
                    id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
                    title: '...I Care Because You Do',
                    status: 'Official',
                    date: '1995-04-24',
                    'release-group': {
                      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
                      'primary-type': 'Album',
                    },
                  },
                ],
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

      // First release & release-group lack art (404), second release-group succeeds via 4-hop redirect
      if (
        url.endsWith('/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/front-500') ||
        url.endsWith('/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1/front-500') ||
        url.endsWith('/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2/front-500') ||
        url.endsWith('/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/front') ||
        url.endsWith('/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1/front')
      ) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.endsWith('/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2/front-500')) {
        return new Response(null, {
          status: 307,
          headers: {
            Location: 'https://archive.org/download/mbid-step1/front-500.png',
          },
        });
      }
      if (url === 'https://archive.org/download/mbid-step1/front-500.png') {
        return new Response(null, {
          status: 302,
          headers: {
            Location: 'https://archive.org/serve/mbid-step2/front-500.png',
          },
        });
      }
      if (url === 'https://archive.org/serve/mbid-step2/front-500.png') {
        return new Response(null, {
          status: 302,
          headers: {
            Location: 'https://ia800100.us.archive.org/items/front-500.png',
          },
        });
      }
      if (
        url === 'https://ia800100.us.archive.org/items/front-500.png' ||
        url.endsWith('/cccccccc-cccc-4ccc-8ccc-ccccccccccc1/front-500')
      ) {
        return new Response(new Uint8Array(pngBytes), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }

      return new Response('Not Found', { status: 404 });
    };

    await enrichPendingTracksInline({
      db,
      repos,
      libraryId: library.id,
      coverCacheDir,
      onlineLookupFetch: fakeFetch,
      onlineLookupMinIntervalMs: 0,
    });

    const tracks = repos.catalog.listActiveTracks({ libraryId: library.id });
    const atlas = tracks.find((t) => t.title === 'Atlas');
    const sister = tracks.find((t) => t.title === 'Sister');
    const neverComeBack = tracks.find((t) => t.title === 'Never Come Back');
    const alberto = tracks.find((t) => t.title === 'Alberto Balsalm');

    expect(atlas?.coverArtPath).not.toBeNull();
    expect(sister?.coverArtPath).not.toBeNull();
    expect(neverComeBack?.coverArtPath).not.toBeNull();
    expect(alberto?.coverArtPath).not.toBeNull();
  });

  it('re-reads updated local embedded and sidecar metadata with localOnly=true without making external network requests', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Local Only Lib',
      rootPath: mediaRoot,
    });

    const albumDir = path.join(mediaRoot, 'Local Artist', 'Session');
    fs.mkdirSync(albumDir, { recursive: true });
    const wavPath = path.join(albumDir, '01 - Original Title.wav');
    writeSyntheticAudioFile(wavPath, {
      title: 'Original Title',
      artists: ['Local Artist'],
      albumArtist: 'Local Artist',
      album: 'Session',
      durationMs: 220,
    });

    repos.settings.setSetting('metadata.lookup_enabled', true, null);
    await scanLibrary(repos, library.id, {
      coverCacheDir,
      enrichInline: true,
    });

    const pngBytes = createSyntheticPngBuffer();
    fs.writeFileSync(path.join(albumDir, 'cover.jpg'), pngBytes);
    writeSyntheticAudioFile(wavPath, {
      title: 'Updated Embedded Title',
      artists: ['Local Artist'],
      albumArtist: 'Local Artist',
      album: 'Session',
      genres: ['Ambient'],
      durationMs: 220,
    });

    let onlineCalls = 0;
    const trackingFetch: typeof fetch = async () => {
      onlineCalls += 1;
      return new Response('Should not be called', { status: 500 });
    };

    const requeued = repos.catalog.requeueTracksForLocalMetadata({
      libraryId: library.id,
    });
    expect(requeued).toBe(1);

    const manager = new BackgroundEnrichmentManager({
      db,
      coverCacheDir,
      onlineLookupFetch: trackingFetch,
      onlineLookupMinIntervalMs: 0,
    });

    try {
      manager.start(library.id, { localOnly: true });
      await manager.waitForIdle();

      const updatedTracks = repos.catalog.listActiveTracks({
        libraryId: library.id,
      });
      expect(updatedTracks).toHaveLength(1);
      expect(updatedTracks[0]?.title).toBe('Updated Embedded Title');
      expect(updatedTracks[0]?.coverArtPath).not.toBeNull();
      expect(onlineCalls).toBe(0);
    } finally {
      await manager.close();
    }
  });
});
