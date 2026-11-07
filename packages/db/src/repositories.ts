import type { SqliteDatabase } from './index.js';
import { createAuthAndAdminRepositories } from './repositories/auth-admin-repos.js';
import { createCatalogAndPlaylistRepositories } from './repositories/catalog-playlist-repos.js';
import { createDiscoveryRepositories } from './repositories/discovery-repos.js';
import { createJamRepositories } from './repositories/jam-repos.js';
import { createMediaAndStatsRepositories } from './repositories/media-stats-repos.js';

export type {
  AlbumArtistCreditInput,
  AppendAuditLogInput,
  CreateApiKeyInput,
  CreateInvitationInput,
  CreateLibraryInput,
  CreatePlaylistInput,
  CreateSessionInput,
  CreateUserInput,
  RecordPlayInput,
  StarEntityInput,
  StartScanRunInput,
  TrackArtistCreditInput,
  UpdateScanRunStatsInput,
  UpsertAlbumInput,
  UpsertArtistInput,
  UpsertTrackAudioFeaturesInput,
  UpsertTrackInput,
} from './repositories/shared.js';

export function createRepositories(db: SqliteDatabase) {
  const {
    roles,
    users,
    sessions,
    apiKeys,
    invitations,
    libraries,
    scanRuns,
    settings,
    auditLog,
  } = createAuthAndAdminRepositories(db);

  const { catalog, playlists, favorites, playHistory } =
    createCatalogAndPlaylistRepositories(db);

  const { audioFeatures, ratings, smartPlaylists, radio, aiPlaylists } =
    createDiscoveryRepositories(db, catalog);

  const { lyrics, scrobbling, stats, audioPresets } =
    createMediaAndStatsRepositories(db);

  const { jams } = createJamRepositories(db, users, catalog);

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
