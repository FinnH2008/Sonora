import type { AdminAnalysisStatus, AiPlaylistsStatusResponse, Album, AlbumDetailResponse, AlbumRadioResponse, Artist, ArtistDetailResponse, AudioPresetsListResponse, AuditLogEntry, BuildMixRequest, BuildMixResponse, CreateCustomAudioPresetRequest, CreateJamSessionRequest, CreateLibraryRequest, CreatePlaylistRequest, CreateSmartPlaylistRequest, CustomAudioPreset, Favorite, FavoriteEntityType, FavoritesResponse, GenerateAiPlaylistRequest, GenerateAiPlaylistResponse, GenreSummary, InviteJamUserRequest, JamControlAction, JamSession, JamSessionsListResponse, JamSuggestion, JoinPartyGuestRequest, Library, ListeningStatsResponse, ManagePartyGuestRequest, PaginatedResponse, PartyGuestActionRequest, PartyGuestEntry, PartyGuestStateResponse, PlayHistoryEntry, PlayHistoryResponse, Playlist, PlaylistDetailEntry, PlaylistDetailResponse, PreviewSmartPlaylistResponse, RecordPlayRequest, ResolveJamSuggestionRequest, RoleName, ScanRun, ScrobbleFlushResponse, ScrobbleStatusResponse, SearchResponse, Setting, SimilarTracksResponse, SmartPlaylist, SmartPlaylistDetailResponse, SmartPlaylistRules, StatsRange, SuggestJamTrackRequest, Track, TrackAudioFeatures, TrackDetailResponse, TrackLyricsResponse, TrackRadioResponse, UpdateCustomAudioPresetRequest, UpdatePartyPermissionsRequest, UpdatePlaylistRequest, UpdateSmartPlaylistRequest, UpdateUserScrobbleSettingsRequest, UserRatingsResponse, UserTrackRating } from '@sonora/core';
export interface PublicUserDto {
    id: string;
    username: string;
    roleName: RoleName;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}
