import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SonoraApiClientError } from '../client.js';
import {
  openRemoteLink,
  type OrderSource,
  SILENCE_MS,
} from '../player/remote-link.js';

class FakeSource implements OrderSource {
  readyState = 1;
  isClosed = false;
  onerror: ((event: Event) => unknown) | null = null;
  private readonly listeners = new Map<
    string,
    (event: MessageEvent<string>) => void
  >();
  addEventListener(
    type: string,
    listener: (event: MessageEvent<string>) => void,
  ): void {
    this.listeners.set(type, listener);
  }
  close(): void {
    this.isClosed = true;
  }
  emit(type: string, data: unknown = {}): void {
    this.listeners.get(type)?.({
      data: JSON.stringify(data),
    } as MessageEvent<string>);
  }
}

function open(report = vi.fn((_answers?: string) => Promise.resolve())) {
  const sources: FakeSource[] = [];
  const link = openRemoteLink({
    createSource: () => {
      const source = new FakeSource();
      sources.push(source);
      return source;
    },
    report,
    onHello: () => undefined,
    onOrder: () => undefined,
  });
  const last = () => sources[sources.length - 1] as FakeSource;
  return { link, report, sources, last };
}

describe('Leitung des Lautsprechers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('verbindet neu, wenn es zu lange still bleibt', async () => {
    const { link, sources, last } = open();
    last().emit('hello');
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1000);
    last().emit('ping');
    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1000);
    expect(sources).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1001);
    expect(sources).toHaveLength(2);
    expect(sources[0]?.isClosed).toBe(true);
    expect(link.isOpen()).toBe(false);
    link.close();
    expect(last().isClosed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('wiederholt eine Meldung samt erledigtem Auftrag', async () => {
    const { link, report, sources, last } = open();
    last().emit('hello');
    await vi.advanceTimersByTimeAsync(0);
    report.mockRejectedValueOnce(new TypeError('offline'));
    await link.tell('auftrag-1');
    await vi.advanceTimersByTimeAsync(3000);
    expect(report).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenLastCalledWith('auftrag-1');
    await link.tell();
    expect(report).toHaveBeenLastCalledWith(undefined);
    expect(sources).toHaveLength(1);
    link.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('meldet sich neu an, wenn der Server das Gerät vergessen hat', async () => {
    const { link, report, sources, last } = open();
    report.mockRejectedValue(new SonoraApiClientError(404, 'NOT_FOUND', 'weg'));
    last().emit('hello');
    await vi.advanceTimersByTimeAsync(0);
    expect(sources[0]?.isClosed).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(sources).toHaveLength(2);
    // Bleibt es dabei, werden die Pausen länger.
    last().emit('hello');
    await vi.advanceTimersByTimeAsync(3000);
    expect(sources).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(sources).toHaveLength(3);
    link.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('wartet nach einem endgültigen Abbruch kurz und verbindet wieder', async () => {
    const { link, sources, last } = open();
    last().readyState = 2;
    last().onerror?.({} as Event);
    await vi.advanceTimersByTimeAsync(3000);
    expect(sources).toHaveLength(2);
    link.close();
    await vi.advanceTimersByTimeAsync(SILENCE_MS);
    expect(sources).toHaveLength(2);
  });
});
