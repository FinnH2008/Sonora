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

const MAX_RENDERERS = 64;

interface InternalUpnpRenderer {
  device: UpnpRendererDevice;
  locationUrl: string;
  avTransportControlUrl: string | null;
  avTransportServiceType: string;
  renderingControlUrl: string | null;
  renderingControlServiceType: string;
}

export interface UpnpCastMediaPayload {
  streamUrl: string;
  mimeType: string;
  contentFeatures: string;
  title: string;
  artist?: string | null | undefined;
  album?: string | null | undefined;
  artUrl?: string | null | undefined;
  durationSec?: number | null | undefined;
  sizeBytes?: number | null | undefined;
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
  if (parsed.username || parsed.password) {
    throw new ValidationError(
      'UPnP-URL darf keine eingebetteten Zugangsdaten enthalten',
    );
  }
  if (!isPrivateLanIpv4(parsed.hostname, allowLoopback)) {
    throw new ValidationError(
      'UPnP-Steuerung ist aus Sicherheitsgründen nur für private LAN-IPs erlaubt',
    );
  }
  return parsed;
}

function stripXmlControlChars(value: string): string {
  return Array.from(value)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20;
    })
    .join('');
}

function escapeXml(value: string): string {
  return stripXmlControlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeXmlElementText(value: string): string {
  return stripXmlControlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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

export function pickBestLanIpv4(): string | null {
  return listRealLanIpv4Addresses()[0] ?? null;
}

/**
 * Performs a zero-packet Linux kernel FIB routing lookup (`udp4.connect`) to
 * determine the exact local LAN IPv4 address used to reach `targetIp`.
 */
export async function resolveOutboundLanIpv4(
  targetIp: string,
): Promise<string | null> {
  if (!net.isIPv4(targetIp) || targetIp === '127.0.0.1') {
    return null;
  }
  return new Promise<string | null>((resolve) => {
    const sock = dgram.createSocket('udp4');
    let settled = false;
    const finish = (addr: string | null) => {
      if (settled) return;
      settled = true;
      try {
        sock.close();
      } catch {
        // Ignore close error
      }
      resolve(addr);
    };
    sock.once('error', () => finish(null));
    try {
      sock.connect(SSDP_PORT, targetIp, () => {
        try {
          const local = sock.address();
          if (
            typeof local === 'object' &&
            local.address &&
            isPrivateLanIpv4(local.address, false)
          ) {
            finish(local.address);
          } else {
            finish(null);
          }
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

function buildDidlMetadataXml(payload: UpnpCastMediaPayload): string {
  const upnpClass = payload.isLiveRadio
    ? 'object.item.audioItem.audioBroadcast'
    : 'object.item.audioItem.musicTrack';
  const parts: string[] = [
    '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:dlna="urn:schemas-dlna-org:metadata-1-0/">',
    '<item id="sonora-cast" parentID="0" restricted="1">',
    `<dc:title>${escapeXmlElementText(payload.title)}</dc:title>`,
    `<upnp:class>${upnpClass}</upnp:class>`,
  ];
  if (payload.artist) {
    parts.push(
      `<upnp:artist>${escapeXmlElementText(payload.artist)}</upnp:artist>`,
    );
  }
  if (payload.album) {
    parts.push(
      `<upnp:album>${escapeXmlElementText(payload.album)}</upnp:album>`,
    );
  }
  if (payload.artUrl) {
    parts.push(
      `<upnp:albumArtURI>${escapeXmlElementText(payload.artUrl)}</upnp:albumArtURI>`,
    );
  }
  const protocolInfo = `http-get:*:${payload.mimeType}:${payload.contentFeatures}`;
  const resAttrs = [`protocolInfo="${escapeXml(protocolInfo)}"`];
  if (
    !payload.isLiveRadio &&
    typeof payload.durationSec === 'number' &&
    payload.durationSec > 0
  ) {
    resAttrs.push(`duration="${formatSecondsToHms(payload.durationSec)}"`);
  }
  if (
    !payload.isLiveRadio &&
    typeof payload.sizeBytes === 'number' &&
    payload.sizeBytes > 0
  ) {
    resAttrs.push(`size="${String(Math.floor(payload.sizeBytes))}"`);
  }
  parts.push(
    `<res ${resAttrs.join(' ')}>${escapeXmlElementText(payload.streamUrl)}</res>`,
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
          const parsedBase = assertLanUpnpUrl(urlBaseRaw, allowLoopback);
          return parsedBase.hostname === locationUrl.hostname
            ? parsedBase
            : locationUrl;
        } catch {
          return locationUrl;
        }
      })()
    : locationUrl;

  let avTransportControlUrl: string | null = null;
  let avTransportServiceType = AV_TRANSPORT_SERVICE;
  let renderingControlUrl: string | null = null;
  let renderingControlServiceType = RENDERING_CONTROL_SERVICE;

  const serviceMatches = xml.matchAll(
    /<(?:[a-zA-Z0-9_-]+:)?service\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?service>/gi,
  );
  for (const match of serviceMatches) {
    const block = match[1] ?? '';
    const serviceType = extractXmlTag(block, 'serviceType') ?? '';
    const controlUrlRaw = extractXmlTag(block, 'controlURL');
    if (!controlUrlRaw) continue;
    try {
      const resolved = new URL(controlUrlRaw, baseUrl);
      assertLanUpnpUrl(resolved.toString(), allowLoopback);
      if (resolved.hostname !== locationUrl.hostname) {
        continue;
      }
      if (
        !avTransportControlUrl &&
        serviceType.toLowerCase().includes('avtransport:')
      ) {
        avTransportControlUrl = resolved.toString();
        avTransportServiceType = serviceType.trim() || AV_TRANSPORT_SERVICE;
      } else if (
        !renderingControlUrl &&
        serviceType.toLowerCase().includes('renderingcontrol:')
      ) {
        renderingControlUrl = resolved.toString();
        renderingControlServiceType =
          serviceType.trim() || RENDERING_CONTROL_SERVICE;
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
  const iconMatch =
    /<(?:[a-zA-Z0-9_-]+:)?icon\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?icon>/i.exec(
      xml,
    );
  if (iconMatch?.[1]) {
    const rawIcon = extractXmlTag(iconMatch[1], 'url');
    if (rawIcon) {
      try {
        const resolvedIcon = new URL(rawIcon, baseUrl);
        assertLanUpnpUrl(resolvedIcon.toString(), allowLoopback);
        if (resolvedIcon.hostname === locationUrl.hostname) {
          iconUrl = resolvedIcon.toString();
        }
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
    avTransportServiceType,
    renderingControlUrl,
    renderingControlServiceType,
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

  async function readTextCapped(
    response: Response,
    maxBytes: number,
  ): Promise<string | null> {
    const declaredLen = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    if (!response.body) {
      const text = await response.text();
      return Buffer.byteLength(text, 'utf8') <= maxBytes ? text : null;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return null;
          }
          chunks.push(value);
        }
      }
    } catch {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  }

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
      return await readTextCapped(response, MAX_DEVICE_XML_BYTES);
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
    if (!renderers.has(parsed.device.id) && renderers.size >= MAX_RENDERERS) {
      const oldestKey = renderers.keys().next().value;
      if (oldestKey) {
        renderers.delete(oldestKey);
      }
    }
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
          Connection: 'close',
        },
        body,
      });
      const text = (await readTextCapped(response, MAX_DEVICE_XML_BYTES)) ?? '';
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

            let burstTimer: ReturnType<typeof setTimeout> | null = null;
            socket.bind(0, bindAddr, () => {
              try {
                socket.setMulticastTTL(4);
              } catch {
                // Ignore if platform socket lacks multicast TTL option
              }
              if (bindAddr !== '0.0.0.0' && bindAddr !== '127.0.0.1') {
                try {
                  socket.setMulticastInterface(bindAddr);
                } catch {
                  // Ignore if interface does not support multicast bind
                }
              }

              const searchTargets = [
                'urn:schemas-upnp-org:device:MediaRenderer:1',
                'urn:schemas-upnp-org:device:MediaRenderer:2',
                AV_TRANSPORT_SERVICE,
                'urn:schemas-upnp-org:service:AVTransport:2',
                'ssdp:all',
              ];
              const sendBurst = (): void => {
                if (done) return;
                for (const st of searchTargets) {
                  const packet = Buffer.from(
                    [
                      'M-SEARCH * HTTP/1.1',
                      `HOST: ${SSDP_MULTICAST_ADDR}:${String(SSDP_PORT)}`,
                      'MAN: "ssdp:discover"',
                      'MX: 2',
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
              };

              sendBurst();
              burstTimer = setTimeout(
                sendBurst,
                Math.min(260, Math.floor(discoveryTimeoutMs / 2)),
              );
              burstTimer.unref();

              const timer = setTimeout(() => {
                if (burstTimer) {
                  clearTimeout(burstTimer);
                  burstTimer = null;
                }
                finish();
              }, discoveryTimeoutMs);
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
            renderer.avTransportServiceType,
            'GetTransportInfo',
            '<InstanceID>0</InstanceID>',
          ).catch(() => null)
        : Promise.resolve(null),
      renderer.avTransportControlUrl
        ? sendSoapAction(
            renderer.avTransportControlUrl,
            renderer.avTransportServiceType,
            'GetPositionInfo',
            '<InstanceID>0</InstanceID>',
          ).catch(() => null)
        : Promise.resolve(null),
      renderer.renderingControlUrl
        ? sendSoapAction(
            renderer.renderingControlUrl,
            renderer.renderingControlServiceType,
            'GetVolume',
            '<InstanceID>0</InstanceID><Channel>Master</Channel>',
          ).catch(() => null)
        : Promise.resolve(null),
      renderer.renderingControlUrl
        ? sendSoapAction(
            renderer.renderingControlUrl,
            renderer.renderingControlServiceType,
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

  async function setTransportUriResilient(
    renderer: InternalUpnpRenderer,
    payload: UpnpCastMediaPayload,
  ): Promise<void> {
    if (!renderer.avTransportControlUrl) {
      throw new ValidationError(
        'Dieses UPnP-Gerät unterstützt keinen AVTransport-Dienst',
      );
    }
    // Yamaha MusicCast & Frontier Silicon (Teufel) often reject SetAVTransportURI while PLAYING unless stopped first
    await sendSoapAction(
      renderer.avTransportControlUrl,
      renderer.avTransportServiceType,
      'Stop',
      '<InstanceID>0</InstanceID>',
      3_000,
    ).catch(() => undefined);

    const didlXml = buildDidlMetadataXml(payload);
    try {
      await sendSoapAction(
        renderer.avTransportControlUrl,
        renderer.avTransportServiceType,
        'SetAVTransportURI',
        [
          '<InstanceID>0</InstanceID>',
          `<CurrentURI>${escapeXml(payload.streamUrl)}</CurrentURI>`,
          `<CurrentURIMetaData>${escapeXmlElementText(didlXml)}</CurrentURIMetaData>`,
        ].join(''),
      );
    } catch {
      // Fallback for strict UPnP stacks that reject DIDL-Lite metadata (714/402/501)
      await sendSoapAction(
        renderer.avTransportControlUrl,
        renderer.avTransportServiceType,
        'SetAVTransportURI',
        [
          '<InstanceID>0</InstanceID>',
          `<CurrentURI>${escapeXml(payload.streamUrl)}</CurrentURI>`,
          '<CurrentURIMetaData></CurrentURIMetaData>',
        ].join(''),
      );
    }
  }

  async function playTransportResilient(
    renderer: InternalUpnpRenderer,
  ): Promise<void> {
    if (!renderer.avTransportControlUrl) {
      throw new ValidationError('Gerät unterstützt kein Play');
    }
    const retryDelaysMs = [0, 260, 480, 750];
    let lastErr: unknown;
    for (const delayMs of retryDelaysMs) {
      if (delayMs > 0) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, delayMs);
          t.unref();
        });
      }
      try {
        await sendSoapAction(
          renderer.avTransportControlUrl,
          renderer.avTransportServiceType,
          'Play',
          '<InstanceID>0</InstanceID><Speed>1</Speed>',
        );
        return;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          !msg.includes('701') &&
          !msg.includes('705') &&
          !msg.includes('kein Medium geladen') &&
          !/transition not available/i.test(msg)
        ) {
          throw err;
        }
      }
    }
    throw lastErr;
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

      await setTransportUriResilient(renderer, payload);

      if (payload.autoPlay !== false) {
        await playTransportResilient(renderer);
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

      await setTransportUriResilient(renderer, first);

      let nextQueued = false;
      const second = items[1];
      if (second) {
        try {
          const nextDidl = buildDidlMetadataXml(second);
          await sendSoapAction(
            renderer.avTransportControlUrl,
            renderer.avTransportServiceType,
            'SetNextAVTransportURI',
            [
              '<InstanceID>0</InstanceID>',
              `<NextURI>${escapeXml(second.streamUrl)}</NextURI>`,
              `<NextURIMetaData>${escapeXmlElementText(nextDidl)}</NextURIMetaData>`,
            ].join(''),
          );
          nextQueued = true;
        } catch {
          // Some UPnP renderers do not implement SetNextAVTransportURI — continue cleanly
          nextQueued = false;
        }
      }

      if (autoPlay) {
        await playTransportResilient(renderer);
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
          await playTransportResilient(renderer);
          break;
        }
        case 'pause': {
          if (!renderer.avTransportControlUrl) {
            throw new ValidationError('Gerät unterstützt kein Pause');
          }
          await sendSoapAction(
            renderer.avTransportControlUrl,
            renderer.avTransportServiceType,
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
            renderer.avTransportServiceType,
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
            renderer.avTransportServiceType,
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
            renderer.avTransportServiceType,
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
            renderer.avTransportServiceType,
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
            renderer.renderingControlServiceType,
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
            renderer.renderingControlServiceType,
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