export interface PublicApiKeyDto {
    id: string;
    userId: string;
    label: string;
    keyPrefix: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
}
export interface ScanProgressDto {
    scanRunId: string;
    libraryId: string;
    status: string;
    filesScanned: number;
    totalFilesDiscovered: number;
    tracksAdded: number;
    tracksUpdated: number;
    tracksMoved: number;
    tracksSoftDeleted: number;
    errors: Array<{
        filePath: string;
        error: string;
    }>;
}
export interface AdminBrowseDirectoryDto {
    name: string;
    fullPath: string;
    relativePath: string;
    audioFileCount: number;
}
export interface AdminBrowseFsResponseDto {
    mediaRoot: string;
    currentPath: string;
    relativePath: string;
    parentRelativePath: string | null;
    audioFileCount: number;
    directories: AdminBrowseDirectoryDto[];
}
export interface AdminApiKeyDto extends PublicApiKeyDto {
    username: string;
    userRole: RoleName;
}
export interface AdminInvitationDto {
    id: string;
    roleName: RoleName;
    createdByUserId: string | null;
    usedByUserId: string | null;
    expiresAt: string;
    usedAt: string | null;
    createdAt: string;
    status: 'pending' | 'redeemed' | 'expired';
}
export interface SonoraClientOptions {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    apiKey?: string;
}
export declare class SonoraApiClientError extends Error {
    readonly statusCode: number;
    readonly code: string;
    constructor(statusCode: number, code: string, message: string);
}
export declare function createSonoraApiClient(options?: SonoraClientOptions): {
    getSetupStatus(): Promise<{
        setupRequired: boolean;
        setupTokenRequired: boolean;
    }>;
    completeSetup(body: {
        username: string;
        password: string;
        setupToken?: string | undefined;
    }): Promise<{
        user: PublicUserDto;
    }>;
    login(body: {
        username: string;
        password: string;
    }): Promise<{
        user: PublicUserDto;
    }>;
    devPreviewLogin(): Promise<{
        user: PublicUserDto;
    }>;
    logout(): Promise<{
        status: string;
    }>;
    getMe(): Promise<{
        user: PublicUserDto;
    }>;
    getSessionBootstrap(): Promise<{
        authenticated: boolean;
        user: PublicUserDto | null;
        setupRequired: boolean;
        setupTokenRequired: boolean;
    }>;
    redeemInvitation(body: {
        invitationToken: string;
        username: string;
        password: string;
    }): Promise<{
        user: PublicUserDto;
    }>;
    listApiKeys(): Promise<{
        apiKeys: PublicApiKeyDto[];
    }>;
    createApiKey(label: string): Promise<{
        apiKey: string;
        record: PublicApiKeyDto;
    }>;
    revokeApiKey(id: string): Promise<{
        status: string;
    }>;
    listArtists(params?: {
        cursor?: string | undefined;
        limit?: number | undefined;
    }): Promise<PaginatedResponse<Artist>>;
    getArtist(id: string): Promise<ArtistDetailResponse>;
    listAlbums(params?: {
        cursor?: string | undefined;
        limit?: number | undefined;
        artistId?: string | undefined;
        genreId?: string | undefined;
    }): Promise<PaginatedResponse<Album>>;
    getAlbum(id: string): Promise<AlbumDetailResponse>;
    listTracks(params?: {
        cursor?: string | undefined;
        limit?: number | undefined;
        albumId?: string | undefined;
        artistId?: string | undefined;
        genreId?: string | undefined;
    }): Promise<PaginatedResponse<Track>>;
    getTrack(id: string): Promise<TrackDetailResponse>;
    getTrackFeatures(id: string): Promise<{
        trackId: string;
        features: TrackAudioFeatures;
    }>;
    getTrackLyrics(id: string, refresh?: boolean): Promise<TrackLyricsResponse>;
    getSimilarTracks(id: string, limit?: number): Promise<SimilarTracksResponse>;
    getTrackRadio(id: string, limit?: number): Promise<TrackRadioResponse>;
    getAlbumRadio(id: string, limit?: number): Promise<AlbumRadioResponse>;
    buildMix(body: BuildMixRequest): Promise<BuildMixResponse>;
    listUserRatings(): Promise<UserRatingsResponse>;
    setTrackRating(trackId: string, rating: number | null): Promise<{
        rating: UserTrackRating | null;
    }>;
    listGenres(): Promise<{
        genres: GenreSummary[];
    }>;
    search(q: string, limit?: number): Promise<SearchResponse>;
    listSmartPlaylists(): Promise<{
        smartPlaylists: SmartPlaylist[];
    }>;
    createSmartPlaylist(body: CreateSmartPlaylistRequest): Promise<SmartPlaylistDetailResponse>;
    previewSmartPlaylist(rules: SmartPlaylistRules): Promise<PreviewSmartPlaylistResponse>;
    getSmartPlaylist(id: string): Promise<SmartPlaylistDetailResponse>;
    updateSmartPlaylist(id: string, body: UpdateSmartPlaylistRequest): Promise<SmartPlaylistDetailResponse>;
    deleteSmartPlaylist(id: string): Promise<{
        status: string;
    }>;
    getAiPlaylistsStatus(): Promise<AiPlaylistsStatusResponse>;
    generateAiPlaylist(body: GenerateAiPlaylistRequest): Promise<GenerateAiPlaylistResponse>;
    listPlaylists(): Promise<{
        playlists: Playlist[];
    }>;
    createPlaylist(body: CreatePlaylistRequest): Promise<{
        playlist: Playlist;
    }>;
    getPlaylist(id: string): Promise<PlaylistDetailResponse>;
    updatePlaylist(id: string, body: UpdatePlaylistRequest): Promise<{
        playlist: Playlist;
    }>;
    deletePlaylist(id: string): Promise<{
        status: string;
    }>;
    addPlaylistTrack(playlistId: string, trackId: string): Promise<PlaylistDetailEntry>;
    reorderPlaylistTracks(playlistId: string, entryIds: string[]): Promise<PlaylistDetailResponse>;
    removePlaylistTrack(playlistId: string, entryId: string): Promise<{
        status: string;
    }>;
    listFavorites(): Promise<FavoritesResponse>;
    starEntity(entityType: FavoriteEntityType, entityId: string): Promise<{
        favorite: Favorite;
    }>;
    unstarEntity(entityType: FavoriteEntityType, entityId: string): Promise<{
        status: string;
    }>;
    listHistory(limit?: number): Promise<PlayHistoryResponse>;
    recordPlay(body: RecordPlayRequest): Promise<{
        entry: PlayHistoryEntry;
    }>;
    getListeningStats(params?: {
        range?: StatsRange;
        year?: number;
    }): Promise<ListeningStatsResponse>;
    getScrobbleStatus(): Promise<ScrobbleStatusResponse>;
    updateScrobbleSettings(body: UpdateUserScrobbleSettingsRequest): Promise<ScrobbleStatusResponse>;
    submitScrobblePlayingNow(trackId: string): Promise<{
        sent: boolean;
        error?: string;
    }>;
    flushScrobbleQueue(): Promise<ScrobbleFlushResponse>;
    listJamSessions(): Promise<JamSessionsListResponse>;
    createJamSession(body: CreateJamSessionRequest): Promise<{
        session: JamSession;
    }>;
    joinJamByCode(inviteCode: string): Promise<{
        session: JamSession;
    }>;
    getJamSession(sessionId: string): Promise<{
        session: JamSession;
    }>;
    closeJamSession(sessionId: string): Promise<{
        closed: boolean;
    }>;
    inviteJamUser(sessionId: string, body: InviteJamUserRequest): Promise<{
        session: JamSession;
    }>;
    joinJamSession(sessionId: string, inviteCode?: string): Promise<{
        session: JamSession;
    }>;
    leaveJamSession(sessionId: string): Promise<{
        status: "active" | "closed";
        previousHostUserId: string;
        newHostUserId: string | null;
        session: JamSession | null;
    }>;
    transferJamHost(sessionId: string, newHostUserId: string): Promise<{
        session: JamSession;
    }>;
    controlJamPlayback(sessionId: string, control: JamControlAction): Promise<{
        session: JamSession;
    }>;
    suggestJamTrack(sessionId: string, body: SuggestJamTrackRequest): Promise<{
        suggestion: JamSuggestion;
    }>;
    resolveJamSuggestion(sessionId: string, suggestionId: string, body: ResolveJamSuggestionRequest): Promise<{
        session: JamSession;
    }>;
    getJamEventsUrl(sessionId: string): string;
    updatePartyPermissions(sessionId: string, body: UpdatePartyPermissionsRequest): Promise<{
        session: JamSession;
    }>;
    managePartyGuest(sessionId: string, guestId: string, body: ManagePartyGuestRequest): Promise<{
        session: JamSession;
    }>;
    joinPartyGuest(inviteCode: string, body: JoinPartyGuestRequest): Promise<{
        session: JamSession;
        guest: PartyGuestEntry;
    }>;
    getPartyGuestState(inviteCode: string, params?: {
        guestId?: string;
        q?: string;
    }): Promise<PartyGuestStateResponse>;
    applyPartyGuestAction(inviteCode: string, body: PartyGuestActionRequest): Promise<{
        session: JamSession;
        guest: PartyGuestEntry;
        remainingQuota: number;
        cooldownRemainingSec: number;
    }>;
    listAudioPresets(): Promise<AudioPresetsListResponse>;
    createCustomAudioPreset(body: CreateCustomAudioPresetRequest): Promise<{
        preset: CustomAudioPreset;
    }>;
    updateCustomAudioPreset(id: string, body: UpdateCustomAudioPresetRequest): Promise<{
        preset: CustomAudioPreset;
    }>;
    deleteCustomAudioPreset(id: string): Promise<{
        deleted: boolean;
    }>;
    getCoverUrl(id: string, size?: "128" | "256" | "512" | "original"): string;
    getStreamUrl(trackId: string, params?: {
        format?: "raw" | "opus" | "mp3" | "aac";
        maxBitrate?: number;
    }): string;
    getTrackRenderUrl(trackId: string, params: {
        preset: string;
        format?: "mp3" | "opus" | "aac" | "flac" | "wav";
        bitrate?: number;
        intensity?: number;
        download?: boolean;
    }): string;
    adminBrowseFs(subpath?: string): Promise<AdminBrowseFsResponseDto>;
    adminListLibraries(): Promise<{
        libraries: Library[];
    }>;
    adminCreateLibrary(body: CreateLibraryRequest): Promise<{
        library: Library;
    }>;
    adminUpdateLibrary(libraryId: string, isEnabled: boolean): Promise<{
        library: Library;
    }>;
    adminSeedDemoLibrary(): Promise<{
        library: Library;
        scanRun: ScanRun;
    }>;
    adminTriggerScan(libraryId: string, waitForCompletion?: boolean): Promise<{
        scanRun?: ScanRun;
        status?: string;
    }>;
    adminListScans(): Promise<{
        scanRuns: ScanRun[];
        activeProgress: Record<string, ScanProgressDto>;
    }>;
    adminListSettings(): Promise<{
        settings: Setting[];
    }>;
    adminSetSetting(key: string, value: unknown): Promise<{
        setting: Setting;
    }>;
    adminListUsers(): Promise<{
        users: PublicUserDto[];
    }>;
    adminCreateUser(body: {
        username: string;
        password: string;
        roleName: RoleName;
    }): Promise<{
        user: PublicUserDto;
    }>;
    adminUpdateUser(userId: string, body: {
        isActive?: boolean;
        roleName?: RoleName;
    }): Promise<{
        user: PublicUserDto;
    }>;
    adminListInvitations(): Promise<{
        invitations: AdminInvitationDto[];
    }>;
    adminCreateInvitation(body: {
        roleName: RoleName;
        expiresInHours: number;
    }): Promise<{
        invitationToken: string;
        invitePath: string;
        invitation: {
            id: string;
            roleName: RoleName;
            expiresAt: string;
            createdAt: string;
        };
    }>;
    adminListAllApiKeys(): Promise<{
        apiKeys: AdminApiKeyDto[];
    }>;
    adminRevokeApiKey(id: string): Promise<{
        status: string;
    }>;
    adminListAuditLog(): Promise<{
        auditLog: AuditLogEntry[];
    }>;
    adminGetAnalysisStatus(): Promise<{
        status: AdminAnalysisStatus;
    }>;
    adminStartAnalysis(options?: {
        waitForCompletion?: boolean;
        throttleMs?: number;
    }): Promise<{
        processedCount?: number;
        status: AdminAnalysisStatus;
    }>;
    adminPauseAnalysis(): Promise<{
        status: AdminAnalysisStatus;
    }>;
};
export type SonoraApiClient = ReturnType<typeof createSonoraApiClient>;
export declare const sonoraApi: {
    getSetupStatus(): Promise<{
        setupRequired: boolean;
        setupTokenRequired: boolean;
    }>;
    completeSetup(body: {
        username: string;
        password: string;
        setupToken?: string | undefined;
    }): Promise<{
        user: PublicUserDto;
    }>;
    login(body: {
        username: string;
        password: string;
    }): Promise<{
        user: PublicUserDto;
    }>;
    devPreviewLogin(): Promise<{
        user: PublicUserDto;
    }>;
    logout(): Promise<{
        status: string;
    }>;
    getMe(): Promise<{
        user: PublicUserDto;
    }>;
    getSessionBootstrap(): Promise<{
        authenticated: boolean;
        user: PublicUserDto | null;
        setupRequired: boolean;
        setupTokenRequired: boolean;
    }>;
    redeemInvitation(body: {
        invitationToken: string;
        username: string;
        password: string;
    }): Promise<{
        user: PublicUserDto;
    }>;
    listApiKeys(): Promise<{
        apiKeys: PublicApiKeyDto[];
    }>;
    createApiKey(label: string): Promise<{
        apiKey: string;
        record: PublicApiKeyDto;
    }>;
    revokeApiKey(id: string): Promise<{
        status: string;
    }>;
    listArtists(params?: {
        cursor?: string | undefined;
        limit?: number | undefined;
    }): Promise<PaginatedResponse<Artist>>;
    getArtist(id: string): Promise<ArtistDetailResponse>;
    listAlbums(params?: {
        cursor?: string | undefined;
        limit?: number | undefined;
        artistId?: string | undefined;
        genreId?: string | undefined;
    }): Promise<PaginatedResponse<Album>>;
    getAlbum(id: string): Promise<AlbumDetailResponse>;
    listTracks(params?: {
        cursor?: string | undefined;
        limit?: number | undefined;
        albumId?: string | undefined;
        artistId?: string | undefined;
        genreId?: string | undefined;
    }): Promise<PaginatedResponse<Track>>;
    getTrack(id: string): Promise<TrackDetailResponse>;
    getTrackFeatures(id: string): Promise<{
        trackId: string;
        features: TrackAudioFeatures;
    }>;
    getTrackLyrics(id: string, refresh?: boolean): Promise<TrackLyricsResponse>;
    getSimilarTracks(id: string, limit?: number): Promise<SimilarTracksResponse>;
    getTrackRadio(id: string, limit?: number): Promise<TrackRadioResponse>;
    getAlbumRadio(id: string, limit?: number): Promise<AlbumRadioResponse>;
    buildMix(body: BuildMixRequest): Promise<BuildMixResponse>;
    listUserRatings(): Promise<UserRatingsResponse>;
    setTrackRating(trackId: string, rating: number | null): Promise<{
        rating: UserTrackRating | null;
    }>;
    listGenres(): Promise<{
        genres: GenreSummary[];
    }>;
    search(q: string, limit?: number): Promise<SearchResponse>;
    listSmartPlaylists(): Promise<{
        smartPlaylists: SmartPlaylist[];
    }>;
    createSmartPlaylist(body: CreateSmartPlaylistRequest): Promise<SmartPlaylistDetailResponse>;
    previewSmartPlaylist(rules: SmartPlaylistRules): Promise<PreviewSmartPlaylistResponse>;
    getSmartPlaylist(id: string): Promise<SmartPlaylistDetailResponse>;
    updateSmartPlaylist(id: string, body: UpdateSmartPlaylistRequest): Promise<SmartPlaylistDetailResponse>;
    deleteSmartPlaylist(id: string): Promise<{
        status: string;
    }>;
    getAiPlaylistsStatus(): Promise<AiPlaylistsStatusResponse>;
    generateAiPlaylist(body: GenerateAiPlaylistRequest): Promise<GenerateAiPlaylistResponse>;
    listPlaylists(): Promise<{
        playlists: Playlist[];
    }>;
    createPlaylist(body: CreatePlaylistRequest): Promise<{
        playlist: Playlist;
    }>;
    getPlaylist(id: string): Promise<PlaylistDetailResponse>;
    updatePlaylist(id: string, body: UpdatePlaylistRequest): Promise<{
        playlist: Playlist;
    }>;
    deletePlaylist(id: string): Promise<{
        status: string;
    }>;
    addPlaylistTrack(playlistId: string, trackId: string): Promise<PlaylistDetailEntry>;
    reorderPlaylistTracks(playlistId: string, entryIds: string[]): Promise<PlaylistDetailResponse>;
    removePlaylistTrack(playlistId: string, entryId: string): Promise<{
        status: string;
    }>;
    listFavorites(): Promise<FavoritesResponse>;
    starEntity(entityType: FavoriteEntityType, entityId: string): Promise<{
        favorite: Favorite;
    }>;
    unstarEntity(entityType: FavoriteEntityType, entityId: string): Promise<{
        status: string;
    }>;
    listHistory(limit?: number): Promise<PlayHistoryResponse>;
    recordPlay(body: RecordPlayRequest): Promise<{
        entry: PlayHistoryEntry;
    }>;
    getListeningStats(params?: {
        range?: StatsRange;
        year?: number;
    }): Promise<ListeningStatsResponse>;
    getScrobbleStatus(): Promise<ScrobbleStatusResponse>;
    updateScrobbleSettings(body: UpdateUserScrobbleSettingsRequest): Promise<ScrobbleStatusResponse>;
    submitScrobblePlayingNow(trackId: string): Promise<{
        sent: boolean;
        error?: string;
    }>;
    flushScrobbleQueue(): Promise<ScrobbleFlushResponse>;
    listJamSessions(): Promise<JamSessionsListResponse>;
    createJamSession(body: CreateJamSessionRequest): Promise<{
        session: JamSession;
    }>;
    joinJamByCode(inviteCode: string): Promise<{
        session: JamSession;
    }>;
    getJamSession(sessionId: string): Promise<{
        session: JamSession;
    }>;
    closeJamSession(sessionId: string): Promise<{
        closed: boolean;
    }>;
    inviteJamUser(sessionId: string, body: InviteJamUserRequest): Promise<{
        session: JamSession;
    }>;
    joinJamSession(sessionId: string, inviteCode?: string): Promise<{
        session: JamSession;
    }>;
    leaveJamSession(sessionId: string): Promise<{
        status: "active" | "closed";
        previousHostUserId: string;
        newHostUserId: string | null;
        session: JamSession | null;
    }>;
    transferJamHost(sessionId: string, newHostUserId: string): Promise<{
        session: JamSession;
    }>;
    controlJamPlayback(sessionId: string, control: JamControlAction): Promise<{
        session: JamSession;
    }>;
    suggestJamTrack(sessionId: string, body: SuggestJamTrackRequest): Promise<{
        suggestion: JamSuggestion;
    }>;
    resolveJamSuggestion(sessionId: string, suggestionId: string, body: ResolveJamSuggestionRequest): Promise<{
        session: JamSession;
    }>;
    getJamEventsUrl(sessionId: string): string;
    updatePartyPermissions(sessionId: string, body: UpdatePartyPermissionsRequest): Promise<{
        session: JamSession;
    }>;
    managePartyGuest(sessionId: string, guestId: string, body: ManagePartyGuestRequest): Promise<{
        session: JamSession;
    }>;
    joinPartyGuest(inviteCode: string, body: JoinPartyGuestRequest): Promise<{
        session: JamSession;
        guest: PartyGuestEntry;
    }>;
    getPartyGuestState(inviteCode: string, params?: {
        guestId?: string;
        q?: string;
    }): Promise<PartyGuestStateResponse>;
    applyPartyGuestAction(inviteCode: string, body: PartyGuestActionRequest): Promise<{
        session: JamSession;
        guest: PartyGuestEntry;
        remainingQuota: number;
        cooldownRemainingSec: number;
    }>;
    listAudioPresets(): Promise<AudioPresetsListResponse>;
    createCustomAudioPreset(body: CreateCustomAudioPresetRequest): Promise<{
        preset: CustomAudioPreset;
    }>;
    updateCustomAudioPreset(id: string, body: UpdateCustomAudioPresetRequest): Promise<{
        preset: CustomAudioPreset;
    }>;
    deleteCustomAudioPreset(id: string): Promise<{
        deleted: boolean;
    }>;
    getCoverUrl(id: string, size?: "128" | "256" | "512" | "original"): string;
    getStreamUrl(trackId: string, params?: {
        format?: "raw" | "opus" | "mp3" | "aac";
        maxBitrate?: number;
    }): string;
    getTrackRenderUrl(trackId: string, params: {
        preset: string;
        format?: "mp3" | "opus" | "aac" | "flac" | "wav";
        bitrate?: number;
        intensity?: number;
        download?: boolean;
    }): string;
    adminBrowseFs(subpath?: string): Promise<AdminBrowseFsResponseDto>;
    adminListLibraries(): Promise<{
        libraries: Library[];
    }>;
    adminCreateLibrary(body: CreateLibraryRequest): Promise<{
        library: Library;
    }>;
    adminUpdateLibrary(libraryId: string, isEnabled: boolean): Promise<{
        library: Library;
    }>;
    adminSeedDemoLibrary(): Promise<{
        library: Library;
        scanRun: ScanRun;
    }>;
    adminTriggerScan(libraryId: string, waitForCompletion?: boolean): Promise<{
        scanRun?: ScanRun;
        status?: string;
    }>;
    adminListScans(): Promise<{
        scanRuns: ScanRun[];
        activeProgress: Record<string, ScanProgressDto>;
    }>;
    adminListSettings(): Promise<{
        settings: Setting[];
    }>;
    adminSetSetting(key: string, value: unknown): Promise<{
        setting: Setting;
    }>;
    adminListUsers(): Promise<{
        users: PublicUserDto[];
    }>;
    adminCreateUser(body: {
        username: string;
        password: string;
        roleName: RoleName;
    }): Promise<{
        user: PublicUserDto;
    }>;
    adminUpdateUser(userId: string, body: {
        isActive?: boolean;
        roleName?: RoleName;
    }): Promise<{
        user: PublicUserDto;
    }>;
    adminListInvitations(): Promise<{
        invitations: AdminInvitationDto[];
    }>;
    adminCreateInvitation(body: {
        roleName: RoleName;
        expiresInHours: number;
    }): Promise<{
        invitationToken: string;
        invitePath: string;
        invitation: {
            id: string;
            roleName: RoleName;
            expiresAt: string;
            createdAt: string;
        };
    }>;
    adminListAllApiKeys(): Promise<{
        apiKeys: AdminApiKeyDto[];
    }>;
    adminRevokeApiKey(id: string): Promise<{
        status: string;
    }>;
    adminListAuditLog(): Promise<{
        auditLog: AuditLogEntry[];
    }>;
    adminGetAnalysisStatus(): Promise<{
        status: AdminAnalysisStatus;
    }>;
    adminStartAnalysis(options?: {
        waitForCompletion?: boolean;
        throttleMs?: number;
    }): Promise<{
        processedCount?: number;
        status: AdminAnalysisStatus;
    }>;
    adminPauseAnalysis(): Promise<{
        status: AdminAnalysisStatus;
    }>;
};
//# sourceMappingURL=client.d.ts.map