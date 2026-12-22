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

  it('lässt ohne Server nur Ziele stehen, die der Rechner allein kann', async () => {
    vi.resetModules();
    vi.doMock('../utils/app-features.js', () => ({ isStandalone: () => true }));
    const { resolveMoreDestinations } = await import('../studio/MoreSheet.js');
    expect(resolveMoreDestinations(false).map(({ id }) => id)).toEqual([
      'history',
      'account',
    ]);
  });
});
