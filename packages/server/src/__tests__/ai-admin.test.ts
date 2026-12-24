import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AdminAiResponse } from '@sonora/core';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildServer, TEST_ARGON2ID_PARAMS } from '../index.js';

interface OllamaCall {
  url: string;
  body: { model?: string; keep_alive?: string | number };
}

describe('Verwaltung der KI', () => {
  const servers: http.Server[] = [];
  let db: SqliteDatabase | null = null;
  let app: Awaited<ReturnType<typeof buildServer>> | null = null;

  afterEach(async () => {
    await app?.close();
    app = null;
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
    if (db?.open) db.close();
    db = null;
  });

  /** Ollama im Kleinen: Modelle liegen da, laden, wachen und schlafen. */
  async function startOllama(installed: string[]) {
    const calls: OllamaCall[] = [];
    const awake = new Set<string>();
    const pulls: http.ServerResponse[] = [];
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += String(chunk)));
      req.on('end', () => {
        const body = (raw ? JSON.parse(raw) : {}) as OllamaCall['body'];
        const url = req.url ?? '';
        const model = body.model ?? '';
        calls.push({ url, body });
        const list = (names: Iterable<string>) => {
          res.end(
            JSON.stringify({
              models: [...names].map((name) => ({ name, size: 2_000_000_000 })),
            }),
          );
        };
        if (url === '/api/version') res.end('{"version":"0.40.0"}');
        else if (url === '/api/tags') list(installed);
        else if (url === '/api/ps') list(awake);
        else if (url === '/api/show') {
          res.writeHead(installed.includes(model) ? 200 : 404).end('{}');
        } else if (url === '/api/pull') {
          pulls.push(res);
          res.write('{"status":"x","digest":"a","total":100,"completed":30}\n');
        } else if (url === '/api/generate') {
          if (body.keep_alive === 0) awake.delete(model);
          else awake.add(model);
          res.end('{}');
        } else if (url === '/api/delete') {
          installed.splice(installed.indexOf(model), 1);
          res.end();
        } else res.writeHead(404).end();
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    return {
      baseUrl: `http://127.0.0.1:${String(port)}/v1`,
      calls,
      awake,
      pulls,
    };
  }

  async function setup(env: Record<string, string> = {}) {
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
      ...env,
    });
    db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const server = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });
    app = server;
    const login = await server.inject({
      method: 'POST',
      url: '/api/setup',
      payload: { username: 'admin', password: 'AdminPassword!2026' },
    });
    const cookie = String(login.headers['set-cookie']).split(';')[0] ?? '';
    const send = (
      method: 'GET' | 'PATCH' | 'POST',
      url: string,
      payload?: object,
    ) =>
      server.inject({
        method,
        url,
        headers: { cookie },
        ...(payload ? { payload } : {}),
      });
    const change = async (payload: object) => {
      const res = await send('PATCH', '/api/v1/admin/ai', payload);
      expect(res.statusCode, res.body).toBe(200);
      return res.json<AdminAiResponse>();
    };
    return { server, repos, send, change };
  }

  it('shows what is really in effect, also when the environment decides', async () => {
    const ollama = await startOllama(['gemma4:e2b', 'mistral:latest']);
    const { send } = await setup({
      AI_PLAYLISTS_ENABLED: 'true',
      AI_LLM_BASE_URL: ollama.baseUrl,
    });
    const res = await send('GET', '/api/v1/admin/ai');
    expect(res.json()).toMatchObject({
      enabled: true,
      model: 'gemma4:e2b',
      thoroughness: 'auto',
      keepAwake: 'short',
      hasApiKey: false,
      engine: { kind: 'ollama', version: '0.40.0' },
      models: [
        { name: 'gemma4:e2b', sizeBytes: 2_000_000_000 },
        { name: 'mistral:latest', sizeBytes: 2_000_000_000 },
      ],
      awake: false,
      download: null,
      problem: null,
    });
  });

  it('is for admins only and rejects nonsense without saving anything', async () => {
    const { server, send, repos } = await setup();
    const anonymous = await server.inject({
      method: 'GET',
      url: '/api/v1/admin/ai',
    });
    expect(anonymous.statusCode).toBe(401);
    for (const payload of [
      { thoroughness: 'sehr' },
      { timeoutMs: 5 },
      { model: '' },
      { unbekannt: true },
      { baseUrl: 'file:///etc/passwd', model: 'x' },
    ]) {
      const res = await send('PATCH', '/api/v1/admin/ai', payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(
      repos.settings.listSettings().filter(({ key }) => key.startsWith('ai.')),
    ).toEqual([]);
  });

  it('never gives the key back', async () => {
    const ollama = await startOllama(['gemma4:e2b']);
    const { send, change } = await setup();
    const saved = await change({
      baseUrl: ollama.baseUrl,
      apiKey: 'geheim-123',
    });
    expect(saved.hasApiKey).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('geheim-123');
    const log = await send('GET', '/api/v1/admin/audit-log');
    expect(log.body).not.toContain('geheim-123');
    expect((await change({ apiKey: '' })).hasApiKey).toBe(false);
  });

  it('downloads a chosen model and drops that download when another one is chosen', async () => {
    const ollama = await startOllama(['gemma4:e2b']);
    const { send, change } = await setup();
    await change({ enabled: true, baseUrl: ollama.baseUrl, model: 'gross:1' });
    await vi.waitFor(async () => {
      const res = await send('GET', '/api/v1/admin/ai');
      expect(res.json<AdminAiResponse>().download).toEqual({ percent: 30 });
    });
    const back = await change({ model: 'gemma4:e2b' });
    expect(back).toMatchObject({ download: null, problem: null });
    await vi.waitFor(() => {
      expect(ollama.pulls[0]?.destroyed).toBe(true);
    });
  });

  it('keeps the model awake as long as wished and frees the memory when turned off', async () => {
    const ollama = await startOllama(['gemma4:e2b', 'klein:1']);
    const { change, send } = await setup();
    await change({ enabled: true, baseUrl: ollama.baseUrl });
    expect(ollama.awake.size).toBe(0);

    await change({ keepAwake: 'always' });
    await vi.waitFor(() => {
      expect(ollama.awake).toContain('gemma4:e2b');
    });
    expect((await send('GET', '/api/v1/admin/ai')).json()).toMatchObject({
      awake: true,
    });
    await change({ keepAwake: 'hour' });
    expect(ollama.calls.at(-1)).toBeDefined();
    const times = () =>
      ollama.calls
        .filter(({ url }) => url === '/api/generate')
        .map(({ body }) => [body.model, body.keep_alive]);
    expect(times()).toEqual([
      ['gemma4:e2b', -1],
      ['gemma4:e2b', '1h'],
    ]);

    // Ein anderes Modell oder „Aus“ gibt den Speicher sofort frei.
    await change({ model: 'klein:1' });
    expect(ollama.awake.size).toBe(0);
    await send('POST', '/api/v1/ai-playlists/wake');
    await vi.waitFor(() => {
      expect(ollama.awake).toContain('klein:1');
    });
    await change({ enabled: false });
    expect(ollama.awake.size).toBe(0);
    const calls = ollama.calls.length;
    expect((await send('POST', '/api/v1/ai-playlists/wake')).statusCode).toBe(
      202,
    );
    expect(ollama.calls).toHaveLength(calls);
  });

  it('deletes models, but not the one in use', async () => {
    const ollama = await startOllama(['gemma4:e2b', 'alt:1']);
    const { change, send } = await setup();
    await change({ enabled: true, baseUrl: ollama.baseUrl });
    const remove = (model: string) =>
      send('POST', '/api/v1/admin/ai/models/remove', { model });
    const refused = await remove('gemma4:e2b');
    expect(refused.statusCode).toBe(400);
    expect(refused.body).toContain('gerade in Gebrauch');
    const removed = await remove('alt:1');
    expect(
      removed.json<AdminAiResponse>().models.map(({ name }) => name),
    ).toEqual(['gemma4:e2b']);
  });

  it('recognises other AI servers and unreachable ones', async () => {
    const other = http.createServer((req, res) => {
      if (req.url === '/v1/models') res.end('{"data":[{"id":"eigenes"}]}');
      else res.writeHead(404).end();
    });
    servers.push(other);
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    const { port } = other.address() as AddressInfo;
    const { change } = await setup();
    expect(
      await change({ baseUrl: `http://127.0.0.1:${String(port)}/v1` }),
    ).toMatchObject({
      engine: { kind: 'other' },
      models: [{ name: 'eigenes', sizeBytes: null }],
    });
    expect(
      await change({ enabled: true, baseUrl: 'http://127.0.0.1:9/v1' }),
    ).toMatchObject({ engine: { kind: 'unreachable' }, models: [] });
  });
});
