import { NotFoundError } from '@sonora/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '../index.js';

describe('@sonora/db typed repositories', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;

  beforeEach(() => {
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
  });

  afterEach(() => {
    db.close();
  });

  it('nimmt das Cover mit, wenn ein Titel in ein neues Album umzieht', () => {
    const { id: libraryId } = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: '/music/umzug',
    });
    const { tracks } = repos.catalog.ingestSkeletonTracksBatch([
      {
        libraryId,
        filePath: '/music/umzug/a.flac',
        fileSizeBytes: 10,
        fileMtimeMs: 1,
        fileHashSha256: 'umzug-a',
        codec: 'flac',
        container: 'FLAC',
        title: 'Song',
        artistName: 'Anna',
        albumTitle: '[standalone recordings]',
        trackNumber: 1,
        discNumber: 1,
        releaseYear: 2019,
      },
    ]);
    const trackId = tracks[0]?.id ?? '';
    db.prepare('UPDATE tracks SET cover_art_path = ? WHERE id = ?').run(
      'bild.jpg',
      trackId,
    );
    const { track } = repos.catalog.updateTrackMetadata(trackId, {
      albumTitle: 'Solo',
      releaseYear: 2011,
      trackNumber: 4,
    });
    expect(track.trackNumber).toBe(4);
    expect(track.metadataLockedFields).toContain('albumTitle');
    expect(repos.catalog.getAlbumById(track.albumId ?? '')).toMatchObject({
      title: 'Solo',
      releaseYear: 2011,
      coverArtPath: 'bild.jpg',
    });
  });

  it('manages users, sessions, hashed API keys, invitations, settings, and audit log with cascading deletes', () => {
    const admin = repos.users.createUser({
      username: 'AliceAdmin',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$salt$hash1',
      roleName: 'admin',
    });
    expect(repos.users.countAdmins()).toBe(1);
    expect(repos.users.findUserByUsername('aliceadmin')?.id).toBe(admin.id);

    const lockedUser = repos.users.recordFailedLogin(
      admin.id,
      '2099-01-01T00:00:00.000Z',
    );
    expect(lockedUser.failedLoginCount).toBe(1);
    expect(lockedUser.lockedUntil).toBe('2099-01-01T00:00:00.000Z');

    const unlocked = repos.users.resetFailedLogins(admin.id);
    expect(unlocked.failedLoginCount).toBe(0);
    expect(unlocked.lockedUntil).toBeNull();

    const session = repos.sessions.createSession({
      userId: admin.id,
      tokenHash: 'sha256_session_token_1',
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
      expiresAt: '2099-12-31T23:59:59.000Z',
    });
    expect(
      repos.sessions.findActiveByTokenHash(
        'sha256_session_token_1',
        '2026-10-31T00:00:00.000Z',
      )?.id,
    ).toBe(session.id);

    repos.sessions.revokeSession(session.id);
    expect(
      repos.sessions.findActiveByTokenHash(
        'sha256_session_token_1',
        '2026-10-31T00:00:00.000Z',
      ),
    ).toBeNull();

    const apiKey = repos.apiKeys.createApiKey({
      userId: admin.id,
      label: 'iOS Subsonic Client',
      keyPrefix: 'snr_live',
      keyHash: 'sha256_api_key_1',
    });
    expect(repos.apiKeys.findActiveByKeyHash('sha256_api_key_1')?.id).toBe(
      apiKey.id,
    );
    repos.apiKeys.touchApiKey(apiKey.id);
    expect(repos.apiKeys.listForUser(admin.id)[0]?.lastUsedAt).not.toBeNull();
    repos.apiKeys.revokeApiKey(apiKey.id, admin.id);
    expect(repos.apiKeys.findActiveByKeyHash('sha256_api_key_1')).toBeNull();

    const invite = repos.invitations.createInvitation({
      tokenHash: 'sha256_invite_1',
      roleName: 'user',
      createdByUserId: admin.id,
      expiresAt: '2099-12-31T23:59:59.000Z',
    });
    const listener = repos.users.createUser({
      username: 'BobListener',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$salt$hash2',
      roleName: 'user',
    });
    const redeemed = repos.invitations.redeemInvitation(
      invite.tokenHash,
      listener.id,
      '2026-10-31T00:00:00.000Z',
    );
    expect(redeemed.usedByUserId).toBe(listener.id);
    expect(redeemed.usedAt).not.toBeNull();

    const setting = repos.settings.setSetting(
      'transcode.defaultFormat',
      { codec: 'opus', bitrateKbps: 160 },
      admin.id,
    );
    expect(setting.value).toEqual({ codec: 'opus', bitrateKbps: 160 });

    const logEntry = repos.auditLog.append({
      actorUserId: admin.id,
      action: 'user.invited',
      targetType: 'user',
      targetId: listener.id,
      ipAddress: '127.0.0.1',
      metadata: { role: 'user' },
    });
    expect(repos.auditLog.listRecent(10)[0]?.id).toBe(logEntry.id);
  });

  it('handles multi-artist, album-artist, genres, FTS5 search, move detection, and soft deletion', () => {
    const lib = repos.libraries.createLibrary({
      name: 'Main Lossless',
      rootPath: './music',
    });

    const mainArtist = repos.catalog.upsertArtist({
      name: 'Nils Frahm',
      sortName: 'Frahm, Nils',
      mbid: 'mbid-artist-1',
    });
    const featuredArtist = repos.catalog.upsertArtist({
      name: 'Ólafur Arnalds',
      sortName: 'Arnalds, Ólafur',
      mbid: 'mbid-artist-2',
    });

    const album = repos.catalog.upsertAlbum({
      title: 'Collaborative Sessions',
      albumArtistId: mainArtist.id,
      releaseYear: 2025,
      isCompilation: false,
      mbid: 'mbid-album-1',
      replaygainAlbumGain: -6.4,
      replaygainAlbumPeak: 0.98,
    });

    repos.catalog.setAlbumArtists(album.id, [
      { artistId: mainArtist.id, position: 0 },
      { artistId: featuredArtist.id, position: 1 },
    ]);
    expect(repos.catalog.getAlbumArtists(album.id)).toHaveLength(2);

    const track = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: mainArtist.id,
      title: 'Harmonic Resonance',
      trackNumber: 1,
      discNumber: 1,
      durationMs: 245000,
      filePath:
        'Nils Frahm/Collaborative Sessions/01 - Harmonic Resonance.flac',
      fileSizeBytes: 28_500_000,
      fileMtimeMs: 1700000000000,
      fileHashSha256: 'sha256_track_1',
      codec: 'flac',
      container: 'FLAC',
      bitrateKbps: 920,
      sampleRateHz: 48000,
      channels: 2,
      bitsPerSample: 24,
      mbid: 'mbid-track-1',
      replaygainTrackGain: -5.8,
      replaygainTrackPeak: 0.95,
      rawTags: { composer: 'Nils Frahm' },
    });

    repos.catalog.setTrackArtists(track.id, [
      { artistId: mainArtist.id, role: 'main', position: 0 },
      { artistId: featuredArtist.id, role: 'featured', position: 1 },
    ]);
    repos.catalog.setTrackGenres(track.id, ['Ambient', 'Modern Classical']);

    expect(repos.catalog.getTrackArtists(track.id)).toEqual([
      {
        artistId: mainArtist.id,
        artistName: 'Nils Frahm',
        role: 'main',
        position: 0,
      },
      {
        artistId: featuredArtist.id,
        artistName: 'Ólafur Arnalds',
        role: 'featured',
        position: 1,
      },
    ]);
    expect(repos.catalog.getTrackGenres(track.id).map((g) => g.name)).toEqual([
      'Ambient',
      'Modern Classical',
    ]);

    // FTS5 search matches title, artist, album, and genre
    expect(repos.catalog.searchTracks('Harmonic')).toHaveLength(1);
    expect(repos.catalog.searchTracks('Arnalds')).toHaveLength(1);
    expect(repos.catalog.searchTracks('Classical')).toHaveLength(1);

    // Move detection by (libraryId, fileSizeBytes, fileHashSha256)
    const matchedForMove = repos.catalog.findTrackByHashAndSize(
      lib.id,
      28_500_000,
      'sha256_track_1',
    );
    expect(matchedForMove?.id).toBe(track.id);

    const moved = repos.catalog.moveTrackPath(
      track.id,
      'Archive/01 - Harmonic Resonance.flac',
      1700000050000,
    );
    expect(moved.filePath).toBe('Archive/01 - Harmonic Resonance.flac');

    // Soft deletion hides track from active catalog and FTS5 while keeping row intact
    const softDeleted = repos.catalog.softDeleteTrack(track.id);
    expect(softDeleted.deletedAt).not.toBeNull();
    expect(repos.catalog.listActiveTracks()).toHaveLength(0);
    expect(repos.catalog.searchTracks('Harmonic')).toHaveLength(0);

    // Restoring track brings it back into active catalog and FTS5
    const restored = repos.catalog.restoreTrack(track.id);
    expect(restored.deletedAt).toBeNull();
    expect(repos.catalog.listActiveTracks()).toHaveLength(1);
    expect(repos.catalog.searchTracks('Harmonic')).toHaveLength(1);
  });

  it('enforces multi-user ownership on playlists, favorites, and play history, plus scan_runs tracking', () => {
    const userA = repos.users.createUser({
      username: 'user_a',
      passwordHash: 'hash_a',
      roleName: 'user',
    });
    const userB = repos.users.createUser({
      username: 'user_b',
      passwordHash: 'hash_b',
      roleName: 'user',
    });

    const lib = repos.libraries.createLibrary({
      name: 'Studio Library',
      rootPath: './music',
    });
    const artist = repos.catalog.upsertArtist({ name: 'Solo Artist' });
    const album = repos.catalog.upsertAlbum({
      title: 'Debut LP',
      albumArtistId: artist.id,
    });
    const track1 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Track One',
      trackNumber: 1,
      durationMs: 180000,
      filePath: 'track1.wav',
      fileSizeBytes: 1000,
      fileMtimeMs: 100,
      fileHashSha256: 'hash1',
      codec: 'wav',
      container: 'WAV',
    });
    const track2 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Track Two',
      trackNumber: 2,
      durationMs: 200000,
      filePath: 'track2.wav',
      fileSizeBytes: 2000,
      fileMtimeMs: 200,
      fileHashSha256: 'hash2',
      codec: 'wav',
      container: 'WAV',
    });

    // Private playlist owned by userA is not visible to userB
    const playlistA = repos.playlists.createPlaylist({
      ownerUserId: userA.id,
      name: 'User A Private',
      isPublic: false,
    });
    const entry1 = repos.playlists.addTrack(playlistA.id, track1.id);
    const entry2 = repos.playlists.addTrack(playlistA.id, track2.id);

    expect(repos.playlists.listAccessibleForUser(userA.id)).toHaveLength(1);
    expect(repos.playlists.listAccessibleForUser(userB.id)).toHaveLength(0);

    // Reorder playlist tracks atomically
    repos.playlists.reorderEntries(playlistA.id, [entry2.id, entry1.id]);
    const reordered = repos.playlists.listEntries(playlistA.id);
    expect(reordered.map((e) => e.trackId)).toEqual([track2.id, track1.id]);

    // Multi-user favorites isolation (starring track, album, artist)
    repos.favorites.star({
      userId: userA.id,
      entityType: 'track',
      targetId: track1.id,
    });
    repos.favorites.star({
      userId: userA.id,
      entityType: 'album',
      targetId: album.id,
    });
    repos.favorites.star({
      userId: userB.id,
      entityType: 'artist',
      targetId: artist.id,
    });

    expect(repos.favorites.listForUser(userA.id)).toHaveLength(2);
    expect(repos.favorites.listForUser(userB.id)).toHaveLength(1);

    repos.favorites.unstar(userA.id, 'track', track1.id);
    expect(repos.favorites.listForUser(userA.id)).toHaveLength(1);

    // Multi-user play history isolation
    repos.playHistory.recordPlay({
      userId: userA.id,
      trackId: track1.id,
      completed: true,
      positionMs: 180000,
      clientName: 'Sonora Web',
    });
    expect(repos.playHistory.listForUser(userA.id)).toHaveLength(1);
    expect(repos.playHistory.listForUser(userB.id)).toHaveLength(0);

    // Scan run tracking with per-file error list
    const scanRun = repos.scanRuns.startScanRun({
      libraryId: lib.id,
      triggeredByUserId: userA.id,
    });
    expect(scanRun.status).toBe('running');

    const completedRun = repos.scanRuns.finishScanRun(scanRun.id, 'completed', {
      filesScanned: 3,
      tracksAdded: 2,
      tracksUpdated: 0,
      tracksMoved: 0,
      tracksSoftDeleted: 0,
      errors: [{ filePath: 'corrupt.mp3', error: 'Invalid frame header' }],
    });
    expect(completedRun.status).toBe('completed');
    expect(completedRun.errorCount).toBe(1);
    expect(completedRun.errors[0]?.filePath).toBe('corrupt.mp3');

    // Deleting userA cascades to userA's playlists, favorites, and play history
    repos.users.deleteUser(userA.id);
    expect(repos.favorites.listForUser(userA.id)).toHaveLength(0);
    expect(repos.playHistory.listForUser(userA.id)).toHaveLength(0);
    expect(repos.favorites.listForUser(userB.id)).toHaveLength(1);
  });

  it('aborts stale running scan_runs and avoids infinite retries on failed track analysis', () => {
    const lib = repos.libraries.createLibrary({
      name: 'Recovery Library',
      rootPath: './music',
    });
    const stuckRun = repos.scanRuns.startScanRun({ libraryId: lib.id });
    const doneRun = repos.scanRuns.finishScanRun(
      repos.scanRuns.startScanRun({ libraryId: lib.id }).id,
      'completed',
      {
        filesScanned: 1,
        tracksAdded: 1,
        tracksUpdated: 0,
        tracksMoved: 0,
        tracksSoftDeleted: 0,
        errors: [],
      },
    );

    const abortedCount = repos.scanRuns.markRunningAsAborted(
      'Server shutdown before completion',
    );
    expect(abortedCount).toBe(1);
    const updatedStuck = repos.scanRuns.getById(stuckRun.id);
    expect(updatedStuck.status).toBe('failed');
    expect(updatedStuck.finishedAt).not.toBeNull();
    expect(updatedStuck.errors.some((e) => e.error.includes('shutdown'))).toBe(
      true,
    );
    expect(repos.scanRuns.getById(doneRun.id).status).toBe('completed');

    const track = repos.catalog.upsertTrack({
      libraryId: lib.id,
      title: 'Corrupt Track',
      durationMs: 1000,
      filePath: 'corrupt.flac',
      fileSizeBytes: 128,
      fileMtimeMs: 1,
      fileHashSha256: 'hash_v1',
      codec: 'flac',
      container: 'FLAC',
    });

    expect(
      repos.audioFeatures.listTracksNeedingAnalysis().map((t) => t.id),
    ).toContain(track.id);

    repos.audioFeatures.markFailed(track.id, 'hash_v1', 'ffmpeg failed');
    // Same hash -> must NOT be re-queued endlessly
    expect(
      repos.audioFeatures.listTracksNeedingAnalysis().map((t) => t.id),
    ).not.toContain(track.id);
    const countsAfterFail = repos.audioFeatures.getCounts();
    expect(countsAfterFail.failedTracks).toBe(1);
    expect(countsAfterFail.pendingTracks).toBe(0);

    // Updating the file hash re-enables analysis
    repos.catalog.upsertTrack({
      libraryId: lib.id,
      title: 'Corrupt Track',
      durationMs: 1000,
      filePath: 'corrupt.flac',
      fileSizeBytes: 256,
      fileMtimeMs: 2,
      fileHashSha256: 'hash_v2',
      codec: 'flac',
      container: 'FLAC',
    });
    expect(
      repos.audioFeatures.listTracksNeedingAnalysis().map((t) => t.id),
    ).toContain(track.id);
    expect(repos.audioFeatures.getCounts().pendingTracks).toBe(1);
  });

  it('supports library updates, disabled-library isolation, folder browsing, orphan pruning, playback state, and immediate scrobble retries', () => {
    const user = repos.users.createUser({
      username: 'plex_tester',
      passwordHash: 'hash_p',
      roleName: 'user',
    });

    const libA = repos.libraries.createLibrary({
      name: 'NAS Rock',
      rootPath: '/mnt/rock',
    });
    const libB = repos.libraries.createLibrary({
      name: 'Vinyl FLAC',
      rootPath: '/mnt/vinyl',
    });

    // Rename & duplicate detection
    const renamed = repos.libraries.updateLibrary(libA.id, {
      name: 'Rock Archive',
    });
    expect(renamed.name).toBe('Rock Archive');
    expect(() =>
      repos.libraries.updateLibrary(libA.id, { name: 'Vinyl FLAC' }),
    ).toThrow();

    // Multi-artist album credits preserved by ingestScannedTrack
    const t1 = repos.catalog.ingestScannedTrack({
      mainArtists: [{ name: 'Artist Alpha' }],
      albumArtist: { name: 'Collab One' },
      album: { title: 'Split Record', releaseYear: 2024 },
      track: {
        libraryId: libA.id,
        title: 'Side A Song',
        trackNumber: 1,
        discNumber: 1,
        durationMs: 180_000,
        filePath: 'Collab One/Split Record/01 - Side A.flac',
        fileSizeBytes: 5_000_000,
        fileMtimeMs: 1000,
        fileHashSha256: 'hash_side_a',
        codec: 'flac',
        container: 'FLAC',
      },
      genres: ['Post-Rock'],
    });
    const t2 = repos.catalog.ingestScannedTrack({
      mainArtists: [{ name: 'Artist Beta' }],
      albumArtist: { name: 'Collab Two' },
      album: { title: 'Split Record', releaseYear: 2024 },
      track: {
        libraryId: libA.id,
        title: 'Side B Song',
        trackNumber: 2,
        discNumber: 1,
        durationMs: 190_000,
        filePath: 'Collab One/Split Record/02 - Side B.flac',
        fileSizeBytes: 5_100_000,
        fileMtimeMs: 1001,
        fileHashSha256: 'hash_side_b',
        codec: 'flac',
        container: 'FLAC',
      },
      genres: ['Post-Rock', 'Ambient'],
    });
    expect(t2.albumId).not.toBeNull();
    // Separate album titles / same title different albumArtist remain clean; now test same albumArtist appending:
    const t3 = repos.catalog.ingestScannedTrack({
      mainArtists: [{ name: 'Guest Vinyl' }],
      albumArtist: null,
      album: {
        title: 'Shared Compilation',
        isCompilation: true,
        releaseYear: 2022,
      },
      track: {
        libraryId: libB.id,
        title: 'Vinyl Exclusive',
        trackNumber: 1,
        discNumber: 1,
        durationMs: 240_000,
        filePath: 'Compilations/01 - Exclusive.wav',
        fileSizeBytes: 12_000_000,
        fileMtimeMs: 2000,
        fileHashSha256: 'hash_vinyl',
        codec: 'wav',
        container: 'WAV',
      },
      genres: ['Jazz'],
    });

    // Public summaries & genre counts
    expect(repos.libraries.listPublicLibrarySummaries()).toHaveLength(2);
    expect(repos.catalog.listGenresWithCounts().map((g) => g.name)).toEqual([
      'Ambient',
      'Jazz',
      'Post-Rock',
    ]);

    // Folder browsing root + nested
    const rootBrowse = repos.catalog.browseFolder({ libraryId: libA.id });
    expect(rootBrowse.directories.map((d) => d.name)).toEqual(['Collab One']);
    expect(rootBrowse.tracks).toHaveLength(0);
    expect(rootBrowse.directories[0]?.coverIds).toEqual([]);
    db.prepare("UPDATE tracks SET cover_art_path = 'c.jpg'").run();
    // Je Album ein Cover, hier sind es zwei gleichnamige Alben.
    expect(
      repos.catalog.browseFolder({ libraryId: libA.id }).directories[0]
        ?.coverIds,
    ).toEqual([t1.albumId, t2.albumId]);

    const subBrowse = repos.catalog.browseFolder({
      libraryId: libA.id,
      path: 'Collab One/Split Record',
    });
    expect(subBrowse.parentPath).toBe('Collab One');
    expect(subBrowse.tracks.map((t) => t.id)).toEqual([t1.id, t2.id]);
    expect(() =>
      repos.catalog.browseFolder({ libraryId: libA.id, path: '../etc' }),
    ).toThrow();

    // Playback progress & resume + cross-device play queue
    repos.playbackState.saveTrackProgress({
      userId: user.id,
      trackId: t1.id,
      positionMs: 45_000,
    });
    repos.playbackState.saveTrackProgress({
      userId: user.id,
      trackId: t3.id,
      positionMs: 239_000, // near end (>96%) -> excluded from continue listening
    });
    const cont = repos.playbackState.listContinueListening(user.id);
    expect(cont.map((c) => c.track.id)).toEqual([t1.id]);

    const savedQueue = repos.playbackState.saveUserPlayQueue({
      userId: user.id,
      currentTrackId: t3.id,
      positionMs: 12_500,
      queueTrackIds: [t1.id, t3.id],
      clientName: 'Web PWA',
    });
    expect(savedQueue.queueTrackIds).toEqual([t1.id, t3.id]);
    expect(savedQueue.currentTrack?.id).toBe(t3.id);

    // Disable libB -> t3 disappears from catalog, search, genres, progress, queue, audio features, metrics
    repos.libraries.updateLibrary(libB.id, { isEnabled: false });
    expect(repos.catalog.listActiveTracks().some((t) => t.id === t3.id)).toBe(
      false,
    );
    expect(repos.catalog.searchTracks('Vinyl')).toHaveLength(0);
    expect(
      repos.catalog.listGenresWithCounts().map((g) => g.name),
    ).not.toContain('Jazz');
    expect(() => repos.catalog.getActiveEnabledTrackById(t3.id)).toThrow();
    expect(
      t3.albumId
        ? repos.catalog.hasActiveEnabledTracksForAlbum(t3.albumId)
        : false,
    ).toBe(false);
    expect(repos.playbackState.getTrackProgress(user.id, t3.id)).toBeNull();
    const filteredQueue = repos.playbackState.getUserPlayQueue(user.id);
    expect(filteredQueue.currentTrackId).toBeNull();
    expect(filteredQueue.queueTrackIds).toEqual([t1.id]);
    expect(repos.stats.getServerMetricsSummary().activeTracksCount).toBe(2);

    // Scrobble backoff bypass for manual flush
    const queued = repos.scrobbling.enqueueScrobble({
      userId: user.id,
      trackId: t1.id,
      listenedAtSec: 1700000000,
      payload: { artist: 'Artist Alpha', track: 'Side A Song' },
    });
    repos.scrobbling.markJobRetryOrFailed(
      queued.id,
      'temporary timeout',
      '2099-01-01T00:00:00.000Z',
    );
    expect(
      repos.scrobbling.listDuePendingJobs(user.id, 10, false),
    ).toHaveLength(0);
    expect(repos.scrobbling.listDuePendingJobs(user.id, 10, true)).toHaveLength(
      1,
    );

    // Hard-deleting a track row + calling pruneOrphanedEntities cleans orphaned genres
    db.prepare('DELETE FROM tracks WHERE id = ?').run(t3.id);
    const pruned = repos.catalog.pruneOrphanedEntities();
    expect(pruned.deletedGenres).toBeGreaterThanOrEqual(1);

    // Partial MBID deduplication: missing MBID merges with existing artist/album instead of duplicating
    const artistWithMbid = repos.catalog.upsertArtist({
      name: 'Partial MBID Band',
      mbid: 'mb-band-1',
    });
    const artistNoMbid = repos.catalog.upsertArtist({
      name: 'Partial MBID Band',
    });
    expect(artistNoMbid.id).toBe(artistWithMbid.id);
    expect(artistNoMbid.mbid).toBe('mb-band-1');

    const artistDistinctMbid = repos.catalog.upsertArtist({
      name: 'Partial MBID Band',
      mbid: 'mb-band-2',
    });
    expect(artistDistinctMbid.id).not.toBe(artistWithMbid.id);

    const albumInitial = repos.catalog.upsertAlbum({
      title: 'Split Tag Album',
      albumArtistId: artistWithMbid.id,
    });
    const albumUpgraded = repos.catalog.upsertAlbum({
      title: 'Split Tag Album',
      albumArtistId: artistWithMbid.id,
      mbid: 'mb-album-1',
    });
    expect(albumUpgraded.id).toBe(albumInitial.id);
    expect(albumUpgraded.mbid).toBe('mb-album-1');
  });

  it('supports 2-phase skeleton ingest, enrichment respecting locked fields, metadata overlay editor, waveform peaks, and batch playlist/M3U helpers', () => {
    const lib = repos.libraries.createLibrary({
      name: 'Two-Phase Lib',
      rootPath: '/mnt/twophase',
    });

    const skeletonResult = repos.catalog.ingestSkeletonTracksBatch([
      {
        libraryId: lib.id,
        filePath: 'Artist X/Album One/01 - Dawn.flac',
        fileSizeBytes: 10_000,
        fileMtimeMs: 1_700_000_000_000,
        fileHashSha256: 'skel_hash_1',
        codec: 'flac',
        container: 'FLAC',
        title: 'Dawn',
        artistName: 'Artist X',
        albumTitle: 'Album One',
        trackNumber: 1,
        discNumber: 1,
        releaseYear: 2020,
      },
      {
        libraryId: lib.id,
        filePath: 'Artist X/Album One/02 - Dusk.flac',
        fileSizeBytes: 12_000,
        fileMtimeMs: 1_700_000_000_001,
        fileHashSha256: 'skel_hash_2',
        codec: 'flac',
        container: 'FLAC',
        title: 'Dusk',
        artistName: 'Artist X',
        albumTitle: 'Album One',
        trackNumber: 2,
        discNumber: 1,
        releaseYear: 2020,
      },
    ]);

    expect(skeletonResult.added).toBe(2);
    expect(skeletonResult.updated).toBe(0);
    expect(skeletonResult.tracks).toHaveLength(2);
    expect(skeletonResult.tracks[0]?.metadataStatus).toBe('discovered');
    expect(skeletonResult.tracks[0]?.durationMs).toBe(0);

    const scanIdx = repos.catalog.listTrackScanIndex(lib.id);
    expect(scanIdx).toHaveLength(2);
    expect(scanIdx[0]?.metadataStatus).toBe('discovered');

    // Tracks in 'discovered' state must NOT be queued for audio analysis before Phase 2 enrichment
    expect(repos.audioFeatures.listTracksNeedingAnalysis()).toHaveLength(0);

    const pendingEnrich = repos.catalog.listTracksNeedingEnrichment(lib.id, 10);
    expect(pendingEnrich).toHaveLength(2);
    expect(repos.catalog.getEnrichmentStats()).toEqual({
      running: false,
      discoveredCount: 2,
      enrichedCount: 0,
      failedCount: 0,
      totalActiveTracks: 2,
      currentTrackId: null,
      currentTrackTitle: null,
    });

    const t1 = skeletonResult.tracks[0];
    const t2 = skeletonResult.tracks[1];
    if (!t1 || !t2) {
      throw new Error('Expected skeleton tracks');
    }

    // Lock track 1's title via manual metadata overlay edit before enrichment
    const trackDetail = repos.catalog.updateTrackMetadata(t1.id, {
      title: 'Dawn (Custom Manual Title)',
      genres: ['Ambient'],
    });
    expect(trackDetail.track.title).toBe('Dawn (Custom Manual Title)');
    expect(trackDetail.track.metadataLockedFields).toContain('title');
    expect(trackDetail.track.metadataLockedFields).toContain('genres');

    // Lock album releaseType and artist bio
    if (t1.albumId) {
      const albumDetail = repos.catalog.updateAlbumMetadata(t1.albumId, {
        releaseType: 'ep',
      });
      expect(albumDetail.album.releaseType).toBe('ep');
      expect(albumDetail.album.metadataLockedFields).toContain('releaseType');
    }
    if (t1.primaryArtistId) {
      const artistUpdated = repos.catalog.updateArtistMetadata(
        t1.primaryArtistId,
        { bio: 'Locked Manual Bio' },
      );
      expect(artistUpdated.bio).toBe('Locked Manual Bio');
      expect(artistUpdated.metadataLockedFields).toContain('bio');
    }

    // Phase 2 enrichment tries to overwrite locked title, genres, releaseType, bio
    const enrichedCount = repos.catalog.applyTrackEnrichmentBatch([
      {
        trackId: t1.id,
        fileHashSha256: 'real_hash_1',
        durationMs: 210_000,
        codec: 'flac',
        container: 'FLAC',
        bitrateKbps: 900,
        sampleRateHz: 48000,
        channels: 2,
        bitsPerSample: 24,
        title: 'Dawn (Tag Title Should Not Overwrite)',
        trackNumber: 1,
        discNumber: 1,
        releaseYear: 2021,
        isCompilation: false,
        releaseType: 'live',
        albumTitle: 'Album One',
        sortAlbumTitle: 'Album One',
        albumArtistName: 'Artist X',
        albumArtistSortName: 'X, Artist',
        albumMbid: null,
        albumReleaseGroupId: null,
        artistCredits: [{ artistName: 'Artist X', role: 'main', position: 0 }],
        albumArtistCredits: [{ artistName: 'Artist X', position: 0 }],
        genres: ['Techno'],
        trackMbid: null,
        mbReleaseTrackId: null,
        replaygainTrackGain: -5.2,
        replaygainTrackPeak: 0.96,
        replaygainAlbumGain: -5.0,
        replaygainAlbumPeak: 0.98,
        coverArtPath: 'covers/t1.jpg',
        albumCoverArtPath: 'covers/album1.jpg',
        artistBio: 'Tag Bio Should Not Overwrite',
        artistImagePath: 'artists/x.jpg',
        rawTags: { isrc: 'DEXX12000001' },
      },
    ]);
    expect(enrichedCount).toBe(1);

    const afterT1 = repos.catalog.getTrackById(t1.id);
    expect(afterT1.metadataStatus).toBe('enriched');
    expect(afterT1.durationMs).toBe(210_000);
    expect(afterT1.title).toBe('Dawn (Custom Manual Title)');
    expect(repos.catalog.getTrackGenres(t1.id).map((g) => g.name)).toEqual([
      'Ambient',
    ]);
    if (afterT1.albumId) {
      expect(repos.catalog.getAlbumById(afterT1.albumId).releaseType).toBe(
        'ep',
      );
      expect(repos.catalog.listAlbums({ releaseType: 'ep' })).toHaveLength(1);
    }
    if (afterT1.primaryArtistId) {
      const ar = repos.catalog.getArtistById(afterT1.primaryArtistId);
      expect(ar.bio).toBe('Locked Manual Bio');
      // imagePath was NOT locked so it gets populated!
      expect(ar.imagePath).toBe('artists/x.jpg');
      expect(repos.catalog.getArtistCoverArtMap([ar.id])[ar.id]).toBe(
        'artists/x.jpg',
      );
      expect(repos.catalog.getArtistCountsMap([ar.id])[ar.id]).toEqual({
        albumCount: 1,
        trackCount: 2,
      });
    }

    // Now track 1 IS enriched -> eligible for audio analysis!
    expect(
      repos.audioFeatures.listTracksNeedingAnalysis().map((t) => t.id),
    ).toEqual([t1.id]);

    // Mark track 2 enrichment failed & update waveform peaks
    repos.catalog.markTrackEnrichmentFailed(t2.id, 'Corrupt header');
    repos.catalog.updateTrackWaveformPeaks(t1.id, [0.1, 0.5, 0.9, 0.3]);
    expect(repos.catalog.getTrackById(t1.id).waveformPeaks).toEqual([
      0.1, 0.5, 0.9, 0.3,
    ]);
    expect(repos.catalog.getEnrichmentStats()).toEqual({
      running: false,
      discoveredCount: 0,
      enrichedCount: 1,
      failedCount: 1,
      totalActiveTracks: 2,
      currentTrackId: null,
      currentTrackTitle: null,
    });

    // FTS5 listActiveTracks query
    expect(
      repos.catalog.listActiveTracks({ q: 'Manual' }).map((t) => t.id),
    ).toEqual([t1.id]);

    // Playlist batch methods & M3U track resolution
    const user = repos.users.createUser({
      username: 'batch_user',
      passwordHash: 'hash',
      roleName: 'user',
    });
    const pl = repos.playlists.createPlaylist({
      ownerUserId: user.id,
      name: 'Batch Playlist',
    });
    const addedEntries = repos.playlists.addTracksBatch(pl.id, [t1.id, t2.id]);
    expect(addedEntries).toHaveLength(2);
    expect(
      repos.playlists.removeEntriesBatch(pl.id, [addedEntries[0]?.id ?? '']),
    ).toBe(1);
    expect(repos.playlists.listEntries(pl.id)).toHaveLength(1);
    expect(repos.playlists.listEntries(pl.id)[0]?.position).toBe(0);

    expect(
      repos.playlists.resolveTrackByM3uLine(
        '/music/Artist X/Album One/01 - Dawn.flac',
      )?.id,
    ).toBe(t1.id);
    expect(repos.playlists.resolveTrackByM3uLine('02 - dusk.flac')?.id).toBe(
      t2.id,
    );
    expect(
      repos.playlists.resolveTrackByM3uLine(
        'Artist X - Dawn (Custom Manual Title)',
      )?.id,
    ).toBe(t1.id);
    expect(
      repos.playlists.resolveTrackByM3uLine('#EXTINF:210,Dawn'),
    ).toBeNull();

    // Batch soft delete
    expect(repos.catalog.softDeleteTracksBatch([t2.id])).toBe(1);
    expect(repos.catalog.getTrackById(t2.id).deletedAt).not.toBeNull();
  });

  it('supports collections CRUD, webhooks secret redaction, public library summaries without rootPath, Jam sync snapshot, and Sonic Journey', () => {
    const admin = repos.users.createUser({
      username: 'parity_admin',
      passwordHash: 'hash_admin',
      roleName: 'admin',
    });
    const guestUser = repos.users.createUser({
      username: 'parity_user',
      passwordHash: 'hash_user',
      roleName: 'user',
    });

    const lib = repos.libraries.createLibrary({
      name: 'Parity Lib',
      rootPath: '/secret/host/path/music',
    });

    const publicSummaries = repos.libraries.listPublicLibrarySummaries();
    expect(publicSummaries).toHaveLength(1);
    expect('rootPath' in (publicSummaries[0] ?? {})).toBe(false);

    const artist1 = repos.catalog.upsertArtist({ name: 'Synth Pioneer' });
    const artist2 = repos.catalog.upsertArtist({ name: 'Acoustic Folk' });
    const album1 = repos.catalog.upsertAlbum({
      title: 'Neon Nights',
      albumArtistId: artist1.id,
      releaseYear: 1984,
    });
    const album2 = repos.catalog.upsertAlbum({
      title: 'Woodland Echoes',
      albumArtistId: artist2.id,
      releaseYear: 1995,
    });
    const tr1 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album1.id,
      primaryArtistId: artist1.id,
      title: 'Laser Highway',
      durationMs: 200_000,
      filePath: 'laser.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'h_laser',
      codec: 'flac',
      container: 'FLAC',
    });
    const tr2 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album2.id,
      primaryArtistId: artist2.id,
      title: 'Pine Breeze',
      durationMs: 220_000,
      filePath: 'pine.flac',
      fileSizeBytes: 1100,
      fileMtimeMs: 2,
      fileHashSha256: 'h_pine',
      codec: 'flac',
      container: 'FLAC',
    });
    const tr3 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album1.id,
      primaryArtistId: artist1.id,
      title: 'Twilight Bridge',
      durationMs: 180_000,
      filePath: 'bridge.flac',
      fileSizeBytes: 1050,
      fileMtimeMs: 3,
      fileHashSha256: 'h_bridge',
      codec: 'flac',
      container: 'FLAC',
    });
    repos.catalog.setTrackGenres(tr1.id, ['Synthwave']);
    repos.catalog.setTrackGenres(tr3.id, ['Synthwave']);
    repos.catalog.setTrackGenres(tr2.id, ['Folk']);

    repos.audioFeatures.upsertFeatures({
      trackId: tr1.id,
      fileHashSha256: 'h_laser',
      energy: 0.85,
      danceability: 0.78,
      valence: 0.72,
      embedding: [1, 0, 0, 0],
    });
    repos.audioFeatures.upsertFeatures({
      trackId: tr3.id,
      fileHashSha256: 'h_bridge',
      energy: 0.55,
      danceability: 0.55,
      valence: 0.5,
      embedding: [0.707, 0.707, 0, 0],
    });
    repos.audioFeatures.upsertFeatures({
      trackId: tr2.id,
      fileHashSha256: 'h_pine',
      energy: 0.25,
      danceability: 0.35,
      valence: 0.3,
      embedding: [0, 1, 0, 0],
    });

    // Collections CRUD
    const col = repos.collections.create({
      ownerUserId: admin.id,
      name: '80s Classics',
      description: 'Curated favorites',
      isPublic: false,
    });
    const item1 = repos.collections.addItem(col.id, admin.id, {
      entityType: 'album',
      entityId: album1.id,
    });
    const item2 = repos.collections.addItem(col.id, admin.id, {
      entityType: 'track',
      entityId: tr2.id,
    });
    repos.collections.reorderItems(col.id, admin.id, [item2.id, item1.id]);

    const detail = repos.collections.getDetailById(col.id, admin.id);
    expect(detail.collection.itemCount).toBe(2);
    expect(detail.items[0]?.item.id).toBe(item2.id);
    expect(detail.items[0]?.track?.id).toBe(tr2.id);
    expect(detail.items[1]?.album?.id).toBe(album1.id);

    expect(() =>
      repos.collections.getDetailById(col.id, guestUser.id),
    ).toThrow();
    repos.collections.update(col.id, admin.id, { isPublic: true });
    expect(repos.collections.listAccessible(guestUser.id)).toHaveLength(1);
    repos.collections.removeItem(col.id, admin.id, item1.id);
    expect(repos.collections.getById(col.id).itemCount).toBe(1);

    // Webhooks CRUD & secret redaction
    const hook = repos.webhooks.create({
      name: 'Discord Hook',
      url: 'https://example.com/hook',
      secret: 'super_secret_hmac_key',
      events: ['track.play', 'scan.completed'],
      createdByUserId: admin.id,
    });
    expect(hook.hasSecret).toBe(true);
    expect('secret' in hook).toBe(false);
    expect(repos.webhooks.getSecretById(hook.id)).toBe('super_secret_hmac_key');
    expect(repos.webhooks.listEnabledForEvent('track.play')).toHaveLength(1);
    repos.webhooks.recordDelivery(hook.id, 200, null);
    expect(repos.webhooks.getById(hook.id).lastStatusCode).toBe(200);
    repos.webhooks.update(hook.id, { secret: null, isEnabled: false });
    expect(repos.webhooks.getById(hook.id).hasSecret).toBe(false);
    expect(repos.webhooks.listEnabledForEvent('track.play')).toHaveLength(0);
    repos.webhooks.delete(hook.id);
    expect(repos.webhooks.listAll()).toHaveLength(0);

    // Discovery batch & Sonic Journey & Radios & Hubs
    const featMap = repos.audioFeatures.getFeaturesByTrackIds([
      tr1.id,
      'missing-track',
    ]);
    expect(featMap[tr1.id]?.energy).toBe(0.85);
    expect(featMap['missing-track']).toBeNull();

    const journey = repos.radio.buildSonicJourney(tr1.id, tr2.id, 3);
    expect(journey.items.map((i) => i.track.id)).toEqual([
      tr1.id,
      tr3.id,
      tr2.id,
    ]);
    expect(repos.radio.buildDecadeRadio(1980, 10).items.length).toBeGreaterThan(
      0,
    );
    expect(repos.radio.buildGenreRadio('Synthwave', 10).items.length).toBe(2);
    expect(
      repos.radio.buildArtistRadio(artist1.id, 10).items.length,
    ).toBeGreaterThan(0);
    expect(
      repos.radio.findSimilarArtists(artist1.id, 5).items[0]?.artist.id,
    ).toBe(artist2.id);

    repos.playHistory.recordPlay({
      userId: admin.id,
      trackId: tr1.id,
      completed: true,
      positionMs: 200_000,
    });
    const hubs = repos.radio.getDiscoveryHubs(admin.id);
    expect(hubs.decades.map((d) => d.decade)).toEqual([1990, 1980]);
    expect(hubs.collections).toHaveLength(1);
    expect(hubs.mostPlayedTracks[0]?.id).toBe(tr1.id);

    expect(repos.stats.countActiveTracks()).toBe(3);

    // Jam sync snapshot & invite code existence check
    const jam = repos.jams.createSession({
      name: 'Sync Party',
      hostUserId: admin.id,
      initialTrackIds: [tr1.id, tr2.id],
      isPlaying: true,
    });
    expect(
      repos.jams.getPartyGuestLibraryIds(jam.inviteCode.toLowerCase()),
    ).toBeNull();
    expect(() => repos.jams.getPartyGuestLibraryIds('INVALID9')).toThrow(
      NotFoundError,
    );
    const snapshot = repos.jams.getSessionSyncSnapshot(jam.id);
    expect(snapshot?.id).toBe(jam.id);
    expect(snapshot?.currentTrackId).toBe(tr1.id);
    expect(snapshot?.currentTrackDurationMs).toBe(200_000);
    expect(snapshot?.isPlaying).toBe(true);
    expect(repos.jams.getSessionSyncSnapshot('non-existent')).toBeNull();
  });

  it('enforces per-user library access permissions (migration 010) across libraries, tracks, albums, artists, codecs, and search', () => {
    const admin = repos.users.createUser({
      username: 'lib_admin',
      passwordHash: 'hash',
      roleName: 'admin',
    });
    const listener = repos.users.createUser({
      username: 'lib_listener',
      passwordHash: 'hash',
      roleName: 'user',
    });

    const libA = repos.libraries.createLibrary({
      name: 'FLAC Vault',
      rootPath: '/music/flac',
      isEnabled: true,
    });
    const libB = repos.libraries.createLibrary({
      name: 'Podcasts & Audio',
      rootPath: '/music/podcasts',
      isEnabled: true,
    });

    const artistA = repos.catalog.upsertArtist({ name: 'Artist A' });
    const artistB = repos.catalog.upsertArtist({ name: 'Artist B' });
    const albumA = repos.catalog.upsertAlbum({
      title: 'Album A',
      albumArtistId: artistA.id,
      releaseYear: 2024,
    });
    const albumB = repos.catalog.upsertAlbum({
      title: 'Album B',
      albumArtistId: artistB.id,
      releaseYear: 2024,
    });

    const trackA = repos.catalog.upsertTrack({
      libraryId: libA.id,
      albumId: albumA.id,
      primaryArtistId: artistA.id,
      title: 'Alpha Signal',
      trackNumber: 1,
      discNumber: 1,
      durationMs: 120_000,
      filePath: 'a.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1000,
      fileHashSha256: 'hash_a',
      codec: 'flac',
      container: 'flac',
    });
    const trackB = repos.catalog.upsertTrack({
      libraryId: libB.id,
      albumId: albumB.id,
      primaryArtistId: artistB.id,
      title: 'Beta Signal',
      trackNumber: 1,
      discNumber: 1,
      durationMs: 120_000,
      filePath: 'b.mp3',
      fileSizeBytes: 500,
      fileMtimeMs: 1000,
      fileHashSha256: 'hash_b',
      codec: 'mp3',
      container: 'mp3',
    });

    // Admins cannot be restricted
    expect(() =>
      repos.users.setLibraryAccess(admin.id, 'restricted', [libA.id]),
    ).toThrow();
    expect(repos.users.getEffectiveAllowedLibraryIds(admin)).toBeNull();
    expect(repos.users.getEffectiveAllowedLibraryIds(listener)).toBeNull();

    // Restrict listener exclusively to libA
    const access = repos.users.setLibraryAccess(listener.id, 'restricted', [
      libA.id,
    ]);
    expect(access.mode).toBe('restricted');
    expect(access.libraryIds).toEqual([libA.id]);

    const updatedListener = repos.users.getUserById(listener.id);
    const allowed = repos.users.getEffectiveAllowedLibraryIds(updatedListener);
    expect(allowed).toEqual([libA.id]);

    expect(
      repos.libraries.listPublicLibrarySummaries(allowed).map((l) => l.id),
    ).toEqual([libA.id]);
    expect(
      repos.catalog
        .listActiveTracks({ allowedLibraryIds: allowed })
        .map((t) => t.id),
    ).toEqual([trackA.id]);
    expect(
      repos.catalog.listAlbums({ allowedLibraryIds: allowed }).map((a) => a.id),
    ).toEqual([albumA.id]);
    expect(
      repos.catalog
        .listArtists({ allowedLibraryIds: allowed })
        .map((a) => a.id),
    ).toEqual([artistA.id]);
    expect(
      repos.catalog.listCodecSummaries(undefined, allowed).map((c) => c.codec),
    ).toEqual(['flac']);
    expect(
      repos.catalog
        .searchTracks('Signal', 20, undefined, allowed)
        .map((t) => t.id),
    ).toEqual([trackA.id]);
    expect(trackB.id).not.toBe(trackA.id);

    // Restrict to empty array -> zero visibility
    repos.users.setLibraryAccess(listener.id, 'restricted', []);
    const emptyAllowed = repos.users.getEffectiveAllowedLibraryIds(
      repos.users.getUserById(listener.id),
    );
    expect(emptyAllowed).toEqual([]);
    expect(
      repos.catalog.listActiveTracks({ allowedLibraryIds: emptyAllowed }),
    ).toHaveLength(0);

    // Switch back to all
    repos.users.setLibraryAccess(listener.id, 'all', []);
    expect(
      repos.users.getEffectiveAllowedLibraryIds(
        repos.users.getUserById(listener.id),
      ),
    ).toBeNull();
  });

  it('filters catalog by verified lossless, audio quality tier, DLNA flags, and DJ remixes with BPM sort (migration 011)', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);

    const admin = repos.users.createUser({
      username: 'dlna_filter_admin',
      passwordHash: 'hash',
      roleName: 'admin',
    });
    const lib = repos.libraries.createLibrary({
      name: 'Master Lib',
      rootPath: '/music',
    });
    const artist = repos.catalog.upsertArtist({ name: 'Studio Artist' });
    const album = repos.catalog.upsertAlbum({
      title: 'Studio Album',
      albumArtistId: artist.id,
    });

    const hiresFlac = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'True Hi-Res Master',
      durationMs: 180_000,
      filePath: 'true-hires.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'h_hires',
      codec: 'flac',
      container: 'FLAC',
      sampleRateHz: 96000,
      bitsPerSample: 24,
      mbid: 'mb-track-1',
    });
    const dsdTrack = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'DSD Master',
      durationMs: 180_000,
      filePath: 'master.dsf',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'h_dsd',
      codec: 'wav',
      container: 'DSF',
      sampleRateHz: 2822400,
      bitsPerSample: 1,
      mbid: 'mb-track-dsd',
    });
    const cdFlac = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'CD Quality Track',
      durationMs: 180_000,
      filePath: 'cd.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'h_cd',
      codec: 'flac',
      container: 'FLAC',
      sampleRateHz: 44100,
      bitsPerSample: 16,
      mbid: null,
    });
    const upsampledFlac = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Fake Lossless Track',
      durationMs: 180_000,
      filePath: 'fake.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'h_fake',
      codec: 'flac',
      container: 'FLAC',
      sampleRateHz: 44100,
      bitsPerSample: 16,
      mbid: 'mb-track-fake',
    });
    const mp3Track = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Portable MP3',
      durationMs: 180_000,
      filePath: 'lossy.mp3',
      fileSizeBytes: 500,
      fileMtimeMs: 1,
      fileHashSha256: 'h_mp3',
      codec: 'mp3',
      container: 'MPEG',
      bitrateKbps: 320,
      sampleRateHz: 44100,
      mbid: 'mb-track-mp3',
    });
    const djSlow = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Club Groove (Extended Mix)',
      durationMs: 240_000,
      filePath: 'dj/groove-extended.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'h_dj1',
      codec: 'flac',
      container: 'FLAC',
      sampleRateHz: 44100,
      bitsPerSample: 16,
      isDjRemix: true,
      setTag: 'Warmup',
    });
    const djFast = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: artist.id,
      title: 'Peak Anthem (VIP Remix)',
      durationMs: 240_000,
      filePath: 'dj/peak-vip.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'h_dj2',
      codec: 'flac',
      container: 'FLAC',
      sampleRateHz: 44100,
      bitsPerSample: 16,
      isDjRemix: true,
      setTag: 'Peak Time',
    });

    repos.audioFeatures.upsertFeatures({
      trackId: upsampledFlac.id,
      fileHashSha256: upsampledFlac.fileHashSha256,
      bpm: 120,
      spectralCutoffHz: 16000,
      isUpsampledSuspect: true,
    });
    repos.audioFeatures.upsertFeatures({
      trackId: djSlow.id,
      fileHashSha256: djSlow.fileHashSha256,
      bpm: 118,
    });
    repos.audioFeatures.upsertFeatures({
      trackId: djFast.id,
      fileHashSha256: djFast.fileHashSha256,
      bpm: 138,
    });

    repos.favorites.star({
      userId: admin.id,
      entityType: 'track',
      targetId: hiresFlac.id,
    });
    repos.ratings.setTrackRating(admin.id, cdFlac.id, 5);

    // Verified Lossless excludes MP3, upsampled suspect, and DJ remixes
    const verifiedIds = repos.catalog
      .listActiveTracks({ losslessVerifiedOnly: true, sortBy: 'alphabetical' })
      .map((t) => t.id);
    expect(verifiedIds).toEqual([cdFlac.id, dsdTrack.id, hiresFlac.id]);

    expect(
      repos.catalog.listActiveTracks({ qualityTier: 'dsd' }).map((t) => t.id),
    ).toEqual([dsdTrack.id]);
    expect(
      repos.catalog.listActiveTracks({ qualityTier: 'hires' }).map((t) => t.id),
    ).toEqual([hiresFlac.id]);
    expect(
      repos.catalog.listActiveTracks({ qualityTier: 'lossy' }).map((t) => t.id),
    ).toEqual([mp3Track.id]);
    expect(
      repos.catalog
        .listActiveTracks({ dlnaFlag: 'upsampled' })
        .map((t) => t.id),
    ).toEqual([upsampledFlac.id]);
    expect(
      repos.catalog
        .listActiveTracks({ dlnaFlag: 'unmatched', sortBy: 'alphabetical' })
        .map((t) => t.id),
    ).toEqual([cdFlac.id, djSlow.id, djFast.id]);
    expect(
      repos.catalog
        .listActiveTracks({ dlnaFlag: 'fav', sortBy: 'alphabetical' })
        .map((t) => t.id),
    ).toEqual([cdFlac.id, hiresFlac.id]);

    expect(
      repos.catalog
        .listActiveTracks({ djRemixOnly: true, sortBy: 'bpm_asc' })
        .map((t) => t.id),
    ).toEqual([djSlow.id, djFast.id]);
    expect(repos.catalog.listDjSetTagsWithCounts()).toEqual([
      { setTag: 'Peak Time', trackCount: 1 },
      { setTag: 'Warmup', trackCount: 1 },
    ]);

    db.close();
  });

  it('requeues missing-cover tracks excluding locked/Unknown Album and falls back to sibling track covers', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Cover Requeue Lib',
      rootPath: '/music/covers',
    });

    const skel = repos.catalog.ingestSkeletonTracksBatch([
      {
        libraryId: lib.id,
        filePath: 'Artist/Album/01.flac',
        fileSizeBytes: 1000,
        fileMtimeMs: 1000,
        fileHashSha256: 'hash-c1',
        codec: 'flac',
        container: 'FLAC',
        title: 'Track 1',
        albumTitle: 'Album',
        artistName: 'Artist',
      },
      {
        libraryId: lib.id,
        filePath: 'Artist/Album/02.flac',
        fileSizeBytes: 1000,
        fileMtimeMs: 1000,
        fileHashSha256: 'hash-c2',
        codec: 'flac',
        container: 'FLAC',
        title: 'Track 2',
        albumTitle: 'Album',
        artistName: 'Artist',
      },
      {
        libraryId: lib.id,
        filePath: 'Artist/Other/03.flac',
        fileSizeBytes: 1000,
        fileMtimeMs: 1000,
        fileHashSha256: 'hash-c3',
        codec: 'flac',
        container: 'FLAC',
        title: 'Track 3',
        albumTitle: 'Other',
        artistName: 'Artist',
      },
    ]);
    const [t1, t2, t3] = skel.tracks;
    if (!t1 || !t2 || !t3) throw new Error('Missing seeded tracks');

    const baseEnrichFields = {
      durationMs: 1000,
      codec: 'flac' as const,
      container: 'FLAC',
      bitrateKbps: 900,
      sampleRateHz: 44100,
      channels: 2,
      bitsPerSample: 16,
      trackNumber: 1,
      discNumber: 1,
      releaseYear: 2022,
      isCompilation: false,
      releaseType: 'album' as const,
      sortAlbumTitle: null,
      albumArtistName: 'Artist',
      albumArtistSortName: null,
      albumMbid: null,
      albumReleaseGroupId: null,
      artistCredits: [
        { artistName: 'Artist', role: 'main' as const, position: 0 },
      ],
      albumArtistCredits: [{ artistName: 'Artist', position: 0 }],
      genres: [],
      trackMbid: null,
      mbReleaseTrackId: null,
      replaygainTrackGain: null,
      replaygainTrackPeak: null,
      replaygainAlbumGain: null,
      replaygainAlbumPeak: null,
      rawTags: {},
    };

    repos.catalog.applyTrackEnrichmentBatch([
      {
        ...baseEnrichFields,
        trackId: t1.id,
        fileHashSha256: 'sha-1',
        title: 'Track 1',
        albumTitle: 'Album',
        coverArtPath: 'shared-cover-orig.jpg',
        albumCoverArtPath: 'shared-cover-orig.jpg',
      },
      {
        ...baseEnrichFields,
        trackId: t2.id,
        fileHashSha256: 'sha-2',
        title: 'Track 2',
        albumTitle: 'Album',
        coverArtPath: null,
        albumCoverArtPath: null,
      },
      {
        ...baseEnrichFields,
        trackId: t3.id,
        fileHashSha256: 'sha-3',
        title: 'Track 3',
        albumTitle: 'Other',
        coverArtPath: null,
        albumCoverArtPath: null,
      },
    ]);

    // Track 2 inherited Track 1's album cover automatically
    const enrichedT2 = repos.catalog.getTrackById(t2.id);
    expect(enrichedT2.coverArtPath).toBe('shared-cover-orig.jpg');
    expect(
      repos.catalog.findFirstTrackCoverForAlbum(enrichedT2.albumId ?? ''),
    ).toBe('shared-cover-orig.jpg');

    // Only Track 3 lacks a cover -> requeueTracksMissingCovers requeues Track 3 only
    expect(
      repos.catalog.requeueTracksMissingCovers({ libraryId: lib.id }),
    ).toBe(1);
    expect(repos.catalog.getTrackById(t3.id).metadataStatus).toBe('discovered');
    expect(repos.catalog.getTrackById(t1.id).metadataStatus).toBe('enriched');

    // Locking coverArtPath prevents re-queuing
    repos.catalog.applyTrackEnrichmentBatch([
      {
        ...baseEnrichFields,
        trackId: t3.id,
        fileHashSha256: 'sha-3',
        title: 'Track 3',
        albumTitle: 'Other',
        coverArtPath: null,
        albumCoverArtPath: null,
      },
    ]);
    db.prepare(
      'UPDATE tracks SET metadata_locked_fields_json = ? WHERE id = ?',
    ).run('["coverArtPath"]', t3.id);
    expect(repos.catalog.requeueTracksMissingCovers()).toBe(0);

    // requeueTracksForLocalMetadata queues ALL active tracks (with or without cover) while keeping titles/durations
    db.prepare(
      'UPDATE tracks SET metadata_status = ?, duration_ms = ? WHERE id = ?',
    ).run('failed', 198000, t3.id);
    db.prepare('UPDATE tracks SET duration_ms = ? WHERE id = ?').run(
      245000,
      t1.id,
    );
    const disabledLib = repos.libraries.createLibrary({
      name: 'Disabled Lib',
      rootPath: '/music-disabled',
      isEnabled: false,
    });
    const disabledIngest = repos.catalog.ingestSkeletonTracksBatch([
      {
        libraryId: disabledLib.id,
        filePath: 'disabled/01.flac',
        fileSizeBytes: 1000,
        fileMtimeMs: 1000,
        fileHashSha256: 'sha-disabled',
        codec: 'flac',
        container: 'FLAC',
        title: 'Disabled Track',
        artistName: 'Disabled Artist',
        albumTitle: 'Disabled Album',
        discNumber: 1,
      },
    ]);
    const disabledTrack = disabledIngest.tracks[0];
    if (!disabledTrack) {
      throw new Error('Expected disabled track');
    }
    db.prepare('UPDATE tracks SET metadata_status = ? WHERE id = ?').run(
      'enriched',
      disabledTrack.id,
    );

    expect(
      repos.catalog.requeueTracksForLocalMetadata({ libraryId: lib.id }),
    ).toBe(3);
    const queuedT1 = repos.catalog.getTrackById(t1.id);
    const queuedT2 = repos.catalog.getTrackById(t2.id);
    const queuedT3 = repos.catalog.getTrackById(t3.id);
    expect(queuedT1.metadataStatus).toBe('discovered');
    expect(queuedT1.title).toBe('Track 1');
    expect(queuedT1.durationMs).toBe(245000);
    expect(queuedT2.metadataStatus).toBe('discovered');
    expect(queuedT3.metadataStatus).toBe('discovered');
    expect(repos.catalog.getTrackById(disabledTrack.id).metadataStatus).toBe(
      'enriched',
    );

    db.close();
  });

  it('manages internet_radio_stations CRUD, filters (favorite, genre, codec, search), and genre summaries', () => {
    const admin = repos.users.createUser({
      username: 'radio_admin',
      passwordHash: 'hash',
      roleName: 'admin',
    });

    const dlf = repos.radioStations.create({
      name: 'Deutschlandfunk Nova',
      streamUrl: 'https://st03.sslstream.dlf.de/dlf/03/high/aac/stream.aac',
      homepageUrl: 'https://www.deutschlandfunknova.de',
      faviconUrl: 'https://www.deutschlandfunknova.de/favicon.png',
      country: 'Germany',
      language: 'German',
      genre: 'Alternativ',
      codec: 'aac',
      bitrateKbps: 192,
      isFavorite: true,
      createdByUserId: admin.id,
    });

    const fip = repos.radioStations.create({
      name: 'FIP Hi-Res',
      streamUrl: 'https://stream.radiofrance.fr/fip/fip_hifi.flac',
      country: 'France',
      language: 'French',
      genre: 'Eclectic',
      codec: 'flac',
      bitrateKbps: 1411,
      isFavorite: false,
      createdByUserId: admin.id,
    });

    const swissJazz = repos.radioStations.create({
      name: 'Radio Swiss Jazz',
      streamUrl: 'https://stream.srg-ssr.ch/m/rsj/mp3_128',
      country: 'Switzerland',
      genre: 'alternativ',
      codec: 'mp3',
      bitrateKbps: 128,
      isFavorite: true,
    });

    expect(repos.radioStations.count()).toBe(3);
    expect(repos.radioStations.count({ favoriteOnly: true })).toBe(2);
    expect(repos.radioStations.count({ codec: 'flac' })).toBe(1);

    const all = repos.radioStations.list();
    // Favorites come first sorted alphabetically, then non-favorites
    expect(all.map((s) => s.id)).toEqual([dlf.id, swissJazz.id, fip.id]);

    expect(repos.radioStations.list({ genre: 'ALTERNATIV' })).toHaveLength(2);
    expect(repos.radioStations.list({ q: 'France' }).map((s) => s.id)).toEqual([
      fip.id,
    ]);
    expect(repos.radioStations.listGenresWithCounts()).toEqual([
      { name: 'Alternativ', stationCount: 2 },
      { name: 'Eclectic', stationCount: 1 },
    ]);

    const updated = repos.radioStations.update(fip.id, {
      isFavorite: true,
      genre: 'Jazz & Eclectic',
      bitrateKbps: 1000,
    });
    expect(updated.isFavorite).toBe(true);
    expect(updated.genre).toBe('Jazz & Eclectic');
    expect(updated.bitrateKbps).toBe(1000);
    expect(repos.radioStations.getById(fip.id).isFavorite).toBe(true);

    expect(repos.radioStations.delete(swissJazz.id)).toBe(true);
    expect(repos.radioStations.count()).toBe(2);
    expect(() => repos.radioStations.getById(swissJazz.id)).toThrow();
  });

  it('supports FTS5 punctuation search, album artist indexing, rename refresh, and soft-deleted enriched track resurrection', () => {
    const lib = repos.libraries.createLibrary({
      name: 'Search Vault',
      rootPath: '/music/search',
    });
    const albumArtist = repos.catalog.upsertArtist({
      name: 'Various Compilations',
    });
    const trackArtist = repos.catalog.upsertArtist({
      name: 'AC/DC',
    });
    const dashedArtist = repos.catalog.upsertArtist({
      name: 'Daft-Punk',
    });

    const album = repos.catalog.upsertAlbum({
      title: 'Collab:Anthology',
      albumArtistId: albumArtist.id,
    });
    repos.catalog.setAlbumArtists(album.id, [
      { artistId: albumArtist.id, position: 0 },
    ]);

    const t1 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: trackArtist.id,
      title: 'Back In Black foo:bar',
      durationMs: 240_000,
      filePath: 'acdc/back.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'hash_fts_1',
      codec: 'flac',
      container: 'FLAC',
    });
    const t2 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      albumId: album.id,
      primaryArtistId: dashedArtist.id,
      title: 'Harder Better',
      durationMs: 200_000,
      filePath: 'daft/harder.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'hash_fts_2',
      codec: 'flac',
      container: 'FLAC',
    });

    expect(repos.catalog.searchTracks('AC/DC').map((t) => t.id)).toEqual([
      t1.id,
    ]);
    expect(repos.catalog.searchTracks('Daft-Punk').map((t) => t.id)).toEqual([
      t2.id,
    ]);
    expect(repos.catalog.searchTracks('foo:bar').map((t) => t.id)).toEqual([
      t1.id,
    ]);
    expect(
      repos.catalog.searchTracks('Various Compilations').map((t) => t.id),
    ).toContain(t1.id);

    repos.catalog.updateArtistMetadata(albumArtist.id, {
      name: 'Curated Legends',
    });
    expect(
      repos.catalog.searchTracks('Curated Legends').map((t) => t.id),
    ).toContain(t1.id);

    const ingested = repos.catalog.ingestSkeletonTracksBatch([
      {
        libraryId: lib.id,
        filePath: 'resurrect/song.flac',
        fileSizeBytes: 1500,
        fileMtimeMs: 1,
        fileHashSha256: 'pending:resurrect',
        codec: 'flac',
        container: 'FLAC',
        title: 'Resurrected Song',
        artistName: 'Phoenix',
        albumTitle: 'Comeback',
      },
    ]);
    const resurrected = ingested.tracks[0];
    expect(resurrected).toBeDefined();
    if (!resurrected) {
      return;
    }

    db.prepare(
      "UPDATE tracks SET metadata_status = 'enriched' WHERE id = ?",
    ).run(resurrected.id);
    repos.catalog.softDeleteTrack(resurrected.id);
    expect(repos.catalog.searchTracks('Resurrected Song')).toHaveLength(0);

    repos.catalog.ingestSkeletonTracksBatch([
      {
        libraryId: lib.id,
        filePath: 'resurrect/song.flac',
        fileSizeBytes: 1500,
        fileMtimeMs: 2,
        fileHashSha256: 'pending:resurrect2',
        codec: 'flac',
        container: 'FLAC',
        title: 'Resurrected Song',
        artistName: 'Phoenix',
        albumTitle: 'Comeback',
      },
    ]);

    expect(
      repos.catalog.searchTracks('Resurrected Song').map((t) => t.id),
    ).toEqual([resurrected.id]);
  });

  it('sorts artists via CTEs for recent and most_played without double-counting multi-role track credits', () => {
    const lib = repos.libraries.createLibrary({
      name: 'Sort Library',
      rootPath: '/music/sort',
    });
    const user = repos.users.createUser({
      username: 'sort_listener',
      passwordHash: 'hash',
      roleName: 'user',
    });
    const a1 = repos.catalog.upsertArtist({ name: 'Alpha Consistent' });
    const a2 = repos.catalog.upsertArtist({ name: 'Beta MultiRole' });

    const tr1 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      primaryArtistId: a1.id,
      title: 'Two Distinct Plays',
      durationMs: 180_000,
      filePath: 'a1/one.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'sort_hash_1',
      codec: 'flac',
      container: 'FLAC',
    });
    const tr2 = repos.catalog.upsertTrack({
      libraryId: lib.id,
      primaryArtistId: a2.id,
      title: 'Single MultiRole Play',
      durationMs: 180_000,
      filePath: 'a2/two.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'sort_hash_2',
      codec: 'flac',
      container: 'FLAC',
    });
    repos.catalog.setTrackArtists(tr2.id, [
      { artistId: a2.id, role: 'main', position: 0 },
      { artistId: a2.id, role: 'remixer', position: 1 },
    ]);

    db.prepare('UPDATE tracks SET created_at = ? WHERE id = ?').run(
      '2099-01-02T00:00:00.000Z',
      tr2.id,
    );

    repos.playHistory.recordPlay({ userId: user.id, trackId: tr1.id });
    repos.playHistory.recordPlay({ userId: user.id, trackId: tr1.id });
    repos.playHistory.recordPlay({ userId: user.id, trackId: tr2.id });

    expect(
      repos.catalog.listArtists({ sortBy: 'recent' }).map((a) => a.id),
    ).toEqual([a2.id, a1.id]);
    expect(
      repos.catalog.listArtists({ sortBy: 'most_played' }).map((a) => a.id),
    ).toEqual([a1.id, a2.id]);
  });

  it('scopes getDiscoveryHubs directly in SQL using allowedLibraryIds', () => {
    const user = repos.users.createUser({
      username: 'hub_user',
      passwordHash: 'hash',
      roleName: 'user',
    });
    const lib1 = repos.libraries.createLibrary({
      name: 'Allowed Hub Lib',
      rootPath: '/music/hub1',
    });
    const lib2 = repos.libraries.createLibrary({
      name: 'Restricted Hub Lib',
      rootPath: '/music/hub2',
    });

    const a1 = repos.catalog.upsertArtist({ name: 'Allowed Artist' });
    const a2 = repos.catalog.upsertArtist({ name: 'Restricted Artist' });
    const al1 = repos.catalog.upsertAlbum({
      title: 'Allowed Album',
      albumArtistId: a1.id,
      releaseYear: 2021,
    });
    const al2 = repos.catalog.upsertAlbum({
      title: 'Restricted Album',
      albumArtistId: a2.id,
      releaseYear: 1995,
    });

    const tr1 = repos.catalog.upsertTrack({
      libraryId: lib1.id,
      albumId: al1.id,
      primaryArtistId: a1.id,
      title: 'Allowed Hit',
      durationMs: 200_000,
      filePath: 'hub1/allowed.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'hub_hash_1',
      codec: 'flac',
      container: 'FLAC',
    });
    const tr2 = repos.catalog.upsertTrack({
      libraryId: lib2.id,
      albumId: al2.id,
      primaryArtistId: a2.id,
      title: 'Restricted Hit',
      durationMs: 200_000,
      filePath: 'hub2/restricted.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'hub_hash_2',
      codec: 'flac',
      container: 'FLAC',
    });

    repos.playHistory.recordPlay({ userId: user.id, trackId: tr1.id });
    repos.playHistory.recordPlay({ userId: user.id, trackId: tr2.id });

    const scopedHubs = repos.radio.getDiscoveryHubs(user.id, undefined, [
      lib1.id,
    ]);
    expect(scopedHubs.recentlyAddedAlbums.map((al) => al.id)).toEqual([al1.id]);
    expect(scopedHubs.mostPlayedTracks.map((tr) => tr.id)).toEqual([tr1.id]);
    expect(scopedHubs.decades.map((d) => d.decade)).toEqual([2020]);

    const emptyHubs = repos.radio.getDiscoveryHubs(user.id, undefined, []);
    expect(emptyHubs.recentlyAddedAlbums).toHaveLength(0);
    expect(emptyHubs.mostPlayedTracks).toHaveLength(0);
    expect(emptyHubs.forgottenGems).toHaveLength(0);
    expect(emptyHubs.decades).toHaveLength(0);
    expect(emptyHubs.genres).toHaveLength(0);
  });
});
