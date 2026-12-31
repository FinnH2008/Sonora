import { describe, expect, it } from 'vitest';
import { isStored } from '../features/admin/ServicesPanel.js';
import { lastfmLine } from '../features/history/LastfmCard.js';

const status = {
  configured: true,
  connected: true,
  waiting: false,
  username: 'finnfm',
  enabled: true,
  lastScrobbledAt: null,
  lastError: null,
  counts: { pending: 1, sent: 2, failed: 0 },
};

describe('Dienste', () => {
  it('erkennt gespeicherte Schlüssel am Platzhalter', () => {
    const setting = { key: 'lastfm.api_key', value: '[REDACTED]' };
    expect(isStored([setting as never], 'lastfm.api_key')).toBe(true);
    expect(isStored([{ ...setting, value: '' } as never], setting.key)).toBe(
      false,
    );
    expect(isStored([], setting.key)).toBe(false);
  });

  it('sagt auf Deutsch, wie es um Last.fm steht', () => {
    expect(lastfmLine(status)).toBe(
      'Verbunden als finnfm · 2 übertragen · 1 warten',
    );
    expect(lastfmLine({ ...status, configured: false })).toContain('Dienste');
    expect(
      lastfmLine({ ...status, connected: false, waiting: true }),
    ).toContain('Fertig');
  });
});
