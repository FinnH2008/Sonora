import {
  type UpnpCommandRequest,
  type UpnpRendererDevice,
  type UpnpRendererProfile,
  type UpnpRendererStatus,
  ValidationError,
} from '@sonora/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { TabPanelTransition } from '../../components/MotionPrimitives.js';
import { RefreshIcon } from '../../components/StudioIcons.js';
import {
  Button,
  FormAlert,
  StatusBadge,
  Tabs,
  useToast,
} from '../../design-system/components.js';
import { usePlayer } from '../../player/PlayerContext.js';
import { GraphitRemote } from './GraphitRemote.js';
import { KugelRemote } from './KugelRemote.js';
import { GenericHiFiRemote } from './GenericHiFiRemote.js';
import { getHardwareRemoteTheme } from './remoteThemes.js';
import { SteinRemote } from './SteinRemote.js';
import { TischradioRemote } from './TischradioRemote.js';
import {
  createLatestValueSender,
  pauseLocalPlaybackForCast,
  planTrackCast,
  type TrackCastPlan,
} from './remote-actions.js';
import type { ActiveSonoraMediaSummary, HardwareRemoteProps } from './types.js';
import { StreamerRemote } from './StreamerRemote.js';
import { ReceiverRemote } from './ReceiverRemote.js';

type ProfileOverride = 'auto' | UpnpRendererProfile;

const PREVIEW_DEVICES: Record<UpnpRendererProfile, UpnpRendererDevice> = {
  'devialet-phantom': {
    id: 'preview-kugel',
    udn: 'uuid:preview-kugel',
    friendlyName: 'Kugel-Lautsprecher (Vorschau)',
    manufacturer: 'Beispielgerät',
    modelName: 'Kugel',
    modelDescription: 'Stil-Vorschau',
    modelNumber: null,
    ipAddress: '192.168.178.42',
    profile: 'devialet-phantom',
    profileLabel: 'Kugel',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },

  'teufel-radio': {
    id: 'preview-tischradio',
    udn: 'uuid:preview-tischradio',
    friendlyName: 'Tischradio (Vorschau)',
    manufacturer: 'Beispielgerät',
    modelName: 'Tischradio',
    modelDescription: 'Stil-Vorschau',
    modelNumber: null,
    ipAddress: '192.168.178.43',
    profile: 'teufel-radio',
    profileLabel: 'Tischradio',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: false,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },

  'yamaha-avr': {
    id: 'preview-receiver',
    udn: 'uuid:preview-receiver',
    friendlyName: 'AV-Receiver (Vorschau)',
    manufacturer: 'Beispielgerät',
    modelName: 'Receiver',
    modelDescription: 'AV-Receiver',
    modelNumber: null,
    ipAddress: '192.168.178.44',
    profile: 'yamaha-avr',
    profileLabel: 'Receiver',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },

  'wiim-streamer': {
    id: 'preview-streamer',
    udn: 'uuid:preview-streamer',
    friendlyName: 'Netzwerk-Streamer (Vorschau)',
    manufacturer: 'Beispielgerät',
    modelName: 'Streamer',
    modelDescription: 'Hi-Res-Streamer',
    modelNumber: null,
    ipAddress: '192.168.178.46',
    profile: 'wiim-streamer',
    profileLabel: 'Streamer',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },

  'denon-heos': {
    id: 'preview-graphit',
    udn: 'uuid:preview-graphit',
    friendlyName: 'Graphit-Receiver (Vorschau)',
    manufacturer: 'Beispielgerät',
    modelName: 'Graphit',
    modelDescription: 'AV-Surround-Receiver',
    modelNumber: null,
    ipAddress: '192.168.178.47',
    profile: 'denon-heos',
    profileLabel: 'Graphit',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },

  'sonos-speaker': {
    id: 'preview-stein',
    udn: 'uuid:preview-stein',
    friendlyName: 'WLAN-Lautsprecher (Vorschau)',
    manufacturer: 'Beispielgerät',
    modelName: 'Stein',
    modelDescription: 'Raumklang-Lautsprecher',
    modelNumber: null,
    ipAddress: '192.168.178.48',
    profile: 'sonos-speaker',
    profileLabel: 'Stein',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },

  'generic-hifi': {
    id: 'preview-generic',
    udn: 'uuid:preview-generic-hifi',
    friendlyName: 'UPnP Hi-Fi Renderer (Vorschau)',
    manufacturer: 'UPnP Audio',
    modelName: 'Studio Renderer',
    modelDescription: null,
    modelNumber: null,
    ipAddress: '192.168.178.45',
    profile: 'generic-hifi',
    profileLabel: 'UPnP Hi-Fi Renderer',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },
};

