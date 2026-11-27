import crypto from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import type { FastifyBaseLogger } from 'fastify';
import {
  classifyUpnpRendererProfile,
  getUpnpRendererProfileLabel,
  NotFoundError,
  type UpnpCommandRequest,
  type UpnpRendererDevice,
  type UpnpRendererStatus,
  type UpnpRendererTransportState,
  ValidationError,
} from '@sonora/core';

const SSDP_MULTICAST_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const AV_TRANSPORT_SERVICE = 'urn:schemas-upnp-org:service:AVTransport:1';
const RENDERING_CONTROL_SERVICE =
  'urn:schemas-upnp-org:service:RenderingControl:1';
const DEFAULT_DISCOVERY_MS = 1_600;
const DEFAULT_HTTP_TIMEOUT_MS = 4_000;
const MAX_DEVICE_XML_BYTES = 256 * 1024;
const VIRTUAL_IFACE_PREFIXES = [
  'docker',
  'br-',
  'veth',
  'virbr',
  'tailscale',
  'wg',
  'tun',
  'tap',
  'lo',
  'podman',
  'cni',
];

interface InternalUpnpRenderer {
  device: UpnpRendererDevice;
  locationUrl: string;
  avTransportControlUrl: string | null;
  renderingControlUrl: string | null;
}

export interface UpnpCastMediaPayload {
  streamUrl: string;
  mimeType: string;
  contentFeatures: string;
  title: string;
  artist?: string | null | undefined;
  album?: string | null | undefined;
  artUrl?: string | null | undefined;
  isLiveRadio?: boolean | undefined;
  autoPlay?: boolean | undefined;
}

export interface UpnpControlPointOptions {
  logger?: FastifyBaseLogger | undefined;
  fetchImpl?: typeof fetch | undefined;
  discoveryTimeoutMs?: number | undefined;
  httpTimeoutMs?: number | undefined;
  /** Only for automated unit/integration tests running mock UPnP renderers on 127.0.0.1. */
  allowLoopback?: boolean | undefined;
}

export interface UpnpControlPoint {
  listRenderers(): {
    renderers: UpnpRendererDevice[];
    lastScanAt: string | null;
  };
  discoverRenderers(): Promise<{
    renderers: UpnpRendererDevice[];
    lastScanAt: string | null;
  }>;
  registerRendererByLocation(
    locationUrl: string,
    serverHeader?: string,
  ): Promise<UpnpRendererDevice | null>;
  getStatus(rendererId: string): Promise<UpnpRendererStatus>;
  castMedia(
    rendererId: string,
    payload: UpnpCastMediaPayload,
  ): Promise<UpnpRendererStatus>;
  castQueue(
    rendererId: string,
    items: UpnpCastMediaPayload[],
    autoPlay?: boolean,
  ): Promise<{
    status: UpnpRendererStatus;
    queuedCount: number;
    nextQueued: boolean;
  }>;
  sendCommand(
    rendererId: string,
    command: UpnpCommandRequest,
  ): Promise<UpnpRendererStatus>;
  close(): void;
}

/**
 * Strict LAN-only IPv4 guard for UPnP Control Point requests.
 * Prevents SSRF to public Internet hosts, hostnames, or cloud metadata (169.254.169.254).
 */
export function isPrivateLanIpv4(host: string, allowLoopback = false): boolean {
  if (net.isIP(host) !== 4) return false;
  const parts = host.split('.').map((p) => Number(p));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return false;
  }
  const [a, b] = parts;
  if (a === undefined || b === undefined) return false;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (allowLoopback && a === 127) return true;
  return false;
}

