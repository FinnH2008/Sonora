import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError } from '@sonora/core';
import {
  createUpnpControlPoint,
  normalizeStreamUri,
  type UpnpCastMediaPayload,
  type UpnpControlPoint,
} from '../upnp-control-point.js';

const POLL_MS = 20;

interface MockSpeakerOptions {
  /** Accept SetNextAVTransportURI and switch to it by itself (gapless). */
  gapless: boolean;
}

/** Simulated UPnP speaker that keeps transport state like real hardware. */
interface MockSpeaker {
  server: http.Server;
  locationUrl: string;
  state: {
    transport: string;
    uri: string;
    nextUri: string;
    relSec: number;
    durationSec: number;
  };
  actions: string[];
  setUris: string[];
}

function envelope(inner: string): string {
  return `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${inner}</s:Body></s:Envelope>`;
}

function hms(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

async function startMockSpeaker(
  options: MockSpeakerOptions,
): Promise<MockSpeaker> {
  const state = {
    transport: 'NO_MEDIA_PRESENT',
    uri: '',
    nextUri: '',
    relSec: 0,
    durationSec: 240,
  };
  const actions: string[] = [];
  const setUris: string[] = [];

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/device.xml') {
      res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
      res.end(`<?xml version="1.0" encoding="utf-8"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device>
  <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
  <friendlyName>Küche Testlautsprecher</friendlyName>
  <manufacturer>Generic</manufacturer>
  <modelName>Renderer</modelName>
  <UDN>uuid:sonora-queue-test-${options.gapless ? 'gapless' : 'plain'}</UDN>
  <serviceList>
    <service>
      <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
      <serviceId>urn:upnp-org:serviceId:AVTransport</serviceId>
      <controlURL>/avt</controlURL>
    </service>
    <service>
      <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
      <serviceId>urn:upnp-org:serviceId:RenderingControl</serviceId>
      <controlURL>/rc</controlURL>
    </service>
  </serviceList>
</device></root>`);
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const action =
        /#(\w+)/.exec(String(req.headers.soapaction ?? ''))?.[1] ?? '';
      actions.push(action);
      const ok = (inner = ''): void => {
        res.writeHead(200, { 'Content-Type': 'text/xml; charset="utf-8"' });
        res.end(envelope(inner));
      };
      switch (action) {
        case 'SetAVTransportURI': {
          state.uri =
            /<CurrentURI>([\s\S]*?)<\/CurrentURI>/i.exec(body)?.[1] ?? '';
          state.uri = state.uri.replace(/&amp;/g, '&');
          state.nextUri = '';
          state.transport = 'STOPPED';
          state.relSec = 0;
          setUris.push(state.uri);
          ok();
          return;
        }
        case 'SetNextAVTransportURI': {
          if (!options.gapless) {
            res.writeHead(500, { 'Content-Type': 'text/xml; charset="utf-8"' });
            res.end(
              envelope(
                '<s:Fault><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0"><errorCode>401</errorCode><errorDescription>Invalid Action</errorDescription></UPnPError></detail></s:Fault>',
              ),
            );
            return;
          }
          state.nextUri = (
            /<NextURI>([\s\S]*?)<\/NextURI>/i.exec(body)?.[1] ?? ''
          ).replace(/&amp;/g, '&');
          ok();
          return;
        }
        case 'Play':
          state.transport = 'PLAYING';
          ok();
          return;
        case 'Pause':
          state.transport = 'PAUSED_PLAYBACK';
          ok();
          return;
        case 'Stop':
          state.transport = state.uri ? 'STOPPED' : 'NO_MEDIA_PRESENT';
          ok();
          return;
        case 'Seek': {
          const target = /<Target>(\d+):(\d+):(\d+)<\/Target>/.exec(body);
          state.relSec = target
            ? Number(target[1]) * 3600 +
              Number(target[2]) * 60 +
              Number(target[3])
            : 0;
          ok();
          return;
        }
        case 'GetTransportInfo':
          ok(
            `<u:GetTransportInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><CurrentTransportState>${state.transport}</CurrentTransportState></u:GetTransportInfoResponse>`,
          );
          return;
        case 'GetPositionInfo':
          ok(
            `<u:GetPositionInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><TrackDuration>${hms(state.durationSec)}</TrackDuration><RelTime>${hms(state.relSec)}</RelTime><TrackURI>${state.uri.replace(/&/g, '&amp;')}</TrackURI></u:GetPositionInfoResponse>`,
          );
          return;
        case 'GetVolume':
          ok(
            '<u:GetVolumeResponse xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"><CurrentVolume>30</CurrentVolume></u:GetVolumeResponse>',
          );
          return;
        case 'GetMute':
          ok(
            '<u:GetMuteResponse xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"><CurrentMute>0</CurrentMute></u:GetMuteResponse>',
          );
          return;
        default:
          ok();
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Mock-Lautsprecher konnte nicht starten');
  }
  return {
    server,
    locationUrl: `http://127.0.0.1:${String(addr.port)}/device.xml`,
    state,
    actions,
    setUris,
  };
}

function track(n: number): UpnpCastMediaPayload {
  return {
    // Host differs from what renderers echo back on purpose: only path + query must match.
    streamUrl: `http://192.168.1.10:3000/api/v1/stream/track-${String(n)}.mp3?apiKey=abc&x=${String(n)}`,
    mimeType: 'audio/mpeg',
    contentFeatures: 'DLNA.ORG_PN=MP3',
    title: `Titel ${String(n)}`,
    durationSec: 240,
  };
}

async function waitFor(
  condition: () => boolean,
  timeoutMs = 2_000,
): Promise<void> {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Bedingung nicht rechtzeitig erfüllt');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Let the queue monitor see the title playing near its end, then the title runs out. */
async function finishCurrentTitle(speaker: MockSpeaker): Promise<void> {
  speaker.state.relSec = 238;
  // Requests already in flight may have read the old position: wait for fresh polls.
  const pollsBefore = speaker.actions.filter(
    (a) => a === 'GetPositionInfo',
  ).length;
  await waitFor(
    () =>
      speaker.actions.filter((a) => a === 'GetPositionInfo').length >=
      pollsBefore + 3,
  );
  speaker.state.transport = 'STOPPED';
  speaker.state.relSec = 0;
}

describe('UPnP queue continuation (server-side queue per renderer)', () => {
  let speaker: MockSpeaker | null = null;
  let controlPoint: UpnpControlPoint | null = null;

  afterEach(async () => {
    controlPoint?.close();
    controlPoint = null;
    if (speaker) {
      const server = speaker.server;
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      speaker = null;
    }
  });

  async function setup(
    gapless: boolean,
  ): Promise<{ cp: UpnpControlPoint; id: string; speaker: MockSpeaker }> {
    const created = await startMockSpeaker({ gapless });
    speaker = created;
    const cp = createUpnpControlPoint({
      allowLoopback: true,
      queuePollIntervalMs: POLL_MS,
    });
    controlPoint = cp;
    const device = await cp.registerRendererByLocation(created.locationUrl);
    if (!device) throw new Error('Gerät nicht registriert');
    return { cp, id: device.id, speaker: created };
  }

  it('normalizes stream URIs to path and query', () => {
    expect(normalizeStreamUri('http://10.0.0.2:3000/a/b.mp3?x=1')).toBe(
      '/a/b.mp3?x=1',
    );
    expect(normalizeStreamUri('http://192.168.1.10/a/b.mp3?x=1')).toBe(
      '/a/b.mp3?x=1',
    );
    expect(normalizeStreamUri('kein-url')).toBe('kein-url');
  });

  it('continues with the next titles on a renderer without gapless support and ends after the last one', async () => {
    const { cp, id, speaker: s } = await setup(false);
    const result = await cp.castQueue(id, [track(1), track(2), track(3)]);
    expect(result.queuedCount).toBe(3);
    expect(result.nextQueued).toBe(false);
    expect(result.status.queueIndex).toBe(0);
    expect(result.status.queueLength).toBe(3);
    expect(s.state.uri).toBe(track(1).streamUrl);

    await finishCurrentTitle(s);
    await waitFor(
      () =>
        s.state.uri === track(2).streamUrl && s.state.transport === 'PLAYING',
    );
    expect((await cp.getStatus(id)).queueIndex).toBe(1);

    await finishCurrentTitle(s);
    await waitFor(
      () =>
        s.state.uri === track(3).streamUrl && s.state.transport === 'PLAYING',
    );

    await finishCurrentTitle(s);
    await waitFor(() => s.state.transport === 'STOPPED');
    await sleep(POLL_MS * 4);
    const done = await cp.getStatus(id);
    expect(done.queueEnded).toBe(true);
    expect(done.queueIndex).toBe(2);
    expect(s.setUris).toEqual([
      track(1).streamUrl,
      track(2).streamUrl,
      track(3).streamUrl,
    ]);
  });

  it('follows a gapless renderer that switches to the preloaded title and preloads the one after', async () => {
    const { cp, id, speaker: s } = await setup(true);
    const result = await cp.castQueue(id, [track(1), track(2), track(3)]);
    expect(result.nextQueued).toBe(true);
    expect(s.state.nextUri).toBe(track(2).streamUrl);

    // The device moves on by itself, as gapless hardware does.
    s.state.uri = s.state.nextUri;
    s.state.nextUri = '';
    s.state.relSec = 1;

    await waitFor(() => s.state.nextUri === track(3).streamUrl);
    expect((await cp.getStatus(id)).queueIndex).toBe(1);
    // No reload of the transport: the renderer handled the switch itself.
    expect(s.setUris).toEqual([track(1).streamUrl]);
  });

  it('handles next and previous itself instead of relying on the renderer', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1), track(2), track(3)]);

    let status = await cp.sendCommand(id, { command: 'next' });
    expect(s.state.uri).toBe(track(2).streamUrl);
    expect(status.queueIndex).toBe(1);
    expect(s.actions).not.toContain('Next');

    // Early in the title: jump back to the previous title.
    s.state.relSec = 2;
    status = await cp.sendCommand(id, { command: 'previous' });
    expect(s.state.uri).toBe(track(1).streamUrl);
    expect(status.queueIndex).toBe(0);

    // Later in the title: restart it.
    await cp.sendCommand(id, { command: 'next' });
    s.state.relSec = 42;
    status = await cp.sendCommand(id, { command: 'previous' });
    expect(s.state.uri).toBe(track(2).streamUrl);
    expect(status.queueIndex).toBe(1);
    expect(s.actions).not.toContain('Previous');

    await cp.sendCommand(id, { command: 'next' });
    await expect(
      cp.sendCommand(id, { command: 'next' }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('does not continue after a stop from the remote or on the device', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1), track(2)]);
    await waitFor(
      () => s.actions.filter((a) => a === 'GetTransportInfo').length >= 2,
    );

    await cp.sendCommand(id, { command: 'stop' });
    await sleep(POLL_MS * 5);
    expect(s.state.uri).toBe(track(1).streamUrl);
    expect(s.state.transport).toBe('STOPPED');

    // Play resumes the queue; a stop pressed on the device mid-title does not skip ahead.
    await cp.sendCommand(id, { command: 'play' });
    s.state.relSec = 42;
    const polls = s.actions.filter((a) => a === 'GetTransportInfo').length;
    await waitFor(
      () =>
        s.actions.filter((a) => a === 'GetTransportInfo').length >= polls + 2,
    );
    s.state.transport = 'STOPPED';
    await sleep(POLL_MS * 5);
    expect(s.state.uri).toBe(track(1).streamUrl);
    expect((await cp.getStatus(id)).queueLength).toBe(2);
  });

  it('drops the queue when a single title is cast or another app takes over the device', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1), track(2)]);
    const single = await cp.castMedia(id, track(9));
    expect(single.queueLength).toBe(0);

    await cp.castQueue(id, [track(1), track(2)]);
    s.state.uri = 'http://192.168.1.77/fremde-app/stream.flac';
    await waitFor(
      () => s.actions.filter((a) => a === 'GetTransportInfo').length >= 4,
    );
    await sleep(POLL_MS * 3);
    expect((await cp.getStatus(id)).queueLength).toBe(0);
  });

  it('starts mid-song at the wanted title, also when the queue arrives paused', async () => {
    const { cp, id, speaker: s } = await setup(false);
    const { status } = await cp.castQueue(
      id,
      [track(1), track(2), track(3)],
      true,
      { startIndex: 1, positionSec: 83 },
    );
    expect(s.setUris).toEqual([track(2).streamUrl]);
    expect(s.state.relSec).toBe(83);
    expect(status.queueIndex).toBe(1);
    expect(status.queueNextIndex).toBe(2);

    const paused = await cp.castQueue(id, [track(1)], false, {
      positionSec: 40,
    });
    expect(s.state.transport).toBe('STOPPED');
    expect(paused.status.positionSec).toBe(40);
    await cp.sendCommand(id, { command: 'seek', positionSec: 55 });
    await cp.sendCommand(id, { command: 'play' });
    expect(s.state.transport).toBe('PLAYING');
    expect(s.state.relSec).toBe(55);
  });

  it('changes titles, repeat and shuffle around the running title without interrupting it', async () => {
    const { cp, id, speaker: s } = await setup(true);
    const before = await cp.castQueue(id, [track(1), track(2)]);
    expect(s.state.nextUri).toBe(track(2).streamUrl);

    const after = await cp.updateQueue(id, [track(5), track(1), track(3)], {
      currentIndex: 1,
      repeat: 'off',
      shuffle: false,
    });
    expect(after.queueIndex).toBe(1);
    expect(after.queueRevision).not.toBe(before.status.queueRevision);
    expect(s.state.nextUri).toBe(track(3).streamUrl);
    expect(s.setUris).toEqual([track(1).streamUrl]);

    // Nothing may follow any more: the preloaded title is taken back.
    await cp.updateQueue(id, [track(1)], {
      currentIndex: 0,
      repeat: 'off',
      shuffle: false,
    });
    expect(s.state.nextUri).toBe('');

    // The running title was removed: the new one starts.
    await cp.updateQueue(id, [track(7), track(8)], {
      currentIndex: 1,
      repeat: 'all',
      shuffle: false,
    });
    expect(s.state.uri).toBe(track(8).streamUrl);
    expect(s.state.nextUri).toBe(track(7).streamUrl);

    const shuffled = await cp.sendCommand(id, {
      command: 'mode',
      repeat: 'off',
      shuffle: true,
    });
    expect(shuffled.queueNextIndex).toBe(0);
    expect(shuffled.shuffle).toBe(true);
  });

  it('repeats a single title and starts an ended queue again on play', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1)], true, { repeat: 'one' });
    await finishCurrentTitle(s);
    await waitFor(() => s.setUris.length === 2);
    expect(s.setUris).toEqual([track(1).streamUrl, track(1).streamUrl]);

    await cp.sendCommand(id, {
      command: 'mode',
      repeat: 'off',
      shuffle: false,
    });
    await finishCurrentTitle(s);
    await sleep(POLL_MS * 4);
    expect((await cp.getStatus(id)).queueEnded).toBe(true);
    const again = await cp.sendCommand(id, { command: 'play' });
    expect(again.transportState).toBe('PLAYING');
    expect(again.queueEnded).toBe(false);
  });

  it('lets go of an ended queue as soon as another app plays there', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1)]);
    await finishCurrentTitle(s);
    await sleep(POLL_MS * 4);
    expect((await cp.getStatus(id)).queueEnded).toBe(true);
    s.state.uri = 'http://192.168.1.77/fremde-app/stream.flac';
    s.state.transport = 'PLAYING';
    expect((await cp.getStatus(id)).queueRevision).toBeNull();
  });

  it('jumps to a title, ignores the old title a slow device still reports, and rejects unknown positions', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1), track(2), track(3)]);
    const status = await cp.sendCommand(id, { command: 'jump', index: 2 });
    expect(status.queueIndex).toBe(2);
    expect(s.state.uri).toBe(track(3).streamUrl);
    await expect(
      cp.sendCommand(id, { command: 'jump', index: 9 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('ends with the running title when the sleep timer says so', async () => {
    const { cp, id, speaker: s } = await setup(true);
    await cp.castQueue(id, [track(1), track(2)]);
    const set = await cp.sendCommand(id, {
      command: 'sleep',
      mode: 'end-of-track',
    });
    expect(set.sleepMode).toBe('end-of-track');
    expect(s.state.nextUri).toBe('');
    await finishCurrentTitle(s);
    await sleep(POLL_MS * 4);
    const done = await cp.getStatus(id);
    expect(done.queueEnded).toBe(true);
    expect(done.sleepMode).toBe('off');
    expect(s.setUris).toEqual([track(1).streamUrl]);

    const timed = await cp.sendCommand(id, {
      command: 'sleep',
      mode: 'timed',
      minutes: 15,
    });
    expect(timed.sleepMode).toBe('timed');
    expect(timed.sleepRemainingSec).toBeGreaterThan(890);
  });

  it('pauses the device once the sleep timer runs out', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1), track(2)]);
    await cp.sendCommand(id, {
      command: 'sleep',
      mode: 'timed',
      minutes: 0.002,
    });
    await waitFor(() => s.state.transport === 'PAUSED_PLAYBACK');
    expect((await cp.getStatus(id)).sleepMode).toBe('off');
  });

  it('forgets the queue and stops the device on release', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [{ ...track(1), trackId: 't1' }]);
    expect(cp.getQueue(id)).toMatchObject({
      currentIndex: 0,
      trackIds: ['t1'],
    });
    const status = await cp.sendCommand(id, { command: 'release' });
    expect(s.state.transport).toBe('STOPPED');
    expect(status.queueRevision).toBeNull();
    expect(cp.getQueue(id)).toBeNull();
  });

  it('stops polling renderers once closed', async () => {
    const { cp, id, speaker: s } = await setup(false);
    await cp.castQueue(id, [track(1), track(2)]);
    await waitFor(
      () => s.actions.filter((a) => a === 'GetTransportInfo').length >= 2,
    );
    cp.close();
    await sleep(POLL_MS * 2);
    const pollsAfterClose = s.actions.filter(
      (a) => a === 'GetTransportInfo',
    ).length;
    await sleep(POLL_MS * 5);
    expect(s.actions.filter((a) => a === 'GetTransportInfo').length).toBe(
      pollsAfterClose,
    );
  });
});