export function renderHardwareRemoteForProfile(
  profile: UpnpRendererProfile,
  props: HardwareRemoteProps,
) {
  switch (profile) {
    case 'devialet-phantom':
      return <KugelRemote {...props} />;
    case 'teufel-radio':
      return <TischradioRemote {...props} />;
    case 'yamaha-avr':
      return <ReceiverRemote {...props} />;
    case 'wiim-streamer':
      return <StreamerRemote {...props} />;
    case 'denon-heos':
      return <GraphitRemote {...props} />;
    case 'sonos-speaker':
      return <SteinRemote {...props} />;
    case 'generic-hifi':
    default:
      return <GenericHiFiRemote {...props} />;
  }
}

export function UpnpRemoteView() {
  const player = usePlayer();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [selectedRendererId, setSelectedRendererId] = useState<string | null>(
    null,
  );
  const [profileOverride, setProfileOverride] =
    useState<ProfileOverride>('auto');

  const renderersQuery = useQuery({
    queryKey: ['upnp', 'renderers'],
    queryFn: () => sonoraApi.listUpnpRenderers(),
  });

  const radioStationsQuery = useQuery({
    queryKey: ['radio', 'stations', 'remote'],
    queryFn: () => sonoraApi.listRadioStations(),
  });

  const discoverMutation = useMutation({
    mutationFn: () => sonoraApi.discoverUpnpRenderers(),
    onSuccess: (data) => {
      queryClient.setQueryData(['upnp', 'renderers'], data);
      if (data.renderers.length > 0 && !selectedRendererId) {
        setSelectedRendererId(data.renderers[0]?.id ?? null);
      }
      pushToast(
        data.renderers.length > 0
          ? `${String(data.renderers.length)} UPnP-Gerät${data.renderers.length === 1 ? '' : 'e'} im Netzwerk gefunden`
          : 'Keine UPnP-Renderer im LAN gefunden',
        data.renderers.length > 0 ? 'success' : 'info',
      );
    },
    onError: (err) => {
      pushToast(
        err instanceof Error ? err.message : 'UPnP-Suche fehlgeschlagen',
        'danger',
      );
    },
  });

  // Trigger an initial SSDP scan if cache is empty
  useEffect(() => {
    if (
      renderersQuery.isSuccess &&
      renderersQuery.data.renderers.length === 0 &&
      renderersQuery.data.lastScanAt === null &&
      !discoverMutation.isPending
    ) {
      discoverMutation.mutate();
    }
  }, [
    discoverMutation,
    renderersQuery.data?.lastScanAt,
    renderersQuery.data?.renderers.length,
    renderersQuery.isSuccess,
  ]);

  const renderers = useMemo(
    () => renderersQuery.data?.renderers ?? [],
    [renderersQuery.data?.renderers],
  );

  const selectedRenderer = useMemo(() => {
    if (renderers.length === 0) return null;
    return (
      renderers.find((r) => r.id === selectedRendererId) ?? renderers[0] ?? null
    );
  }, [renderers, selectedRendererId]);

  const statusQuery = useQuery({
    queryKey: ['upnp', 'status', selectedRenderer?.id ?? 'none'],
    queryFn: () => {
      if (!selectedRenderer) {
        throw new ValidationError('Kein UPnP-Wiedergabegerät ausgewählt');
      }
      return sonoraApi.getUpnpRendererStatus(selectedRenderer.id);
    },
    enabled: Boolean(selectedRenderer),
    refetchInterval: 2_500,
  });

  const commandMutation = useMutation({
    mutationFn: (cmd: UpnpCommandRequest) => {
      if (!selectedRenderer) {
        throw new ValidationError('Kein Gerät ausgewählt');
      }
      return sonoraApi.sendUpnpRendererCommand(selectedRenderer.id, cmd);
    },
    onSuccess: (nextStatus) => {
      if (selectedRenderer) {
        queryClient.setQueryData(
          ['upnp', 'status', selectedRenderer.id],
          nextStatus,
        );
      }
    },
    onError: (err) => {
      pushToast(
        err instanceof Error ? err.message : 'Befehl fehlgeschlagen',
        'danger',
      );
    },
  });

  type CastRequest = TrackCastPlan | { kind: 'radio'; radioStationId: string };

  const castMutation = useMutation({
    mutationFn: async (request: CastRequest) => {
      if (!selectedRenderer) {
        throw new ValidationError('Kein Gerät ausgewählt');
      }
      if (request.kind === 'queue') {
        // Sonora continues the queue on the device itself (server-side).
        const result = await sonoraApi.castQueueToUpnpRenderer(
          selectedRenderer.id,
          { trackIds: request.trackIds, startIndex: 0, autoPlay: true },
        );
        return result.status;
      }
      return sonoraApi.castToUpnpRenderer(
        selectedRenderer.id,
        request.kind === 'track'
          ? { trackId: request.trackId, autoPlay: true }
          : { radioStationId: request.radioStationId, autoPlay: true },
      );
    },
    onSuccess: (nextStatus, request) => {
      // The music moves to the device: do not keep playing locally as well.
      pauseLocalPlaybackForCast();
      if (selectedRenderer) {
        queryClient.setQueryData(
          ['upnp', 'status', selectedRenderer.id],
          nextStatus,
        );
      }
      const target = selectedRenderer?.friendlyName ?? 'Gerät';
      pushToast(
        request.kind === 'queue'
          ? `${String(request.trackIds.length)} Titel an „${target}“ gesendet`
          : `Wiedergabe an „${target}“ gesendet`,
        'success',
      );
    },
    onError: (err) => {
      pushToast(
        err instanceof Error ? err.message : 'Übertragung fehlgeschlagen',
        'danger',
      );
    },
  });

  // Volume goes its own way: it never blocks the controls and only the newest
  // value is sent while a request is running (keyboard arrows, wheel).
  const volumeRendererId = selectedRenderer?.id ?? null;
  const volumeSender = useMemo(() => {
    if (!volumeRendererId) return null;
    return createLatestValueSender<number>(
      async (volume, hasNewer) => {
        const nextStatus = await sonoraApi.sendUpnpRendererCommand(
          volumeRendererId,
          { command: 'volume', volume },
        );
        // Keep the newer value the user already dialled in until it is sent.
        queryClient.setQueryData<UpnpRendererStatus>(
          ['upnp', 'status', volumeRendererId],
          (prev) =>
            hasNewer() && prev
              ? { ...nextStatus, volume: prev.volume }
              : nextStatus,
        );
      },
      (err) => {
        pushToast(
          err instanceof Error ? err.message : 'Lautstärke nicht gesetzt',
          'danger',
        );
      },
    );
  }, [pushToast, queryClient, volumeRendererId]);

  const playerQueueTrackIds = useMemo(
    () => player.queue.items.map((item) => item.track.id),
    [player.queue.items],
  );

  const activeSonoraMedia = useMemo<ActiveSonoraMediaSummary | null>(() => {
    if (player.activeRadioStation) {
      return {
        kind: 'radio',
        id: player.activeRadioStation.id,
        title: player.activeRadioStation.name,
        subtitle:
          [player.activeRadioStation.genre, player.activeRadioStation.country]
            .filter(Boolean)
            .join(' · ') || 'Internet-Radio',
        coverUrl: player.activeRadioStation.faviconUrl ?? null,
      };
    }
    if (player.currentItem) {
      return {
        kind: 'track',
        id: player.currentItem.track.id,
        title: player.currentItem.track.title,
        subtitle:
          player.currentItem.artistCredit ??
          player.currentItem.albumTitle ??
          'Sonora Mediathek',
        coverUrl: player.currentItem.track.coverArtPath
          ? sonoraApi.getCoverUrl(
              player.currentItem.track.albumId ?? player.currentItem.track.id,
              '512',
            )
          : null,
      };
    }
    return null;
  }, [player.activeRadioStation, player.currentItem]);

  const effectiveProfile: UpnpRendererProfile =
    profileOverride === 'auto'
      ? (selectedRenderer?.profile ?? 'devialet-phantom')
      : profileOverride;

  const isPreviewMode = !selectedRenderer;
  const activeDevice = selectedRenderer ?? PREVIEW_DEVICES[effectiveProfile];

  const isBusy = commandMutation.isPending || castMutation.isPending;

  return (
    <div className="space-y-6">
      <div className="sn-hairline-b pb-3.5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="sn-title-lg">UPnP-Fernbedienung</h1>
            <StatusBadge
              tone={renderers.length > 0 ? 'success' : 'neutral'}
              dot
            >
              {renderers.length > 0
                ? `${String(renderers.length)} Gerät${renderers.length === 1 ? '' : 'e'} erkannt`
                : 'Vorschau-Modus'}
            </StatusBadge>
          </div>
          <p className="sn-text-secondary text-xs mt-0.5">
            Findet UPnP/DLNA-Lautsprecher und -Receiver im Heimnetz und wählt
            einen passenden Geräte-Stil
          </p>
        </div>

        <Button
          variant="primary"
          disabled={discoverMutation.isPending}
          onClick={() => {
            discoverMutation.mutate();
          }}
        >
          <RefreshIcon
            className={`w-4 h-4 shrink-0 ${
              discoverMutation.isPending ? 'animate-spin' : ''
            }`}
          />
          <span>
            {discoverMutation.isPending ? 'Suche im LAN…' : 'Geräte suchen'}
          </span>
        </Button>
      </div>

      {/* Discovered Devices Strip (Individually Hardware-Themed) */}
      {renderers.length > 0 ? (
        <div
          role="group"
          aria-label="Gefundene UPnP-Geräte"
          className="flex flex-wrap items-center gap-2"
        >
          {renderers.map((device) => {
            const active = selectedRenderer?.id === device.id;
            const deviceTheme = getHardwareRemoteTheme(device.profile);
            return (
              <button
                key={device.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedRendererId(device.id);
                  setProfileOverride('auto');
                }}
                style={{
                  borderColor: active
                    ? deviceTheme.accent
                    : deviceTheme.borderColor,
                  background: active
                    ? deviceTheme.surfaceGradient
                    : deviceTheme.cardBg,
                  color: deviceTheme.textPrimary,
                  boxShadow: active ? deviceTheme.glowShadow : 'none',
                }}
                className="sn-card-lift inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-left transition cursor-pointer"
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ background: deviceTheme.accent }}
                />
                <span className="text-xs font-semibold">
                  {device.friendlyName}
                </span>
                <span
                  className="text-[10px]"
                  style={{ color: deviceTheme.accent }}
                >
                  {device.profileLabel}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <FormAlert
          tone="info"
          message="Noch kein aktives UPnP-Gerät im LAN gefunden — du siehst unten die interaktive Design-Vorschau. Klicke auf „Geräte suchen“, sobald dein Lautsprecher oder Receiver eingeschaltet ist."
        />
      )}

      {/* Design / Hardware Profile Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium sn-text-muted">
          Geräte-Stil:
          {selectedRenderer && profileOverride === 'auto'
            ? ` Automatisch erkannt (${selectedRenderer.profileLabel})`
            : ''}
        </span>
        <Tabs
          ariaLabel="Geräte-Stil wählen"
          activeId={profileOverride}
          onChange={(id) => {
            setProfileOverride(id as ProfileOverride);
          }}
          items={[
            { id: 'auto', label: 'Automatisch' },
            { id: 'devialet-phantom', label: 'Kugel' },
            { id: 'teufel-radio', label: 'Tischradio' },
            { id: 'yamaha-avr', label: 'Receiver' },
            { id: 'wiim-streamer', label: 'Streamer' },
            { id: 'denon-heos', label: 'Graphit' },
            { id: 'sonos-speaker', label: 'Stein' },
            { id: 'generic-hifi', label: 'Standard' },
          ]}
        />
      </div>

      {/* Hardware-Adaptive Remote Surface */}
      <TabPanelTransition activeKey={effectiveProfile}>
        {renderHardwareRemoteForProfile(effectiveProfile, {
          device: activeDevice,
          status: selectedRenderer ? (statusQuery.data ?? null) : null,
          isBusy,
          isPreviewMode,
          radioStations: radioStationsQuery.data?.items ?? [],
          activeSonoraMedia,
          onCommand: (cmd) => {
            if (cmd.command === 'volume') {
              if (selectedRenderer) {
                queryClient.setQueryData<UpnpRendererStatus>(
                  ['upnp', 'status', selectedRenderer.id],
                  (prev) => (prev ? { ...prev, volume: cmd.volume } : prev),
                );
              }
              volumeSender?.push(cmd.volume);
              return;
            }
            commandMutation.mutate(cmd);
          },
          onCastTrack: (trackId) => {
            castMutation.mutate(
              planTrackCast(
                trackId,
                playerQueueTrackIds,
                player.queue.currentIndex,
              ),
            );
          },
          onCastRadio: (radioStationId) => {
            castMutation.mutate({ kind: 'radio', radioStationId });
          },
        })}
      </TabPanelTransition>
    </div>
  );
}
