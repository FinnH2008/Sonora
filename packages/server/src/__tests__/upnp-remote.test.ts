import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  parseEnvConfig,
  type UpnpRendererQueueResponse,
  type UpnpRendererStatus,
  ValidationError,
} from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';
import {
  assertLanUpnpUrl,
  createUpnpControlPoint,
  isPrivateLanIpv4,
} from '../upnp-control-point.js';

function extractCookieValue(
  setCookieHeader: string | string[] | undefined,
  cookieName: string,
): string | null {
  if (!setCookieHeader) return null;
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : [setCookieHeader];
  for (const header of list) {
    const prefix = `${cookieName}=`;
    if (header.startsWith(prefix)) {
      const semiIdx = header.indexOf(';');
      return semiIdx === -1
        ? header.slice(prefix.length)
        : header.slice(prefix.length, semiIdx);
    }
  }
  return null;
}

describe('UPnP Control Point & Hardware-Adaptive Remote API (/api/v1/upnp/*)', () => {
  let db: SqliteDatabase | null = null;
  let mockRenderer: http.Server | null = null;

  afterEach(async () => {
    if (mockRenderer) {
      await new Promise<void>((resolve) => {
        mockRenderer?.close(() => resolve());
      });
      mockRenderer = null;
    }
    if (db) {
      db.close();
      db = null;
    }
  });

  it('enforces strict RFC1918 LAN-only IPv4 validation to prevent SSRF', () => {
    expect(isPrivateLanIpv4('192.168.1.42')).toBe(true);
    expect(isPrivateLanIpv4('10.0.0.15')).toBe(true);
    expect(isPrivateLanIpv4('172.16.5.9')).toBe(true);

    expect(isPrivateLanIpv4('8.8.8.8')).toBe(false);
    expect(isPrivateLanIpv4('169.254.169.254')).toBe(false);
    expect(isPrivateLanIpv4('127.0.0.1', false)).toBe(false);
    expect(isPrivateLanIpv4('127.0.0.1', true)).toBe(true);

    expect(() =>
      assertLanUpnpUrl('http://169.254.169.254/latest/meta-data'),
    ).toThrow(ValidationError);
    expect(() => assertLanUpnpUrl('http://example.com/device.xml')).toThrow(
      ValidationError,
    );
    expect(
      assertLanUpnpUrl('http://192.168.178.50:1400/device.xml').hostname,
    ).toBe('192.168.178.50');
  });

  it('discovers a Devialet Phantom II mock renderer, casts radio, and controls volume/mute/playback via REST v1', async () => {
    let transportState = 'STOPPED';
    let volume = 35;
    let muted = false;
    let currentUri = '';
    let nextUri = '';
    let currentMeta = '';
    let playAttempts = 0;

    mockRenderer = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/device.xml') {
        res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
        res.end(`<?xml version="1.0" encoding="utf-8"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
    <friendlyName>Wohnzimmer Phantom II</friendlyName>
    <manufacturer>Devialet</manufacturer>
    <modelName>Phantom II 98 dB</modelName>
    <modelDescription>Devialet DOS 2 Wireless Speaker</modelDescription>
    <UDN>uuid:devialet-phantom-ii-test-001</UDN>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
        <serviceId>urn:upnp-org:serviceId:AVTransport</serviceId>
        <controlURL>/upnp/control/avtransport</controlURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
        <serviceId>urn:upnp-org:serviceId:RenderingControl</serviceId>
        <controlURL>/upnp/control/renderingcontrol</controlURL>
      </service>
    </serviceList>
  </device>
</root>`);
        return;
      }

      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const soapAction = String(req.headers.soapaction ?? '');

        if (soapAction.includes('#Play')) {
          playAttempts += 1;
          if (playAttempts === 1) {
            res.writeHead(500, { 'Content-Type': 'text/xml; charset="utf-8"' });
            res.end(
              '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0"><errorCode>701</errorCode><errorDescription>Transition not available</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>',
            );
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/xml; charset="utf-8"' });
          transportState = 'PLAYING';
          res.end(
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:PlayResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"/></s:Body></s:Envelope>',
          );
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/xml; charset="utf-8"' });
        if (soapAction.includes('#SetAVTransportURI')) {
          const uriMatch = /<CurrentURI>([\s\S]*?)<\/CurrentURI>/i.exec(body);
          const metaMatch =
            /<CurrentURIMetaData>([\s\S]*?)<\/CurrentURIMetaData>/i.exec(body);
          currentUri = uriMatch?.[1] ?? '';
          currentMeta = metaMatch?.[1] ?? '';
          res.end(
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:SetAVTransportURIResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"/></s:Body></s:Envelope>',
          );
          return;
        }
        if (soapAction.includes('#Pause')) {
          transportState = 'PAUSED_PLAYBACK';
          res.end(
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:PauseResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"/></s:Body></s:Envelope>',
          );
          return;
        }
        if (soapAction.includes('#SetNextAVTransportURI')) {
          const uriMatch = /<NextURI>([^<]*)<\/NextURI>/i.exec(body);
          nextUri = uriMatch?.[1] ?? '';
          res.end(
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:SetNextAVTransportURIResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"/></s:Body></s:Envelope>',
          );
          return;
        }
        if (soapAction.includes('#SetVolume')) {
          const vMatch = /<DesiredVolume>(\d+)<\/DesiredVolume>/i.exec(body);
          volume = Number(vMatch?.[1] ?? volume);
          res.end(
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:SetVolumeResponse xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"/></s:Body></s:Envelope>',
          );
          return;
        }
        if (soapAction.includes('#SetMute')) {
          const mMatch = /<DesiredMute>(\d+)<\/DesiredMute>/i.exec(body);
          muted = mMatch?.[1] === '1';
          res.end(
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:SetMuteResponse xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"/></s:Body></s:Envelope>',
          );
          return;
        }
        if (soapAction.includes('#GetTransportInfo')) {
          res.end(
            `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetTransportInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><CurrentTransportState>${transportState}</CurrentTransportState></u:GetTransportInfoResponse></s:Body></s:Envelope>`,
          );
          return;
        }
        if (soapAction.includes('#GetPositionInfo')) {
          res.end(
            `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetPositionInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><TrackDuration>00:04:00</TrackDuration><RelTime>00:00:42</RelTime><TrackURI>${currentUri}</TrackURI><TrackMetaData>${currentMeta}</TrackMetaData></u:GetPositionInfoResponse></s:Body></s:Envelope>`,
          );
          return;
        }
        if (soapAction.includes('#GetVolume')) {
          res.end(
            `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetVolumeResponse xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"><CurrentVolume>${String(volume)}</CurrentVolume></u:GetVolumeResponse></s:Body></s:Envelope>`,
          );
          return;
        }
        if (soapAction.includes('#GetMute')) {
          res.end(
            `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetMuteResponse xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1"><CurrentMute>${muted ? '1' : '0'}</CurrentMute></u:GetMuteResponse></s:Body></s:Envelope>`,
          );
          return;
        }
        res.end('<ok/>');
      });
    });

    await new Promise<void>((resolve) => {
      mockRenderer?.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = mockRenderer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind mock renderer');
    }
    const locationUrl = `http://127.0.0.1:${String(addr.port)}/device.xml`;

    db = createDatabase(':memory:');
    runMigrations(db);
    const upnpControlPoint = createUpnpControlPoint({ allowLoopback: true });
    const device =
      await upnpControlPoint.registerRendererByLocation(locationUrl);
    expect(device?.profile).toBe('devialet-phantom');
    expect(device?.friendlyName).toBe('Wohnzimmer Phantom II');

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
      upnpControlPoint,
    });

    try {
      // Setup admin user & session
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'admin',
          password: 'SuperSecurePassword123!',
          displayName: 'Admin',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const sessionCookie = extractCookieValue(
        setupRes.headers['set-cookie'],
        SESSION_COOKIE_NAME,
      );
      expect(sessionCookie).toBeTruthy();
      const authHeaders = {
        cookie: `${SESSION_COOKIE_NAME}=${sessionCookie ?? ''}`,
      };

      // Create a radio station to cast
      const stationRes = await app.inject({
        method: 'POST',
        url: '/api/v1/radio-stations',
        headers: authHeaders,
        payload: {
          name: 'Radio Paradise FLAC',
          streamUrl: 'https://stream.radioparadise.com/flac',
          codec: 'flac',
          genre: 'Eclectic',
          country: 'USA',
        },
      });
      expect(stationRes.statusCode).toBe(201);
      const { station } = stationRes.json<{ station: { id: string } }>();

      // List renderers
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/upnp/renderers',
        headers: authHeaders,
      });
      expect(listRes.statusCode).toBe(200);
      const listBody = listRes.json<{
        renderers: Array<{ id: string; profile: string }>;
      }>();
      expect(listBody.renderers).toHaveLength(1);
      const rendererId = listBody.renderers[0]?.id ?? '';
      expect(listBody.renderers[0]?.profile).toBe('devialet-phantom');

      // Cast radio station to Devialet Phantom II from a Tailscale HTTPS client (*.ts.net)
      const castRes = await app.inject({
        method: 'POST',
        url: `/api/v1/upnp/renderers/${rendererId}/cast`,
        headers: {
          ...authHeaders,
          host: 'sonora.demo-tailnet.ts.net',
          'x-forwarded-proto': 'https',
        },
        payload: { radioStationId: station.id },
      });
      expect(castRes.statusCode).toBe(200);
      const castStatus = castRes.json<{
        transportState: string;
        currentTitle: string | null;
        currentUri: string | null;
      }>();
      expect(castStatus.transportState).toBe('PLAYING');
      expect(castStatus.currentTitle).toBe('Radio Paradise FLAC');
      expect(castStatus.currentUri).toContain(`/dlna/radio/${station.id}.flac`);
      expect(castStatus.currentUri).toMatch(/^http:\/\//);
      expect(castStatus.currentUri).not.toContain('ts.net');

      // Control volume, mute, pause
      const volRes = await app.inject({
        method: 'POST',
        url: `/api/v1/upnp/renderers/${rendererId}/command`,
        headers: authHeaders,
        payload: { command: 'volume', volume: 64 },
      });
      expect(volRes.statusCode).toBe(200);
      expect(volRes.json<{ volume: number }>().volume).toBe(64);

      const muteRes = await app.inject({
        method: 'POST',
        url: `/api/v1/upnp/renderers/${rendererId}/command`,
        headers: authHeaders,
        payload: { command: 'mute', muted: true },
      });
      expect(muteRes.statusCode).toBe(200);
      expect(muteRes.json<{ muted: boolean }>().muted).toBe(true);

      const pauseRes = await app.inject({
        method: 'POST',
        url: `/api/v1/upnp/renderers/${rendererId}/command`,
        headers: authHeaders,
        payload: { command: 'pause' },
      });
      expect(pauseRes.statusCode).toBe(200);
      expect(pauseRes.json<{ transportState: string }>().transportState).toBe(
        'PAUSED_PLAYBACK',
      );

      // Manual registration rejects public Internet URLs (SSRF guard)
      const badRegRes = await app.inject({
        method: 'POST',
        url: '/api/v1/upnp/renderers/register',
        headers: authHeaders,
        payload: { descriptionUrl: 'http://8.8.8.8/device.xml' },
      });
      expect(badRegRes.statusCode).toBe(400);

      // Manual registration accepts LAN/loopback device.xml URL
      const okRegRes = await app.inject({
        method: 'POST',
        url: '/api/v1/upnp/renderers/register',
        headers: authHeaders,
        payload: { descriptionUrl: locationUrl },
      });
      expect(okRegRes.statusCode).toBe(200);
      expect(
        okRegRes.json<{ renderer: { profile: string } }>().renderer.profile,
      ).toBe('devialet-phantom');

      // Seed 2 tracks and cast as a queue (SetAVTransportURI + SetNextAVTransportURI + Play)
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO libraries (id, name, root_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      ).run('lib-upnp', 'HiFi', '/music', nowIso, nowIso);
      db.prepare(
        `INSERT INTO tracks (id, library_id, file_path, file_size_bytes, file_mtime_ms, file_hash_sha256, title, duration_ms, codec, container, bitrate_kbps, sample_rate_hz, bits_per_sample, channels, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'trk-q1',
        'lib-upnp',
        '/music/01.flac',
        1024,
        1,
        'hash-q1',
        'Track Eins',
        180_000,
        'flac',
        'FLAC',
        900,
        44_100,
        16,
        2,
        nowIso,
        nowIso,
      );
      db.prepare(
        `INSERT INTO tracks (id, library_id, file_path, file_size_bytes, file_mtime_ms, file_hash_sha256, title, duration_ms, codec, container, bitrate_kbps, sample_rate_hz, bits_per_sample, channels, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'trk-q2',
        'lib-upnp',
        '/music/02.flac',
        1024,
        1,
        'hash-q2',
        'Track Zwei',
        200_000,
        'flac',
        'FLAC',
        900,
        44_100,
        16,
        2,
        nowIso,
        nowIso,
      );

      const queueRes = await app.inject({
        method: 'POST',
        url: `/api/v1/upnp/renderers/${rendererId}/cast-queue`,
        headers: authHeaders,
        payload: { trackIds: ['trk-q1', 'trk-q2'], startIndex: 0 },
      });
      expect(queueRes.statusCode).toBe(200);
      const queueBody = queueRes.json<{
        queuedCount: number;
        nextQueued: boolean;
        status: { transportState: string; currentUri: string | null };
      }>();
      expect(queueBody.queuedCount).toBe(2);
      expect(queueBody.nextQueued).toBe(true);
      expect(queueBody.status.transportState).toBe('PLAYING');
      expect(queueBody.status.currentUri).toContain('/dlna/stream/trk-q1.flac');
      expect(nextUri).toContain('/dlna/stream/trk-q2.flac');
      expect(playAttempts).toBe(3);

      const queueUrl = `/api/v1/upnp/renderers/${rendererId}/queue`;
      const shown = await app.inject({ url: queueUrl, headers: authHeaders });
      const shownBody = shown.json<UpnpRendererQueueResponse>();
      expect(shownBody.currentIndex).toBe(0);
      expect(shownBody.tracks.map((track) => track.id)).toEqual([
        'trk-q1',
        'trk-q2',
      ]);
      expect((await app.inject({ url: queueUrl })).statusCode).toBe(401);

      const changed = await app.inject({
        method: 'PUT',
        url: queueUrl,
        headers: authHeaders,
        payload: {
          trackIds: ['trk-q2', 'trk-q1'],
          currentIndex: 1,
          repeat: 'all',
          shuffle: false,
        },
      });
      expect(changed.statusCode).toBe(200);
      expect(changed.json<UpnpRendererStatus>()).toMatchObject({
        queueIndex: 1,
        queueNextIndex: 0,
        repeat: 'all',
      });

      const released = await app.inject({
        method: 'POST',
        url: `/api/v1/upnp/renderers/${rendererId}/command`,
        headers: authHeaders,
        payload: { command: 'release' },
      });
      expect(released.statusCode).toBe(200);
      const gone = await app.inject({ url: queueUrl, headers: authHeaders });
      expect(gone.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('returns 404 for missing /assets/* JS chunks while serving SPA index.html with no-store for client routes', async () => {
    const tmpStatic = fs.mkdtempSync(
      path.join(os.tmpdir(), 'sonora-static-spa-'),
    );
    fs.mkdirSync(path.join(tmpStatic, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpStatic, 'index.html'),
      '<!doctype html><html lang="de"><body>Sonora</body></html>',
    );
    fs.writeFileSync(
      path.join(tmpStatic, 'assets', 'app-abc123.js'),
      'export const ok = true;\n',
    );

    db = createDatabase(':memory:');
    runMigrations(db);
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      DLNA_ENABLED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      staticDir: tmpStatic,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      const existingChunk = await app.inject({
        method: 'GET',
        url: '/assets/app-abc123.js',
      });
      expect(existingChunk.statusCode).toBe(200);
      expect(existingChunk.headers['cache-control']).toContain('immutable');

      const missingChunk = await app.inject({
        method: 'GET',
        url: '/assets/stale-oldhash.js',
      });
      expect(missingChunk.statusCode).toBe(404);
      expect(String(missingChunk.headers['content-type'] ?? '')).not.toContain(
        'text/html',
      );

      const spaRoute = await app.inject({
        method: 'GET',
        url: '/radio',
      });
      expect(spaRoute.statusCode).toBe(200);
      expect(String(spaRoute.headers['content-type'] ?? '')).toContain(
        'text/html',
      );
      expect(spaRoute.headers['cache-control']).toContain('no-store');
    } finally {
      await app.close();
      fs.rmSync(tmpStatic, { recursive: true, force: true });
    }
  });
});
