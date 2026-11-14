import {
  type AiRankedLibraryQuery,
  AiRankedLibraryQuerySchema,
  type AlbumRadioResponse,
  type BuildMixItem,
  type BuildMixRequest,
  BuildMixRequestSchema,
  type BuildMixResponse,
  DatabaseError,
  type MusicalKey,
  type MusicalScale,
  NotFoundError,
  type RadioTrackItem,
  type SimilarTrackItem,
  type SmartPlaylist,
  type SmartPlaylistCondition,
  type SmartPlaylistNumericOperator,
  type SmartPlaylistRules,
  SmartPlaylistRulesSchema,
  type Track,
  type TrackAudioFeatures,
  type TrackRadioResponse,
  type UserTrackRating,
  ValidationError,
} from '@sonora/core';
import type { SqliteDatabase } from '../index.js';
import type { createCatalogAndPlaylistRepositories } from './catalog-playlist-repos.js';

type CatalogRepo = ReturnType<
  typeof createCatalogAndPlaylistRepositories
>['catalog'];
import {
  escapeSqlLike,
  nowIso,
  generateId,
  type TrackRow,
  type TrackAudioFeaturesRow,
  mapTrackRow,
  mapTrackAudioFeaturesRow,
  type UpsertTrackAudioFeaturesInput,
} from './shared.js';

