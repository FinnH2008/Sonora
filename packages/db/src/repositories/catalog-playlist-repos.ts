import {
  type Album,
  type AlbumArtistCredit,
  type Artist,
  type CatalogSortBy,
  type ContinueListeningItem,
  DatabaseError,
  type Favorite,
  type FavoriteEntityType,
  type FolderBrowseResponse,
  type FolderEntry,
  type Genre,
  type LibraryPublicSummary,
  normalizeCatalogKey,
  NotFoundError,
  type PlayHistoryEntry,
  type Playlist,
  type PlaylistTrackEntry,
  type Track,
  type TrackArtistCredit,
  type TrackArtistRole,
  type TrackPlaybackProgress,
  type UserPlayQueueState,
  ValidationError,
} from '@sonora/core';
import { z } from 'zod';
import type { SqliteDatabase } from '../index.js';
import {
  nowIso,
  generateId,
  escapeSqlLike,
  type LibraryRow,
  type ArtistRow,
  type AlbumRow,
  type TrackRow,
  type PlaylistRow,
  type PlaylistTrackRow,
  type FavoriteRow,
  type PlayHistoryRow,
  type UserTrackProgressRow,
  type UserPlayQueueRow,
  mapLibraryRow,
  mapArtistRow,
  mapAlbumRow,
  mapTrackRow,
  mapPlaylistRow,
  mapPlaylistTrackRow,
  mapFavoriteRow,
  mapPlayHistoryRow,
  mapUserTrackProgressRow,
  type ArtistListFilterOptions,
  type AlbumListFilterOptions,
  type TrackListFilterOptions,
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

      let existing = db
        .prepare<[string, string], ArtistRow>(
          `SELECT * FROM artists
           WHERE normalized_name = ? AND COALESCE(mbid, '') = COALESCE(?, '')`,
        )
        .get(normalized, mbid ?? '');

      if (!existing && mbid === null) {
        existing = db
          .prepare<[string], ArtistRow>(
            `SELECT * FROM artists
             WHERE normalized_name = ?
             ORDER BY CASE WHEN mbid IS NOT NULL THEN 0 ELSE 1 END, created_at ASC
             LIMIT 1`,
          )
          .get(normalized);
      } else if (!existing && mbid !== null) {
        existing = db
          .prepare<[string], ArtistRow>(
            `SELECT * FROM artists
             WHERE normalized_name = ? AND mbid IS NULL
             ORDER BY created_at ASC
             LIMIT 1`,
          )
          .get(normalized);
      }

      const now = nowIso();
      if (existing) {
        db.prepare(
          `UPDATE artists
           SET name = ?,
               sort_name = COALESCE(?, sort_name),
               mbid = COALESCE(mbid, ?),
               updated_at = ?
           WHERE id = ?`,
        ).run(
          input.name.trim(),
          input.sortName ?? null,
          mbid,
          now,
          existing.id,
        );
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

    listArtists(options?: ArtistListFilterOptions): Artist[] {
      const params: Array<string | number> = [];
      const libFilter = options?.libraryId ? ' AND t.library_id = ?' : '';
      if (options?.libraryId) {
        params.push(
          options.libraryId,
          options.libraryId,
          options.libraryId,
          options.libraryId,
        );
      }

      const whereClauses: string[] = [
        `(
          EXISTS (
            SELECT 1 FROM tracks t
            JOIN libraries l ON l.id = t.library_id
            WHERE t.primary_artist_id = a.id
              AND t.deleted_at IS NULL
              AND l.is_enabled = 1${libFilter}
          )
          OR EXISTS (
            SELECT 1 FROM track_artists ta
            JOIN tracks t ON t.id = ta.track_id
            JOIN libraries l ON l.id = t.library_id
            WHERE ta.artist_id = a.id
              AND t.deleted_at IS NULL
              AND l.is_enabled = 1${libFilter}
          )
          OR EXISTS (
            SELECT 1 FROM albums al
            JOIN tracks t ON t.album_id = al.id
            JOIN libraries l ON l.id = t.library_id
            WHERE al.album_artist_id = a.id
              AND t.deleted_at IS NULL
              AND l.is_enabled = 1${libFilter}
          )
          OR EXISTS (
            SELECT 1 FROM album_artists aa
            JOIN tracks t ON t.album_id = aa.album_id
            JOIN libraries l ON l.id = t.library_id
            WHERE aa.artist_id = a.id
              AND t.deleted_at IS NULL
              AND l.is_enabled = 1${libFilter}
          )
        )`,
      ];

      const rawQ = options?.q?.trim();
      if (rawQ) {
        const norm = normalizeCatalogKey(rawQ);
        const normPat = `%${escapeSqlLike(norm || rawQ.toLowerCase())}%`;
        const rawPat = `%${escapeSqlLike(rawQ)}%`;
        whereClauses.push(
          "(a.normalized_name LIKE ? ESCAPE '\\' OR LOWER(a.name) LIKE LOWER(?) ESCAPE '\\')",
        );
        params.push(normPat, rawPat);
      }

      let orderByClause =
        'COALESCE(a.sort_name, a.normalized_name) ASC, a.id ASC';
      if (options?.sortBy === 'recent') {
        orderByClause = `COALESCE(
          (
            SELECT MAX(t.created_at)
            FROM tracks t
            JOIN libraries l ON l.id = t.library_id
            LEFT JOIN track_artists ta ON ta.track_id = t.id
            WHERE t.deleted_at IS NULL
              AND l.is_enabled = 1
              AND (t.primary_artist_id = a.id OR ta.artist_id = a.id)
          ),
          a.created_at
        ) DESC, COALESCE(a.sort_name, a.normalized_name) ASC, a.id ASC`;
      } else if (options?.sortBy === 'most_played') {
        orderByClause = `(
          SELECT COUNT(*)
          FROM play_history ph
          JOIN tracks t ON t.id = ph.track_id
          JOIN libraries l ON l.id = t.library_id
          LEFT JOIN track_artists ta ON ta.track_id = t.id
          WHERE t.deleted_at IS NULL
            AND l.is_enabled = 1
            AND (t.primary_artist_id = a.id OR ta.artist_id = a.id)
        ) DESC, COALESCE(a.sort_name, a.normalized_name) ASC, a.id ASC`;
      }

      let limitSql = '';
      if (options?.limit !== undefined) {
        limitSql = ' LIMIT ? OFFSET ?';
        params.push(
          Math.max(1, options.limit),
          Math.max(0, options.offset ?? 0),
        );
      }

      const rows = db
        .prepare<Array<string | number>, ArtistRow>(
          `SELECT a.*
           FROM artists a
           WHERE ${whereClauses.join(' AND ')}
           ORDER BY ${orderByClause}${limitSql}`,
        )
        .all(...params);
      return rows.map(mapArtistRow);
    },

    upsertAlbum(input: UpsertAlbumInput): Album {
      const normalized = normalizeCatalogKey(input.title);
      const albumArtistId = input.albumArtistId ?? null;
      const mbid = input.mbid ?? null;

      let existing = db
        .prepare<[string, string, string], AlbumRow>(
          `SELECT * FROM albums
           WHERE normalized_title = ?
             AND COALESCE(album_artist_id, '') = COALESCE(?, '')
             AND COALESCE(mbid, '') = COALESCE(?, '')`,
        )
        .get(normalized, albumArtistId ?? '', mbid ?? '');

      if (!existing && mbid === null) {
        existing = db
          .prepare<[string, string], AlbumRow>(
            `SELECT * FROM albums
             WHERE normalized_title = ?
               AND COALESCE(album_artist_id, '') = COALESCE(?, '')
             ORDER BY CASE WHEN mbid IS NOT NULL THEN 0 ELSE 1 END, created_at ASC
             LIMIT 1`,
          )
          .get(normalized, albumArtistId ?? '');
      } else if (!existing && mbid !== null) {
        existing = db
          .prepare<[string, string], AlbumRow>(
            `SELECT * FROM albums
             WHERE normalized_title = ?
               AND COALESCE(album_artist_id, '') = COALESCE(?, '')
               AND mbid IS NULL
             ORDER BY created_at ASC
             LIMIT 1`,
          )
          .get(normalized, albumArtistId ?? '');
      }

      const now = nowIso();
      if (existing) {
        db.prepare(
          `UPDATE albums
           SET title = ?,
               sort_title = COALESCE(?, sort_title),
               release_year = COALESCE(?, release_year),
               is_compilation = ?,
               mbid = COALESCE(mbid, ?),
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
          mbid,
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

    listAlbums(options?: AlbumListFilterOptions): Album[] {
      const params: Array<string | number> = [];
      const libFilter = options?.libraryId ? ' AND t.library_id = ?' : '';
      if (options?.libraryId) {
        params.push(options.libraryId);
      }

      const whereClauses: string[] = [
        `EXISTS (
          SELECT 1 FROM tracks t
          JOIN libraries l ON l.id = t.library_id
          WHERE t.album_id = al.id
            AND t.deleted_at IS NULL
            AND l.is_enabled = 1${libFilter}
        )`,
      ];

      if (options?.artistId) {
        whereClauses.push(
          `(
            al.album_artist_id = ?
            OR EXISTS (
              SELECT 1 FROM album_artists aa
              WHERE aa.album_id = al.id AND aa.artist_id = ?
            )
            OR EXISTS (
              SELECT 1 FROM tracks te
              JOIN libraries le ON le.id = te.library_id
              LEFT JOIN track_artists tae ON tae.track_id = te.id
              WHERE te.album_id = al.id
                AND te.deleted_at IS NULL
                AND le.is_enabled = 1
                AND (te.primary_artist_id = ? OR tae.artist_id = ?)
            )
          )`,
        );
        params.push(
          options.artistId,
          options.artistId,
          options.artistId,
          options.artistId,
        );
      }

      if (options?.genreId) {
        whereClauses.push(
          `EXISTS (
            SELECT 1 FROM tracks tgt
            JOIN libraries tgl ON tgl.id = tgt.library_id
            JOIN track_genres tg ON tg.track_id = tgt.id
            JOIN genres g ON g.id = tg.genre_id
            WHERE tgt.album_id = al.id
              AND tgt.deleted_at IS NULL
              AND tgl.is_enabled = 1
              AND (g.id = ? OR LOWER(g.name) = LOWER(?))
          )`,
        );
        params.push(options.genreId, options.genreId);
      }

      if (options?.year !== undefined) {
        whereClauses.push('al.release_year = ?');
        params.push(options.year);
      }

      if (options?.isCompilation !== undefined) {
        whereClauses.push('al.is_compilation = ?');
        params.push(options.isCompilation ? 1 : 0);
      }

      const rawQ = options?.q?.trim();
      if (rawQ) {
        const norm = normalizeCatalogKey(rawQ);
        const normPat = `%${escapeSqlLike(norm || rawQ.toLowerCase())}%`;
        const rawPat = `%${escapeSqlLike(rawQ)}%`;
        whereClauses.push(
          `(
            al.normalized_title LIKE ? ESCAPE '\\'
            OR LOWER(al.title) LIKE LOWER(?) ESCAPE '\\'
            OR EXISTS (
              SELECT 1 FROM artists ar
              WHERE ar.id = al.album_artist_id
                AND LOWER(ar.name) LIKE LOWER(?) ESCAPE '\\'
            )
          )`,
        );
        params.push(normPat, rawPat, rawPat);
      }

      let orderByClause =
        'COALESCE(al.sort_title, al.normalized_title) ASC, al.id ASC';
      if (options?.sortBy === 'recent') {
        orderByClause = `COALESCE(
          (
            SELECT MAX(t.created_at)
            FROM tracks t
            JOIN libraries l ON l.id = t.library_id
            WHERE t.album_id = al.id
              AND t.deleted_at IS NULL
              AND l.is_enabled = 1
          ),
          al.created_at
        ) DESC, COALESCE(al.sort_title, al.normalized_title) ASC, al.id ASC`;
      } else if (options?.sortBy === 'year') {
        orderByClause =
          'COALESCE(al.release_year, 0) DESC, COALESCE(al.sort_title, al.normalized_title) ASC, al.id ASC';
      } else if (options?.sortBy === 'most_played') {
        orderByClause = `(
          SELECT COUNT(*)
          FROM play_history ph
          JOIN tracks t ON t.id = ph.track_id
          JOIN libraries l ON l.id = t.library_id
          WHERE t.album_id = al.id
            AND t.deleted_at IS NULL
            AND l.is_enabled = 1
        ) DESC, COALESCE(al.sort_title, al.normalized_title) ASC, al.id ASC`;
      } else if (options?.sortBy === 'quality') {
        orderByClause = `(
          SELECT MAX(
            CASE WHEN t.codec IN ('flac', 'wav') THEN 1000000 ELSE 0 END
            + COALESCE(t.sample_rate_hz, 0)
            + COALESCE(t.bits_per_sample, 0) * 1000
          )
          FROM tracks t
          JOIN libraries l ON l.id = t.library_id
          WHERE t.album_id = al.id
            AND t.deleted_at IS NULL
            AND l.is_enabled = 1
        ) DESC, COALESCE(al.sort_title, al.normalized_title) ASC, al.id ASC`;
      }

      let limitSql = '';
      if (options?.limit !== undefined) {
        limitSql = ' LIMIT ? OFFSET ?';
        params.push(
          Math.max(1, options.limit),
          Math.max(0, options.offset ?? 0),
        );
      }

      const rows = db
        .prepare<Array<string | number>, AlbumRow>(
          `SELECT al.*
           FROM albums al
           WHERE ${whereClauses.join(' AND ')}
           ORDER BY ${orderByClause}${limitSql}`,
        )
        .all(...params);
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

    getTrackArtistsBatch(
      trackIds: readonly string[],
    ): Map<string, TrackArtistCredit[]> {
      const result = new Map<string, TrackArtistCredit[]>();
      if (trackIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(trackIds));
      const chunkSize = 400;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const rows = db
          .prepare<
            string[],
            {
              track_id: string;
              artist_id: string;
              name: string;
              role: TrackArtistRole;
              position: number;
            }
          >(
            `SELECT ta.track_id, ta.artist_id, a.name, ta.role, ta.position
             FROM track_artists ta
             JOIN artists a ON a.id = ta.artist_id
             WHERE ta.track_id IN (${placeholders})
             ORDER BY ta.track_id ASC, ta.position ASC`,
          )
          .all(...chunk);
        for (const row of rows) {
          const list = result.get(row.track_id) ?? [];
          list.push({
            artistId: row.artist_id,
            artistName: row.name,
            role: row.role,
            position: row.position,
          });
          result.set(row.track_id, list);
        }
      }
      return result;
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
          const existingAlbumArtist = db
            .prepare<[string, string], { artist_id: string }>(
              'SELECT artist_id FROM album_artists WHERE album_id = ? AND artist_id = ?',
            )
            .get(album.id, albumArtistRecord.id);
          if (!existingAlbumArtist) {
            const maxPosRow = db
              .prepare<[string], { maxPos: number | null }>(
                'SELECT MAX(position) AS maxPos FROM album_artists WHERE album_id = ?',
              )
              .get(album.id);
            const nextPos = (maxPosRow?.maxPos ?? -1) + 1;
            db.prepare(
              'INSERT INTO album_artists (album_id, artist_id, position) VALUES (?, ?, ?)',
            ).run(album.id, albumArtistRecord.id, nextPos);
          }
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

    getTrackGenresBatch(trackIds: readonly string[]): Map<string, Genre[]> {
      const result = new Map<string, Genre[]>();
      if (trackIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(trackIds));
      const chunkSize = 400;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const rows = db
          .prepare<string[], { track_id: string; id: string; name: string }>(
            `SELECT tg.track_id, g.id, g.name
             FROM track_genres tg
             JOIN genres g ON g.id = tg.genre_id
             WHERE tg.track_id IN (${placeholders})
             ORDER BY g.name ASC`,
          )
          .all(...chunk);
        for (const row of rows) {
          const list = result.get(row.track_id) ?? [];
          list.push({ id: row.id, name: row.name });
          result.set(row.track_id, list);
        }
      }
      return result;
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

    getActiveEnabledTrackById(id: string): Track {
      const row = db
        .prepare<[string], TrackRow>(
          `SELECT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1`,
        )
        .get(id);
      if (!row) {
        throw new NotFoundError(`Track ${id} not found`);
      }
      return mapTrackRow(row);
    },

    getActiveEnabledTracksByIds(
      trackIds: readonly string[],
    ): Map<string, Track> {
      const result = new Map<string, Track>();
      if (trackIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(trackIds));
      const chunkSize = 400;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const rows = db
          .prepare<string[], TrackRow>(
            `SELECT t.*
             FROM tracks t
             JOIN libraries l ON l.id = t.library_id
             WHERE t.id IN (${placeholders})
               AND t.deleted_at IS NULL
               AND l.is_enabled = 1`,
          )
          .all(...chunk);
        for (const row of rows) {
          result.set(row.id, mapTrackRow(row));
        }
      }
      return result;
    },

    getArtistsByIds(artistIds: readonly string[]): Map<string, Artist> {
      const result = new Map<string, Artist>();
      if (artistIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(artistIds));
      const chunkSize = 400;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const rows = db
          .prepare<string[], ArtistRow>(
            `SELECT * FROM artists WHERE id IN (${placeholders})`,
          )
          .all(...chunk);
        for (const row of rows) {
          result.set(row.id, mapArtistRow(row));
        }
      }
      return result;
    },

    getAlbumsByIds(albumIds: readonly string[]): Map<string, Album> {
      const result = new Map<string, Album>();
      if (albumIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(albumIds));
      const chunkSize = 400;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const rows = db
          .prepare<string[], AlbumRow>(
            `SELECT * FROM albums WHERE id IN (${placeholders})`,
          )
          .all(...chunk);
        for (const row of rows) {
          result.set(row.id, mapAlbumRow(row));
        }
      }
      return result;
    },

    getAlbumArtistsBatch(
      albumIds: readonly string[],
    ): Map<string, AlbumArtistCredit[]> {
      const result = new Map<string, AlbumArtistCredit[]>();
      if (albumIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(albumIds));
      const chunkSize = 400;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const rows = db
          .prepare<
            string[],
            {
              album_id: string;
              artist_id: string;
              name: string;
              position: number;
            }
          >(
            `SELECT aa.album_id, aa.artist_id, a.name, aa.position
             FROM album_artists aa
             JOIN artists a ON a.id = aa.artist_id
             WHERE aa.album_id IN (${placeholders})
             ORDER BY aa.album_id ASC, aa.position ASC`,
          )
          .all(...chunk);
        for (const row of rows) {
          const list = result.get(row.album_id) ?? [];
          list.push({
            artistId: row.artist_id,
            artistName: row.name,
            position: row.position,
          });
          result.set(row.album_id, list);
        }
      }
      return result;
    },

    listActiveTracksForAlbumsBatch(
      albumIds: readonly string[],
      libraryId?: string,
    ): Map<string, Track[]> {
      const result = new Map<string, Track[]>();
      if (albumIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(albumIds));
      const chunkSize = 400;
      const libFilter = libraryId ? ' AND t.library_id = ?' : '';
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const params: string[] = [...chunk];
        if (libraryId) {
          params.push(libraryId);
        }
        const rows = db
          .prepare<string[], TrackRow>(
            `SELECT t.*
             FROM tracks t
             JOIN libraries l ON l.id = t.library_id
             WHERE t.album_id IN (${placeholders})
               AND t.deleted_at IS NULL
               AND l.is_enabled = 1${libFilter}
             ORDER BY t.album_id ASC, t.disc_number ASC, COALESCE(t.track_number, 999999) ASC, t.title ASC`,
          )
          .all(...params);
        for (const row of rows) {
          if (!row.album_id) continue;
          const mapped = mapTrackRow(row);
          const list = result.get(row.album_id) ?? [];
          list.push(mapped);
          result.set(row.album_id, list);
        }
      }
      return result;
    },

    getArtistAlbumSummaryBatch(
      artistIds: readonly string[],
      libraryId?: string,
    ): Map<string, { albumCount: number; coverArtId?: string }> {
      const result = new Map<
        string,
        { albumCount: number; coverArtId?: string }
      >();
      if (artistIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(artistIds));
      const chunkSize = 200;
      const teLibFilter = libraryId ? ' AND te.library_id = ?' : '';
      const txLibFilter = libraryId ? ' AND tx.library_id = ?' : '';

      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const params: string[] = [...chunk, ...chunk, ...chunk];
        if (libraryId) {
          params.push(libraryId);
        }
        params.push(...chunk);
        if (libraryId) {
          params.push(libraryId);
        }
        if (libraryId) {
          params.push(libraryId);
        }

        const rows = db
          .prepare<
            string[],
            {
              artist_id: string;
              album_id: string;
              cover_art_path: string | null;
            }
          >(
            `SELECT DISTINCT
               rel.artist_id AS artist_id,
               al.id AS album_id,
               al.cover_art_path AS cover_art_path,
               COALESCE(al.release_year, 0) AS release_year,
               COALESCE(al.sort_title, al.normalized_title) AS sort_key
             FROM (
               SELECT al2.album_artist_id AS artist_id, al2.id AS album_id
               FROM albums al2
               WHERE al2.album_artist_id IN (${placeholders})
               UNION
               SELECT aa.artist_id AS artist_id, aa.album_id AS album_id
               FROM album_artists aa
               WHERE aa.artist_id IN (${placeholders})
               UNION
               SELECT te.primary_artist_id AS artist_id, te.album_id AS album_id
               FROM tracks te
               JOIN libraries le ON le.id = te.library_id
               WHERE te.primary_artist_id IN (${placeholders})
                 AND te.deleted_at IS NULL
                 AND le.is_enabled = 1
                 AND te.album_id IS NOT NULL${teLibFilter}
               UNION
               SELECT tae.artist_id AS artist_id, te.album_id AS album_id
               FROM track_artists tae
               JOIN tracks te ON te.id = tae.track_id
               JOIN libraries le ON le.id = te.library_id
               WHERE tae.artist_id IN (${placeholders})
                 AND te.deleted_at IS NULL
                 AND le.is_enabled = 1
                 AND te.album_id IS NOT NULL${teLibFilter}
             ) rel
             JOIN albums al ON al.id = rel.album_id
             WHERE EXISTS (
               SELECT 1 FROM tracks tx
               JOIN libraries lx ON lx.id = tx.library_id
               WHERE tx.album_id = al.id
                 AND tx.deleted_at IS NULL
                 AND lx.is_enabled = 1${txLibFilter}
             )
             ORDER BY release_year DESC, sort_key ASC`,
          )
          .all(...params);

        for (const row of rows) {
          const entry = result.get(row.artist_id) ?? { albumCount: 0 };
          entry.albumCount += 1;
          if (!entry.coverArtId && row.cover_art_path !== null) {
            entry.coverArtId = row.album_id;
          }
          result.set(row.artist_id, entry);
        }
      }
      return result;
    },

    hasAnyTracksForAlbum(albumId: string): boolean {
      const row = db
        .prepare<[string], { ok: number }>(
          'SELECT 1 AS ok FROM tracks WHERE album_id = ? LIMIT 1',
        )
        .get(albumId);
      return Boolean(row);
    },

    hasActiveEnabledTracksForAlbum(albumId: string): boolean {
      const row = db
        .prepare<[string], { ok: number }>(
          `SELECT 1 AS ok
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.album_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
           LIMIT 1`,
        )
        .get(albumId);
      return Boolean(row);
    },

    hasActiveEnabledTracksForArtist(artistId: string): boolean {
      const row = db
        .prepare<[string, string, string, string], { ok: number }>(
          `SELECT 1 AS ok
           WHERE EXISTS (
             SELECT 1 FROM tracks t
             JOIN libraries l ON l.id = t.library_id
             WHERE t.primary_artist_id = ?
               AND t.deleted_at IS NULL
               AND l.is_enabled = 1
           ) OR EXISTS (
             SELECT 1 FROM track_artists ta
             JOIN tracks t ON t.id = ta.track_id
             JOIN libraries l ON l.id = t.library_id
             WHERE ta.artist_id = ?
               AND t.deleted_at IS NULL
               AND l.is_enabled = 1
           ) OR EXISTS (
             SELECT 1 FROM albums al
             JOIN tracks t ON t.album_id = al.id
             JOIN libraries l ON l.id = t.library_id
             WHERE al.album_artist_id = ?
               AND t.deleted_at IS NULL
               AND l.is_enabled = 1
           ) OR EXISTS (
             SELECT 1 FROM album_artists aa
             JOIN tracks t ON t.album_id = aa.album_id
             JOIN libraries l ON l.id = t.library_id
             WHERE aa.artist_id = ?
               AND t.deleted_at IS NULL
               AND l.is_enabled = 1
           )`,
        )
        .get(artistId, artistId, artistId, artistId);
      return Boolean(row);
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

    listActiveTracks(options?: TrackListFilterOptions): Track[] {
      const params: Array<string | number> = [];
      const whereClauses: string[] = [
        't.deleted_at IS NULL',
        'l.is_enabled = 1',
      ];

      if (options?.libraryId) {
        whereClauses.push('t.library_id = ?');
        params.push(options.libraryId);
      }

      if (options?.albumId) {
        whereClauses.push('t.album_id = ?');
        params.push(options.albumId);
      }

      if (options?.artistId) {
        whereClauses.push(
          `(
            t.primary_artist_id = ?
            OR EXISTS (
              SELECT 1 FROM track_artists ta
              WHERE ta.track_id = t.id AND ta.artist_id = ?
            )
          )`,
        );
        params.push(options.artistId, options.artistId);
      }

      if (options?.genreId) {
        whereClauses.push(
          `EXISTS (
            SELECT 1 FROM track_genres tg
            JOIN genres g ON g.id = tg.genre_id
            WHERE tg.track_id = t.id
              AND (g.id = ? OR LOWER(g.name) = LOWER(?))
          )`,
        );
        params.push(options.genreId, options.genreId);
      }

      const rawQ = options?.q?.trim();
      if (rawQ) {
        const rawPat = `%${escapeSqlLike(rawQ)}%`;
        whereClauses.push(
          `(
            LOWER(t.title) LIKE LOWER(?) ESCAPE '\\'
            OR LOWER(COALESCE(al.title, '')) LIKE LOWER(?) ESCAPE '\\'
            OR EXISTS (
              SELECT 1 FROM artists ar
              WHERE ar.id = t.primary_artist_id
                AND LOWER(ar.name) LIKE LOWER(?) ESCAPE '\\'
            )
            OR EXISTS (
              SELECT 1 FROM track_artists ta
              JOIN artists ar ON ar.id = ta.artist_id
              WHERE ta.track_id = t.id
                AND LOWER(ar.name) LIKE LOWER(?) ESCAPE '\\'
            )
          )`,
        );
        params.push(rawPat, rawPat, rawPat, rawPat);
      }

      let orderByClause =
        "COALESCE(t.album_id, '') ASC, t.disc_number ASC, COALESCE(t.track_number, 999999) ASC, LOWER(t.title) ASC, t.id ASC";
      const sortBy: CatalogSortBy = options?.sortBy ?? 'default';
      if (sortBy === 'alphabetical') {
        orderByClause = 'LOWER(t.title) ASC, t.id ASC';
      } else if (sortBy === 'recent') {
        orderByClause = 't.created_at DESC, t.id ASC';
      } else if (sortBy === 'year') {
        orderByClause =
          "COALESCE(al.release_year, 0) DESC, COALESCE(t.album_id, '') ASC, t.disc_number ASC, COALESCE(t.track_number, 999999) ASC, t.id ASC";
      } else if (sortBy === 'most_played') {
        orderByClause =
          '(SELECT COUNT(*) FROM play_history ph WHERE ph.track_id = t.id) DESC, LOWER(t.title) ASC, t.id ASC';
      } else if (sortBy === 'quality') {
        orderByClause = `(
          CASE WHEN t.codec IN ('flac', 'wav') THEN 1000000 ELSE 0 END
          + COALESCE(t.sample_rate_hz, 0)
          + COALESCE(t.bits_per_sample, 0) * 1000
          + COALESCE(t.bitrate_kbps, 0)
        ) DESC, LOWER(t.title) ASC, t.id ASC`;
      }

      let limitSql = '';
      if (options?.limit !== undefined) {
        limitSql = ' LIMIT ? OFFSET ?';
        params.push(
          Math.max(1, options.limit),
          Math.max(0, options.offset ?? 0),
        );
      }

      const rows = db
        .prepare<Array<string | number>, TrackRow>(
          `SELECT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE ${whereClauses.join(' AND ')}
           ORDER BY ${orderByClause}${limitSql}`,
        )
        .all(...params);
      return rows.map(mapTrackRow);
    },

    listTracksForLibrary(libraryId: string, includeDeleted = false): Track[] {
      const sql = includeDeleted
        ? 'SELECT * FROM tracks WHERE library_id = ? ORDER BY file_path ASC'
        : 'SELECT * FROM tracks WHERE library_id = ? AND deleted_at IS NULL ORDER BY file_path ASC';
      const rows = db.prepare<[string], TrackRow>(sql).all(libraryId);
      return rows.map(mapTrackRow);
    },

    searchTracks(query: string, limit = 50, libraryId?: string): Track[] {
      const sanitized = query.replace(/["'*\0]/g, ' ').trim();
      if (!sanitized) {
        return [];
      }
      const ftsQuery = sanitized
        .split(/\s+/)
        .map((token) => `"${token}"*`)
        .join(' AND ');

      const params: Array<string | number> = [ftsQuery];
      let extraLib = '';
      if (libraryId) {
        extraLib = ' AND t.library_id = ?';
        params.push(libraryId);
      }
      params.push(limit);

      const rows = db
        .prepare<Array<string | number>, TrackRow>(
          `SELECT t.*
           FROM tracks_fts fts
           JOIN tracks t ON t.id = fts.track_id
           JOIN libraries l ON l.id = t.library_id
           WHERE tracks_fts MATCH ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1${extraLib}
           ORDER BY rank
           LIMIT ?`,
        )
        .all(...params);
      return rows.map(mapTrackRow);
    },

    searchArtists(query: string, limit = 25, libraryId?: string): Artist[] {
      const normalized = normalizeCatalogKey(query);
      if (!normalized) return [];
      const libFilter = libraryId ? ' AND t.library_id = ?' : '';
      const params: Array<string | number> = [`%${escapeSqlLike(normalized)}%`];
      if (libraryId) {
        params.push(libraryId, libraryId, libraryId, libraryId);
      }
      params.push(limit);

      const rows = db
        .prepare<Array<string | number>, ArtistRow>(
          `SELECT a.*
           FROM artists a
           WHERE a.normalized_name LIKE ? ESCAPE '\\'
             AND (
               EXISTS (
                 SELECT 1 FROM tracks t
                 JOIN libraries l ON l.id = t.library_id
                 WHERE t.primary_artist_id = a.id
                   AND t.deleted_at IS NULL
                   AND l.is_enabled = 1${libFilter}
               )
               OR EXISTS (
                 SELECT 1 FROM track_artists ta
                 JOIN tracks t ON t.id = ta.track_id
                 JOIN libraries l ON l.id = t.library_id
                 WHERE ta.artist_id = a.id
                   AND t.deleted_at IS NULL
                   AND l.is_enabled = 1${libFilter}
               )
               OR EXISTS (
                 SELECT 1 FROM albums al
                 JOIN tracks t ON t.album_id = al.id
                 JOIN libraries l ON l.id = t.library_id
                 WHERE al.album_artist_id = a.id
                   AND t.deleted_at IS NULL
                   AND l.is_enabled = 1${libFilter}
               )
               OR EXISTS (
                 SELECT 1 FROM album_artists aa
                 JOIN tracks t ON t.album_id = aa.album_id
                 JOIN libraries l ON l.id = t.library_id
                 WHERE aa.artist_id = a.id
                   AND t.deleted_at IS NULL
                   AND l.is_enabled = 1${libFilter}
               )
             )
           ORDER BY COALESCE(a.sort_name, a.normalized_name) ASC, a.id ASC
           LIMIT ?`,
        )
        .all(...params);
      return rows.map(mapArtistRow);
    },

    searchAlbums(query: string, limit = 25, libraryId?: string): Album[] {
      const normalized = normalizeCatalogKey(query);
      if (!normalized) return [];
      const pat = `%${escapeSqlLike(normalized)}%`;
      const libFilter = libraryId ? ' AND t.library_id = ?' : '';
      const params: Array<string | number> = [pat, pat, pat];
      if (libraryId) {
        params.push(libraryId);
      }
      params.push(limit);

      const rows = db
        .prepare<Array<string | number>, AlbumRow>(
          `SELECT al.*
           FROM albums al
           WHERE (
               al.normalized_title LIKE ? ESCAPE '\\'
               OR EXISTS (
                 SELECT 1 FROM artists ar
                 WHERE ar.id = al.album_artist_id
                   AND ar.normalized_name LIKE ? ESCAPE '\\'
               )
               OR EXISTS (
                 SELECT 1 FROM album_artists aa
                 JOIN artists ar ON ar.id = aa.artist_id
                 WHERE aa.album_id = al.id
                   AND ar.normalized_name LIKE ? ESCAPE '\\'
               )
             )
             AND EXISTS (
               SELECT 1 FROM tracks t
               JOIN libraries l ON l.id = t.library_id
               WHERE t.album_id = al.id
                 AND t.deleted_at IS NULL
                 AND l.is_enabled = 1${libFilter}
             )
           ORDER BY COALESCE(al.sort_title, al.normalized_title) ASC, al.id ASC
           LIMIT ?`,
        )
        .all(...params);
      return rows.map(mapAlbumRow);
    },

    listGenresWithCounts(libraryId?: string): Array<{
      id: string;
      name: string;
      trackCount: number;
      albumCount: number;
    }> {
      const params: string[] = [];
      let libFilter = '';
      if (libraryId) {
        libFilter = ' AND t.library_id = ?';
        params.push(libraryId);
      }
      return db
        .prepare<
          string[],
          { id: string; name: string; trackCount: number; albumCount: number }
        >(
          `SELECT
             g.id,
             g.name,
             COUNT(DISTINCT t.id) AS trackCount,
             COUNT(DISTINCT CASE WHEN t.album_id IS NOT NULL THEN t.album_id END) AS albumCount
           FROM genres g
           INNER JOIN track_genres tg ON tg.genre_id = g.id
           INNER JOIN tracks t ON t.id = tg.track_id AND t.deleted_at IS NULL
           INNER JOIN libraries l ON l.id = t.library_id AND l.is_enabled = 1
           WHERE 1 = 1${libFilter}
           GROUP BY g.id, g.name
           HAVING COUNT(DISTINCT t.id) > 0
           ORDER BY g.name ASC`,
        )
        .all(...params);
    },

    listAlbumsForArtist(artistId: string, libraryId?: string): Album[] {
      const libFilter = libraryId ? ' AND te.library_id = ?' : '';
      const params: string[] = [];
      if (libraryId) {
        params.push(libraryId);
      }
      params.push(artistId, artistId, artistId, artistId);
      if (libraryId) {
        params.push(libraryId);
      }

      const rows = db
        .prepare<string[], AlbumRow>(
          `SELECT al.*
           FROM albums al
           WHERE EXISTS (
             SELECT 1 FROM tracks te
             JOIN libraries l ON l.id = te.library_id
             WHERE te.album_id = al.id
               AND te.deleted_at IS NULL
               AND l.is_enabled = 1${libFilter}
           )
             AND (
               al.album_artist_id = ?
               OR EXISTS (
                 SELECT 1 FROM album_artists aa
                 WHERE aa.album_id = al.id AND aa.artist_id = ?
               )
               OR EXISTS (
                 SELECT 1 FROM tracks te
                 JOIN libraries l ON l.id = te.library_id
                 LEFT JOIN track_artists tae ON tae.track_id = te.id
                 WHERE te.album_id = al.id
                   AND te.deleted_at IS NULL
                   AND l.is_enabled = 1
                   AND (te.primary_artist_id = ? OR tae.artist_id = ?)${libFilter}
               )
             )
           ORDER BY COALESCE(al.release_year, 0) DESC, COALESCE(al.sort_title, al.normalized_title) ASC`,
        )
        .all(...params);
      return rows.map(mapAlbumRow);
    },

    listTracksForAlbum(albumId: string, libraryId?: string): Track[] {
      const params: string[] = [albumId];
      let libFilter = '';
      if (libraryId) {
        libFilter = ' AND t.library_id = ?';
        params.push(libraryId);
      }
      const rows = db
        .prepare<string[], TrackRow>(
          `SELECT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.album_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1${libFilter}
           ORDER BY t.disc_number ASC, COALESCE(t.track_number, 999999) ASC, t.title ASC`,
        )
        .all(...params);
      return rows.map(mapTrackRow);
    },

    listTracksForArtist(artistId: string, libraryId?: string): Track[] {
      const params: string[] = [artistId, artistId];
      let libFilter = '';
      if (libraryId) {
        libFilter = ' AND t.library_id = ?';
        params.push(libraryId);
      }
      const rows = db
        .prepare<string[], TrackRow>(
          `SELECT DISTINCT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           LEFT JOIN track_artists ta ON ta.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND (t.primary_artist_id = ? OR ta.artist_id = ?)${libFilter}
           ORDER BY t.album_id ASC, t.disc_number ASC, COALESCE(t.track_number, 999999) ASC, t.title ASC`,
        )
        .all(...params);
      return rows.map(mapTrackRow);
    },

    listRandomTracks(options?: {
      libraryId?: string | undefined;
      genre?: string | undefined;
      fromYear?: number | undefined;
      toYear?: number | undefined;
      limit?: number | undefined;
    }): Track[] {
      const params: Array<string | number> = [];
      const whereClauses: string[] = [
        't.deleted_at IS NULL',
        'l.is_enabled = 1',
      ];
      if (options?.libraryId) {
        whereClauses.push('t.library_id = ?');
        params.push(options.libraryId);
      }
      if (options?.genre) {
        whereClauses.push(
          `EXISTS (
             SELECT 1 FROM track_genres tg
             JOIN genres g ON g.id = tg.genre_id
             WHERE tg.track_id = t.id AND LOWER(g.name) = LOWER(?)
           )`,
        );
        params.push(options.genre.trim());
      }
      if (options?.fromYear !== undefined) {
        whereClauses.push(
          'al.release_year IS NOT NULL AND al.release_year >= ?',
        );
        params.push(options.fromYear);
      }
      if (options?.toYear !== undefined) {
        whereClauses.push(
          'al.release_year IS NOT NULL AND al.release_year <= ?',
        );
        params.push(options.toYear);
      }
      const limit = Math.max(1, Math.min(500, options?.limit ?? 10));
      params.push(limit);

      const rows = db
        .prepare<Array<string | number>, TrackRow>(
          `SELECT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE ${whereClauses.join(' AND ')}
           ORDER BY RANDOM()
           LIMIT ?`,
        )
        .all(...params);
      return rows.map(mapTrackRow);
    },

    listTopTracksForArtist(artistId: string, limit = 50): Track[] {
      const clampedLimit = Math.max(1, Math.min(100, limit));
      const rows = db
        .prepare<[string, string, number], TrackRow>(
          `SELECT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND (
               t.primary_artist_id = ?
               OR EXISTS (
                 SELECT 1 FROM track_artists ta
                 WHERE ta.track_id = t.id AND ta.artist_id = ?
               )
             )
           ORDER BY (SELECT COUNT(*) FROM play_history ph WHERE ph.track_id = t.id) DESC,
                    t.disc_number ASC,
                    COALESCE(t.track_number, 999999) ASC,
                    t.title ASC
           LIMIT ?`,
        )
        .all(artistId, artistId, clampedLimit);
      return rows.map(mapTrackRow);
    },

    listRelatedArtistsByGenre(artistId: string, limit = 20): Artist[] {
      const clampedLimit = Math.max(1, Math.min(50, limit));
      const rows = db
        .prepare<[string, string, string, number], ArtistRow>(
          `SELECT ar.*
           FROM artists ar
           JOIN tracks t ON t.primary_artist_id = ar.id AND t.deleted_at IS NULL
           JOIN libraries l ON l.id = t.library_id AND l.is_enabled = 1
           JOIN track_genres tg ON tg.track_id = t.id
           WHERE ar.id != ?
             AND tg.genre_id IN (
               SELECT DISTINCT tg2.genre_id
               FROM track_genres tg2
               JOIN tracks t2 ON t2.id = tg2.track_id AND t2.deleted_at IS NULL
               JOIN libraries l2 ON l2.id = t2.library_id AND l2.is_enabled = 1
               WHERE t2.primary_artist_id = ?
                  OR EXISTS (
                    SELECT 1 FROM track_artists ta2
                    WHERE ta2.track_id = t2.id AND ta2.artist_id = ?
                  )
             )
           GROUP BY ar.id
           ORDER BY COUNT(DISTINCT tg.genre_id) DESC, COALESCE(ar.sort_name, ar.normalized_name) ASC
           LIMIT ?`,
        )
        .all(artistId, artistId, artistId, clampedLimit);
      return rows.map(mapArtistRow);
    },

    browseFolder(params: {
      libraryId?: string | undefined;
      path?: string | undefined;
    }): FolderBrowseResponse {
      const libRows = db
        .prepare<[], LibraryRow & { track_count: number; album_count: number }>(
          `SELECT
             l.*,
             COUNT(DISTINCT t.id) AS track_count,
             COUNT(DISTINCT t.album_id) AS album_count
           FROM libraries l
           LEFT JOIN tracks t
             ON t.library_id = l.id
            AND t.deleted_at IS NULL
           WHERE l.is_enabled = 1
           GROUP BY l.id
           ORDER BY l.created_at ASC`,
        )
        .all();

      const libraries: LibraryPublicSummary[] = libRows.map((row) => ({
        ...mapLibraryRow(row),
        trackCount: row.track_count,
        albumCount: row.album_count,
      }));

      if (libraries.length === 0) {
        return {
          libraries: [],
          selectedLibrary: null,
          currentPath: '',
          parentPath: null,
          directories: [],
          tracks: [],
        };
      }

      let selectedLibrary: LibraryPublicSummary | undefined;
      if (params.libraryId) {
        selectedLibrary = libraries.find((lib) => lib.id === params.libraryId);
        if (!selectedLibrary) {
          throw new NotFoundError(`Library ${params.libraryId} not found`);
        }
      } else {
        selectedLibrary = libraries[0];
      }

      if (!selectedLibrary) {
        return {
          libraries,
          selectedLibrary: null,
          currentPath: '',
          parentPath: null,
          directories: [],
          tracks: [],
        };
      }

      const rawPath = params.path ?? '';
      if (rawPath.includes('\0')) {
        throw new ValidationError('Invalid folder path');
      }
      const segments = rawPath.replace(/\\/g, '/').split('/');
      if (segments.includes('..')) {
        throw new ValidationError('Invalid folder path');
      }
      const currentPath = segments
        .filter((seg) => seg.length > 0 && seg !== '.')
        .join('/');

      const lastSlash = currentPath.lastIndexOf('/');
      const parentPath =
        currentPath === ''
          ? null
          : lastSlash === -1
            ? ''
            : currentPath.slice(0, lastSlash);

      const queryParams: string[] = [selectedLibrary.id];
      let pathFilterSql = '';
      if (currentPath !== '') {
        pathFilterSql = " AND t.file_path LIKE ? ESCAPE '\\'";
        queryParams.push(`${escapeSqlLike(currentPath)}/%`);
      }

      const rows = db
        .prepare<string[], TrackRow>(
          `SELECT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.library_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1${pathFilterSql}
           ORDER BY t.disc_number ASC, COALESCE(t.track_number, 999999) ASC, t.file_path ASC`,
        )
        .all(...queryParams);

      const prefix = currentPath ? `${currentPath}/` : '';
      const dirAgg = new Map<
        string,
        { trackCount: number; subdirs: Set<string> }
      >();
      const tracks: Track[] = [];

      for (const row of rows) {
        const rest = prefix
          ? row.file_path.slice(prefix.length)
          : row.file_path;
        if (!rest) {
          continue;
        }
        const slashIdx = rest.indexOf('/');
        if (slashIdx === -1) {
          tracks.push(mapTrackRow(row));
          continue;
        }
        const childName = rest.slice(0, slashIdx);
        const subRest = rest.slice(slashIdx + 1);
        let entry = dirAgg.get(childName);
        if (!entry) {
          entry = { trackCount: 0, subdirs: new Set<string>() };
          dirAgg.set(childName, entry);
        }
        entry.trackCount += 1;
        const nextSlash = subRest.indexOf('/');
        if (nextSlash !== -1) {
          entry.subdirs.add(subRest.slice(0, nextSlash));
        }
      }

      const directories: FolderEntry[] = Array.from(dirAgg.entries())
        .map(([name, info]) => ({
          name,
          relativePath: currentPath ? `${currentPath}/${name}` : name,
          trackCount: info.trackCount,
          subdirectoryCount: info.subdirs.size,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      return {
        libraries,
        selectedLibrary,
        currentPath,
        parentPath,
        directories,
        tracks,
      };
    },

    pruneOrphanedEntities(): {
      deletedAlbums: number;
      deletedArtists: number;
      deletedGenres: number;
    } {
      const tx = db.transaction(() => {
        db.prepare(
          'DELETE FROM tracks_fts WHERE track_id NOT IN (SELECT id FROM tracks WHERE deleted_at IS NULL)',
        ).run();
        const albumRes = db
          .prepare(
            'DELETE FROM albums WHERE id NOT IN (SELECT DISTINCT album_id FROM tracks WHERE album_id IS NOT NULL)',
          )
          .run();
        const artistRes = db
          .prepare(
            `DELETE FROM artists
             WHERE id NOT IN (SELECT DISTINCT primary_artist_id FROM tracks WHERE primary_artist_id IS NOT NULL)
               AND id NOT IN (SELECT DISTINCT album_artist_id FROM albums WHERE album_artist_id IS NOT NULL)
               AND id NOT IN (SELECT DISTINCT artist_id FROM track_artists)
               AND id NOT IN (SELECT DISTINCT artist_id FROM album_artists)`,
          )
          .run();
        const genreRes = db
          .prepare(
            'DELETE FROM genres WHERE id NOT IN (SELECT DISTINCT genre_id FROM track_genres)',
          )
          .run();

        return {
          deletedAlbums: albumRes.changes,
          deletedArtists: artistRes.changes,
          deletedGenres: genreRes.changes,
        };
      });
      return tx();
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

  const playbackState = {
    saveTrackProgress(input: {
      userId: string;
      trackId: string;
      positionMs: number;
      durationMs?: number | undefined;
    }): TrackPlaybackProgress {
      const track = catalog.getActiveEnabledTrackById(input.trackId);
      const effectiveDuration = Math.max(
        0,
        Math.round(input.durationMs ?? track.durationMs),
      );
      const rawPos = Math.max(0, Math.round(input.positionMs));
      const clampedPos =
        effectiveDuration > 0 ? Math.min(rawPos, effectiveDuration) : rawPos;
      const now = nowIso();

      db.prepare(
        `INSERT INTO user_track_progress (
           user_id, track_id, position_ms, duration_ms, updated_at
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, track_id) DO UPDATE SET
           position_ms = excluded.position_ms,
           duration_ms = excluded.duration_ms,
           updated_at = excluded.updated_at`,
      ).run(input.userId, input.trackId, clampedPos, effectiveDuration, now);

      const saved = db
        .prepare<[string, string], UserTrackProgressRow>(
          `SELECT * FROM user_track_progress WHERE user_id = ? AND track_id = ?`,
        )
        .get(input.userId, input.trackId);
      if (!saved) {
        throw new DatabaseError('Track playback progress missing after upsert');
      }
      return mapUserTrackProgressRow(saved);
    },

    getTrackProgress(
      userId: string,
      trackId: string,
    ): TrackPlaybackProgress | null {
      const row = db
        .prepare<[string, string], UserTrackProgressRow>(
          `SELECT p.*
           FROM user_track_progress p
           JOIN tracks t ON t.id = p.track_id
           JOIN libraries l ON l.id = t.library_id
           WHERE p.user_id = ?
             AND p.track_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1`,
        )
        .get(userId, trackId);
      return row ? mapUserTrackProgressRow(row) : null;
    },

    listContinueListening(userId: string, limit = 20): ContinueListeningItem[] {
      const rows = db
        .prepare<[string, number], UserTrackProgressRow>(
          `SELECT p.*
           FROM user_track_progress p
           JOIN tracks t ON t.id = p.track_id
           JOIN libraries l ON l.id = t.library_id
           WHERE p.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND p.position_ms > 0
             AND (
               (CASE WHEN p.duration_ms > 0 THEN p.duration_ms ELSE t.duration_ms END) <= 0
               OR p.position_ms < MAX(
                 1,
                 CAST((CASE WHEN p.duration_ms > 0 THEN p.duration_ms ELSE t.duration_ms END) * 0.96 AS INTEGER)
               )
             )
           ORDER BY p.updated_at DESC
           LIMIT ?`,
        )
        .all(userId, Math.max(1, Math.min(100, limit)));

      const tracksById = catalog.getActiveEnabledTracksByIds(
        rows.map((r) => r.track_id),
      );
      const items: ContinueListeningItem[] = [];
      for (const row of rows) {
        const track = tracksById.get(row.track_id);
        if (!track) continue;
        items.push({
          progress: mapUserTrackProgressRow(row),
          track,
        });
      }
      return items;
    },

    saveUserPlayQueue(input: {
      userId: string;
      currentTrackId: string | null;
      positionMs?: number | undefined;
      queueTrackIds: string[];
      clientName?: string | null | undefined;
    }): UserPlayQueueState {
      const lookupIds = [
        ...input.queueTrackIds,
        ...(input.currentTrackId ? [input.currentTrackId] : []),
      ];
      const validTracks = catalog.getActiveEnabledTracksByIds(lookupIds);
      const validQueueIds = input.queueTrackIds.filter((id) =>
        validTracks.has(id),
      );
      const validCurrentTrackId =
        input.currentTrackId && validTracks.has(input.currentTrackId)
          ? input.currentTrackId
          : null;
      const positionMs = Math.max(0, Math.round(input.positionMs ?? 0));
      const clientName = input.clientName?.trim()
        ? input.clientName.trim().slice(0, 100)
        : null;
      const now = nowIso();

      db.prepare(
        `INSERT INTO user_play_queues (
           user_id, current_track_id, position_ms, queue_track_ids_json, updated_by_client, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           current_track_id = excluded.current_track_id,
           position_ms = excluded.position_ms,
           queue_track_ids_json = excluded.queue_track_ids_json,
           updated_by_client = excluded.updated_by_client,
           updated_at = excluded.updated_at`,
      ).run(
        input.userId,
        validCurrentTrackId,
        positionMs,
        JSON.stringify(validQueueIds),
        clientName,
        now,
      );

      return this.getUserPlayQueue(input.userId);
    },

    getUserPlayQueue(userId: string): UserPlayQueueState {
      const row = db
        .prepare<[string], UserPlayQueueRow>(
          `SELECT * FROM user_play_queues WHERE user_id = ?`,
        )
        .get(userId);

      if (!row) {
        return {
          userId,
          currentTrackId: null,
          currentTrack: null,
          positionMs: 0,
          queueTrackIds: [],
          queueTracks: [],
          updatedByClient: null,
          updatedAt: nowIso(),
        };
      }

      let rawIds: string[] = [];
      try {
        const parsed = z
          .array(z.string().min(1))
          .safeParse(JSON.parse(row.queue_track_ids_json));
        if (parsed.success) {
          rawIds = parsed.data;
        }
      } catch {
        rawIds = [];
      }

      const lookupIds = [
        ...rawIds,
        ...(row.current_track_id ? [row.current_track_id] : []),
      ];
      const tracksById = catalog.getActiveEnabledTracksByIds(lookupIds);

      const queueTrackIds: string[] = [];
      const queueTracks: Track[] = [];
      for (const tid of rawIds) {
        const track = tracksById.get(tid);
        if (track) {
          queueTrackIds.push(tid);
          queueTracks.push(track);
        }
      }

      const currentTrack = row.current_track_id
        ? (tracksById.get(row.current_track_id) ?? null)
        : null;

      return {
        userId: row.user_id,
        currentTrackId: currentTrack?.id ?? null,
        currentTrack,
        positionMs: Math.max(0, row.position_ms),
        queueTrackIds,
        queueTracks,
        updatedByClient: row.updated_by_client,
        updatedAt: row.updated_at,
      };
    },
  };

  return {
    catalog,
    playlists,
    favorites,
    playHistory,
    playbackState,
  };
}
