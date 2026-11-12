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
});
