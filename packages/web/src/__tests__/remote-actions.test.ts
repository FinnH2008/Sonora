import { describe, expect, it } from 'vitest';
import {
  createLatestValueSender,
  MAX_CAST_QUEUE_TRACKS,
  planTrackCast,
} from '../features/remote/remote-actions.js';

describe('planTrackCast', () => {
  it('sends the current title together with the rest of the queue', () => {
    expect(planTrackCast('b', ['a', 'b', 'c', 'd'], 1)).toEqual({
      kind: 'queue',
      trackIds: ['b', 'c', 'd'],
    });
  });

  it('finds the title elsewhere in the queue when the index is stale', () => {
    expect(planTrackCast('b', ['a', 'b', 'c'], 0)).toEqual({
      kind: 'queue',
      trackIds: ['b', 'c'],
    });
  });

  it('falls back to a single title outside the queue or at its end', () => {
    expect(planTrackCast('x', ['a', 'b'], 0)).toEqual({
      kind: 'track',
      trackId: 'x',
    });
    expect(planTrackCast('b', ['a', 'b'], 1)).toEqual({
      kind: 'track',
      trackId: 'b',
    });
  });

  it('caps the handed-over queue at the server limit', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `t${String(i)}`);
    const plan = planTrackCast('t10', ids, 10);
    expect(plan.kind).toBe('queue');
    if (plan.kind === 'queue') {
      expect(plan.trackIds).toHaveLength(MAX_CAST_QUEUE_TRACKS);
      expect(plan.trackIds[0]).toBe('t10');
    }
  });
});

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
