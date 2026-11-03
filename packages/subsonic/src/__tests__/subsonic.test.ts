import { describe, expect, it } from 'vitest';
import {
  decodeSubsonicPassword,
  groupArtistsByIndex,
  serializeSubsonicError,
  serializeSubsonicResponse,
  SUBSONIC_API_VERSION,
  SubsonicProtocolError,
} from '../index.js';

describe('@sonora/subsonic serializer & helpers', () => {
  it('decodes plain and enc:<hex> OpenSubsonic passwords', () => {
    expect(decodeSubsonicPassword('correct-horse')).toBe('correct-horse');
    const hex = Buffer.from('S0nora!Pass#2026', 'utf8').toString('hex');
    expect(decodeSubsonicPassword(`enc:${hex}`)).toBe('S0nora!Pass#2026');
  });

  it('rejects malformed enc:<hex> passwords with Subsonic code 40', () => {
    expect(() => decodeSubsonicPassword('enc:not-hex!')).toThrowError(
      SubsonicProtocolError,
    );
  });

  it('serializes OpenSubsonic JSON and JSONP envelopes', () => {
    const jsonRes = serializeSubsonicResponse(
      {
        openSubsonicExtensions: [
          { name: 'apiKeyAuthentication', versions: [1] },
        ],
      },
      { format: 'json', serverName: 'Sonora', serverVersion: '0.1.0' },
    );

    expect(jsonRes.contentType).toContain('application/json');
    const parsed = JSON.parse(jsonRes.body) as {
      'subsonic-response': {
        status: string;
        version: string;
        type: string;
        openSubsonic: boolean;
        openSubsonicExtensions: Array<{ name: string; versions: number[] }>;
      };
    };
    expect(parsed['subsonic-response'].status).toBe('ok');
    expect(parsed['subsonic-response'].version).toBe(SUBSONIC_API_VERSION);
    expect(parsed['subsonic-response'].type).toBe('sonora');
    expect(parsed['subsonic-response'].openSubsonic).toBe(true);
    expect(parsed['subsonic-response'].openSubsonicExtensions).toEqual([
      { name: 'apiKeyAuthentication', versions: [1] },
    ]);

    const jsonpRes = serializeSubsonicResponse(
      {},
      { format: 'jsonp', callback: 'myCb' },
    );
    expect(jsonpRes.contentType).toContain('application/javascript');
    expect(jsonpRes.body.startsWith('myCb(')).toBe(true);
  });

  it('serializes OpenSubsonic XML responses and errors', () => {
    const xmlRes = serializeSubsonicResponse(
      {
        license: { valid: true },
      },
      { format: 'xml', serverName: 'Sonora', serverVersion: '0.1.0' },
    );

    expect(xmlRes.contentType).toContain('application/xml');
    expect(xmlRes.body).toContain('<subsonic-response');
    expect(xmlRes.body).toContain('status="ok"');
    expect(xmlRes.body).toContain('openSubsonic="true"');
    expect(xmlRes.body).toContain('<license valid="true"/>');

    const errRes = serializeSubsonicError(
      41,
      'Token authentication not supported',
      { format: 'xml' },
    );
    expect(errRes.body).toContain('status="failed"');
    expect(errRes.body).toContain(
      '<error code="41" message="Token authentication not supported"/>',
    );
  });

  it('groups artists alphabetically while stripping leading ignored articles', () => {
    const grouped = groupArtistsByIndex([
      { id: '1', name: 'The Beatles', albumCount: 2 },
      { id: '2', name: 'Bicep', albumCount: 1 },
      { id: '3', name: '100 gecs', albumCount: 1 },
    ]);

    expect(grouped).toEqual([
      {
        name: '#',
        artist: [{ id: '3', name: '100 gecs', albumCount: 1 }],
      },
      {
        name: 'B',
        artist: [
          { id: '2', name: 'Bicep', albumCount: 1 },
          { id: '1', name: 'The Beatles', albumCount: 2 },
        ],
      },
    ]);
  });
});
