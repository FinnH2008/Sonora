import { afterEach, describe, expect, it, vi } from 'vitest';

describe('Oberfläche ohne Server', () => {
  afterEach(() => {
    vi.doUnmock('../utils/app-features.js');
    vi.resetModules();
  });

  it('zeigt im Browser alle Ziele', async () => {
    const { resolveMoreDestinations } = await import('../studio/MoreSheet.js');
    expect(resolveMoreDestinations(false).map(({ id }) => id)).toContain('jam');
  });

  it('zeigt sie auch dort, wo Sonora in der App steckt', async () => {
    vi.resetModules();
    vi.doMock('../utils/app-features.js', () => ({ isStandalone: () => true }));
    const { resolveMoreDestinations } = await import('../studio/MoreSheet.js');
    const destinations = resolveMoreDestinations(true);
    expect(destinations.map(({ id }) => id)).toEqual([
      'radio',
      'jam',
      'speakers',
      'alarm',
      'history',
      'account',
      'help',
      'admin',
    ]);
    expect(destinations.map(({ hint }) => hint).join()).not.toMatch(
      /Nutzer|andere Apps/,
    );
  });
});
