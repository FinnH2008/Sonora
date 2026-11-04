import type { Library, ScanRun } from '@sonora/core';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  type AdminBrowseFsResponseDto,
  type PublicUserDto,
  sonoraApi,
  SonoraApiClientError,
} from '../client.js';
import { Button, Input, Tabs, useToast } from '../design-system/components.js';
import type { ThemeMode } from '../design-system/theme.js';

export interface AuthSetupViewProps {
  brandName: string;
  setupRequired: boolean;
  setupTokenRequired: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenGallery: () => void;
  onAuthenticated: (user: PublicUserDto, seedDemoOnFinish?: boolean) => void;
}

export type OnboardingStep = 1 | 2 | 3 | 4 | 5 | 6;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function evaluatePasswordStrength(password: string): {
  score: number;
  label: string;
} {
  if (password.length < 8) {
    return { score: 1, label: 'Too short (minimum 8 characters)' };
  }
  let score = 2;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;

  if (score >= 5) return { score, label: 'Strong studio passphrase' };
  if (score >= 4) return { score, label: 'Good password strength' };
  return { score, label: 'Acceptable (consider 12+ characters)' };
}

const WIZARD_STEPS_META: ReadonlyArray<{
  step: OnboardingStep;
  shortTitle: string;
  subtitle: string;
  badge: string;
}> = [
  {
    step: 1,
    shortTitle: '1. Welcome',
    subtitle: 'Architektur & Systemcheck',
    badge: 'SYSTEM',
  },
  {
    step: 2,
    shortTitle: '2. Admin Account',
    subtitle: 'Argon2id Tresor & Lock',
    badge: 'AUTH',
  },
  {
    step: 3,
    shortTitle: '3. Library Folders',
    subtitle: 'MEDIA_ROOT Volume Browser',
    badge: 'STORAGE',
  },
  {
    step: 4,
    shortTitle: '4. First Scan',
    subtitle: 'Audio-Tags & Cover-Index',
    badge: 'SCANNER',
  },
  {
    step: 5,
    shortTitle: '5. Settings',
    subtitle: 'Transcoding & DSP-Defaults',
    badge: 'AUDIO',
  },
  {
    step: 6,
    shortTitle: '6. PWA & Finish',
    subtitle: 'Home-Screen & Studio-Start',
    badge: 'READY',
  },
];

