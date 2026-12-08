import type { FsMountRoot, Library, ScanRun } from '@sonora/core';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type AdminBrowseFsResponseDto,
  type PublicUserDto,
  type ScanProgressDto,
  sonoraApi,
  SonoraApiClientError,
} from '../client.js';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
} from '../components/StudioIcons.js';
import {
  Button,
  FormAlert,
  IconButton,
  Input,
  Tabs,
  useToast,
} from '../design-system/components.js';
import type { ThemeMode } from '../design-system/theme.js';
import { MountDiscoveryStep } from '../features/setup/MountDiscoveryStep.js';
import { QualityProfileStep } from '../features/setup/QualityProfileStep.js';
import { ScanProgressStep } from '../features/setup/ScanProgressStep.js';
import { SetupSummaryStep } from '../features/setup/SetupSummaryStep.js';

export interface AuthSetupViewProps {
  brandName: string;
  setupRequired: boolean;
  setupTokenRequired: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onAuthenticated: (user: PublicUserDto) => void;
  onJoinPartyCode?: (inviteCode: string) => void;
  initialWizardOpen?: boolean;
}

export type OnboardingStep = 1 | 2 | 3 | 4 | 5 | 6;
export type AudioResolutionKbps = 256 | 320 | 512 | 1411 | 4608 | 9216;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

import { evaluatePasswordStrength } from '../utils/passwordStrength.js';

export { evaluatePasswordStrength };

export function shouldShowOnboardingWizard(
  setupRequired: boolean,
  hasCreatedAdmin: boolean,
  interactiveWizardActive = false,
): boolean {
  return setupRequired || hasCreatedAdmin || interactiveWizardActive;
}

const WIZARD_CHAPTERS: ReadonlyArray<{
  step: OnboardingStep;
  numberLabel: string;
  title: string;
  subtitle: string;
  maxWidthPx: number;
}> = [
  {
    step: 1,
    numberLabel: '01',
    title: 'Willkommen bei Sonora',
    subtitle: 'System & Audio-Architektur',
    maxWidthPx: 480,
  },
  {
    step: 2,
    numberLabel: '02',
    title: 'Administrator-Konto',
    subtitle: 'Zugang & Sicherheit',
    maxWidthPx: 520,
  },
  {
    step: 3,
    numberLabel: '03',
    title: 'Musikordner verbinden',
    subtitle: 'Volumes & Musikordner',
    maxWidthPx: 680,
  },
  {
    step: 4,
    numberLabel: '04',
    title: 'Mediathek indizieren',
    subtitle: 'Audio-Scanner & Auto-Sync',
    maxWidthPx: 580,
  },
  {
    step: 5,
    numberLabel: '05',
    title: 'Klang & Streaming',
    subtitle: 'Klangprofil & Metadaten',
    maxWidthPx: 640,
  },
  {
    step: 6,
    numberLabel: '06',
    title: 'Bereit zum Abspielen',
    subtitle: 'Zusammenfassung & App-Installation',
    maxWidthPx: 540,
  },
];

