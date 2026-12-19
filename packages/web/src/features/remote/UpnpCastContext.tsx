import type {
  UpnpCommandRequest,
  UpnpRendererDevice,
  UpnpRendererStatus,
} from '@sonora/core';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { sonoraApi } from '../../client.js';
import {
  getHardwareRemoteTheme,
  type HardwareRemoteTheme,
} from './remoteThemes.js';
import {
  MAX_CAST_QUEUE_TRACKS,
  pauseLocalPlaybackForCast,
} from './remote-actions.js';

export type PendingCastTarget =
  | { kind: 'track'; trackId: string; label: string }
  | { kind: 'radio'; stationId: string; label: string }
  | { kind: 'queue'; trackIds: string[]; startIndex?: number; label: string };

interface UpnpCastContextValue {
  renderers: UpnpRendererDevice[];
  activeRenderer: UpnpRendererDevice | null;
  activeTheme: HardwareRemoteTheme;
  status: UpnpRendererStatus | null;
  isDrawerOpen: boolean;
  pendingTarget: PendingCastTarget | null;
  isBusy: boolean;
  isScanning: boolean;
  feedback: string | null;
  openCastDrawer: (target?: PendingCastTarget | null) => void;
  closeCastDrawer: () => void;
  selectRenderer: (rendererId: string) => void;
  discoverRenderers: () => Promise<void>;
  registerRenderer: (descriptionUrl: string) => Promise<void>;
  castTrack: (trackId: string, rendererId?: string) => Promise<void>;
  castRadio: (stationId: string, rendererId?: string) => Promise<void>;
  castQueue: (
    trackIds: string[],
    startIndex?: number,
    rendererId?: string,
  ) => Promise<void>;
  sendCommand: (command: UpnpCommandRequest) => Promise<void>;
}

const UpnpCastContext = createContext<UpnpCastContextValue | null>(null);

const STORAGE_KEY = 'sonora_active_upnp_renderer_id';

