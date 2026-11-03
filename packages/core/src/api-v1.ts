import { z } from 'zod';
import {
  AiPlaylistTranslationSchema,
  AlbumArtistCreditSchema,
  AlbumSchema,
  ArtistSchema,
  FavoriteEntityTypeSchema,
  FavoriteSchema,
  GenreSchema,
  PlayHistoryEntrySchema,
  PlaylistSchema,
  PlaylistTrackEntrySchema,
  SmartPlaylistRulesSchema,
  SmartPlaylistSchema,
  TrackArtistCreditSchema,
  TrackAudioFeaturesSchema,
  TrackSchema,
  UserTrackRatingSchema,
} from './domain.js';
import { ValidationError } from './errors.js';

export interface PaginationCursorPayload {
  sortKey: string;
  id: string;
}

const PaginationCursorPayloadSchema = z.object({
  sortKey: z.string(),
  id: z.string().min(1),
});

export function encodePaginationCursor(
  payload: PaginationCursorPayload,
): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodePaginationCursor(
  cursor: string,
): PaginationCursorPayload {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed = PaginationCursorPayloadSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      throw new ValidationError('Invalid pagination cursor');
    }
    return parsed.data;
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError('Invalid pagination cursor');
  }
}

export const CursorPaginationQuerySchema = z.object({
  cursor: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});
export type CursorPaginationQuery = z.infer<typeof CursorPaginationQuerySchema>;

export const AlbumsListQuerySchema = CursorPaginationQuerySchema.extend({
  artistId: z.string().trim().min(1).optional(),
  genreId: z.string().trim().min(1).optional(),
});
export type AlbumsListQuery = z.infer<typeof AlbumsListQuerySchema>;

export const TracksListQuerySchema = CursorPaginationQuerySchema.extend({
  albumId: z.string().trim().min(1).optional(),
  artistId: z.string().trim().min(1).optional(),
  genreId: z.string().trim().min(1).optional(),
});
export type TracksListQuery = z.infer<typeof TracksListQuerySchema>;

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor: string | null;
}

export const GenreSummarySchema = GenreSchema.extend({
  trackCount: z.number().int().nonnegative(),
});
export type GenreSummary = z.infer<typeof GenreSummarySchema>;

export const ArtistDetailResponseSchema = z.object({
  artist: ArtistSchema,
  albums: z.array(AlbumSchema),
  tracks: z.array(TrackSchema),
});
export type ArtistDetailResponse = z.infer<typeof ArtistDetailResponseSchema>;

export const AlbumDetailResponseSchema = z.object({
  album: AlbumSchema,
  artists: z.array(AlbumArtistCreditSchema),
  tracks: z.array(TrackSchema),
});
export type AlbumDetailResponse = z.infer<typeof AlbumDetailResponseSchema>;

export const TrackDetailResponseSchema = z.object({
  track: TrackSchema,
  artists: z.array(TrackArtistCreditSchema),
  genres: z.array(GenreSchema),
});
export type TrackDetailResponse = z.infer<typeof TrackDetailResponseSchema>;

export const SearchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search query q is required').max(200),
  limit: z.coerce.number().int().min(1).max(100).optional().default(25),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchResponseSchema = z.object({
  query: z.string(),
  artists: z.array(ArtistSchema),
  albums: z.array(AlbumSchema),
  tracks: z.array(TrackSchema),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

export const CreatePlaylistRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  isPublic: z.boolean().optional().default(false),
});
export type CreatePlaylistRequest = z.infer<typeof CreatePlaylistRequestSchema>;

export const UpdatePlaylistRequestSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isPublic: z.boolean().optional(),
});
export type UpdatePlaylistRequest = z.infer<typeof UpdatePlaylistRequestSchema>;

export const AddPlaylistTrackRequestSchema = z.object({
  trackId: z.string().trim().min(1),
});
export type AddPlaylistTrackRequest = z.infer<
  typeof AddPlaylistTrackRequestSchema
>;

export const ReorderPlaylistTracksRequestSchema = z.object({
  entryIds: z.array(z.string().min(1)),
});
export type ReorderPlaylistTracksRequest = z.infer<
  typeof ReorderPlaylistTracksRequestSchema
>;

export const PlaylistDetailEntrySchema = z.object({
  entry: PlaylistTrackEntrySchema,
  track: TrackSchema,
});
export type PlaylistDetailEntry = z.infer<typeof PlaylistDetailEntrySchema>;

