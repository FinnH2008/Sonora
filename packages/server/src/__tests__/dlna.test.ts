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

      // 4. ContentDirectory Browse Root ('0') -> exact 7 branches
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
      expect(rootParsed.numberReturned).toBe(7);
      expect(rootParsed.totalMatches).toBe(7);
      const rootIds = Array.from(
        rootParsed.didl.matchAll(/<container id="([^"]+)"/g),
      ).map((m) => m[1]);
      expect(rootIds).toEqual([
        'root:playlists',
        'root:lossless',
        'root:quality',
        'root:flags',
        'root:dj',
        'root:folders',
        'root:radio',
      ]);
      expect(rootParsed.didl).toContain('<dc:title>1. Playlists</dc:title>');
      expect(rootParsed.didl).toContain(
        '<dc:title>2. Lossless Archiv</dc:title>',
      );
      expect(rootParsed.didl).toContain(
        '<dc:title>6. Ordnerstruktur</dc:title>',
      );
      expect(rootParsed.didl).toContain(
        '<dc:title>7. Internet-Radio</dc:title>',
      );

      // 5. Browse 'root:lossless' -> lists Alben, Interpreten, Genres, Alle Tracks A-Z
      const losslessBranchRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody('root:lossless'),
      });
      expect(losslessBranchRes.statusCode).toBe(200);
      const losslessBranchParsed = extractSoapResultDidl(
        losslessBranchRes.body,
      );
      expect(losslessBranchParsed.totalMatches).toBe(4);
      expect(losslessBranchParsed.didl).toContain('id="lossless:albums"');
      expect(losslessBranchParsed.didl).toContain('id="lossless:artists"');
      expect(losslessBranchParsed.didl).toContain('id="lossless:genres"');
      expect(losslessBranchParsed.didl).toContain('id="lossless:tracks"');

      // 6. Browse lossless:tracks -> includes FLAC & WAV tracks alphabetically
      const losslessTracksRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody('lossless:tracks'),
      });
      expect(losslessTracksRes.statusCode).toBe(200);
      const losslessTracksParsed = extractSoapResultDidl(
        losslessTracksRes.body,
      );
      expect(losslessTracksParsed.totalMatches).toBe(3);
      expect(losslessTracksParsed.didl).toContain('Pure Sine');
      expect(losslessTracksParsed.didl).toContain('.flac');
      expect(losslessTracksParsed.didl).toContain('Mixed Format');
      expect(losslessTracksParsed.didl).toContain('Analog Pulse');

      // 7. Browse lossless:album:<crystalLakeId> -> Crystal Lake tracks
      const losslessAlbumRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody(`lossless:album:${flacTrack.albumId}`),
      });
      expect(losslessAlbumRes.statusCode).toBe(200);
      const losslessAlbumParsed = extractSoapResultDidl(losslessAlbumRes.body);
      expect(losslessAlbumParsed.totalMatches).toBe(2);
      expect(losslessAlbumParsed.didl).toContain('Pure Sine');
      expect(losslessAlbumParsed.didl).toContain('Mixed Format');

      // 8. Browse lossless:artist:<alphaId> -> Crystal Lake album for Alpha Waves
      const alphaArtistId = flacTrack.primaryArtistId;
      if (!alphaArtistId) {
        throw new Error('Expected primaryArtistId on FLAC track');
      }
      const losslessArtistRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'text/xml; charset=utf-8',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody(`lossless:artist:${alphaArtistId}`),
      });
      expect(losslessArtistRes.statusCode).toBe(200);
      const losslessArtistParsed = extractSoapResultDidl(
        losslessArtistRes.body,
      );
      expect(losslessArtistParsed.totalMatches).toBe(1);
      expect(losslessArtistParsed.didl).toContain('Crystal Lake');

      // 9. UPnP Search within root:lossless with res@protocolInfo contains "flac"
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
          'root:lossless',
        ),
      });
      expect(searchRes.statusCode).toBe(200);
      const searchParsed = extractSoapResultDidl(searchRes.body);
      expect(searchParsed.totalMatches).toBe(1);
      expect(searchParsed.didl).toContain('Pure Sine');
      expect(searchParsed.didl).not.toContain('Analog Pulse');

      // 11. Direct DLNA audio stream (HEAD + FLAC 200 + WAV 206 Byte Range) & cover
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

      const flacHeadRes = await app.inject({
        method: 'HEAD',
        url: `/dlna/stream/${flacTrack.id}.flac`,
      });
      expect(flacHeadRes.statusCode).toBe(200);
      expect(flacHeadRes.headers['accept-ranges']).toBe('bytes');
      expect(flacHeadRes.headers['transfermode.dlna.org']).toBe('Streaming');
      expect(Number(flacHeadRes.headers['content-length'] ?? '0')).toBe(
        flacStreamRes.rawPayload.length,
      );
      expect(
        Number(flacHeadRes.headers['content-length'] ?? '0'),
      ).toBeGreaterThan(0);
      expect(flacHeadRes.rawPayload.length).toBe(0);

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

      const coverHeadRes = await app.inject({
        method: 'HEAD',
        url: `/dlna/cover/${flacTrack.albumId}.jpg`,
      });
      expect(coverHeadRes.statusCode).toBe(200);
      expect(Number(coverHeadRes.headers['content-length'] ?? '0')).toBe(
        coverRes.rawPayload.length,
      );
      expect(coverHeadRes.rawPayload.length).toBe(0);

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
      expect(deviceRes.body).toContain(
        '<dlna:X_DLNADOC>DMS-1.50</dlna:X_DLNADOC>',
      );
      expect(deviceRes.body).toContain('<url>/dlna/icon.png</url>');

      const iconRes = await app.inject({
        method: 'GET',
        url: '/dlna/icon.png',
      });
      expect(iconRes.statusCode).toBe(200);
      expect(iconRes.headers['content-type']).toBe('image/png');
      expect(iconRes.rawPayload.subarray(0, 4)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      );

      // application/soap+xml + EXT + SERVER + quoted charset="utf-8" + literal quotes in <Result>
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
      expect(soapPlusXmlRes.body).toContain('&lt;DIDL-Lite xmlns="');

      // Empty <ObjectID></ObjectID> defaults to root '0' and accepts fallback application/octet-stream
      const fallbackBrowseRes = await app.inject({
        method: 'POST',
        url: '/dlna/control/content-directory',
        headers: {
          'content-type': 'application/octet-stream',
          soapaction:
            '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
        },
        payload: buildBrowseSoapBody(''),
      });
      expect(fallbackBrowseRes.statusCode).toBe(200);
      expect(extractSoapResultDidl(fallbackBrowseRes.body).numberReturned).toBe(
        7,
      );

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

  it('serves all 6 ContentDirectory branches (Playlists, Lossless Archiv, Audio-Qualität, Flags & Status, DJ-Remixe, Ordnerstruktur)', async () => {
    const mediaRoot = makeTempDir('sonora-dlna-tree-media-');
    const coverCacheDir = makeTempDir('sonora-dlna-tree-covers-');
    const transcodeCacheDir = makeTempDir('sonora-dlna-tree-tc-');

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
      DLNA_FRIENDLY_NAME: 'Sonora 6-Branch DLNA',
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
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: {
          username: 'dlnaadmin2',
          password: 'DlnaAdminPassword!2026',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const adminCookie =
        extractCookieValue(
          setupRes.headers['set-cookie'],
          SESSION_COOKIE_NAME,
        ) ?? '';
      const adminUser = repos.users.findUserByUsername('dlnaadmin2');
      if (!adminUser) {
        throw new Error('Expected admin user');
      }

      const lib = repos.libraries.createLibrary({
        name: 'Audiophile Vault',
        rootPath: mediaRoot,
      });

      const subDir = path.join(mediaRoot, 'Masters');
      fs.mkdirSync(subDir, { recursive: true });
      const dsdFilePath = path.join(subDir, 'master.dsf');
      fs.writeFileSync(dsdFilePath, Buffer.from('DSD Test Master Header'));

      const artist = repos.catalog.upsertArtist({ name: 'Reference Artist' });
      const djArtist = repos.catalog.upsertArtist({ name: 'Club Producer' });
      const hifiAlbum = repos.catalog.upsertAlbum({
        title: 'Studio Reference',
        albumArtistId: artist.id,
        releaseYear: 2025,
      });
      const djAlbum = repos.catalog.upsertAlbum({
        title: 'Club Tools',
        albumArtistId: djArtist.id,
        releaseYear: 2025,
      });

      const dsdTrack = repos.catalog.upsertTrack({
        libraryId: lib.id,
        albumId: hifiAlbum.id,
        primaryArtistId: artist.id,
        title: '01 DSD Reference',
        durationMs: 200_000,
        filePath: 'Masters/master.dsf',
        fileSizeBytes: 22,
        fileMtimeMs: 1,
        fileHashSha256: 'hash_dsd',
        codec: 'wav',
        container: 'DSF',
        sampleRateHz: 2822400,
        bitsPerSample: 1,
        channels: 2,
        mbid: 'mb-dsd-1',
      });
      const hiresTrack = repos.catalog.upsertTrack({
        libraryId: lib.id,
        albumId: hifiAlbum.id,
        primaryArtistId: artist.id,
        title: '02 HiRes 96k',
        durationMs: 200_000,
        filePath: 'hires.flac',
        fileSizeBytes: 1024,
        fileMtimeMs: 1,
        fileHashSha256: 'hash_hires',
        codec: 'flac',
        container: 'FLAC',
        sampleRateHz: 96000,
        bitsPerSample: 24,
        channels: 2,
        mbid: 'mb-hires-1',
      });
      const cdTrack = repos.catalog.upsertTrack({
        libraryId: lib.id,
        albumId: hifiAlbum.id,
        primaryArtistId: artist.id,
        title: '03 CD Glass Master',
        durationMs: 180_000,
        filePath: 'cd.flac',
        fileSizeBytes: 1024,
        fileMtimeMs: 1,
        fileHashSha256: 'hash_cd',
        codec: 'flac',
        container: 'FLAC',
        sampleRateHz: 44100,
        bitsPerSample: 16,
        channels: 2,
        mbid: null,
      });
      repos.catalog.upsertTrack({
        libraryId: lib.id,
        albumId: hifiAlbum.id,
        primaryArtistId: artist.id,
        title: '04 Portable MP3',
        durationMs: 180_000,
        filePath: 'portable.mp3',
        fileSizeBytes: 512,
        fileMtimeMs: 1,
        fileHashSha256: 'hash_mp3',
        codec: 'mp3',
        container: 'MPEG',
        bitrateKbps: 320,
        sampleRateHz: 44100,
        channels: 2,
        mbid: 'mb-mp3-1',
      });
      const upsampledTrack = repos.catalog.upsertTrack({
        libraryId: lib.id,
        albumId: hifiAlbum.id,
        primaryArtistId: artist.id,
        title: '05 Fake Lossless 16k Cutoff',
        durationMs: 180_000,
        filePath: 'fake-upsampled.flac',
        fileSizeBytes: 1024,
        fileMtimeMs: 1,
        fileHashSha256: 'hash_fake',
        codec: 'flac',
        container: 'FLAC',
        sampleRateHz: 44100,
        bitsPerSample: 16,
        channels: 2,
        mbid: 'mb-fake-1',
      });
      const djSlow = repos.catalog.upsertTrack({
        libraryId: lib.id,
        albumId: djAlbum.id,
        primaryArtistId: djArtist.id,
        title: '06 Sunset (Extended Mix)',
        durationMs: 240_000,
        filePath: 'dj-sunset.flac',
        fileSizeBytes: 1024,
        fileMtimeMs: 1,
        fileHashSha256: 'hash_djslow',
        codec: 'flac',
        container: 'FLAC',
        sampleRateHz: 44100,
        bitsPerSample: 16,
        channels: 2,
        isDjRemix: true,
        setTag: 'Warmup',
        mbid: 'mb-dj-1',
      });
      const djFast = repos.catalog.upsertTrack({
        libraryId: lib.id,
        albumId: djAlbum.id,
        primaryArtistId: djArtist.id,
        title: '07 Rush (VIP Remix)',
        durationMs: 240_000,
        filePath: 'dj-rush.flac',
        fileSizeBytes: 1024,
        fileMtimeMs: 1,
        fileHashSha256: 'hash_djfast',
        codec: 'flac',
        container: 'FLAC',
        sampleRateHz: 44100,
        bitsPerSample: 16,
        channels: 2,
        isDjRemix: true,
        setTag: 'Peak Time',
        mbid: 'mb-dj-2',
      });

      repos.catalog.setTrackGenres(hiresTrack.id, ['Jazz']);
      repos.catalog.setTrackGenres(djFast.id, ['Tech House']);

      repos.audioFeatures.upsertFeatures({
        trackId: upsampledTrack.id,
        fileHashSha256: upsampledTrack.fileHashSha256,
        spectralCutoffHz: 16000,
        isUpsampledSuspect: true,
      });
      repos.audioFeatures.upsertFeatures({
        trackId: djSlow.id,
        fileHashSha256: djSlow.fileHashSha256,
        bpm: 118,
      });
      repos.audioFeatures.upsertFeatures({
        trackId: djFast.id,
        fileHashSha256: djFast.fileHashSha256,
        bpm: 136,
      });

      repos.favorites.star({
        userId: adminUser.id,
        entityType: 'track',
        targetId: hiresTrack.id,
      });
      repos.ratings.setTrackRating(adminUser.id, cdTrack.id, 5);

      const plCreateRes = await app.inject({
        method: 'POST',
        url: '/api/v1/playlists',
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { name: 'Listening Room', isPublic: true },
      });
      expect(plCreateRes.statusCode).toBe(201);
      const playlistId = (plCreateRes.json() as { playlist: { id: string } })
        .playlist.id;
      const plAddRes = await app.inject({
        method: 'POST',
        url: `/api/v1/playlists/${playlistId}/tracks`,
        cookies: { [SESSION_COOKIE_NAME]: adminCookie },
        payload: { trackId: hiresTrack.id },
      });
      expect(plAddRes.statusCode).toBe(201);

      repos.smartPlaylists.createSmartPlaylist({
        ownerUserId: adminUser.id,
        name: 'Starred Audiophile',
        isPublic: true,
        rules: {
          version: 1,
          match: 'all',
          conditions: [{ field: 'isFavorite', operator: 'eq', value: true }],
          sortBy: 'title_asc',
          limit: 25,
        },
      });

      const soapBrowse = async (
        objectId: string,
        flag:
          'BrowseDirectChildren' | 'BrowseMetadata' = 'BrowseDirectChildren',
      ) => {
        const res = await app.inject({
          method: 'POST',
          url: '/dlna/control/content-directory',
          headers: {
            'content-type': 'text/xml; charset="utf-8"',
            soapaction:
              '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"',
          },
          payload: buildBrowseSoapBody(objectId, flag),
        });
        expect(res.statusCode).toBe(200);
        return extractSoapResultDidl(res.body);
      };

      // Root Metadata & Children
      const rootMeta = await soapBrowse('0', 'BrowseMetadata');
      expect(rootMeta.didl).toContain('childCount="7"');

      // 1. Playlists branch
      const plBranch = await soapBrowse('root:playlists');
      expect(plBranch.totalMatches).toBe(2);
      const appPls = await soapBrowse('playlists:app');
      expect(appPls.didl).toContain('Listening Room');
      const appPlTracks = await soapBrowse(`playlist:${playlistId}`);
      expect(appPlTracks.didl).toContain('02 HiRes 96k');

      const smartPls = await soapBrowse('playlists:smart');
      expect(smartPls.didl).toContain('id="smart:recent"');
      expect(smartPls.didl).toContain('id="smart:most-played"');
      expect(smartPls.didl).toContain('Starred Audiophile');
      const dbSmartMatch = /id="(smartdb:[^"]+)"/.exec(smartPls.didl);
      if (!dbSmartMatch?.[1]) {
        throw new Error('Expected smartdb container in smart playlists');
      }
      const smartDbTracks = await soapBrowse(dbSmartMatch[1]);
      expect(smartDbTracks.didl).toContain('02 HiRes 96k');

      // 2. Lossless Archiv branch (strict verified Hi-Fi only)
      const losslessTracks = await soapBrowse('lossless:tracks');
      expect(losslessTracks.totalMatches).toBe(3);
      expect(losslessTracks.didl).toContain('01 DSD Reference');
      expect(losslessTracks.didl).toContain('02 HiRes 96k');
      expect(losslessTracks.didl).toContain('03 CD Glass Master');
      expect(losslessTracks.didl).not.toContain('04 Portable MP3');
      expect(losslessTracks.didl).not.toContain('05 Fake Lossless 16k Cutoff');
      expect(losslessTracks.didl).not.toContain('06 Sunset (Extended Mix)');

      const losslessAlbums = await soapBrowse('lossless:albums');
      expect(losslessAlbums.totalMatches).toBe(1);
      expect(losslessAlbums.didl).toContain('Studio Reference');
      expect(losslessAlbums.didl).not.toContain('Club Tools');

      const losslessGenres = await soapBrowse('lossless:genres');
      expect(losslessGenres.didl).toContain('Jazz');
      expect(losslessGenres.didl).not.toContain('Tech House');

      // 3. Audio-Qualität branch & DSD .dsf stream
      const dsdList = await soapBrowse('qual:dsd');
      expect(dsdList.totalMatches).toBe(1);
      expect(dsdList.didl).toContain('01 DSD Reference');
      expect(dsdList.didl).toContain(`${dsdTrack.id}.dsf`);
      expect(dsdList.didl).toContain('audio/dsf');

      const hiresList = await soapBrowse('qual:hires');
      expect(hiresList.totalMatches).toBe(1);
      expect(hiresList.didl).toContain('02 HiRes 96k');

      const cdList = await soapBrowse('qual:cd');
      expect(cdList.didl).toContain('03 CD Glass Master');
      expect(cdList.didl).not.toContain('02 HiRes 96k');

      const lossyList = await soapBrowse('qual:lossy');
      expect(lossyList.totalMatches).toBe(1);
      expect(lossyList.didl).toContain('04 Portable MP3');

      const dsdStreamRes = await app.inject({
        method: 'GET',
        url: `/dlna/stream/${dsdTrack.id}.dsf`,
      });
      expect(dsdStreamRes.statusCode).toBe(200);
      expect(dsdStreamRes.headers['content-type']).toBe('audio/dsf');

      // 4. Flags & Status branch
      const favList = await soapBrowse('flag:fav');
      expect(favList.didl).toContain('02 HiRes 96k');
      expect(favList.didl).toContain('03 CD Glass Master');

      const unmatchedList = await soapBrowse('flag:unmatched');
      expect(unmatchedList.totalMatches).toBe(1);
      expect(unmatchedList.didl).toContain('03 CD Glass Master');

      const upsampledList = await soapBrowse('flag:upsampled');
      expect(upsampledList.totalMatches).toBe(1);
      expect(upsampledList.didl).toContain('05 Fake Lossless 16k Cutoff');

      // 5. DJ-Remixe & Edits branch
      const djBpmList = await soapBrowse('dj:bpm');
      expect(djBpmList.totalMatches).toBe(2);
      const sunsetIdx = djBpmList.didl.indexOf('06 Sunset (Extended Mix)');
      const rushIdx = djBpmList.didl.indexOf('07 Rush (VIP Remix)');
      expect(sunsetIdx).toBeGreaterThan(-1);
      expect(rushIdx).toBeGreaterThan(sunsetIdx);

      const djGenreContainer = await soapBrowse('dj:genre');
      expect(djGenreContainer.didl).toContain('Set-Tag: Warmup');
      expect(djGenreContainer.didl).toContain('Set-Tag: Peak Time');
      expect(djGenreContainer.didl).toContain('Tech House');

      // 6. Ordnerstruktur physical fallback
      const foldersRoot = await soapBrowse('root:folders');
      expect(foldersRoot.totalMatches).toBe(1);
      expect(foldersRoot.didl).toContain('Audiophile Vault');
      const libFolder = await soapBrowse(`folder:${lib.id}`);
      expect(libFolder.didl).toContain('Masters');
      expect(libFolder.didl).toContain('02 HiRes 96k');
    } finally {
      await app.close();
    }
  }, 15_000);
});
