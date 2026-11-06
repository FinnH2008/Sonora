import crypto from 'node:crypto';
import {
  type AiRankedLibraryQuery,
  AiRankedLibraryQuerySchema,
  type Album,
  type AlbumArtistCredit,
  type AlbumRadioResponse,
  type ApiKey,
  type Artist,
  type AudioCodec,
  type AudioEffectPresetDefinition,
  AudioEffectPresetDefinitionSchema,
  type AudioFeatureAnalysisStatus,
  type AuditLogEntry,
  type BuildMixItem,
  type BuildMixRequest,
  BuildMixRequestSchema,
  type BuildMixResponse,
  type BuiltInAudioPresetId,
  type CustomAudioPreset,
  computeAuthoritativeJamPositionMs,
  DatabaseError,
  DEFAULT_PARTY_PERMISSIONS,
  type Favorite,
  type FavoriteEntityType,
  ForbiddenError,
  type Genre,
  type HourlyListenStat,
  type Invitation,
  type JamControlAction,
  type JamParticipant,
  type JamRole,
  type JamSession,
  type JamSessionStatus,
  type JamSessionSummary,
  type JamSuggestion,
  type JamSuggestionStatus,
  type Library,
  type ListeningStatsResponse,
  type LyricsLine,
  LyricsLineSchema,
  type LyricsSource,
  type MonthlyListenStat,
  type MusicalKey,
  type MusicalScale,
  normalizeAudioPresetDefinition,
  normalizeCatalogKey,
  NotFoundError,
  type PartyGuestActionRequest,
  type PartyGuestEntry,
  PartyGuestEntrySchema,
  type PartyPermissions,
  PartyPermissionsSchema,
  type PlayHistoryEntry,
  type Playlist,
  type PlaylistTrackEntry,
  type RadioTrackItem,
  type Role,
  type RoleName,
  type ScanFileError,
  ScanFileErrorSchema,
  type ScanRun,
  type ScanRunStatus,
  type ScrobbleJobStatus,
  type ScrobbleQueueItem,
  type Session,
  type Setting,
  type SimilarTrackItem,
  type SmartPlaylist,
  type SmartPlaylistCondition,
  type SmartPlaylistNumericOperator,
  type SmartPlaylistRules,
  SmartPlaylistRulesSchema,
  type StatsRange,
  type TopArtistStat,
  type TopGenreStat,
  type TopTrackStat,
  type Track,
  type TrackArtistCredit,
  type TrackArtistRole,
  type TrackAudioFeatures,
  type TrackLyrics,
  type TrackRadioResponse,
  type UpdatePartyPermissionsRequest,
  type User,
  type UserScrobbleSettings,
  type UserTrackRating,
  ValidationError,
  type YearInReviewStat,
} from '@sonora/core';
import { z } from 'zod';
import type { SqliteDatabase } from './index.js';

function nowIso(): string {
  return new Date().toISOString();
}

function generateId(): string {
  return crypto.randomUUID();
}

const RawTagsRecordSchema = z.record(z.string(), z.unknown());
const ScanErrorsArraySchema = z.array(ScanFileErrorSchema);

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = RawTagsRecordSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

function parseScanErrors(raw: string): ScanFileError[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = ScanErrorsArraySchema.safeParse(parsed);
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

interface RoleRow {
  name: RoleName;
  description: string;
  created_at: string;
}

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  role_name: RoleName;
  is_active: number;
  failed_login_count: number;
  locked_until: string | null;
  created_at: string;
  updated_at: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  ip_address: string | null;
  user_agent: string | null;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string;
  created_at: string;
}

