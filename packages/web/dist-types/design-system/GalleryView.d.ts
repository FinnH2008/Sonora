import { type ThemeMode } from './theme.js';
export interface GalleryViewProps {
    brandName: string;
    healthStatus: string;
    healthError?: string | undefined;
    isFetchingHealth: boolean;
    onRefetchHealth: () => void;
    theme: ThemeMode;
    onToggleTheme: () => void;
}
export declare function GalleryView({ brandName, healthStatus, healthError, isFetchingHealth, onRefetchHealth, theme, onToggleTheme, }: GalleryViewProps): import("react").JSX.Element;
//# sourceMappingURL=GalleryView.d.ts.map