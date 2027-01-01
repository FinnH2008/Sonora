/** Ein nachgebautes Cast-Gerät auf 127.0.0.1 prüft Protokoll und Steuerung. */
import { createPrivateKey, X509Certificate } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import tls from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createHomeAuthority,
  createServerCertificate,
} from '../certificate.js';
import {
  createChromecastControlPoint,
  parseCastAddress,
} from '../chromecast/control-point.js';
import { createCastMediaLinks } from '../chromecast/media-links.js';
import { buildCastQuery, parseCastAnswer } from '../chromecast/mdns.js';
import {
  CAST_NS,
  createFrameReader,
  encodeCastFrame,
} from '../chromecast/protocol.js';

interface FakeDevice {
  port: number;
  loads: { contentId: string; currentTime: number }[];
  volume: number;
  /** Tut so, als wäre der Titel zu Ende. */
  finish(): void;
  close(): void;
}

async function startFakeDevice(): Promise<FakeDevice> {
  const now = new Date();
  const authority = createHomeAuthority('Test', now);
  const cert = createServerCertificate({
    commonName: 'Fake Cast',
    hosts: ['127.0.0.1'],
    authority: {
      name: 'Test',
      key: createPrivateKey(authority.privateKeyPem),
      publicKey: new X509Certificate(authority.certificatePem).publicKey,
    },
    now,
    validDays: 2,
  });

  let isRunning = false;
  let mediaSessionId = 0;
  let playerState = 'IDLE';
  let active: tls.TLSSocket | null = null;
  const sockets = new Set<tls.TLSSocket>();

  const reply = (
    namespace: string,
    sourceId: string,
    payload: Record<string, unknown>,
  ): void => {
    active?.write(
      encodeCastFrame({
        sourceId,
        destinationId: 'sender-0',
        namespace,
        payload: JSON.stringify(payload),
      }),
    );
  };

  const receiverStatus = () => ({
    volume: { level: device.volume, muted: false },
    applications: isRunning
      ? [{ appId: 'CC1AD845', transportId: 'web-1', sessionId: 's-1' }]
      : [],
  });
  const mediaStatus = (extra: Record<string, unknown> = {}) => [
    {
      mediaSessionId,
      playerState,
      currentTime: 7,
      media: { duration: 100 },
      ...extra,
    },
  ];

  const server = tls.createServer(
    { key: cert.privateKeyPem, cert: cert.certificatePem },
    (socket) => {
      active = socket;
      sockets.add(socket);
      const read = createFrameReader();
      socket.on('data', (chunk: Buffer) => {
        for (const message of read(chunk) ?? []) {
          const data = JSON.parse(message.payload) as Record<string, unknown>;
          const requestId = data.requestId;
          if (message.namespace === CAST_NS.receiver) {
            if (data.type === 'LAUNCH') isRunning = true;
            if (data.type === 'STOP') isRunning = false;
            if (data.type === 'SET_VOLUME') {
              const volume = data.volume as { level?: number };
              device.volume = volume.level ?? device.volume;
            }
            reply(CAST_NS.receiver, 'receiver-0', {
              type: 'RECEIVER_STATUS',
              requestId,
              status: receiverStatus(),
            });
          } else if (message.namespace === CAST_NS.media) {
            if (data.type === 'LOAD') {
              const media = data.media as { contentId: string };
              device.loads.push({
                contentId: media.contentId,
                currentTime: data.currentTime as number,
              });
              mediaSessionId += 1;
              playerState = 'PLAYING';
            }
            if (data.type === 'PAUSE') playerState = 'PAUSED';
            if (data.type === 'PLAY') playerState = 'PLAYING';
            reply(CAST_NS.media, 'web-1', {
              type: 'MEDIA_STATUS',
              requestId,
              status: mediaSessionId ? mediaStatus() : [],
            });
          }
        }
      });
    },
  );
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const device: FakeDevice = {
    port: (server.address() as AddressInfo).port,
    loads: [],
    volume: 0.5,
    finish() {
      playerState = 'IDLE';
      reply(CAST_NS.media, 'web-1', {
        type: 'MEDIA_STATUS',
        requestId: 0,
        status: mediaStatus({ idleReason: 'FINISHED' }),
      });
    },
    close() {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
  return device;
}

const title = (id: string) => ({
  streamUrl: `http://192.168.1.2:4533/dlna/stream/${id}.flac`,
  mimeType: 'audio/flac',
  contentFeatures: '',
  trackId: id,
  title: `Titel ${id}`,
  durationSec: 100,
});

describe('Cast-Protokoll', () => {
  it('liest eine Nachricht auch in Stücken wieder zusammen', () => {
    const message = {
      sourceId: 'sender-0',
      destinationId: 'receiver-0',
      namespace: CAST_NS.media,
      payload: JSON.stringify({ text: 'ä'.repeat(200) }),
    };
    const frame = encodeCastFrame(message);
    const read = createFrameReader();
    expect(read(frame.subarray(0, 7))).toEqual([]);
    expect(read(frame.subarray(7))).toEqual([message]);
  });

  it('bricht bei übergroßen Längenangaben ab', () => {
    const huge = Buffer.alloc(4);
    huge.writeUInt32BE(10_000_000);
    expect(createFrameReader()(huge)).toBeNull();
  });

  it('fragt nach Cast-Geräten und ignoriert Unsinn', () => {
    expect(buildCastQuery().includes('_googlecast')).toBe(true);
    expect(parseCastAnswer(Buffer.from('nichts'))).toBeNull();
  });
});

describe('Cast-Adressen', () => {
  it('nimmt nur Adressen aus dem Heimnetz', () => {
    expect(parseCastAddress('cast://192.168.1.20')).toEqual({
      address: '192.168.1.20',
      port: 8009,
    });
    expect(() => parseCastAddress('cast://8.8.8.8')).toThrow(/Heimnetz/);
    expect(() => parseCastAddress('cast://127.0.0.1')).toThrow(/Heimnetz/);
    expect(() => parseCastAddress('cast://beispiel.de')).toThrow(/Heimnetz/);
  });

  it('lässt Schlüssel verfallen', () => {
    let now = 0;
    const links = createCastMediaLinks(() => now);
    const token = links.create({ kind: 'cover', entityId: 'a' });
    expect(links.resolve(token)).toEqual({ kind: 'cover', entityId: 'a' });
    now += 61 * 60_000;
    expect(links.resolve(token)).toBeNull();
    expect(links.resolve('geraten')).toBeNull();
  });
});

describe('Cast-Steuerung', () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  async function setup() {
    const device = await startFakeDevice();
    const links = createCastMediaLinks();
    const point = createChromecastControlPoint({
      links,
      allowLoopback: true,
      timeoutMs: 2_000,
    });
    cleanups.push(() => {
      point.close();
      device.close();
    });
    const added = await point.registerRendererByLocation(
      `cast://127.0.0.1:${String(device.port)}`,
    );
    return { device, links, point, id: added?.id ?? '' };
  }

  it('spielt eine Warteschlange und rückt am Titelende weiter', async () => {
    const { device, links, point, id } = await setup();
    const result = await point.castQueue(id, [title('a'), title('b')]);
    expect(result.status.transportState).toBe('PLAYING');
    expect(result.status.positionSec).toBe(7);
    expect(result.status.volume).toBe(50);
    // The device only ever sees the one-title link, never the open stream.
    const url = new URL(device.loads[0]?.contentId ?? '');
    expect(url.pathname).toMatch(/^\/cast\/media\//);
    expect(links.resolve(url.pathname.split('/').pop() ?? '')).toEqual({
      kind: 'track',
      trackId: 'a',
      format: 'raw',
    });

    device.finish();
    await expect.poll(() => device.loads.length).toBe(2);
    await expect
      .poll(async () => (await point.getStatus(id)).queueIndex)
      .toBe(1);
    expect(point.getQueue(id)?.trackIds).toEqual(['a', 'b']);
  });

  it('pausiert, regelt die Lautstärke und gibt das Gerät frei', async () => {
    const { device, point, id } = await setup();
    await point.castMedia(id, title('a'));
    const paused = await point.sendCommand(id, { command: 'pause' });
    expect(paused.transportState).toBe('PAUSED_PLAYBACK');
    await point.sendCommand(id, { command: 'volume', volume: 20 });
    expect(device.volume).toBe(0.2);
    const released = await point.sendCommand(id, { command: 'release' });
    expect(released.transportState).toBe('NO_MEDIA_PRESENT');
    expect(released.queueLength).toBe(0);
  });

  it('meldet ein stummes Gerät als nicht erreichbar', async () => {
    const point = createChromecastControlPoint({
      links: createCastMediaLinks(),
      allowLoopback: true,
      timeoutMs: 300,
    });
    const device = await point.registerRendererByLocation('cast://127.0.0.1:1');
    await expect(point.getStatus(device?.id ?? '')).rejects.toThrow(
      /nicht erreichbar/,
    );
    point.close();
  });
});
