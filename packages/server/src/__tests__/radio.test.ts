import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnvConfig, ValidationError } from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';
import {
  createRadioRelayManager,
  extractPlaylistStreamUrl,
  resolveRadioContentType,
  resolveRadioDlnaContentFeatures,
  shouldTranscodeRadioForDlna,
} from '../radio-relay.js';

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

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function buildBrowseSoapBody(
  objectId: string,
  browseFlag:
    'BrowseDirectChildren' | 'BrowseMetadata' = 'BrowseDirectChildren',
): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">',
    '  <s:Body>',
    '    <u:Browse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">',
    `      <ObjectID>${objectId}</ObjectID>`,
    `      <BrowseFlag>${browseFlag}</BrowseFlag>`,
    '      <Filter>*</Filter>',
    '      <StartingIndex>0</StartingIndex>',
    '      <RequestedCount>100</RequestedCount>',
    '      <SortCriteria></SortCriteria>',
    '    </u:Browse>',
    '  </s:Body>',
    '</s:Envelope>',
  ].join('\n');
}

function extractSoapResultDidl(soapXml: string): {
  didl: string;
  numberReturned: number;
  totalMatches: number;
} {
  const resultMatch = /<Result>([\s\S]*?)<\/Result>/i.exec(soapXml);
  const returnedMatch = /<NumberReturned>(\d+)<\/NumberReturned>/i.exec(
    soapXml,
  );
  const totalMatch = /<TotalMatches>(\d+)<\/TotalMatches>/i.exec(soapXml);

  return {
    didl: resultMatch?.[1] ? decodeXmlEntities(resultMatch[1]) : '',
    numberReturned: Number.parseInt(returnedMatch?.[1] ?? '0', 10),
    totalMatches: Number.parseInt(totalMatch?.[1] ?? '0', 10),
  };
}