interface ApiKeyRow {
  id: string;
  user_id: string;
  label: string;
  key_prefix: string;
  key_hash: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface InvitationRow {
  id: string;
  token_hash: string;
  role_name: RoleName;
  created_by_user_id: string | null;
  used_by_user_id: string | null;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

interface LibraryRow {
  id: string;
  name: string;
  root_path: string;
  is_enabled: number;
  last_scanned_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ArtistRow {
  id: string;
  name: string;
  normalized_name: string;
  sort_name: string | null;
  mbid: string | null;
  created_at: string;
  updated_at: string;
}

interface AlbumRow {
  id: string;
  title: string;
  normalized_title: string;
  sort_title: string | null;
  album_artist_id: string | null;
  release_year: number | null;
  is_compilation: number;
  mbid: string | null;
  mb_release_group_id: string | null;
  cover_art_path: string | null;
  replaygain_album_gain: number | null;
  replaygain_album_peak: number | null;
  created_at: string;
  updated_at: string;
}

interface TrackRow {
  id: string;
  library_id: string;
  album_id: string | null;
  primary_artist_id: string | null;
  title: string;
  track_number: number | null;
  disc_number: number;
  duration_ms: number;
  file_path: string;
  file_size_bytes: number;
  file_mtime_ms: number;
  file_hash_sha256: string;
  codec: AudioCodec;
  container: string;
  bitrate_kbps: number | null;
  sample_rate_hz: number | null;
  channels: number | null;
  bits_per_sample: number | null;
  mbid: string | null;
  mb_release_track_id: string | null;
  replaygain_track_gain: number | null;
  replaygain_track_peak: number | null;
  replaygain_album_gain: number | null;
  replaygain_album_peak: number | null;
  raw_tags_json: string;
  cover_art_path: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PlaylistRow {
  id: string;
  owner_user_id: string;
  name: string;
  description: string | null;
  is_public: number;
  created_at: string;
  updated_at: string;
}

interface PlaylistTrackRow {
  id: string;
  playlist_id: string;
  track_id: string;
  position: number;
  added_at: string;
}

interface FavoriteRow {
  id: string;
  user_id: string;
  entity_type: FavoriteEntityType;
  track_id: string | null;
  album_id: string | null;
  artist_id: string | null;
  created_at: string;
}

interface PlayHistoryRow {
  id: string;
  user_id: string;
  track_id: string;
  played_at: string;
  completed: number;
  position_ms: number;
  client_name: string | null;
}

interface ScanRunRow {
  id: string;
  library_id: string;
  triggered_by_user_id: string | null;
  status: ScanRunStatus;
  files_scanned: number;
  tracks_added: number;
  tracks_updated: number;
  tracks_moved: number;
  tracks_soft_deleted: number;
  error_count: number;
  errors_json: string;
  started_at: string;
  finished_at: string | null;
}

interface SettingRow {
  key: string;
  value_json: string;
  updated_by_user_id: string | null;
  updated_at: string;
}

interface AuditLogRow {
  id: string;
  actor_user_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  ip_address: string | null;
  metadata_json: string;
  created_at: string;
}

function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    roleName: row.role_name,
    isActive: row.is_active === 1,
    failedLoginCount: row.failed_login_count,
    lockedUntil: row.locked_until,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSessionRow(row: SessionRow): Session {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    lastUsedAt: row.last_used_at,
    createdAt: row.created_at,
  };
}

function mapApiKeyRow(row: ApiKeyRow): ApiKey {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    keyPrefix: row.key_prefix,
    keyHash: row.key_hash,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  };
}

function mapInvitationRow(row: InvitationRow): Invitation {
  return {
    id: row.id,
    tokenHash: row.token_hash,
    roleName: row.role_name,
    createdByUserId: row.created_by_user_id,
    usedByUserId: row.used_by_user_id,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    createdAt: row.created_at,
  };
}

function mapLibraryRow(row: LibraryRow): Library {
  return {
    id: row.id,
    name: row.name,
    rootPath: row.root_path,
    isEnabled: row.is_enabled === 1,
    lastScannedAt: row.last_scanned_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapArtistRow(row: ArtistRow): Artist {
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalized_name,
    sortName: row.sort_name,
    mbid: row.mbid,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAlbumRow(row: AlbumRow): Album {
  return {
    id: row.id,
    title: row.title,
    normalizedTitle: row.normalized_title,
    sortTitle: row.sort_title,
    albumArtistId: row.album_artist_id,
    releaseYear: row.release_year,
    isCompilation: row.is_compilation === 1,
    mbid: row.mbid,
    mbReleaseGroupId: row.mb_release_group_id,
    coverArtPath: row.cover_art_path,
    replaygainAlbumGain: row.replaygain_album_gain,
    replaygainAlbumPeak: row.replaygain_album_peak,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTrackRow(row: TrackRow): Track {
  return {
    id: row.id,
    libraryId: row.library_id,
    albumId: row.album_id,
    primaryArtistId: row.primary_artist_id,
    title: row.title,
    trackNumber: row.track_number,
    discNumber: row.disc_number,
    durationMs: row.duration_ms,
    filePath: row.file_path,
    fileSizeBytes: row.file_size_bytes,
    fileMtimeMs: row.file_mtime_ms,
    fileHashSha256: row.file_hash_sha256,
    codec: row.codec,
    container: row.container,
    bitrateKbps: row.bitrate_kbps,
    sampleRateHz: row.sample_rate_hz,
    channels: row.channels,
    bitsPerSample: row.bits_per_sample,
    mbid: row.mbid,
    mbReleaseTrackId: row.mb_release_track_id,
    replaygainTrackGain: row.replaygain_track_gain,
    replaygainTrackPeak: row.replaygain_track_peak,
    replaygainAlbumGain: row.replaygain_album_gain,
    replaygainAlbumPeak: row.replaygain_album_peak,
    rawTags: parseJsonObject(row.raw_tags_json),
    coverArtPath: row.cover_art_path,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPlaylistRow(row: PlaylistRow): Playlist {
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    name: row.name,
    description: row.description,
    isPublic: row.is_public === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPlaylistTrackRow(row: PlaylistTrackRow): PlaylistTrackEntry {
  return {
    id: row.id,
    playlistId: row.playlist_id,
    trackId: row.track_id,
    position: row.position,
    addedAt: row.added_at,
  };
}

function mapFavoriteRow(row: FavoriteRow): Favorite {
  return {
    id: row.id,
    userId: row.user_id,
    entityType: row.entity_type,
    trackId: row.track_id,
    albumId: row.album_id,
    artistId: row.artist_id,
    createdAt: row.created_at,
  };
}

function mapPlayHistoryRow(row: PlayHistoryRow): PlayHistoryEntry {
  return {
    id: row.id,
    userId: row.user_id,
    trackId: row.track_id,
    playedAt: row.played_at,
    completed: row.completed === 1,
    positionMs: row.position_ms,
    clientName: row.client_name,
  };
}

function mapScanRunRow(row: ScanRunRow): ScanRun {
  return {
    id: row.id,
    libraryId: row.library_id,
    triggeredByUserId: row.triggered_by_user_id,
    status: row.status,
    filesScanned: row.files_scanned,
    tracksAdded: row.tracks_added,
    tracksUpdated: row.tracks_updated,
    tracksMoved: row.tracks_moved,
    tracksSoftDeleted: row.tracks_soft_deleted,
    errorCount: row.error_count,
    errors: parseScanErrors(row.errors_json),
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function mapSettingRow(row: SettingRow): Setting {
  let parsedValue: unknown;
  try {
    parsedValue = JSON.parse(row.value_json);
  } catch {
    parsedValue = row.value_json;
  }
  return {
    key: row.key,
    value: parsedValue,
    updatedByUserId: row.updated_by_user_id,
    updatedAt: row.updated_at,
  };
}

function mapAuditLogRow(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    ipAddress: row.ip_address,
    metadata: parseJsonObject(row.metadata_json),
    createdAt: row.created_at,
  };
}

interface TrackAudioFeaturesRow {
  track_id: string;
  file_hash_sha256: string;
  status: AudioFeatureAnalysisStatus;
  analyzer_backend: string;
  bpm: number | null;
  musical_key: MusicalKey | null;
  musical_scale: MusicalScale | null;
  key_strength: number | null;
  loudness_lufs: number | null;
  dynamic_range_db: number | null;
  danceability: number | null;
  energy: number | null;
  valence: number | null;
  acousticness: number | null;
  spectral_centroid_hz: number | null;
  embedding_json: string;
  error_message: string | null;
  analyzed_at: string | null;
  updated_at: string;
}

const EmbeddingArraySchema = z.array(z.number());

function parseEmbeddingJson(raw: string): number[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    const res = EmbeddingArraySchema.safeParse(parsed);
    return res.success ? res.data : [];
  } catch {
    return [];
  }
}

function mapTrackAudioFeaturesRow(
  row: TrackAudioFeaturesRow,
): TrackAudioFeatures {
  return {
    trackId: row.track_id,
    fileHashSha256: row.file_hash_sha256,
    status: row.status,
    analyzerBackend: row.analyzer_backend,
    bpm: row.bpm,
    musicalKey: row.musical_key,
    musicalScale: row.musical_scale,
    keyStrength: row.key_strength,
    loudnessLufs: row.loudness_lufs,
    dynamicRangeDb: row.dynamic_range_db,
    danceability: row.danceability,
    energy: row.energy,
    valence: row.valence,
    acousticness: row.acousticness,
    spectralCentroidHz: row.spectral_centroid_hz,
    embedding: parseEmbeddingJson(row.embedding_json),
    errorMessage: row.error_message,
    analyzedAt: row.analyzed_at,
    updatedAt: row.updated_at,
  };
}

export interface UpsertTrackAudioFeaturesInput {
  trackId: string;
  fileHashSha256: string;
  status?: AudioFeatureAnalysisStatus;
  analyzerBackend?: string;
  bpm?: number | null;
  musicalKey?: MusicalKey | null;
  musicalScale?: MusicalScale | null;
  keyStrength?: number | null;
  loudnessLufs?: number | null;
  dynamicRangeDb?: number | null;
  danceability?: number | null;
  energy?: number | null;
  valence?: number | null;
  acousticness?: number | null;
  spectralCentroidHz?: number | null;
  embedding?: number[];
  errorMessage?: string | null;
}

export interface CreateUserInput {
  id?: string;
  username: string;
  passwordHash: string;
  roleName: RoleName;
  isActive?: boolean;
}

export interface CreateSessionInput {
  id?: string;
  userId: string;
  tokenHash: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: string;
}

export interface CreateApiKeyInput {
  id?: string;
  userId: string;
  label: string;
  keyPrefix: string;
  keyHash: string;
}

export interface CreateInvitationInput {
  id?: string;
  tokenHash: string;
  roleName: RoleName;
  createdByUserId?: string | null;
  expiresAt: string;
}

export interface CreateLibraryInput {
  id?: string;
  name: string;
  rootPath: string;
  isEnabled?: boolean;
}

export interface UpsertArtistInput {
  id?: string;
  name: string;
  sortName?: string | null;
  mbid?: string | null;
}

export interface UpsertAlbumInput {
  id?: string;
  title: string;
  sortTitle?: string | null;
  albumArtistId?: string | null;
  releaseYear?: number | null;
  isCompilation?: boolean;
  mbid?: string | null;
  mbReleaseGroupId?: string | null;
  coverArtPath?: string | null;
  replaygainAlbumGain?: number | null;
  replaygainAlbumPeak?: number | null;
}

export interface UpsertTrackInput {
  id?: string;
  libraryId: string;
  albumId?: string | null;
  primaryArtistId?: string | null;
  title: string;
  trackNumber?: number | null;
  discNumber?: number;
  durationMs: number;
  filePath: string;
  fileSizeBytes: number;
  fileMtimeMs: number;
  fileHashSha256: string;
  codec: AudioCodec;
  container: string;
  bitrateKbps?: number | null;
  sampleRateHz?: number | null;
  channels?: number | null;
  bitsPerSample?: number | null;
  mbid?: string | null;
  mbReleaseTrackId?: string | null;
  replaygainTrackGain?: number | null;
  replaygainTrackPeak?: number | null;
  replaygainAlbumGain?: number | null;
  replaygainAlbumPeak?: number | null;
  rawTags?: Record<string, unknown>;
  coverArtPath?: string | null;
}

export interface TrackArtistCreditInput {
  artistId: string;
  role?: TrackArtistRole;
  position: number;
}

export interface AlbumArtistCreditInput {
  artistId: string;
  position: number;
}

export interface CreatePlaylistInput {
  id?: string;
  ownerUserId: string;
  name: string;
  description?: string | null;
  isPublic?: boolean;
}

export interface StarEntityInput {
  userId: string;
  entityType: FavoriteEntityType;
  targetId: string;
}

export interface RecordPlayInput {
  userId: string;
  trackId: string;
  completed?: boolean;
  positionMs?: number;
  clientName?: string | null;
}

export interface StartScanRunInput {
  libraryId: string;
  triggeredByUserId?: string | null;
}

export interface UpdateScanRunStatsInput {
  filesScanned: number;
  tracksAdded: number;
  tracksUpdated: number;
  tracksMoved: number;
  tracksSoftDeleted: number;
  errors: ScanFileError[];
}

export interface AppendAuditLogInput {
  actorUserId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

export function createRepositories(db: SqliteDatabase) {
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

  const roles = {
    listRoles(): Role[] {
      const rows = db
        .prepare<[], RoleRow>(
          'SELECT name, description, created_at FROM roles ORDER BY name ASC',
        )
        .all();
      return rows.map((r) => ({
        name: r.name,
        description: r.description,
        createdAt: r.created_at,
      }));
    },
  };

  const users = {
    createUser(input: CreateUserInput): User {
      const id = input.id ?? generateId();
      const now = nowIso();
      try {
        db.prepare(
          `INSERT INTO users (id, username, password_hash, role_name, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          input.username.trim(),
          input.passwordHash,
          input.roleName,
          input.isActive === false ? 0 : 1,
          now,
          now,
        );
      } catch (err) {
        throw new DatabaseError('Failed to create user', { cause: err });
      }
      return this.getUserById(id);
    },

    getUserById(id: string): User {
      const row = db
        .prepare<[string], UserRow>('SELECT * FROM users WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`User ${id} not found`);
      }
      return mapUserRow(row);
    },

    findUserByUsername(username: string): User | null {
      const row = db
        .prepare<[string], UserRow>('SELECT * FROM users WHERE username = ?')
        .get(username.trim());
      return row ? mapUserRow(row) : null;
    },

    listUsers(): User[] {
      const rows = db
        .prepare<[], UserRow>('SELECT * FROM users ORDER BY created_at ASC')
        .all();
      return rows.map(mapUserRow);
    },

    countAdmins(): number {
      const row = db
        .prepare<[], { cnt: number }>(
          "SELECT COUNT(*) AS cnt FROM users WHERE role_name = 'admin' AND is_active = 1",
        )
        .get();
      return row?.cnt ?? 0;
    },

    recordFailedLogin(userId: string, lockedUntil: string | null): User {
      const now = nowIso();
      db.prepare(
        `UPDATE users
         SET failed_login_count = failed_login_count + 1,
             locked_until = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(lockedUntil, now, userId);
      return this.getUserById(userId);
    },

    resetFailedLogins(userId: string): User {
      const now = nowIso();
      db.prepare(
        `UPDATE users
         SET failed_login_count = 0,
             locked_until = NULL,
             updated_at = ?
         WHERE id = ?`,
      ).run(now, userId);
      return this.getUserById(userId);
    },

    deleteUser(userId: string): void {
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    },

    setUserActive(userId: string, isActive: boolean): User {
      const now = nowIso();
      db.prepare(
        'UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?',
      ).run(isActive ? 1 : 0, now, userId);
      return this.getUserById(userId);
    },
  };

  const sessions = {
    createSession(input: CreateSessionInput): Session {
      const id = input.id ?? generateId();
      const now = nowIso();
      try {
        db.prepare(
          `INSERT INTO sessions (id, user_id, token_hash, ip_address, user_agent, expires_at, last_used_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          input.userId,
          input.tokenHash,
          input.ipAddress ?? null,
          input.userAgent ?? null,
          input.expiresAt,
          now,
          now,
        );
      } catch (err) {
        throw new DatabaseError('Failed to create session', { cause: err });
      }
      const row = db
        .prepare<[string], SessionRow>('SELECT * FROM sessions WHERE id = ?')
        .get(id);
      if (!row) {
        throw new DatabaseError('Created session row missing');
      }
      return mapSessionRow(row);
    },

    findActiveByTokenHash(tokenHash: string, now = nowIso()): Session | null {
      const row = db
        .prepare<[string, string], SessionRow>(
          `SELECT * FROM sessions
           WHERE token_hash = ?
             AND revoked_at IS NULL
             AND expires_at > ?`,
        )
        .get(tokenHash, now);
      return row ? mapSessionRow(row) : null;
    },

    revokeSession(sessionId: string): void {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(
        nowIso(),
        sessionId,
      );
    },
  };

  const apiKeys = {
    createApiKey(input: CreateApiKeyInput): ApiKey {
      const id = input.id ?? generateId();
      const now = nowIso();
      try {
        db.prepare(
          `INSERT INTO api_keys (id, user_id, label, key_prefix, key_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          input.userId,
          input.label,
          input.keyPrefix,
          input.keyHash,
          now,
        );
      } catch (err) {
        throw new DatabaseError('Failed to create API key', { cause: err });
      }
      const row = db
        .prepare<[string], ApiKeyRow>('SELECT * FROM api_keys WHERE id = ?')
        .get(id);
      if (!row) {
        throw new DatabaseError('Created API key row missing');
      }
      return mapApiKeyRow(row);
    },

    findActiveByKeyHash(keyHash: string): ApiKey | null {
      const row = db
        .prepare<[string], ApiKeyRow>(
          'SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL',
        )
        .get(keyHash);
      return row ? mapApiKeyRow(row) : null;
    },

    touchApiKey(apiKeyId: string): void {
      db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(
        nowIso(),
        apiKeyId,
      );
    },

    revokeApiKey(apiKeyId: string, userId: string): void {
      db.prepare(
        'UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ?',
      ).run(nowIso(), apiKeyId, userId);
    },

    listForUser(userId: string): ApiKey[] {
      const rows = db
        .prepare<[string], ApiKeyRow>(
          'SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC',
        )
        .all(userId);
      return rows.map(mapApiKeyRow);
    },

    listAll(): ApiKey[] {
      const rows = db
        .prepare<[], ApiKeyRow>(
          'SELECT * FROM api_keys ORDER BY created_at DESC',
        )
        .all();
      return rows.map(mapApiKeyRow);
    },

    revokeApiKeyAsAdmin(apiKeyId: string): void {
      const res = db
        .prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ?')
        .run(nowIso(), apiKeyId);
      if (res.changes === 0) {
        throw new NotFoundError(`API key ${apiKeyId} not found`);
      }
    },
  };

  const invitations = {
    createInvitation(input: CreateInvitationInput): Invitation {
      const id = input.id ?? generateId();
      const now = nowIso();
      try {
        db.prepare(
          `INSERT INTO invitations (id, token_hash, role_name, created_by_user_id, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          input.tokenHash,
          input.roleName,
          input.createdByUserId ?? null,
          input.expiresAt,
          now,
        );
      } catch (err) {
        throw new DatabaseError('Failed to create invitation', { cause: err });
      }
      const row = db
        .prepare<[string], InvitationRow>(
          'SELECT * FROM invitations WHERE id = ?',
        )
        .get(id);
      if (!row) {
        throw new DatabaseError('Created invitation row missing');
      }
      return mapInvitationRow(row);
    },

    redeemInvitation(
      tokenHash: string,
      usedByUserId: string,
      now = nowIso(),
    ): Invitation {
      const row = db
        .prepare<[string, string], InvitationRow>(
          `SELECT * FROM invitations
           WHERE token_hash = ?
             AND used_at IS NULL
             AND expires_at > ?`,
        )
        .get(tokenHash, now);

      if (!row) {
        throw new ValidationError(
          'Invitation is invalid, expired, or already used',
        );
      }

      db.prepare(
        'UPDATE invitations SET used_by_user_id = ?, used_at = ? WHERE id = ?',
      ).run(usedByUserId, now, row.id);

      const updated = db
        .prepare<[string], InvitationRow>(
          'SELECT * FROM invitations WHERE id = ?',
        )
        .get(row.id);
      if (!updated) {
        throw new DatabaseError('Redeemed invitation row missing');
      }
      return mapInvitationRow(updated);
    },

    listInvitations(): Invitation[] {
      const rows = db
        .prepare<[], InvitationRow>(
          'SELECT * FROM invitations ORDER BY created_at DESC',
        )
        .all();
      return rows.map(mapInvitationRow);
    },
  };

  const libraries = {
    createLibrary(input: CreateLibraryInput): Library {
      const id = input.id ?? generateId();
      const now = nowIso();
      try {
        db.prepare(
          `INSERT INTO libraries (id, name, root_path, is_enabled, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          input.name.trim(),
          input.rootPath.trim(),
          input.isEnabled === false ? 0 : 1,
          now,
          now,
        );
      } catch (err) {
        throw new DatabaseError('Failed to create library', { cause: err });
      }
      return this.getLibraryById(id);
    },

    getLibraryById(id: string): Library {
      const row = db
        .prepare<[string], LibraryRow>('SELECT * FROM libraries WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`Library ${id} not found`);
      }
      return mapLibraryRow(row);
    },

    listLibraries(): Library[] {
      const rows = db
        .prepare<[], LibraryRow>(
          'SELECT * FROM libraries ORDER BY created_at ASC',
        )
        .all();
      return rows.map(mapLibraryRow);
    },

    markScanned(libraryId: string, scannedAt = nowIso()): Library {
      db.prepare(
        'UPDATE libraries SET last_scanned_at = ?, updated_at = ? WHERE id = ?',
      ).run(scannedAt, scannedAt, libraryId);
      return this.getLibraryById(libraryId);
    },

    setEnabled(libraryId: string, isEnabled: boolean): Library {
      const now = nowIso();
      db.prepare(
        'UPDATE libraries SET is_enabled = ?, updated_at = ? WHERE id = ?',
      ).run(isEnabled ? 1 : 0, now, libraryId);
      return this.getLibraryById(libraryId);
    },
  };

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
        syncTrackFts(existing.id);
        return this.getTrackById(existing.id);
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
      syncTrackFts(id);
      return this.getTrackById(id);
    },

    setTrackArtists(trackId: string, credits: TrackArtistCreditInput[]): void {
      const tx = db.transaction(() => {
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
        syncTrackFts(trackId);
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
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM track_genres WHERE track_id = ?').run(trackId);
        const selectGenreStmt = db.prepare<
          [string],
          { id: string; name: string }
        >('SELECT id, name FROM genres WHERE name = ?');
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
        syncTrackFts(trackId);
        return assigned;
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

  const scanRuns = {
    startScanRun(input: StartScanRunInput): ScanRun {
      const id = generateId();
      const startedAt = nowIso();
      db.prepare(
        `INSERT INTO scan_runs (id, library_id, triggered_by_user_id, status, started_at)
         VALUES (?, ?, ?, 'running', ?)`,
      ).run(id, input.libraryId, input.triggeredByUserId ?? null, startedAt);
      return this.getById(id);
    },

    updateProgress(scanRunId: string, stats: UpdateScanRunStatsInput): ScanRun {
      db.prepare(
        `UPDATE scan_runs
         SET files_scanned = ?,
             tracks_added = ?,
             tracks_updated = ?,
             tracks_moved = ?,
             tracks_soft_deleted = ?,
             error_count = ?,
             errors_json = ?
         WHERE id = ?`,
      ).run(
        stats.filesScanned,
        stats.tracksAdded,
        stats.tracksUpdated,
        stats.tracksMoved,
        stats.tracksSoftDeleted,
        stats.errors.length,
        JSON.stringify(stats.errors),
        scanRunId,
      );
      return this.getById(scanRunId);
    },

    finishScanRun(
      scanRunId: string,
      status: Exclude<ScanRunStatus, 'running'>,
      stats: UpdateScanRunStatsInput,
    ): ScanRun {
      const finishedAt = nowIso();
      db.prepare(
        `UPDATE scan_runs
         SET status = ?,
             files_scanned = ?,
             tracks_added = ?,
             tracks_updated = ?,
             tracks_moved = ?,
             tracks_soft_deleted = ?,
             error_count = ?,
             errors_json = ?,
             finished_at = ?
         WHERE id = ?`,
      ).run(
        status,
        stats.filesScanned,
        stats.tracksAdded,
        stats.tracksUpdated,
        stats.tracksMoved,
        stats.tracksSoftDeleted,
        stats.errors.length,
        JSON.stringify(stats.errors),
        finishedAt,
        scanRunId,
      );
      return this.getById(scanRunId);
    },

    getById(id: string): ScanRun {
      const row = db
        .prepare<[string], ScanRunRow>('SELECT * FROM scan_runs WHERE id = ?')
        .get(id);
      if (!row) {
        throw new NotFoundError(`Scan run ${id} not found`);
      }
      return mapScanRunRow(row);
    },

    listForLibrary(libraryId: string): ScanRun[] {
      const rows = db
        .prepare<[string], ScanRunRow>(
          'SELECT * FROM scan_runs WHERE library_id = ? ORDER BY started_at DESC',
        )
        .all(libraryId);
      return rows.map(mapScanRunRow);
    },

    listRecent(limit = 50): ScanRun[] {
      const rows = db
        .prepare<[number], ScanRunRow>(
          'SELECT * FROM scan_runs ORDER BY started_at DESC LIMIT ?',
        )
        .all(limit);
      return rows.map(mapScanRunRow);
    },
  };

  const settings = {
    setSetting(
      key: string,
      value: unknown,
      updatedByUserId?: string | null,
    ): Setting {
      const updatedAt = nowIso();
      const serialized = JSON.stringify(value);
      db.prepare(
        `INSERT INTO settings (key, value_json, updated_by_user_id, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_by_user_id = excluded.updated_by_user_id,
           updated_at = excluded.updated_at`,
      ).run(key, serialized, updatedByUserId ?? null, updatedAt);
      return this.getSetting(key);
    },

    getSetting(key: string): Setting {
      const row = db
        .prepare<[string], SettingRow>('SELECT * FROM settings WHERE key = ?')
        .get(key);
      if (!row) {
        throw new NotFoundError(`Setting ${key} not found`);
      }
      return mapSettingRow(row);
    },

    listSettings(): Setting[] {
      const rows = db
        .prepare<[], SettingRow>('SELECT * FROM settings ORDER BY key ASC')
        .all();
      return rows.map(mapSettingRow);
    },
  };

  const auditLog = {
    append(input: AppendAuditLogInput): AuditLogEntry {
      const id = generateId();
      const createdAt = nowIso();
      db.prepare(
        `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, ip_address, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.actorUserId ?? null,
        input.action,
        input.targetType ?? null,
        input.targetId ?? null,
        input.ipAddress ?? null,
        JSON.stringify(input.metadata ?? {}),
        createdAt,
      );
      const row = db
        .prepare<[string], AuditLogRow>('SELECT * FROM audit_log WHERE id = ?')
        .get(id);
      if (!row) {
        throw new DatabaseError('Audit log entry missing after insert');
      }
      return mapAuditLogRow(row);
    },

    listRecent(limit = 100): AuditLogEntry[] {
      const rows = db
        .prepare<[number], AuditLogRow>(
          'SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?',
        )
        .all(limit);
      return rows.map(mapAuditLogRow);
    },
  };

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

    listTracksNeedingAnalysis(limit = 500): Track[] {
      const rows = db
        .prepare<[number], TrackRow>(
          `SELECT t.*
           FROM tracks t
           LEFT JOIN track_audio_features taf ON taf.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND (
               taf.track_id IS NULL
               OR taf.status != 'completed'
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
          'SELECT COUNT(*) AS cnt FROM tracks WHERE deleted_at IS NULL',
        )
        .get();
      const analyzedRow = db
        .prepare<[], { cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM tracks t
           JOIN track_audio_features taf ON taf.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND taf.status = 'completed'
             AND taf.file_hash_sha256 = t.file_hash_sha256`,
        )
        .get();
      const failedRow = db
        .prepare<[], { cnt: number }>(
          `SELECT COUNT(*) AS cnt
           FROM tracks t
           JOIN track_audio_features taf ON taf.track_id = t.id
           WHERE t.deleted_at IS NULL
             AND taf.status = 'failed'`,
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
      const seedTrack = catalog.getTrackById(seedTrackId);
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
           WHERE taf.track_id != ?
             AND taf.status = 'completed'
             AND t.deleted_at IS NULL`,
        )
        .all(seedTrackId);

      const scored: SimilarTrackItem[] = [];

      for (const row of candidateRows) {
        const candidateFeatures = mapTrackAudioFeaturesRow(row);
        let candidateTrack: Track;
        try {
          candidateTrack = catalog.getTrackById(candidateFeatures.trackId);
        } catch {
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
      // Ensure track exists
      catalog.getTrackById(trackId);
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
        params.push(`%${cond.value}%`);
        return `EXISTS (
          SELECT 1 FROM track_genres tg
          JOIN genres g ON g.id = tg.genre_id
          WHERE tg.track_id = t.id AND LOWER(g.name) LIKE LOWER(?)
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
      const seedTrack = catalog.getTrackById(seedTrackId);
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
        const fallbackTracks = catalog
          .listActiveTracks()
          .slice(0, Math.max(clampedLimit * 2, 50))
          .filter((t) => t.id !== seedTrack.id);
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
      const clampedLimit = Math.max(1, Math.min(100, limit));
      const albumTracks = catalog.listTracksForAlbum(seedAlbumId);

      const albumFeatureRows = albumTracks
        .map((t) => audioFeatures.getByTrackId(t.id))
        .filter(
          (f): f is TrackAudioFeatures =>
            f !== null && f.status === 'completed' && f.embedding.length > 0,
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

      const allActiveTracks = catalog.listActiveTracks().slice(0, 200);
      const albumTrackIds = new Set(albumTracks.map((t) => t.id));

      const scored: RadioTrackItem[] = [];
      for (const candidate of allActiveTracks) {
        const feat = audioFeatures.getByTrackId(candidate.id);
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
      const artistIdSet = new Set(req.artistIds);
      const albumIdSet = new Set(req.albumIds);

      const allTracks = catalog.listActiveTracks().slice(0, 200);
      const seedTracks: Track[] = [];
      const nonSeedTracks: Track[] = [];

      for (const track of allTracks) {
        const matchesAlbum =
          track.albumId !== null && albumIdSet.has(track.albumId);
        let matchesArtist =
          track.primaryArtistId !== null &&
          artistIdSet.has(track.primaryArtistId);
        if (!matchesArtist && artistIdSet.size > 0) {
          const credits = catalog.getTrackArtists(track.id);
          matchesArtist = credits.some((c) => artistIdSet.has(c.artistId));
        }
        if (matchesAlbum || matchesArtist) {
          seedTracks.push(track);
        } else {
          nonSeedTracks.push(track);
        }
      }

      const featureByTrackId = new Map<string, TrackAudioFeatures>();
      for (const t of allTracks) {
        const feat = audioFeatures.getByTrackId(t.id);
        if (feat && feat.status === 'completed') {
          featureByTrackId.set(t.id, feat);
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
           GROUP BY g.id
           ORDER BY COUNT(tg.track_id) DESC, g.name ASC
           LIMIT 40`,
        )
        .all() as Array<{ name: string }>;

      const artistRows = db
        .prepare(
          `SELECT ar.name
           FROM artists ar
           ORDER BY ar.sort_name ASC, ar.name ASC
           LIMIT 60`,
        )
        .all() as Array<{ name: string }>;

      const albumRows = db
        .prepare(
          `SELECT al.title
           FROM albums al
           ORDER BY al.release_year DESC, al.title ASC
           LIMIT 40`,
        )
        .all() as Array<{ title: string }>;

      // Deliberately select ONLY title (never file_path, raw_tags_json, or file_hash_sha256)
      const trackTitleRows = db
        .prepare(
          `SELECT t.title
           FROM tracks t
           WHERE t.deleted_at IS NULL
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
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE t.deleted_at IS NULL`,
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
           FROM favorites
           WHERE user_id = ? AND entity_type = 'track'`,
        )
        .get(userId) as { cnt: number } | undefined;

      const ratedCountRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM user_track_ratings
           WHERE user_id = ?`,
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
      const hardWhereClauses: string[] = ['t.deleted_at IS NULL'];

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
           INNER JOIN genres g ON g.id = tg.genre_id`,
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
           INNER JOIN artists ar ON ar.id = ta.artist_id`,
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
      const row = db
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

  const scrobbling = {
    getSettingsWithSecret(
      userId: string,
      defaultBaseUrl = 'https://api.listenbrainz.org',
    ): {
      settings: UserScrobbleSettings;
      rawToken: string | null;
    } {
      const row = db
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

    enqueueScrobble(input: {
      userId: string;
      trackId: string;
      listenedAtSec: number;
      payload: Record<string, unknown>;
    }): ScrobbleQueueItem {
      const id = crypto.randomUUID();
      const now = nowIso();
      db.prepare(
        `INSERT INTO scrobble_queue (
           id, user_id, track_id, listened_at_sec, payload_json,
           status, attempt_count, next_attempt_at, last_error, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, NULL, ?, ?)`,
      ).run(
        id,
        input.userId,
        input.trackId,
        Math.max(0, Math.floor(input.listenedAtSec)),
        JSON.stringify(input.payload),
        now,
        now,
        now,
      );

      const list = this.listRecentForUser(input.userId, 50);
      const created = list.find((item) => item.id === id);
      if (!created) {
        throw new DatabaseError(`Failed to load queued scrobble ${id}`);
      }
      return created;
    },

    listDuePendingJobs(
      userId?: string,
      limit = 25,
    ): Array<{
      id: string;
      userId: string;
      trackId: string;
      listenedAtSec: number;
      payload: Record<string, unknown>;
      attemptCount: number;
    }> {
      const now = nowIso();
      const rows = userId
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
      const rows = db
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

      return rows.map((row) => ({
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
      }));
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
      let rangeClause = 'ph.user_id = ? AND t.deleted_at IS NULL';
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
          `SELECT DISTINCT CAST(substr(played_at, 1, 4) AS INTEGER) AS yr
           FROM play_history
           WHERE user_id = ?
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
      const yearPrefix = `${String(selectedYear)}-`;

      const yrOverview = db
        .prepare<
          [string, string],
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
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND substr(ph.played_at, 1, 5) = ?`,
        )
        .get(userId, yearPrefix);

      const yrTopArtistRow = db
        .prepare<
          [string, string],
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
           INNER JOIN artists ar ON ar.id = t.primary_artist_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND substr(ph.played_at, 1, 5) = ?
           GROUP BY ar.id
           ORDER BY play_count DESC, total_listen_ms DESC
           LIMIT 1`,
        )
        .get(userId, yearPrefix);

      const yrTopTrackRow = db
        .prepare<
          [string, string],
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
           LEFT JOIN artists ar ON ar.id = t.primary_artist_id
           LEFT JOIN albums al ON al.id = t.album_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND substr(ph.played_at, 1, 5) = ?
           GROUP BY t.id
           ORDER BY play_count DESC, total_listen_ms DESC
           LIMIT 1`,
        )
        .get(userId, yearPrefix);

      const yrTopGenreRow = db
        .prepare<[string, string], { genre_name: string; cnt: number }>(
          `SELECT g.name AS genre_name, COUNT(*) AS cnt
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           INNER JOIN track_genres tg ON tg.track_id = t.id
           INNER JOIN genres g ON g.id = tg.genre_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND substr(ph.played_at, 1, 5) = ?
           GROUP BY g.id
           ORDER BY cnt DESC, g.name ASC
           LIMIT 1`,
        )
        .get(userId, yearPrefix);

      const yrPeakMonthRow = db
        .prepare<[string, string], { month_key: string; cnt: number }>(
          `SELECT substr(ph.played_at, 1, 7) AS month_key, COUNT(*) AS cnt
           FROM play_history ph
           INNER JOIN tracks t ON t.id = ph.track_id
           WHERE ph.user_id = ?
             AND t.deleted_at IS NULL
             AND substr(ph.played_at, 1, 5) = ?
           GROUP BY month_key
           ORDER BY cnt DESC, month_key DESC
           LIMIT 1`,
        )
        .get(userId, yearPrefix);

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
  };

  interface JamSessionRow {
    id: string;
    name: string;
    host_user_id: string;
    host_username: string;
    invite_code: string;
    status: JamSessionStatus;
    current_track_id: string | null;
    queue_track_ids_json: string;
    current_index: number;
    is_playing: number;
    base_position_ms: number;
    anchor_server_time_ms: number;
    playback_rate: number;
    revision: number;
    invited_user_ids_json: string;
    party_permissions_json?: string;
    party_guests_json?: string;
    created_at: string;
    updated_at: string;
  }

  // Ensure existing on-disk SQLite databases have party_permissions_json and party_guests_json columns
  try {
    const jamColumns = db
      .prepare<[], { name: string }>('PRAGMA table_info(jam_sessions)')
      .all()
      .map((c) => c.name);
    if (jamColumns.length > 0) {
      if (!jamColumns.includes('party_permissions_json')) {
        db.exec(
          "ALTER TABLE jam_sessions ADD COLUMN party_permissions_json TEXT NOT NULL DEFAULT '{}'",
        );
      }
      if (!jamColumns.includes('party_guests_json')) {
        db.exec(
          "ALTER TABLE jam_sessions ADD COLUMN party_guests_json TEXT NOT NULL DEFAULT '[]'",
        );
      }
    }
  } catch {
    // Table may not exist if migrations have not been run yet
  }

  interface JamParticipantRow {
    session_id: string;
    user_id: string;
    username: string;
    role: JamRole;
    joined_at: string;
    last_seen_at: string;
  }

  interface JamSuggestionRow {
    id: string;
    session_id: string;
    user_id: string;
    username: string;
    track_id: string;
    note: string | null;
    status: JamSuggestionStatus;
    created_at: string;
    resolved_at: string | null;
  }

  const StringIdsArraySchema = z.array(z.string().min(1));
  const PartyGuestsArraySchema = z.array(PartyGuestEntrySchema);

  function parseStringIdsArray(raw: string): string[] {
    try {
      const parsed: unknown = JSON.parse(raw);
      const res = StringIdsArraySchema.safeParse(parsed);
      return res.success ? res.data : [];
    } catch {
      return [];
    }
  }

  function parsePartyPermissions(raw?: string): PartyPermissions {
    if (!raw) return { ...DEFAULT_PARTY_PERMISSIONS };
    try {
      const parsed: unknown = JSON.parse(raw);
      const res = PartyPermissionsSchema.safeParse(parsed);
      return res.success ? res.data : { ...DEFAULT_PARTY_PERMISSIONS };
    } catch {
      return { ...DEFAULT_PARTY_PERMISSIONS };
    }
  }

  function parsePartyGuests(raw?: string): PartyGuestEntry[] {
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      const res = PartyGuestsArraySchema.safeParse(parsed);
      return res.success ? res.data : [];
    } catch {
      return [];
    }
  }

  function assertPartySessionNotTimedOut(
    row: JamSessionRow,
    permissions: PartyPermissions,
    nowMs: number,
  ): void {
    if (permissions.sessionTimeoutMinutes <= 0) return;
    const createdMs = Date.parse(row.created_at);
    if (
      Number.isFinite(createdMs) &&
      nowMs - createdMs > permissions.sessionTimeoutMinutes * 60_000
    ) {
      throw new ForbiddenError(
        'Diese Party-Session ist abgelaufen (Timeout erreicht).',
      );
    }
  }

  function generateJamInviteCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.randomBytes(8);
    let out = '';
    for (const b of bytes) {
      out += alphabet[b % alphabet.length] ?? 'A';
    }
    return out;
  }

  function findUserByIdOptional(userId: string) {
    try {
      return users.getUserById(userId);
    } catch {
      return null;
    }
  }

  function findTrackByIdOptional(trackId: string): Track | null {
    try {
      return catalog.getTrackById(trackId);
    } catch {
      return null;
    }
  }

  function hydrateJamSessionRow(
    row: JamSessionRow,
    options?: {
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    },
  ): JamSession {
    const nowMs = options?.nowMs ?? Date.now();
    const connectedSet = options?.connectedUserIds;
    const queueTrackIds = parseStringIdsArray(row.queue_track_ids_json);
    const invitedUserIds = parseStringIdsArray(row.invited_user_ids_json);

    const queueTracks: Track[] = [];
    const trackById = new Map<string, Track>();
    for (const trackId of queueTrackIds) {
      const existing = trackById.get(trackId);
      if (existing) {
        queueTracks.push(existing);
        continue;
      }
      const fetched = findTrackByIdOptional(trackId);
      if (fetched) {
        trackById.set(trackId, fetched);
        queueTracks.push(fetched);
      }
    }

    let currentTrack: Track | null = null;
    if (row.current_track_id) {
      currentTrack =
        trackById.get(row.current_track_id) ??
        findTrackByIdOptional(row.current_track_id) ??
        null;
    }

    const participantRows = db
      .prepare<[string], JamParticipantRow>(
        `SELECT
           jp.session_id,
           jp.user_id,
           u.username,
           jp.role,
           jp.joined_at,
           jp.last_seen_at
         FROM jam_participants jp
         INNER JOIN users u ON u.id = jp.user_id
         WHERE jp.session_id = ?
         ORDER BY CASE WHEN jp.role = 'host' THEN 0 ELSE 1 END ASC, jp.joined_at ASC`,
      )
      .all(row.id);

    const participants: JamParticipant[] = participantRows.map((p) => ({
      sessionId: p.session_id,
      userId: p.user_id,
      username: p.username,
      role: p.role,
      connected: connectedSet ? connectedSet.has(p.user_id) : false,
      joinedAt: p.joined_at,
      lastSeenAt: p.last_seen_at,
    }));

    const suggestionRows = db
      .prepare<[string], JamSuggestionRow>(
        `SELECT
           js.id,
           js.session_id,
           js.user_id,
           u.username,
           js.track_id,
           js.note,
           js.status,
           js.created_at,
           js.resolved_at
         FROM jam_suggestions js
         INNER JOIN users u ON u.id = js.user_id
         WHERE js.session_id = ?
         ORDER BY js.created_at DESC
         LIMIT 50`,
      )
      .all(row.id);

    const suggestions: JamSuggestion[] = [];
    for (const s of suggestionRows) {
      const track =
        trackById.get(s.track_id) ?? findTrackByIdOptional(s.track_id);
      if (!track) continue;
      suggestions.push({
        id: s.id,
        sessionId: s.session_id,
        userId: s.user_id,
        username: s.username,
        trackId: s.track_id,
        track,
        note: s.note,
        status: s.status,
        createdAt: s.created_at,
        resolvedAt: s.resolved_at,
      });
    }

    const isPlaying = row.is_playing === 1;
    const currentPositionMs = computeAuthoritativeJamPositionMs(
      {
        isPlaying,
        basePositionMs: row.base_position_ms,
        anchorServerTimeMs: row.anchor_server_time_ms,
        playbackRate: row.playback_rate,
        trackDurationMs: currentTrack?.durationMs ?? null,
      },
      nowMs,
    );

    const partyPermissions = parsePartyPermissions(row.party_permissions_json);
    const partyGuests = parsePartyGuests(row.party_guests_json);

    return {
      id: row.id,
      name: row.name,
      hostUserId: row.host_user_id,
      hostUsername: row.host_username,
      inviteCode: row.invite_code,
      status: row.status,
      currentTrackId: row.current_track_id,
      currentTrack,
      queueTrackIds,
      queueTracks,
      currentIndex: row.current_index,
      isPlaying,
      basePositionMs: row.base_position_ms,
      anchorServerTimeMs: row.anchor_server_time_ms,
      currentPositionMs,
      serverTimeMs: nowMs,
      playbackRate: row.playback_rate,
      revision: row.revision,
      invitedUserIds,
      participants,
      suggestions,
      partyPermissions,
      partyGuests,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function selectJamSessionRowById(
    sessionId: string,
  ): JamSessionRow | undefined {
    return db
      .prepare<[string], JamSessionRow>(
        `SELECT
           js.*,
           u.username AS host_username
         FROM jam_sessions js
         INNER JOIN users u ON u.id = js.host_user_id
         WHERE js.id = ?`,
      )
      .get(sessionId);
  }

  const jams = {
    createSession(input: {
      name: string;
      hostUserId: string;
      initialTrackIds?: string[] | undefined;
      currentTrackId?: string | null | undefined;
      invitedUserIds?: string[] | undefined;
      isPlaying?: boolean | undefined;
      positionMs?: number | undefined;
      partyPermissions?:
        | { [K in keyof PartyPermissions]?: PartyPermissions[K] | undefined }
        | undefined;
      nowMs?: number | undefined;
      connectedUserIds?: ReadonlySet<string> | undefined;
    }): JamSession {
      const now = nowIso();
      const nowMs = input.nowMs ?? Date.now();
      const id = generateId();

      const validQueueIds: string[] = [];
      for (const tid of input.initialTrackIds ?? []) {
        if (findTrackByIdOptional(tid)) {
          validQueueIds.push(tid);
        }
      }

      let currentTrackId: string | null = null;
      let currentIndex = 0;

      if (input.currentTrackId && findTrackByIdOptional(input.currentTrackId)) {
        currentTrackId = input.currentTrackId;
        const idx = validQueueIds.indexOf(currentTrackId);
        if (idx >= 0) {
          currentIndex = idx;
        } else {
          validQueueIds.unshift(currentTrackId);
          currentIndex = 0;
        }
      } else if (validQueueIds.length > 0) {
        currentTrackId = validQueueIds[0] ?? null;
        currentIndex = 0;
      }

      const invitedSet = new Set<string>();
      for (const uid of input.invitedUserIds ?? []) {
        if (uid !== input.hostUserId && findUserByIdOptional(uid)) {
          invitedSet.add(uid);
        }
      }

      let inviteCode = generateJamInviteCode();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const collision = db
          .prepare<[string], { id: string }>(
            'SELECT id FROM jam_sessions WHERE invite_code = ?',
          )
          .get(inviteCode);
        if (!collision) break;
        inviteCode = generateJamInviteCode();
      }

      const isPlaying = Boolean(input.isPlaying && currentTrackId);
      const basePositionMs = Math.max(0, Math.round(input.positionMs ?? 0));
      const initialPermissions = PartyPermissionsSchema.parse({
        ...DEFAULT_PARTY_PERMISSIONS,
        ...(input.partyPermissions ?? {}),
      });

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO jam_sessions (
             id, name, host_user_id, invite_code, status,
             current_track_id, queue_track_ids_json, current_index,
             is_playing, base_position_ms, anchor_server_time_ms,
             playback_rate, revision, invited_user_ids_json,
             party_permissions_json, party_guests_json,
             created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, 1.0, 1, ?, ?, '[]', ?, ?)`,
        ).run(
          id,
          input.name.trim(),
          input.hostUserId,
          inviteCode,
          currentTrackId,
          JSON.stringify(validQueueIds),
          currentIndex,
          isPlaying ? 1 : 0,
          basePositionMs,
          nowMs,
          JSON.stringify([...invitedSet]),
          JSON.stringify(initialPermissions),
          now,
          now,
        );

        db.prepare(
          `INSERT INTO jam_participants (
             session_id, user_id, role, joined_at, last_seen_at
           ) VALUES (?, ?, 'host', ?, ?)`,
        ).run(id, input.hostUserId, now, now);
      });

      tx();

      const row = selectJamSessionRowById(id);
      if (!row) {
        throw new DatabaseError('Failed to create Jam session');
      }
      return hydrateJamSessionRow(row, {
        connectedUserIds: input.connectedUserIds,
        nowMs,
      });
    },

    getSessionById(
      sessionId: string,
      options?: {
        connectedUserIds?: ReadonlySet<string> | undefined;
        nowMs?: number | undefined;
      },
    ): JamSession | undefined {
      const row = selectJamSessionRowById(sessionId);
      if (!row) return undefined;
      return hydrateJamSessionRow(row, options);
    },

    getSessionByInviteCode(
      inviteCode: string,
      options?: {
        connectedUserIds?: ReadonlySet<string> | undefined;
        nowMs?: number | undefined;
      },
    ): JamSession | undefined {
      const normalized = inviteCode.trim().toUpperCase();
      const row = db
        .prepare<[string], JamSessionRow>(
          `SELECT
             js.*,
             u.username AS host_username
           FROM jam_sessions js
           INNER JOIN users u ON u.id = js.host_user_id
           WHERE UPPER(js.invite_code) = ? AND js.status = 'active'`,
        )
        .get(normalized);
      if (!row) return undefined;
      return hydrateJamSessionRow(row, options);
    },

    isUserParticipant(sessionId: string, userId: string): boolean {
      const row = db
        .prepare<[string, string], { role: JamRole }>(
          `SELECT role FROM jam_participants WHERE session_id = ? AND user_id = ?`,
        )
        .get(sessionId, userId);
      return Boolean(row);
    },

    canUserViewSession(sessionId: string, userId: string): boolean {
      const row = selectJamSessionRowById(sessionId);
      if (!row || row.status !== 'active') return false;
      if (row.host_user_id === userId) return true;
      if (this.isUserParticipant(sessionId, userId)) return true;
      const invited = parseStringIdsArray(row.invited_user_ids_json);
      return invited.includes(userId);
    },

    listAccessibleSessions(
      userId: string,
      options?: {
        connectedUsersBySession?:
          ReadonlyMap<string, ReadonlySet<string>> | undefined;
        nowMs?: number | undefined;
      },
    ): JamSessionSummary[] {
      const rows = db
        .prepare<[], JamSessionRow>(
          `SELECT
             js.*,
             u.username AS host_username
           FROM jam_sessions js
           INNER JOIN users u ON u.id = js.host_user_id
           WHERE js.status = 'active'
           ORDER BY js.updated_at DESC
           LIMIT 50`,
        )
        .all();

      const results: JamSessionSummary[] = [];
      for (const row of rows) {
        const participantRows = db
          .prepare<[string], { user_id: string; role: JamRole }>(
            `SELECT user_id, role FROM jam_participants WHERE session_id = ?`,
          )
          .all(row.id);

        const myParticipant = participantRows.find((p) => p.user_id === userId);
        const invitedIds = parseStringIdsArray(row.invited_user_ids_json);
        const isInvited = invitedIds.includes(userId);

        if (!myParticipant && !isInvited) {
          continue;
        }

        const connectedSet = options?.connectedUsersBySession?.get(row.id);
        let connectedCount = 0;
        if (connectedSet) {
          for (const p of participantRows) {
            if (connectedSet.has(p.user_id)) {
              connectedCount += 1;
            }
          }
        }

        const currentTrack = row.current_track_id
          ? (findTrackByIdOptional(row.current_track_id) ?? null)
          : null;

        results.push({
          id: row.id,
          name: row.name,
          hostUserId: row.host_user_id,
          hostUsername: row.host_username,
          currentTrack,
          isPlaying: row.is_playing === 1,
          participantCount: participantRows.length,
          connectedCount,
          myRole: myParticipant?.role ?? null,
          isInvited,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        });
      }

      return results;
    },

    inviteUser(params: {
      sessionId: string;
      actorUserId: string;
      targetUserId: string;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): JamSession {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      if (row.host_user_id !== params.actorUserId) {
        throw new ForbiddenError('Only the Jam host can invite users');
      }
      const targetUser = findUserByIdOptional(params.targetUserId);
      if (!targetUser || !targetUser.isActive) {
        throw new NotFoundError('Target user not found');
      }

      const invited = new Set(parseStringIdsArray(row.invited_user_ids_json));
      invited.add(targetUser.id);
      const now = nowIso();

      db.prepare(
        `UPDATE jam_sessions
         SET invited_user_ids_json = ?, revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      ).run(JSON.stringify([...invited]), now, params.sessionId);

      const updated = selectJamSessionRowById(params.sessionId);
      if (!updated) throw new NotFoundError('Jam session not found');
      return hydrateJamSessionRow(updated, {
        connectedUserIds: params.connectedUserIds,
        nowMs: params.nowMs,
      });
    },

    joinSession(params: {
      sessionId: string;
      userId: string;
      inviteCode?: string | undefined;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): JamSession {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }

      const existing = db
        .prepare<[string, string], { role: JamRole }>(
          `SELECT role FROM jam_participants WHERE session_id = ? AND user_id = ?`,
        )
        .get(params.sessionId, params.userId);

      const now = nowIso();
      if (existing) {
        db.prepare(
          `UPDATE jam_participants SET last_seen_at = ? WHERE session_id = ? AND user_id = ?`,
        ).run(now, params.sessionId, params.userId);
        return hydrateJamSessionRow(row, {
          connectedUserIds: params.connectedUserIds,
          nowMs: params.nowMs,
        });
      }

      const invitedIds = parseStringIdsArray(row.invited_user_ids_json);
      const isExplicitlyInvited = invitedIds.includes(params.userId);
      const providedCode = params.inviteCode?.trim().toUpperCase() ?? '';
      const hasValidCode =
        providedCode.length > 0 &&
        providedCode === row.invite_code.toUpperCase();

      if (!isExplicitlyInvited && !hasValidCode) {
        throw new ForbiddenError(
          'You are not invited to this Jam session and did not provide a valid invite code',
        );
      }

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO jam_participants (
             session_id, user_id, role, joined_at, last_seen_at
           ) VALUES (?, ?, 'listener', ?, ?)`,
        ).run(params.sessionId, params.userId, now, now);

        db.prepare(
          `UPDATE jam_sessions
           SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(now, params.sessionId);
      });
      tx();

      const updated = selectJamSessionRowById(params.sessionId);
      if (!updated) throw new NotFoundError('Jam session not found');
      return hydrateJamSessionRow(updated, {
        connectedUserIds: params.connectedUserIds,
        nowMs: params.nowMs,
      });
    },

    leaveSession(params: {
      sessionId: string;
      userId: string;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): {
      status: JamSessionStatus;
      previousHostUserId: string;
      newHostUserId: string | null;
      newHostUsername: string | null;
      session: JamSession | null;
    } {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }

      const existing = db
        .prepare<[string, string], { role: JamRole }>(
          `SELECT role FROM jam_participants WHERE session_id = ? AND user_id = ?`,
        )
        .get(params.sessionId, params.userId);

      if (!existing) {
        throw new ForbiddenError(
          'You are not a participant of this Jam session',
        );
      }

      const now = nowIso();
      const previousHostUserId = row.host_user_id;

      const tx = db.transaction(
        (): {
          nextStatus: JamSessionStatus;
          newHostUserId: string | null;
          newHostUsername: string | null;
        } => {
          db.prepare(
            `DELETE FROM jam_participants WHERE session_id = ? AND user_id = ?`,
          ).run(params.sessionId, params.userId);

          const remaining = db
            .prepare<[string], JamParticipantRow>(
              `SELECT
                 jp.session_id,
                 jp.user_id,
                 u.username,
                 jp.role,
                 jp.joined_at,
                 jp.last_seen_at
               FROM jam_participants jp
               INNER JOIN users u ON u.id = jp.user_id
               WHERE jp.session_id = ?
               ORDER BY jp.joined_at ASC, jp.user_id ASC`,
            )
            .all(params.sessionId);

          const firstRemaining = remaining[0];
          if (!firstRemaining) {
            db.prepare(
              `UPDATE jam_sessions
               SET status = 'closed', is_playing = 0, revision = revision + 1, updated_at = ?
               WHERE id = ?`,
            ).run(now, params.sessionId);
            return {
              nextStatus: 'closed',
              newHostUserId: null,
              newHostUsername: null,
            };
          }

          if (params.userId === previousHostUserId) {
            db.prepare(
              `UPDATE jam_participants
               SET role = 'host'
               WHERE session_id = ? AND user_id = ?`,
            ).run(params.sessionId, firstRemaining.user_id);

            db.prepare(
              `UPDATE jam_sessions
               SET host_user_id = ?, revision = revision + 1, updated_at = ?
               WHERE id = ?`,
            ).run(firstRemaining.user_id, now, params.sessionId);

            return {
              nextStatus: 'active',
              newHostUserId: firstRemaining.user_id,
              newHostUsername: firstRemaining.username,
            };
          }

          db.prepare(
            `UPDATE jam_sessions
             SET revision = revision + 1, updated_at = ?
             WHERE id = ?`,
          ).run(now, params.sessionId);

          return {
            nextStatus: 'active',
            newHostUserId: row.host_user_id,
            newHostUsername: row.host_username,
          };
        },
      );

      const { nextStatus, newHostUserId, newHostUsername } = tx();

      if (nextStatus === 'closed') {
        return {
          status: 'closed',
          previousHostUserId,
          newHostUserId: null,
          newHostUsername: null,
          session: null,
        };
      }

      const updated = selectJamSessionRowById(params.sessionId);
      return {
        status: 'active',
        previousHostUserId,
        newHostUserId,
        newHostUsername,
        session: updated
          ? hydrateJamSessionRow(updated, {
              connectedUserIds: params.connectedUserIds,
              nowMs: params.nowMs,
            })
          : null,
      };
    },

    transferHost(params: {
      sessionId: string;
      actorUserId: string;
      newHostUserId: string;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): {
      previousHostUserId: string;
      newHostUserId: string;
      newHostUsername: string;
      session: JamSession;
    } {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      if (row.host_user_id !== params.actorUserId) {
        throw new ForbiddenError(
          'Only the current Jam host can transfer host control',
        );
      }

      const targetParticipant = db
        .prepare<[string, string], JamParticipantRow>(
          `SELECT
             jp.session_id,
             jp.user_id,
             u.username,
             jp.role,
             jp.joined_at,
             jp.last_seen_at
           FROM jam_participants jp
           INNER JOIN users u ON u.id = jp.user_id
           WHERE jp.session_id = ? AND jp.user_id = ?`,
        )
        .get(params.sessionId, params.newHostUserId);

      if (!targetParticipant) {
        throw new ValidationError(
          'New host must be an active participant of this Jam session',
        );
      }

      const now = nowIso();
      const previousHostUserId = row.host_user_id;

      const tx = db.transaction(() => {
        db.prepare(
          `UPDATE jam_participants
           SET role = 'listener'
           WHERE session_id = ? AND user_id = ?`,
        ).run(params.sessionId, previousHostUserId);

        db.prepare(
          `UPDATE jam_participants
           SET role = 'host'
           WHERE session_id = ? AND user_id = ?`,
        ).run(params.sessionId, params.newHostUserId);

        db.prepare(
          `UPDATE jam_sessions
           SET host_user_id = ?, revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(params.newHostUserId, now, params.sessionId);
      });

      tx();

      const updated = selectJamSessionRowById(params.sessionId);
      if (!updated) throw new NotFoundError('Jam session not found');
      return {
        previousHostUserId,
        newHostUserId: params.newHostUserId,
        newHostUsername: targetParticipant.username,
        session: hydrateJamSessionRow(updated, {
          connectedUserIds: params.connectedUserIds,
          nowMs: params.nowMs,
        }),
      };
    },

    applyControlAction(params: {
      sessionId: string;
      actorUserId: string;
      control: JamControlAction;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): JamSession {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      if (row.host_user_id !== params.actorUserId) {
        throw new ForbiddenError(
          'Only the Jam host can control playback or queue',
        );
      }

      const nowMs = params.nowMs ?? Date.now();
      const now = nowIso();
      let queueIds = parseStringIdsArray(row.queue_track_ids_json);
      let currentIndex = row.current_index;
      let currentTrackId = row.current_track_id;
      let isPlaying = row.is_playing === 1;
      const currentTrack = currentTrackId
        ? (findTrackByIdOptional(currentTrackId) ?? null)
        : null;

      let basePositionMs = computeAuthoritativeJamPositionMs(
        {
          isPlaying,
          basePositionMs: row.base_position_ms,
          anchorServerTimeMs: row.anchor_server_time_ms,
          playbackRate: row.playback_rate,
          trackDurationMs: currentTrack?.durationMs ?? null,
        },
        nowMs,
      );

      const { control } = params;
      switch (control.action) {
        case 'play': {
          if (typeof control.positionMs === 'number') {
            basePositionMs = Math.max(0, Math.round(control.positionMs));
          }
          if (!currentTrackId && queueIds.length > 0) {
            currentIndex = Math.min(currentIndex, queueIds.length - 1);
            currentTrackId = queueIds[currentIndex] ?? null;
          }
          isPlaying = Boolean(currentTrackId);
          break;
        }
        case 'pause': {
          if (typeof control.positionMs === 'number') {
            basePositionMs = Math.max(0, Math.round(control.positionMs));
          }
          isPlaying = false;
          break;
        }
        case 'seek': {
          const maxDur = currentTrack?.durationMs ?? null;
          const requested = Math.max(0, Math.round(control.positionMs));
          basePositionMs =
            maxDur !== null && maxDur > 0
              ? Math.min(requested, maxDur)
              : requested;
          break;
        }
        case 'next': {
          if (queueIds.length > 0) {
            const nextIdx = Math.min(currentIndex + 1, queueIds.length - 1);
            currentIndex = nextIdx;
            currentTrackId = queueIds[currentIndex] ?? null;
            basePositionMs = 0;
          }
          break;
        }
        case 'previous': {
          if (basePositionMs > 3000) {
            basePositionMs = 0;
          } else if (queueIds.length > 0) {
            const prevIdx = Math.max(0, currentIndex - 1);
            currentIndex = prevIdx;
            currentTrackId = queueIds[currentIndex] ?? null;
            basePositionMs = 0;
          }
          break;
        }
        case 'select_queue_index': {
          if (control.index < 0 || control.index >= queueIds.length) {
            throw new ValidationError('Queue index out of bounds');
          }
          currentIndex = control.index;
          currentTrackId = queueIds[currentIndex] ?? null;
          basePositionMs = 0;
          if (typeof control.isPlaying === 'boolean') {
            isPlaying = control.isPlaying && Boolean(currentTrackId);
          }
          break;
        }
        case 'set_queue': {
          const validIds: string[] = [];
          for (const tid of control.trackIds) {
            if (findTrackByIdOptional(tid)) {
              validIds.push(tid);
            }
          }
          queueIds = validIds;
          if (queueIds.length === 0) {
            currentIndex = 0;
            currentTrackId = null;
            basePositionMs = 0;
            isPlaying = false;
          } else {
            currentIndex = Math.min(
              Math.max(0, control.currentIndex ?? 0),
              queueIds.length - 1,
            );
            currentTrackId = queueIds[currentIndex] ?? null;
            basePositionMs = 0;
            if (typeof control.isPlaying === 'boolean') {
              isPlaying = control.isPlaying;
            }
          }
          break;
        }
        case 'append_queue': {
          const track = findTrackByIdOptional(control.trackId);
          if (!track) {
            throw new NotFoundError(`Track not found: ${control.trackId}`);
          }
          if (queueIds.length === 0) {
            queueIds = [track.id];
            currentIndex = 0;
            currentTrackId = track.id;
            basePositionMs = 0;
          } else if (control.playNext) {
            const insertAt = Math.min(currentIndex + 1, queueIds.length);
            queueIds.splice(insertAt, 0, track.id);
          } else {
            queueIds.push(track.id);
          }
          break;
        }
        case 'remove_queue_index': {
          if (control.index < 0 || control.index >= queueIds.length) {
            throw new ValidationError('Queue index out of bounds');
          }
          queueIds.splice(control.index, 1);
          if (queueIds.length === 0) {
            currentIndex = 0;
            currentTrackId = null;
            basePositionMs = 0;
            isPlaying = false;
          } else if (control.index < currentIndex) {
            currentIndex = Math.max(0, currentIndex - 1);
          } else if (control.index === currentIndex) {
            currentIndex = Math.min(currentIndex, queueIds.length - 1);
            currentTrackId = queueIds[currentIndex] ?? null;
            basePositionMs = 0;
          }
          break;
        }
        case 'move_queue_item': {
          if (
            control.fromIndex < 0 ||
            control.fromIndex >= queueIds.length ||
            control.toIndex < 0 ||
            control.toIndex >= queueIds.length
          ) {
            throw new ValidationError('Queue index out of bounds');
          }
          if (control.fromIndex !== control.toIndex) {
            const [moved] = queueIds.splice(control.fromIndex, 1);
            if (moved) {
              queueIds.splice(control.toIndex, 0, moved);
              if (currentIndex === control.fromIndex) {
                currentIndex = control.toIndex;
              } else if (
                control.fromIndex < currentIndex &&
                control.toIndex >= currentIndex
              ) {
                currentIndex = Math.max(0, currentIndex - 1);
              } else if (
                control.fromIndex > currentIndex &&
                control.toIndex <= currentIndex
              ) {
                currentIndex = Math.min(queueIds.length - 1, currentIndex + 1);
              }
            }
          }
          break;
        }
      }

      db.prepare(
        `UPDATE jam_sessions
         SET current_track_id = ?,
             queue_track_ids_json = ?,
             current_index = ?,
             is_playing = ?,
             base_position_ms = ?,
             anchor_server_time_ms = ?,
             revision = revision + 1,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        currentTrackId,
        JSON.stringify(queueIds),
        currentIndex,
        isPlaying ? 1 : 0,
        basePositionMs,
        nowMs,
        now,
        params.sessionId,
      );

      const updated = selectJamSessionRowById(params.sessionId);
      if (!updated) throw new NotFoundError('Jam session not found');
      return hydrateJamSessionRow(updated, {
        connectedUserIds: params.connectedUserIds,
        nowMs,
      });
    },

    createSuggestion(params: {
      sessionId: string;
      userId: string;
      trackId: string;
      note?: string | null | undefined;
    }): JamSuggestion {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      if (!this.isUserParticipant(params.sessionId, params.userId)) {
        throw new ForbiddenError(
          'Only participants of this Jam session can suggest tracks',
        );
      }
      const track = findTrackByIdOptional(params.trackId);
      if (!track) {
        throw new NotFoundError(`Track not found: ${params.trackId}`);
      }
      const user = findUserByIdOptional(params.userId);
      if (!user) {
        throw new NotFoundError('User not found');
      }

      const id = generateId();
      const now = nowIso();
      const cleanNote = params.note?.trim() ? params.note.trim() : null;

      db.prepare(
        `INSERT INTO jam_suggestions (
           id, session_id, user_id, track_id, note, status, created_at, resolved_at
         ) VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL)`,
      ).run(id, params.sessionId, params.userId, track.id, cleanNote, now);

      db.prepare(
        `UPDATE jam_sessions SET revision = revision + 1, updated_at = ? WHERE id = ?`,
      ).run(now, params.sessionId);

      return {
        id,
        sessionId: params.sessionId,
        userId: params.userId,
        username: user.username,
        trackId: track.id,
        track,
        note: cleanNote,
        status: 'pending',
        createdAt: now,
        resolvedAt: null,
      };
    },

    resolveSuggestion(params: {
      sessionId: string;
      suggestionId: string;
      actorUserId: string;
      decision: 'accept' | 'reject';
      playNext?: boolean | undefined;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): JamSession {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      if (row.host_user_id !== params.actorUserId) {
        throw new ForbiddenError(
          'Only the Jam host can resolve track suggestions',
        );
      }

      const suggestion = db
        .prepare<
          [string, string],
          { id: string; track_id: string; status: JamSuggestionStatus }
        >(
          `SELECT id, track_id, status
           FROM jam_suggestions
           WHERE id = ? AND session_id = ?`,
        )
        .get(params.suggestionId, params.sessionId);

      if (!suggestion) {
        throw new NotFoundError('Track suggestion not found');
      }
      if (suggestion.status !== 'pending') {
        throw new ValidationError('Track suggestion has already been resolved');
      }

      const now = nowIso();
      const newStatus: JamSuggestionStatus =
        params.decision === 'accept' ? 'accepted' : 'rejected';

      const tx = db.transaction(() => {
        db.prepare(
          `UPDATE jam_suggestions
           SET status = ?, resolved_at = ?
           WHERE id = ?`,
        ).run(newStatus, now, suggestion.id);

        if (params.decision === 'accept') {
          this.applyControlAction({
            sessionId: params.sessionId,
            actorUserId: params.actorUserId,
            control: {
              action: 'append_queue',
              trackId: suggestion.track_id,
              playNext: params.playNext,
            },
            connectedUserIds: params.connectedUserIds,
            nowMs: params.nowMs,
          });
        } else {
          db.prepare(
            `UPDATE jam_sessions SET revision = revision + 1, updated_at = ? WHERE id = ?`,
          ).run(now, params.sessionId);
        }
      });

      tx();

      const updated = selectJamSessionRowById(params.sessionId);
      if (!updated) throw new NotFoundError('Jam session not found');
      return hydrateJamSessionRow(updated, {
        connectedUserIds: params.connectedUserIds,
        nowMs: params.nowMs,
      });
    },

    closeSession(params: { sessionId: string; actorUserId: string }): void {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      if (row.host_user_id !== params.actorUserId) {
        throw new ForbiddenError('Only the Jam host can close the session');
      }
      const now = nowIso();
      db.prepare(
        `UPDATE jam_sessions
         SET status = 'closed', is_playing = 0, revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      ).run(now, params.sessionId);
    },

    touchParticipant(sessionId: string, userId: string): void {
      db.prepare(
        `UPDATE jam_participants
         SET last_seen_at = ?
         WHERE session_id = ? AND user_id = ?`,
      ).run(nowIso(), sessionId, userId);
    },

    updatePartyPermissions(params: {
      sessionId: string;
      actorUserId: string;
      updates: UpdatePartyPermissionsRequest;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): JamSession {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      const actor = findUserByIdOptional(params.actorUserId);
      const isAdmin = actor?.roleName === 'admin';
      if (row.host_user_id !== params.actorUserId && !isAdmin) {
        throw new ForbiddenError(
          'Only the session host or an administrator can update Party permissions',
        );
      }

      const currentPermissions = parsePartyPermissions(
        row.party_permissions_json,
      );
      const merged = PartyPermissionsSchema.parse({
        ...currentPermissions,
        ...params.updates,
      });
      const now = nowIso();

      db.prepare(
        `UPDATE jam_sessions
         SET party_permissions_json = ?, revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      ).run(JSON.stringify(merged), now, params.sessionId);

      const updated = selectJamSessionRowById(params.sessionId);
      if (!updated) throw new NotFoundError('Jam session not found');
      return hydrateJamSessionRow(updated, {
        connectedUserIds: params.connectedUserIds,
        nowMs: params.nowMs,
      });
    },

    managePartyGuest(params: {
      sessionId: string;
      actorUserId: string;
      guestId: string;
      action: 'reset_quota' | 'toggle_block' | 'remove';
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): JamSession {
      const row = selectJamSessionRowById(params.sessionId);
      if (!row || row.status !== 'active') {
        throw new NotFoundError('Active Jam session not found');
      }
      const actor = findUserByIdOptional(params.actorUserId);
      const isAdmin = actor?.roleName === 'admin';
      if (row.host_user_id !== params.actorUserId && !isAdmin) {
        throw new ForbiddenError(
          'Only the session host or an administrator can manage Party guests',
        );
      }

      let guests = parsePartyGuests(row.party_guests_json);
      const targetIdx = guests.findIndex((g) => g.guestId === params.guestId);
      if (targetIdx === -1) {
        throw new NotFoundError('Party guest not found');
      }

      if (params.action === 'remove') {
        guests = guests.filter((g) => g.guestId !== params.guestId);
      } else {
        guests = guests.map((g) => {
          if (g.guestId !== params.guestId) return g;
          if (params.action === 'reset_quota') {
            return {
              ...g,
              tracksAddedCount: 0,
              lastActionAtMs: null,
            };
          }
          return {
            ...g,
            isBlocked: !g.isBlocked,
          };
        });
      }

      const now = nowIso();
      db.prepare(
        `UPDATE jam_sessions
         SET party_guests_json = ?, revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      ).run(JSON.stringify(guests), now, params.sessionId);

      const updated = selectJamSessionRowById(params.sessionId);
      if (!updated) throw new NotFoundError('Jam session not found');
      return hydrateJamSessionRow(updated, {
        connectedUserIds: params.connectedUserIds,
        nowMs: params.nowMs,
      });
    },

    joinPartyGuest(params: {
      inviteCode: string;
      nickname: string;
      guestId?: string | undefined;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): { session: JamSession; guest: PartyGuestEntry } {
      const nowMs = params.nowMs ?? Date.now();
      const normalizedCode = params.inviteCode.trim().toUpperCase();
      const row = db
        .prepare<[string], JamSessionRow>(
          `SELECT
             js.*,
             u.username AS host_username
           FROM jam_sessions js
           INNER JOIN users u ON u.id = js.host_user_id
           WHERE UPPER(js.invite_code) = ? AND js.status = 'active'`,
        )
        .get(normalizedCode);

      if (!row) {
        throw new NotFoundError(
          'Keine aktive Party-Session mit diesem Code gefunden.',
        );
      }

      const permissions = parsePartyPermissions(row.party_permissions_json);
      if (!permissions.partyModeEnabled || !permissions.guestAccessEnabled) {
        throw new ForbiddenError(
          'Der Gast-Zugang für diese Party-Session wurde vom Admin deaktiviert.',
        );
      }
      assertPartySessionNotTimedOut(row, permissions, nowMs);

      const cleanNickname = params.nickname.trim().slice(0, 40);
      if (!cleanNickname) {
        throw new ValidationError('Bitte gib deinen Namen ein.');
      }

      const guests = parsePartyGuests(row.party_guests_json);
      const requestedId = params.guestId?.trim();
      let guest = requestedId
        ? guests.find((g) => g.guestId === requestedId)
        : undefined;

      const now = nowIso();
      if (guest) {
        guest = {
          ...guest,
          nickname: cleanNickname,
        };
        const idx = guests.findIndex((g) => g.guestId === guest?.guestId);
        if (idx >= 0) {
          guests[idx] = guest;
        }
      } else {
        guest = {
          guestId: `guest_${generateId().slice(0, 12)}`,
          nickname: cleanNickname,
          tracksAddedCount: 0,
          lastActionAtMs: null,
          isBlocked: false,
          joinedAt: now,
        };
        guests.push(guest);
      }

      db.prepare(
        `UPDATE jam_sessions
         SET party_guests_json = ?, revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      ).run(JSON.stringify(guests), now, row.id);

      const updated = selectJamSessionRowById(row.id);
      if (!updated) throw new NotFoundError('Jam session not found');
      const session = hydrateJamSessionRow(updated, {
        connectedUserIds: params.connectedUserIds,
        nowMs,
      });

      return { session, guest };
    },

    getPartyGuestState(params: {
      inviteCode: string;
      guestId?: string | undefined;
      searchQuery?: string | undefined;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): {
      session: JamSession;
      guest: PartyGuestEntry | null;
      remainingQuota: number;
      cooldownRemainingSec: number;
      catalogTracks: Track[];
    } {
      const nowMs = params.nowMs ?? Date.now();
      const normalizedCode = params.inviteCode.trim().toUpperCase();
      const row = db
        .prepare<[string], JamSessionRow>(
          `SELECT
             js.*,
             u.username AS host_username
           FROM jam_sessions js
           INNER JOIN users u ON u.id = js.host_user_id
           WHERE UPPER(js.invite_code) = ? AND js.status = 'active'`,
        )
        .get(normalizedCode);

      if (!row) {
        throw new NotFoundError(
          'Keine aktive Party-Session mit diesem Code gefunden.',
        );
      }

      const permissions = parsePartyPermissions(row.party_permissions_json);
      const guests = parsePartyGuests(row.party_guests_json);
      const guest = params.guestId
        ? (guests.find((g) => g.guestId === params.guestId) ?? null)
        : null;

      const remainingQuota = guest
        ? Math.max(0, permissions.maxTracksPerGuest - guest.tracksAddedCount)
        : permissions.maxTracksPerGuest;

      let cooldownRemainingSec = 0;
      if (
        guest &&
        permissions.cooldownSeconds > 0 &&
        guest.lastActionAtMs !== null
      ) {
        const elapsedMs = Math.max(0, nowMs - guest.lastActionAtMs);
        const requiredMs = permissions.cooldownSeconds * 1000;
        if (elapsedMs < requiredMs) {
          cooldownRemainingSec = Math.ceil((requiredMs - elapsedMs) / 1000);
        }
      }

      const session = hydrateJamSessionRow(row, {
        connectedUserIds: params.connectedUserIds,
        nowMs,
      });

      const allTracks = catalog.listActiveTracks();
      const q = params.searchQuery?.trim().toLowerCase() ?? '';
      const filteredTracks = q
        ? allTracks
            .filter((t) => t.title.toLowerCase().includes(q))
            .slice(0, 60)
        : allTracks.slice(0, 60);

      return {
        session,
        guest,
        remainingQuota,
        cooldownRemainingSec,
        catalogTracks: filteredTracks,
      };
    },

    applyPartyGuestAction(params: {
      inviteCode: string;
      request: PartyGuestActionRequest;
      connectedUserIds?: ReadonlySet<string> | undefined;
      nowMs?: number | undefined;
    }): {
      session: JamSession;
      guest: PartyGuestEntry;
      remainingQuota: number;
      cooldownRemainingSec: number;
    } {
      const nowMs = params.nowMs ?? Date.now();
      const normalizedCode = params.inviteCode.trim().toUpperCase();
      const row = db
        .prepare<[string], JamSessionRow>(
          `SELECT
             js.*,
             u.username AS host_username
           FROM jam_sessions js
           INNER JOIN users u ON u.id = js.host_user_id
           WHERE UPPER(js.invite_code) = ? AND js.status = 'active'`,
        )
        .get(normalizedCode);

      if (!row) {
        throw new NotFoundError(
          'Keine aktive Party-Session mit diesem Code gefunden.',
        );
      }

      const permissions = parsePartyPermissions(row.party_permissions_json);
      if (!permissions.partyModeEnabled || !permissions.guestAccessEnabled) {
        throw new ForbiddenError(
          'Der Party-Modus für Gäste ist derzeit deaktiviert.',
        );
      }
      assertPartySessionNotTimedOut(row, permissions, nowMs);

      const guests = parsePartyGuests(row.party_guests_json);
      const guestIdx = guests.findIndex(
        (g) => g.guestId === params.request.guestId,
      );
      const existingGuest = guestIdx >= 0 ? guests[guestIdx] : undefined;
      if (!existingGuest) {
        throw new ForbiddenError(
          'Bitte tritt der Party zuerst mit deinem Namen bei.',
        );
      }
      if (existingGuest.isBlocked) {
        throw new ForbiddenError(
          'Dein Gast-Zugang wurde vom Admin für diese Session gesperrt.',
        );
      }

      let updatedGuest = { ...existingGuest };
      const req = params.request;

      if (req.action === 'add_track') {
        if (updatedGuest.tracksAddedCount >= permissions.maxTracksPerGuest) {
          throw new ForbiddenError(
            `Limit erreicht: Maximal ${String(permissions.maxTracksPerGuest)} Lieder pro Gast erlaubt.`,
          );
        }
        if (
          permissions.cooldownSeconds > 0 &&
          updatedGuest.lastActionAtMs !== null
        ) {
          const elapsedMs = Math.max(0, nowMs - updatedGuest.lastActionAtMs);
          const requiredMs = permissions.cooldownSeconds * 1000;
          if (elapsedMs < requiredMs) {
            const waitSec = Math.ceil((requiredMs - elapsedMs) / 1000);
            throw new ForbiddenError(
              `Timeout aktiv: Bitte warte noch ${String(waitSec)}s bis zum nächsten Lied.`,
            );
          }
        }

        const track = findTrackByIdOptional(req.trackId);
        if (!track) {
          throw new NotFoundError(`Track not found: ${req.trackId}`);
        }

        updatedGuest = {
          ...updatedGuest,
          tracksAddedCount: updatedGuest.tracksAddedCount + 1,
          lastActionAtMs: nowMs,
        };
        guests[guestIdx] = updatedGuest;

        const now = nowIso();
        db.prepare(
          `UPDATE jam_sessions SET party_guests_json = ?, updated_at = ? WHERE id = ?`,
        ).run(JSON.stringify(guests), now, row.id);

        if (permissions.queueMode === 'direct') {
          this.applyControlAction({
            sessionId: row.id,
            actorUserId: row.host_user_id,
            control: {
              action: 'append_queue',
              trackId: track.id,
              playNext: false,
            },
            connectedUserIds: params.connectedUserIds,
            nowMs,
          });
        } else {
          // Approval mode: store as a pending suggestion under host user with guest attribution
          const suggestionId = generateId();
          const guestNote = req.note?.trim()
            ? `[Party-Gast ${updatedGuest.nickname}] ${req.note.trim()}`
            : `Vorgeschlagen von Party-Gast ${updatedGuest.nickname}`;
          db.prepare(
            `INSERT INTO jam_suggestions (
               id, session_id, user_id, track_id, note, status, created_at, resolved_at
             ) VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL)`,
          ).run(
            suggestionId,
            row.id,
            row.host_user_id,
            track.id,
            guestNote,
            now,
          );
          db.prepare(
            `UPDATE jam_sessions SET revision = revision + 1, updated_at = ? WHERE id = ?`,
          ).run(now, row.id);
        }
      } else if (req.action === 'play' || req.action === 'pause') {
        if (!permissions.allowGuestPlayPause) {
          throw new ForbiddenError(
            'Play/Pause ist für Gäste durch den Admin deaktiviert.',
          );
        }
        this.applyControlAction({
          sessionId: row.id,
          actorUserId: row.host_user_id,
          control: { action: req.action },
          connectedUserIds: params.connectedUserIds,
          nowMs,
        });
      } else if (req.action === 'next') {
        if (!permissions.allowGuestSkip) {
          throw new ForbiddenError(
            'Überspringen (Skip) ist für Gäste durch den Admin deaktiviert.',
          );
        }
        this.applyControlAction({
          sessionId: row.id,
          actorUserId: row.host_user_id,
          control: { action: 'next' },
          connectedUserIds: params.connectedUserIds,
          nowMs,
        });
      } else if (req.action === 'remove_queue_index') {
        if (!permissions.allowGuestRemoveTrack) {
          throw new ForbiddenError(
            'Das Entfernen von Liedern ist für Gäste durch den Admin deaktiviert.',
          );
        }
        this.applyControlAction({
          sessionId: row.id,
          actorUserId: row.host_user_id,
          control: { action: 'remove_queue_index', index: req.index },
          connectedUserIds: params.connectedUserIds,
          nowMs,
        });
      }

      const updatedRow = selectJamSessionRowById(row.id);
      if (!updatedRow) throw new NotFoundError('Jam session not found');
      const session = hydrateJamSessionRow(updatedRow, {
        connectedUserIds: params.connectedUserIds,
        nowMs,
      });

      const remainingQuota = Math.max(
        0,
        permissions.maxTracksPerGuest - updatedGuest.tracksAddedCount,
      );
      const cooldownRemainingSec =
        req.action === 'add_track' && permissions.cooldownSeconds > 0
          ? permissions.cooldownSeconds
          : 0;

      return {
        session,
        guest: updatedGuest,
        remainingQuota,
        cooldownRemainingSec,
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
    roles,
    users,
    sessions,
    apiKeys,
    invitations,
    libraries,
    catalog,
    playlists,
    favorites,
    playHistory,
    scanRuns,
    settings,
    auditLog,
    audioFeatures,
    ratings,
    smartPlaylists,
    radio,
    aiPlaylists,
    lyrics,
    scrobbling,
    stats,
    jams,
    audioPresets,
  };
}

export type SonoraRepositories = ReturnType<typeof createRepositories>;
