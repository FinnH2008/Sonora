import { describe, expect, it } from 'vitest';
import { createLatestValueSender } from '../features/remote/remote-actions.js';

describe('createLatestValueSender', () => {
  it('sends only the newest value while a request is running', async () => {
    const sent: number[] = [];
    const releases: (() => void)[] = [];
    const newerChecks: (() => boolean)[] = [];
    const sender = createLatestValueSender<number>(
      (value, hasNewer) => {
        sent.push(value);
        newerChecks.push(hasNewer);
        return new Promise<void>((resolve) => {
          releases.push(resolve);
        });
      },
      () => undefined,
    );

    // Keyboard arrow steps 35 → 36 → 37 → 38 while the first request is pending.
    sender.push(36);
    sender.push(37);
    sender.push(38);
    expect(sent).toEqual([36]);
    // The reply for 36 is stale: 38 is already waiting.
    expect(newerChecks[0]?.()).toBe(true);

    releases[0]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([36, 38]);
    expect(newerChecks[1]?.()).toBe(false);

    releases[1]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    sender.push(40);
    expect(sent).toEqual([36, 38, 40]);
  });

  it('reports errors and keeps sending later values', async () => {
    const errors: unknown[] = [];
    const sent: number[] = [];
    const sender = createLatestValueSender<number>(
      (value) => {
        sent.push(value);
        return value === 1
          ? Promise.reject(new Error('Gerät nicht erreichbar'))
          : Promise.resolve();
      },
      (err) => errors.push(err),
    );
    sender.push(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    sender.push(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors).toHaveLength(1);
    expect(sent).toEqual([1, 2]);
  });
});