export function UpnpCastProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const [renderers, setRenderers] = useState<UpnpRendererDevice[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [status, setStatus] = useState<UpnpRendererStatus | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<PendingCastTarget | null>(
    null,
  );
  const [isBusy, setIsBusy] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeRenderer = useMemo(() => {
    if (renderers.length === 0) return null;
    if (selectedId) {
      const found = renderers.find((r) => r.id === selectedId);
      if (found) return found;
    }
    return renderers[0] ?? null;
  }, [renderers, selectedId]);

  const activeTheme = useMemo(
    () => getHardwareRemoteTheme(activeRenderer?.profile),
    [activeRenderer?.profile],
  );

  const refreshRenderers = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await sonoraApi.listUpnpRenderers();
      setRenderers(res.renderers);
    } catch {
      // Ignore transient network errors when background polling
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refreshRenderers();
  }, [enabled, refreshRenderers]);

  // Poll live renderer status when drawer is open or a renderer has an active/paused session
  useEffect(() => {
    if (!enabled || !activeRenderer) return;
    const shouldPoll =
      isDrawerOpen ||
      status?.transportState === 'PLAYING' ||
      status?.transportState === 'PAUSED_PLAYBACK' ||
      status?.transportState === 'TRANSITIONING';
    if (!shouldPoll) return;

    let cancelled = false;
    const fetchStatus = async () => {
      try {
        const next = await sonoraApi.getUpnpRendererStatus(activeRenderer.id);
        if (!cancelled) setStatus(next);
      } catch {
        // Ignore transient status failures
      }
    };
    void fetchStatus();
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 4500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, activeRenderer, isDrawerOpen, status?.transportState]);

  const selectRenderer = useCallback((rendererId: string) => {
    setSelectedId(rendererId);
    setStatus(null);
    try {
      window.localStorage.setItem(STORAGE_KEY, rendererId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const openCastDrawer = useCallback(
    (target?: PendingCastTarget | null) => {
      setPendingTarget(target ?? null);
      setFeedback(null);
      setIsDrawerOpen(true);
      void refreshRenderers();
    },
    [refreshRenderers],
  );

  const closeCastDrawer = useCallback(() => {
    setIsDrawerOpen(false);
    setPendingTarget(null);
  }, []);

  const discoverRenderers = useCallback(async () => {
    setIsScanning(true);
    setFeedback(null);
    try {
      const res = await sonoraApi.discoverUpnpRenderers();
      setRenderers(res.renderers);
      if (res.renderers.length === 0) {
        setFeedback(
          'Keine UPnP-Geräte per SSDP gefunden. Du kannst unten eine LAN-Geräte-URL manuell hinzufügen.',
        );
      } else {
        setFeedback(
          `${String(res.renderers.length)} UPnP-Gerät${res.renderers.length === 1 ? '' : 'e'} im Heimnetz gefunden.`,
        );
      }
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Gerätesuche fehlgeschlagen',
      );
    } finally {
      setIsScanning(false);
    }
  }, []);

  const registerRenderer = useCallback(
    async (descriptionUrl: string) => {
      setIsBusy(true);
      setFeedback(null);
      try {
        const { renderer } =
          await sonoraApi.registerUpnpRenderer(descriptionUrl);
        setRenderers((prev) => {
          const rest = prev.filter((r) => r.id !== renderer.id);
          return [renderer, ...rest];
        });
        selectRenderer(renderer.id);
        setFeedback(
          `${renderer.friendlyName} (${renderer.profileLabel}) verbunden.`,
        );
      } catch (err) {
        setFeedback(
          err instanceof Error
            ? err.message
            : 'Gerät konnte nicht registriert werden',
        );
      } finally {
        setIsBusy(false);
      }
    },
    [selectRenderer],
  );

  const castTrack = useCallback(
    async (trackId: string, rendererId?: string) => {
      const targetId = rendererId ?? activeRenderer?.id;
      if (!targetId) {
        openCastDrawer({ kind: 'track', trackId, label: 'Titel' });
        return;
      }
      setIsBusy(true);
      setFeedback(null);
      pauseLocalPlaybackForCast();
      try {
        const nextStatus = await sonoraApi.castToUpnpRenderer(targetId, {
          trackId,
          autoPlay: true,
        });
        setStatus(nextStatus);
        setPendingTarget(null);
        setFeedback('Titel an UPnP-Gerät gesendet.');
      } catch (err) {
        setFeedback(
          err instanceof Error ? err.message : 'Casting fehlgeschlagen',
        );
      } finally {
        setIsBusy(false);
      }
    },
    [activeRenderer?.id, openCastDrawer],
  );

  const castRadio = useCallback(
    async (stationId: string, rendererId?: string) => {
      const targetId = rendererId ?? activeRenderer?.id;
      if (!targetId) {
        openCastDrawer({ kind: 'radio', stationId, label: 'Radio-Sender' });
        return;
      }
      setIsBusy(true);
      setFeedback(null);
      pauseLocalPlaybackForCast();
      try {
        const nextStatus = await sonoraApi.castToUpnpRenderer(targetId, {
          radioStationId: stationId,
          autoPlay: true,
        });
        setStatus(nextStatus);
        setPendingTarget(null);
        setFeedback('Radio-Stream an UPnP-Gerät gesendet.');
      } catch (err) {
        setFeedback(
          err instanceof Error ? err.message : 'Radio-Cast fehlgeschlagen',
        );
      } finally {
        setIsBusy(false);
      }
    },
    [activeRenderer?.id, openCastDrawer],
  );

  const castQueue = useCallback(
    async (trackIds: string[], startIndex = 0, rendererId?: string) => {
      const targetId = rendererId ?? activeRenderer?.id;
      if (!targetId) {
        openCastDrawer({
          kind: 'queue',
          trackIds,
          startIndex,
          label: `${String(trackIds.length)} Titel`,
        });
        return;
      }
      setIsBusy(true);
      setFeedback(null);
      pauseLocalPlaybackForCast();
      try {
        // The server accepts at most MAX_CAST_QUEUE_TRACKS titles from the start title on.
        const safeStart = Math.max(
          0,
          Math.min(startIndex, trackIds.length - 1),
        );
        const result = await sonoraApi.castQueueToUpnpRenderer(targetId, {
          trackIds: trackIds.slice(
            safeStart,
            safeStart + MAX_CAST_QUEUE_TRACKS,
          ),
          startIndex: 0,
          autoPlay: true,
        });
        setStatus(result.status);
        setPendingTarget(null);
        setFeedback(
          result.queuedCount > 1
            ? `Wiedergabe gestartet – Sonora spielt ${String(result.queuedCount)} Titel nacheinander auf dem Gerät.`
            : 'Wiedergabe auf dem Gerät gestartet.',
        );
      } catch (err) {
        setFeedback(
          err instanceof Error
            ? err.message
            : 'Übertragen der Warteschlange fehlgeschlagen',
        );
      } finally {
        setIsBusy(false);
      }
    },
    [activeRenderer?.id, openCastDrawer],
  );

  const sendCommand = useCallback(
    async (command: UpnpCommandRequest) => {
      if (!activeRenderer) return;
      setIsBusy(true);
      try {
        const nextStatus = await sonoraApi.sendUpnpRendererCommand(
          activeRenderer.id,
          command,
        );
        setStatus(nextStatus);
      } catch (err) {
        setFeedback(
          err instanceof Error ? err.message : 'Befehl fehlgeschlagen',
        );
      } finally {
        setIsBusy(false);
      }
    },
    [activeRenderer],
  );

  const value = useMemo<UpnpCastContextValue>(
    () => ({
      renderers,
      activeRenderer,
      activeTheme,
      status,
      isDrawerOpen,
      pendingTarget,
      isBusy,
      isScanning,
      feedback,
      openCastDrawer,
      closeCastDrawer,
      selectRenderer,
      discoverRenderers,
      registerRenderer,
      castTrack,
      castRadio,
      castQueue,
      sendCommand,
    }),
    [
      renderers,
      activeRenderer,
      activeTheme,
      status,
      isDrawerOpen,
      pendingTarget,
      isBusy,
      isScanning,
      feedback,
      openCastDrawer,
      closeCastDrawer,
      selectRenderer,
      discoverRenderers,
      registerRenderer,
      castTrack,
      castRadio,
      castQueue,
      sendCommand,
    ],
  );

  return (
    <UpnpCastContext.Provider value={value}>
      {children}
    </UpnpCastContext.Provider>
  );
}

export function useUpnpCast(): UpnpCastContextValue {
  const ctx = useContext(UpnpCastContext);
  if (!ctx) {
    return {
      renderers: [],
      activeRenderer: null,
      activeTheme: getHardwareRemoteTheme(null),
      status: null,
      isDrawerOpen: false,
      pendingTarget: null,
      isBusy: false,
      isScanning: false,
      feedback: null,
      openCastDrawer: () => {},
      closeCastDrawer: () => {},
      selectRenderer: () => {},
      discoverRenderers: async () => {},
      registerRenderer: async () => {},
      castTrack: async () => {},
      castRadio: async () => {},
      castQueue: async () => {},
      sendCommand: async () => {},
    };
  }
  return ctx;
}
