import type {
  InternetRadioStation,
  UpnpCommandRequest,
  UpnpRendererDevice,
  UpnpRendererStatus,
} from '@sonora/core';

export interface ActiveSonoraMediaSummary {
  kind: 'track' | 'radio';
  id: string;
  title: string;
  subtitle: string;
  coverUrl: string | null;
}

export interface HardwareRemoteProps {
  device: UpnpRendererDevice;
  status: UpnpRendererStatus | null;
  isBusy: boolean;
  isPreviewMode: boolean;
  radioStations: readonly InternetRadioStation[];
  activeSonoraMedia: ActiveSonoraMediaSummary | null;
  onCommand: (cmd: UpnpCommandRequest) => void;
  onCastTrack: (trackId: string) => void;
  onCastRadio: (stationId: string) => void;
}

export function formatRemoteTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m)}:${String(s).padStart(2, '0')}`;
}
