import { describe, expect, it } from 'vitest';
import {
  COMPATIBLE_APPS,
  describeSignedOut,
  describeWhen,
  keyTeeth,
  scramble,
  shownPlayerStyle,
  swipeActionInfo,
} from '../features/account/account-model.js';

describe('Konto', () => {
  it('zeigt den tatsächlich wirksamen Player-Stil', () => {
    expect(
      shownPlayerStyle({ deviceTheme: 'auto', adaptiveDeviceUi: false }),
    ).toBe('sonora');
    expect(
      shownPlayerStyle({ deviceTheme: 'auto', adaptiveDeviceUi: true }),
    ).toBe('auto');
    expect(
      shownPlayerStyle({ deviceTheme: 'kugel', adaptiveDeviceUi: false }),
    ).toBe('kugel');
  });

  it('sagt nach einem neuen Passwort, wie viele Geräte abgemeldet sind', () => {
    expect(describeSignedOut(0)).toBe('Ab jetzt gilt dein neues Passwort.');
    expect(describeSignedOut(1)).toContain('Ein anderes Gerät ist');
    expect(describeSignedOut(3)).toContain('3 andere Geräte sind');
  });

  it('gibt jedem Schlüssel einen eigenen, gleichbleibenden Bart', () => {
    expect(keyTeeth('snr_key_ab')).toEqual(keyTeeth('snr_key_ab'));
    expect(keyTeeth('snr_key_ab')).not.toEqual(keyTeeth('xyz_key_cd'));
    expect(keyTeeth('')).toHaveLength(5);
  });

  it('deckt ein Geheimnis von vorn auf und endet beim echten Text', () => {
    const half = scramble('abcdefgh', 0.5, 3);
    expect(half).toHaveLength(8);
    expect(half.startsWith('abcd')).toBe(true);
    expect(scramble('abcdefgh', 1.4, 9)).toBe('abcdefgh');
  });

  it('nennt Zeitpunkte so, wie man sie sagt', () => {
    const now = Date.parse('2026-12-22T12:00:00.000Z');
    const ago = (minutes: number) =>
      describeWhen(new Date(now - minutes * 60_000).toISOString(), now);
    expect(ago(0)).toBe('gerade eben');
    expect(ago(1)).toBe('vor einer Minute');
    expect(ago(65)).toBe('vor einer Stunde');
    expect(ago(60 * 30)).toBe('gestern');
    expect(ago(60 * 24 * 3)).toBe('vor 3 Tagen');
    expect(ago(60 * 24 * 40)).toBe('am 12. November 2026');
  });

  it('kennt jede Wischgeste und den Sonderfall App-Passwort', () => {
    expect(swipeActionInfo('favorite').label).toBe('Zu den Favoriten');
    expect(swipeActionInfo('off').done).toBe('');
    expect(
      COMPATIBLE_APPS.filter((app) => app.access === 'app-password').map(
        (app) => app.name,
      ),
    ).toEqual(['Arpeggi']);
  });
});
