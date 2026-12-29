import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getBuiltInAudioPresetEntry,
  parseEnvConfig,
  type RemotePlayerOrderMessage,
  type RemotePlayerReport,
  type UpnpRendererQueueResponse,
  type UpnpRendererStatus,
  type UpnpRenderersListResponse,
} from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { buildServer } from '../app.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';
import { nameSender, RemotePlayerHub } from '../remote-players.js';

const PC = 'sonora-app-wohnzimmer-pc';

const quiet: RemotePlayerReport = {
  transportState: 'NO_MEDIA_PRESENT',
  volume: 60,
  muted: false,
  positionSec: 0,
  speed: 1,
  queueRevision: null,
  queueIndex: null,
  queueNextIndex: null,
  queueEnded: false,
  repeat: 'off',
  shuffle: false,
  radioStationId: null,
  sleepMode: 'off',
  sleepRemainingSec: null,
  sound: null,
};

describe('Andere Sonora-Apps als Lautsprecher', () => {
  let db: SqliteDatabase;
  let repos: ReturnType<typeof createRepositories>;
  let app: Awaited<ReturnType<typeof buildServer>>;
  let origin: string;
  let trackIds: string[];
  let finn: string;
  let mara: string;
  let streams: AbortController[];

  beforeEach(async () => {
    // Lets a test decide when the hub looks after its streams.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    app = await buildServer({
      config: parseEnvConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' }),
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });
    origin = await app.listen({ port: 0, host: '127.0.0.1' });
    streams = [];
    const setup = await fetch(`${origin}/api/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'finn', password: 'Geheim!2026-Lang' }),
    });
    finn = cookieOf(setup);
    await call(finn, 'POST', '/api/admin/users', {
      username: 'mara',
      password: 'Geheim!2026-Lang',
      roleName: 'user',
    });
    mara = cookieOf(
      await fetch(`${origin}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: 'mara',
          password: 'Geheim!2026-Lang',
        }),
      }),
    );
    const library = repos.libraries.createLibrary({
      name: 'Musik',
      rootPath: '/music',
    });
    trackIds = [1, 2, 3].map(
      (n) =>
        repos.catalog.upsertTrack({
          libraryId: library.id,
          title: `Titel ${String(n)}`,
          filePath: `/music/${String(n)}.flac`,
          fileSizeBytes: 1000,
          fileMtimeMs: 1,
          fileHashSha256: `h${String(n)}`,
          durationMs: 200_000,
          codec: 'flac',
          container: 'FLAC',
        }).id,
    );
  });

  afterEach(async () => {
    vi.useRealTimers();
    for (const stream of streams) stream.abort();
    await app.close();
    db.close();
  });

  function cookieOf(response: Response): string {
    return response.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  }

  function call(
    cookie: string,
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<Response> {
    return fetch(`${origin}${path}`, {
      method,
      headers: {
        cookie,
        origin,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** Eine App, die sich anbietet und jeden Auftrag mit `answer` beantwortet. */
  async function openApp(
    answer: (message: RemotePlayerOrderMessage) => RemotePlayerReport | null,
    {
      cookie = finn,
      name = 'Wohnzimmer-PC',
      apiKey = '',
    }: { cookie?: string; name?: string; apiKey?: string } = {},
  ) {
    const abort = new AbortController();
    streams.push(abort);
    const response = await fetch(
      `${origin}/api/v1/remote-players/${PC}/orders?name=${encodeURIComponent(name)}`,
      {
        headers: apiKey ? { authorization: `Bearer ${apiKey}` } : { cookie },
        signal: abort.signal,
      },
    );
    expect(response.status).toBe(200);
    const report = async (next: RemotePlayerReport) => {
      const result = await call(
        cookie,
        'PUT',
        `/api/v1/remote-players/${PC}/report`,
        next,
      );
      return (await result.json()) as { needsQueue: boolean };
    };
    const orders: RemotePlayerOrderMessage[] = [];
    const received: string[] = [];
    let hasEnded = false;
    const listen = async () => {
      if (!response.body) return;
      let rest = '';
      const decoder = new TextDecoder();
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          hasEnded = true;
          return;
        }
        rest += decoder.decode(value, { stream: true });
        const events = rest.split('\n\n');
        rest = events.pop() ?? '';
        for (const event of events) {
          received.push(event);
          const data = /^event: order\ndata: (.*)$/.exec(event)?.[1];
          if (!data) continue;
          const message = JSON.parse(data) as RemotePlayerOrderMessage;
          orders.push(message);
          const next = answer(message);
          if (next) await report({ ...next, answers: message.id });
        }
      }
    };
    void listen().catch(() => undefined);
    return {
      orders,
      received,
      report,
      hasEnded: () => hasEnded,
      close: () => abort.abort(),
    };
  }

  async function renderers(cookie = finn) {
    const response = await call(cookie, 'GET', '/api/v1/upnp/renderers');
    return ((await response.json()) as UpnpRenderersListResponse).renderers;
  }

  async function status(cookie = finn) {
    const response = await call(
      cookie,
      'GET',
      `/api/v1/upnp/renderers/${PC}/status`,
    );
    return {
      code: response.status,
      body: (await response.json()) as UpnpRendererStatus,
    };
  }

  const playing = (index = 0): RemotePlayerReport => ({
    ...quiet,
    transportState: 'PLAYING',
    queue: { revision: 'r1', trackIds },
    queueRevision: 'r1',
    queueIndex: index,
  });

  it('zeigt den PC nur Geräten desselben Kontos', async () => {
    const pc = await openApp(() => null);
    expect(await renderers()).toEqual([]);
    await pc.report(quiet);
    expect(await renderers()).toMatchObject([
      { id: PC, friendlyName: 'Wohnzimmer-PC', profile: 'sonora-app' },
    ]);
    expect(await renderers(mara)).toEqual([]);
    for (const [method, path, body] of [
      ['GET', 'status', undefined],
      ['GET', 'queue', undefined],
      ['POST', 'command', { command: 'pause' }],
      ['POST', 'cast-queue', { trackIds }],
    ] as const) {
      const response = await call(
        mara,
        method,
        `/api/v1/upnp/renderers/${PC}/${path}`,
        body,
      );
      expect(response.status).toBe(404);
    }
  });

  it('sagt, was dort läuft, und zählt die Zeit weiter', async () => {
    const pc = await openApp(() => null);
    await pc.report({ ...playing(1), positionSec: 42.9 });
    const { body } = await status();
    expect(body).toMatchObject({
      transportState: 'PLAYING',
      currentTitle: 'Titel 2',
      durationSec: 200,
      queueIndex: 1,
      queueLength: 3,
      queueRevision: 'r1',
      volume: 60,
    });
    await vi.waitFor(async () => {
      expect((await status()).body.positionSec).toBeGreaterThan(42);
    });
    const queue = await call(finn, 'GET', `/api/v1/upnp/renderers/${PC}/queue`);
    const shared = (await queue.json()) as UpnpRendererQueueResponse;
    expect(shared.currentIndex).toBe(1);
    expect(shared.tracks.map(({ title }) => title)).toEqual([
      'Titel 1',
      'Titel 2',
      'Titel 3',
    ]);
  });

  it('reicht Aufträge weiter und wartet auf die Antwort', async () => {
    const pc = await openApp(({ order }) =>
      order.type === 'command'
        ? { ...playing(), transportState: 'PAUSED_PLAYBACK' }
        : playing(1),
    );
    await pc.report(quiet);
    const cast = await call(
      finn,
      'POST',
      `/api/v1/upnp/renderers/${PC}/cast-queue`,
      { trackIds, startIndex: 1, positionSec: 30, shuffle: true },
      {
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)',
      },
    );
    expect(cast.status).toBe(200);
    expect(await cast.json()).toMatchObject({
      queuedCount: 3,
      status: { transportState: 'PLAYING', currentTitle: 'Titel 2' },
    });
    expect(pc.orders[0]).toMatchObject({
      from: 'iPhone',
      order: {
        type: 'queue',
        startIndex: 1,
        positionSec: 30,
        shuffle: true,
        autoPlay: true,
        tracks: [{ title: 'Titel 1' }, { title: 'Titel 2' }, {}],
      },
    });
    const pause = await call(
      finn,
      'POST',
      `/api/v1/upnp/renderers/${PC}/command`,
      { command: 'pause' },
    );
    expect(await pause.json()).toMatchObject({
      transportState: 'PAUSED_PLAYBACK',
    });
  });

  it('gibt auch den Klang weiter', async () => {
    const sound = {
      definition: getBuiltInAudioPresetEntry('nightcore').defaultDefinition,
      customPresetId: null,
      intensityPercent: 80,
      isBypassed: false,
    };
    const pc = await openApp(({ order }) =>
      order.type === 'command' && order.command.command === 'sound'
        ? { ...playing(), sound: order.command.sound }
        : null,
    );
    await pc.report(playing());
    const answer = await call(
      finn,
      'POST',
      `/api/v1/upnp/renderers/${PC}/command`,
      { command: 'sound', sound },
    );
    expect(await answer.json()).toMatchObject({ sound });
  });

  it('lehnt fehlende Titel ab, ohne den PC zu stören', async () => {
    const pc = await openApp(() => playing());
    await pc.report(quiet);
    const response = await call(
      finn,
      'POST',
      `/api/v1/upnp/renderers/${PC}/cast-queue`,
      { trackIds: [...trackIds, 'gibt-es-nicht'] },
    );
    expect(response.status).toBe(404);
    expect(pc.orders).toEqual([]);
  });

  it('fragt nach den Titeln, wenn es sie nicht kennt', async () => {
    const pc = await openApp(() => null);
    const { queue: _queue, ...without } = playing();
    expect(await pc.report(without)).toEqual({ needsQueue: true });
    expect(await renderers()).toEqual([]);
    expect(await pc.report(playing())).toEqual({ needsQueue: false });
    expect(await pc.report(without)).toEqual({ needsQueue: false });
  });

  it('merkt sofort, wenn der PC geht', async () => {
    const pc = await openApp(() => null);
    await pc.report(playing());
    const waiting = call(finn, 'POST', `/api/v1/upnp/renderers/${PC}/command`, {
      command: 'play',
    });
    await vi.waitFor(() => {
      expect(pc.orders).toHaveLength(1);
    });
    pc.close();
    expect((await waiting).status).toBe(502);
    // Eine kurze Störung lässt ihn noch in der Liste, ein Abschied nicht.
    expect(await renderers()).toHaveLength(1);
    await call(finn, 'DELETE', `/api/v1/remote-players/${PC}`);
    expect(await renderers()).toEqual([]);
    expect((await status()).code).toBe(404);
  });

  it('nimmt nach einem Abriss die neue Verbindung', async () => {
    const before = await openApp(() => null);
    await before.report(playing());
    const after = await openApp(() => playing(2));
    const answer = await call(
      finn,
      'POST',
      `/api/v1/upnp/renderers/${PC}/command`,
      { command: 'jump', index: 2 },
    );
    expect(await answer.json()).toMatchObject({ currentTitle: 'Titel 3' });
    expect(before.orders).toEqual([]);
    expect(after.orders).toHaveLength(1);
    expect(await renderers()).toHaveLength(1);
  });

  it('verlangt eine Anmeldung und eine saubere Kennung', async () => {
    const path = `/api/v1/remote-players/${PC}/orders?name=PC`;
    expect((await fetch(`${origin}${path}`)).status).toBe(401);
    expect(
      (await call(finn, 'GET', '/api/v1/remote-players/abc/orders?name=PC'))
        .status,
    ).toBe(400);
    expect(
      (await call(finn, 'GET', `/api/v1/remote-players/${PC}/orders`)).status,
    ).toBe(400);
  });

  it('verrät keine Titel aus gesperrten Bibliotheken', async () => {
    const secret = repos.libraries.createLibrary({
      name: 'Privat',
      rootPath: '/private',
    });
    const hidden = repos.catalog.upsertTrack({
      libraryId: secret.id,
      title: 'Geheimer Titel',
      filePath: '/private/geheim.flac',
      fileSizeBytes: 1000,
      fileMtimeMs: 1,
      fileHashSha256: 'geheim',
      durationMs: 100_000,
      codec: 'flac',
      container: 'FLAC',
    });
    const user = repos.users.findUserByUsername('mara');
    const open = repos.libraries
      .listLibraries()
      .find(({ id }) => id !== secret.id);
    repos.users.setLibraryAccess(user?.id ?? '', 'restricted', [
      open?.id ?? '',
    ]);
    const pc = await openApp(() => null, { cookie: mara });
    await pc.report({
      ...playing(),
      queue: { revision: 'r1', trackIds: [hidden.id, ...trackIds] },
    });
    expect((await status(mara)).body).toMatchObject({
      currentTitle: null,
      currentArtist: null,
      currentAlbum: null,
      durationSec: 0,
    });
    await pc.report({ ...playing(1), queue: undefined });
    expect((await status(mara)).body).toMatchObject({
      currentTitle: 'Titel 1',
      durationSec: 200,
    });
  });

  it('beendet den Strom, wenn die Anmeldung nicht mehr gilt', async () => {
    const pc = await openApp(() => null, { cookie: mara });
    await pc.report(quiet);
    vi.advanceTimersByTime(10_000);
    await vi.waitFor(() => {
      expect(pc.received).toContain('event: ping\ndata: {}');
    });
    expect(pc.hasEnded()).toBe(false);

    await call(mara, 'POST', '/api/auth/logout');
    vi.advanceTimersByTime(10_000);
    await vi.waitFor(() => {
      expect(pc.hasEnded()).toBe(true);
    });
    const again = await fetch(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'mara', password: 'Geheim!2026-Lang' }),
    });
    expect(await renderers(cookieOf(again))).toEqual([]);
  });

  it('beendet den Strom, wenn der Zugangsschlüssel gelöscht wird', async () => {
    const created = await call(finn, 'POST', '/api/auth/api-keys', {
      label: 'PC',
    });
    const { apiKey, record } = (await created.json()) as {
      apiKey: string;
      record: { id: string };
    };
    const pc = await openApp(() => null, { apiKey });
    await pc.report(quiet);
    vi.advanceTimersByTime(10_000);
    expect(await renderers()).toHaveLength(1);

    await call(finn, 'DELETE', `/api/auth/api-keys/${record.id}`);
    vi.advanceTimersByTime(10_000);
    await vi.waitFor(() => {
      expect(pc.hasEnded()).toBe(true);
    });
    expect(await renderers()).toEqual([]);
  });

  it('erkennt, welches Gerät steuert', () => {
    expect(nameSender('Mozilla/5.0 (Linux; Android 16) Mobile Safari')).toBe(
      'Handy',
    );
    expect(nameSender('Mozilla/5.0 (Linux; Android 16) Safari')).toBe('Tablet');
    expect(nameSender('Mozilla/5.0 (Windows NT 10.0)')).toBe('PC');
    expect(nameSender(undefined)).toBe('Browser');
  });
});