export function createDiscoveryRepositories(
  db: SqliteDatabase,
  catalog: CatalogRepo,
) {
  function computeCosineSimilarity(a: number[], b: number[]): number {
    const len = Math.min(a.length, b.length);
    if (len === 0) {
      return 0;
    }
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < len; i++) {
      const va = a[i] ?? 0;
      const vb = b[i] ?? 0;
      dot += va * vb;
      normA += va * va;
      normB += vb * vb;
    }
    if (normA <= 1e-12 || normB <= 1e-12) {
      return 0;
    }
    const rawCos = dot / (Math.sqrt(normA) * Math.sqrt(normB));
    // Map [-1, 1] cosine into [0, 1] similarity range
    return Math.max(0, Math.min(1, (rawCos + 1) / 2));
  }

  const PITCH_CLASS_ORDER: readonly MusicalKey[] = [
    'C',
    'C#',
    'D',
    'D#',
    'E',
    'F',
    'F#',
    'G',
    'G#',
    'A',
    'A#',
    'B',
  ];

  function areKeysHarmonicallyCompatible(
    keyA: MusicalKey | null,
    scaleA: MusicalScale | null,
    keyB: MusicalKey | null,
    scaleB: MusicalScale | null,
  ): { compatible: boolean; reason: string | null } {
    if (!keyA || !scaleA || !keyB || !scaleB) {
      return { compatible: false, reason: null };
    }
    if (keyA === keyB && scaleA === scaleB) {
      return {
        compatible: true,
        reason: `Identical key (${keyB} ${scaleB})`,
      };
    }
    const idxA = PITCH_CLASS_ORDER.indexOf(keyA);
    const idxB = PITCH_CLASS_ORDER.indexOf(keyB);
    if (idxA === -1 || idxB === -1) {
      return { compatible: false, reason: null };
    }
    // Relative major/minor (e.g. A minor <-> C major: minor + 3 semitones = major)
    if (scaleA === 'minor' && scaleB === 'major' && (idxA + 3) % 12 === idxB) {
      return {
        compatible: true,
        reason: `Relative major key (${keyB} ${scaleB})`,
      };
    }
    if (scaleA === 'major' && scaleB === 'minor' && (idxB + 3) % 12 === idxA) {
      return {
        compatible: true,
        reason: `Relative minor key (${keyB} ${scaleB})`,
      };
    }
    // Perfect fifth / fourth neighbor on Circle of Fifths (7 or 5 semitones, same scale)
    const diff = (idxB - idxA + 12) % 12;
    if (scaleA === scaleB && (diff === 5 || diff === 7)) {
      return {
        compatible: true,
        reason: `Harmonic fifth neighbor (${keyB} ${scaleB})`,
      };
    }
    return { compatible: false, reason: null };
  }

  const audioFeatures = {
    upsertFeatures(input: UpsertTrackAudioFeaturesInput): TrackAudioFeatures {
      const now = nowIso();
      const status = input.status ?? 'completed';
      const analyzedAt = status === 'completed' ? now : null;
      const embeddingJson = JSON.stringify(input.embedding ?? []);

      db.prepare(
        `INSERT INTO track_audio_features (
           track_id, file_hash_sha256, status, analyzer_backend,
           bpm, musical_key, musical_scale, key_strength,
           loudness_lufs, dynamic_range_db,
           danceability, energy, valence, acousticness, spectral_centroid_hz,
           embedding_json, error_message, analyzed_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(track_id) DO UPDATE SET
           file_hash_sha256 = excluded.file_hash_sha256,
           status = excluded.status,
           analyzer_backend = excluded.analyzer_backend,
           bpm = excluded.bpm,
           musical_key = excluded.musical_key,
           musical_scale = excluded.musical_scale,
           key_strength = excluded.key_strength,
           loudness_lufs = excluded.loudness_lufs,
           dynamic_range_db = excluded.dynamic_range_db,
           danceability = excluded.danceability,
           energy = excluded.energy,
           valence = excluded.valence,
           acousticness = excluded.acousticness,
           spectral_centroid_hz = excluded.spectral_centroid_hz,
           embedding_json = excluded.embedding_json,
           error_message = excluded.error_message,
           analyzed_at = excluded.analyzed_at,
           updated_at = excluded.updated_at`,
      ).run(
        input.trackId,
        input.fileHashSha256,
        status,
        input.analyzerBackend ?? 'sonora-dsp-v1',
        input.bpm ?? null,
        input.musicalKey ?? null,
        input.musicalScale ?? null,
        input.keyStrength ?? null,
        input.loudnessLufs ?? null,
        input.dynamicRangeDb ?? null,
        input.danceability ?? null,
        input.energy ?? null,
        input.valence ?? null,
        input.acousticness ?? null,
        input.spectralCentroidHz ?? null,
        embeddingJson,
        input.errorMessage ?? null,
        analyzedAt,
        now,
      );

      const saved = this.getByTrackId(input.trackId);
      if (!saved) {
        throw new DatabaseError(
          `Failed to load track_audio_features after upsert for ${input.trackId}`,
        );
      }
      return saved;
    },

    markFailed(
      trackId: string,
      fileHashSha256: string,
      errorMessage: string,
      analyzerBackend = 'sonora-dsp-v1',
    ): TrackAudioFeatures {
      return this.upsertFeatures({
        trackId,
        fileHashSha256,
        status: 'failed',
        analyzerBackend,
        errorMessage,
        embedding: [],
      });
    },

    getByTrackId(trackId: string): TrackAudioFeatures | null {
      const row = db
        .prepare<[string], TrackAudioFeaturesRow>(
          'SELECT * FROM track_audio_features WHERE track_id = ?',
        )
        .get(trackId);
      return row ? mapTrackAudioFeaturesRow(row) : null;
    },

    getByTrackIds(
      trackIds: readonly string[],
    ): Map<string, TrackAudioFeatures> {
      const result = new Map<string, TrackAudioFeatures>();
      if (trackIds.length === 0) {
        return result;
      }
      const uniqueIds = Array.from(new Set(trackIds));
      const chunkSize = 400;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(', ');
        const rows = db
          .prepare<string[], TrackAudioFeaturesRow>(
            `SELECT * FROM track_audio_features WHERE track_id IN (${placeholders})`,
          )
          .all(...chunk);
        for (const row of rows) {
          result.set(row.track_id, mapTrackAudioFeaturesRow(row));
        }
      }
      return result;
    },

    listTracksNeedingAnalysis(limit = 500): Track[] {
      const rows = db
        .prepare<[number], TrackRow>(
          `SELECT t.*
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           LEFT JOIN track_audio_features taf ON taf.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND (
               taf.track_id IS NULL
               OR taf.status IN ('pending', 'processing')
               OR taf.file_hash_sha256 != t.file_hash_sha256
             )
           ORDER BY t.created_at ASC
           LIMIT ?`,
        )
        .all(limit);
      return rows.map(mapTrackRow);
    },

    getCounts(): {
      totalTracks: number;
      analyzedTracks: number;
      pendingTracks: number;
      failedTracks: number;
    } {
      const totalRow = db
        .prepare<[], { cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1`,
        )
        .get();
      const analyzedRow = db
        .prepare<[], { cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           JOIN track_audio_features taf ON taf.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND taf.status = 'completed'
             AND taf.file_hash_sha256 = t.file_hash_sha256`,
        )
        .get();
      const failedRow = db
        .prepare<[], { cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM tracks t
           JOIN libraries l ON l.id = t.library_id
           JOIN track_audio_features taf ON taf.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1
             AND taf.status = 'failed'
             AND taf.file_hash_sha256 = t.file_hash_sha256`,
        )
        .get();

      const totalTracks = totalRow?.cnt ?? 0;
      const analyzedTracks = analyzedRow?.cnt ?? 0;
      const failedTracks = failedRow?.cnt ?? 0;
      const pendingTracks = Math.max(
        0,
        totalTracks - analyzedTracks - failedTracks,
      );

      return {
        totalTracks,
        analyzedTracks,
        pendingTracks,
        failedTracks,
      };
    },

    findSimilarTracks(
      seedTrackId: string,
      limit = 10,
    ): {
      seedTrack: Track;
      seedFeatures: TrackAudioFeatures;
      items: SimilarTrackItem[];
    } {
      const seedTrack = catalog.getActiveEnabledTrackById(seedTrackId);
      const seedFeatures = this.getByTrackId(seedTrackId);
      if (!seedFeatures || seedFeatures.status !== 'completed') {
        throw new NotFoundError(
          `Audio features not yet available for track ${seedTrackId}`,
        );
      }

      const candidateRows = db
        .prepare<[string], TrackAudioFeaturesRow>(
          `SELECT taf.*
           FROM track_audio_features taf
           JOIN tracks t ON t.id = taf.track_id
           JOIN libraries l ON l.id = t.library_id
           WHERE taf.track_id != ?
             AND taf.status = 'completed'
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1`,
        )
        .all(seedTrackId);

      const candidateTracks = catalog.getActiveEnabledTracksByIds(
        candidateRows.map((r) => r.track_id),
      );
      const scored: SimilarTrackItem[] = [];

      for (const row of candidateRows) {
        const candidateFeatures = mapTrackAudioFeaturesRow(row);
        const candidateTrack = candidateTracks.get(candidateFeatures.trackId);
        if (!candidateTrack) {
          continue;
        }

        const embedSim = computeCosineSimilarity(
          seedFeatures.embedding,
          candidateFeatures.embedding,
        );

        const reasons: string[] = [];
        let bonus = 0;

        // Tempo proximity check
        if (seedFeatures.bpm !== null && candidateFeatures.bpm !== null) {
          const bpmDiff = Math.abs(seedFeatures.bpm - candidateFeatures.bpm);
          const halfOrDoubleDiff = Math.min(
            Math.abs(seedFeatures.bpm * 2 - candidateFeatures.bpm),
            Math.abs(seedFeatures.bpm - candidateFeatures.bpm * 2),
          );
          if (bpmDiff <= 8) {
            bonus += 0.06;
            reasons.push(
              `Matching tempo (${String(Math.round(candidateFeatures.bpm))} BPM)`,
            );
          } else if (halfOrDoubleDiff <= 8) {
            bonus += 0.03;
            reasons.push(
              `Half/double tempo harmonic (${String(Math.round(candidateFeatures.bpm))} BPM)`,
            );
          }
        }

        // Harmonic key compatibility check
        const keyCheck = areKeysHarmonicallyCompatible(
          seedFeatures.musicalKey,
          seedFeatures.musicalScale,
          candidateFeatures.musicalKey,
          candidateFeatures.musicalScale,
        );
        if (keyCheck.compatible && keyCheck.reason) {
          bonus += 0.05;
          reasons.push(keyCheck.reason);
        }

        // Energy & Danceability proximity check
        if (
          seedFeatures.energy !== null &&
          candidateFeatures.energy !== null &&
          seedFeatures.danceability !== null &&
          candidateFeatures.danceability !== null
        ) {
          const moodDist =
            Math.abs(seedFeatures.energy - candidateFeatures.energy) +
            Math.abs(
              seedFeatures.danceability - candidateFeatures.danceability,
            );
          if (moodDist <= 0.25) {
            bonus += 0.04;
            reasons.push('Close energy & danceability profile');
          }
        }

        if (reasons.length === 0) {
          reasons.push('Acoustic & spectral embedding match');
        }

        const similarityScore = Number(
          Math.min(1, embedSim * 0.85 + bonus).toFixed(4),
        );

        scored.push({
          track: candidateTrack,
          features: candidateFeatures,
          similarityScore,
          matchReasons: reasons,
        });
      }

      scored.sort((a, b) => b.similarityScore - a.similarityScore);

      return {
        seedTrack,
        seedFeatures,
        items: scored.slice(0, Math.max(1, limit)),
      };
    },
  };

  interface UserTrackRatingRow {
    user_id: string;
    track_id: string;
    rating: number;
    updated_at: string;
  }

  function mapUserTrackRatingRow(row: UserTrackRatingRow): UserTrackRating {
    return {
      userId: row.user_id,
      trackId: row.track_id,
      rating: row.rating,
      updatedAt: row.updated_at,
    };
  }

  const ratings = {
    setTrackRating(
      userId: string,
      trackId: string,
      rating: number | null,
    ): UserTrackRating | null {
      // Ensure track exists and is enabled
      catalog.getActiveEnabledTrackById(trackId);
      if (rating === null) {
        db.prepare(
          'DELETE FROM user_track_ratings WHERE user_id = ? AND track_id = ?',
        ).run(userId, trackId);
        return null;
      }
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new ValidationError('Rating must be an integer between 1 and 5');
      }
      const now = nowIso();
      db.prepare(
        `INSERT INTO user_track_ratings (user_id, track_id, rating, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, track_id) DO UPDATE SET
           rating = excluded.rating,
           updated_at = excluded.updated_at`,
      ).run(userId, trackId, rating, now);
      return this.getTrackRating(userId, trackId);
    },

    getTrackRating(userId: string, trackId: string): UserTrackRating | null {
      const row = db
        .prepare<[string, string], UserTrackRatingRow>(
          'SELECT * FROM user_track_ratings WHERE user_id = ? AND track_id = ?',
        )
        .get(userId, trackId);
      return row ? mapUserTrackRatingRow(row) : null;
    },

    listUserRatings(userId: string): UserTrackRating[] {
      const rows = db
        .prepare<[string], UserTrackRatingRow>(
          'SELECT * FROM user_track_ratings WHERE user_id = ? ORDER BY updated_at DESC',
        )
        .all(userId);
      return rows.map(mapUserTrackRatingRow);
    },
  };

  interface SmartPlaylistRow {
    id: string;
    owner_user_id: string;
    name: string;
    description: string | null;
    is_public: number;
    rules_json: string;
    created_at: string;
    updated_at: string;
  }

  function mapSmartPlaylistRow(row: SmartPlaylistRow): SmartPlaylist {
    let parsedRules: SmartPlaylistRules;
    try {
      parsedRules = SmartPlaylistRulesSchema.parse(JSON.parse(row.rules_json));
    } catch {
      parsedRules = {
        version: 1,
        match: 'all',
        conditions: [{ field: 'rating', operator: 'gte', value: 0 }],
        sortBy: 'recently_added',
        limit: 50,
      };
    }
    return {
      id: row.id,
      ownerUserId: row.owner_user_id,
      name: row.name,
      description: row.description,
      isPublic: row.is_public === 1,
      rules: parsedRules,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function compileNumericRuleSql(
    columnExpr: string,
    operator: SmartPlaylistNumericOperator,
    value: number,
    valueTo: number | undefined,
    params: unknown[],
  ): string {
    switch (operator) {
      case 'eq':
        params.push(value);
        return `${columnExpr} = ?`;
      case 'neq':
        params.push(value);
        return `${columnExpr} != ?`;
      case 'gt':
        params.push(value);
        return `${columnExpr} > ?`;
      case 'gte':
        params.push(value);
        return `${columnExpr} >= ?`;
      case 'lt':
        params.push(value);
        return `${columnExpr} < ?`;
      case 'lte':
        params.push(value);
        return `${columnExpr} <= ?`;
      case 'between': {
        const hi = valueTo ?? value;
        const lowVal = Math.min(value, hi);
        const highVal = Math.max(value, hi);
        params.push(lowVal, highVal);
        return `(${columnExpr} BETWEEN ? AND ?)`;
      }
    }
  }

  function compileConditionSql(
    userId: string,
    cond: SmartPlaylistCondition,
    params: unknown[],
  ): string {
    switch (cond.field) {
      case 'genre': {
        if (cond.operator === 'is') {
          params.push(cond.value);
          return `EXISTS (
            SELECT 1 FROM track_genres tg
            JOIN genres g ON g.id = tg.genre_id
            WHERE tg.track_id = t.id AND LOWER(g.name) = LOWER(?)
          )`;
        }
        if (cond.operator === 'is_not') {
          params.push(cond.value);
          return `NOT EXISTS (
            SELECT 1 FROM track_genres tg
            JOIN genres g ON g.id = tg.genre_id
            WHERE tg.track_id = t.id AND LOWER(g.name) = LOWER(?)
          )`;
        }
        params.push(`%${escapeSqlLike(cond.value)}%`);
        return `EXISTS (
          SELECT 1 FROM track_genres tg
          JOIN genres g ON g.id = tg.genre_id
          WHERE tg.track_id = t.id AND LOWER(g.name) LIKE LOWER(?) ESCAPE '\\'
        )`;
      }
      case 'year':
        return compileNumericRuleSql(
          'a.release_year',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'rating':
        return compileNumericRuleSql(
          'COALESCE(utr.rating, 0)',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'playCount':
        return compileNumericRuleSql(
          'COALESCE(ph.play_count, 0)',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'recentlyAddedDays': {
        const cutoffIso = new Date(
          Date.now() - cond.value * 86_400_000,
        ).toISOString();
        params.push(cutoffIso);
        return cond.operator === 'within_days'
          ? 't.created_at >= ?'
          : 't.created_at < ?';
      }
      case 'isFavorite': {
        params.push(userId);
        return cond.value
          ? `EXISTS (SELECT 1 FROM favorites f WHERE f.user_id = ? AND f.entity_type = 'track' AND f.track_id = t.id)`
          : `NOT EXISTS (SELECT 1 FROM favorites f WHERE f.user_id = ? AND f.entity_type = 'track' AND f.track_id = t.id)`;
      }
      case 'bpm':
        return compileNumericRuleSql(
          'taf.bpm',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'musicalKey': {
        params.push(cond.value);
        return cond.operator === 'is'
          ? 'taf.musical_key = ?'
          : '(taf.musical_key IS NOT NULL AND taf.musical_key != ?)';
      }
      case 'musicalScale': {
        params.push(cond.value);
        return 'taf.musical_scale = ?';
      }
      case 'loudnessLufs':
        return compileNumericRuleSql(
          'taf.loudness_lufs',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'danceability':
        return compileNumericRuleSql(
          'taf.danceability',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'energy':
        return compileNumericRuleSql(
          'taf.energy',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'valence':
        return compileNumericRuleSql(
          'taf.valence',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
      case 'acousticness':
        return compileNumericRuleSql(
          'taf.acousticness',
          cond.operator,
          cond.value,
          cond.valueTo,
          params,
        );
    }
  }

  function resolveSortByClause(sortBy: SmartPlaylistRules['sortBy']): string {
    switch (sortBy) {
      case 'recently_added':
        return 't.created_at DESC, t.title ASC';
      case 'play_count_desc':
        return 'COALESCE(ph.play_count, 0) DESC, t.title ASC';
      case 'rating_desc':
        return 'COALESCE(utr.rating, 0) DESC, t.title ASC';
      case 'year_desc':
        return 'COALESCE(a.release_year, 0) DESC, t.title ASC';
      case 'bpm_asc':
        return 'COALESCE(taf.bpm, 9999) ASC, t.title ASC';
      case 'bpm_desc':
        return 'COALESCE(taf.bpm, 0) DESC, t.title ASC';
      case 'energy_desc':
        return 'COALESCE(taf.energy, 0) DESC, t.title ASC';
      case 'danceability_desc':
        return 'COALESCE(taf.danceability, 0) DESC, t.title ASC';
      case 'title_asc':
        return 't.title COLLATE NOCASE ASC';
    }
  }

  const smartPlaylists = {
    createSmartPlaylist(input: {
      ownerUserId: string;
      name: string;
      description?: string | null;
      isPublic?: boolean;
      rules: SmartPlaylistRules;
    }): SmartPlaylist {
      const trimmedName = input.name.trim();
      if (!trimmedName) {
        throw new ValidationError('Smart playlist name must not be empty');
      }
      const validatedRules = SmartPlaylistRulesSchema.parse(input.rules);
      const id = generateId();
      const now = nowIso();
      db.prepare(
        `INSERT INTO smart_playlists (id, owner_user_id, name, description, is_public, rules_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.ownerUserId,
        trimmedName,
        input.description ?? null,
        input.isPublic ? 1 : 0,
        JSON.stringify(validatedRules),
        now,
        now,
      );
      return this.getSmartPlaylistById(id);
    },

    getSmartPlaylistById(id: string): SmartPlaylist {
      const row = db
        .prepare<[string], SmartPlaylistRow>(
          'SELECT * FROM smart_playlists WHERE id = ?',
        )
        .get(id);
      if (!row) {
        throw new NotFoundError(`Smart playlist ${id} not found`);
      }
      return mapSmartPlaylistRow(row);
    },

    listAccessibleSmartPlaylists(userId: string): SmartPlaylist[] {
      const rows = db
        .prepare<[string], SmartPlaylistRow>(
          `SELECT * FROM smart_playlists
           WHERE owner_user_id = ? OR is_public = 1
           ORDER BY updated_at DESC`,
        )
        .all(userId);
      return rows.map(mapSmartPlaylistRow);
    },

    updateSmartPlaylist(
      id: string,
      updates: {
        name?: string | undefined;
        description?: string | null | undefined;
        isPublic?: boolean | undefined;
        rules?: SmartPlaylistRules | undefined;
      },
    ): SmartPlaylist {
      const current = this.getSmartPlaylistById(id);
      const nextName =
        updates.name !== undefined ? updates.name.trim() : current.name;
      if (!nextName) {
        throw new ValidationError('Smart playlist name must not be empty');
      }
      const nextDesc =
        updates.description !== undefined
          ? updates.description
          : current.description;
      const nextPublic =
        updates.isPublic !== undefined ? updates.isPublic : current.isPublic;
      const nextRules =
        updates.rules !== undefined
          ? SmartPlaylistRulesSchema.parse(updates.rules)
          : current.rules;
      const now = nowIso();

      db.prepare(
        `UPDATE smart_playlists
         SET name = ?, description = ?, is_public = ?, rules_json = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        nextName,
        nextDesc,
        nextPublic ? 1 : 0,
        JSON.stringify(nextRules),
        now,
        id,
      );
      return this.getSmartPlaylistById(id);
    },

    deleteSmartPlaylist(id: string): void {
      const res = db
        .prepare('DELETE FROM smart_playlists WHERE id = ?')
        .run(id);
      if (res.changes === 0) {
        throw new NotFoundError(`Smart playlist ${id} not found`);
      }
    },

    evaluateRules(userId: string, rawRules: SmartPlaylistRules): Track[] {
      const rules = SmartPlaylistRulesSchema.parse(rawRules);
      const params: unknown[] = [userId, userId];

      const compiledPredicates = rules.conditions.map(
        (cond) => `(${compileConditionSql(userId, cond, params)})`,
      );
      const combinator = rules.match === 'any' ? ' OR ' : ' AND ';
      const whereConditionBlock = compiledPredicates.join(combinator);
      const orderByClause = resolveSortByClause(rules.sortBy);
      params.push(rules.limit);

      const sql = `
        SELECT t.*
        FROM tracks t
        INNER JOIN libraries l ON l.id = t.library_id
        LEFT JOIN albums a ON a.id = t.album_id
        LEFT JOIN track_audio_features taf ON taf.track_id = t.id AND taf.status = 'completed'
        LEFT JOIN user_track_ratings utr ON utr.track_id = t.id AND utr.user_id = ?
        LEFT JOIN (
          SELECT track_id, COUNT(*) AS play_count
          FROM play_history
          WHERE user_id = ?
          GROUP BY track_id
        ) ph ON ph.track_id = t.id
        WHERE t.deleted_at IS NULL
          AND l.is_enabled = 1
          AND (${whereConditionBlock})
        ORDER BY ${orderByClause}
        LIMIT ?
      `;

      const rows = db.prepare<unknown[], TrackRow>(sql).all(...params);
      return rows.map(mapTrackRow);
    },
  };

  function interleaveRadioItemsByArtist(
    candidates: RadioTrackItem[],
    maxItems: number,
    initialArtistId: string | null,
  ): RadioTrackItem[] {
    const remaining = [...candidates];
    const result: RadioTrackItem[] = [];
    let lastArtistId = initialArtistId;

    while (remaining.length > 0 && result.length < maxItems) {
      // Look for the highest-ranked candidate within the top 4 window that doesn't repeat lastArtistId
      let pickIdx = 0;
      const windowSize = Math.min(remaining.length, 4);
      for (let i = 0; i < windowSize; i++) {
        const candidateArtist = remaining[i]?.track.primaryArtistId ?? null;
        if (!lastArtistId || candidateArtist !== lastArtistId) {
          pickIdx = i;
          break;
        }
      }
      const [picked] = remaining.splice(pickIdx, 1);
      if (picked) {
        result.push(picked);
        lastArtistId = picked.track.primaryArtistId;
      }
    }

    return result;
  }

  function computeAverageEmbedding(vectors: number[][]): number[] {
    if (vectors.length === 0) {
      return [];
    }
    const dim = vectors[0]?.length ?? 0;
    if (dim === 0) {
      return [];
    }
    const sum = new Array<number>(dim).fill(0);
    for (const vec of vectors) {
      for (let i = 0; i < dim; i++) {
        sum[i] = (sum[i] ?? 0) + (vec[i] ?? 0);
      }
    }
    let normSq = 0;
    for (const v of sum) {
      normSq += v * v;
    }
    const norm = Math.sqrt(normSq);
    if (norm <= 1e-12) {
      return sum.map(() => 0);
    }
    return sum.map((v) => Number((v / norm).toFixed(6)));
  }

  const radio = {
    buildTrackRadio(seedTrackId: string, limit = 25): TrackRadioResponse {
      const seedTrack = catalog.getActiveEnabledTrackById(seedTrackId);
      const clampedLimit = Math.max(1, Math.min(100, limit));

      const items: RadioTrackItem[] = [
        {
          track: seedTrack,
          similarityScore: 1,
          matchReasons: ['Radio seed track'],
        },
      ];

      if (clampedLimit === 1) {
        return { seedTrack, items };
      }

      let candidateRadioItems: RadioTrackItem[];
      try {
        const similar = audioFeatures.findSimilarTracks(
          seedTrackId,
          Math.max(clampedLimit * 2, 50),
        );
        candidateRadioItems = similar.items.map((it) => ({
          track: it.track,
          similarityScore: it.similarityScore,
          matchReasons: it.matchReasons,
        }));
      } catch {
        // Fallback when audio features are not yet analyzed
        const poolLimit = Math.max(clampedLimit * 2, 50);
        const fallbackTracks = catalog
          .listActiveTracks({ limit: poolLimit + 1 })
          .filter((t) => t.id !== seedTrack.id)
          .slice(0, poolLimit);
        candidateRadioItems = fallbackTracks.map((t) => ({
          track: t,
          similarityScore:
            t.primaryArtistId && t.primaryArtistId === seedTrack.primaryArtistId
              ? 0.75
              : 0.6,
          matchReasons: ['Catalog radio fallback'],
        }));
      }

      const interleaved = interleaveRadioItemsByArtist(
        candidateRadioItems,
        clampedLimit - 1,
        seedTrack.primaryArtistId,
      );

      return {
        seedTrack,
        items: [...items, ...interleaved],
      };
    },

    buildAlbumRadio(seedAlbumId: string, limit = 25): AlbumRadioResponse {
      const seedAlbum = catalog.getAlbumById(seedAlbumId);
      if (
        catalog.hasAnyTracksForAlbum(seedAlbumId) &&
        !catalog.hasActiveEnabledTracksForAlbum(seedAlbumId)
      ) {
        throw new NotFoundError(`Album ${seedAlbumId} not found`);
      }
      const clampedLimit = Math.max(1, Math.min(100, limit));
      const albumTracks = catalog.listTracksForAlbum(seedAlbumId);

      const candidateMap = new Map<string, Track>();
      for (const t of albumTracks) {
        candidateMap.set(t.id, t);
      }
      for (const t of catalog.listActiveTracks({ limit: 500 })) {
        if (!candidateMap.has(t.id)) {
          candidateMap.set(t.id, t);
        }
      }
      const candidatePool = Array.from(candidateMap.values());
      const featuresByTrackId = audioFeatures.getByTrackIds(
        candidatePool.map((t) => t.id),
      );

      const albumFeatureRows = albumTracks
        .map((t) => featuresByTrackId.get(t.id))
        .filter(
          (f): f is TrackAudioFeatures =>
            f !== undefined &&
            f.status === 'completed' &&
            f.embedding.length > 0,
        );

      const centroid = computeAverageEmbedding(
        albumFeatureRows.map((f) => f.embedding),
      );

      const avgBpm =
        albumFeatureRows.length > 0
          ? albumFeatureRows.reduce((acc, f) => acc + (f.bpm ?? 110), 0) /
            albumFeatureRows.length
          : null;
      const dominantKey = albumFeatureRows[0]?.musicalKey ?? null;
      const dominantScale = albumFeatureRows[0]?.musicalScale ?? null;

      const albumTrackIds = new Set(albumTracks.map((t) => t.id));

      const scored: RadioTrackItem[] = [];
      for (const candidate of candidatePool) {
        const feat = featuresByTrackId.get(candidate.id);
        const isFromSeedAlbum = albumTrackIds.has(candidate.id);
        const reasons: string[] = [];
        let score = isFromSeedAlbum ? 0.82 : 0.65;

        if (feat && feat.status === 'completed' && centroid.length > 0) {
          const embedSim = computeCosineSimilarity(centroid, feat.embedding);
          let bonus = isFromSeedAlbum ? 0.04 : 0.06; // Slight discovery boost for matching external tracks

          if (avgBpm !== null && feat.bpm !== null) {
            if (Math.abs(avgBpm - feat.bpm) <= 10) {
              bonus += 0.05;
              reasons.push(
                `Matches album tempo (~${String(Math.round(feat.bpm))} BPM)`,
              );
            }
          }
          const keyCheck = areKeysHarmonicallyCompatible(
            dominantKey,
            dominantScale,
            feat.musicalKey,
            feat.musicalScale,
          );
          if (keyCheck.compatible && keyCheck.reason) {
            bonus += 0.04;
            reasons.push(keyCheck.reason);
          }
          if (isFromSeedAlbum) {
            reasons.unshift(`From seed album "${seedAlbum.title}"`);
          } else if (reasons.length === 0) {
            reasons.push(`Matches "${seedAlbum.title}" acoustic centroid`);
          }

          score = Number(Math.min(1, embedSim * 0.85 + bonus).toFixed(4));
        } else {
          reasons.push(
            isFromSeedAlbum
              ? `From seed album "${seedAlbum.title}"`
              : `Album radio companion`,
          );
        }

        scored.push({
          track: candidate,
          similarityScore: score,
          matchReasons: reasons,
        });
      }

      scored.sort((a, b) => b.similarityScore - a.similarityScore);
      const interleaved = interleaveRadioItemsByArtist(
        scored,
        clampedLimit,
        null,
      );

      return {
        seedAlbum,
        items: interleaved,
      };
    },

    buildMix(rawRequest: BuildMixRequest): BuildMixResponse {
      const req = BuildMixRequestSchema.parse(rawRequest);
      const seedTrackMap = new Map<string, Track>();
      for (const albumId of req.albumIds) {
        for (const t of catalog.listTracksForAlbum(albumId)) {
          seedTrackMap.set(t.id, t);
        }
      }
      for (const artistId of req.artistIds) {
        for (const t of catalog.listTracksForArtist(artistId)) {
          seedTrackMap.set(t.id, t);
        }
      }

      const seedTracks = Array.from(seedTrackMap.values());
      const nonSeedTracks = catalog
        .listActiveTracks({ limit: 500 })
        .filter((t) => !seedTrackMap.has(t.id));
      const allTracks = [...seedTracks, ...nonSeedTracks];

      const rawFeatures = audioFeatures.getByTrackIds(
        allTracks.map((t) => t.id),
      );
      const featureByTrackId = new Map<string, TrackAudioFeatures>();
      for (const [trackId, feat] of rawFeatures) {
        if (feat.status === 'completed') {
          featureByTrackId.set(trackId, feat);
        }
      }

      const targetTotal = Math.max(1, Math.min(100, req.limit));
      const targetDiscoveryCount = Math.min(
        nonSeedTracks.length,
        Math.round(targetTotal * req.discoveryRatio),
      );
      const targetSeedCount = Math.max(
        0,
        Math.min(seedTracks.length, targetTotal - targetDiscoveryCount),
      );

      const selectedSeeds = seedTracks.slice(
        0,
        Math.max(targetSeedCount, Math.min(seedTracks.length, targetTotal)),
      );

      const seedEmbeddings = selectedSeeds
        .map((t) => featureByTrackId.get(t.id)?.embedding)
        .filter((e): e is number[] => Array.isArray(e) && e.length > 0);
      const centroid = computeAverageEmbedding(seedEmbeddings);

      const scoredDiscovery: Array<{
        track: Track;
        score: number;
        reason: string;
      }> = [];

      if (targetDiscoveryCount > 0 && nonSeedTracks.length > 0) {
        for (const candidate of nonSeedTracks) {
          const feat = featureByTrackId.get(candidate.id);
          if (feat && centroid.length > 0) {
            const sim = computeCosineSimilarity(centroid, feat.embedding);
            scoredDiscovery.push({
              track: candidate,
              score: sim,
              reason: `Discovery match (${String(Math.round(sim * 100))}% similarity to mix profile)`,
            });
          } else {
            scoredDiscovery.push({
              track: candidate,
              score: 0.5,
              reason: 'Discovery catalog blend',
            });
          }
        }
        scoredDiscovery.sort((a, b) => b.score - a.score);
      }

      const pickedDiscovery = scoredDiscovery.slice(0, targetDiscoveryCount);
      const combinedPool: BuildMixItem[] = [
        ...selectedSeeds
          .slice(0, targetTotal - pickedDiscovery.length)
          .map((track): BuildMixItem => ({
            track,
            source: 'seed',
            reason: 'Selected artist/album seed',
          })),
        ...pickedDiscovery.map((d): BuildMixItem => ({
          track: d.track,
          source: 'discovery',
          reason: d.reason,
        })),
      ];

      if (combinedPool.length <= 1) {
        return {
          orderMode: req.orderMode,
          discoveryRatio: req.discoveryRatio,
          items: combinedPool,
        };
      }

      if (req.orderMode === 'high_energy') {
        combinedPool.sort((a, b) => {
          const fa = featureByTrackId.get(a.track.id);
          const fb = featureByTrackId.get(b.track.id);
          const scoreA = (fa?.energy ?? 0.5) + (fa?.danceability ?? 0.5);
          const scoreB = (fb?.energy ?? 0.5) + (fb?.danceability ?? 0.5);
          return scoreB - scoreA;
        });
        return {
          orderMode: req.orderMode,
          discoveryRatio: req.discoveryRatio,
          items: combinedPool.slice(0, targetTotal),
        };
      }

      if (req.orderMode === 'interleaved') {
        const buckets = new Map<string, BuildMixItem[]>();
        for (const item of combinedPool) {
          const key =
            item.track.primaryArtistId ?? item.track.albumId ?? item.track.id;
          const list = buckets.get(key) ?? [];
          list.push(item);
          buckets.set(key, list);
        }
        const ordered: BuildMixItem[] = [];
        const keys = Array.from(buckets.keys());
        let added = true;
        while (added && ordered.length < targetTotal) {
          added = false;
          for (const key of keys) {
            const list = buckets.get(key);
            const nextItem = list?.shift();
            if (nextItem) {
              ordered.push(nextItem);
              added = true;
              if (ordered.length >= targetTotal) break;
            }
          }
        }
        return {
          orderMode: req.orderMode,
          discoveryRatio: req.discoveryRatio,
          items: ordered,
        };
      }

      // Default: 'harmonic_flow' — greedy nearest-neighbor transition chain
      const remaining = [...combinedPool];
      const first = remaining.shift();
      const ordered: BuildMixItem[] = first ? [first] : [];

      while (remaining.length > 0 && ordered.length < targetTotal) {
        const current = ordered[ordered.length - 1];
        const currentFeat = current
          ? featureByTrackId.get(current.track.id)
          : undefined;
        let bestIdx = 0;
        let bestTransitionScore = -1;

        for (let i = 0; i < remaining.length; i++) {
          const cand = remaining[i];
          if (!cand) continue;
          const candFeat = featureByTrackId.get(cand.track.id);
          let score = 0.5;
          if (currentFeat && candFeat) {
            score = computeCosineSimilarity(
              currentFeat.embedding,
              candFeat.embedding,
            );
            const keyCompat = areKeysHarmonicallyCompatible(
              currentFeat.musicalKey,
              currentFeat.musicalScale,
              candFeat.musicalKey,
              candFeat.musicalScale,
            );
            if (keyCompat.compatible) {
              score += 0.08;
            }
          }
          // Prefer artist alternation on consecutive tracks
          if (
            current &&
            cand.track.primaryArtistId !== current.track.primaryArtistId
          ) {
            score += 0.05;
          }
          if (score > bestTransitionScore) {
            bestTransitionScore = score;
            bestIdx = i;
          }
        }

        const [picked] = remaining.splice(bestIdx, 1);
        if (picked) {
          if (ordered.length > 0) {
            const prev = ordered[ordered.length - 1];
            const prevFeat = prev
              ? featureByTrackId.get(prev.track.id)
              : undefined;
            const pickedFeat = featureByTrackId.get(picked.track.id);
            if (prevFeat && pickedFeat) {
              const keyCompat = areKeysHarmonicallyCompatible(
                prevFeat.musicalKey,
                prevFeat.musicalScale,
                pickedFeat.musicalKey,
                pickedFeat.musicalScale,
              );
              if (keyCompat.compatible && keyCompat.reason) {
                picked.reason = `${picked.reason} · ${keyCompat.reason}`;
              }
            }
          }
          ordered.push(picked);
        }
      }

      return {
        orderMode: req.orderMode,
        discoveryRatio: req.discoveryRatio,
        items: ordered,
      };
    },
  };

  const aiPlaylists = {
    getUserLibraryVocabulary(userId: string): {
      genres: string[];
      artists: string[];
      albums: string[];
      sampleTrackTitles: string[];
      minYear: number | null;
      maxYear: number | null;
      totalTracks: number;
      userFavoritesCount: number;
      userRatedTracksCount: number;
    } {
      const genreRows = db
        .prepare(
          `SELECT g.name
           FROM genres g
           INNER JOIN track_genres tg ON tg.genre_id = g.id
           INNER JOIN tracks t ON t.id = tg.track_id AND t.deleted_at IS NULL
           INNER JOIN libraries l ON l.id = t.library_id AND l.is_enabled = 1
           GROUP BY g.id
           ORDER BY COUNT(tg.track_id) DESC, g.name ASC
           LIMIT 40`,
        )
        .all() as Array<{ name: string }>;

      const artistRows = db
        .prepare(
          `SELECT ar.name
           FROM artists ar
           WHERE EXISTS (
             SELECT 1
             FROM tracks t
             INNER JOIN libraries l ON l.id = t.library_id
             LEFT JOIN track_artists ta ON ta.track_id = t.id
             WHERE t.deleted_at IS NULL
               AND l.is_enabled = 1
               AND (t.primary_artist_id = ar.id OR ta.artist_id = ar.id)
           )
           ORDER BY ar.sort_name ASC, ar.name ASC
           LIMIT 60`,
        )
        .all() as Array<{ name: string }>;

      const albumRows = db
        .prepare(
          `SELECT al.title
           FROM albums al
           WHERE EXISTS (
             SELECT 1
             FROM tracks t
             INNER JOIN libraries l ON l.id = t.library_id
             WHERE t.album_id = al.id
               AND t.deleted_at IS NULL
               AND l.is_enabled = 1
           )
           ORDER BY al.release_year DESC, al.title ASC
           LIMIT 40`,
        )
        .all() as Array<{ title: string }>;

      // Deliberately select ONLY title (never file_path, raw_tags_json, or file_hash_sha256)
      const trackTitleRows = db
        .prepare(
          `SELECT t.title
           FROM tracks t
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1
           ORDER BY t.created_at DESC, t.title ASC
           LIMIT 40`,
        )
        .all() as Array<{ title: string }>;

      const statsRow = db
        .prepare(
          `SELECT
             COUNT(t.id) AS total_tracks,
             MIN(al.release_year) AS min_year,
             MAX(al.release_year) AS max_year
           FROM tracks t
           INNER JOIN libraries l ON l.id = t.library_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE t.deleted_at IS NULL
             AND l.is_enabled = 1`,
        )
        .get() as
        | {
            total_tracks: number;
            min_year: number | null;
            max_year: number | null;
          }
        | undefined;

      // Strictly scoped to the requesting userId only
      const favCountRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM favorites f
           INNER JOIN tracks t ON t.id = f.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE f.user_id = ?
             AND f.entity_type = 'track'
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1`,
        )
        .get(userId) as { cnt: number } | undefined;

      const ratedCountRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM user_track_ratings r
           INNER JOIN tracks t ON t.id = r.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE r.user_id = ?
             AND t.deleted_at IS NULL
             AND l.is_enabled = 1`,
        )
        .get(userId) as { cnt: number } | undefined;

      return {
        genres: genreRows.map((r) => r.name),
        artists: artistRows.map((r) => r.name),
        albums: albumRows.map((r) => r.title),
        sampleTrackTitles: trackTitleRows.map((r) => r.title),
        minYear: statsRow?.min_year ?? null,
        maxYear: statsRow?.max_year ?? null,
        totalTracks: statsRow?.total_tracks ?? 0,
        userFavoritesCount: favCountRow?.cnt ?? 0,
        userRatedTracksCount: ratedCountRow?.cnt ?? 0,
      };
    },

    evaluateRankedQuery(
      userId: string,
      rawQuery: AiRankedLibraryQuery,
    ): Track[] {
      const parsed = AiRankedLibraryQuerySchema.safeParse(rawQuery);
      if (!parsed.success) {
        throw new ValidationError(
          `Invalid AI ranked library query: ${parsed.error.issues
            .map((i) => i.message)
            .join('; ')}`,
        );
      }
      const query = parsed.data;

      const sqlParams: Array<string | number> = [userId, userId, userId];
      const hardWhereClauses: string[] = [
        't.deleted_at IS NULL',
        'l.is_enabled = 1',
      ];

      if (query.yearFrom !== null && query.yearFrom !== undefined) {
        hardWhereClauses.push('COALESCE(al.release_year, 0) >= ?');
        sqlParams.push(query.yearFrom);
      }
      if (query.yearTo !== null && query.yearTo !== undefined) {
        hardWhereClauses.push('COALESCE(al.release_year, 9999) <= ?');
        sqlParams.push(query.yearTo);
      }
      if (query.minRating !== null && query.minRating !== undefined) {
        hardWhereClauses.push('COALESCE(utr.rating, 0) >= ?');
        sqlParams.push(query.minRating);
      }
      if (query.onlyFavorites) {
        hardWhereClauses.push('fav.id IS NOT NULL');
      }
      if (query.musicalKey !== null && query.musicalKey !== undefined) {
        hardWhereClauses.push('taf.musical_key = ?');
        sqlParams.push(query.musicalKey);
      }
      if (query.musicalScale !== null && query.musicalScale !== undefined) {
        hardWhereClauses.push('taf.musical_scale = ?');
        sqlParams.push(query.musicalScale);
      }

      const sql = `
        SELECT
          t.*,
          al.title AS join_album_title,
          al.release_year AS join_release_year,
          ar.name AS join_artist_name,
          COALESCE(utr.rating, 0) AS join_user_rating,
          CASE WHEN fav.id IS NOT NULL THEN 1 ELSE 0 END AS join_is_favorite,
          COALESCE(ph.play_count, 0) AS join_play_count,
          taf.bpm AS join_bpm,
          taf.energy AS join_energy,
          taf.danceability AS join_danceability,
          taf.valence AS join_valence,
          taf.acousticness AS join_acousticness
        FROM tracks t
        INNER JOIN libraries l ON l.id = t.library_id
        LEFT JOIN albums al ON al.id = t.album_id
        LEFT JOIN artists ar ON ar.id = t.primary_artist_id
        LEFT JOIN user_track_ratings utr
          ON utr.track_id = t.id AND utr.user_id = ?
        LEFT JOIN favorites fav
          ON fav.entity_type = 'track' AND fav.track_id = t.id AND fav.user_id = ?
        LEFT JOIN (
          SELECT track_id, COUNT(*) AS play_count
          FROM play_history
          WHERE user_id = ?
          GROUP BY track_id
        ) ph ON ph.track_id = t.id
        LEFT JOIN track_audio_features taf
          ON taf.track_id = t.id AND taf.status = 'completed'
        WHERE ${hardWhereClauses.join(' AND ')}
      `;

      type CandidateJoinedRow = TrackRow & {
        join_album_title: string | null;
        join_release_year: number | null;
        join_artist_name: string | null;
        join_user_rating: number;
        join_is_favorite: number;
        join_play_count: number;
        join_bpm: number | null;
        join_energy: number | null;
        join_danceability: number | null;
        join_valence: number | null;
        join_acousticness: number | null;
      };

      const candidateRows = db
        .prepare(sql)
        .all(...sqlParams) as CandidateJoinedRow[];

      if (candidateRows.length === 0) {
        return [];
      }

      // Preload genres and artist credits per track using parameterized queries
      const genreByTrack = new Map<string, string[]>();
      const allTrackGenres = db
        .prepare(
          `SELECT tg.track_id, g.name
           FROM track_genres tg
           INNER JOIN genres g ON g.id = tg.genre_id
           INNER JOIN tracks t ON t.id = tg.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE t.deleted_at IS NULL AND l.is_enabled = 1`,
        )
        .all() as Array<{ track_id: string; name: string }>;
      for (const row of allTrackGenres) {
        const list = genreByTrack.get(row.track_id) ?? [];
        list.push(row.name.toLowerCase());
        genreByTrack.set(row.track_id, list);
      }

      const artistsByTrack = new Map<string, string[]>();
      const allTrackArtists = db
        .prepare(
          `SELECT ta.track_id, ar.name
           FROM track_artists ta
           INNER JOIN artists ar ON ar.id = ta.artist_id
           INNER JOIN tracks t ON t.id = ta.track_id
           INNER JOIN libraries l ON l.id = t.library_id
           WHERE t.deleted_at IS NULL AND l.is_enabled = 1`,
        )
        .all() as Array<{ track_id: string; name: string }>;
      for (const row of allTrackArtists) {
        const list = artistsByTrack.get(row.track_id) ?? [];
        list.push(row.name.toLowerCase());
        artistsByTrack.set(row.track_id, list);
      }

      const normGenres = query.genres.map((g) => g.toLowerCase());
      const normArtists = query.artistNames.map((a) => a.toLowerCase());
      const normTerms = query.searchTerms.map((s) => s.toLowerCase());
      const hasTextCriteria =
        normGenres.length > 0 || normArtists.length > 0 || normTerms.length > 0;

      interface ScoredCandidate {
        row: CandidateJoinedRow;
        track: Track;
        textScore: number;
        acousticScore: number;
        totalScore: number;
      }

      const scored: ScoredCandidate[] = candidateRows.map((row) => {
        const track = mapTrackRow(row);
        const trackGenres = genreByTrack.get(row.id) ?? [];
        const trackArtists = artistsByTrack.get(row.id) ?? [];
        if (row.join_artist_name) {
          trackArtists.push(row.join_artist_name.toLowerCase());
        }

        let textScore = 0;
        for (const wantedGenre of normGenres) {
          if (
            trackGenres.some(
              (tg) => tg === wantedGenre || tg.includes(wantedGenre),
            )
          ) {
            textScore += 2.0;
          }
        }
        for (const wantedArtist of normArtists) {
          if (
            trackArtists.some(
              (ta) => ta === wantedArtist || ta.includes(wantedArtist),
            )
          ) {
            textScore += 2.5;
          }
        }
        const searchableBlob = [
          row.title.toLowerCase(),
          (row.join_album_title ?? '').toLowerCase(),
          ...trackArtists,
          ...trackGenres,
        ].join(' ');

        for (const term of normTerms) {
          if (searchableBlob.includes(term)) {
            textScore += 1.5;
          }
        }

        let acousticScore = 0;
        let acousticWeights = 0;

        if (
          query.targetBpm !== null &&
          query.targetBpm !== undefined &&
          row.join_bpm !== null
        ) {
          const diff = Math.abs(row.join_bpm - query.targetBpm);
          acousticScore += Math.max(0, 1 - diff / 60) * 2.0;
          acousticWeights += 2.0;
        }
        if (
          query.targetEnergy !== null &&
          query.targetEnergy !== undefined &&
          row.join_energy !== null
        ) {
          acousticScore +=
            Math.max(0, 1 - Math.abs(row.join_energy - query.targetEnergy)) *
            1.5;
          acousticWeights += 1.5;
        }
        if (
          query.targetDanceability !== null &&
          query.targetDanceability !== undefined &&
          row.join_danceability !== null
        ) {
          acousticScore +=
            Math.max(
              0,
              1 - Math.abs(row.join_danceability - query.targetDanceability),
            ) * 1.5;
          acousticWeights += 1.5;
        }
        if (
          query.targetValence !== null &&
          query.targetValence !== undefined &&
          row.join_valence !== null
        ) {
          acousticScore +=
            Math.max(0, 1 - Math.abs(row.join_valence - query.targetValence)) *
            1.2;
          acousticWeights += 1.2;
        }
        if (
          query.targetAcousticness !== null &&
          query.targetAcousticness !== undefined &&
          row.join_acousticness !== null
        ) {
          acousticScore +=
            Math.max(
              0,
              1 - Math.abs(row.join_acousticness - query.targetAcousticness),
            ) * 1.2;
          acousticWeights += 1.2;
        }

        const normalizedAcoustic =
          acousticWeights > 0 ? acousticScore / acousticWeights : 0.5;
        const userAffinityBoost =
          row.join_user_rating * 0.1 + (row.join_is_favorite ? 0.25 : 0);

        return {
          row,
          track,
          textScore,
          acousticScore: normalizedAcoustic,
          totalScore: textScore + normalizedAcoustic * 2.0 + userAffinityBoost,
        };
      });

      const matchingTextPool = hasTextCriteria
        ? scored.filter((item) => item.textScore > 0)
        : scored;
      const finalPool = matchingTextPool.length > 0 ? matchingTextPool : scored;

      finalPool.sort((a, b) => {
        if (Math.abs(b.totalScore - a.totalScore) > 0.01) {
          return b.totalScore - a.totalScore;
        }
        switch (query.sortBy) {
          case 'bpm_desc':
            return (b.row.join_bpm ?? 0) - (a.row.join_bpm ?? 0);
          case 'bpm_asc':
            return (a.row.join_bpm ?? 999) - (b.row.join_bpm ?? 999);
          case 'energy_desc':
            return (b.row.join_energy ?? 0) - (a.row.join_energy ?? 0);
          case 'danceability_desc':
            return (
              (b.row.join_danceability ?? 0) - (a.row.join_danceability ?? 0)
            );
          case 'rating_desc':
            return b.row.join_user_rating - a.row.join_user_rating;
          case 'play_count_desc':
            return b.row.join_play_count - a.row.join_play_count;
          case 'year_desc':
            return (
              (b.row.join_release_year ?? 0) - (a.row.join_release_year ?? 0)
            );
          case 'title_asc':
            return a.track.title.localeCompare(b.track.title);
          case 'recently_added':
          default:
            return b.track.createdAt.localeCompare(a.track.createdAt);
        }
      });

      return finalPool.slice(0, query.limit).map((item) => item.track);
    },
  };
  return {
    audioFeatures,
    ratings,
    smartPlaylists,
    radio,
    aiPlaylists,
  };
}
