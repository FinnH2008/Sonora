import { type PublicUserDto } from '../client.js';
import type { ThemeMode } from '../design-system/theme.js';
export interface AuthSetupViewProps {
    brandName: string;
    setupRequired: boolean;
    setupTokenRequired: boolean;
    theme: ThemeMode;
    onToggleTheme: () => void;
    onAuthenticated: (user: PublicUserDto, seedDemoOnFinish?: boolean) => void;
    onJoinPartyCode?: (inviteCode: string) => void;
    initialWizardOpen?: boolean;
}
export type OnboardingStep = 1 | 2 | 3 | 4 | 5 | 6;
export declare function evaluatePasswordStrength(password: string): {
    score: number;
    label: string;
};
export type AudioResolutionKbps = 256 | 320 | 512 | 1411 | 4608 | 9216;
export declare function AuthSetupView({ brandName, setupRequired, setupTokenRequired, theme, onToggleTheme, onAuthenticated, onJoinPartyCode, initialWizardOpen, }: AuthSetupViewProps): import("react").JSX.Element;
//# sourceMappingURL=AuthSetupView.d.ts.map