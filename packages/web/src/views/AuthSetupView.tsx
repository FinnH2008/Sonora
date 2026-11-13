import type { FsMountRoot, Library, ScanRun } from '@sonora/core';
import { AnimatePresence, motion } from 'motion/react';
import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  onAuthenticated: (user: PublicUserDto) => void;
  onJoinPartyCode?: (inviteCode: string) => void;
  initialWizardOpen?: boolean;
}

export type OnboardingStep = 1 | 2 | 3 | 4 | 5 | 6;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function shouldShowOnboardingWizard(
  setupRequired: boolean,
  hasCreatedAdmin: boolean,
  interactiveWizardActive = false,
): boolean {
  return setupRequired || hasCreatedAdmin || interactiveWizardActive;
}

export function evaluatePasswordStrength(password: string): {
  score: number;
  label: string;
} {
  if (password.length < 8) {
    return { score: 1, label: 'Mindestens 8 Zeichen erforderlich' };
  }
  let score = 2;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;

  if (score >= 5) return { score, label: 'Exzellente Studio-Passphrase' };
  if (score >= 4) return { score, label: 'Hohe Passwortsicherheit' };
  return { score, label: 'Solide (12+ Zeichen empfohlen)' };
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
    subtitle: 'Zugang & Tresor-Schutz',
    maxWidthPx: 520,
  },
  {
    step: 3,
    numberLabel: '03',
    title: 'Musikordner verbinden',
    subtitle: 'Volumes & Musikordner',
    maxWidthPx: 720,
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
    subtitle: 'Transcoding & Metadaten',
    maxWidthPx: 640,
  },
  {
    step: 6,
    numberLabel: '06',
    title: 'Bereit zum Abspielen',
    subtitle: 'Home-Screen & Studio-Start',
    maxWidthPx: 520,
  },
];

const AUDIO_FORMAT_TIERS: ReadonlyArray<{
  id: 'raw' | 'opus' | 'mp3';
  title: string;
  subtitle: string;
  detail: string;
  defaultKbps: 320 | 512 | 9216;
}> = [
  {
    id: 'raw',
    title: 'Hi-Res & Studio Lossless',
    subtitle: 'Bis zu 24-Bit / 192 kHz · 9.216 kbps',
    detail:
      'Überträgt FLAC, WAV und ALAC bit-perfekt 1:1 ohne Transcoding an DAC & Endgerät.',
    defaultKbps: 9216,
  },
  {
    id: 'opus',
    title: 'High-Efficiency Opus',
    subtitle: 'iPhone & WLAN · bis 512 kbps',
    detail:
      'Transparente Studio-Klangqualität bis 512 kbps bei minimaler Latenz.',
    defaultKbps: 512,
  },
  {
    id: 'mp3',
    title: 'Universal MP3',
    subtitle: 'Maximale Kompatibilität · 320 kbps',
    detail: 'Klassisches Streaming für ältere Receiver, Autoradios & Browser.',
    defaultKbps: 320,
  },
];

export type AudioResolutionKbps = 256 | 320 | 512 | 1411 | 4608 | 9216;

