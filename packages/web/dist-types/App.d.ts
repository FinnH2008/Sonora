export type StudioNavSection = 'overview' | 'artists' | 'albums' | 'search' | 'playlists' | 'jam' | 'favorites' | 'history' | 'account' | 'admin';
export interface StudioBreadcrumbInfo {
    category: string;
    sectionLabel: string;
    detailLabel: string | null;
}
export declare function resolveStudioBreadcrumb(activeNav: StudioNavSection, options?: {
    selectedAlbumTitle?: string | null | undefined;
    selectedArtistName?: string | null | undefined;
}): StudioBreadcrumbInfo;
export declare function pushNavigationHistory(history: readonly StudioNavSection[], currentIndex: number, nextSection: StudioNavSection): {
    history: StudioNavSection[];
    index: number;
};
export default function App(): import("react").JSX.Element;
//# sourceMappingURL=App.d.ts.map