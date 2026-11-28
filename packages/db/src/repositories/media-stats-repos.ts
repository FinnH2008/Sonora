import crypto from 'node:crypto';
import {
  type AudioEffectPresetDefinition,
  AudioEffectPresetDefinitionSchema,
  type BuiltInAudioPresetId,
  type CustomAudioPreset,
  DatabaseError,
  ForbiddenError,
  type HourlyListenStat,
  type ListeningStatsResponse,
  type LyricsLine,
  LyricsLineSchema,
  type LyricsSource,
  type MonthlyListenStat,
  normalizeAudioPresetDefinition,
  NotFoundError,
  type ScrobbleJobStatus,
  type ScrobbleQueueItem,
  type StatsRange,
  type TopArtistStat,
  type TopGenreStat,
  type TopTrackStat,
  type TrackLyrics,
  type UserScrobbleSettings,
  ValidationError,
  type YearInReviewStat,
} from '@sonora/core';
import { z } from 'zod';
import { createStatementCache, type SqliteDatabase } from '../index.js';
import {
  nowIso,
  generateId,
  type ArtistRow,
  type ServerMetricsSummary,
  type TrackRow,
  mapArtistRow,
  mapTrackRow,
} from './shared.js';

export function createMediaAndStatsRepositories(db: SqliteDatabase) {
  const stmtCache = createStatementCache(db);
  interface TrackLyricsCacheRow {
    track_id: string;
    source: LyricsSource;
    is_synced: number;
    instrumental: number;
    raw_lyrics: string | null;
    synced_lines_json: string;
    fetched_at: string;
  }

  function mapTrackLyricsCacheRow(row: TrackLyricsCacheRow): TrackLyrics {
    let lines: LyricsLine[] = [];
    try {
      const parsed = z
        .array(LyricsLineSchema)
        .safeParse(JSON.parse(row.synced_lines_json));
      if (parsed.success) {
        lines = parsed.data;
      }
    } catch {
      lines = [];
    }

    return {
      trackId: row.track_id,
      source: row.source,
      isSynced: row.is_synced === 1,
      instrumental: row.instrumental === 1,
      rawLyrics: row.raw_lyrics,
      lines,
      fetchedAt: row.fetched_at,
    };
  }

  const lyrics = {
    getCached(trackId: string): TrackLyrics | null {
      const row = stmtCache
        .prepare<[string], TrackLyricsCacheRow>(
          'SELECT * FROM track_lyrics_cache WHERE track_id = ?',
        )
        .get(trackId);
      return row ? mapTrackLyricsCacheRow(row) : null;
    },

    upsertCache(input: {
      trackId: string;
      source: LyricsSource;
      isSynced: boolean;
      instrumental?: boolean;
      rawLyrics: string | null;
      lines: LyricsLine[];
    }): TrackLyrics {
      const now = nowIso();
      const exists = db
        .prepare<[string], { ok: number }>(
          'SELECT 1 AS ok FROM tracks WHERE id = ?',
        )
        .get(input.trackId);
      if (!exists) {
        return {
          trackId: input.trackId,
          source: input.source,
          isSynced: input.isSynced,
          instrumental: Boolean(input.instrumental),
          rawLyrics: input.rawLyrics,
          lines: input.lines,
          fetchedAt: now,
        };
      }
      const linesJson = JSON.stringify(input.lines);
      db.prepare(
        `INSERT INTO track_lyrics_cache (
           track_id, source, is_synced, instrumental, raw_lyrics, synced_lines_json, fetched_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(track_id) DO UPDATE SET
           source = excluded.source,
           is_synced = excluded.is_synced,
           instrumental = excluded.instrumental,
           raw_lyrics = excluded.raw_lyrics,
           synced_lines_json = excluded.synced_lines_json,
           fetched_at = excluded.fetched_at`,
      ).run(
        input.trackId,
        input.source,
        input.isSynced ? 1 : 0,
        input.instrumental ? 1 : 0,
        input.rawLyrics,
        linesJson,
        now,
      );

      const saved = this.getCached(input.trackId);
      if (!saved) {
        throw new DatabaseError(
          `Failed to load cached lyrics after upsert for track ${input.trackId}`,
        );
      }
      return saved;
    },

    deleteCache(trackId: string): void {
      db.prepare('DELETE FROM track_lyrics_cache WHERE track_id = ?').run(
        trackId,
      );
    },
  };

  interface UserScrobbleSettingsRow {
    user_id: string;
    listenbrainz_enabled: number;
    listenbrainz_token: string | null;
    listenbrainz_base_url: string;
    last_scrobbled_at: string | null;
    last_error: string | null;
    updated_at: string;
  }

  interface ScrobbleQueueJoinedRow {
    id: string;
    user_id: string;
    track_id: string;
    listened_at_sec: number;
    payload_json: string;
    status: ScrobbleJobStatus;
    attempt_count: number;
    next_attempt_at: string;
    last_error: string | null;
    created_at: string;
    updated_at: string;
    track_title: string | null;
    artist_name: string | null;
    album_title: string | null;
  }

  function mapScrobbleQueueJoinedRow(
    row: ScrobbleQueueJoinedRow,
  ): ScrobbleQueueItem {
    return {
      id: row.id,
      userId: row.user_id,
      trackId: row.track_id,
      trackTitle: row.track_title ?? 'Unknown Track',
      artistName: row.artist_name ?? 'Unknown Artist',
      albumTitle: row.album_title ?? 'Unknown Album',
      listenedAtSec: row.listened_at_sec,
      status: row.status,
      attemptCount: row.attempt_count,
      nextAttemptAt: row.next_attempt_at,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  const scrobbling = {
    getSettingsWithSecret(
      userId: string,
      defaultBaseUrl = 'https://api.listenbrainz.org',
    ): {
      settings: UserScrobbleSettings;
      rawToken: string | null;
    } {
      const row = stmtCache
        .prepare<[string], UserScrobbleSettingsRow>(
          'SELECT * FROM user_scrobble_settings WHERE user_id = ?',
        )
        .get(userId);

      if (!row) {
        return {
          settings: {
            userId,
            listenbrainzEnabled: false,
            hasToken: false,
            listenbrainzBaseUrl: defaultBaseUrl,
            lastScrobbledAt: null,
            lastError: null,
            updatedAt: nowIso(),
          },
          rawToken: null,
        };
      }

      const rawToken =
        row.listenbrainz_token && row.listenbrainz_token.trim().length > 0
          ? row.listenbrainz_token.trim()
          : null;

      return {
        settings: {
          userId: row.user_id,
          listenbrainzEnabled: row.listenbrainz_enabled === 1,
          hasToken: Boolean(rawToken),
          listenbrainzBaseUrl: row.listenbrainz_base_url || defaultBaseUrl,
          lastScrobbledAt: row.last_scrobbled_at,
          lastError: row.last_error,
          updatedAt: row.updated_at,
        },
        rawToken,
      };
    },

    upsertSettings(
      userId: string,
      input: {
        listenbrainzEnabled?: boolean;
        listenbrainzToken?: string | null;
        listenbrainzBaseUrl?: string;
      },
      defaultBaseUrl = 'https://api.listenbrainz.org',
    ): UserScrobbleSettings {
      const current = this.getSettingsWithSecret(userId, defaultBaseUrl);
      const nextEnabled =
        input.listenbrainzEnabled ?? current.settings.listenbrainzEnabled;
      const nextToken =
        input.listenbrainzToken !== undefined
          ? input.listenbrainzToken && input.listenbrainzToken.trim().length > 0
            ? input.listenbrainzToken.trim()
            : null
          : current.rawToken;
      const nextBaseUrl =
        input.listenbrainzBaseUrl?.trim() ||
        current.settings.listenbrainzBaseUrl ||
        defaultBaseUrl;
      const now = nowIso();

      db.prepare(
        `INSERT INTO user_scrobble_settings (
           user_id, listenbrainz_enabled, listenbrainz_token, listenbrainz_base_url,
           last_scrobbled_at, last_error, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           listenbrainz_enabled = excluded.listenbrainz_enabled,
           listenbrainz_token = excluded.listenbrainz_token,
           listenbrainz_base_url = excluded.listenbrainz_base_url,
           updated_at = excluded.updated_at`,
      ).run(
        userId,
        nextEnabled ? 1 : 0,
        nextToken,
        nextBaseUrl,
        current.settings.lastScrobbledAt,
        current.settings.lastError,
        now,
      );

      return this.getSettingsWithSecret(userId, defaultBaseUrl).settings;
    },

    updateLastScrobbleStatus(
      userId: string,
      status: {
        lastScrobbledAt?: string | null;
        lastError?: string | null;
      },
    ): void {
      const current = this.getSettingsWithSecret(userId);
      const nextLastScrobbledAt =
        status.lastScrobbledAt !== undefined
          ? status.lastScrobbledAt
          : current.settings.lastScrobbledAt;
      const nextLastError =
        status.lastError !== undefined
          ? status.lastError
          : current.settings.lastError;
      const now = nowIso();

      db.prepare(
        `UPDATE user_scrobble_settings
         SET last_scrobbled_at = ?, last_error = ?, updated_at = ?
         WHERE user_id = ?`,
      ).run(nextLastScrobbledAt, nextLastError, now, userId);
    },

    getQueueItemById(id: string): ScrobbleQueueItem | null {
      const row = stmtCache
        .prepare<[string], ScrobbleQueueJoinedRow>(
          `SELECT
             sq.*,
             t.title AS track_title,
             ar.name AS artist_name,
             al.title AS album_title
           FROM scrobble_queue sq
           LEFT JOIN tracks t ON t.id = sq.track_id
           LEFT JOIN artists ar ON ar.id = t.primary_artist_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE sq.id = ?`,
        )
        .get(id);
      return row ? mapScrobbleQueueJoinedRow(row) : null;
    },

    enqueueScrobble(input: {
      userId: string;
      trackId: string;
      listenedAtSec: number;
      payload: Record<string, unknown>;
    }): ScrobbleQueueItem {
      const id = crypto.randomUUID();
      const now = nowIso();
      stmtCache
        .prepare<
          [string, string, string, number, string, string, string, string]
        >(
          `INSERT INTO scrobble_queue (
             id, user_id, track_id, listened_at_sec, payload_json,
             status, attempt_count, next_attempt_at, last_error, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, NULL, ?, ?)`,
        )
        .run(
          id,
          input.userId,
          input.trackId,
          Math.max(0, Math.floor(input.listenedAtSec)),
          JSON.stringify(input.payload),
          now,
          now,
          now,
        );

      const created = this.getQueueItemById(id);
      if (!created) {
        throw new DatabaseError(`Failed to load queued scrobble ${id}`);
      }
      return created;
    },

    listDuePendingJobs(
      userId?: string,
      limit = 25,
      ignoreBackoffDelay = false,
    ): Array<{
      id: string;
      userId: string;
      trackId: string;
      listenedAtSec: number;
      payload: Record<string, unknown>;
      attemptCount: number;
    }> {
      const now = nowIso();
      const rows = ignoreBackoffDelay
        ? userId
          ? db
              .prepare<[string, number], ScrobbleQueueJoinedRow>(
                `SELECT * FROM scrobble_queue
                 WHERE user_id = ?
                   AND status = 'pending'
                 ORDER BY created_at ASC
                 LIMIT ?`,
              )
              .all(userId, limit)
          : db
              .prepare<[number], ScrobbleQueueJoinedRow>(
                `SELECT * FROM scrobble_queue
                 WHERE status = 'pending'
                 ORDER BY created_at ASC
                 LIMIT ?`,
              )
              .all(limit)
        : userId
          ? db
              .prepare<[string, string, number], ScrobbleQueueJoinedRow>(
                `SELECT * FROM scrobble_queue
                 WHERE user_id = ?
                   AND status = 'pending'
                   AND next_attempt_at <= ?
                 ORDER BY created_at ASC
                 LIMIT ?`,
              )
              .all(userId, now, limit)
          : db
              .prepare<[string, number], ScrobbleQueueJoinedRow>(
                `SELECT * FROM scrobble_queue
                 WHERE status = 'pending'
                   AND next_attempt_at <= ?
                 ORDER BY created_at ASC
                 LIMIT ?`,
              )
              .all(now, limit);

      return rows.map((row) => {
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(row.payload_json) as Record<string, unknown>;
        } catch {
          payload = {};
        }
        return {
          id: row.id,
          userId: row.user_id,
          trackId: row.track_id,
          listenedAtSec: row.listened_at_sec,
          payload,
          attemptCount: row.attempt_count,
        };
      });
    },

    markJobSent(jobId: string): void {
      const now = nowIso();
      db.prepare(
        `UPDATE scrobble_queue
         SET status = 'sent',
             attempt_count = attempt_count + 1,
             last_error = NULL,
             updated_at = ?
         WHERE id = ?`,
      ).run(now, jobId);
    },

    markJobRetryOrFailed(
      jobId: string,
      errorMessage: string,
      nextAttemptAtIso: string,
      maxAttempts = 8,
    ): void {
      const row = db
        .prepare<[string], { attempt_count: number }>(
          'SELECT attempt_count FROM scrobble_queue WHERE id = ?',
        )
        .get(jobId);
      const nextCount = (row?.attempt_count ?? 0) + 1;
      const nextStatus: ScrobbleJobStatus =
        nextCount >= maxAttempts ? 'failed' : 'pending';
      const now = nowIso();

      db.prepare(
        `UPDATE scrobble_queue
         SET status = ?,
             attempt_count = ?,
             next_attempt_at = ?,
             last_error = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        nextStatus,
        nextCount,
        nextAttemptAtIso,
        errorMessage.slice(0, 500),
        now,
        jobId,
      );
    },

    getCountsForUser(userId: string): {
      pending: number;
      sent: number;
      failed: number;
    } {
      const rows = db
        .prepare<[string], { status: ScrobbleJobStatus; cnt: number }>(
          `SELECT status, COUNT(*) AS cnt
           FROM scrobble_queue
           WHERE user_id = ?
           GROUP BY status`,
        )
        .all(userId);
      const counts = { pending: 0, sent: 0, failed: 0 };
      for (const r of rows) {
        if (r.status === 'pending') counts.pending = r.cnt;
        else if (r.status === 'sent') counts.sent = r.cnt;
        else if (r.status === 'failed') counts.failed = r.cnt;
      }
      return counts;
    },

    listRecentForUser(userId: string, limit = 25): ScrobbleQueueItem[] {
      const rows = stmtCache
        .prepare<[string, number], ScrobbleQueueJoinedRow>(
          `SELECT
             sq.*,
             t.title AS track_title,
             ar.name AS artist_name,
             al.title AS album_title
           FROM scrobble_queue sq
           LEFT JOIN tracks t ON t.id = sq.track_id
           LEFT JOIN artists ar ON ar.id = t.primary_artist_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE sq.user_id = ?
           ORDER BY sq.created_at DESC
           LIMIT ?`,
        )
        .all(userId, limit);

      return rows.map(mapScrobbleQueueJoinedRow);
    },
  };

  const stats = {
    getListeningStats(
      userId: string,
      options?: { range?: StatsRange; year?: number },
    ): ListeningStatsResponse {
      const range: StatsRange = options?.range ?? 'all';
      let minIsoDate: string | null = null;
      const nowMs = Date.now();
      if (range === '7d') {
        minIsoDate = new Date(nowMs - 7 * 86_400_000).toISOString();
      } else if (range === '30d') {
        minIsoDate = new Date(nowMs - 30 * 86_400_000).toISOString();
      } else if (range === '90d') {
        minIsoDate = new Date(nowMs - 90 * 86_400_000).toISOString();
      } else if (range === '365d') {
        minIsoDate = new Date(nowMs - 365 * 86_400_000).toISOString();
      }

      const rangeParams: Array<string | number> = [userId];
      let rangeClause =
        'ph.user_id = ? AND t.deleted_at IS NULL AND l.is_enabled = 1';
      if (minIsoDate !== null) {
        rangeClause += ' AND ph.played_at >= ?';
        rangeParams.push(minIsoDate);
      }

      // 1. Overview stats
      const overviewRow = db
        .prepare(
          `SELECT
             COUNT(*) AS total_plays,
             COALESCE(SUM(CASE WHEN ph.completed = 1 THEN 1 ELSE 0 END), 0) AS completed_plays,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms,
             COUNT(DISTINCT ph.track_id) AS unique_tracks,
             COUNT(DISTINCT t.primary_artist_id) AS unique_artists,
             COUNT(DISTINCT t.album_id) AS unique_albums,
             COUNT(DISTINCT substr(ph.played_at, 1, 10)) AS active_days
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE ${rangeClause}`,
        )
        .get(...rangeParams) as
        | {
            total_plays: number;
            completed_plays: number;
            total_listen_ms: number;
            unique_tracks: number;
            unique_artists: number;
            unique_albums: number;
            active_days: number;
          }
        | undefined;

      // 2. Top Tracks
      const topTrackRows = db
        .prepare(
          `SELECT
             t.*,
             COALESCE(ar.name, 'Unknown Artist') AS artist_name,
             COALESCE(al.title, 'Unknown Album') AS album_title,
             COUNT(*) AS play_count,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms,
             MAX(ph.played_at) AS last_played_at
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           LEFT JOIN artists ar ON ar.id = t.primary_artist_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE ${rangeClause}
           GROUP BY t.id
           ORDER BY play_count DESC, total_listen_ms DESC, t.title ASC
           LIMIT 15`,
        )
        .all(...rangeParams) as Array<
        TrackRow & {
          artist_name: string;
          album_title: string;
          play_count: number;
          total_listen_ms: number;
          last_played_at: string;
        }
      >;

      const topTracks: TopTrackStat[] = topTrackRows.map((row) => ({
        track: mapTrackRow(row),
        artistName: row.artist_name,
        albumTitle: row.album_title,
        playCount: row.play_count,
        totalListenMs: row.total_listen_ms,
        lastPlayedAt: row.last_played_at,
      }));

      // 3. Top Artists
      const topArtistRows = db
        .prepare(
          `SELECT
             ar.*,
             COUNT(*) AS play_count,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms,
             COUNT(DISTINCT t.id) AS unique_tracks_played
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           INNER JOIN artists ar ON ar.id = t.primary_artist_id
           WHERE ${rangeClause}
           GROUP BY ar.id
           ORDER BY play_count DESC, total_listen_ms DESC, ar.name ASC
           LIMIT 15`,
        )
        .all(...rangeParams) as Array<
        ArtistRow & {
          play_count: number;
          total_listen_ms: number;
          unique_tracks_played: number;
        }
      >;

      const topArtists: TopArtistStat[] = topArtistRows.map((row) => ({
        artist: mapArtistRow(row),
        playCount: row.play_count,
        totalListenMs: row.total_listen_ms,
        uniqueTracksPlayed: row.unique_tracks_played,
      }));

      // 4. Top Genres
      const topGenreRows = db
        .prepare(
          `SELECT
             g.name AS genre_name,
             COUNT(*) AS play_count,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           INNER JOIN track_genres tg ON tg.track_id = t.id
           INNER JOIN genres g ON g.id = tg.genre_id
           WHERE ${rangeClause}
           GROUP BY g.id
           ORDER BY play_count DESC, total_listen_ms DESC, g.name ASC
           LIMIT 12`,
        )
        .all(...rangeParams) as Array<{
        genre_name: string;
        play_count: number;
        total_listen_ms: number;
      }>;

      const topGenres: TopGenreStat[] = topGenreRows.map((row) => ({
        genreName: row.genre_name,
        playCount: row.play_count,
        totalListenMs: row.total_listen_ms,
      }));

      // 5. Activity by month (YYYY-MM)
      const monthRows = db
        .prepare(
          `SELECT
             substr(ph.played_at, 1, 7) AS month_key,
             COUNT(*) AS play_count,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE ${rangeClause}
           GROUP BY month_key
           ORDER BY month_key ASC
           LIMIT 24`,
        )
        .all(...rangeParams) as Array<{
        month_key: string;
        play_count: number;
        total_listen_ms: number;
      }>;

      const activityByMonth: MonthlyListenStat[] = monthRows.map((row) => ({
        month: row.month_key,
        playCount: row.play_count,
        totalListenMs: row.total_listen_ms,
      }));

      // 6. Hour of day distribution (0..23)
      const hourRows = db
        .prepare(
          `SELECT
             CAST(substr(ph.played_at, 12, 2) AS INTEGER) AS hour_utc,
             COUNT(*) AS play_count
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE ${rangeClause}
           GROUP BY hour_utc`,
        )
        .all(...rangeParams) as Array<{
        hour_utc: number;
        play_count: number;
      }>;
      const hourMap = new Map<number, number>();
      for (const r of hourRows) {
        if (
          Number.isInteger(r.hour_utc) &&
          r.hour_utc >= 0 &&
          r.hour_utc <= 23
        ) {
          hourMap.set(r.hour_utc, r.play_count);
        }
      }
      const hourOfDayDistribution: HourlyListenStat[] = [];
      for (let h = 0; h < 24; h += 1) {
        hourOfDayDistribution.push({
          hour: h,
          playCount: hourMap.get(h) ?? 0,
        });
      }

      // 7. Year in Review
      const yearRows = db
        .prepare<[string], { yr: number }>(
          `SELECT DISTINCT CAST(substr(ph.played_at, 1, 4) AS INTEGER) AS yr
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
           ORDER BY yr DESC`,
        )
        .all(userId);
      const currentYear = new Date().getUTCFullYear();
      const availableYears =
        yearRows.length > 0
          ? yearRows
              .map((r) => r.yr)
              .filter((y) => Number.isInteger(y) && y >= 1970 && y <= 2100)
          : [currentYear];
      const selectedYear = options?.year ?? availableYears[0] ?? currentYear;
      const yearStartIso = `${String(selectedYear)}-01-01T00:00:00.000Z`;
      const yearEndIso = `${String(selectedYear + 1)}-01-01T00:00:00.000Z`;

      const yrOverview = stmtCache
        .prepare<
          [string, string, string],
          {
            total_plays: number;
            total_listen_ms: number;
            active_days: number;
            unique_tracks: number;
            unique_artists: number;
          }
        >(
          `SELECT
             COUNT(*) AS total_plays,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms,
             COUNT(DISTINCT substr(ph.played_at, 1, 10)) AS active_days,
             COUNT(DISTINCT ph.track_id) AS unique_tracks,
             COUNT(DISTINCT t.primary_artist_id) AS unique_artists
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND ph.played_at >= ?
             AND ph.played_at < ?`,
        )
        .get(userId, yearStartIso, yearEndIso);

      const yrTopArtistRow = stmtCache
        .prepare<
          [string, string, string],
          ArtistRow & {
            play_count: number;
            total_listen_ms: number;
            unique_tracks_played: number;
          }
        >(
          `SELECT
             ar.*,
             COUNT(*) AS play_count,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms,
             COUNT(DISTINCT t.id) AS unique_tracks_played
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           INNER JOIN artists ar ON ar.id = t.primary_artist_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND ph.played_at >= ?
             AND ph.played_at < ?
           GROUP BY ar.id
           ORDER BY play_count DESC, total_listen_ms DESC
           LIMIT 1`,
        )
        .get(userId, yearStartIso, yearEndIso);

      const yrTopTrackRow = stmtCache
        .prepare<
          [string, string, string],
          TrackRow & {
            artist_name: string;
            album_title: string;
            play_count: number;
            total_listen_ms: number;
            last_played_at: string;
          }
        >(
          `SELECT
             t.*,
             COALESCE(ar.name, 'Unknown Artist') AS artist_name,
             COALESCE(al.title, 'Unknown Album') AS album_title,
             COUNT(*) AS play_count,
             COALESCE(SUM(CASE WHEN ph.position_ms > 0 THEN ph.position_ms ELSE t.duration_ms END), 0) AS total_listen_ms,
             MAX(ph.played_at) AS last_played_at
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           LEFT JOIN artists ar ON ar.id = t.primary_artist_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND ph.played_at >= ?
             AND ph.played_at < ?
           GROUP BY t.id
           ORDER BY play_count DESC, total_listen_ms DESC
           LIMIT 1`,
        )
        .get(userId, yearStartIso, yearEndIso);

      const yrTopGenreRow = stmtCache
        .prepare<[string, string, string], { genre_name: string; cnt: number }>(
          `SELECT g.name AS genre_name, COUNT(*) AS cnt
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           INNER JOIN track_genres tg ON tg.track_id = t.id
           INNER JOIN genres g ON g.id = tg.genre_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND ph.played_at >= ?
             AND ph.played_at < ?
           GROUP BY g.id
           ORDER BY cnt DESC, g.name ASC
           LIMIT 1`,
        )
        .get(userId, yearStartIso, yearEndIso);

      const yrPeakMonthRow = stmtCache
        .prepare<[string, string, string], { month_key: string; cnt: number }>(
          `SELECT substr(ph.played_at, 1, 7) AS month_key, COUNT(*) AS cnt
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND ph.played_at >= ?
             AND ph.played_at < ?
           GROUP BY month_key
           ORDER BY cnt DESC, month_key DESC
           LIMIT 1`,
        )
        .get(userId, yearStartIso, yearEndIso);

      const yearInReview: YearInReviewStat = {
        year: selectedYear,
        availableYears,
        totalPlays: yrOverview?.total_plays ?? 0,
        totalListenMs: yrOverview?.total_listen_ms ?? 0,
        activeDays: yrOverview?.active_days ?? 0,
        uniqueTracks: yrOverview?.unique_tracks ?? 0,
        uniqueArtists: yrOverview?.unique_artists ?? 0,
        topArtist: yrTopArtistRow
          ? {
              artist: mapArtistRow(yrTopArtistRow),
              playCount: yrTopArtistRow.play_count,
              totalListenMs: yrTopArtistRow.total_listen_ms,
              uniqueTracksPlayed: yrTopArtistRow.unique_tracks_played,
            }
          : null,
        topTrack: yrTopTrackRow
          ? {
              track: mapTrackRow(yrTopTrackRow),
              artistName: yrTopTrackRow.artist_name,
              albumTitle: yrTopTrackRow.album_title,
              playCount: yrTopTrackRow.play_count,
              totalListenMs: yrTopTrackRow.total_listen_ms,
              lastPlayedAt: yrTopTrackRow.last_played_at,
            }
          : null,
        topGenre: yrTopGenreRow?.genre_name ?? null,
        peakMonth: yrPeakMonthRow?.month_key ?? null,
      };

      return {
        range,
        overview: {
          totalPlays: overviewRow?.total_plays ?? 0,
          completedPlays: overviewRow?.completed_plays ?? 0,
          totalListenMs: overviewRow?.total_listen_ms ?? 0,
          uniqueTracks: overviewRow?.unique_tracks ?? 0,
          uniqueArtists: overviewRow?.unique_artists ?? 0,
          uniqueAlbums: overviewRow?.unique_albums ?? 0,
          activeDays: overviewRow?.active_days ?? 0,
        },
        topTracks,
        topArtists,
        topGenres,
        activityByMonth,
        hourOfDayDistribution,
        yearInReview,
      };
    },

    countActiveTracks(): number {
      const row = stmtCache
        .prepare<[], { cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.deleted_at IS NULL AND l.is_enabled = 1`,
        )
        .get();
      return row?.cnt ?? 0;
    },

    getServerMetricsSummary(): ServerMetricsSummary {
      const scalarCounts = stmtCache
        .prepare<
          [],
          {
            users_count: number;
            libraries_count: number;
            scan_runs_count: number;
          }
        >(
          `SELECT
             (SELECT COUNT(*) FROM users) AS users_count,
             (SELECT COUNT(*) FROM libraries) AS libraries_count,
             (SELECT COUNT(*) FROM scan_runs) AS scan_runs_count`,
        )
        .get();

      const trackAlbumCounts = stmtCache
        .prepare<[], { active_tracks_count: number; albums_count: number }>(
          `SELECT
             COUNT(*) AS active_tracks_count,
             COUNT(DISTINCT t.album_id) AS albums_count
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.deleted_at IS NULL AND l.is_enabled = 1`,
        )
        .get();

      const artistsCount =
        stmtCache
          .prepare<[], { cnt: number }>(
            `SELECT COUNT(*) AS cnt
             FROM (
               SELECT t.primary_artist_id AS artist_id
               FROM tracks t
               JOIN libraries l ON l.id = t.library_id
               WHERE t.deleted_at IS NULL
                 AND l.is_enabled = 1
                 AND t.primary_artist_id IS NOT NULL
               UNION
               SELECT ta.artist_id AS artist_id
               FROM track_artists ta
               JOIN tracks t ON t.id = ta.track_id
               JOIN libraries l ON l.id = t.library_id
               WHERE t.deleted_at IS NULL
                 AND l.is_enabled = 1
             )`,
          )
          .get()?.cnt ?? 0;

      return {
        usersCount: scalarCounts?.users_count ?? 0,
        librariesCount: scalarCounts?.libraries_count ?? 0,
        activeTracksCount: trackAlbumCounts?.active_tracks_count ?? 0,
        albumsCount: trackAlbumCounts?.albums_count ?? 0,
        artistsCount,
        scanRunsCount: scalarCounts?.scan_runs_count ?? 0,
      };
    },
  };

  interface UserAudioPresetRow {
    id: string;
    user_id: string;
    name: string;
    base_preset_id: BuiltInAudioPresetId;
    definition_json: string;
    created_at: string;
    updated_at: string;
  }

  function mapUserAudioPresetRow(row: UserAudioPresetRow): CustomAudioPreset {
    let parsedDef: AudioEffectPresetDefinition;
    try {
      const raw: unknown = JSON.parse(row.definition_json);
      const checked = AudioEffectPresetDefinitionSchema.safeParse(raw);
      if (checked.success) {
        parsedDef = normalizeAudioPresetDefinition({
          ...checked.data,
          name: row.name,
        });
      } else {
        parsedDef = normalizeAudioPresetDefinition({
          presetId: row.base_preset_id,
          name: row.name,
        });
      }
    } catch {
      parsedDef = normalizeAudioPresetDefinition({
        presetId: row.base_preset_id,
        name: row.name,
      });
    }

    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      basePresetId: row.base_preset_id,
      definition: parsedDef,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  const audioPresets = {
    listByUser(userId: string): CustomAudioPreset[] {
      const rows = db
        .prepare<[string], UserAudioPresetRow>(
          `SELECT id, user_id, name, base_preset_id, definition_json, created_at, updated_at
           FROM user_audio_presets
           WHERE user_id = ?
           ORDER BY updated_at DESC, created_at DESC`,
        )
        .all(userId);
      return rows.map(mapUserAudioPresetRow);
    },

    getById(id: string): CustomAudioPreset {
      const row = db
        .prepare<[string], UserAudioPresetRow>(
          `SELECT id, user_id, name, base_preset_id, definition_json, created_at, updated_at
           FROM user_audio_presets
           WHERE id = ?`,
        )
        .get(id);
      if (!row) {
        throw new NotFoundError(`Custom audio preset not found: ${id}`);
      }
      return mapUserAudioPresetRow(row);
    },

    getByIdForUser(id: string, userId: string): CustomAudioPreset {
      const row = db
        .prepare<[string, string], UserAudioPresetRow>(
          `SELECT id, user_id, name, base_preset_id, definition_json, created_at, updated_at
           FROM user_audio_presets
           WHERE id = ? AND user_id = ?`,
        )
        .get(id, userId);
      if (!row) {
        throw new NotFoundError(`Custom audio preset not found: ${id}`);
      }
      return mapUserAudioPresetRow(row);
    },

    create(params: {
      userId: string;
      name: string;
      definition: AudioEffectPresetDefinition;
    }): CustomAudioPreset {
      const cleanName = params.name.trim();
      if (!cleanName) {
        throw new ValidationError('Preset name is required');
      }
      const normalized = normalizeAudioPresetDefinition({
        ...params.definition,
        name: cleanName,
      });
      const id = generateId();
      const now = nowIso();
      try {
        db.prepare(
          `INSERT INTO user_audio_presets (
             id, user_id, name, base_preset_id, definition_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          params.userId,
          cleanName,
          normalized.presetId,
          JSON.stringify(normalized),
          now,
          now,
        );
      } catch (err) {
        throw new DatabaseError('Failed to save custom audio preset', {
          cause: err,
        });
      }
      return this.getById(id);
    },

    update(params: {
      id: string;
      actorUserId: string;
      name?: string | undefined;
      definition?: AudioEffectPresetDefinition | undefined;
    }): CustomAudioPreset {
      const existing = this.getById(params.id);
      if (existing.userId !== params.actorUserId) {
        throw new ForbiddenError(
          'You can only modify your own custom audio presets',
        );
      }
      const nextName =
        params.name !== undefined ? params.name.trim() : existing.name;
      if (!nextName) {
        throw new ValidationError('Preset name cannot be empty');
      }
      const rawDef = params.definition ?? existing.definition;
      const normalized = normalizeAudioPresetDefinition({
        ...rawDef,
        name: nextName,
      });
      const now = nowIso();
      db.prepare(
        `UPDATE user_audio_presets
         SET name = ?, base_preset_id = ?, definition_json = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        nextName,
        normalized.presetId,
        JSON.stringify(normalized),
        now,
        params.id,
      );
      return this.getById(params.id);
    },

    delete(params: { id: string; actorUserId: string }): void {
      const existing = this.getById(params.id);
      if (existing.userId !== params.actorUserId) {
        throw new ForbiddenError(
          'You can only delete your own custom audio presets',
        );
      }
      db.prepare('DELETE FROM user_audio_presets WHERE id = ?').run(params.id);
    },
  };
  return {
    lyrics,
    scrobbling,
    stats,
    audioPresets,
  };
}