const AUDIO_RESOLUTION_TIERS: ReadonlyArray<{
  kbps: AudioResolutionKbps;
  label: string;
  spec: string;
  isHiRes: boolean;
}> = [
  {
    kbps: 256,
    label: '256 kbps',
    spec: 'High Efficiency',
    isHiRes: false,
  },
  {
    kbps: 320,
    label: '320 kbps',
    spec: 'Extreme Stream',
    isHiRes: false,
  },
  {
    kbps: 512,
    label: '512 kbps',
    spec: 'Studio Opus Max',
    isHiRes: false,
  },
  {
    kbps: 1411,
    label: '1.411 kbps',
    spec: 'CD Lossless · 16-Bit / 44.1 kHz',
    isHiRes: true,
  },
  {
    kbps: 4608,
    label: '4.608 kbps',
    spec: 'Hi-Res · 24-Bit / 96 kHz',
    isHiRes: true,
  },
  {
    kbps: 9216,
    label: '9.216 kbps',
    spec: 'Hi-Res Master · 24-Bit / 192 kHz',
    isHiRes: true,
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

  // Single-window mode state
  const [interactiveWizardActive, setInteractiveWizardActive] =
    useState<boolean>(setupRequired || initialWizardOpen);
  const [wizardStep, setWizardStep] = useState<OnboardingStep>(
    setupRequired ? 1 : 1,
  );
  const [stepDirection, setStepDirection] = useState<1 | -1>(1);
  const [createdAdmin, setCreatedAdmin] = useState<PublicUserDto | null>(null);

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

  // Step 4: First scan, auto-sync watcher & schedule
  const [scanRuns, setScanRuns] = useState<ScanRun[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [watcherEnabled, setWatcherEnabled] = useState(true);
  const [scheduleIntervalMinutes, setScheduleIntervalMinutes] = useState(0);
  const [isSavingSync, setIsSavingSync] = useState(false);

  // Step 5: Optional server settings (Hi-Res Lossless up to 9216 kbps supported)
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

  useLayoutEffect(() => {
    const el = contentMeasureRef.current;
    if (!el) return;

    const updateHeight = () => {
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
    watcherEnabled,
    scheduleIntervalMinutes,
    defaultTranscodeFormat,
  ]);

  async function ensureWizardAdminSession(): Promise<PublicUserDto | null> {
    return createdAdmin;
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
        await sonoraApi.adminTriggerScan(lib.id, true);
      }
      const scansRes = await sonoraApi.adminListScans();
      setScanRuns(scansRes.scanRuns);
      pushToast('Mediathek-Scan abgeschlossen', 'success');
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
      const scansRes = await sonoraApi.adminListScans();
      setScanRuns(scansRes.scanRuns);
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
      className="sn-app-shell min-h-[100dvh] flex items-center justify-center p-4 sm:p-8 relative overflow-x-hidden"
      data-theme={theme}
      data-art-tint="crimson"
    >
      {/* Subtle Apple Music Ambient Stage Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="sn-orb-float absolute -top-44 left-1/4 w-[42rem] h-[42rem] rounded-full bg-brand/14 blur-[160px]" />
        <div className="sn-orb-float-slow absolute bottom-[-12rem] right-1/4 w-[36rem] h-[36rem] rounded-full bg-indigo-500/10 blur-[150px]" />
      </div>

      {/* SINGLE DYNAMICALLY SCALING WINDOW */}
      <motion.main
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{
          opacity: 1,
          scale: 1,
          y: 0,
          maxWidth: targetMaxWidthPx,
        }}
        transition={{
          type: 'spring',
          stiffness: 320,
          damping: 32,
          mass: 0.9,
        }}
        className="relative z-10 w-full sn-apple-glass rounded-[28px] border border-white/[0.09] shadow-2xl overflow-hidden"
      >
        {/* Thin Continuous Progress Line at Top Window Edge */}
        <div
          aria-hidden="true"
          className="w-full h-0.5 bg-white/[0.06] overflow-hidden"
        >
          <motion.div
            className="h-full bg-brand"
            initial={false}
            animate={{
              width: `${String(progressPercentage)}%`,
              opacity: showOnboardingWizard ? 1 : 0,
            }}
            transition={{
              type: 'spring',
              stiffness: 260,
              damping: 30,
            }}
          />
        </div>

        {/* Animated Height Container */}
        <motion.div
          initial={false}
          animate={{
            height: measuredHeight !== null ? measuredHeight : 'auto',
          }}
          transition={{
            type: 'spring',
            stiffness: 320,
            damping: 32,
            mass: 0.9,
          }}
          className="overflow-hidden"
        >
          <div ref={contentMeasureRef} className="p-6 sm:p-9 space-y-6">
            {/* Compact Window Header */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/sonora-logo.png"
                  alt={`${brandName} Logo`}
                  className="w-8 h-8 rounded-[9px] object-cover shadow-md border border-white/10 shrink-0"
                />
                <span className="font-bold text-base tracking-tight text-white">
                  {brandName}
                </span>
                {showOnboardingWizard ? (
                  <span className="text-xs text-studio-muted sn-tabular">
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
                    className="px-2.5 py-1 rounded-lg text-xs font-medium text-studio-muted hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
                  >
                    Schließen
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium text-studio-muted hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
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
                /* ============================================================
                   SINGLE-WINDOW 6-STEP SETUP WIZARD
                   ============================================================ */
                <motion.div
                  key={`step-${String(wizardStep)}`}
                  custom={stepDirection}
                  initial={{
                    opacity: 0,
                    x: stepDirection * 24,
                    scale: 0.985,
                  }}
                  animate={{
                    opacity: 1,
                    x: 0,
                    scale: 1,
                  }}
                  exit={{
                    opacity: 0,
                    x: stepDirection * -24,
                    scale: 0.985,
                  }}
                  transition={{
                    type: 'spring',
                    stiffness: 360,
                    damping: 34,
                    mass: 0.85,
                  }}
                  className="space-y-6"
                >
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-brand">
                      {currentChapter?.numberLabel} · {currentChapter?.subtitle}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      {currentChapter?.title}
                    </h1>
                  </div>

                  {wizardStep === 1 ? (
                    <div className="space-y-5">
                      <p className="text-sm text-studio-light/90 leading-relaxed">
                        Richte deinen persönlichen Musikserver in wenigen Klicks
                        ein — mit verlustfreiem Streaming, direkter
                        Volume-Einbindung und dem iPhone Party-Modus per
                        QR-Code.
                      </p>

                      <div className="divide-y divide-[var(--sn-border-subtle)] border-y border-[var(--sn-border-subtle)] text-xs sm:text-sm">
                        <div className="py-3.5 flex items-start gap-3.5">
                          <span className="font-bold text-brand sn-tabular pt-0.5">
                            01
                          </span>
                          <div>
                            <p className="font-semibold text-white">
                              Administrator-Konto &amp; Tresor
                            </p>
                            <p className="text-xs text-studio-muted mt-0.5 leading-relaxed">
                              Schützt deinen Server dauerhaft mit
                              Argon2id-Verschlüsselung.
                            </p>
                          </div>
                        </div>

                        <div className="py-3.5 flex items-start gap-3.5">
                          <span className="font-bold text-brand sn-tabular pt-0.5">
                            02
                          </span>
                          <div>
                            <p className="font-semibold text-white">
                              Volumes &amp; Musikordner einhängen
                            </p>
                            <p className="text-xs text-studio-muted mt-0.5 leading-relaxed">
                              Erkennt automatisch eingehängte Docker-Volumes
                              sowie lokale Ordner und hält sie per Auto-Sync
                              aktuell.
                            </p>
                          </div>
                        </div>

                        <div className="py-3.5 flex items-start gap-3.5">
                          <span className="font-bold text-brand sn-tabular pt-0.5">
                            03
                          </span>
                          <div>
                            <p className="font-semibold text-white">
                              Klangprofil &amp; iPhone-App
                            </p>
                            <p className="text-xs text-studio-muted mt-0.5 leading-relaxed">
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
                          Weiter →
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
                        <p className="text-xs text-studio-muted">
                          Lege die Zugangsdaten für den Hauptadministrator fest.
                        </p>
                        <button
                          type="button"
                          onClick={handleGenerateStrongPassphrase}
                          className="px-2.5 py-1 rounded-lg bg-[var(--sn-bg-interactive)] hover:opacity-90 text-xs font-medium text-white transition cursor-pointer shrink-0 border border-[var(--sn-border-subtle)]"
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
                        <div className="relative">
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
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setShowPassword((prev) => !prev);
                            }}
                            className="absolute right-3.5 top-8 text-xs font-medium text-studio-muted hover:text-white cursor-pointer"
                          >
                            {showPassword ? 'Verbergen' : 'Anzeigen'}
                          </button>
                        </div>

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
                        <p className="text-[11px] text-studio-muted">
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
                        <p
                          role="alert"
                          className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                        >
                          {formError}
                        </p>
                      ) : null}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            goToStep(1);
                          }}
                        >
                          ← Zurück
                        </Button>

                        <Button
                          type="submit"
                          variant="primary"
                          disabled={isSubmitting}
                        >
                          {isSubmitting ? 'Erstelle Konto…' : 'Weiter →'}
                        </Button>
                      </div>
                    </form>
                  ) : wizardStep === 3 ? (
                    <div className="space-y-4">
                      {fsRoots.length > 0 ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-white">
                              Erkannte Volumes &amp; Mount-Punkte
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                void loadFolderBrowser('', selectedRootId);
                              }}
                              className="text-[11px] font-medium text-brand hover:underline cursor-pointer"
                            >
                              Neu prüfen
                            </button>
                          </div>
                          <ul className="space-y-2 max-h-44 overflow-y-auto pr-0.5">
                            {fsRoots.map((root) => {
                              const sourceLabel =
                                root.source === 'media_root'
                                  ? 'Hauptordner'
                                  : root.source === 'extra_media_root'
                                    ? 'Extra-Volume'
                                    : 'Mount-Punkt';
                              const isConnected = Boolean(
                                root.alreadyRegisteredLibraryId,
                              );
                              return (
                                <li
                                  key={`${root.id}:${root.path}`}
                                  className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] p-3 text-xs space-y-1.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="font-semibold text-white truncate">
                                          {root.label}
                                        </span>
                                        <span className="sn-chip text-[10px]">
                                          {sourceLabel}
                                        </span>
                                        {isConnected ? (
                                          <span className="sn-chip sn-chip--accent text-[10px]">
                                            Verbunden
                                          </span>
                                        ) : null}
                                      </div>
                                      <p className="text-[11px] text-studio-muted sn-tabular truncate">
                                        {root.path}
                                        {root.readable
                                          ? ` · ${String(root.audioFileCount)} Audiodateien`
                                          : ''}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      {root.readable ? (
                                        <>
                                          <Button
                                            variant="ghost"
                                            onClick={() => {
                                              void loadFolderBrowser(
                                                '',
                                                root.id,
                                              );
                                            }}
                                          >
                                            Öffnen
                                          </Button>
                                          {!isConnected ? (
                                            <Button
                                              variant="secondary"
                                              disabled={
                                                connectingRootPath === root.path
                                              }
                                              onClick={() => {
                                                void handleConnectCandidateMount(
                                                  root,
                                                );
                                              }}
                                            >
                                              {connectingRootPath === root.path
                                                ? 'Verbinde…'
                                                : 'Verbinden & Scannen'}
                                            </Button>
                                          ) : null}
                                        </>
                                      ) : null}
                                    </div>
                                  </div>

                                  {!root.exists ? (
                                    <p className="sn-text-danger text-[11px]">
                                      Ordner nicht gefunden — prüfe das Docker
                                      Volume-Mapping (z. B.{' '}
                                      <code>-v /pfad/musik:/music:ro</code>).
                                    </p>
                                  ) : !root.readable ? (
                                    <p className="sn-text-danger text-[11px]">
                                      Zugriff verweigert (
                                      {root.errorCode ?? 'EACCES'}) — prüfe{' '}
                                      <code>PUID</code>/<code>PGID</code> und
                                      Leserechte auf dem Host-Ordner.
                                    </p>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : null}

                      {fsRoots.filter((r) => r.readable).length > 1 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-studio-muted mr-1">
                            Basis-Volume:
                          </span>
                          {fsRoots
                            .filter((r) => r.readable)
                            .map((root) => (
                              <button
                                key={root.id}
                                type="button"
                                onClick={() => {
                                  void loadFolderBrowser('', root.id);
                                }}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                                  (browseData?.rootId ?? selectedRootId) ===
                                  root.id
                                    ? 'bg-brand border-brand text-white'
                                    : 'bg-[var(--sn-bg-interactive)] border-[var(--sn-border-subtle)] text-white hover:opacity-90'
                                }`}
                              >
                                {root.label}
                              </button>
                            ))}
                        </div>
                      ) : null}

                      <div className="rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--sn-border-subtle)]">
                          <p className="truncate text-xs font-semibold text-white">
                            {browseData?.currentPath ??
                              'Verzeichnis wird geladen…'}
                          </p>
                          <div className="flex items-center gap-1.5">
                            {browseData?.parentRelativePath !== null &&
                            browseData?.parentRelativePath !== undefined ? (
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  void loadFolderBrowser(
                                    browseData.parentRelativePath ?? '',
                                    browseData.rootId ?? selectedRootId,
                                  );
                                }}
                              >
                                ↑ Höher
                              </Button>
                            ) : null}
                            <Button
                              variant="secondary"
                              onClick={() => {
                                if (browseData) {
                                  setNewLibPath(browseData.currentPath);
                                  setNewLibName(
                                    browseData.relativePath
                                      ? (browseData.relativePath
                                          .split('/')
                                          .pop() ?? 'Musikarchiv')
                                      : 'Hauptmediathek',
                                  );
                                }
                              }}
                            >
                              Ordner wählen
                            </Button>
                          </div>
                        </div>

                        {isBrowsing ? (
                          <p className="text-studio-muted py-3 text-xs">
                            Durchsuche Musikverzeichnis…
                          </p>
                        ) : browseData && browseData.directories.length > 0 ? (
                          <ul className="max-h-36 divide-y divide-[var(--sn-border-subtle)] overflow-y-auto">
                            {browseData.directories.map((dir) => (
                              <li
                                key={dir.relativePath}
                                className="flex items-center justify-between gap-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-white">
                                    {dir.name}
                                  </p>
                                  <p className="text-studio-muted sn-tabular text-[11px]">
                                    {String(dir.audioFileCount)} Audiodateien
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <Button
                                    variant="ghost"
                                    onClick={() => {
                                      void loadFolderBrowser(
                                        dir.relativePath,
                                        browseData.rootId ?? selectedRootId,
                                      );
                                    }}
                                  >
                                    Öffnen
                                  </Button>
                                  <Button
                                    variant="secondary"
                                    onClick={() => {
                                      setNewLibPath(dir.fullPath);
                                      setNewLibName(dir.name);
                                    }}
                                  >
                                    Auswählen
                                  </Button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="py-1.5 text-xs text-studio-muted">
                            Keine Unterordner (
                            {String(browseData?.audioFileCount ?? 0)} direkte
                            Audiodateien).
                          </p>
                        )}
                      </div>

                      <form
                        onSubmit={handleAddLibraryInWizard}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                        noValidate
                      >
                        <div className="sm:col-span-5">
                          <Input
                            label="Name der Mediathek"
                            placeholder="Lossless Archiv"
                            value={newLibName}
                            onChange={(e) => {
                              setNewLibName(e.target.value);
                            }}
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <Input
                            label="Ordnerpfad"
                            placeholder={browseData?.mediaRoot ?? '/music'}
                            value={newLibPath}
                            onChange={(e) => {
                              setNewLibPath(e.target.value);
                            }}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Button
                            type="submit"
                            variant="secondary"
                            className="w-full"
                          >
                            + Ordner
                          </Button>
                        </div>
                      </form>

                      {libraries.length > 0 ? (
                        <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-elevated)] text-xs max-h-28 overflow-y-auto">
                          {libraries.map((lib) => (
                            <li
                              key={lib.id}
                              className="flex items-center justify-between px-3.5 py-2"
                            >
                              <span className="font-semibold text-white">
                                {lib.name}
                              </span>
                              <span className="text-studio-muted truncate pl-3">
                                {lib.rootPath}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      {step3Error ? (
                        <p
                          role="alert"
                          className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                        >
                          {step3Error}
                        </p>
                      ) : null}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            goToStep(2);
                          }}
                        >
                          ← Zurück
                        </Button>
                        <Button
                          variant="primary"
                          onClick={() => {
                            void sonoraApi
                              .adminListScans()
                              .then((res) => {
                                setScanRuns(res.scanRuns);
                              })
                              .catch(() => {
                                // Ignore scan prefetch error
                              });
                            goToStep(4);
                          }}
                        >
                          Weiter →
                        </Button>
                      </div>
                    </div>
                  ) : wizardStep === 4 ? (
                    <div className="space-y-4">
                      <p className="text-xs sm:text-sm text-studio-muted leading-relaxed">
                        Liest alle Künstler-, Album- und ReplayGain-Tags aus,
                        erzeugt Cover-Vorschauen und überwacht neue Dateien
                        automatisch.
                      </p>

                      <div className="rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {String(libraries.length)} Musikordner verbunden
                          </p>
                          <p className="text-xs text-studio-muted mt-0.5">
                            Bereit für die Katalog-Indizierung
                          </p>
                        </div>
                        <Button
                          variant="primary"
                          disabled={isScanning || libraries.length === 0}
                          onClick={() => {
                            void handleStartWizardScan();
                          }}
                        >
                          {isScanning ? 'Scanne…' : 'Jetzt scannen'}
                        </Button>
                      </div>

                      <div className="rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-3.5 space-y-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setWatcherEnabled((prev) => !prev);
                          }}
                          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                        >
                          <div>
                            <p className="font-semibold text-white">
                              Ordner-Überwachung (Auto-Sync)
                            </p>
                            <p className="text-[11px] text-studio-muted">
                              Erkennt neue oder geänderte Audiodateien
                              automatisch im Hintergrund.
                            </p>
                          </div>
                          <span
                            className={`font-semibold shrink-0 ${
                              watcherEnabled
                                ? 'text-brand'
                                : 'text-studio-muted'
                            }`}
                          >
                            {watcherEnabled ? 'Aktiv' : 'Aus'}
                          </span>
                        </button>

                        <div className="pt-2 border-t border-[var(--sn-border-subtle)] space-y-1.5">
                          <p className="font-semibold text-white">
                            Periodischer Abgleich
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { minutes: 0, label: 'Aus' },
                                { minutes: 15, label: 'Alle 15 Min.' },
                                { minutes: 60, label: 'Stündlich' },
                                { minutes: 360, label: 'Alle 6 Std.' },
                              ] as const
                            ).map((preset) => (
                              <button
                                key={preset.minutes}
                                type="button"
                                onClick={() => {
                                  setScheduleIntervalMinutes(preset.minutes);
                                }}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                                  scheduleIntervalMinutes === preset.minutes
                                    ? 'bg-brand border-brand text-white'
                                    : 'bg-[var(--sn-bg-interactive)] border-[var(--sn-border-subtle)] text-white hover:opacity-90'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {scanError ? (
                        <p
                          role="alert"
                          className="sn-text-danger rounded-xl border border-[var(--sn-danger)] px-3 py-2 text-xs font-medium"
                        >
                          {scanError}
                        </p>
                      ) : null}

                      {scanRuns.length > 0 ? (
                        <div className="space-y-2 rounded-2xl bg-[var(--sn-bg-elevated)] border border-[var(--sn-border-subtle)] p-3.5 text-xs">
                          {scanRuns.slice(0, 2).map((run) => (
                            <div
                              key={run.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="sn-text-success font-semibold">
                                ✓ {run.status}
                              </span>
                              <span className="text-studio-light sn-tabular">
                                {String(run.filesScanned)} Dateien · +
                                {String(run.tracksAdded)} neu
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--sn-border-subtle)]">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            goToStep(3);
                          }}
                        >
                          ← Zurück
                        </Button>
                        <Button
                          variant="primary"
                          disabled={isSavingSync}
                          onClick={() => {
                            void handleContinueFromStep4();
                          }}
                        >
                          {isSavingSync ? 'Speichere…' : 'Weiter →'}
                        </Button>
                      </div>
                    </div>
                  ) : wizardStep === 5 ? (
                    <form
                      onSubmit={handleSaveOptionalSettings}
                      className="space-y-5"
                      noValidate
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {AUDIO_FORMAT_TIERS.map((tier) => {
                          const selected = defaultTranscodeFormat === tier.id;
                          return (
                            <button
                              key={tier.id}
                              type="button"
                              onClick={() => {
                                setDefaultTranscodeFormat(tier.id);
                                setDefaultTranscodeBitrate(tier.defaultKbps);
                              }}
                              className={`text-left rounded-2xl p-3.5 border transition cursor-pointer flex flex-col justify-between gap-1.5 ${
                                selected
                                  ? 'bg-brand/12 border-brand text-white shadow-sm'
                                  : 'bg-white/[0.03] border-white/10 text-studio-light hover:bg-white/[0.06]'
                              }`}
                            >
                              <div>
                                <p className="text-xs font-bold text-white">
                                  {tier.title}
                                </p>
                                <p className="text-[11px] font-medium text-brand mt-0.5">
                                  {tier.subtitle}
                                </p>
                              </div>
                              <p className="text-[11px] text-studio-muted leading-relaxed">
                                {tier.detail}
                              </p>
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">
                            Audio-Auflösung &amp; Bitrate
                          </span>
                          <span className="text-[11px] font-medium text-brand sn-tabular">
                            {defaultTranscodeBitrate >= 1411
                              ? 'Bit-Perfect Lossless / Hi-Res aktiv'
                              : `${String(defaultTranscodeBitrate)} kbps Transcoding`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {AUDIO_RESOLUTION_TIERS.map((res) => {
                            const isSelected =
                              defaultTranscodeBitrate === res.kbps;
                            return (
                              <button
                                key={res.kbps}
                                type="button"
                                onClick={() => {
                                  setDefaultTranscodeBitrate(res.kbps);
                                  if (res.kbps >= 1411) {
                                    setDefaultTranscodeFormat('raw');
                                  } else if (res.kbps === 512) {
                                    setDefaultTranscodeFormat('opus');
                                  } else if (defaultTranscodeFormat === 'raw') {
                                    setDefaultTranscodeFormat('opus');
                                  }
                                }}
                                className={`rounded-2xl px-3.5 py-2.5 border text-left transition cursor-pointer flex flex-col justify-between ${
                                  isSelected
                                    ? 'bg-brand border-brand text-white shadow-md shadow-brand/25'
                                    : 'bg-white/[0.04] border-white/10 text-white hover:bg-white/[0.08]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="text-xs font-bold sn-tabular">
                                    {res.label}
                                  </span>
                                  {res.isHiRes ? (
                                    <span
                                      className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                        isSelected
                                          ? 'bg-black/25 text-white'
                                          : 'bg-brand/15 text-brand'
                                      }`}
                                    >
                                      {res.kbps >= 4608 ? 'Hi-Res' : 'Lossless'}
                                    </span>
                                  ) : null}
                                </div>
                                <span
                                  className={`text-[10px] mt-0.5 truncate ${
                                    isSelected
                                      ? 'text-white/90 font-medium'
                                      : 'text-studio-muted'
                                  }`}
                                >
                                  {res.spec}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPreferEmbeddedArt((prev) => !prev);
                          }}
                          className="w-full rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 flex items-center justify-between px-3.5 py-2.5 text-left text-xs text-white transition cursor-pointer"
                        >
                          <span>Eingebettete Cover-Art bevorzugen</span>
                          <span
                            className={`font-semibold ${
                              preferEmbeddedArt
                                ? 'text-brand'
                                : 'text-studio-muted'
                            }`}
                          >
                            {preferEmbeddedArt ? 'Aktiv' : 'Aus'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setMetadataLookupEnabled((prev) => !prev);
                          }}
                          className="w-full rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 flex items-center justify-between px-3.5 py-2.5 text-left text-xs text-white transition cursor-pointer"
                        >
                          <span>MusicBrainz-Metadaten ergänzen</span>
                          <span
                            className={`font-semibold ${
                              metadataLookupEnabled
                                ? 'text-brand'
                                : 'text-studio-muted'
                            }`}
                          >
                            {metadataLookupEnabled ? 'Aktiv' : 'Aus'}
                          </span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            goToStep(4);
                          }}
                        >
                          ← Zurück
                        </Button>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                              goToStep(6);
                            }}
                          >
                            Überspringen
                          </Button>
                          <Button
                            type="submit"
                            variant="primary"
                            disabled={isSavingSettings}
                          >
                            {isSavingSettings ? 'Speichere…' : 'Weiter →'}
                          </Button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    <div className="space-y-5">
                      <p className="text-sm text-studio-light/90 leading-relaxed">
                        <strong>{brandName}</strong> ist fertig eingerichtet.
                        Installiere die App optional direkt auf deinem
                        Home-Bildschirm für Vollbild und Lockscreen-Steuerung.
                      </p>

                      <div className="divide-y divide-white/[0.07] border-y border-white/[0.07] text-xs">
                        <div className="py-3 flex items-center justify-between gap-3">
                          <span className="font-semibold text-white">
                            iPhone &amp; iPad (Safari)
                          </span>
                          <span className="text-studio-muted">
                            Teilen → Zum Home-Bildschirm
                          </span>
                        </div>
                        <div className="py-3 flex items-center justify-between gap-3">
                          <span className="font-semibold text-white">
                            Android (Chrome)
                          </span>
                          <span className="text-studio-muted">
                            Menü → App installieren
                          </span>
                        </div>
                        <div className="py-3 flex items-center justify-between gap-3">
                          <span className="font-semibold text-white">
                            Mac &amp; PC
                          </span>
                          <span className="text-studio-muted">
                            Installations-Symbol in der Adressleiste
                          </span>
                        </div>
                      </div>

                      {deferredPrompt && !pwaInstalled ? (
                        <Button
                          variant="secondary"
                          className="w-full"
                          onClick={() => {
                            void handleInstallPwaClick();
                          }}
                        >
                          {brandName} jetzt als App installieren
                        </Button>
                      ) : null}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            goToStep(5);
                          }}
                        >
                          ← Zurück
                        </Button>
                        <Button
                          variant="primary"
                          onClick={() => {
                            if (createdAdmin) {
                              onAuthenticated(createdAdmin);
                            }
                          }}
                          disabled={!createdAdmin}
                        >
                          {brandName} öffnen →
                        </Button>
                      </div>
                    </div>
                  )}
                </motion.div>
              ) : (
                /* ============================================================
                   SINGLE-WINDOW FOCUSED LOGIN / PARTY-CODE / INVITE
                   ============================================================ */
                <motion.div
                  key={`auth-${authMode}`}
                  initial={{ opacity: 0, y: 8, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.99 }}
                  transition={{
                    type: 'spring',
                    stiffness: 360,
                    damping: 34,
                    mass: 0.85,
                  }}
                  className="space-y-5"
                >
                  <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-white">
                      Willkommen bei {brandName}
                    </h1>
                    <p className="text-xs sm:text-sm text-studio-muted">
                      Verlustfreies Musik-Streaming &amp; iPhone Party-Modus.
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

                      <div className="relative">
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
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setShowPassword((prev) => !prev);
                          }}
                          className="absolute right-3.5 top-8 text-xs font-medium text-studio-muted hover:text-white cursor-pointer"
                        >
                          {showPassword ? 'Verbergen' : 'Anzeigen'}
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
                        {isSubmitting ? 'Melde an…' : 'Anmelden'}
                      </Button>
                    </form>
                  ) : authMode === 'party' ? (
                    <form
                      onSubmit={handleJoinPartySubmit}
                      className="space-y-4"
                      noValidate
                    >
                      <p className="text-xs text-studio-muted leading-relaxed">
                        Gib den 6-stelligen Party-Code ein, um ohne
                        Benutzerkonto direkt Lieder in die Warteschlange
                        einzureihen.
                      </p>

                      <Input
                        label="Party-Code"
                        name="partyCode"
                        placeholder="z. B. A7K9Q2"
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
                        Party-Warteschlange öffnen →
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