describe('Tote Verbindungen zu Sonora-Apps', () => {
  let hub: RemotePlayerHub;

  beforeEach(() => {
    vi.useFakeTimers();
    hub = new RemotePlayerHub({
      catalog: { describeTrack: () => null, describeStation: () => null },
    });
  });

  afterEach(() => {
    hub.close();
    vi.useRealTimers();
  });

  function connect(report: RemotePlayerReport) {
    const stream = Object.assign(new EventEmitter(), {
      writeHead: vi.fn(),
      write: vi.fn(),
      end: vi.fn(),
      destroy: vi.fn(),
    });
    hub.connect({
      id: PC,
      userId: 'finn',
      name: 'PC',
      ipAddress: '127.0.0.1',
      stream: stream as unknown as ServerResponse,
      isSignedIn: () => true,
    });
    hub.report('finn', PC, report);
    return stream;
  }

  it('trennt eine App, die auf einen Auftrag nicht antwortet', async () => {
    const stream = connect(quiet);
    const order = hub.order('finn', PC, 'Handy', {
      type: 'command',
      command: { command: 'play' },
    });
    const failed = expect(order).rejects.toThrow('PC antwortet nicht');
    await vi.advanceTimersByTimeAsync(6000);
    await failed;
    expect(stream.destroy).toHaveBeenCalledOnce();
    expect(hub.list('finn')).toEqual([]);
  });

  it('trennt eine spielende App, die verstummt', () => {
    const stream = connect({ ...quiet, transportState: 'PLAYING' });
    vi.advanceTimersByTime(40_000);
    expect(stream.write).toHaveBeenCalledWith('event: ping\ndata: {}\n\n');
    expect(hub.list('finn')).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(stream.destroy).toHaveBeenCalledOnce();
    expect(hub.list('finn')).toEqual([]);
  });

  it('lässt eine pausierte App auch ohne Meldungen verbunden', () => {
    const stream = connect({ ...quiet, transportState: 'PAUSED_PLAYBACK' });
    vi.advanceTimersByTime(120_000);
    expect(stream.destroy).not.toHaveBeenCalled();
    expect(hub.list('finn')).toHaveLength(1);
  });
});