export const PlaylistDetailResponseSchema = z.object({
  playlist: PlaylistSchema,
  entries: z.array(PlaylistDetailEntrySchema),
});
export type PlaylistDetailResponse = z.infer<
  typeof PlaylistDetailResponseSchema
>;

export const StarEntityRequestSchema = z.object({
  entityType: FavoriteEntityTypeSchema,
  entityId: z.string().trim().min(1),
});
export type StarEntityRequest = z.infer<typeof StarEntityRequestSchema>;

export const FavoritesResponseSchema = z.object({
  favorites: z.array(FavoriteSchema),
  tracks: z.array(TrackSchema),
  albums: z.array(AlbumSchema),
  artists: z.array(ArtistSchema),
});
export type FavoritesResponse = z.infer<typeof FavoritesResponseSchema>;

export const RecordPlayRequestSchema = z.object({
  trackId: z.string().trim().min(1),
  completed: z.boolean().optional().default(true),
  positionMs: z.number().int().nonnegative().optional().default(0),
  clientName: z.string().trim().max(100).nullable().optional(),
});
export type RecordPlayRequest = z.infer<typeof RecordPlayRequestSchema>;

export const PlayHistoryItemSchema = z.object({
  entry: PlayHistoryEntrySchema,
  track: TrackSchema,
});
export type PlayHistoryItem = z.infer<typeof PlayHistoryItemSchema>;

export const PlayHistoryResponseSchema = z.object({
  items: z.array(PlayHistoryItemSchema),
});
export type PlayHistoryResponse = z.infer<typeof PlayHistoryResponseSchema>;

export const CreateLibraryRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  rootPath: z.string().trim().min(1),
  isEnabled: z.boolean().optional().default(true),
});
export type CreateLibraryRequest = z.infer<typeof CreateLibraryRequestSchema>;

export const SimilarTracksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});
export type SimilarTracksQuery = z.infer<typeof SimilarTracksQuerySchema>;

export const SimilarTrackItemSchema = z.object({
  track: TrackSchema,
  features: TrackAudioFeaturesSchema,
  similarityScore: z.number().min(0).max(1),
  matchReasons: z.array(z.string()),
});
export type SimilarTrackItem = z.infer<typeof SimilarTrackItemSchema>;

export const SimilarTracksResponseSchema = z.object({
  seedTrack: TrackSchema,
  seedFeatures: TrackAudioFeaturesSchema,
  items: z.array(SimilarTrackItemSchema),
});
export type SimilarTracksResponse = z.infer<typeof SimilarTracksResponseSchema>;

export const AdminAnalysisStatusSchema = z.object({
  enabled: z.boolean(),
  running: z.boolean(),
  paused: z.boolean(),
  throttleMs: z.number().int().nonnegative(),
  analyzerBackend: z.string(),
  totalTracks: z.number().int().nonnegative(),
  analyzedTracks: z.number().int().nonnegative(),
  pendingTracks: z.number().int().nonnegative(),
  failedTracks: z.number().int().nonnegative(),
});
export type AdminAnalysisStatus = z.infer<typeof AdminAnalysisStatusSchema>;

export const RadioQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(25),
});
export type RadioQuery = z.infer<typeof RadioQuerySchema>;

export const RadioTrackItemSchema = z.object({
  track: TrackSchema,
  similarityScore: z.number().min(0).max(1),
  matchReasons: z.array(z.string()),
});
export type RadioTrackItem = z.infer<typeof RadioTrackItemSchema>;

export const TrackRadioResponseSchema = z.object({
  seedTrack: TrackSchema,
  items: z.array(RadioTrackItemSchema),
});
export type TrackRadioResponse = z.infer<typeof TrackRadioResponseSchema>;

export const AlbumRadioResponseSchema = z.object({
  seedAlbum: AlbumSchema,
  items: z.array(RadioTrackItemSchema),
});
export type AlbumRadioResponse = z.infer<typeof AlbumRadioResponseSchema>;

export const MixOrderModeSchema = z.enum([
  'harmonic_flow',
  'interleaved',
  'high_energy',
]);
export type MixOrderMode = z.infer<typeof MixOrderModeSchema>;

