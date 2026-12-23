import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ValidationError } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import {
  BackgroundEnrichmentManager,
  BackgroundScanManager,
  cacheCoverImageBytes,
  createSyntheticPngBuffer,
  extractAndCacheCoverArt,
  hasValidImageMagicBytes,
  isIgnoredMediaEntryName,
  resolveRealMediaPath,
  resolveSafeMediaPath,
  scanLibrary,
  streamLibraryAudioFiles,
  writeSyntheticAudioFile,
} from '../index.js';
import {
  classifyCodec,
  inferPathMetadataFallback,
  splitArtistNames,
} from '../metadata-utils.js';

describe('@sonora/scanner', () => {
  let tempRoot: string;
  let mediaRoot: string;
  let coverCacheDir: string;
  let db: SqliteDatabase;
  let repos: SonoraRepositories;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-scanner-'));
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

  it('resolves safe nested media paths and rejects path traversal or null bytes', () => {
    const resolved = resolveSafeMediaPath(
      mediaRoot,
      'artist/album/01-track.flac',
    );
    expect(
      resolved.endsWith(path.join('music', 'artist', 'album', '01-track.flac')),
    ).toBe(true);

    const doubleDotFilename = resolveSafeMediaPath(
      mediaRoot,
      '..2026_Remaster/01-track.flac',
    );
    expect(
      doubleDotFilename.endsWith(
        path.join('music', '..2026_Remaster', '01-track.flac'),
      ),
    ).toBe(true);

    expect(() => resolveSafeMediaPath(mediaRoot, '../etc/passwd')).toThrow(
      ValidationError,
    );
    expect(() =>
      resolveSafeMediaPath(mediaRoot, 'artist/../../../secret.txt'),
    ).toThrow(ValidationError);
    expect(() => resolveSafeMediaPath(mediaRoot, 'track\0.mp3')).toThrow(
      ValidationError,
    );
    expect(() => resolveSafeMediaPath(mediaRoot, '/etc/passwd')).toThrow(
      ValidationError,
    );
  });

  it('scans a multi-disc, multi-artist fixture library with embedded/fallback covers, then changes nothing on second scan', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Fixture Library',
      rootPath: mediaRoot,
    });

    const pngBytes = createSyntheticPngBuffer();

    // Disc 1 Track 1 with embedded cover art, multi-artist, MusicBrainz IDs, and ReplayGain
    const track1Path = path.join(
      mediaRoot,
      'Nils Frahm',
      'Late Night Tales',
      'Disc 1',
      '01 - Opening Theme.wav',
    );
    writeSyntheticAudioFile(track1Path, {
      title: 'Opening Theme',
      artists: ['Nils Frahm', 'Ólafur Arnalds'],
      albumArtist: 'Nils Frahm',
      composer: 'Nils Frahm',
      album: 'Late Night Tales',
      trackNumber: 1,
      discNumber: 1,
      year: 2024,
      genres: ['Ambient', 'Modern Classical'],
      mbAlbumId: 'a1b2c3d4-0000-4000-8000-000000000001',
      mbReleaseGroupId: 'a1b2c3d4-0000-4000-8000-000000000002',
      mbArtistId: 'a1b2c3d4-0000-4000-8000-000000000003',
      mbTrackId: 'a1b2c3d4-0000-4000-8000-000000000004',
      replaygainTrackGainDb: -6.25,
      replaygainTrackPeak: 0.941,
      replaygainAlbumGainDb: -5.9,
      replaygainAlbumPeak: 0.985,
      pictureBytes: pngBytes,
      pictureMimeType: 'image/png',
    });

    // Disc 2 Track 1 with folder.jpg fallback cover
    const disc2Dir = path.join(
      mediaRoot,
      'Nils Frahm',
      'Late Night Tales',
      'Disc 2',
    );
    fs.mkdirSync(disc2Dir, { recursive: true });
    fs.writeFileSync(path.join(disc2Dir, 'folder.png'), pngBytes);

    const track2Path = path.join(disc2Dir, '01 -Encore Epilogue.wav');
    writeSyntheticAudioFile(track2Path, {
      title: 'Encore Epilogue',
      artists: ['Nils Frahm'],
      albumArtist: 'Nils Frahm',
      album: 'Late Night Tales',
      trackNumber: 1,
      discNumber: 2,
      year: 2024,
      genres: ['Ambient'],
      mbAlbumId: 'a1b2c3d4-0000-4000-8000-000000000001',
    });

    const firstRun = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(firstRun.status).toBe('completed');
    expect(firstRun.filesScanned).toBe(2);
    expect(firstRun.tracksAdded).toBe(2);
    expect(firstRun.tracksUpdated).toBe(0);
    expect(firstRun.tracksMoved).toBe(0);
    expect(firstRun.tracksSoftDeleted).toBe(0);
    expect(firstRun.errorCount).toBe(0);

    const activeTracks = repos.catalog.listActiveTracks();
    expect(activeTracks).toHaveLength(2);

    const disc1Track = activeTracks.find((t) => t.discNumber === 1);
    const disc2Track = activeTracks.find((t) => t.discNumber === 2);
    expect(disc1Track?.title).toBe('Opening Theme');
    expect(disc1Track?.replaygainTrackGain).toBeCloseTo(-6.25, 2);
    expect(disc1Track?.coverArtPath).not.toBeNull();
    expect(disc2Track?.title).toBe('Encore Epilogue');
    expect(disc2Track?.coverArtPath).not.toBeNull();

    // Verify cover cache files were created (original + 256 + 512)
    const cachedFiles = fs.readdirSync(coverCacheDir);
    expect(cachedFiles.some((f) => f.includes('-orig'))).toBe(true);
    expect(cachedFiles.some((f) => f.endsWith('-256.jpg'))).toBe(true);
    expect(cachedFiles.some((f) => f.endsWith('-512.jpg'))).toBe(true);

    // Verify multi-artist credits on disc1Track
    if (disc1Track) {
      const credits = repos.catalog.getTrackArtists(disc1Track.id);
      expect(credits.map((c) => `${c.artistName}:${c.role}`)).toEqual([
        'Nils Frahm:main',
        'Ólafur Arnalds:featured',
        'Nils Frahm:composer',
      ]);
    }

    // Second scan on unchanged library must make zero changes
    const secondRun = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(secondRun.status).toBe('completed');
    expect(secondRun.filesScanned).toBe(2);
    expect(secondRun.tracksAdded).toBe(0);
    expect(secondRun.tracksUpdated).toBe(0);
    expect(secondRun.tracksMoved).toBe(0);
    expect(secondRun.tracksSoftDeleted).toBe(0);
    expect(secondRun.errorCount).toBe(0);
  });

  it('detects incremental file edits, moved files, and soft-deleted files across rescans', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Incremental Library',
      rootPath: mediaRoot,
    });

    const fileA = path.join(mediaRoot, 'Alpha', '01 - First.wav');
    const fileB = path.join(mediaRoot, 'Alpha', '02 - Second.wav');

    writeSyntheticAudioFile(fileA, {
      title: 'First Original',
      artists: ['Alpha Artist'],
      album: 'Alpha Album',
      trackNumber: 1,
      frequencyHz: 440,
    });
    writeSyntheticAudioFile(fileB, {
      title: 'Second Movable',
      artists: ['Alpha Artist'],
      album: 'Alpha Album',
      trackNumber: 2,
      frequencyHz: 550,
    });

    const initialScan = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(initialScan.tracksAdded).toBe(2);

    const tracksBefore = repos.catalog.listActiveTracks();
    const trackA = tracksBefore.find((t) => t.trackNumber === 1);
    const trackB = tracksBefore.find((t) => t.trackNumber === 2);
    expect(trackA?.title).toBe('First Original');
    expect(trackB?.title).toBe('Second Movable');

    // 1. Modify fileA tags and bump mtime -> should trigger tracksUpdated: 1
    writeSyntheticAudioFile(fileA, {
      title: 'First Remastered',
      artists: ['Alpha Artist'],
      album: 'Alpha Album',
      trackNumber: 1,
      frequencyHz: 440,
    });
    const futureDate = new Date(Date.now() + 10_000);
    fs.utimesSync(fileA, futureDate, futureDate);

    // 2. Move fileB to a new directory without altering its bytes -> should trigger tracksMoved: 1
    const movedFileB = path.join(mediaRoot, 'MovedFolder', '02 - Second.wav');
    fs.mkdirSync(path.dirname(movedFileB), { recursive: true });
    fs.renameSync(fileB, movedFileB);

    const secondScan = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(secondScan.tracksAdded).toBe(0);
    expect(secondScan.tracksUpdated).toBe(1);
    expect(secondScan.tracksMoved).toBe(1);
    expect(secondScan.tracksSoftDeleted).toBe(0);

    // Verify trackB kept its original ID and updated its path
    if (trackB && trackA) {
      const updatedTrackA = repos.catalog.getTrackById(trackA.id);
      const movedTrackB = repos.catalog.getTrackById(trackB.id);
      expect(updatedTrackA.title).toBe('First Remastered');
      expect(movedTrackB.filePath).toBe('MovedFolder/02 - Second.wav');
      expect(movedTrackB.deletedAt).toBeNull();
    }

    // 3. Delete movedFileB from disk -> should trigger tracksSoftDeleted: 1
    fs.unlinkSync(movedFileB);
    const thirdScan = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(thirdScan.tracksAdded).toBe(0);
    expect(thirdScan.tracksUpdated).toBe(0);
    expect(thirdScan.tracksMoved).toBe(0);
    expect(thirdScan.tracksSoftDeleted).toBe(1);

    expect(repos.catalog.listActiveTracks()).toHaveLength(1);
    if (trackB) {
      const softDeletedB = repos.catalog.getTrackById(trackB.id);
      expect(softDeletedB.deletedAt).not.toBeNull();
    }
  });

  it('handles corrupt files, symlink loops, and background progress reporting without crashing', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Resilience Library',
      rootPath: mediaRoot,
    });

    // Valid audio file
    writeSyntheticAudioFile(path.join(mediaRoot, 'valid.wav'), {
      title: 'Valid Track',
      artists: ['Resilient Artist'],
      album: 'Resilient Album',
    });

    // Corrupt audio file (invalid random bytes with .mp3 extension)
    fs.writeFileSync(
      path.join(mediaRoot, 'corrupt.mp3'),
      Buffer.from('not-a-valid-audio-stream', 'utf8'),
    );

    // Recursive symlink loop pointing back to mediaRoot
    const loopLink = path.join(mediaRoot, 'recursive-loop');
    fs.symlinkSync(
      mediaRoot,
      loopLink,
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    const manager = new BackgroundScanManager(repos, coverCacheDir);
    const scanRun = await manager.triggerScan(library.id, null, {
      waitForCompletion: true,
    });

    expect(scanRun.status).toBe('completed');
    expect(scanRun.tracksAdded).toBe(1);
    expect(scanRun.errorCount).toBe(1);
    expect(scanRun.errors[0]?.filePath).toBe('corrupt.mp3');

    const latestProgress = manager.getProgress(library.id);
    expect(latestProgress?.status).toBe('completed');
    expect(latestProgress?.tracksAdded).toBe(1);
  });

  it('rejects symlink escapes out of mediaRoot and invalidates lyrics cache on track edits', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Containment & Lyrics Library',
      rootPath: mediaRoot,
    });

    const outsideDir = path.join(tempRoot, 'outside-secret');
    fs.mkdirSync(outsideDir, { recursive: true });
    const outsideAudio = path.join(outsideDir, 'secret.wav');
    writeSyntheticAudioFile(outsideAudio, {
      title: 'Secret Outside',
      artists: ['Hidden'],
      album: 'Hidden',
    });

    const escapeLink = path.join(mediaRoot, 'escape-link');
    fs.symlinkSync(
      outsideDir,
      escapeLink,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    expect(() =>
      resolveRealMediaPath(library.rootPath, 'escape-link/secret.wav'),
    ).toThrow(ValidationError);

    const trackFile = path.join(mediaRoot, 'artist', 'song.wav');
    writeSyntheticAudioFile(trackFile, {
      title: 'Lyric Track',
      artists: ['Lyricist'],
      album: 'Lyric Album',
      trackNumber: 1,
    });
    const scan1 = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(scan1.tracksAdded).toBe(1);
    const scannedTrack = repos.catalog.listActiveTracks()[0];
    expect(scannedTrack).toBeDefined();
    if (!scannedTrack) return;

    repos.lyrics.upsertCache({
      trackId: scannedTrack.id,
      source: 'embedded',
      isSynced: false,
      rawLyrics: 'Old lyrics',
      lines: [],
    });
    expect(repos.lyrics.getCached(scannedTrack.id)?.rawLyrics).toBe(
      'Old lyrics',
    );

    // Edit audio content -> hash changes -> lyrics cache entry is invalidated
    writeSyntheticAudioFile(trackFile, {
      title: 'Lyric Track v2',
      artists: ['Lyricist'],
      album: 'Lyric Album',
      trackNumber: 1,
      frequencyHz: 660,
    });
    const futureDate = new Date(Date.now() + 10_000);
    fs.utimesSync(trackFile, futureDate, futureDate);

    const scan2 = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(scan2.tracksUpdated).toBe(1);
    expect(repos.lyrics.getCached(scannedTrack.id)).toBeNull();
  });

  it('preserves AC/DC artist names, discovers case-insensitive parent folder covers, and prunes orphaned entities after deletions', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Plex Parity Library',
      rootPath: mediaRoot,
    });

    const pngBytes = createSyntheticPngBuffer();
    const albumDir = path.join(mediaRoot, 'AC-DC', 'Back In Black');
    const disc1Dir = path.join(albumDir, 'CD1');
    fs.mkdirSync(disc1Dir, { recursive: true });
    fs.writeFileSync(path.join(albumDir, 'Cover.PNG'), pngBytes);

    const track1Path = path.join(disc1Dir, '01 - Hells Bells.wav');
    writeSyntheticAudioFile(track1Path, {
      title: 'Hells Bells',
      artists: ['AC/DC feat. Brian Johnson'],
      albumArtist: 'AC/DC',
      album: 'Back In Black',
      trackNumber: 1,
      discNumber: 1,
      year: 1980,
      genres: ['Hard Rock'],
    });

    const firstScan = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(firstScan.tracksAdded).toBe(1);

    const activeTracks = repos.catalog.listActiveTracks();
    expect(activeTracks).toHaveLength(1);
    const track = activeTracks[0];
    expect(track).toBeDefined();
    if (!track) return;

    // Cover.PNG in parent album directory should be attached automatically
    expect(track.coverArtPath).not.toBeNull();

    const credits = repos.catalog.getTrackArtists(track.id);
    expect(credits.map((c) => c.artistName)).toEqual([
      'AC/DC',
      'Brian Johnson',
    ]);
    expect(repos.catalog.listGenresWithCounts()).toHaveLength(1);

    // Delete audio file and rescan -> orphaned album, artists, and genre should be pruned
    fs.unlinkSync(track1Path);
    const secondScan = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(secondScan.tracksSoftDeleted).toBe(1);
    expect(repos.catalog.listAlbums()).toHaveLength(0);
    expect(repos.catalog.listArtists()).toHaveLength(0);
    expect(repos.catalog.listGenresWithCounts()).toHaveLength(0);
    expect(repos.catalog.searchTracks('Hells')).toHaveLength(0);
  });

  it('infers artist, album, disc number, track number, and title from folder structure when embedded tags are absent', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Untagged Folder Library',
      rootPath: mediaRoot,
    });

    const untaggedPath = path.join(
      mediaRoot,
      'Daft Punk',
      'Random Access Memories',
      'CD 2',
      '03 - Giorgio by Moroder.wav',
    );
    // Write a pure PCM WAV without RIFF LIST INFO tags
    writeSyntheticAudioFile(untaggedPath, {});

    const scanResult = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(scanResult.status).toBe('completed');
    expect(scanResult.tracksAdded).toBe(1);

    const tracks = repos.catalog.listActiveTracks();
    expect(tracks).toHaveLength(1);
    expect(tracks[0]?.title).toBe('Giorgio by Moroder');
    expect(tracks[0]?.trackNumber).toBe(3);
    expect(tracks[0]?.discNumber).toBe(2);

    const albums = repos.catalog.listAlbums();
    expect(albums).toHaveLength(1);
    expect(albums[0]?.title).toBe('Random Access Memories');

    const artists = repos.catalog.listArtists();
    expect(artists.map((a) => a.name)).toContain('Daft Punk');
  });

  it('reads folder sidecar metadata (.nfo, .cue, .info.json, .lrc) and arbitrary folder cover images on scan and forceRescan', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Sidecar Metadata Library',
      rootPath: mediaRoot,
    });

    const releaseDir = path.join(mediaRoot, 'ReleaseFolder');
    fs.mkdirSync(releaseDir, { recursive: true });

    const track1Path = path.join(releaseDir, '01_track_one.wav');
    const track2Path = path.join(releaseDir, '02_track_two.wav');
    writeSyntheticAudioFile(track1Path, {});
    writeSyntheticAudioFile(track2Path, {});

    // Write XML album.nfo + CUE sheet + per-track .info.json + .lrc + arbitrary image in folder
    fs.writeFileSync(
      path.join(releaseDir, 'album.nfo'),
      `<?xml version="1.0" encoding="UTF-8"?>
<album>
  <title>Mezzanine</title>
  <artist>Massive Attack</artist>
  <year>1998</year>
  <genre>Trip-Hop;Electronic</genre>
</album>`,
      'utf8',
    );

    fs.writeFileSync(
      path.join(releaseDir, 'release.cue'),
      `PERFORMER "Massive Attack"
TITLE "Mezzanine"
REM DATE 1998
FILE "01_track_one.wav" WAVE
  TRACK 01 AUDIO
    TITLE "Angel"
    PERFORMER "Massive Attack"
`,
      'utf8',
    );

    fs.writeFileSync(
      path.join(releaseDir, '02_track_two.info.json'),
      JSON.stringify({
        track: 'Teardrop',
        artist: 'Massive Attack',
        album: 'Mezzanine',
        track_number: 2,
        release_year: 1998,
      }),
      'utf8',
    );

    fs.writeFileSync(
      path.join(releaseDir, '01_track_one.lrc'),
      '[00:01.00] You are my angel',
      'utf8',
    );

    fs.writeFileSync(
      path.join(releaseDir, 'scan_scan001.png'),
      createSyntheticPngBuffer(),
    );

    const scanResult = await scanLibrary(repos, library.id, { coverCacheDir });
    expect(scanResult.status).toBe('completed');
    expect(scanResult.tracksAdded).toBe(2);

    const tracks = repos.catalog
      .listActiveTracks()
      .sort((a, b) => (a.trackNumber ?? 99) - (b.trackNumber ?? 99));
    expect(tracks).toHaveLength(2);
    expect(tracks[0]?.title).toBe('Angel');
    expect(tracks[0]?.trackNumber).toBe(1);
    expect(tracks[0]?.coverArtPath).not.toBeNull();
    expect(tracks[0]?.rawTags?.sidecarLyrics).toContain('You are my angel');

    expect(tracks[1]?.title).toBe('Teardrop');
    expect(tracks[1]?.trackNumber).toBe(2);

    const albums = repos.catalog.listAlbums();
    expect(albums).toHaveLength(1);
    expect(albums[0]?.title).toBe('Mezzanine');
    expect(albums[0]?.releaseYear).toBe(1998);
    expect(albums[0]?.coverArtPath).not.toBeNull();

    const artists = repos.catalog.listArtists();
    expect(artists.map((a) => a.name)).toContain('Massive Attack');

    const genres = repos.catalog.listGenresWithCounts();
    expect(genres.map((g) => g.name)).toEqual(
      expect.arrayContaining(['Trip-Hop', 'Electronic']),
    );
  });

  it('parses CDATA .nfo tags and handles unclosed repeated XML tags without ReDoS', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Adversarial NFO Library',
      rootPath: mediaRoot,
    });

    const dir = path.join(mediaRoot, 'CdataAlbum');
    fs.mkdirSync(dir, { recursive: true });
    const wavPath = path.join(dir, 'track.wav');
    writeSyntheticAudioFile(wavPath, {});

    // Mix 30,000 unclosed <title> tags before valid CDATA-wrapped tags (~210 KiB)
    const malformedPrefix = '<album>\n' + '<title>'.repeat(30_000);
    const validNfo = `${malformedPrefix}
  <title><![CDATA[Blue Lines &amp; Echoes]]></title>
  <artist><![CDATA[Bristol Collective]]></artist>
  <year>1991</year>
</album>`;
    fs.writeFileSync(path.join(dir, 'album.nfo'), validNfo, 'utf8');

    const startedAt = Date.now();
    const scanResult = await scanLibrary(repos, library.id, { coverCacheDir });
    const elapsedMs = Date.now() - startedAt;

    expect(scanResult.status).toBe('completed');
    expect(scanResult.tracksAdded).toBe(1);
    expect(elapsedMs).toBeLessThan(3000);
    expect(repos.catalog.listArtists().map((a) => a.name)).toContain(
      'Bristol Collective',
    );
  });

  it('streams audio files in batches and deduplicates folder cover art and generated hashes', async () => {
    const albumDir = path.join(mediaRoot, 'Streamer', 'Batch EP');
    fs.mkdirSync(albumDir, { recursive: true });
    for (let i = 1; i <= 5; i += 1) {
      writeSyntheticAudioFile(
        path.join(albumDir, `0${String(i)} - Track.wav`),
        {
          title: `Track ${String(i)}`,
          artists: ['Streamer'],
          album: 'Batch EP',
        },
      );
    }
    fs.writeFileSync(path.join(albumDir, 'notes.txt'), 'non-audio-file');
    fs.writeFileSync(
      path.join(albumDir, 'cover.png'),
      createSyntheticPngBuffer(),
    );

    const batches: number[] = [];
    const discoveredPaths: string[] = [];
    for await (const batch of streamLibraryAudioFiles(mediaRoot, {
      batchSize: 2,
    })) {
      batches.push(batch.length);
      for (const file of batch) {
        discoveredPaths.push(file.relativePath);
      }
    }
    expect(batches).toEqual([2, 2, 1]);
    expect(discoveredPaths).toHaveLength(5);

    const folderCoverCache = new Map<string, string | null>();
    const generatedHashes = new Set<string>();
    const firstCover = await extractAndCacheCoverArt({
      mediaRoot,
      trackRelativeDir: 'Streamer/Batch EP',
      trackBasename: '01 - Track',
      embeddedPictures: undefined,
      coverCacheDir,
      folderCoverCache,
      generatedHashes,
    });
    expect(firstCover).not.toBeNull();
    expect(folderCoverCache.get('Streamer/Batch EP')).toBe(firstCover);
    expect(generatedHashes.size).toBe(1);

    // Second call hits folderCoverCache & generatedHashes without re-reading disk
    const secondCover = await extractAndCacheCoverArt({
      mediaRoot,
      trackRelativeDir: 'Streamer/Batch EP',
      trackBasename: '02 - Track',
      embeddedPictures: undefined,
      coverCacheDir,
      folderCoverCache,
      generatedHashes,
    });
    expect(secondCover).toBe(firstCover);

    // Negative cache hit
    const missingCover = await extractAndCacheCoverArt({
      mediaRoot,
      trackRelativeDir: 'Streamer',
      embeddedPictures: undefined,
      coverCacheDir,
      folderCoverCache,
      generatedHashes,
    });
    expect(missingCover).toBeNull();
    expect(folderCoverCache.has('Streamer')).toBe(true);
    expect(folderCoverCache.get('Streamer')).toBeNull();
  });

  it('executes 2-phase ingest, background enrichment, artist sidecars, lyrics pre-caching, prioritization, and metadata locks', async () => {
    const library = repos.libraries.createLibrary({
      name: 'Two-Phase Library',
      rootPath: mediaRoot,
    });

    const artistDir = path.join(mediaRoot, 'Floating Points');
    const epDir = path.join(artistDir, 'Cascade (EP)');
    fs.mkdirSync(epDir, { recursive: true });
    fs.writeFileSync(
      path.join(artistDir, 'artist.nfo'),
      `<artist>
  <name>Floating Points</name>
  <biography><![CDATA[Electronic composer Sam Shepherd.]]></biography>
</artist>`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(artistDir, 'artist.png'),
      createSyntheticPngBuffer(),
    );

    const track1Path = path.join(epDir, '01 - Del Oro.wav');
    writeSyntheticAudioFile(track1Path, {
      title: 'Del Oro',
      artists: ['Floating Points'],
      albumArtist: 'Floating Points',
      album: 'Cascade (EP)',
      trackNumber: 1,
      year: 2024,
      genres: ['Electronic'],
      lyrics: '[00:01.00] Cascading waves',
    });

    const track2Path = path.join(epDir, '02 - Fast Forward.wav');
    writeSyntheticAudioFile(track2Path, {
      title: 'Fast Forward',
      artists: ['Floating Points'],
      albumArtist: 'Floating Points',
      album: 'Cascade (EP)',
      trackNumber: 2,
      year: 2024,
      genres: ['Electronic'],
    });
    fs.writeFileSync(
      path.join(epDir, '02 - Fast Forward.lrc'),
      '[00:02.00] Sidecar line',
      'utf8',
    );

    const corruptPath = path.join(epDir, '99 - Broken.mp3');
    fs.writeFileSync(corruptPath, Buffer.from('not-audio', 'utf8'));

    const batchEvents: Array<{ libraryId: string; count: number }> = [];
    const libraryEnrichedIds: string[] = [];
    const completedScans: string[] = [];

    const enrichmentManager = new BackgroundEnrichmentManager({
      db,
      coverCacheDir,
      concurrency: 2,
      onBatchCompleted: (libId, count) => {
        batchEvents.push({ libraryId: libId, count });
      },
      onLibraryEnriched: (libId) => {
        libraryEnrichedIds.push(libId);
      },
    });

    const scanManager = new BackgroundScanManager(repos, {
      coverCacheDir,
      enrichmentManager,
      onScanCompleted: (run) => {
        completedScans.push(run.id);
      },
    });

    // Phase 1 only (async scan without waitForCompletion)
    const phase1Run = await scanManager.triggerScan(library.id);
    expect(phase1Run.status).toBe('completed');
    expect(phase1Run.tracksAdded).toBe(3);
    expect(completedScans).toEqual([phase1Run.id]);

    // Pause immediately to inspect Phase-1 skeleton state
    enrichmentManager.pause();
    const afterPhase1 = repos.catalog.listActiveTracks();
    expect(afterPhase1).toHaveLength(3);

    const t1Skeleton = afterPhase1.find((t) =>
      t.filePath.endsWith('01 - Del Oro.wav'),
    );
    const t2Skeleton = afterPhase1.find((t) =>
      t.filePath.endsWith('02 - Fast Forward.wav'),
    );
    expect(t1Skeleton?.metadataStatus).toBe('discovered');
    expect(t1Skeleton?.durationMs).toBe(0);
    expect(t1Skeleton?.fileHashSha256.startsWith('pending:')).toBe(true);

    // Lock t2 title before enrichment to verify locked field preservation
    if (t2Skeleton) {
      repos.catalog.updateTrackMetadata(t2Skeleton.id, {
        title: 'Locked Fast Forward',
      });
    }

    // Prioritize t1 explicitly (should unpause and enrich)
    if (t1Skeleton) {
      enrichmentManager.prioritizeTrack(t1Skeleton.id);
    }

    // Wait for background enrichment to drain
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const snap = enrichmentManager.getStatus();
      if (!snap.running && snap.discoveredCount === 0) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }

    const finalStats = enrichmentManager.getStatus();
    expect(finalStats.discoveredCount).toBe(0);
    expect(finalStats.enrichedCount).toBe(2);
    expect(finalStats.failedCount).toBe(1);
    expect(batchEvents.length).toBeGreaterThanOrEqual(1);
    expect(libraryEnrichedIds).toContain(library.id);

    if (t1Skeleton && t2Skeleton) {
      const enrichedT1 = repos.catalog.getTrackById(t1Skeleton.id);
      const enrichedT2 = repos.catalog.getTrackById(t2Skeleton.id);
      expect(enrichedT1.metadataStatus).toBe('enriched');
      expect(enrichedT1.durationMs).toBeGreaterThan(0);
      expect(enrichedT1.fileHashSha256.startsWith('pending:')).toBe(false);

      // Locked title preserved while duration and hash were enriched
      expect(enrichedT2.metadataStatus).toBe('enriched');
      expect(enrichedT2.title).toBe('Locked Fast Forward');

      // Pre-populated lyrics cache for both embedded and sidecar tracks
      expect(repos.lyrics.getCached(enrichedT1.id)?.source).toBe('embedded');
      expect(repos.lyrics.getCached(enrichedT2.id)?.source).toBe('sidecar');

      // Artist bio + image from artist.nfo / artist.png
      if (enrichedT1.primaryArtistId) {
        const artist = repos.catalog.getArtistById(enrichedT1.primaryArtistId);
        expect(artist.bio).toBe('Electronic composer Sam Shepherd.');
        expect(artist.imagePath).not.toBeNull();
      }

      // Album releaseType derived as 'ep'
      if (enrichedT1.albumId) {
        const album = repos.catalog.getAlbumById(enrichedT1.albumId);
        expect(album.releaseType).toBe('ep');
      }
    }

    await enrichmentManager.close();
    await scanManager.shutdown();
  });

  it('classifies codecs and containers accurately including M4A MPEG 4 Audio, ALAC, WMA, APE, and OGA', () => {
    expect(classifyCodec('.m4a', 'MPEG 4 Audio')).toEqual({
      codec: 'aac',
      container: 'M4A/AAC',
    });
    expect(classifyCodec('.m4a', 'ALAC')).toEqual({
      codec: 'aac',
      container: 'ALAC',
    });
    expect(classifyCodec('.wma', undefined)).toEqual({
      codec: 'aac',
      container: 'WMA',
    });
    expect(classifyCodec('.ape', undefined)).toEqual({
      codec: 'wav',
      container: 'APE',
    });
    expect(classifyCodec('.oga', undefined)).toEqual({
      codec: 'vorbis',
      container: 'Ogg',
    });
  });

  it('splits artists with featuring, NFC normalization, case-insensitive deduplication, and AC/DC preservation', () => {
    expect(
      splitArtistNames(undefined, 'Daft Punk featuring Pharrell Williams'),
    ).toEqual(['Daft Punk', 'Pharrell Williams']);

    expect(
      splitArtistNames(['Cafe\u0301', 'caf\u00e9', 'Max'], undefined),
    ).toEqual(['Caf\u00e9', 'Max']);

    expect(splitArtistNames(['AC', 'DC'], undefined, 'AC/DC')).toEqual([
      'AC/DC',
    ]);
  });

  it('parses extended disc folders and normalizes inferred path metadata to NFC', () => {
    expect(
      inferPathMetadataFallback('Artist/Album/Disc 02 - Bonus/01 Track.flac'),
    ).toMatchObject({
      artist: 'Artist',
      album: 'Album',
      title: 'Track',
      trackNumber: 1,
      discNumber: 2,
    });

    expect(
      inferPathMetadataFallback('Artist/Album/CD_1/02 Track.flac').discNumber,
    ).toBe(1);

    expect(
      inferPathMetadataFallback(
        'Bjo\u0308rk/Homoge\u0301nic/Part 3/01 Joga.flac',
      ),
    ).toMatchObject({
      artist: 'Bj\u00f6rk',
      album: 'Homog\u00e9nic',
      discNumber: 3,
      trackNumber: 1,
    });
  });

  it('validates image magic bytes and rejects corrupt cover art bytes', async () => {
    const validPng = createSyntheticPngBuffer();
    const validJpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const bogusHtml = Buffer.from('<html>404</html>', 'utf8');

    expect(hasValidImageMagicBytes(validPng)).toBe(true);
    expect(hasValidImageMagicBytes(validJpegHeader)).toBe(true);
    expect(hasValidImageMagicBytes(bogusHtml)).toBe(false);

    const rejected = await cacheCoverImageBytes({
      imageBytes: bogusHtml,
      ext: 'jpg',
      coverCacheDir,
    });
    expect(rejected).toBeNull();
    expect(fs.readdirSync(coverCacheDir)).toHaveLength(0);

    const accepted = await cacheCoverImageBytes({
      imageBytes: validPng,
      ext: 'png',
      coverCacheDir,
    });
    expect(accepted).not.toBeNull();
    if (accepted) {
      expect(fs.existsSync(path.join(coverCacheDir, accepted))).toBe(true);
    }
  });

  it('detects NAS/OS metadata directories and AppleDouble files in isIgnoredMediaEntryName', () => {
    expect(isIgnoredMediaEntryName('.DS_Store')).toBe(true);
    expect(isIgnoredMediaEntryName('._track.mp3')).toBe(true);
    expect(isIgnoredMediaEntryName('@eaDir')).toBe(true);
    expect(isIgnoredMediaEntryName('#recycle')).toBe(true);
    expect(isIgnoredMediaEntryName('.Trash-1000')).toBe(true);
    expect(isIgnoredMediaEntryName('System Volume Information')).toBe(true);

    expect(isIgnoredMediaEntryName('Miles Davis')).toBe(false);
    expect(isIgnoredMediaEntryName('01 - So What.flac')).toBe(false);
  });
});
