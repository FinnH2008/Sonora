import type { UpnpRendererStatus } from '@sonora/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  describeSpeaker,
  SpeakerControls,
  VolumeRing,
} from '../features/remote/SpeakerParts.js';
import { SpeakerBody } from '../features/remote/SpeakerBody.js';
import { SPEAKER_STYLE_LIST } from '../features/remote/speaker-styles.js';
import {
  dragVolume,
  ringPoint,
  volumeFromOffset,
} from '../features/remote/volume-ring.js';

const MAKERS =
  /devialet|phantom|teufel|yamaha|musiccast|wiim|denon|marantz|heos|sonos/i;

const device = {
  id: 'dev-1',
  udn: 'uuid:dev-1',
  friendlyName: 'Wohnzimmer',
  manufacturer: null,
  modelName: null,
  modelDescription: null,
  modelNumber: null,
  ipAddress: '192.168.178.42',
  profile: 'generic-hifi' as const,
  profileLabel: 'Standard',
  supportsVolume: true,
  supportsMute: true,
  supportsSeek: true,
  iconUrl: null,
  lastSeenAt: '2026-12-01T20:00:00.000Z',
};

const status: UpnpRendererStatus = {
  rendererId: 'dev-1',
  transportState: 'PLAYING',
  volume: 60,
  muted: false,
  positionSec: 42,
  durationSec: 240,
  currentTitle: 'Mitternacht',
  currentArtist: 'Nordlicht',
  currentAlbum: null,
  currentArtUrl: null,
  currentUri: null,
  queueIndex: 0,
  queueLength: 5,
  updatedAt: '2026-12-01T20:00:00.000Z',
};

function controls(
  devicePatch: Partial<typeof device> = {},
  statusPatch: Partial<UpnpRendererStatus> = {},
): string {
  return renderToStaticMarkup(
    createElement(SpeakerControls, {
      device: { ...device, ...devicePatch },
      status: { ...status, ...statusPatch },
      statusAtMs: Date.now(),
      onCommand: () => {},
    }),
  );
}

describe('Fernbedienung', () => {
  it('übersetzt Fingerposition und Lautstärke ineinander', () => {
    for (const volume of [0, 12, 50, 73, 100]) {
      const point = ringPoint(volume, 0, 100);
      expect(volumeFromOffset(point.x, point.y)).toBe(volume);
    }
    // In der Lücke unten zählt das nähere Ende.
    expect(volumeFromOffset(-10, 100)).toBe(0);
    expect(volumeFromOffset(10, 100)).toBe(100);
  });

  it('springt beim Ziehen nie über die Lücke auf volle Lautstärke', () => {
    expect(dragVolume(3, 100)).toBe(0);
    expect(dragVolume(98, 2)).toBe(100);
    expect(dragVolume(40, 55)).toBe(55);
  });

  it('zeichnet sieben unterscheidbare Geräte ohne Herstellernamen', () => {
    const bodies = SPEAKER_STYLE_LIST.map((style) =>
      renderToStaticMarkup(
        createElement(SpeakerBody, { profile: style.profile }),
      ),
    );
    expect(new Set(bodies).size).toBe(7);
    for (const [index, style] of SPEAKER_STYLE_LIST.entries()) {
      expect(style.name).not.toMatch(MAKERS);
      const visible = bodies[index]?.replace(/data-[a-z-]+="[^"]*"/g, '');
      expect(visible).not.toMatch(MAKERS);
    }
  });

  it('bietet nur an, was das Gerät kann', () => {
    const full = controls();
    expect(full).toContain('aria-label="Ton aus"');
    expect(full).not.toContain('disabled=""');
    const limited = controls(
      { supportsMute: false, supportsSeek: false },
      { queueLength: 0, queueIndex: null },
    );
    expect(limited).not.toContain('Ton aus');
    // Position, Zurück und Weiter
    expect(limited.match(/disabled=""/g)).toHaveLength(3);
  });

  it('macht den Lautstärkering per Tastatur bedienbar', () => {
    const html = renderToStaticMarkup(
      createElement(VolumeRing, {
        label: 'Lautstärke von Wohnzimmer',
        volume: 60,
        isMuted: false,
        onChange: () => {},
        children: null,
      }),
    );
    expect(html).toContain('type="range"');
    expect(html).toContain('aria-valuetext="60 Prozent"');
  });

  it('beschreibt den Zustand in Worten', () => {
    expect(describeSpeaker(status, true)).toBe('Spielt „Mitternacht“');
    expect(describeSpeaker(status, false)).toBe('Bereit');
    expect(
      describeSpeaker({ ...status, transportState: 'PAUSED_PLAYBACK' }, true),
    ).toBe('Pausiert');
  });
});

describe('Cover vom Lautsprecher', () => {
  it('holt eigene Cover über die Adresse der App statt über das Heimnetz', async () => {
    const { resolveCastCoverUrl } =
      await import('../features/remote/cast-cover.js');
    expect(
      resolveCastCoverUrl('http://192.168.178.20:3000/dlna/cover/alb%201.jpg'),
    ).toMatch(/^\/api\/v1\/cover\/alb%201\?size=512/);
    expect(resolveCastCoverUrl('https://radio.example/logo.png')).toBe(
      'https://radio.example/logo.png',
    );
    expect(resolveCastCoverUrl(null)).toBeNull();
  });
});