export const BuildMixRequestSchema = z
  .object({
    artistIds: z.array(z.string().trim().min(1)).max(50).optional().default([]),
    albumIds: z.array(z.string().trim().min(1)).max(50).optional().default([]),
    discoveryRatio: z.number().min(0).max(1).optional().default(0.25),
    orderMode: MixOrderModeSchema.optional().default('harmonic_flow'),
    limit: z.number().int().min(1).max(100).optional().default(25),
  })
  .refine((val) => val.artistIds.length > 0 || val.albumIds.length > 0, {
    message: 'Select at least one artist or album to build a mix',
  });
export type BuildMixRequest = z.infer<typeof BuildMixRequestSchema>;

export const BuildMixItemSchema = z.object({
  track: TrackSchema,
  source: z.enum(['seed', 'discovery']),
  reason: z.string(),
});
export type BuildMixItem = z.infer<typeof BuildMixItemSchema>;

export const BuildMixResponseSchema = z.object({
  orderMode: MixOrderModeSchema,
  discoveryRatio: z.number().min(0).max(1),
  items: z.array(BuildMixItemSchema),
});
export type BuildMixResponse = z.infer<typeof BuildMixResponseSchema>;

export const SetTrackRatingRequestSchema = z.object({
  rating: z.number().int().min(1).max(5).nullable(),
});
export type SetTrackRatingRequest = z.infer<typeof SetTrackRatingRequestSchema>;

export const UserRatingsResponseSchema = z.object({
  ratings: z.array(UserTrackRatingSchema),
});
export type UserRatingsResponse = z.infer<typeof UserRatingsResponseSchema>;

export const CreateSmartPlaylistRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  isPublic: z.boolean().optional().default(false),
  rules: SmartPlaylistRulesSchema,
});
export type CreateSmartPlaylistRequest = z.infer<
  typeof CreateSmartPlaylistRequestSchema
>;

export const UpdateSmartPlaylistRequestSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  isPublic: z.boolean().optional(),
  rules: SmartPlaylistRulesSchema.optional(),
});
export type UpdateSmartPlaylistRequest = z.infer<
  typeof UpdateSmartPlaylistRequestSchema
>;

export const SmartPlaylistDetailResponseSchema = z.object({
  smartPlaylist: SmartPlaylistSchema,
  tracks: z.array(TrackSchema),
});
export type SmartPlaylistDetailResponse = z.infer<
  typeof SmartPlaylistDetailResponseSchema
>;

export const PreviewSmartPlaylistRequestSchema = z.object({
  rules: SmartPlaylistRulesSchema,
});
export type PreviewSmartPlaylistRequest = z.infer<
  typeof PreviewSmartPlaylistRequestSchema
>;

export const PreviewSmartPlaylistResponseSchema = z.object({
  tracks: z.array(TrackSchema),
});
export type PreviewSmartPlaylistResponse = z.infer<
  typeof PreviewSmartPlaylistResponseSchema
>;

export const AiPlaylistsStatusResponseSchema = z.object({
  enabled: z.boolean(),
  provider: z.literal('openai_compatible'),
  model: z.string(),
});
export type AiPlaylistsStatusResponse = z.infer<
  typeof AiPlaylistsStatusResponseSchema
>;

export const AiPlaylistSaveModeSchema = z.enum([
  'none',
  'smart_playlist',
  'playlist',
]);
export type AiPlaylistSaveMode = z.infer<typeof AiPlaylistSaveModeSchema>;

export const GenerateAiPlaylistRequestSchema = z.object({
  prompt: z.string().trim().min(3).max(600),
  limit: z.number().int().min(1).max(100).optional().default(25),
  saveAs: AiPlaylistSaveModeSchema.optional().default('none'),
  isPublic: z.boolean().optional().default(false),
});
export type GenerateAiPlaylistRequest = z.infer<
  typeof GenerateAiPlaylistRequestSchema
>;

export const GenerateAiPlaylistResponseSchema = z.object({
  translation: AiPlaylistTranslationSchema,
  tracks: z.array(TrackSchema),
  savedPlaylist: PlaylistSchema.nullable().optional(),
  savedSmartPlaylist: SmartPlaylistSchema.nullable().optional(),
  promptInjectionFiltered: z.boolean(),
});
export type GenerateAiPlaylistResponse = z.infer<
  typeof GenerateAiPlaylistResponseSchema
>;
