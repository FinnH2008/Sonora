import {
  type Album,
  type AlbumArtistCredit,
  type Artist,
  DatabaseError,
  type Favorite,
  type FavoriteEntityType,
  type Genre,
  normalizeCatalogKey,
  NotFoundError,
  type PlayHistoryEntry,
  type Playlist,
  type PlaylistTrackEntry,
  type Track,
  type TrackArtistCredit,
  type TrackArtistRole,
  ValidationError,
} from '@sonora/core';
import type { SqliteDatabase } from '../index.js';
import {
  nowIso,
  generateId,
  type ArtistRow,
  type AlbumRow,
  type TrackRow,
  type PlaylistRow,
  type PlaylistTrackRow,
  type FavoriteRow,
  type PlayHistoryRow,
  mapArtistRow,
  mapAlbumRow,
  mapTrackRow,
  mapPlaylistRow,
  mapPlaylistTrackRow,
  mapFavoriteRow,
  mapPlayHistoryRow,
  type UpsertArtistInput,
  type UpsertAlbumInput,
  type UpsertTrackInput,
  type TrackArtistCreditInput,
  type AlbumArtistCreditInput,
  type CreatePlaylistInput,
  type StarEntityInput,
  type RecordPlayInput,
} from './shared.js';

export function createCatalogAndPlaylistRepositories(db: SqliteDatabase) {
  function syncTrackFts(trackId: string): void {
    db.prepare('DELETE FROM tracks_fts WHERE track_id = ?').run(trackId);

    const trackRow = db
      .prepare<
        [string],
        {
          id: string;
          title: string;
          album_id: string | null;
          deleted_at: string | null;
        }
      >('SELECT id, title, album_id, deleted_at FROM tracks WHERE id = ?')
      .get(trackId);

    if (!trackRow || trackRow.deleted_at !== null) {
      return;
    }

    const albumRow = trackRow.album_id
      ? db
          .prepare<[string], { title: string }>(
            'SELECT title FROM albums WHERE id = ?',
          )
          .get(trackRow.album_id)
      : undefined;

    const artistRows = db
      .prepare<[string], { name: string }>(
        `SELECT a.name
         FROM track_artists ta
         JOIN artists a ON a.id = ta.artist_id
         WHERE ta.track_id = ?
         ORDER BY ta.position ASC`,
      )
      .all(trackId);

    const genreRows = db
      .prepare<[string], { name: string }>(
        `SELECT g.name
         FROM track_genres tg
         JOIN genres g ON g.id = tg.genre_id
         WHERE tg.track_id = ?
         ORDER BY g.name ASC`,
      )
      .all(trackId);

    db.prepare(
      `INSERT INTO tracks_fts (track_id, title, artist_names, album_title, genre_names)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(
      trackId,
      trackRow.title,
      artistRows.map((r) => r.name).join(' '),
      albumRow?.title ?? '',
      genreRows.map((r) => r.name).join(' '),
    );
  }

  function upsertTrackInternal(
    input: UpsertTrackInput,
    shouldSyncFts: boolean,
  ): Track {
    const existing = db
      .prepare<[string, string], TrackRow>(
        'SELECT * FROM tracks WHERE library_id = ? AND file_path = ?',
      )
      .get(input.libraryId, input.filePath);

    const now = nowIso();
    const rawTagsJson = JSON.stringify(input.rawTags ?? {});

    if (existing) {
      db.prepare(
        `UPDATE tracks
         SET album_id = ?,
             primary_artist_id = ?,
             title = ?,
             track_number = ?,
             disc_number = ?,
             duration_ms = ?,
             file_size_bytes = ?,
             file_mtime_ms = ?,
             file_hash_sha256 = ?,
             codec = ?,
             container = ?,
             bitrate_kbps = ?,
             sample_rate_hz = ?,
             channels = ?,
             bits_per_sample = ?,
             mbid = ?,
             mb_release_track_id = ?,
             replaygain_track_gain = ?,
             replaygain_track_peak = ?,
             replaygain_album_gain = ?,
             replaygain_album_peak = ?,
             raw_tags_json = ?,
             cover_art_path = ?,
             deleted_at = NULL,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        input.albumId ?? null,
        input.primaryArtistId ?? null,
        input.title.trim(),
        input.trackNumber ?? null,
        input.discNumber ?? 1,
        input.durationMs,
        input.fileSizeBytes,
        input.fileMtimeMs,
        input.fileHashSha256,
        input.codec,
        input.container,
        input.bitrateKbps ?? null,
        input.sampleRateHz ?? null,
        input.channels ?? null,
        input.bitsPerSample ?? null,
        input.mbid ?? null,
        input.mbReleaseTrackId ?? null,
        input.replaygainTrackGain ?? null,
        input.replaygainTrackPeak ?? null,
        input.replaygainAlbumGain ?? null,
        input.replaygainAlbumPeak ?? null,
        rawTagsJson,
        input.coverArtPath ?? null,
        now,
        existing.id,
      );
      if (existing.file_hash_sha256 !== input.fileHashSha256) {
        db.prepare('DELETE FROM track_lyrics_cache WHERE track_id = ?').run(
          existing.id,
        );
      }
      if (shouldSyncFts) {
        syncTrackFts(existing.id);
      }
      return catalog.getTrackById(existing.id);
    }

    const id = input.id ?? generateId();
    db.prepare(
      `INSERT INTO tracks (
         id, library_id, album_id, primary_artist_id, title, track_number, disc_number,
         duration_ms, file_path, file_size_bytes, file_mtime_ms, file_hash_sha256,
         codec, container, bitrate_kbps, sample_rate_hz, channels, bits_per_sample,
         mbid, mb_release_track_id, replaygain_track_gain, replaygain_track_peak,
         replaygain_album_gain, replaygain_album_peak, raw_tags_json, cover_art_path,
         deleted_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    ).run(
      id,
      input.libraryId,
      input.albumId ?? null,
      input.primaryArtistId ?? null,
      input.title.trim(),
      input.trackNumber ?? null,
      input.discNumber ?? 1,
      input.durationMs,
      input.filePath,
      input.fileSizeBytes,
      input.fileMtimeMs,
      input.fileHashSha256,
      input.codec,
      input.container,
      input.bitrateKbps ?? null,
      input.sampleRateHz ?? null,
      input.channels ?? null,
      input.bitsPerSample ?? null,
      input.mbid ?? null,
      input.mbReleaseTrackId ?? null,
      input.replaygainTrackGain ?? null,
      input.replaygainTrackPeak ?? null,
      input.replaygainAlbumGain ?? null,
      input.replaygainAlbumPeak ?? null,
      rawTagsJson,
      input.coverArtPath ?? null,
      now,
      now,
    );
    if (shouldSyncFts) {
      syncTrackFts(id);
    }
    return catalog.getTrackById(id);
  }

  function setTrackArtistsInternal(
    trackId: string,
    credits: TrackArtistCreditInput[],
    shouldSyncFts: boolean,
  ): void {
    db.prepare('DELETE FROM track_artists WHERE track_id = ?').run(trackId);
    const insertStmt = db.prepare(
      'INSERT INTO track_artists (track_id, artist_id, role, position) VALUES (?, ?, ?, ?)',
    );
    for (const credit of credits) {
      insertStmt.run(
        trackId,
        credit.artistId,
        credit.role ?? 'main',
        credit.position,
      );
    }
    if (shouldSyncFts) {
      syncTrackFts(trackId);
    }
  }

  function setTrackGenresInternal(
    trackId: string,
    genreNames: string[],
    shouldSyncFts: boolean,
  ): Genre[] {
    db.prepare('DELETE FROM track_genres WHERE track_id = ?').run(trackId);
    const selectGenreStmt = db.prepare<[string], { id: string; name: string }>(
      'SELECT id, name FROM genres WHERE name = ?',
    );
    const insertGenreStmt = db.prepare(
      'INSERT INTO genres (id, name) VALUES (?, ?)',
    );
    const linkStmt = db.prepare(
      'INSERT OR IGNORE INTO track_genres (track_id, genre_id) VALUES (?, ?)',
    );

    const assigned: Genre[] = [];
    for (const rawName of genreNames) {
      const cleanName = rawName.trim();
      if (!cleanName) continue;
      let genre = selectGenreStmt.get(cleanName);
      if (!genre) {
        const newId = generateId();
        insertGenreStmt.run(newId, cleanName);
        genre = { id: newId, name: cleanName };
      }
      linkStmt.run(trackId, genre.id);
      assigned.push(genre);
    }
    if (shouldSyncFts) {
      syncTrackFts(trackId);
    }
    return assigned;
  }

  const catalog = {
    upsertArtist(input: UpsertArtistInput): Artist {
      const normalized = normalizeCatalogKey(input.name);
      const mbid = input.mbid ?? null;

      const existing = db
        .prepare<[string, string], ArtistRow>(
          `SELECT * FROM artists
           WHERE normalized_name = ? AND COALESCE(mbid, '') = COALESCE(?, '')`,
        )
        .get(normalized, mbid ?? '');

      const now = nowIso();
      if (existing) {
        db.prepare(
          `UPDATE artists
           SET name = ?, sort_name = COALESCE(?, sort_name), updated_at = ?
           WHERE id = ?`,
        ).run(input.name.trim(), input.sortName ?? null, now, existing.id);
        return this.getArtistById(existing.id);
      }

      const id = input.id ?? generateId();
      db.prepare(
        `INSERT INTO artists (id, name, normalized_name, sort_name, mbid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.name.trim(),
        normalized,
        input.sortName ?? null,
        mbid,
        now,
        now,
      );
      return this.getArtistById(id);
    },

    getArtistById(id: string): Artist {
      const row = db
        .prepare<[string], ArtistRow>('SELECT * FROM artists WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`Artist ${id} not found`);
      }
      return mapArtistRow(row);
    },

    listArtists(): Artist[] {
      const rows = db
        .prepare<[], ArtistRow>(
          'SELECT * FROM artists ORDER BY COALESCE(sort_name, normalized_name) ASC',
        )
        .all();
      return rows.map(mapArtistRow);
    },

    upsertAlbum(input: UpsertAlbumInput): Album {
      const normalized = normalizeCatalogKey(input.title);
      const albumArtistId = input.albumArtistId ?? null;
      const mbid = input.mbid ?? null;

      const existing = db
        .prepare<[string, string, string], AlbumRow>(
          `SELECT * FROM albums
           WHERE normalized_title = ?
             AND COALESCE(album_artist_id, '') = COALESCE(?, '')
             AND COALESCE(mbid, '') = COALESCE(?, '')`,
        )
        .get(normalized, albumArtistId ?? '', mbid ?? '');

      const now = nowIso();
      if (existing) {
        db.prepare(
          `UPDATE albums
           SET title = ?,
               sort_title = COALESCE(?, sort_title),
               release_year = COALESCE(?, release_year),
               is_compilation = ?,
               mb_release_group_id = COALESCE(?, mb_release_group_id),
               cover_art_path = COALESCE(?, cover_art_path),
               replaygain_album_gain = COALESCE(?, replaygain_album_gain),
               replaygain_album_peak = COALESCE(?, replaygain_album_peak),
               updated_at = ?
           WHERE id = ?`,
        ).run(
          input.title.trim(),
          input.sortTitle ?? null,
          input.releaseYear ?? null,
          input.isCompilation ? 1 : 0,
          input.mbReleaseGroupId ?? null,
          input.coverArtPath ?? null,
          input.replaygainAlbumGain ?? null,
          input.replaygainAlbumPeak ?? null,
          now,
          existing.id,
        );
        return this.getAlbumById(existing.id);
      }

      const id = input.id ?? generateId();
      db.prepare(
        `INSERT INTO albums (
           id, title, normalized_title, sort_title, album_artist_id, release_year,
           is_compilation, mbid, mb_release_group_id, cover_art_path,
           replaygain_album_gain, replaygain_album_peak, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.title.trim(),
        normalized,
        input.sortTitle ?? null,
        albumArtistId,
        input.releaseYear ?? null,
        input.isCompilation ? 1 : 0,
        mbid,
        input.mbReleaseGroupId ?? null,
        input.coverArtPath ?? null,
        input.replaygainAlbumGain ?? null,
        input.replaygainAlbumPeak ?? null,
        now,
        now,
      );
      return this.getAlbumById(id);
    },

    setAlbumArtists(albumId: string, credits: AlbumArtistCreditInput[]): void {
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM album_artists WHERE album_id = ?').run(albumId);
        const insertStmt = db.prepare(
          'INSERT INTO album_artists (album_id, artist_id, position) VALUES (?, ?, ?)',
        );
        for (const credit of credits) {
          insertStmt.run(albumId, credit.artistId, credit.position);
        }
      });
      tx();
    },

    getAlbumArtists(albumId: string): AlbumArtistCredit[] {
      const rows = db
        .prepare<
          [string],
          { artist_id: string; name: string; position: number }
        >(
          `SELECT aa.artist_id, a.name, aa.position
           FROM album_artists aa
           JOIN artists a ON a.id = aa.artist_id
           WHERE aa.album_id = ?
           ORDER BY aa.position ASC`,
        )
        .all(albumId);
      return rows.map((r) => ({
        artistId: r.artist_id,
        artistName: r.name,
        position: r.position,
      }));
    },

    getAlbumById(id: string): Album {
      const row = db
        .prepare<[string], AlbumRow>('SELECT * FROM albums WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`Album ${id} not found`);
      }
      return mapAlbumRow(row);
    },

    listAlbums(): Album[] {
      const rows = db
        .prepare<[], AlbumRow>(
          'SELECT * FROM albums ORDER BY COALESCE(sort_title, normalized_title) ASC',
        )
        .all();
      return rows.map(mapAlbumRow);
    },

    upsertTrack(input: UpsertTrackInput): Track {
      return upsertTrackInternal(input, true);
    },

    setTrackArtists(trackId: string, credits: TrackArtistCreditInput[]): void {
      const tx = db.transaction(() => {
        setTrackArtistsInternal(trackId, credits, true);
      });
      tx();
    },

    getTrackArtists(trackId: string): TrackArtistCredit[] {
      const rows = db
        .prepare<
          [string],
          {
            artist_id: string;
            name: string;
            role: TrackArtistRole;
            position: number;
          }
        >(
          `SELECT ta.artist_id, a.name, ta.role, ta.position
           FROM track_artists ta
           JOIN artists a ON a.id = ta.artist_id
           WHERE ta.track_id = ?
           ORDER BY ta.position ASC`,
        )
        .all(trackId);
      return rows.map((r) => ({
        artistId: r.artist_id,
        artistName: r.name,
        role: r.role,
        position: r.position,
      }));
    },

    setTrackGenres(trackId: string, genreNames: string[]): Genre[] {
      const tx = db.transaction(() =>
        setTrackGenresInternal(trackId, genreNames, true),
      );
      return tx();
    },

    ingestScannedTrack(input: {
      mainArtists: UpsertArtistInput[];
      albumArtist: UpsertArtistInput | null;
      album: Omit<UpsertAlbumInput, 'albumArtistId'>;
      track: Omit<UpsertTrackInput, 'albumId' | 'primaryArtistId'>;
      composers?: UpsertArtistInput[];
      genres?: string[];
    }): Track {
      const tx = db.transaction(() => {
        const upsertedMainArtists = input.mainArtists.map((a) =>
          this.upsertArtist(a),
        );
        const primaryArtist = upsertedMainArtists[0];
        let albumArtistRecord: Artist | null = null;
        if (input.albumArtist) {
          albumArtistRecord =
            primaryArtist && input.albumArtist.name === primaryArtist.name
              ? primaryArtist
              : this.upsertArtist(input.albumArtist);
        }

        const album = this.upsertAlbum({
          ...input.album,
          albumArtistId: albumArtistRecord?.id ?? null,
        });
        if (albumArtistRecord) {
          this.setAlbumArtists(album.id, [
            { artistId: albumArtistRecord.id, position: 0 },
          ]);
        }

        const upsertedTrack = upsertTrackInternal(
          {
            ...input.track,
            albumId: album.id,
            primaryArtistId: primaryArtist?.id ?? null,
          },
          false,
        );

        const credits: TrackArtistCreditInput[] = upsertedMainArtists.map(
          (artist, index) => ({
            artistId: artist.id,
            role: index === 0 ? 'main' : 'featured',
            position: index,
          }),
        );

        for (const composerInput of input.composers ?? []) {
          const compArtist = this.upsertArtist(composerInput);
          credits.push({
            artistId: compArtist.id,
            role: 'composer',
            position: credits.length,
          });
        }

        setTrackArtistsInternal(upsertedTrack.id, credits, false);
        if (input.genres && input.genres.length > 0) {
          setTrackGenresInternal(upsertedTrack.id, input.genres, false);
        } else {
          setTrackGenresInternal(upsertedTrack.id, [], false);
        }

        syncTrackFts(upsertedTrack.id);
        return this.getTrackById(upsertedTrack.id);
      });
      return tx();
    },

    getTrackGenres(trackId: string): Genre[] {
      return db
        .prepare<[string], Genre>(
          `SELECT g.id, g.name
           FROM track_genres tg
           JOIN genres g ON g.id = tg.genre_id
           WHERE tg.track_id = ?
           ORDER BY g.name ASC`,
        )
        .all(trackId);
    },

    getTrackById(id: string): Track {
      const row = db
        .prepare<[string], TrackRow>('SELECT * FROM tracks WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`Track ${id} not found`);
      }
      return mapTrackRow(row);
    },

    findTrackByLibraryAndPath(
      libraryId: string,
      filePath: string,
    ): Track | null {
      const row = db
        .prepare<[string, string], TrackRow>(
          'SELECT * FROM tracks WHERE library_id = ? AND file_path = ?',
        )
        .get(libraryId, filePath);
      return row ? mapTrackRow(row) : null;
    },

    findTrackByHashAndSize(
      libraryId: string,
      fileSizeBytes: number,
      fileHashSha256: string,
    ): Track | null {
      const row = db
        .prepare<[string, number, string], TrackRow>(
          `SELECT * FROM tracks
           WHERE library_id = ?
             AND file_size_bytes = ?
             AND file_hash_sha256 = ?
           ORDER BY deleted_at DESC
           LIMIT 1`,
        )
        .get(libraryId, fileSizeBytes, fileHashSha256);
      return row ? mapTrackRow(row) : null;
    },

    moveTrackPath(
      trackId: string,
      newFilePath: string,
      newMtimeMs: number,
    ): Track {
      const now = nowIso();
      db.prepare(
        `UPDATE tracks
         SET file_path = ?,
             file_mtime_ms = ?,
             deleted_at = NULL,
             updated_at = ?
         WHERE id = ?`,
      ).run(newFilePath, newMtimeMs, now, trackId);
      db.prepare('DELETE FROM track_lyrics_cache WHERE track_id = ?').run(
        trackId,
      );
      syncTrackFts(trackId);
      return this.getTrackById(trackId);
    },

    softDeleteTrack(trackId: string, deletedAt = nowIso()): Track {
      db.prepare(
        'UPDATE tracks SET deleted_at = ?, updated_at = ? WHERE id = ?',
      ).run(deletedAt, deletedAt, trackId);
      syncTrackFts(trackId);
      return this.getTrackById(trackId);
    },

    restoreTrack(trackId: string): Track {
      const now = nowIso();
      db.prepare(
        'UPDATE tracks SET deleted_at = NULL, updated_at = ? WHERE id = ?',
      ).run(now, trackId);
      syncTrackFts(trackId);
      return this.getTrackById(trackId);
    },

    listActiveTracks(): Track[] {
      const rows = db
        .prepare<[], TrackRow>(
          `SELECT * FROM tracks
           WHERE deleted_at IS NULL
           ORDER BY album_id ASC, disc_number ASC, track_number ASC, title ASC`,
        )
        .all();
      return rows.map(mapTrackRow);
    },

    listTracksForLibrary(libraryId: string, includeDeleted = false): Track[] {
      const sql = includeDeleted
        ? 'SELECT * FROM tracks WHERE library_id = ? ORDER BY file_path ASC'
        : 'SELECT * FROM tracks WHERE library_id = ? AND deleted_at IS NULL ORDER BY file_path ASC';
      const rows = db.prepare<[string], TrackRow>(sql).all(libraryId);
      return rows.map(mapTrackRow);
    },

    searchTracks(query: string, limit = 50): Track[] {
      const sanitized = query.replace(/["'*]/g, ' ').trim();
      if (!sanitized) {
        return [];
      }
      const ftsQuery = sanitized
        .split(/\s+/)
        .map((token) => `"${token}"*`)
        .join(' AND ');

      const rows = db
        .prepare<[string, number], TrackRow>(
          `SELECT t.*
           FROM tracks_fts fts
           JOIN tracks t ON t.id = fts.track_id
           WHERE tracks_fts MATCH ?
             AND t.deleted_at IS NULL
           ORDER BY rank
           LIMIT ?`,
        )
        .all(ftsQuery, limit);
      return rows.map(mapTrackRow);
    },

    searchArtists(query: string, limit = 25): Artist[] {
      const normalized = normalizeCatalogKey(query);
      if (!normalized) return [];
      const rows = db
        .prepare<[string, number], ArtistRow>(
          `SELECT * FROM artists
           WHERE normalized_name LIKE ?
           ORDER BY COALESCE(sort_name, normalized_name) ASC, id ASC
           LIMIT ?`,
        )
        .all(`%${normalized}%`, limit);
      return rows.map(mapArtistRow);
    },

    searchAlbums(query: string, limit = 25): Album[] {
      const normalized = normalizeCatalogKey(query);
      if (!normalized) return [];
      const rows = db
        .prepare<[string, number], AlbumRow>(
          `SELECT * FROM albums
           WHERE normalized_title LIKE ?
           ORDER BY COALESCE(sort_title, normalized_title) ASC, id ASC
           LIMIT ?`,
        )
        .all(`%${normalized}%`, limit);
      return rows.map(mapAlbumRow);
    },

    listGenresWithCounts(): Array<{
      id: string;
      name: string;
      trackCount: number;
    }> {
      return db
        .prepare<[], { id: string; name: string; trackCount: number }>(
          `SELECT g.id, g.name, COUNT(t.id) AS trackCount
           FROM genres g
           LEFT JOIN track_genres tg ON tg.genre_id = g.id
           LEFT JOIN tracks t ON t.id = tg.track_id AND t.deleted_at IS NULL
           GROUP BY g.id, g.name
           ORDER BY g.name ASC`,
        )
        .all();
    },

    listAlbumsForArtist(artistId: string): Album[] {
      const rows = db
        .prepare<[string, string, string], AlbumRow>(
          `SELECT DISTINCT al.*
           FROM albums al
           LEFT JOIN album_artists aa ON aa.album_id = al.id
           LEFT JOIN tracks t ON t.album_id = al.id AND t.deleted_at IS NULL
           WHERE al.album_artist_id = ?
              OR aa.artist_id = ?
              OR t.primary_artist_id = ?
           ORDER BY COALESCE(al.release_year, 0) DESC, COALESCE(al.sort_title, al.normalized_title) ASC`,
        )
        .all(artistId, artistId, artistId);
      return rows.map(mapAlbumRow);
    },

    listTracksForAlbum(albumId: string): Track[] {
      const rows = db
        .prepare<[string], TrackRow>(
          `SELECT * FROM tracks
           WHERE album_id = ? AND deleted_at IS NULL
           ORDER BY disc_number ASC, COALESCE(track_number, 999999) ASC, title ASC`,
        )
        .all(albumId);
      return rows.map(mapTrackRow);
    },

    listTracksForArtist(artistId: string): Track[] {
      const rows = db
        .prepare<[string, string], TrackRow>(
          `SELECT DISTINCT t.*
           FROM tracks t
           LEFT JOIN track_artists ta ON ta.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND (t.primary_artist_id = ? OR ta.artist_id = ?)
           ORDER BY t.album_id ASC, t.disc_number ASC, COALESCE(t.track_number, 999999) ASC, t.title ASC`,
        )
        .all(artistId, artistId);
      return rows.map(mapTrackRow);
    },
  };

  const playlists = {
    createPlaylist(input: CreatePlaylistInput): Playlist {
      const id = input.id ?? generateId();
      const now = nowIso();
      db.prepare(
        `INSERT INTO playlists (id, owner_user_id, name, description, is_public, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.ownerUserId,
        input.name.trim(),
        input.description ?? null,
        input.isPublic ? 1 : 0,
        now,
        now,
      );
      return this.getPlaylistById(id);
    },

    getPlaylistById(id: string): Playlist {
      const row = db
        .prepare<[string], PlaylistRow>('SELECT * FROM playlists WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`Playlist ${id} not found`);
      }
      return mapPlaylistRow(row);
    },

    listAccessibleForUser(userId: string): Playlist[] {
      const rows = db
        .prepare<[string], PlaylistRow>(
          `SELECT * FROM playlists
           WHERE owner_user_id = ? OR is_public = 1
           ORDER BY created_at DESC`,
        )
        .all(userId);
      return rows.map(mapPlaylistRow);
    },

    updatePlaylist(
      playlistId: string,
      input: {
        name?: string | undefined;
        description?: string | null | undefined;
        isPublic?: boolean | undefined;
      },
    ): Playlist {
      const current = this.getPlaylistById(playlistId);
      const nextName =
        input.name !== undefined ? input.name.trim() : current.name;
      const nextDesc =
        input.description !== undefined
          ? input.description
          : current.description;
      const nextPublic =
        input.isPublic !== undefined ? input.isPublic : current.isPublic;
      const now = nowIso();

      db.prepare(
        `UPDATE playlists
         SET name = ?,
             description = ?,
             is_public = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(nextName, nextDesc, nextPublic ? 1 : 0, now, playlistId);

      return this.getPlaylistById(playlistId);
    },

    deletePlaylist(playlistId: string): void {
      const res = db
        .prepare('DELETE FROM playlists WHERE id = ?')
        .run(playlistId);
      if (res.changes === 0) {
        throw new NotFoundError(`Playlist ${playlistId} not found`);
      }
    },

    addTrack(playlistId: string, trackId: string): PlaylistTrackEntry {
      const id = generateId();
      const now = nowIso();
      const maxRow = db
        .prepare<[string], { maxPos: number | null }>(
          'SELECT MAX(position) AS maxPos FROM playlist_tracks WHERE playlist_id = ?',
        )
        .get(playlistId);
      const nextPosition = (maxRow?.maxPos ?? -1) + 1;

      db.prepare(
        `INSERT INTO playlist_tracks (id, playlist_id, track_id, position, added_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(id, playlistId, trackId, nextPosition, now);

      db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(
        now,
        playlistId,
      );

      const created = db
        .prepare<[string], PlaylistTrackRow>(
          'SELECT * FROM playlist_tracks WHERE id = ?',
        )
        .get(id);
      if (!created) {
        throw new DatabaseError('Created playlist track entry missing');
      }
      return mapPlaylistTrackRow(created);
    },

    removeEntry(playlistId: string, entryId: string): void {
      const tx = db.transaction(() => {
        const res = db
          .prepare(
            'DELETE FROM playlist_tracks WHERE id = ? AND playlist_id = ?',
          )
          .run(entryId, playlistId);
        if (res.changes === 0) {
          throw new NotFoundError(`Playlist entry ${entryId} not found`);
        }

        const remaining = db
          .prepare<[string], { id: string }>(
            'SELECT id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
          )
          .all(playlistId);

        const updateStmt = db.prepare(
          'UPDATE playlist_tracks SET position = ? WHERE id = ?',
        );
        remaining.forEach((row, idx) => {
          updateStmt.run(idx, row.id);
        });

        db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(
          nowIso(),
          playlistId,
        );
      });
      tx();
    },

    reorderEntries(playlistId: string, orderedEntryIds: string[]): void {
      const tx = db.transaction(() => {
        const existing = db
          .prepare<[string], { id: string }>(
            'SELECT id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
          )
          .all(playlistId);

        if (existing.length !== orderedEntryIds.length) {
          throw new ValidationError(
            'Reorder entry list must match playlist entry count',
          );
        }

        const existingSet = new Set(existing.map((e) => e.id));
        for (const entryId of orderedEntryIds) {
          if (!existingSet.has(entryId)) {
            throw new ValidationError(
              `Entry ${entryId} does not belong to playlist ${playlistId}`,
            );
          }
        }

        const updateStmt = db.prepare(
          'UPDATE playlist_tracks SET position = ? WHERE id = ? AND playlist_id = ?',
        );
        orderedEntryIds.forEach((entryId, index) => {
          updateStmt.run(index, entryId, playlistId);
        });
        db.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(
          nowIso(),
          playlistId,
        );
      });
      tx();
    },

    listEntries(playlistId: string): PlaylistTrackEntry[] {
      const rows = db
        .prepare<[string], PlaylistTrackRow>(
          'SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
        )
        .all(playlistId);
      return rows.map(mapPlaylistTrackRow);
    },
  };

  const favorites = {
    star(input: StarEntityInput): Favorite {
      const id = generateId();
      const now = nowIso();
      const trackId = input.entityType === 'track' ? input.targetId : null;
      const albumId = input.entityType === 'album' ? input.targetId : null;
      const artistId = input.entityType === 'artist' ? input.targetId : null;

      try {
        db.prepare(
          `INSERT OR IGNORE INTO favorites (id, user_id, entity_type, track_id, album_id, artist_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          input.userId,
          input.entityType,
          trackId,
          albumId,
          artistId,
          now,
        );
      } catch (err) {
        throw new DatabaseError('Failed to star entity', { cause: err });
      }

      const row = db
        .prepare<
          [string, FavoriteEntityType, string, string, string],
          FavoriteRow
        >(
          `SELECT * FROM favorites
           WHERE user_id = ?
             AND entity_type = ?
             AND (track_id = ? OR album_id = ? OR artist_id = ?)`,
        )
        .get(
          input.userId,
          input.entityType,
          input.targetId,
          input.targetId,
          input.targetId,
        );

      if (!row) {
        throw new DatabaseError('Starred favorite row not found');
      }
      return mapFavoriteRow(row);
    },

    unstar(
      userId: string,
      entityType: FavoriteEntityType,
      targetId: string,
    ): void {
      if (entityType === 'track') {
        db.prepare(
          'DELETE FROM favorites WHERE user_id = ? AND entity_type = ? AND track_id = ?',
        ).run(userId, entityType, targetId);
      } else if (entityType === 'album') {
        db.prepare(
          'DELETE FROM favorites WHERE user_id = ? AND entity_type = ? AND album_id = ?',
        ).run(userId, entityType, targetId);
      } else {
        db.prepare(
          'DELETE FROM favorites WHERE user_id = ? AND entity_type = ? AND artist_id = ?',
        ).run(userId, entityType, targetId);
      }
    },

    listForUser(userId: string): Favorite[] {
      const rows = db
        .prepare<[string], FavoriteRow>(
          'SELECT * FROM favorites WHERE user_id = ? ORDER BY created_at DESC',
        )
        .all(userId);
      return rows.map(mapFavoriteRow);
    },
  };

  const playHistory = {
    recordPlay(input: RecordPlayInput): PlayHistoryEntry {
      const id = generateId();
      const playedAt = nowIso();
      db.prepare(
        `INSERT INTO play_history (id, user_id, track_id, played_at, completed, position_ms, client_name)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.userId,
        input.trackId,
        playedAt,
        input.completed === false ? 0 : 1,
        input.positionMs ?? 0,
        input.clientName ?? null,
      );
      const row = db
        .prepare<[string], PlayHistoryRow>(
          'SELECT * FROM play_history WHERE id = ?',
        )
        .get(id);
      if (!row) {
        throw new DatabaseError('Play history row missing after insert');
      }
      return mapPlayHistoryRow(row);
    },

    listForUser(userId: string, limit = 50): PlayHistoryEntry[] {
      const rows = db
        .prepare<[string, number], PlayHistoryRow>(
          `SELECT * FROM play_history
           WHERE user_id = ?
           ORDER BY played_at DESC
           LIMIT ?`,
        )
        .all(userId, limit);
      return rows.map(mapPlayHistoryRow);
    },
  };
  return {
    catalog,
    playlists,
    favorites,
    playHistory,
  };
}
