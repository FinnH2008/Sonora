import { type PublicUserDto } from '../client.js';
export interface JamViewProps {
    currentUser: PublicUserDto;
}
export interface PartyGuestMobileViewProps {
    inviteCode: string;
    onExitGuestMode?: () => void;
}
/**
 * iPhone-optimized Apple Music Liquid Glass view for Party Guests who scan the QR code (`/?party=CODE`).
 * Works without requiring a Sonora user account and enforces Admin-configured limits & cooldowns live.
 */
export declare function PartyGuestMobileView({ inviteCode, onExitGuestMode, }: PartyGuestMobileViewProps): import("react").JSX.Element;
export declare function JamView({ currentUser }: JamViewProps): import("react").JSX.Element;
//# sourceMappingURL=JamView.d.ts.map