describe('Internet Radio API, SSRF-safe Relay & DLNA Branch 7', () => {
  let activeDb: SqliteDatabase | undefined;
  let activeHttpServer: http.Server | undefined;

  afterEach(async () => {
    if (activeHttpServer) {
      await new Promise<void>((resolve) => {
        activeHttpServer?.close(() => resolve());
      });
      activeHttpServer = undefined;
    }
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
  });

  it('parses .pls and .m3u playlists cleanly and rejects HLS .m3u8 manifests', () => {
    const pls = [
      '[playlist]',
      'NumberOfEntries=1',
      'File1=https://stream.example.org/hifi.flac',
      'Title1=HiFi Station',
    ].join('\r\n');
    expect(
      extractPlaylistStreamUrl(
        pls,
        'audio/x-scpls',
        'https://radio.example.org/listen.pls',
      ),
    ).toBe('https://stream.example.org/hifi.flac');

    const m3u = [
      '#EXTM3U',
      '#EXTINF:-1,Jazz FM',
      'https://stream.example.org/jazz.mp3',
    ].join('\n');
    expect(
      extractPlaylistStreamUrl(
        m3u,
        'audio/x-mpegurl',
        'https://radio.example.org/jazz.m3u',
      ),
    ).toBe('https://stream.example.org/jazz.mp3');

    const hls = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-TARGETDURATION:6',
      '#EXT-X-MEDIA-SEQUENCE:10',
      'seg0.aac',
    ].join('\n');
    expect(() =>
      extractPlaylistStreamUrl(
        hls,
        'application/vnd.apple.mpegurl',
        'https://radio.example.org/live.m3u8',
      ),
    ).toThrow(ValidationError);
  });

  it('prefers real upstream MIME and flags ogg/opus for Devialet-safe MP3 DLNA transcoding', () => {
    expect(resolveRadioContentType('mp3', 'audio/aacp; charset=utf-8')).toBe(
      'audio/aacp',
    );
    expect(resolveRadioContentType('flac', 'application/octet-stream')).toBe(
      'audio/flac',
    );
    expect(shouldTranscodeRadioForDlna('ogg')).toBe(true);
    expect(shouldTranscodeRadioForDlna('opus')).toBe(true);
    expect(shouldTranscodeRadioForDlna('flac')).toBe(false);
    expect(shouldTranscodeRadioForDlna('mp3')).toBe(false);
    expect(shouldTranscodeRadioForDlna('aac')).toBe(false);
    expect(resolveRadioDlnaContentFeatures('ogg', true)).toContain(
      'DLNA.ORG_PN=MP3;DLNA.ORG_OP=00;DLNA.ORG_CI=1',
    );
  });

  it('enforces CRUD, SSRF blocking, mocked Radio Browser directory filtering, live HEAD/GET relay, and UPnP ContentDirectory 7. Internet-Radio', async () => {
    let upstreamHitCount = 0;
    const upstreamBytes = Buffer.from('fLaC\x00\x00\x00\x22TEST_RADIO_FRAMES');
    let upstreamPort = 0;

    const server = http.createServer((req, res) => {
      upstreamHitCount += 1;
      if (req.url === '/redirect-private') {
        res.statusCode = 302;
        res.setHeader('Location', 'http://127.0.0.1:9/secret-internal');
        res.end();
        return;
      }
      if (req.url === '/playlist.pls') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'audio/x-scpls');
        res.end(
          `[playlist]\nFile1=http://127.0.0.1:${String(upstreamPort)}/redirect-to-audio\n`,
        );
        return;
      }
      if (req.url === '/redirect-to-audio') {
        res.statusCode = 302;
        res.setHeader(
          'Location',
          `http://127.0.0.1:${String(upstreamPort)}/live.flac`,
        );
        res.end();
        return;
      }
      if (req.url === '/live.flac') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'audio/flac');
        res.end(upstreamBytes);
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          upstreamPort = addr.port;
        }
        resolve();
      });
    });
    activeHttpServer = server;

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const mockDirectoryUrl =
      'https://de1.api.radio-browser.info/json/stations/search';
    const customRelayManager = createRadioRelayManager({
      async validateUrl(rawUrl: string): Promise<string> {
        const parsed = new URL(rawUrl);
        // Only allow our ephemeral local test upstream port; keep 127.0.0.1:9 and all others strictly blocked!
        if (
          parsed.hostname === '127.0.0.1' &&
          Number(parsed.port) === upstreamPort
        ) {
          return parsed.toString();
        }
        if (
          parsed.hostname === '127.0.0.1' ||
          parsed.hostname === 'localhost'
        ) {
          throw new ValidationError('Restricted loopback address blocked');
        }
        return parsed.toString();
      },
      async fetchImpl(input, init) {
        const targetUrl = typeof input === 'string' ? input : input.toString();
        if (targetUrl.startsWith(mockDirectoryUrl)) {
          return new Response(
            JSON.stringify([
              {
                stationuuid: 'uuid-fip-flac',
                name: 'FIP FLAC Test',
                url: 'https://stream.radiofrance.fr/fip/fip_hifi.flac',
                url_resolved: 'https://stream.radiofrance.fr/fip/fip_hifi.flac',
                homepage: 'https://www.radiofrance.fr/fip',
                favicon: 'https://www.radiofrance.fr/fip/icon.png',
                country: 'France',
                countrycode: 'FR',
                language: 'french',
                tags: 'eclectic,jazz,lossless',
                codec: 'FLAC',
                bitrate: 1411,
                votes: 500,
                clickcount: 12000,
                hls: 0,
              },
              {
                stationuuid: 'uuid-hls-blocked',
                name: 'HLS Only Radio',
                url: 'https://example.org/live.m3u8',
                url_resolved: 'https://example.org/live.m3u8',
                codec: 'AAC',
                bitrate: 128,
                hls: 1,
              },
              {
                stationuuid: 'uuid-ssrf-blocked',
                name: 'Private SSRF Radio',
                url: 'http://192.168.1.50:8000/stream.mp3',
                url_resolved: 'http://192.168.1.50:8000/stream.mp3',
                codec: 'MP3',
                bitrate: 192,
                hls: 0,
              },
            ]),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          );
        }
        return globalThis.fetch(input, init);
      },
    });

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'true',
      DLNA_LAN_ONLY: 'true',
      DLNA_SSDP_PORT: '0',
    });

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
      radioRelayManager: customRelayManager,
    });

    try {
      // Unauthenticated requests are rejected
      const unauthList = await app.inject({
        method: 'GET',
        url: '/api/v1/radio-stations',
      });
      expect(unauthList.statusCode).toBe(401);

      // Setup admin
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'radioadmin',
          password: 'RadioAdminPassword!2026',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const adminCookie =
        extractCookieValue(
          setupRes.headers['set-cookie'],
          SESSION_COOKIE_NAME,
        ) ?? '';

      // Reject SSRF targets on station creation
      for (const badUrl of [
        'http://127.0.0.1:8080/live.mp3',
        'http://192.168.1.10/live.mp3',
        'http://169.254.169.254/latest/meta-data',
        'http://localhost/live.mp3',
        'file:///etc/passwd',
      ]) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/radio-stations',
          cookies: { [SESSION_COOKIE_NAME]: adminCookie },
          payload: {
            name: 'Blocked SSRF',
            streamUrl: badUrl,
          },
        });
        expect(res.statusCode).toBe(400);
      }

      // Directory search filters out HLS & private-IP entries
      const dirRes = await app.inject({
        method: 'GET',
        url: '/api/v1/radio-stations/directory?q=fip',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(dirRes.statusCode).toBe(200);
      const dirBody = dirRes.json() as {
        source: string;
        items: Array<{
          stationUuid: string;
          codec: string;
          genre: string | null;
        }>;
      };
      expect(dirBody.source).toBe('radio-browser');
      expect(dirBody.items).toHaveLength(1);
      expect(dirBody.items[0]?.stationUuid).toBe('uuid-fip-flac');
      expect(dirBody.items[0]?.codec).toBe('flac');
      expect(dirBody.items[0]?.genre).toBe('eclectic');

      // Create valid public radio stations
      const createFavRes = await app.inject({
        method: 'POST',
        url: '/api/v1/radio-stations',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'FIP Lossless & Chill',
          streamUrl: 'https://stream.radiofrance.fr/fip/fip_hifi.flac',
          faviconUrl: 'https://www.radiofrance.fr/fip.png',
          country: 'France',
          genre: 'Eclectic',
          codec: 'flac',
          bitrateKbps: 1411,
          isFavorite: true,
        },
      });
      expect(createFavRes.statusCode).toBe(201);
      const favStation = createFavRes.json().station as { id: string };

      const createMp3Res = await app.inject({
        method: 'POST',
        url: '/api/v1/radio-stations',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'Deutschlandfunk Nova',
          streamUrl: 'https://st03.sslstream.dlf.de/dlf/03/high/mp3/stream.mp3',
          country: 'Germany',
          genre: 'Alternativ',
          codec: 'mp3',
          bitrateKbps: 128,
          isFavorite: false,
        },
      });
      expect(createMp3Res.statusCode).toBe(201);
      const mp3Station = createMp3Res.json().station as { id: string };

      // List + filter + patch
      const listAll = await app.inject({
        method: 'GET',
        url: '/api/v1/radio-stations',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(listAll.statusCode).toBe(200);
      expect(listAll.json().total).toBe(2);
      expect(listAll.json().genres).toEqual([
        { name: 'Alternativ', stationCount: 1 },
        { name: 'Eclectic', stationCount: 1 },
      ]);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/radio-stations/${mp3Station.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { isFavorite: true },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().station.isFavorite).toBe(true);

      // Update back to non-favorite to test favoriteOnly vs all cleanly in DLNA
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/radio-stations/${mp3Station.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { isFavorite: false },
      });

      // UPnP ContentDirectory Browse root:radio & sub-containers
      const browseSoap = async (
        objectId: string,
        flag:
          'BrowseDirectChildren' | 'BrowseMetadata' = 'BrowseDirectChildren',
      ) => {
        const res = await app.inject({
          method: 'POST',
          url: '/dlna/control/content-directory',
          headers: {
            'content-type': 'text/xml; charset=utf-8',
            soapaction:
              '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
          },
          payload: buildBrowseSoapBody(objectId, flag),
        });
        expect(res.statusCode).toBe(200);
        return extractSoapResultDidl(res.body);
      };

      const radioRoot = await browseSoap('root:radio');
      expect(radioRoot.totalMatches).toBe(4);
      expect(radioRoot.didl).toContain('id="radio:all"');
      expect(radioRoot.didl).toContain('id="radio:favorites"');
      expect(radioRoot.didl).toContain('id="radio:lossless"');
      expect(radioRoot.didl).toContain('id="radio:genres"');

      const radioAll = await browseSoap('radio:all');
      expect(radioAll.totalMatches).toBe(2);
      expect(radioAll.didl).toContain(`/dlna/radio/${favStation.id}.flac`);
      expect(radioAll.didl).toContain(`/dlna/radio/${mp3Station.id}.mp3`);

      const radioLossless = await browseSoap('radio:lossless');
      expect(radioLossless.totalMatches).toBe(1);
      expect(radioLossless.didl).toContain(`/dlna/radio/${favStation.id}.flac`);

      const radioFav = await browseSoap('radio:favorites');
      expect(radioFav.totalMatches).toBe(1);
      expect(radioFav.didl).toContain('object.item.audioItem.audioBroadcast');
      expect(radioFav.didl).toContain(`/dlna/radio/${favStation.id}.flac`);
      expect(radioFav.didl).toContain('DLNA.ORG_OP=00');
      // Critical Devialet / UPnP renderer rule: NO size= or duration= on infinite live broadcasts
      expect(radioFav.didl).not.toContain(' size=');
      expect(radioFav.didl).not.toContain(' duration=');

      const radioGenres = await browseSoap('radio:genres');
      expect(radioGenres.totalMatches).toBe(2);
      const genreIdMatch = /<container id="(radio:genre:[^"]+)"/i.exec(
        radioGenres.didl,
      );
      expect(genreIdMatch?.[1]).toBeTruthy();
      const firstGenreItems = await browseSoap(genreIdMatch?.[1] ?? '');
      expect(firstGenreItems.totalMatches).toBe(1);

      const stationMeta = await browseSoap(
        `radio:station:${favStation.id}`,
        'BrowseMetadata',
      );
      expect(stationMeta.numberReturned).toBe(1);
      expect(stationMeta.didl).toContain('FIP Lossless &amp; Chill');
      expect(stationMeta.didl).toContain('DLNA.ORG_OP=00');

      // Ephemeral live HTTP relay test (update station directly in DB/patch to test .pls + 302 -> audio)
      // Wait: POST/PATCH validates URL synchronously; update via SQLite for test server loopback URL,
      // and verify redirect to blocked port 9 fails SSRF!
      activeDb
        .prepare(
          'UPDATE internet_radio_stations SET stream_url = ? WHERE id = ?',
        )
        .run(
          `http://127.0.0.1:${String(upstreamPort)}/playlist.pls`,
          favStation.id,
        );

      // 1. Instant HEAD probe without touching upstream
      const headRes = await app.inject({
        method: 'HEAD',
        url: `/dlna/radio/${favStation.id}.flac`,
      });
      expect(headRes.statusCode).toBe(200);
      expect(headRes.headers['content-type']).toBe('audio/flac');
      expect(headRes.headers['transfermode.dlna.org']).toBe('Streaming');
      expect(headRes.headers['contentfeatures.dlna.org']).toContain(
        'DLNA.ORG_OP=00',
      );
      expect(headRes.headers['accept-ranges']).toBe('none');
      expect(upstreamHitCount).toBe(0);

      // 2. DLNA LAN-only enforcement
      const wanBlocked = await app.inject({
        method: 'GET',
        url: `/dlna/radio/${favStation.id}.flac`,
        remoteAddress: '198.51.100.1',
      });
      expect(wanBlocked.statusCode).toBe(403);

      // 3. GET DLNA relay resolves .pls -> 302 -> audio frames
      const dlnaStreamRes = await app.inject({
        method: 'GET',
        url: `/dlna/radio/${favStation.id}.flac`,
      });
      expect(dlnaStreamRes.statusCode).toBe(200);
      expect(dlnaStreamRes.headers['content-type']).toBe('audio/flac');
      expect(dlnaStreamRes.headers['transfermode.dlna.org']).toBe('Streaming');
      expect(dlnaStreamRes.rawPayload).toEqual(upstreamBytes);
      expect(upstreamHitCount).toBe(3);

      // 4. Web authenticated radio stream endpoint
      const unauthWebStream = await app.inject({
        method: 'GET',
        url: `/api/v1/radio-stations/${favStation.id}/stream`,
      });
      expect(unauthWebStream.statusCode).toBe(401);

      const webStreamRes = await app.inject({
        method: 'GET',
        url: `/api/v1/radio-stations/${favStation.id}/stream`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(webStreamRes.statusCode).toBe(200);
      expect(webStreamRes.rawPayload).toEqual(upstreamBytes);

      // 5. Redirect hop pointing to blocked internal address fails SSRF guard cleanly (400)
      activeDb
        .prepare(
          'UPDATE internet_radio_stations SET stream_url = ? WHERE id = ?',
        )
        .run(
          `http://127.0.0.1:${String(upstreamPort)}/redirect-private`,
          mp3Station.id,
        );
      const ssrfRedirectRes = await app.inject({
        method: 'GET',
        url: `/dlna/radio/${mp3Station.id}.mp3`,
      });
      expect(ssrfRedirectRes.statusCode).toBe(400);

      // 6. Delete station
      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/radio-stations/${mp3Station.id}`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(delRes.statusCode).toBe(200);
      expect(delRes.json().deleted).toBe(true);
    } finally {
      await app.close();
    }
  });
});
