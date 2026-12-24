import { describe, expect, it } from 'vitest';
import { DEAD_SOUND_LIMIT_MS, SoundWatch } from '../player/sound-watch.js';

describe('Stummer Klang-Teil', () => {
  const silent = { shouldSound: true, hasSignal: false };

  it('schlägt erst an, wenn das Lied eine Weile lautlos weiterläuft', () => {
    const watch = new SoundWatch();
    expect(watch.check(silent, 1000)).toBe(false);
    expect(watch.check(silent, 1000 + DEAD_SOUND_LIMIT_MS)).toBe(true);
  });

  it('beruhigt sich bei Ton und bei Pause', () => {
    const watch = new SoundWatch();
    watch.check(silent, 0);
    watch.check({ shouldSound: true, hasSignal: true }, 2000);
    expect(watch.check(silent, 3000)).toBe(false);
    watch.check({ shouldSound: false, hasSignal: false }, 5000);
    expect(watch.isDead(9000)).toBe(false);
  });
});
