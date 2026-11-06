import { type InputHTMLAttributes, type ReactNode } from 'react';
import { type ArtworkTintId } from './theme.js';
export interface ButtonProps {
    children: ReactNode;
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | undefined;
    fullWidth?: boolean | undefined;
    disabled?: boolean | undefined;
    type?: 'button' | 'submit' | 'reset' | undefined;
    onClick?: (() => void) | undefined;
    ariaLabel?: string | undefined;
    className?: string | undefined;
}
export declare function Button({ children, variant, fullWidth, disabled, type, onClick, ariaLabel, className, }: ButtonProps): import("react").JSX.Element;
export interface IconButtonProps {
    label?: string | undefined;
    ariaLabel?: string | undefined;
    children: ReactNode;
    variant?: 'ghost' | 'surface' | undefined;
    active?: boolean | undefined;
    disabled?: boolean | undefined;
    onClick?: (() => void) | undefined;
    className?: string | undefined;
}
export declare function IconButton({ label, ariaLabel, children, variant, active, disabled, onClick, className, }: IconButtonProps): import("react").JSX.Element;
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> {
    label: string;
    hint?: string | undefined;
    helperText?: string | undefined;
    error?: string | undefined;
    rightSlot?: ReactNode | undefined;
}
export declare function Input({ label, hint, helperText, error, rightSlot, id: providedId, ...rest }: InputProps): import("react").JSX.Element;
export interface SliderProps {
    label: string;
    value: number;
    min?: number | undefined;
    max: number;
    step?: number | undefined;
    onChange: (nextValue: number) => void;
    leadingLabel?: string | undefined;
    trailingLabel?: string | undefined;
    valueLabel?: string | undefined;
    valueText?: string | undefined;
    ariaValueText?: string | undefined;
}
export declare function Slider({ label, value, min, max, step, onChange, leadingLabel, trailingLabel, valueLabel, valueText, ariaValueText, }: SliderProps): import("react").JSX.Element;
export interface TabItem {
    id: string;
    label: string;
    badge?: string | undefined;
    icon?: ReactNode | undefined;
}
export interface TabsProps {
    ariaLabel: string;
    tabs?: readonly TabItem[] | undefined;
    items?: readonly TabItem[] | undefined;
    activeId: string;
    onChange: (id: string) => void;
}
export declare function Tabs({ ariaLabel, tabs, items, activeId, onChange, }: TabsProps): import("react").JSX.Element;
export interface CoverProps {
    title: string;
    subtitle?: string | undefined;
    tint?: ArtworkTintId | undefined;
    size?: 'sm' | 'md' | 'lg' | 'xl' | 'fill' | undefined;
    imageUrl?: string | null | undefined;
    src?: string | null | undefined;
    className?: string | undefined;
}
export declare function Cover({ title, subtitle, tint, size, imageUrl, src, className, }: CoverProps): import("react").JSX.Element;
export interface TrackQualityInput {
    codec?: string | null | undefined;
    sampleRateHz?: number | null | undefined;
    bitsPerSample?: number | null | undefined;
    bitrateKbps?: number | null | undefined;
}
export declare function isTrackHiRes(input: TrackQualityInput): boolean;
export declare function formatTrackHiResBadge(input: TrackQualityInput): string;
export declare function HiResBadge({ active, label, detail, }: {
    active?: boolean | undefined;
    label?: string | undefined;
    detail?: string | undefined;
}): import("react").JSX.Element;
export interface TrackRowProps {
    trackNumber?: number | undefined;
    index?: number | undefined;
    title: string;
    artist: string;
    album?: string | undefined;
    codec?: string | undefined;
    codecBadge?: string | undefined;
    isHiRes?: boolean | undefined;
    sampleRateHz?: number | null | undefined;
    bitsPerSample?: number | null | undefined;
    bitrateKbps?: number | null | undefined;
    durationSeconds: number;
    tint?: ArtworkTintId | undefined;
    isPlaying?: boolean | undefined;
    isStarred?: boolean | undefined;
    isFavorite?: boolean | undefined;
    onPlayToggle?: (() => void) | undefined;
    onPlay?: (() => void) | undefined;
    onStarToggle?: (() => void) | undefined;
    onToggleFavorite?: (() => void) | undefined;
    onAddToQueue?: (() => void) | undefined;
    trailingSlot?: ReactNode | undefined;
}
export declare function TrackRow({ trackNumber, index, title, artist, album, codec, codecBadge, isHiRes, sampleRateHz, bitsPerSample, bitrateKbps, durationSeconds, tint, isPlaying, isStarred, isFavorite, onPlayToggle, onPlay, onStarToggle, onToggleFavorite, onAddToQueue, trailingSlot, }: TrackRowProps): import("react").JSX.Element;
export declare function List({ ariaLabel, children, }: {
    ariaLabel: string;
    children: ReactNode;
}): import("react").JSX.Element;
export interface SheetProps {
    open: boolean;
    onClose: () => void;
    title: string;
    tint?: ArtworkTintId | undefined;
    children: ReactNode;
}
export declare function Sheet({ open, onClose, title, tint, children, }: SheetProps): import("react").JSX.Element | null;
export interface ToastMessage {
    id: string;
    title: string;
    detail?: string | undefined;
}
interface ToastContextValue {
    pushToast: (title: string, detail?: string) => void;
    dismissToast: (id: string) => void;
    toasts: readonly ToastMessage[];
}
export declare function ToastProvider({ children }: {
    children: ReactNode;
}): import("react").JSX.Element;
export declare function useToast(): ToastContextValue;
export interface SkeletonProps {
    variant?: 'line' | 'title' | 'cover' | 'row' | undefined;
    count?: number | undefined;
    className?: string | undefined;
}
export declare function Skeleton({ variant, count, className, }: SkeletonProps): import("react").JSX.Element;
export {};
//# sourceMappingURL=components.d.ts.map