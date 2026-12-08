import {
  type UpnpCommandRequest,
  type UpnpRendererDevice,
  type UpnpRendererProfile,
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
import { DenonHeosRemote } from './DenonHeosRemote.js';
import { DevialetPhantomRemote } from './DevialetPhantomRemote.js';
import { GenericHiFiRemote } from './GenericHiFiRemote.js';
import { getHardwareRemoteTheme } from './remoteThemes.js';
import { SonosSpeakerRemote } from './SonosSpeakerRemote.js';
import { TeufelRadioRemote } from './TeufelRadioRemote.js';
import type { ActiveSonoraMediaSummary, HardwareRemoteProps } from './types.js';
import { WiimStreamerRemote } from './WiimStreamerRemote.js';
import { YamahaReceiverRemote } from './YamahaReceiverRemote.js';

type ProfileOverride = 'auto' | UpnpRendererProfile;

const PREVIEW_DEVICES: Record<UpnpRendererProfile, UpnpRendererDevice> = {
  'devialet-phantom': {
    id: 'preview-phantom',
    udn: 'uuid:preview-devialet-phantom-ii',
    friendlyName: 'Devialet Phantom II (Vorschau)',
    manufacturer: 'Devialet',
    modelName: 'Phantom II 98 dB',
    modelDescription: 'Devialet DOS 2',
    modelNumber: 'II-98',
    ipAddress: '192.168.178.42',
    profile: 'devialet-phantom',
    profileLabel: 'Devialet Phantom',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },
  'teufel-radio': {
    id: 'preview-teufel',
    udn: 'uuid:preview-teufel-radio',
    friendlyName: 'Teufel Radio 3sixty (Vorschau)',
    manufacturer: 'Lautsprecher Teufel',
    modelName: 'Radio 3sixty',
    modelDescription: 'Teufel Streaming Radio',
    modelNumber: '3sixty',
    ipAddress: '192.168.178.43',
    profile: 'teufel-radio',
    profileLabel: 'Teufel Radio',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: false,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },
  'yamaha-avr': {
    id: 'preview-yamaha',
    udn: 'uuid:preview-yamaha-avr',
    friendlyName: 'Yamaha RX-V6A (Vorschau)',
    manufacturer: 'Yamaha Corporation',
    modelName: 'RX-V6A MusicCast',
    modelDescription: 'AV Receiver',
    modelNumber: 'RX-V6A',
    ipAddress: '192.168.178.44',
    profile: 'yamaha-avr',
    profileLabel: 'Yamaha Receiver',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },
  'wiim-streamer': {
    id: 'preview-wiim',
    udn: 'uuid:preview-wiim-ultra',
    friendlyName: 'WiiM Ultra (Vorschau)',
    manufacturer: 'Linkplay Technology',
    modelName: 'WiiM Ultra',
    modelDescription: 'Hi-Res Network Streamer',
    modelNumber: 'ASR004',
    ipAddress: '192.168.178.46',
    profile: 'wiim-streamer',
    profileLabel: 'WiiM Streamer',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },
  'denon-heos': {
    id: 'preview-denon',
    udn: 'uuid:preview-denon-heos',
    friendlyName: 'Denon AVR-X3800H (Vorschau)',
    manufacturer: 'Denon',
    modelName: 'AVR-X3800H HEOS',
    modelDescription: 'AV Surround Receiver',
    modelNumber: 'AVR-X3800H',
    ipAddress: '192.168.178.47',
    profile: 'denon-heos',
    profileLabel: 'Denon / Marantz HEOS',
    supportsVolume: true,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: new Date(0).toISOString(),
  },
  'sonos-speaker': {
    id: 'preview-sonos',
    udn: 'uuid:preview-sonos-era',
    friendlyName: 'Sonos Era 300 (Vorschau)',
    manufacturer: 'Sonos, Inc.',
    modelName: 'Sonos Era 300',
    modelDescription: 'Spatial Audio Speaker',
    modelNumber: 'S38',
    ipAddress: '192.168.178.48',
    profile: 'sonos-speaker',
    profileLabel: 'Sonos',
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
      return <DevialetPhantomRemote {...props} />;
    case 'teufel-radio':
      return <TeufelRadioRemote {...props} />;
    case 'yamaha-avr':
      return <YamahaReceiverRemote {...props} />;
    case 'wiim-streamer':
      return <WiimStreamerRemote {...props} />;
    case 'denon-heos':
      return <DenonHeosRemote {...props} />;
    case 'sonos-speaker':
      return <SonosSpeakerRemote {...props} />;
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

  const castMutation = useMutation({
    mutationFn: (payload: { trackId?: string; radioStationId?: string }) => {
      if (!selectedRenderer) {
        throw new ValidationError('Kein Gerät ausgewählt');
      }
      return sonoraApi.castToUpnpRenderer(selectedRenderer.id, {
        ...payload,
        autoPlay: true,
      });
    },
    onSuccess: (nextStatus) => {
      if (selectedRenderer) {
        queryClient.setQueryData(
          ['upnp', 'status', selectedRenderer.id],
          nextStatus,
        );
      }
      pushToast(
        `Wiedergabe an „${selectedRenderer?.friendlyName ?? 'Gerät'}“ gesendet`,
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
            Erkennt Devialet Phantom, Teufel Radio, Yamaha Receiver, WiiM, Denon
            HEOS &amp; Sonos im LAN und passt die Oberfläche automatisch an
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
          message="Noch kein aktives UPnP-Gerät im LAN gefunden — du siehst unten die interaktive Design-Vorschau. Klicke auf „Geräte suchen“, sobald dein Phantom, Teufel, Yamaha, WiiM, Denon oder Sonos eingeschaltet ist."
        />
      )}

      {/* Design / Hardware Profile Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium sn-text-muted">
          Geräte-Design:
          {selectedRenderer && profileOverride === 'auto'
            ? ` Automatisch erkannt (${selectedRenderer.profileLabel})`
            : ''}
        </span>
        <Tabs
          ariaLabel="Geräte-Design wählen"
          activeId={profileOverride}
          onChange={(id) => {
            setProfileOverride(id as ProfileOverride);
          }}
          items={[
            { id: 'auto', label: 'Automatisch' },
            { id: 'devialet-phantom', label: 'Devialet Phantom' },
            { id: 'teufel-radio', label: 'Teufel Radio' },
            { id: 'yamaha-avr', label: 'Yamaha Receiver' },
            { id: 'wiim-streamer', label: 'WiiM Streamer' },
            { id: 'denon-heos', label: 'Denon HEOS' },
            { id: 'sonos-speaker', label: 'Sonos' },
            { id: 'generic-hifi', label: 'Studio Deck' },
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
            commandMutation.mutate(cmd);
          },
          onCastTrack: (trackId) => {
            castMutation.mutate({ trackId });
          },
          onCastRadio: (radioStationId) => {
            castMutation.mutate({ radioStationId });
          },
        })}
      </TabPanelTransition>
    </div>
  );
}
