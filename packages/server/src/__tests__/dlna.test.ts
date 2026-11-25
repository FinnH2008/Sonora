import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { writeSyntheticAudioFile } from '@sonora/scanner';
import { buildServer } from '../app.js';
import { SESSION_COOKIE_NAME } from '../auth.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';
import { detectPrimaryLanIpv4 } from '../dlna.js';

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

function buildSearchSoapBody(
  searchCriteria: string,
  containerId = '0',
): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">',
    '  <s:Body>',
    '    <u:Search xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">',
    `      <ContainerID>${containerId}</ContainerID>`,
    `      <SearchCriteria>${searchCriteria}</SearchCriteria>`,
    '      <Filter>*</Filter>',
    '      <StartingIndex>0</StartingIndex>',
    '      <RequestedCount>100</RequestedCount>',
    '      <SortCriteria></SortCriteria>',
    '    </u:Search>',
    '  </s:Body>',
    '</s:Envelope>',
  ].join('\n');
}

describe('DLNA / UPnP MediaServer & File-Type Filtering Tests', () => {
  let activeDb: SqliteDatabase | undefined;
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    if (activeDb) {
      activeDb.close();
      activeDb = undefined;
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 50,
        });
      }
    }
  });

  it('serves UPnP device XML, filters DLNA ContentDirectory by file type (FLAC/WAV), streams lossless byte ranges, and enforces LAN-only & admin live controls', async () => {
    const mediaRoot = makeTempDir('sonora-dlna-media-');
    const coverCacheDir = makeTempDir('sonora-dlna-covers-');
    const transcodeCacheDir = makeTempDir('sonora-dlna-tc-');
    const stagingDir = makeTempDir('sonora-dlna-stage-');

    const crystalDir = path.join(mediaRoot, 'Alpha Waves', 'Crystal Lake');
    fs.mkdirSync(crystalDir, { recursive: true });

    // Generate genuine CC0 cover JPEG in album folder
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x1e293b:s=64x64',
        '-frames:v',
        '1',
        path.join(crystalDir, 'cover.jpg'),
      ],
      { stdio: 'ignore' },
    );

    // 1) FLAC track inside Alpha Waves / Crystal Lake
    const stageWav = path.join(stagingDir, 'pure-sine.wav');
    writeSyntheticAudioFile(stageWav, {
      title: 'Pure Sine',
      artists: ['Alpha Waves'],
      albumArtist: 'Alpha Waves',
      album: 'Crystal Lake',
      trackNumber: 1,
      discNumber: 1,
      year: 2025,
      genres: ['Ambient'],
      durationMs: 350,
      frequencyHz: 440,
      pulseBpm: 120,
    });
    const flacTarget = path.join(crystalDir, '01 - Pure Sine.flac');
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-i',
        stageWav,
        '-metadata',
        'title=Pure Sine',
        '-metadata',
        'artist=Alpha Waves',
        '-metadata',
        'album_artist=Alpha Waves',
        '-metadata',
        'album=Crystal Lake',
        '-metadata',
        'track=1',
        '-metadata',
        'genre=Ambient',
        '-c:a',
        'flac',
        flacTarget,
      ],
      { stdio: 'ignore' },
    );

    // 2) WAV track in the SAME album & artist so per-codec album/artist separation is tested
    writeSyntheticAudioFile(path.join(crystalDir, '02 - Mixed Format.wav'), {
      title: 'Mixed Format',
      artists: ['Alpha Waves'],
      albumArtist: 'Alpha Waves',
      album: 'Crystal Lake',
      trackNumber: 2,
      discNumber: 1,
      year: 2025,
      genres: ['Ambient'],
      durationMs: 350,
      frequencyHz: 528,
      pulseBpm: 120,
    });

    // 3) WAV track in a distinct artist & album
    writeSyntheticAudioFile(
      path.join(mediaRoot, 'Beta Echo', 'Raw Tape', '01 - Analog Pulse.wav'),
      {
        title: 'Analog Pulse',
        artists: ['Beta Echo'],
        albumArtist: 'Beta Echo',
        album: 'Raw Tape',
        trackNumber: 1,
        discNumber: 1,
        year: 2025,
        genres: ['Electronic'],
        durationMs: 400,
        frequencyHz: 660,
        pulseBpm: 128,
      },
    );

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'true',
      DLNA_LAN_ONLY: 'true',
      DLNA_FRIENDLY_NAME: 'Sonora HiFi DLNA',
      DLNA_SSDP_PORT: '0',
    });

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);
    const repos = createRepositories(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      // Bootstrap admin & scan
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'dlnaadmin',
          password: 'DlnaAdminPassword!2026',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const adminCookie =
        extractCookieValue(
          setupRes.headers['set-cookie'],
          SESSION_COOKIE_NAME,
        ) ?? '';

      const createLibRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/libraries',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          name: 'HiRes Archive',
          rootPath: mediaRoot,
        },
      });
      expect(createLibRes.statusCode).toBe(201);
      const libraryId = (createLibRes.json() as { library: { id: string } })
        .library.id;

      const scanRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/libraries/${libraryId}/scan`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { waitForCompletion: true },
      });
      expect(scanRes.statusCode).toBe(200);
      expect(scanRes.json().scanRun.tracksAdded).toBe(3);

      // 1. REST /api/v1/codecs + ?codec= filtering
      const codecsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/codecs',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(codecsRes.statusCode).toBe(200);
      const codecsBody = codecsRes.json() as {
        codecs: Array<{
          codec: string;
          trackCount: number;
          albumCount: number;
        }>;
      };
      expect(
        codecsBody.codecs.find((c) => c.codec === 'flac')?.trackCount,
      ).toBe(1);
      expect(codecsBody.codecs.find((c) => c.codec === 'wav')?.trackCount).toBe(
        2,
      );

      const flacTracksRes = await app.inject({
        method: 'GET',
        url: '/api/v1/tracks?codec=flac',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(flacTracksRes.statusCode).toBe(200);
      const flacTracks = flacTracksRes.json().items as Array<{
        id: string;
        title: string;
        codec: string;
        albumId: string | null;
        primaryArtistId: string | null;
      }>;
      expect(flacTracks).toHaveLength(1);
      expect(flacTracks[0]?.title).toBe('Pure Sine');

      const flacTrack = flacTracks[0];
      if (!flacTrack || !flacTrack.albumId) {
        throw new Error('Expected FLAC track and albumId');
      }

      const wavTracksRes = await app.inject({
        method: 'GET',
        url: '/api/v1/tracks?codec=wav',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(wavTracksRes.statusCode).toBe(200);
      const wavTracks = wavTracksRes.json().items as Array<{
        id: string;
        title: string;
        codec: string;
      }>;
      expect(wavTracks).toHaveLength(2);
      const mixedWavTrack = wavTracks.find((t) => t.title === 'Mixed Format');
      if (!mixedWavTrack) {
        throw new Error('Expected Mixed Format WAV track');
      }

      const wavArtistsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/artists?codec=wav',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(wavArtistsRes.statusCode).toBe(200);
      expect(wavArtistsRes.json().items.length).toBe(2);

      // 2. UPnP Device Description & SCPDs
      const deviceRes = await app.inject({
        method: 'GET',
        url: '/dlna/device.xml',
      });
      expect(deviceRes.statusCode).toBe(200);
      expect(deviceRes.headers['content-type']).toContain('text/xml');
      expect(deviceRes.body).toContain(
        'urn:schemas-upnp-org:device:MediaServer:1',
      );
      expect(deviceRes.body).toContain('Sonora HiFi DLNA');
      expect(deviceRes.body).toContain('DMS-1.50');
      expect(deviceRes.body).toContain('ContentDirectory:1');
      expect(deviceRes.body).toContain('ConnectionManager:1');

      const scpdCdRes = await app.inject({
        method: 'GET',
        url: '/dlna/scpd/content-directory.xml',
      });
      expect(scpdCdRes.statusCode).toBe(200);
      expect(scpdCdRes.body).toContain('<name>Browse</name>');

      const scpdCmRes = await app.inject({
        method: 'GET',
        url: '/dlna/scpd/connection-manager.xml',
      });
      expect(scpdCmRes.statusCode).toBe(200);
      expect(scpdCmRes.body).toContain('<name>GetProtocolInfo</name>');

      // 3. ConnectionManager GetProtocolInfo
      const protoRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/connection-manager',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ConnectionManager:1#GetProtocolInfo"',
        },
        payload:
          '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetProtocolInfo xmlns:u="urn:schemas-upnp-org:service:ConnectionManager:1"/></s:Body></s:Envelope>',
      });
      expect(protoRes.statusCode).toBe(200);
      expect(protoRes.body).toContain('audio/flac');
      expect(protoRes.body).toContain('audio/wav');

      // 4. ContentDirectory Browse Root ('0') -> 'by-format' is first
      const rootBrowseRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody('0'),
      });
      expect(rootBrowseRes.statusCode).toBe(200);
      const rootParsed = extractSoapResultDidl(rootBrowseRes.body);
      expect(rootParsed.numberReturned).toBe(9);
      const firstContainerMatch = /<container id="([^"]+)"/.exec(
        rootParsed.didl,
      );
      expect(firstContainerMatch?.[1]).toBe('by-format');
      expect(rootParsed.didl).toContain('<dc:title>Nach Dateityp</dc:title>');

      // 5. Browse 'by-format' -> lists format:flac and format:wav
      const byFormatRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody('by-format'),
      });
      expect(byFormatRes.statusCode).toBe(200);
      const byFormatParsed = extractSoapResultDidl(byFormatRes.body);
      expect(byFormatParsed.didl).toContain('id="format:flac"');
      expect(byFormatParsed.didl).toContain('id="format:wav"');

      // 6. Browse format:flac:tracks -> strictly FLAC tracks
      const flacBrowseRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody('format:flac:tracks'),
      });
      expect(flacBrowseRes.statusCode).toBe(200);
      const flacBrowseParsed = extractSoapResultDidl(flacBrowseRes.body);
      expect(flacBrowseParsed.totalMatches).toBe(1);
      expect(flacBrowseParsed.didl).toContain('Pure Sine');
      expect(flacBrowseParsed.didl).toContain('.flac');
      expect(flacBrowseParsed.didl).not.toContain('Mixed Format');
      expect(flacBrowseParsed.didl).not.toContain('Analog Pulse');

      // 7. Browse format:wav:tracks -> strictly WAV tracks
      const wavBrowseRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody('format:wav:tracks'),
      });
      expect(wavBrowseRes.statusCode).toBe(200);
      const wavBrowseParsed = extractSoapResultDidl(wavBrowseRes.body);
      expect(wavBrowseParsed.totalMatches).toBe(2);
      expect(wavBrowseParsed.didl).toContain('Mixed Format');
      expect(wavBrowseParsed.didl).toContain('Analog Pulse');
      expect(wavBrowseParsed.didl).not.toContain('Pure Sine');

      // 8. Browse format:flac:album:<crystalLakeId> -> ONLY FLAC track of that album
      const flacAlbumRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody(`format:flac:album:${flacTrack.albumId}`),
      });
      expect(flacAlbumRes.statusCode).toBe(200);
      const flacAlbumParsed = extractSoapResultDidl(flacAlbumRes.body);
      expect(flacAlbumParsed.totalMatches).toBe(1);
      expect(flacAlbumParsed.didl).toContain('Pure Sine');
      expect(flacAlbumParsed.didl).not.toContain('Mixed Format');

      // 9. Browse format:wav:artist:<alphaId> -> ONLY WAV track of that artist
      const alphaArtistId = flacTrack.primaryArtistId;
      if (!alphaArtistId) {
        throw new Error('Expected primaryArtistId on FLAC track');
      }
      const wavArtistRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody(`format:wav:artist:${alphaArtistId}`),
      });
      expect(wavArtistRes.statusCode).toBe(200);
      const wavArtistParsed = extractSoapResultDidl(wavArtistRes.body);
      expect(wavArtistParsed.totalMatches).toBe(1);
      expect(wavArtistParsed.didl).toContain('Mixed Format');
      expect(wavArtistParsed.didl).not.toContain('Pure Sine');

      // 10. UPnP Search with res@protocolInfo contains "flac"
      const searchRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Search"',
        },
        payload: buildSearchSoapBody(
          '(upnp:class derivedfrom "object.item.audioItem" and res@protocolInfo contains "flac")',
        ),
      });
      expect(searchRes.statusCode).toBe(200);
      const searchParsed = extractSoapResultDidl(searchRes.body);
      expect(searchParsed.totalMatches).toBe(1);
      expect(searchParsed.didl).toContain('Pure Sine');
      expect(searchParsed.didl).not.toContain('Analog Pulse');

      // 11. Direct DLNA audio stream (FLAC 200 + WAV 206 Byte Range) & cover
      const flacStreamRes = await app.inject({
        method: 'GET',
        url: `/dlna/stream/${flacTrack.id}.flac`,
      });
      expect(flacStreamRes.statusCode).toBe(200);
      expect(flacStreamRes.headers['transfermode.dlna.org']).toBe('Streaming');
      expect(
        String(flacStreamRes.headers['contentfeatures.dlna.org'] ?? ''),
      ).toContain('DLNA.ORG_OP=01');
      expect(flacStreamRes.headers['content-type']).toContain('audio/flac');

      const wavRangeRes = await app.inject({
        method: 'GET',
        url: `/dlna/stream/${mixedWavTrack.id}.wav`,
        headers: { range: 'bytes=0-63' },
      });
      expect(wavRangeRes.statusCode).toBe(206);
      expect(wavRangeRes.headers['content-range']).toMatch(/^bytes 0-63\/\d+$/);
      expect(wavRangeRes.rawPayload.length).toBe(64);

      const coverRes = await app.inject({
        method: 'GET',
        url: `/dlna/cover/${flacTrack.albumId}.jpg`,
      });
      expect(coverRes.statusCode).toBe(200);
      expect(String(coverRes.headers['content-type'] ?? '')).toMatch(
        /^image\/(jpeg|webp|png)/,
      );

      // 12. LAN-only client guard rejects public IPv4 clients
      const wanBlockedRes = await app.inject({
        method: 'GET',
        url: '/dlna/device.xml',
        remoteAddress: '8.8.8.8',
      });
      expect(wanBlockedRes.statusCode).toBe(403);

      // 13. Admin DLNA status & live settings update (disable -> 404, re-enable + rename -> 200)
      const adminStatusRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/dlna/status',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
      });
      expect(adminStatusRes.statusCode).toBe(200);
      expect(adminStatusRes.json().enabled).toBe(true);
      expect(adminStatusRes.json().codecSummaries.length).toBe(2);

      const disableRes = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/dlna/settings',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { enabled: false },
      });
      expect(disableRes.statusCode).toBe(200);
      expect(disableRes.json().enabled).toBe(false);

      const disabledDeviceRes = await app.inject({
        method: 'GET',
        url: '/dlna/device.xml',
      });
      expect(disabledDeviceRes.statusCode).toBe(404);

      const reenableRes = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/dlna/settings',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: {
          enabled: true,
          lanOnly: true,
          friendlyName: 'Wohnzimmer DLNA',
        },
      });
      expect(reenableRes.statusCode).toBe(200);
      expect(reenableRes.json().friendlyName).toBe('Wohnzimmer DLNA');

      const renamedDeviceRes = await app.inject({
        method: 'GET',
        url: '/dlna/device.xml',
      });
      expect(renamedDeviceRes.statusCode).toBe(200);
      expect(renamedDeviceRes.body).toContain(
        '<friendlyName>Wohnzimmer DLNA</friendlyName>',
      );

      const auditEntries = repos.auditLog.listRecent(10);
      expect(
        auditEntries.some((e) => e.action === 'admin.dlna_settings_updated'),
      ).toBe(true);
    } finally {
      await app.close();
    }
  }, 15_000);

  it('satisfies VLC/libupnp HTTP/SOAP/GENA requirements, skips virtual NICs, and omits browser CSP/HSTS on /dlna/*', async () => {
    const mediaRoot = makeTempDir('sonora-dlna-vlc-media-');
    const coverCacheDir = makeTempDir('sonora-dlna-vlc-covers-');
    const transcodeCacheDir = makeTempDir('sonora-dlna-vlc-tc-');

    // 1. detectPrimaryLanIpv4 skips docker/bridge/veth/tailscale/wg virtual NICs
    const fakeNet: NodeJS.Dict<os.NetworkInterfaceInfo[]> = {
      lo: [
        {
          address: '127.0.0.1',
          netmask: '255.0.0.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: true,
          cidr: '127.0.0.1/8',
        },
      ],
      docker0: [
        {
          address: '172.17.0.1',
          netmask: '255.255.0.0',
          family: 'IPv4',
          mac: '02:42:00:00:00:01',
          internal: false,
          cidr: '172.17.0.1/16',
        },
      ],
      'br-deadbeef': [
        {
          address: '172.18.0.1',
          netmask: '255.255.0.0',
          family: 'IPv4',
          mac: '02:42:00:00:00:02',
          internal: false,
          cidr: '172.18.0.1/16',
        },
      ],
      tailscale0: [
        {
          address: '100.64.0.5',
          netmask: '255.192.0.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: false,
          cidr: '100.64.0.5/10',
        },
      ],
      enp3s0: [
        {
          address: '192.168.178.42',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: 'aa:bb:cc:dd:ee:ff',
          internal: false,
          cidr: '192.168.178.42/24',
        },
      ],
    };
    expect(detectPrimaryLanIpv4(fakeNet)).toBe('192.168.178.42');

    const config = parseEnvConfig({
      NODE_ENV: 'production',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      AUDIO_ANALYSIS_ENABLED: 'false',
      DLNA_ENABLED: 'true',
      DLNA_LAN_ONLY: 'true',
      DLNA_FRIENDLY_NAME: 'Sonora VLC Test',
      DLNA_SSDP_PORT: '0',
    });

    activeDb = createDatabase(':memory:');
    runMigrations(activeDb);

    const app = await buildServer({
      config,
      db: activeDb,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      // Production browser headers remain on /healthz, but are omitted on /dlna/*
      const healthRes = await app.inject({ method: 'GET', url: '/healthz' });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.headers['content-security-policy']).toBeDefined();
      expect(healthRes.headers['strict-transport-security']).toBeDefined();

      const deviceRes = await app.inject({
        method: 'GET',
        url: '/dlna/device.xml',
        headers: { host: '192.168.178.42:3000' },
      });
      expect(deviceRes.statusCode).toBe(200);
      expect(deviceRes.headers['content-type']).toBe(
        'text/xml; charset="utf-8"',
      );
      expect(deviceRes.headers.server).toContain('UPnP/1.0');
      expect(deviceRes.headers['content-security-policy']).toBeUndefined();
      expect(deviceRes.headers['strict-transport-security']).toBeUndefined();
      expect(deviceRes.headers['x-frame-options']).toBeUndefined();
      expect(deviceRes.body).toContain(
        '<URLBase>http://192.168.178.42:3000/</URLBase>',
      );

      // application/soap+xml + EXT + SERVER + quoted charset="utf-8"
      const soapPlusXmlRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'application/soap+xml; charset="utf-8"',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody('0'),
      });
      expect(soapPlusXmlRes.statusCode).toBe(200);
      expect(soapPlusXmlRes.headers['content-type']).toBe(
        'text/xml; charset="utf-8"',
      );
      expect(soapPlusXmlRes.headers.ext).toBe('');
      expect(soapPlusXmlRes.headers.server).toContain('UPnP/1.0');

      // Real HTTP socket check for GENA SUBSCRIBE / UNSUBSCRIBE
      await app.listen({ port: 0, host: '127.0.0.1' });
      const addr = app.server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Expected TCP address');
      }

      const sendRawHttp = (
        method: string,
        reqPath: string,
        headers: Record<string, string>,
      ): Promise<{
        statusCode: number | undefined;
        headers: http.IncomingHttpHeaders;
      }> =>
        new Promise((resolve, reject) => {
          const req = http.request(
            {
              hostname: '127.0.0.1',
              port: addr.port,
              path: reqPath,
              method,
              headers,
            },
            (res) => {
              res.resume();
              res.on('end', () => {
                resolve({ statusCode: res.statusCode, headers: res.headers });
              });
            },
          );
          req.on('error', reject);
          req.end();
        });

      const badSub = await sendRawHttp(
        'SUBSCRIBE',
        '/dlna/event/content-directory',
        {},
      );
      expect(badSub.statusCode).toBe(412);

      const subRes = await sendRawHttp(
        'SUBSCRIBE',
        '/dlna/event/content-directory',
        {
          CALLBACK: '<http://127.0.0.1:9999/upnp/callback>',
          NT: 'upnp:event',
          TIMEOUT: 'Second-900',
        },
      );
      expect(subRes.statusCode).toBe(200);
      expect(String(subRes.headers.sid ?? '')).toMatch(/^uuid:/);
      expect(subRes.headers.timeout).toBe('Second-900');
      expect(String(subRes.headers.server ?? '')).toContain('UPnP/1.0');

      const renewRes = await sendRawHttp(
        'SUBSCRIBE',
        '/dlna/event/content-directory',
        {
          SID: String(subRes.headers.sid),
          TIMEOUT: 'Second-1800',
        },
      );
      expect(renewRes.statusCode).toBe(200);
      expect(renewRes.headers.timeout).toBe('Second-1800');

      const unsubRes = await sendRawHttp(
        'UNSUBSCRIBE',
        '/dlna/event/content-directory',
        {
          SID: String(subRes.headers.sid),
        },
      );
      expect(unsubRes.statusCode).toBe(200);

      const cmSubRes = await sendRawHttp(
        'SUBSCRIBE',
        '/dlna/event/connection-manager',
        {
          CALLBACK: '<http://127.0.0.1:9999/upnp/cm>',
          NT: 'upnp:event',
        },
      );
      expect(cmSubRes.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  }, 15_000);
});