export function assertLanUpnpUrl(rawUrl: string, allowLoopback = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError('Ungültige UPnP-Geräte-URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('UPnP-URL muss HTTP oder HTTPS verwenden');
  }
  if (!isPrivateLanIpv4(parsed.hostname, allowLoopback)) {
    throw new ValidationError(
      'UPnP-Steuerung ist aus Sicherheitsgründen nur für private LAN-IPs erlaubt',
    );
  }
  return parsed;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTag(xml: string, tagName: string): string | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${escaped}>`,
    'i',
  ).exec(xml);
  if (!match?.[1]) return null;
  const cleaned = decodeXmlEntities(match[1].trim());
  return cleaned.length > 0 ? cleaned : null;
}

function parseHmsToSeconds(raw: string | null): number {
  if (!raw || raw === 'NOT_IMPLEMENTED') return 0;
  const parts = raw.split(':').map((p) => Number.parseFloat(p));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    const [h, m, s] = parts;
    return Math.max(0, Math.floor((h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0)));
  }
  return 0;
}

function formatSecondsToHms(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseTransportState(raw: string | null): UpnpRendererTransportState {
  switch (raw?.toUpperCase()) {
    case 'PLAYING':
      return 'PLAYING';
    case 'PAUSED_PLAYBACK':
      return 'PAUSED_PLAYBACK';
    case 'STOPPED':
      return 'STOPPED';
    case 'TRANSITIONING':
      return 'TRANSITIONING';
    case 'NO_MEDIA_PRESENT':
      return 'NO_MEDIA_PRESENT';
    default:
      return 'UNKNOWN';
  }
}

function listRealLanIpv4Addresses(): string[] {
  const result: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    const lower = name.toLowerCase();
    if (VIRTUAL_IFACE_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
      continue;
    }
    for (const entry of entries) {
      if (
        entry.family === 'IPv4' &&
        !entry.internal &&
        isPrivateLanIpv4(entry.address, false)
      ) {
        result.push(entry.address);
      }
    }
  }
  return result;
}

function buildDidlMetadataXml(payload: UpnpCastMediaPayload): string {
  const upnpClass = payload.isLiveRadio
    ? 'object.item.audioItem.audioBroadcast'
    : 'object.item.audioItem.musicTrack';
  const parts: string[] = [
    '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">',
    '<item id="sonora-cast" parentID="0" restricted="1">',
    `<dc:title>${escapeXml(payload.title)}</dc:title>`,
    `<upnp:class>${upnpClass}</upnp:class>`,
  ];
  if (payload.artist) {
    parts.push(`<upnp:artist>${escapeXml(payload.artist)}</upnp:artist>`);
  }
  if (payload.album) {
    parts.push(`<upnp:album>${escapeXml(payload.album)}</upnp:album>`);
  }
  if (payload.artUrl) {
    parts.push(
      `<upnp:albumArtURI>${escapeXml(payload.artUrl)}</upnp:albumArtURI>`,
    );
  }
  const protocolInfo = `http-get:*:${payload.mimeType}:${payload.contentFeatures}`;
  parts.push(
    `<res protocolInfo="${escapeXml(protocolInfo)}">${escapeXml(payload.streamUrl)}</res>`,
  );
  parts.push('</item>');
  parts.push('</DIDL-Lite>');
  return parts.join('');
}

function buildSoapEnvelope(
  serviceType: string,
  action: string,
  argsXml: string,
): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">',
    '  <s:Body>',
    `    <u:${action} xmlns:u="${escapeXml(serviceType)}">`,
    argsXml,
    `    </u:${action}>`,
    '  </s:Body>',
    '</s:Envelope>',
  ].join('\n');
}

function parseDeviceXml(
  xml: string,
  locationUrl: URL,
  serverHeader: string | undefined,
  allowLoopback: boolean,
): InternalUpnpRenderer | null {
  const urlBaseRaw = extractXmlTag(xml, 'URLBase');
  const baseUrl = urlBaseRaw
    ? (() => {
        try {
          return assertLanUpnpUrl(urlBaseRaw, allowLoopback);
        } catch {
          return locationUrl;
        }
      })()
    : locationUrl;

  let avTransportControlUrl: string | null = null;
  let renderingControlUrl: string | null = null;

  const serviceMatches = xml.matchAll(
    /<service\b[^>]*>([\s\S]*?)<\/service>/gi,
  );
  for (const match of serviceMatches) {
    const block = match[1] ?? '';
    const serviceType = extractXmlTag(block, 'serviceType') ?? '';
    const controlUrlRaw = extractXmlTag(block, 'controlURL');
    if (!controlUrlRaw) continue;
    try {
      const resolved = new URL(controlUrlRaw, baseUrl);
      assertLanUpnpUrl(resolved.toString(), allowLoopback);
      if (
        !avTransportControlUrl &&
        serviceType.toLowerCase().includes('avtransport:')
      ) {
        avTransportControlUrl = resolved.toString();
      } else if (
        !renderingControlUrl &&
        serviceType.toLowerCase().includes('renderingcontrol:')
      ) {
        renderingControlUrl = resolved.toString();
      }
    } catch {
      // Skip non-LAN or malformed control URLs
    }
  }

  if (!avTransportControlUrl && !renderingControlUrl) {
    return null;
  }

  const udn =
    extractXmlTag(xml, 'UDN') ??
    `uuid:sonora-discovered-${locationUrl.hostname}-${locationUrl.port || '80'}`;
  const friendlyName =
    extractXmlTag(xml, 'friendlyName') ??
    `UPnP Renderer (${locationUrl.hostname})`;
  const manufacturer = extractXmlTag(xml, 'manufacturer');
  const modelName = extractXmlTag(xml, 'modelName');
  const modelDescription = extractXmlTag(xml, 'modelDescription');
  const modelNumber = extractXmlTag(xml, 'modelNumber');

  let iconUrl: string | null = null;
  const iconMatch = /<icon\b[^>]*>([\s\S]*?)<\/icon>/i.exec(xml);
  if (iconMatch?.[1]) {
    const rawIcon = extractXmlTag(iconMatch[1], 'url');
    if (rawIcon) {
      try {
        const resolvedIcon = new URL(rawIcon, baseUrl);
        assertLanUpnpUrl(resolvedIcon.toString(), allowLoopback);
        iconUrl = resolvedIcon.toString();
      } catch {
        iconUrl = null;
      }
    }
  }

  const profile = classifyUpnpRendererProfile({
    manufacturer,
    modelName,
    modelDescription,
    modelNumber,
    friendlyName,
    serverHeader,
  });

  const id = crypto.createHash('sha256').update(udn).digest('hex').slice(0, 16);

  return {
    device: {
      id,
      udn,
      friendlyName,
      manufacturer,
      modelName,
      modelDescription,
      modelNumber,
      ipAddress: locationUrl.hostname,
      profile,
      profileLabel: getUpnpRendererProfileLabel(profile),
      supportsVolume: Boolean(renderingControlUrl),
      supportsMute: Boolean(renderingControlUrl),
      supportsSeek: Boolean(avTransportControlUrl),
      iconUrl,
      lastSeenAt: new Date().toISOString(),
    },
    locationUrl: locationUrl.toString(),
    avTransportControlUrl,
    renderingControlUrl,
  };
}

export function createUpnpControlPoint(
  options: UpnpControlPointOptions = {},
): UpnpControlPoint {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const discoveryTimeoutMs = options.discoveryTimeoutMs ?? DEFAULT_DISCOVERY_MS;
  const httpTimeoutMs = options.httpTimeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  const allowLoopback = options.allowLoopback ?? false;

  const renderers = new Map<string, InternalUpnpRenderer>();
  const activeSockets = new Set<dgram.Socket>();
  let lastScanAt: string | null = null;
  let activeScanPromise: Promise<void> | null = null;
  let closed = false;

  async function fetchTextCapped(
    url: string,
    init: RequestInit,
  ): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, httpTimeoutMs);
    try {
      const response = await fetchFn(url, {
        ...init,
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const text = await response.text();
      return text.slice(0, MAX_DEVICE_XML_BYTES);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function registerRendererByLocation(
    locationUrl: string,
    serverHeader?: string,
  ): Promise<UpnpRendererDevice | null> {
    if (closed) return null;
    const safeUrl = assertLanUpnpUrl(locationUrl, allowLoopback);
    const xml = await fetchTextCapped(safeUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'text/xml, application/xml' },
    });
    if (!xml) return null;
    const parsed = parseDeviceXml(xml, safeUrl, serverHeader, allowLoopback);
    if (!parsed) return null;
    renderers.set(parsed.device.id, parsed);
    return parsed.device;
  }

  async function sendSoapAction(
    controlUrl: string,
    serviceType: string,
    action: string,
    argsXml: string,
    timeoutOverrideMs?: number,
  ): Promise<string> {
    assertLanUpnpUrl(controlUrl, allowLoopback);
    const body = buildSoapEnvelope(serviceType, action, argsXml);
    const isSlowTransportAction =
      action === 'SetAVTransportURI' ||
      action === 'SetNextAVTransportURI' ||
      action === 'Play';
    const effectiveTimeoutMs =
      timeoutOverrideMs ??
      (isSlowTransportAction ? Math.max(httpTimeoutMs, 12_000) : httpTimeoutMs);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, effectiveTimeoutMs);
    try {
      const response = await fetchFn(controlUrl, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'text/xml; charset="utf-8"',
          SOAPACTION: `"${serviceType}#${action}"`,
        },
        body,
      });
      const text = await response.text();
      if (!response.ok) {
        const fault =
          extractXmlTag(text, 'errorDescription') ??
          extractXmlTag(text, 'faultstring') ??
          `HTTP ${String(response.status)}`;
        if (/transition not available/i.test(fault)) {
          throw new ValidationError(
            'Auf diesem Gerät ist aktuell kein Medium geladen — sende zuerst einen Titel oder Radiosender.',
          );
        }
        throw new ValidationError(
          `UPnP-Befehl ${action} fehlgeschlagen: ${fault}`,
        );
      }
      return text;
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      const reason =
        err instanceof Error && err.name === 'AbortError'
          ? 'Zeitüberschreitung'
          : 'nicht erreichbar';
      throw new ValidationError(
        `UPnP-Gerät ${reason} (${action}) — prüfe, ob Gerät und Server im selben LAN sind`,
        {
          cause: err,
        },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  function getRendererOrThrow(rendererId: string): InternalUpnpRenderer {
    const found = renderers.get(rendererId);
    if (!found) {
      throw new NotFoundError('UPnP-Renderer nicht gefunden');
    }
    return found;
  }

  async function runSsdpDiscovery(): Promise<void> {
    if (closed) return;
    const discoveredLocations = new Map<string, string | undefined>();
    const bindAddresses = listRealLanIpv4Addresses();
    const targets = bindAddresses.length > 0 ? bindAddresses : ['0.0.0.0'];

    await Promise.all(
      targets.map(
        (bindAddr) =>
          new Promise<void>((resolve) => {
            const socket = dgram.createSocket({
              type: 'udp4',
              reuseAddr: true,
            });
            activeSockets.add(socket);
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              activeSockets.delete(socket);
              try {
                socket.close();
              } catch {
                // ignore
              }
              resolve();
            };

            socket.on('error', () => {
              finish();
            });

            socket.on('message', (msg) => {
              const text = msg.toString('utf8');
              const locMatch = /^LOCATION:\s*(.+)$/im.exec(text);
              const srvMatch = /^SERVER:\s*(.+)$/im.exec(text);
              const rawLoc = locMatch?.[1]?.trim();
              if (!rawLoc) return;
              try {
                const valid = assertLanUpnpUrl(rawLoc, allowLoopback);
                discoveredLocations.set(
                  valid.toString(),
                  srvMatch?.[1]?.trim(),
                );
              } catch {
                // Ignore non-LAN SSDP advertisements
              }
            });

            socket.bind(0, bindAddr, () => {
              const searchTargets = [
                'urn:schemas-upnp-org:device:MediaRenderer:1',
                AV_TRANSPORT_SERVICE,
              ];
              for (const st of searchTargets) {
                const packet = Buffer.from(
                  [
                    'M-SEARCH * HTTP/1.1',
                    `HOST: ${SSDP_MULTICAST_ADDR}:${String(SSDP_PORT)}`,
                    'MAN: "ssdp:discover"',
                    'MX: 1',
                    `ST: ${st}`,
                    '',
                    '',
                  ].join('\r\n'),
                  'utf8',
                );
                socket.send(packet, SSDP_PORT, SSDP_MULTICAST_ADDR, () => {
                  // Ignore transient send errors on unroutable interfaces
                });
              }
              const timer = setTimeout(finish, discoveryTimeoutMs);
              timer.unref();
            });
          }),
      ),
    );

    await Promise.allSettled(
      Array.from(discoveredLocations.entries()).map(([loc, srv]) =>
        registerRendererByLocation(loc, srv),
      ),
    );
    lastScanAt = new Date().toISOString();
  }

  async function getStatus(rendererId: string): Promise<UpnpRendererStatus> {
    const renderer = getRendererOrThrow(rendererId);
    const [transportXml, positionXml, volumeXml, muteXml] = await Promise.all([
      renderer.avTransportControlUrl
        ? sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'GetTransportInfo',
            '<InstanceID>0</InstanceID>',
          ).catch(() => null)
        : Promise.resolve(null),
      renderer.avTransportControlUrl
        ? sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'GetPositionInfo',
            '<InstanceID>0</InstanceID>',
          ).catch(() => null)
        : Promise.resolve(null),
      renderer.renderingControlUrl
        ? sendSoapAction(
            renderer.renderingControlUrl,
            RENDERING_CONTROL_SERVICE,
            'GetVolume',
            '<InstanceID>0</InstanceID><Channel>Master</Channel>',
          ).catch(() => null)
        : Promise.resolve(null),
      renderer.renderingControlUrl
        ? sendSoapAction(
            renderer.renderingControlUrl,
            RENDERING_CONTROL_SERVICE,
            'GetMute',
            '<InstanceID>0</InstanceID><Channel>Master</Channel>',
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const transportState = parseTransportState(
      transportXml
        ? extractXmlTag(transportXml, 'CurrentTransportState')
        : null,
    );
    const positionSec = parseHmsToSeconds(
      positionXml ? extractXmlTag(positionXml, 'RelTime') : null,
    );
    const durationSec = parseHmsToSeconds(
      positionXml ? extractXmlTag(positionXml, 'TrackDuration') : null,
    );
    const currentUri = positionXml
      ? extractXmlTag(positionXml, 'TrackURI')
      : null;

    const rawMeta = positionXml
      ? extractXmlTag(positionXml, 'TrackMetaData')
      : null;
    const currentTitle = rawMeta ? extractXmlTag(rawMeta, 'title') : null;
    const currentArtist = rawMeta ? extractXmlTag(rawMeta, 'artist') : null;
    const currentAlbum = rawMeta ? extractXmlTag(rawMeta, 'album') : null;
    const currentArtUrl = rawMeta
      ? extractXmlTag(rawMeta, 'albumArtURI')
      : null;

    const rawVol = volumeXml ? extractXmlTag(volumeXml, 'CurrentVolume') : null;
    const parsedVol =
      rawVol !== null ? Number.parseInt(rawVol, 10) : Number.NaN;
    const volume = Number.isFinite(parsedVol)
      ? Math.max(0, Math.min(100, parsedVol))
      : null;

    const rawMute = muteXml ? extractXmlTag(muteXml, 'CurrentMute') : null;
    const muted =
      rawMute === null
        ? null
        : rawMute === '1' || rawMute.toLowerCase() === 'true';

    return {
      rendererId: renderer.device.id,
      transportState,
      volume,
      muted,
      positionSec,
      durationSec,
      currentTitle,
      currentArtist,
      currentAlbum,
      currentArtUrl,
      currentUri,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    listRenderers() {
      return {
        renderers: Array.from(renderers.values())
          .map((r) => r.device)
          .sort((a, b) => a.friendlyName.localeCompare(b.friendlyName)),
        lastScanAt,
      };
    },

    async discoverRenderers() {
      if (!activeScanPromise) {
        activeScanPromise = runSsdpDiscovery().finally(() => {
          activeScanPromise = null;
        });
      }
      await activeScanPromise;
      return this.listRenderers();
    },

    registerRendererByLocation,

    getStatus,

    async castMedia(rendererId, payload) {
      const renderer = getRendererOrThrow(rendererId);
      if (!renderer.avTransportControlUrl) {
        throw new ValidationError(
          'Dieses UPnP-Gerät unterstützt keinen AVTransport-Dienst',
        );
      }

      const didlXml = buildDidlMetadataXml(payload);
      await sendSoapAction(
        renderer.avTransportControlUrl,
        AV_TRANSPORT_SERVICE,
        'SetAVTransportURI',
        [
          '<InstanceID>0</InstanceID>',
          `<CurrentURI>${escapeXml(payload.streamUrl)}</CurrentURI>`,
          `<CurrentURIMetaData>${escapeXml(didlXml)}</CurrentURIMetaData>`,
        ].join(''),
      );

      if (payload.autoPlay !== false) {
        await sendSoapAction(
          renderer.avTransportControlUrl,
          AV_TRANSPORT_SERVICE,
          'Play',
          '<InstanceID>0</InstanceID><Speed>1</Speed>',
        );
      }

      return getStatus(rendererId);
    },

    async castQueue(rendererId, items, autoPlay = true) {
      const renderer = getRendererOrThrow(rendererId);
      if (!renderer.avTransportControlUrl) {
        throw new ValidationError(
          'Dieses UPnP-Gerät unterstützt keinen AVTransport-Dienst',
        );
      }
      const first = items[0];
      if (!first) {
        throw new ValidationError('Mindestens ein Titel ist erforderlich');
      }

      const firstDidl = buildDidlMetadataXml(first);
      await sendSoapAction(
        renderer.avTransportControlUrl,
        AV_TRANSPORT_SERVICE,
        'SetAVTransportURI',
        [
          '<InstanceID>0</InstanceID>',
          `<CurrentURI>${escapeXml(first.streamUrl)}</CurrentURI>`,
          `<CurrentURIMetaData>${escapeXml(firstDidl)}</CurrentURIMetaData>`,
        ].join(''),
      );

      let nextQueued = false;
      const second = items[1];
      if (second) {
        try {
          const nextDidl = buildDidlMetadataXml(second);
          await sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'SetNextAVTransportURI',
            [
              '<InstanceID>0</InstanceID>',
              `<NextURI>${escapeXml(second.streamUrl)}</NextURI>`,
              `<NextURIMetaData>${escapeXml(nextDidl)}</NextURIMetaData>`,
            ].join(''),
          );
          nextQueued = true;
        } catch {
          // Some UPnP renderers do not implement SetNextAVTransportURI — continue cleanly
          nextQueued = false;
        }
      }

      if (autoPlay) {
        await sendSoapAction(
          renderer.avTransportControlUrl,
          AV_TRANSPORT_SERVICE,
          'Play',
          '<InstanceID>0</InstanceID><Speed>1</Speed>',
        );
      }

      const status = await getStatus(rendererId);
      return {
        status,
        queuedCount: items.length,
        nextQueued,
      };
    },

    async sendCommand(rendererId, cmd) {
      const renderer = getRendererOrThrow(rendererId);

      switch (cmd.command) {
        case 'play': {
          if (!renderer.avTransportControlUrl) {
            throw new ValidationError('Gerät unterstützt kein Play');
          }
          await sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'Play',
            '<InstanceID>0</InstanceID><Speed>1</Speed>',
          );
          break;
        }
        case 'pause': {
          if (!renderer.avTransportControlUrl) {
            throw new ValidationError('Gerät unterstützt kein Pause');
          }
          await sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'Pause',
            '<InstanceID>0</InstanceID>',
          );
          break;
        }
        case 'stop': {
          if (!renderer.avTransportControlUrl) {
            throw new ValidationError('Gerät unterstützt kein Stop');
          }
          await sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'Stop',
            '<InstanceID>0</InstanceID>',
          );
          break;
        }
        case 'next': {
          if (!renderer.avTransportControlUrl) {
            throw new ValidationError('Gerät unterstützt kein Next');
          }
          await sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'Next',
            '<InstanceID>0</InstanceID>',
          );
          break;
        }
        case 'previous': {
          if (!renderer.avTransportControlUrl) {
            throw new ValidationError('Gerät unterstützt kein Previous');
          }
          await sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'Previous',
            '<InstanceID>0</InstanceID>',
          );
          break;
        }
        case 'seek': {
          if (!renderer.avTransportControlUrl) {
            throw new ValidationError('Gerät unterstützt kein Spulen');
          }
          await sendSoapAction(
            renderer.avTransportControlUrl,
            AV_TRANSPORT_SERVICE,
            'Seek',
            `<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>${formatSecondsToHms(cmd.positionSec)}</Target>`,
          );
          break;
        }
        case 'volume': {
          if (!renderer.renderingControlUrl) {
            throw new ValidationError(
              'Gerät unterstützt keine Lautstärkeregelung',
            );
          }
          await sendSoapAction(
            renderer.renderingControlUrl,
            RENDERING_CONTROL_SERVICE,
            'SetVolume',
            `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredVolume>${String(cmd.volume)}</DesiredVolume>`,
          );
          break;
        }
        case 'mute': {
          if (!renderer.renderingControlUrl) {
            throw new ValidationError('Gerät unterstützt keine Stummschaltung');
          }
          await sendSoapAction(
            renderer.renderingControlUrl,
            RENDERING_CONTROL_SERVICE,
            'SetMute',
            `<InstanceID>0</InstanceID><Channel>Master</Channel><DesiredMute>${cmd.muted ? '1' : '0'}</DesiredMute>`,
          );
          break;
        }
      }

      return getStatus(rendererId);
    },

    close(): void {
      closed = true;
      for (const socket of activeSockets) {
        try {
          socket.close();
        } catch {
          // ignore
        }
      }
      activeSockets.clear();
    },
  };
}