export function AuthSetupView({
  brandName,
  setupRequired,
  setupTokenRequired,
  theme,
  onToggleTheme,
  onAuthenticated,
  onJoinPartyCode,
  initialWizardOpen = false,
}: AuthSetupViewProps) {
  const { pushToast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  // Single-window mode state
  const [interactiveWizardActive, setInteractiveWizardActive] =
    useState<boolean>(setupRequired || initialWizardOpen);
  const [wizardStep, setWizardStep] = useState<OnboardingStep>(1);
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);
  const [createdAdmin, setCreatedAdmin] = useState<PublicUserDto | null>(null);
  const [isFinishingWizard, setIsFinishingWizard] = useState(false);

  function goToStep(nextStep: OnboardingStep) {
    setStepDirection(nextStep >= wizardStep ? 1 : -1);
    setWizardStep(nextStep);
  }

  // Sign-In mode tabs inside the single window
  const [authMode, setAuthMode] = useState<'login' | 'party' | 'invite'>(
    'login',
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [invitationToken, setInvitationToken] = useState('');
  const [partyQuickCode, setPartyQuickCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Step 3: Multi-root mounted volume discovery & safe folder browser
  const [fsRoots, setFsRoots] = useState<FsMountRoot[]>([]);
  const [selectedRootId, setSelectedRootId] = useState<string | undefined>(
    undefined,
  );
  const [browseData, setBrowseData] = useState<AdminBrowseFsResponseDto | null>(
    null,
  );
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [connectingRootPath, setConnectingRootPath] = useState<string | null>(
    null,
  );
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [newLibName, setNewLibName] = useState('');
  const [newLibPath, setNewLibPath] = useState('');
  const [step3Error, setStep3Error] = useState<string | null>(null);

  // Step 4: Non-blocking scan progress, auto-sync watcher & schedule
  const [scanRuns, setScanRuns] = useState<ScanRun[]>([]);
  const [activeProgress, setActiveProgress] = useState<
    Record<string, ScanProgressDto>
  >({});
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [watcherEnabled, setWatcherEnabled] = useState(true);
  const [scheduleIntervalMinutes, setScheduleIntervalMinutes] = useState(0);
  const [isSavingSync, setIsSavingSync] = useState(false);

  // Step 5: Optional server settings (Studio Lossless / Balanced Opus / Kompakt MP3)
  const [defaultTranscodeFormat, setDefaultTranscodeFormat] = useState<
    'opus' | 'mp3' | 'raw'
  >('raw');
  const [defaultTranscodeBitrate, setDefaultTranscodeBitrate] =
    useState<AudioResolutionKbps>(9216);
  const [metadataLookupEnabled, setMetadataLookupEnabled] = useState(false);
  const [preferEmbeddedArt, setPreferEmbeddedArt] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Step 6: PWA installation prompt
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [pwaInstalled, setPwaInstalled] = useState(false);

  // Dynamic height measurement for smooth single-window scaling
  const contentMeasureRef = useRef<HTMLDivElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);

  const passwordStrength = useMemo(
    () => evaluatePasswordStrength(password),
    [password],
  );

  useEffect(() => {
    if (setupRequired || initialWizardOpen) {
      setInteractiveWizardActive(true);
    }
  }, [setupRequired, initialWizardOpen]);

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

  const showOnboardingWizard = shouldShowOnboardingWizard(
    setupRequired,
    createdAdmin !== null,
    interactiveWizardActive,
  );

  const refreshWizardScans = useCallback(async () => {
    try {
      const scansRes = await sonoraApi.adminListScans();
      setScanRuns(scansRes.scanRuns);
      setActiveProgress(scansRes.activeProgress);
    } catch {
      // Ignore transient poll errors while session is establishing
    }
  }, []);

  // Poll non-blocking live scan progress while user is in Step 4
  useEffect(() => {
    if (!showOnboardingWizard || wizardStep !== 4) return;
    void refreshWizardScans();
    const timer = window.setInterval(() => {
      void refreshWizardScans();
    }, 1500);
    return () => {
      window.clearInterval(timer);
    };
  }, [showOnboardingWizard, wizardStep, refreshWizardScans]);

  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      setMeasuredHeight(null);
      return;
    }
    const el = contentMeasureRef.current;
    if (!el) return;

    const updateHeight = () => {
      if (typeof window !== 'undefined' && window.innerWidth < 640) {
        setMeasuredHeight(null);
        return;
      }
      setMeasuredHeight(el.offsetHeight);
    };
    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        updateHeight();
      });
      observer.observe(el);
      return () => {
        observer.disconnect();
      };
    }
    return undefined;
  }, [
    showOnboardingWizard,
    wizardStep,
    authMode,
    formError,
    step3Error,
    scanError,
    isBrowsing,
    fsRoots.length,
    selectedRootId,
    browseData,
    libraries.length,
    scanRuns.length,
    activeProgress,
    watcherEnabled,
    scheduleIntervalMinutes,
    defaultTranscodeFormat,
    defaultTranscodeBitrate,
  ]);

  async function ensureWizardAdminSession(): Promise<PublicUserDto | null> {
    if (createdAdmin) return createdAdmin;
    try {
      const res = await sonoraApi.getMe();
      setCreatedAdmin(res.user);
      return res.user;
    } catch {
      return null;
    }
  }

  async function loadFolderBrowser(subpath: string, rootId?: string) {
    setIsBrowsing(true);
    setStep3Error(null);
    try {
      await ensureWizardAdminSession();
      const [rootsResult, libsResult] = await Promise.allSettled([
        sonoraApi.adminDiscoverFsRoots(),
        sonoraApi.adminListLibraries(),
      ]);

      const discoveredRoots =
        rootsResult.status === 'fulfilled' ? rootsResult.value.roots : [];
      if (rootsResult.status === 'fulfilled') {
        setFsRoots(discoveredRoots);
      }
      if (libsResult.status === 'fulfilled') {
        setLibraries(libsResult.value.libraries);
      }

      const fallbackRoot =
        rootId ??
        selectedRootId ??
        discoveredRoots.find((r) => r.readable)?.id ??
        discoveredRoots[0]?.id;

      if (fallbackRoot !== selectedRootId) {
        setSelectedRootId(fallbackRoot);
      }

      try {
        const fsRes = await sonoraApi.adminBrowseFs(subpath, fallbackRoot);
        setBrowseData(fsRes);
        if (!newLibPath) {
          setNewLibPath(fsRes.currentPath);
          setNewLibName(
            fsRes.relativePath
              ? (fsRes.relativePath.split('/').pop() ?? 'Musikarchiv')
              : (discoveredRoots.find(
                  (r) => r.id === (fsRes.rootId ?? fallbackRoot),
                )?.label ?? 'Hauptmediathek'),
          );
        }
      } catch (browseErr) {
        setBrowseData(null);
        const firstRoot = discoveredRoots[0];
        if (!firstRoot || firstRoot.readable) {
          setStep3Error(
            browseErr instanceof Error
              ? browseErr.message
              : 'Ordnerverzeichnis konnte nicht geladen werden',
          );
        }
      }
    } catch (err) {
      setStep3Error(
        err instanceof Error
          ? err.message
          : 'Ordnerverzeichnis konnte nicht geladen werden',
      );
    } finally {
      setIsBrowsing(false);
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
        goToStep(3);
        await loadFolderBrowser('');
      } else {
        onAuthenticated(createdAdmin);
      }
      return;
    }

    const trimmedUser = username.trim();
    if (trimmedUser.length < 3) {
      setFormError('Der Benutzername muss mindestens 3 Zeichen lang sein.');
      return;
    }
    if (password.length < 8) {
      setFormError('Das Passwort muss mindestens 8 Zeichen lang sein.');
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
      pushToast(
        `Administrator-Konto „${res.user.username}“ erstellt`,
        'success',
      );

      if (continueInWizard) {
        goToStep(3);
        await loadFolderBrowser('');
      } else {
        onAuthenticated(res.user);
      }
    } catch (err) {
      const msg =
        err instanceof SonoraApiClientError
          ? err.message
          : 'Ersteinrichtung konnte nicht abgeschlossen werden';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSetupSubmit(e: FormEvent) {
    e.preventDefault();
    await createAdminAccount(true);
  }

  async function handleAddLibraryInWizard(e: FormEvent) {
    e.preventDefault();
    setStep3Error(null);
    if (!newLibName.trim() || !newLibPath.trim()) {
      setStep3Error('Bitte gib einen Namen und einen Ordnerpfad an.');
      return;
    }
    try {
      await ensureWizardAdminSession();
      const res = await sonoraApi.adminCreateLibrary({
        name: newLibName.trim(),
        rootPath: newLibPath.trim(),
        isEnabled: true,
        autoScan: true,
      });
      await loadFolderBrowser('', selectedRootId);
      setNewLibName('');
      setNewLibPath('');
      pushToast(
        `Ordner „${res.library.name}“ verbunden & Scan gestartet`,
        'success',
      );
    } catch (err) {
      setStep3Error(
        err instanceof Error
          ? err.message
          : 'Ordner konnte nicht registriert werden',
      );
    }
  }

  async function handleConnectCandidateMount(root: FsMountRoot) {
    setStep3Error(null);
    setConnectingRootPath(root.path);
    try {
      await ensureWizardAdminSession();
      const res = await sonoraApi.adminCreateLibrary({
        name: root.label,
        rootPath: root.path,
        isEnabled: true,
        autoScan: true,
      });
      await loadFolderBrowser('', root.id);
      pushToast(
        `Volume „${res.library.name}“ (${res.library.rootPath}) verbunden & Scan gestartet`,
        'success',
      );
    } catch (err) {
      setStep3Error(
        err instanceof Error
          ? err.message
          : 'Volume konnte nicht verbunden werden',
      );
    } finally {
      setConnectingRootPath(null);
    }
  }

  async function handleStartWizardScan() {
    setScanError(null);
    if (libraries.length === 0) {
      setScanError(
        'Bitte verbinde zuerst mindestens einen Musikordner in Schritt 03.',
      );
      return;
    }
    setIsScanning(true);
    try {
      await ensureWizardAdminSession();
      for (const lib of libraries) {
        await sonoraApi.adminTriggerScan(lib.id, false);
      }
      await refreshWizardScans();
      pushToast('Hintergrund-Scan gestartet', 'success');
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Scan fehlgeschlagen');
    } finally {
      setIsScanning(false);
    }
  }

  async function handleContinueFromStep4() {
    setIsSavingSync(true);
    try {
      await ensureWizardAdminSession();
      await Promise.all([
        sonoraApi.adminSetSetting('scan.watcher_enabled', watcherEnabled),
        sonoraApi.adminSetSetting(
          'scan.schedule_interval_minutes',
          scheduleIntervalMinutes,
        ),
      ]);
      await refreshWizardScans();
      goToStep(5);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Sync-Einstellungen konnten nicht gespeichert werden',
        'danger',
      );
    } finally {
      setIsSavingSync(false);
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
      pushToast('Audio- & Streaming-Vorgaben gespeichert', 'success');
      goToStep(6);
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Einstellungen konnten nicht gespeichert werden',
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
      pushToast(`${brandName} wurde installiert`, 'success');
    }
  }

  async function handleFinishWizard() {
    if (createdAdmin) {
      onAuthenticated(createdAdmin);
      return;
    }
    setIsFinishingWizard(true);
    try {
      const me = await sonoraApi.getMe();
      setCreatedAdmin(me.user);
      onAuthenticated(me.user);
    } catch {
      setInteractiveWizardActive(false);
      pushToast('Bitte melde dich mit deinem Konto an.', 'info');
    } finally {
      setIsFinishingWizard(false);
    }
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!username.trim() || !password) {
      setFormError('Bitte gib Benutzername und Passwort ein.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await sonoraApi.login({
        username: username.trim(),
        password,
      });
      pushToast(`Willkommen zurück, ${res.user.username}`, 'success');
      onAuthenticated(res.user);
    } catch (err) {
      const msg =
        err instanceof SonoraApiClientError
          ? err.message
          : 'Anmeldung fehlgeschlagen';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRedeemInviteSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!invitationToken.trim()) {
      setFormError('Bitte gib deinen Einladungs-Code ein.');
      return;
    }
    if (username.trim().length < 3) {
      setFormError('Der Benutzername muss mindestens 3 Zeichen lang sein.');
      return;
    }
    if (password.length < 8) {
      setFormError('Das Passwort muss mindestens 8 Zeichen lang sein.');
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
        `Einladung eingelöst — willkommen, ${res.user.username}`,
        'success',
      );
      onAuthenticated(res.user);
    } catch (err) {
      const msg =
        err instanceof SonoraApiClientError
          ? err.message
          : 'Einladungs-Code konnte nicht eingelöst werden';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleJoinPartySubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = partyQuickCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      pushToast('Bitte gib einen gültigen Party-Code ein', 'info');
      return;
    }
    if (onJoinPartyCode) {
      onJoinPartyCode(cleaned);
    } else {
      const url = new URL(window.location.href);
      url.searchParams.set('party', cleaned);
      window.location.href = url.toString();
    }
  }

  const passwordToggleSlot = (
    <IconButton
      label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
      onClick={() => {
        setShowPassword((prev) => !prev);
      }}
      className="shrink-0"
    >
      {showPassword ? (
        <EyeOffIcon className="w-4 h-4" />
      ) : (
        <EyeIcon className="w-4 h-4" />
      )}
    </IconButton>
  );

  const currentChapter =
    WIZARD_CHAPTERS.find((c) => c.step === wizardStep) ?? WIZARD_CHAPTERS[0];
  const progressPercentage = showOnboardingWizard
    ? Math.round((wizardStep / 6) * 100)
    : 0;
  const targetMaxWidthPx = showOnboardingWizard
    ? (currentChapter?.maxWidthPx ?? 520)
    : 460;

  return (
    <div
      className="sn-app-shell min-h-[100dvh] flex items-center justify-center px-4 pt-[max(1rem,var(--sn-safe-top))] pb-[max(1rem,var(--sn-safe-bottom))] sm:p-8 relative overflow-x-hidden"
      data-theme={theme}
      data-art-tint="rose"
    >
      {/* Zero-Filter Ambient Glow Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div
          className={`${prefersReducedMotion ? '' : 'sn-orb-float '}sn-ambient-orb-primary absolute -top-44 left-1/4 w-[42rem] h-[42rem] rounded-full`}
        />
        <div
          className={`${prefersReducedMotion ? '' : 'sn-orb-float-slow '}sn-ambient-orb-secondary absolute bottom-[-12rem] right-1/4 w-[36rem] h-[36rem] rounded-full`}
        />
      </div>

      {/* SINGLE DYNAMICALLY SCALING WINDOW */}
      <motion.main
        initial={
          prefersReducedMotion ? false : { opacity: 0, scale: 0.96, y: 10 }
        }
        animate={{
          opacity: 1,
          scale: 1,
          y: 0,
          maxWidth: targetMaxWidthPx,
        }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : {
                type: 'spring',
                stiffness: 320,
                damping: 32,
                mass: 0.9,
              }
        }
        className="relative z-10 w-full sn-apple-glass rounded-[28px] border border-[var(--sn-border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Thin Continuous Progress Line at Top Window Edge */}
        <div
          aria-hidden="true"
          className="w-full h-0.5 bg-[var(--sn-border-subtle)] overflow-hidden"
        >
          <motion.div
            className="h-full bg-brand"
            initial={false}
            animate={{
              width: `${String(progressPercentage)}%`,
              opacity: showOnboardingWizard ? 1 : 0,
            }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : {
                    type: 'spring',
                    stiffness: 260,
                    damping: 30,
                  }
            }
          />
        </div>

        {/* Animated Height Container */}
        <motion.div
          initial={false}
          animate={{
            height: measuredHeight !== null ? measuredHeight : 'auto',
          }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : {
                  type: 'spring',
                  stiffness: 320,
                  damping: 32,
                  mass: 0.9,
                }
          }
          className="overflow-hidden"
        >
          <div ref={contentMeasureRef} className="p-6 sm:p-9 space-y-6">
            {/* Compact Window Header */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/sonora-logo.png"
                  alt={`${brandName} Logo`}
                  className="w-8 h-8 rounded-[10px] object-cover shadow-md border border-[var(--sn-border-strong)] shrink-0"
                />
                <span className="font-bold text-base tracking-tight sn-text-primary">
                  {brandName}
                </span>
                {showOnboardingWizard ? (
                  <span className="text-xs sn-text-muted sn-tabular">
                    · Schritt {String(wizardStep)} von 6
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                {!setupRequired && showOnboardingWizard ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStepDirection(-1);
                      setInteractiveWizardActive(false);
                      setCreatedAdmin(null);
                    }}
                    className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-medium sn-text-muted hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-interactive)] transition cursor-pointer"
                  >
                    Schließen
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="min-h-9 px-3 py-1.5 rounded-lg text-xs font-medium sn-text-muted hover:text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-interactive)] transition cursor-pointer"
                >
                  {theme === 'dark' ? 'Hell' : 'Dunkel'}
                </button>
              </div>
            </div>

            <AnimatePresence
              mode="popLayout"
              initial={false}
              custom={stepDirection}
            >
              {showOnboardingWizard ? (
                <motion.div
                  key={`step-${String(wizardStep)}`}
                  custom={stepDirection}
                  initial={
                    prefersReducedMotion
                      ? false
                      : {
                          opacity: 0,
                          x: stepDirection * 24,
                          scale: 0.985,
                        }
                  }
                  animate={{
                    opacity: 1,
                    x: 0,
                    scale: 1,
                  }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : {
                          opacity: 0,
                          x: stepDirection * -24,
                          scale: 0.985,
                        }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : {
                          type: 'spring',
                          stiffness: 360,
                          damping: 34,
                          mass: 0.85,
                        }
                  }
                  className="space-y-6"
                >
                  <div className="space-y-1">
                    <p className="text-xs font-medium sn-text-accent">
                      {currentChapter?.numberLabel} · {currentChapter?.subtitle}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight sn-text-primary">
                      {currentChapter?.title}
                    </h1>
                  </div>

                  {wizardStep === 1 ? (
                    <div className="space-y-5">
                      <p className="text-sm sn-text-secondary leading-relaxed">
                        Richte deinen persönlichen Musikserver in wenigen
                        Schritten ein — mit verlustfreiem Streaming, direkter
                        Volume-Einbindung und dem Smartphone Party-Modus per
                        QR-Code.
                      </p>

                      <div className="divide-y divide-[var(--sn-border-subtle)] border-y border-[var(--sn-border-subtle)] text-xs sm:text-sm">
                        <div className="py-3.5 flex items-start gap-3.5">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-brand mt-1.5 shrink-0"
                          />
                          <div>
                            <p className="font-semibold sn-text-primary">
                              Administrator-Konto &amp; Sicherheit
                            </p>
                            <p className="text-xs sn-text-muted mt-0.5 leading-relaxed">
                              Schützt deinen Server dauerhaft mit
                              Argon2id-Verschlüsselung.
                            </p>
                          </div>
                        </div>

                        <div className="py-3.5 flex items-start gap-3.5">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-brand mt-1.5 shrink-0"
                          />
                          <div>
                            <p className="font-semibold sn-text-primary">
                              Volumes &amp; Musikordner einhängen
                            </p>
                            <p className="text-xs sn-text-muted mt-0.5 leading-relaxed">
                              Erkennt automatisch eingehängte Docker-Volumes
                              sowie lokale Ordner und hält sie per Auto-Sync
                              aktuell.
                            </p>
                          </div>
                        </div>

                        <div className="py-3.5 flex items-start gap-3.5">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-brand mt-1.5 shrink-0"
                          />
                          <div>
                            <p className="font-semibold sn-text-primary">
                              Klangprofil &amp; App-Installation
                            </p>
                            <p className="text-xs sn-text-muted mt-0.5 leading-relaxed">
                              Wähle zwischen Lossless und Opus und füge Sonora
                              zum Home-Bildschirm hinzu.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span />
                        <Button
                          variant="primary"
                          onClick={() => {
                            goToStep(2);
                          }}
                        >
                          Weiter
                          <ChevronRightIcon className="w-4 h-4 shrink-0" />
                        </Button>
                      </div>
                    </div>
                  ) : wizardStep === 2 ? (
                    <form
                      onSubmit={handleSetupSubmit}
                      className="space-y-4"
                      noValidate
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs sn-text-muted">
                          Lege die Zugangsdaten für den Hauptadministrator fest.
                        </p>
                        <button
                          type="button"
                          onClick={handleGenerateStrongPassphrase}
                          className="px-2.5 py-1 rounded-lg bg-[var(--sn-bg-interactive)] hover:opacity-90 text-xs font-medium sn-text-primary transition cursor-pointer shrink-0 border border-[var(--sn-border-subtle)]"
                        >
                          Passphrase erzeugen
                        </button>
                      </div>

                      <Input
                        label="Benutzername"
                        name="username"
                        autoComplete="username"
                        placeholder="admin"
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                        }}
                      />

                      <div className="space-y-1.5">
                        <Input
                          label="Passwort"
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="Mindestens 8 Zeichen"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                          }}
                          rightSlot={passwordToggleSlot}
                        />

                        <div
                          className="grid grid-cols-5 gap-1.5 pt-1"
                          aria-hidden="true"
                        >
                          {[1, 2, 3, 4, 5].map((bar) => (
                            <div
                              key={bar}
                              className={`h-1 rounded-full transition-all ${
                                password.length > 0 &&
                                bar <= passwordStrength.score
                                  ? bar >= 4
                                    ? 'bg-[var(--sn-success)]'
                                    : 'bg-brand'
                                  : 'bg-[var(--sn-border-subtle)]'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-[11px] sn-text-muted">
                          {passwordStrength.label}
                        </p>
                      </div>

                      {setupTokenRequired ? (
                        <Input
                          label="Ersteinrichtungs-Token"
                          name="setupToken"
                          placeholder="Aus dem Server-Startprotokoll kopieren"
                          value={setupToken}
                          onChange={(e) => {
                            setSetupToken(e.target.value);
                          }}
                        />
                      ) : null}

                      {formError ? (
                        <FormAlert tone="danger" message={formError} />
                      ) : null}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            goToStep(1);
                          }}
                        >
                          <ChevronLeftIcon className="w-4 h-4 shrink-0" />
                          Zurück
                        </Button>

                        <Button
                          type="submit"
                          variant="primary"
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? 'Erstelle Konto…' : 'Weiter'}
                          {!isSubmitting ? (
                            <ChevronRightIcon className="w-4 h-4 shrink-0" />
                          ) : null}
                        </Button>
                      </div>
                    </form>
                  ) : wizardStep === 3 ? (
                    <MountDiscoveryStep
                      fsRoots={fsRoots}
                      selectedRootId={selectedRootId}
                      browseData={browseData}
                      isBrowsing={isBrowsing}
                      connectingRootPath={connectingRootPath}
                      libraries={libraries}
                      newLibName={newLibName}
                      newLibPath={newLibPath}
                      stepError={step3Error}
                      onChangeLibName={setNewLibName}
                      onChangeLibPath={setNewLibPath}
                      onReloadBrowser={loadFolderBrowser}
                      onConnectCandidateMount={handleConnectCandidateMount}
                      onAddLibrary={handleAddLibraryInWizard}
                      onBack={() => {
                        goToStep(2);
                      }}
                      onContinue={() => {
                        void refreshWizardScans();
                        goToStep(4);
                      }}
                    />
                  ) : wizardStep === 4 ? (
                    <ScanProgressStep
                      libraries={libraries}
                      scanRuns={scanRuns}
                      activeProgress={activeProgress}
                      isScanning={isScanning}
                      scanError={scanError}
                      watcherEnabled={watcherEnabled}
                      scheduleIntervalMinutes={scheduleIntervalMinutes}
                      isSavingSync={isSavingSync}
                      onToggleWatcher={() => {
                        setWatcherEnabled((prev) => !prev);
                      }}
                      onChangeScheduleInterval={setScheduleIntervalMinutes}
                      onStartScan={handleStartWizardScan}
                      onBack={() => {
                        goToStep(3);
                      }}
                      onContinue={handleContinueFromStep4}
                    />
                  ) : wizardStep === 5 ? (
                    <QualityProfileStep
                      defaultTranscodeFormat={defaultTranscodeFormat}
                      defaultTranscodeBitrate={defaultTranscodeBitrate}
                      metadataLookupEnabled={metadataLookupEnabled}
                      preferEmbeddedArt={preferEmbeddedArt}
                      isSavingSettings={isSavingSettings}
                      onSelectProfile={(fmt, kbps) => {
                        setDefaultTranscodeFormat(fmt);
                        setDefaultTranscodeBitrate(kbps);
                      }}
                      onTogglePreferEmbeddedArt={() => {
                        setPreferEmbeddedArt((prev) => !prev);
                      }}
                      onToggleMetadataLookup={() => {
                        setMetadataLookupEnabled((prev) => !prev);
                      }}
                      onBack={() => {
                        goToStep(4);
                      }}
                      onSkip={() => {
                        goToStep(6);
                      }}
                      onSubmit={handleSaveOptionalSettings}
                    />
                  ) : (
                    <SetupSummaryStep
                      brandName={brandName}
                      adminUsername={
                        createdAdmin?.username ??
                        (username.trim() ? username.trim() : null)
                      }
                      libraries={libraries}
                      defaultTranscodeFormat={defaultTranscodeFormat}
                      defaultTranscodeBitrate={defaultTranscodeBitrate}
                      canInstallPwa={Boolean(deferredPrompt && !pwaInstalled)}
                      isFinishing={isFinishingWizard}
                      onInstallPwa={handleInstallPwaClick}
                      onBack={() => {
                        goToStep(5);
                      }}
                      onFinish={handleFinishWizard}
                    />
                  )}
                </motion.div>
              ) : (
                /* SINGLE-WINDOW FOCUSED LOGIN / PARTY-CODE / INVITE */
                <motion.div
                  key={`auth-${authMode}`}
                  initial={
                    prefersReducedMotion
                      ? false
                      : { opacity: 0, y: 8, scale: 0.99 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: -8, scale: 0.99 }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : {
                          type: 'spring',
                          stiffness: 360,
                          damping: 34,
                          mass: 0.85,
                        }
                  }
                  className="space-y-5"
                >
                  <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight sn-text-primary">
                      Willkommen bei {brandName}
                    </h1>
                    <p className="text-xs sm:text-sm sn-text-muted">
                      Verlustfreies Musik-Streaming &amp; Smartphone
                      Party-Modus.
                    </p>
                  </div>

                  <Tabs
                    ariaLabel="Anmeldemodus"
                    activeId={authMode}
                    onChange={(id) => {
                      setAuthMode(id as 'login' | 'party' | 'invite');
                      setFormError(null);
                    }}
                    items={[
                      { id: 'login', label: 'Anmelden' },
                      { id: 'party', label: 'Party-Code' },
                      { id: 'invite', label: 'Einladung' },
                    ]}
                  />

                  {authMode === 'login' ? (
                    <form
                      onSubmit={handleLoginSubmit}
                      className="space-y-4"
                      noValidate
                    >
                      <Input
                        label="Benutzername"
                        name="username"
                        autoComplete="username"
                        placeholder="Dein Benutzername"
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                        }}
                      />

                      <Input
                        label="Passwort"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Dein Passwort"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                        }}
                        rightSlot={passwordToggleSlot}
                      />

                      {formError ? (
                        <FormAlert tone="danger" message={formError} />
                      ) : null}

                      <Button
                        type="submit"
                        variant="primary"
                        disabled={isSubmitting}
                        className="w-full"
                      >
                        {isSubmitting ? 'Melde an…' : 'Anmelden'}
                      </Button>
                    </form>
                  ) : authMode === 'party' ? (
                    <form
                      onSubmit={handleJoinPartySubmit}
                      className="space-y-4"
                      noValidate
                    >
                      <p className="text-xs sn-text-muted leading-relaxed">
                        Gib den 8-stelligen Party-Code ein, um ohne
                        Benutzerkonto direkt Lieder in die Warteschlange
                        einzureihen.
                      </p>

                      <Input
                        label="Party-Code"
                        name="partyCode"
                        placeholder="z. B. AB12CD34"
                        value={partyQuickCode}
                        onChange={(e) => {
                          setPartyQuickCode(e.target.value.toUpperCase());
                        }}
                      />

                      <Button
                        type="submit"
                        variant="primary"
                        className="w-full"
                      >
                        Party-Warteschlange öffnen
                        <ChevronRightIcon className="w-4 h-4 shrink-0" />
                      </Button>
                    </form>
                  ) : (
                    <form
                      onSubmit={handleRedeemInviteSubmit}
                      className="space-y-4"
                      noValidate
                    >
                      <Input
                        label="Einmaliger Einladungs-Code"
                        name="invitationToken"
                        placeholder="snr_inv_..."
                        value={invitationToken}
                        onChange={(e) => {
                          setInvitationToken(e.target.value);
                        }}
                      />

                      <Input
                        label="Gewünschter Benutzername"
                        name="username"
                        autoComplete="username"
                        placeholder="Mindestens 3 Zeichen"
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                        }}
                      />

                      <Input
                        label="Neues Passwort"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Mindestens 8 Zeichen"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                        }}
                        rightSlot={passwordToggleSlot}
                      />

                      {formError ? (
                        <FormAlert tone="danger" message={formError} />
                      ) : null}

                      <Button
                        type="submit"
                        variant="primary"
                        disabled={isSubmitting}
                        className="w-full"
                      >
                        {isSubmitting
                          ? 'Löse Einladung ein…'
                          : 'Konto erstellen & anmelden'}
                      </Button>
                    </form>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </motion.main>
    </div>
  );
}