export function AuthSetupView({
  brandName,
  setupRequired,
  setupTokenRequired,
  theme,
  onToggleTheme,
  onOpenGallery,
  onAuthenticated,
}: AuthSetupViewProps) {
  const { pushToast } = useToast();

  // Interactive mode toggle: allows exploring the 6-step Onboarding Wizard at any time
  const [interactiveWizardActive, setInteractiveWizardActive] =
    useState<boolean>(setupRequired);

  // Multi-step First-Run Onboarding state
  const [wizardStep, setWizardStep] = useState<OnboardingStep>(
    setupRequired ? 2 : 1,
  );
  const [createdAdmin, setCreatedAdmin] = useState<PublicUserDto | null>(null);

  // Step 2 & Login: Credentials
  const [authMode, setAuthMode] = useState<'login' | 'invite'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [invitationToken, setInvitationToken] = useState('');
  const [seedDemoLibrary, setSeedDemoLibrary] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Step 3: Server-side MEDIA_ROOT folder browser & libraries
  const [browseData, setBrowseData] = useState<AdminBrowseFsResponseDto | null>(
    null,
  );
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [newLibName, setNewLibName] = useState('');
  const [newLibPath, setNewLibPath] = useState('');
  const [step3Error, setStep3Error] = useState<string | null>(null);

  // Step 4: First scan & live progress
  const [scanRuns, setScanRuns] = useState<ScanRun[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Step 5: Optional server settings
  const [defaultTranscodeFormat, setDefaultTranscodeFormat] = useState<
    'opus' | 'mp3' | 'raw'
  >('opus');
  const [defaultTranscodeBitrate, setDefaultTranscodeBitrate] = useState<
    128 | 192 | 256 | 320
  >(192);
  const [metadataLookupEnabled, setMetadataLookupEnabled] = useState(false);
  const [preferEmbeddedArt, setPreferEmbeddedArt] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Step 6: PWA installation prompt
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [pwaInstalled, setPwaInstalled] = useState(false);

  const passwordStrength = useMemo(
    () => evaluatePasswordStrength(password),
    [password],
  );

  useEffect(() => {
    if (setupRequired) {
      setInteractiveWizardActive(true);
    }
  }, [setupRequired]);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setPwaInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  async function ensureWizardAdminSession(): Promise<PublicUserDto | null> {
    if (createdAdmin) return createdAdmin;
    if (setupRequired) return null;
    try {
      const res = await sonoraApi.devPreviewLogin();
      setCreatedAdmin(res.user);
      return res.user;
    } catch {
      return null;
    }
  }

  async function loadFolderBrowser(subpath: string) {
    setIsBrowsing(true);
    setStep3Error(null);
    try {
      await ensureWizardAdminSession();
      const [fsRes, libsRes] = await Promise.all([
        sonoraApi.adminBrowseFs(subpath),
        sonoraApi.adminListLibraries(),
      ]);
      setBrowseData(fsRes);
      setLibraries(libsRes.libraries);
      if (!newLibPath) {
        setNewLibPath(fsRes.currentPath);
        setNewLibName(
          fsRes.relativePath
            ? (fsRes.relativePath.split('/').pop() ?? 'Main Library')
            : 'Main Audio Library',
        );
      }
    } catch (err) {
      setStep3Error(
        err instanceof Error ? err.message : 'Failed to browse media root',
      );
    } finally {
      setIsBrowsing(false);
    }
  }

  async function handleStartInteractiveOnboarding() {
    setFormError(null);
    setInteractiveWizardActive(true);
    if (!setupRequired && !createdAdmin) {
      const adminUser = await ensureWizardAdminSession();
      if (adminUser) {
        setWizardStep(1);
        pushToast('Interaktiver 6-Schritte Studio-Assistent geöffnet', 'info');
      } else {
        setWizardStep(1);
      }
    } else {
      setWizardStep(1);
    }
  }

  function handleGenerateStrongPassphrase() {
    const words = ['Studio', 'Master', 'Lossless', 'Analog', 'Vinyl', 'Ribbon'];
    const pick1 = words[Math.floor(Math.random() * words.length)] ?? 'Studio';
    const pick2 = words[Math.floor(Math.random() * words.length)] ?? 'Master';
    const digits = String(1000 + Math.floor(Math.random() * 9000));
    const generated = `${pick1}-${pick2}!${digits}`;
    setPassword(generated);
    setShowPassword(true);
    if (!username.trim()) {
      setUsername('admin');
    }
  }

  async function createAdminAccount(continueInWizard: boolean) {
    setFormError(null);

    if (!setupRequired && createdAdmin) {
      if (continueInWizard) {
        setWizardStep(3);
        await loadFolderBrowser('');
      } else {
        onAuthenticated(createdAdmin, seedDemoLibrary);
      }
      return;
    }

    const trimmedUser = username.trim();
    if (trimmedUser.length < 3) {
      setFormError('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await sonoraApi.completeSetup({
        username: trimmedUser,
        password,
        setupToken: setupToken.trim() || undefined,
      });

      setCreatedAdmin(res.user);

      if (seedDemoLibrary) {
        try {
          const demoRes = await sonoraApi.adminSeedDemoLibrary();
          setLibraries([demoRes.library]);
          setScanRuns([demoRes.scanRun]);
          pushToast(
            'Admin account created & Studio Reference Library scanned',
            'success',
          );
        } catch {
          pushToast(
            'Admin account created. Configure libraries in the next step.',
            'info',
          );
        }
      } else {
        pushToast(`Admin account "${res.user.username}" created`, 'success');
      }

      if (continueInWizard) {
        setWizardStep(3);
        await loadFolderBrowser('');
      } else {
        onAuthenticated(res.user, seedDemoLibrary);
      }
    } catch (err) {
      const msg =
        err instanceof SonoraApiClientError
          ? err.message
          : 'Failed to complete first-run setup';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSetupSubmit(e: FormEvent) {
    e.preventDefault();
    await createAdminAccount(false);
  }

  async function handleAddLibraryInWizard(e: FormEvent) {
    e.preventDefault();
    setStep3Error(null);
    if (!newLibName.trim() || !newLibPath.trim()) {
      setStep3Error('Provide both a library display name and folder path.');
      return;
    }
    try {
      await ensureWizardAdminSession();
      const res = await sonoraApi.adminCreateLibrary({
        name: newLibName.trim(),
        rootPath: newLibPath.trim(),
        isEnabled: true,
      });
      setLibraries((prev) => [...prev, res.library]);
      pushToast(`Added library "${res.library.name}"`, 'success');
    } catch (err) {
      setStep3Error(
        err instanceof Error ? err.message : 'Failed to register library',
      );
    }
  }

  async function handleSeedDemoInStep3() {
    setStep3Error(null);
    setIsBrowsing(true);
    try {
      await ensureWizardAdminSession();
      const res = await sonoraApi.adminSeedDemoLibrary();
      const libsRes = await sonoraApi.adminListLibraries();
      setLibraries(libsRes.libraries);
      setScanRuns((prev) => [res.scanRun, ...prev]);
      await loadFolderBrowser('');
      pushToast(
        `Seeded & scanned "${res.library.name}" (${String(res.scanRun.tracksAdded + res.scanRun.tracksUpdated)} tracks)`,
        'success',
      );
    } catch (err) {
      setStep3Error(
        err instanceof Error ? err.message : 'Failed to seed demo library',
      );
    } finally {
      setIsBrowsing(false);
    }
  }

  async function handleStartWizardScan() {
    setScanError(null);
    if (libraries.length === 0) {
      setScanError(
        'Register at least one library folder in Step 3 before scanning.',
      );
      return;
    }
    setIsScanning(true);
    try {
      await ensureWizardAdminSession();
      for (const lib of libraries) {
        await sonoraApi.adminTriggerScan(lib.id, true);
      }
      const scansRes = await sonoraApi.adminListScans();
      setScanRuns(scansRes.scanRuns);
      pushToast('Initial library scan completed', 'success');
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : 'Failed to run initial scan',
      );
    } finally {
      setIsScanning(false);
    }
  }

  async function handleSaveOptionalSettings(e: FormEvent) {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      await ensureWizardAdminSession();
      await Promise.all([
        sonoraApi.adminSetSetting(
          'transcode.default_format',
          defaultTranscodeFormat,
        ),
        sonoraApi.adminSetSetting(
          'transcode.default_bitrate_kbps',
          defaultTranscodeBitrate,
        ),
        sonoraApi.adminSetSetting(
          'metadata.lookup_enabled',
          metadataLookupEnabled,
        ),
        sonoraApi.adminSetSetting(
          'metadata.prefer_embedded_art',
          preferEmbeddedArt,
        ),
      ]);
      pushToast('Server settings saved', 'success');
      setWizardStep(6);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Failed to save settings',
        'danger',
      );
    } finally {
      setIsSavingSettings(false);
    }
  }

  async function handleInstallPwaClick() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setPwaInstalled(true);
      setDeferredPrompt(null);
      pushToast('Sonora installed to your home screen', 'success');
    }
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!username.trim() || !password) {
      setFormError('Enter both username and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await sonoraApi.login({
        username: username.trim(),
        password,
      });
      pushToast(`Signed in as ${res.user.username}`, 'success');
      onAuthenticated(res.user);
    } catch (err) {
      const msg =
        err instanceof SonoraApiClientError
          ? err.message
          : 'Authentication failed';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleQuickStudioPreviewLogin() {
    setFormError(null);
    setIsSubmitting(true);
    try {
      const res = await sonoraApi.devPreviewLogin();
      pushToast(`Signed in as ${res.user.username}`, 'success');
      onAuthenticated(res.user);
    } catch (err) {
      const msg =
        err instanceof SonoraApiClientError
          ? err.message
          : 'Quick preview login unavailable';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRedeemInviteSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!invitationToken.trim()) {
      setFormError('Single-use invitation token is required.');
      return;
    }
    if (username.trim().length < 3) {
      setFormError('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await sonoraApi.redeemInvitation({
        invitationToken: invitationToken.trim(),
        username: username.trim(),
        password,
      });
      pushToast(
        `Invitation redeemed! Welcome, ${res.user.username}`,
        'success',
      );
      onAuthenticated(res.user);
    } catch (err) {
      const msg =
        err instanceof SonoraApiClientError
          ? err.message
          : 'Failed to redeem invitation token';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  const showOnboardingWizard =
    setupRequired || createdAdmin !== null || interactiveWizardActive;

  const progressPercentage = Math.round((wizardStep / 6) * 100);

  return (
    <div
      className="sn-app-shell min-h-screen flex flex-col justify-between relative overflow-x-hidden"
      data-theme={theme}
      data-art-tint="amber"
    >
      {/* Subtle Ambient Studio Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-orb-float absolute -top-40 left-1/4 w-[36rem] h-[36rem] rounded-full bg-brand/10 blur-[130px]" />
        <div className="sn-orb-float-slow absolute bottom-[-10rem] right-1/5 w-[30rem] h-[30rem] rounded-full bg-amber-500/5 blur-[120px]" />
      </div>

      {/* Top Studio Glass Bar */}
      <header className="sticky top-0 z-30 h-16 bg-studio-base/80 backdrop-blur-2xl border-b border-white/5 px-4 sm:px-8 flex items-center justify-between">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-brand/15 border border-brand/30 flex items-center justify-center text-brand shadow-sm">
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3"
                />
              </svg>
            </div>
            <div>
              <div className="flex items-baseline">
                <h1 className="font-bold text-base tracking-tight text-white uppercase">
                  {brandName}
                </h1>
                <span className="hidden sm:inline-block text-[10px] font-mono text-brand bg-brand/10 px-1.5 py-0.5 rounded ml-1.5 uppercase tracking-wider">
                  Studio
                </span>
              </div>
              <p className="text-[11px] text-studio-muted hidden sm:block">
                Self-Hosted Multi-User Music Server · OpenSubsonic Compatible
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/5 border border-white/5 text-[11px] font-mono text-studio-muted">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>Bit-Perfect 192 kHz · Lossless</span>
            </div>
            {!setupRequired ? (
              <button
                type="button"
                onClick={() => {
                  if (showOnboardingWizard) {
                    setInteractiveWizardActive(false);
                    setCreatedAdmin(null);
                  } else {
                    void handleStartInteractiveOnboarding();
                  }
                }}
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                  showOnboardingWizard
                    ? 'bg-brand/15 border-brand/40 text-brand'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-studio-light'
                }`}
              >
                {showOnboardingWizard
                  ? 'Zur Anmeldung'
                  : '6-Schritte Onboarding'}
              </button>
            ) : null}
            <Button
              variant="secondary"
              onClick={onOpenGallery}
              className="whitespace-nowrap"
            >
              <span className="sm:hidden">Gallery</span>
              <span className="hidden sm:inline">Design System Gallery</span>
            </Button>
            <span className="hidden sm:inline-flex">
              <Button
                variant="ghost"
                onClick={onToggleTheme}
                className="whitespace-nowrap"
              >
                {theme === 'dark' ? 'Light' : 'Dark'}
              </Button>
            </span>
          </div>
        </div>
      </header>

      {/* Centered, Calm Studio Entry & Onboarding Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-10 sm:px-6">
        <section className="sn-page-enter sn-surface w-full max-w-xl rounded-3xl border border-white/10 p-6 sm:p-9 shadow-2xl space-y-6">
          {/* Calm Header */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-widest text-brand">
                {showOnboardingWizard
                  ? `Setup-Assistent · Schritt ${String(wizardStep)}/6`
                  : 'Private Listening Room'}
              </span>
              {!setupRequired ? (
                <button
                  type="button"
                  onClick={() => {
                    if (showOnboardingWizard) {
                      setInteractiveWizardActive(false);
                      setCreatedAdmin(null);
                    } else {
                      void handleStartInteractiveOnboarding();
                    }
                  }}
                  className="text-xs font-mono text-studio-muted hover:text-brand transition cursor-pointer"
                >
                  {showOnboardingWizard
                    ? '← Zur Anmeldung'
                    : 'Setup-Assistent →'}
                </button>
              ) : null}
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {showOnboardingWizard
                ? `Initialize ${brandName} Studio.`
                : `Sign in to ${brandName}.`}
            </h2>
            <p className="text-studio-muted text-sm leading-relaxed">
              {showOnboardingWizard
                ? 'Configure your administrator account, lossless library folders, and default streaming pipeline.'
                : 'Stream original FLAC, WAV, Opus, and MP3 masters in your browser with gapless playback and real-time DSP.'}
            </p>
          </div>

          {/* Compact Stepper Bar when in Onboarding Wizard Mode */}
          {showOnboardingWizard ? (
            <nav
              aria-label="First-run onboarding steps"
              className="space-y-2.5 pt-2 border-t border-white/10"
            >
              <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-brand rounded-full transition-all duration-300"
                  style={{ width: `${String(progressPercentage)}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WIZARD_STEPS_META.map((item) => {
                  const isCurrent = wizardStep === item.step;
                  const isCompleted = wizardStep > item.step;
                  const canJump =
                    !setupRequired ||
                    (item.step <= 2
                      ? createdAdmin === null
                      : createdAdmin !== null);
                  return (
                    <button
                      key={item.step}
                      type="button"
                      disabled={!canJump}
                      onClick={() => {
                        if (canJump) {
                          setWizardStep(item.step);
                          if (item.step === 3 && !browseData) {
                            void loadFolderBrowser('');
                          }
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition cursor-pointer ${
                        isCurrent
                          ? 'bg-brand text-studio-base font-bold'
                          : isCompleted
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-white/5 text-studio-muted hover:text-white'
                      }`}
                    >
                      {item.shortTitle}
                    </button>
                  );
                })}
              </div>
            </nav>
          ) : null}

          <div
            key={
              showOnboardingWizard
                ? `wizard-${String(wizardStep)}`
                : `auth-${authMode}`
            }
            className="sn-page-enter"
          >
            {showOnboardingWizard ? (
              wizardStep === 1 ? (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-brand bg-brand/10 px-2.5 py-1 rounded-lg border border-brand/30">
                      Step 1 of 6 — Welcome
                    </span>
                    {!setupRequired ? (
                      <button
                        type="button"
                        onClick={() => {
                          setInteractiveWizardActive(false);
                          setCreatedAdmin(null);
                        }}
                        className="text-xs text-studio-muted hover:text-white transition cursor-pointer"
                      >
                        Zum Login wechseln →
                      </button>
                    ) : null}
                  </div>

                  <div>
                    <h3 className="text-xl font-bold text-white">
                      Welcome to {brandName}
                    </h3>
                    <p className="text-studio-muted mt-2 text-sm leading-relaxed">
                      Your self-hosted audio server is online and ready for
                      initial configuration. In the next steps you will create
                      your administrator account, pick your mounted audio
                      library folders, run the initial catalog scan, and
                      configure default streaming settings.
                    </p>
                  </div>

                  {/* Interactive Checklist Cards */}
                  <div className="space-y-2.5">
                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-brand/15 border border-brand/30 text-brand font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        01
                      </span>
                      <div className="text-xs">
                        <p className="font-semibold text-white">
                          Permanent Setup Lock
                        </p>
                        <p className="text-studio-muted mt-0.5 leading-relaxed">
                          Creating the first administrator permanently locks{' '}
                          <code className="font-mono text-brand">
                            /api/setup
                          </code>{' '}
                          in SQLite.
                        </p>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-brand/15 border border-brand/30 text-brand font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        02
                      </span>
                      <div className="text-xs">
                        <p className="font-semibold text-white">
                          Mounted Volume Browser &amp; CC0 Studio-Demo
                        </p>
                        <p className="text-studio-muted mt-0.5 leading-relaxed">
                          Browse folders safely inside your configured{' '}
                          <code className="font-mono text-brand">
                            MEDIA_ROOT
                          </code>{' '}
                          volume or generate a 5-track CC0 Studio Reference
                          Library.
                        </p>
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 flex items-start gap-3">
                      <span className="w-7 h-7 rounded-lg bg-brand/15 border border-brand/30 text-brand font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        03
                      </span>
                      <div className="text-xs">
                        <p className="font-semibold text-white">
                          Home Screen PWA &amp; OpenSubsonic API
                        </p>
                        <p className="text-studio-muted mt-0.5 leading-relaxed">
                          Install {brandName} as a standalone app on iOS,
                          Android, or desktop and connect mobile Subsonic
                          players.
                        </p>
                      </div>
                    </div>
                  </div>

                  <Button
                    variant="primary"
                    className="w-full"
                    onClick={() => {
                      setWizardStep(2);
                    }}
                  >
                    Continue to Step 2 — Create Administrator
                  </Button>
                </div>
              ) : wizardStep === 2 ? (
                <form
                  onSubmit={handleSetupSubmit}
                  className="space-y-4"
                  noValidate
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-brand">
                        Step 2 of 6 — Security Vault
                      </span>
                      <h3 className="text-lg font-bold text-white mt-0.5">
                        Step 1 — Create Administrator
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={handleGenerateStrongPassphrase}
                      className="px-2.5 py-1 rounded-lg bg-brand/15 hover:bg-brand/25 border border-brand/30 text-[11px] font-mono text-brand transition cursor-pointer"
                    >
                      ⚡ Passphrase generieren
                    </button>
                  </div>

                  <p className="text-studio-muted text-xs">
                    Once created, first-run setup is permanently locked in
                    SQLite.
                  </p>

                  <Input
                    label="Administrator Username"
                    name="username"
                    autoComplete="username"
                    placeholder="admin"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                    }}
                  />

                  <div className="space-y-1.5">
                    <div className="relative">
                      <Input
                        label="Administrator Password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Minimum 8 characters"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setShowPassword((prev) => !prev);
                        }}
                        className="absolute right-3 top-8 text-[11px] font-mono text-studio-muted hover:text-white cursor-pointer"
                      >
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>

                    {/* 5-Segment Studio dB Entropy Meter */}
                    <div
                      className="grid grid-cols-5 gap-1.5 pt-1"
                      aria-hidden="true"
                    >
                      {[1, 2, 3, 4, 5].map((bar) => (
                        <div
                          key={bar}
                          className={`h-1.5 rounded-full transition-all ${
                            password.length > 0 && bar <= passwordStrength.score
                              ? bar >= 4
                                ? 'bg-emerald-400'
                                : 'bg-brand'
                              : 'bg-white/10'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <p className="text-studio-muted">
                        Strength:{' '}
                        <span className="font-semibold text-white">
                          {passwordStrength.label}
                        </span>
                      </p>
                      <span className="font-mono text-[10px] text-studio-muted">
                        Argon2id (64 MiB, t=3)
                      </span>
                    </div>
                  </div>

                  {setupTokenRequired ? (
                    <Input
                      label="First-Run Setup Token"
                      name="setupToken"
                      placeholder="Printed in server startup log"
                      value={setupToken}
                      onChange={(e) => {
                        setSetupToken(e.target.value);
                      }}
                    />
                  ) : null}

                  <label className="rounded-2xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 flex cursor-pointer items-start gap-3 p-3.5 text-sm transition">
                    <input
                      type="checkbox"
                      checked={seedDemoLibrary}
                      onChange={(e) => {
                        setSeedDemoLibrary(e.target.checked);
                      }}
                      className="mt-1 h-4 w-4 accent-brand"
                    />
                    <span>
                      <span className="block font-semibold text-white text-xs">
                        Seed &amp; Scan Studio Reference Library (CC0)
                      </span>
                      <span className="text-studio-muted mt-0.5 block text-xs leading-relaxed">
                        Generates 5 multi-artist, multi-disc synthesized WAV
                        tracks with embedded cover art and ReplayGain tags so
                        you can test playback immediately.
                      </span>
                    </span>
                  </label>

                  {formError ? (
                    <p
                      role="alert"
                      className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                    >
                      {formError}
                    </p>
                  ) : null}

                  <div className="space-y-2 pt-1">
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={isSubmitting}
                      className="w-full"
                    >
                      {isSubmitting
                        ? 'Initializing Server…'
                        : 'Complete Setup & Enter Studio'}
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      disabled={isSubmitting}
                      className="w-full"
                      onClick={() => {
                        void createAdminAccount(true);
                      }}
                    >
                      Create Admin &amp; Configure Folders (Guided Wizard)
                    </Button>
                  </div>
                </form>
              ) : wizardStep === 3 ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-brand">
                        Step 3 of 6 — Library Folders
                      </p>
                      <h3 className="mt-0.5 text-lg font-bold text-white">
                        Pick Library Folders from Mounted Volume
                      </h3>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void handleSeedDemoInStep3();
                      }}
                    >
                      + CC0 Demo-Archiv
                    </Button>
                  </div>

                  <p className="text-studio-muted text-xs">
                    Browse folders inside your server&apos;s{' '}
                    <code className="font-mono text-white">MEDIA_ROOT</code> (
                    <code className="font-mono text-brand">
                      {browseData?.mediaRoot ?? './music'}
                    </code>
                    ).
                  </p>

                  <div className="rounded-2xl bg-black/30 border border-white/10 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase text-studio-muted">
                          Current Directory
                        </p>
                        <p className="font-mono truncate text-xs font-semibold text-white">
                          {browseData?.currentPath ?? 'Loading…'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {browseData?.parentRelativePath !== null &&
                        browseData?.parentRelativePath !== undefined ? (
                          <Button
                            variant="ghost"
                            onClick={() => {
                              void loadFolderBrowser(
                                browseData.parentRelativePath ?? '',
                              );
                            }}
                          >
                            Up One Folder
                          </Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (browseData) {
                              setNewLibPath(browseData.currentPath);
                              setNewLibName(
                                browseData.relativePath
                                  ? (browseData.relativePath.split('/').pop() ??
                                      'Audio Library')
                                  : 'Main Audio Library',
                              );
                            }
                          }}
                        >
                          Use Current Folder
                        </Button>
                      </div>
                    </div>

                    {isBrowsing ? (
                      <p className="text-studio-muted py-3 text-xs">
                        Reading mounted volume directories…
                      </p>
                    ) : browseData && browseData.directories.length > 0 ? (
                      <ul className="max-h-44 divide-y divide-white/5 overflow-y-auto border-t border-white/10 pt-2">
                        {browseData.directories.map((dir) => (
                          <li
                            key={dir.relativePath}
                            className="flex items-center justify-between gap-2 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-white">
                                📁 {dir.name}
                              </p>
                              <p className="text-studio-muted font-mono text-[11px]">
                                {String(dir.audioFileCount)} audio files in
                                folder
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  void loadFolderBrowser(dir.relativePath);
                                }}
                              >
                                Browse
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  setNewLibPath(dir.fullPath);
                                  setNewLibName(dir.name);
                                }}
                              >
                                Select
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="border-t border-white/10 pt-3 text-xs">
                        <p className="text-studio-muted">
                          No subdirectories found in this folder (
                          {String(browseData?.audioFileCount ?? 0)} direct audio
                          files).
                        </p>
                        <div className="mt-2">
                          <Button
                            variant="secondary"
                            onClick={() => {
                              void handleSeedDemoInStep3();
                            }}
                          >
                            Seed CC0 Studio Reference Library in MEDIA_ROOT
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={handleAddLibraryInWizard}
                    className="space-y-3 rounded-2xl bg-white/[0.03] border border-white/10 p-3.5"
                    noValidate
                  >
                    <Input
                      label="Library Name"
                      placeholder="Lossless Archive"
                      value={newLibName}
                      onChange={(e) => {
                        setNewLibName(e.target.value);
                      }}
                    />
                    <Input
                      label="Selected Folder Path (inside MEDIA_ROOT)"
                      placeholder={browseData?.mediaRoot ?? '/data/music'}
                      value={newLibPath}
                      onChange={(e) => {
                        setNewLibPath(e.target.value);
                      }}
                    />
                    <Button type="submit" variant="secondary">
                      Register Selected Folder
                    </Button>
                  </form>

                  {libraries.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-mono text-studio-muted uppercase tracking-wider">
                        Registered Libraries ({String(libraries.length)})
                      </p>
                      <ul className="divide-y divide-white/5 rounded-xl border border-white/10 bg-black/20 text-xs">
                        {libraries.map((lib) => (
                          <li
                            key={lib.id}
                            className="flex items-center justify-between px-3 py-2"
                          >
                            <span className="font-semibold text-white">
                              {lib.name}
                            </span>
                            <span className="font-mono text-studio-muted truncate pl-2">
                              {lib.rootPath}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {step3Error ? (
                    <p
                      role="alert"
                      className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                    >
                      {step3Error}
                    </p>
                  ) : null}

                  <Button
                    variant="primary"
                    className="w-full"
                    onClick={() => {
                      setWizardStep(4);
                    }}
                  >
                    Continue to Step 4 — First Scan ({String(libraries.length)}{' '}
                    Libraries)
                  </Button>
                </div>
              ) : wizardStep === 4 ? (
                <div className="space-y-4">
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-wider text-brand">
                      Step 4 of 6 — Initial Library Scan
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-white">
                      Scan Your Audio Libraries
                    </h3>
                    <p className="text-studio-muted mt-1 text-xs">
                      Extracts tags, multi-artist credits, ReplayGain loudness,
                      and cover art thumbnails into SQLite FTS5.
                    </p>
                  </div>

                  <Button
                    variant="primary"
                    disabled={isScanning || libraries.length === 0}
                    className="w-full"
                    onClick={() => {
                      void handleStartWizardScan();
                    }}
                  >
                    {isScanning
                      ? 'Scanning Audio Files…'
                      : 'Start First Scan Now'}
                  </Button>

                  {scanError ? (
                    <p
                      role="alert"
                      className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                    >
                      {scanError}
                    </p>
                  ) : null}

                  {scanRuns.length > 0 ? (
                    <div className="space-y-2 rounded-2xl bg-black/30 border border-white/10 p-4 text-xs">
                      <p className="font-semibold text-white">
                        Latest Scan Results
                      </p>
                      {scanRuns.slice(0, 3).map((run) => (
                        <div
                          key={run.id}
                          className="font-mono space-y-1 border-t border-white/10 pt-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold uppercase text-emerald-400">
                              Status: {run.status}
                            </span>
                            <span className="text-white">
                              Examined: {String(run.filesScanned)} files
                            </span>
                          </div>
                          <p className="text-studio-muted">
                            Added: +{String(run.tracksAdded)} · Updated:{' '}
                            {String(run.tracksUpdated)} · Errors:{' '}
                            {String(run.errorCount)}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                      setWizardStep(5);
                    }}
                  >
                    Continue to Step 5 — Optional Settings
                  </Button>
                </div>
              ) : wizardStep === 5 ? (
                <form
                  onSubmit={handleSaveOptionalSettings}
                  className="space-y-4"
                  noValidate
                >
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-wider text-brand">
                      Step 5 of 6 — Optional Server Settings
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-white">
                      Transcoding &amp; Metadata Defaults
                    </h3>
                    <p className="text-studio-muted mt-1 text-xs">
                      Configure default transcoding format for mobile clients
                      and metadata enrichment behavior.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-white">
                      Default Transcoding Format
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(['opus', 'mp3', 'raw'] as const).map((fmt) => (
                        <Button
                          key={fmt}
                          variant={
                            defaultTranscodeFormat === fmt
                              ? 'primary'
                              : 'secondary'
                          }
                          onClick={() => {
                            setDefaultTranscodeFormat(fmt);
                          }}
                        >
                          {fmt.toUpperCase()}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-white">
                      Default Transcoding Bitrate (kbps)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {([128, 192, 256, 320] as const).map((kbps) => (
                        <Button
                          key={kbps}
                          variant={
                            defaultTranscodeBitrate === kbps
                              ? 'primary'
                              : 'secondary'
                          }
                          onClick={() => {
                            setDefaultTranscodeBitrate(kbps);
                          }}
                        >
                          {String(kbps)} kbps
                        </Button>
                      ))}
                    </div>
                  </div>

                  <label className="rounded-xl bg-white/[0.04] border border-white/10 flex cursor-pointer items-center gap-3 p-3 text-xs text-white">
                    <input
                      type="checkbox"
                      checked={preferEmbeddedArt}
                      onChange={(e) => {
                        setPreferEmbeddedArt(e.target.checked);
                      }}
                      className="h-4 w-4 accent-brand"
                    />
                    <span>
                      Prefer embedded audio file artwork over folder images
                    </span>
                  </label>

                  <label className="rounded-xl bg-white/[0.04] border border-white/10 flex cursor-pointer items-center gap-3 p-3 text-xs text-white">
                    <input
                      type="checkbox"
                      checked={metadataLookupEnabled}
                      onChange={(e) => {
                        setMetadataLookupEnabled(e.target.checked);
                      }}
                      className="h-4 w-4 accent-brand"
                    />
                    <span>
                      Enable external MusicBrainz ID tag enrichment lookup
                    </span>
                  </label>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={isSavingSettings}
                      className="flex-1"
                    >
                      {isSavingSettings
                        ? 'Saving…'
                        : 'Save Settings & Continue'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setWizardStep(6);
                      }}
                    >
                      Skip
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="space-y-5">
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-wider text-brand">
                      Step 6 of 6 — Ready to Stream
                    </p>
                    <h3 className="mt-1 text-xl font-bold text-white">
                      {brandName} Studio is Ready
                    </h3>
                    <p className="text-studio-muted mt-1 text-xs leading-relaxed">
                      First-run setup is permanently locked and your catalog is
                      ready for playback.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-white/[0.04] border border-white/10 space-y-3 p-4">
                    <h4 className="text-sm font-bold text-white">
                      Install {brandName} to Your Home Screen (PWA)
                    </h4>
                    <p className="text-studio-muted text-xs leading-relaxed">
                      {brandName} includes a Web App Manifest and Service Worker
                      for standalone full-screen playback and lock-screen media
                      controls:
                    </p>
                    <ul className="space-y-1.5 text-xs text-studio-light">
                      <li>
                        • <strong>iOS / iPadOS (Safari):</strong> Tap{' '}
                        <strong>Share</strong> in the toolbar, then tap{' '}
                        <strong>Add to Home Screen</strong>.
                      </li>
                      <li>
                        • <strong>Android (Chrome):</strong> Tap the browser
                        menu and select <strong>Install App</strong>.
                      </li>
                      <li>
                        • <strong>Desktop (Chrome / Edge):</strong> Click the{' '}
                        <strong>Install {brandName}</strong> icon in the address
                        bar.
                      </li>
                    </ul>

                    {deferredPrompt && !pwaInstalled ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          void handleInstallPwaClick();
                        }}
                      >
                        Install {brandName} App Now
                      </Button>
                    ) : null}
                  </div>

                  <Button
                    variant="primary"
                    className="w-full"
                    onClick={() => {
                      if (createdAdmin) {
                        onAuthenticated(createdAdmin, true);
                      } else {
                        void handleQuickStudioPreviewLogin();
                      }
                    }}
                  >
                    Finish Wizard &amp; Open Studio Player
                  </Button>
                </div>
              )
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Tabs
                    ariaLabel="Authentication mode"
                    activeId={authMode}
                    onChange={(id) => {
                      setAuthMode(id as 'login' | 'invite');
                      setFormError(null);
                    }}
                    items={[
                      { id: 'login', label: 'Sign In' },
                      { id: 'invite', label: 'Redeem Invite' },
                    ]}
                  />

                  <button
                    type="button"
                    onClick={() => {
                      void handleStartInteractiveOnboarding();
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-brand/10 hover:bg-brand/20 border border-brand/30 text-[11px] font-mono text-brand transition cursor-pointer"
                  >
                    ✦ Setup-Assistent (6 Schritte)
                  </button>
                </div>

                {authMode === 'login' ? (
                  <form
                    onSubmit={handleLoginSubmit}
                    className="space-y-4"
                    noValidate
                  >
                    <Input
                      label="Username"
                      name="username"
                      autoComplete="username"
                      placeholder="Enter your username"
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                      }}
                    />

                    <div className="relative">
                      <Input
                        label="Password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setShowPassword((prev) => !prev);
                        }}
                        className="absolute right-3 top-8 text-[11px] font-mono text-studio-muted hover:text-white cursor-pointer"
                      >
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>

                    {formError ? (
                      <p
                        role="alert"
                        className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                      >
                        {formError}
                      </p>
                    ) : null}

                    <Button
                      type="submit"
                      variant="primary"
                      disabled={isSubmitting}
                      className="w-full"
                    >
                      {isSubmitting ? 'Signing In…' : 'Sign In'}
                    </Button>

                    <div className="pt-2 border-t border-white/10">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isSubmitting}
                        onClick={() => {
                          void handleQuickStudioPreviewLogin();
                        }}
                        className="w-full"
                      >
                        Studio-Vorschau direkt öffnen (Admin Demo)
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form
                    onSubmit={handleRedeemInviteSubmit}
                    className="space-y-4"
                    noValidate
                  >
                    <Input
                      label="Single-Use Invitation Token"
                      name="invitationToken"
                      placeholder="snr_inv_..."
                      value={invitationToken}
                      onChange={(e) => {
                        setInvitationToken(e.target.value);
                      }}
                    />

                    <Input
                      label="Choose Username"
                      name="username"
                      autoComplete="username"
                      placeholder="Minimum 3 characters"
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                      }}
                    />

                    <Input
                      label="Choose Password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Minimum 8 characters"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                      }}
                    />

                    {formError ? (
                      <p
                        role="alert"
                        className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                      >
                        {formError}
                      </p>
                    ) : null}

                    <Button
                      type="submit"
                      variant="primary"
                      disabled={isSubmitting}
                      className="w-full"
                    >
                      {isSubmitting
                        ? 'Redeeming Invitation…'
                        : 'Create Account & Sign In'}
                    </Button>
                  </form>
                )}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
