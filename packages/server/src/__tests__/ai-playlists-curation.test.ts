import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  type AiPlaylistsStatusResponse,
  type GenerateAiPlaylistResponse,
  parseEnvConfig,
} from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { writeSyntheticAudioFile } from '@sonora/scanner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AiWish,
  buildWishForm,
  pickNamedArtists,
  toTranslation,
} from '../ai-wish.js';
import { createAiModelLoader } from '../ai-model-loader.js';
import {
  aiCandidatePoolSize,
  buildServer,
  relaxedRankedQueries,
  resolveAiLlmConfig,
  TEST_ARGON2ID_PARAMS,
} from '../index.js';

interface CapturedLlmRequest {
  body: {
    model: string;
    max_tokens?: number;
    reasoning_effort?: string;
    response_format?: {
      type: string;
      json_schema?: { name: string; schema: Record<string, unknown> };
    };
    messages: Array<{ role: string; content: string }>;
  };
  raw: string;
}

interface LlmAnswer {
  status: number;
  content?: string;
}
type LlmReply =
  LlmAnswer | ((req: CapturedLlmRequest) => LlmAnswer | Promise<LlmAnswer>);

const CALM_WISH: AiWish = {
  name: 'Ruhige Abendmusik',
  explanation: 'Ambient-Titel aus der eigenen Sammlung.',
  genres: ['Ambient'],
  energy: 'low',
  mood: 'any',
  danceable: 'any',
  acoustic: 'any',
};
const CALM_ANSWER = JSON.stringify(CALM_WISH);

function isReviewRequest(req: CapturedLlmRequest): boolean {
  return (
    req.body.response_format?.json_schema?.name === 'sonora_playlist_review'
  );
}

describe('AI playlists: structured output, repair and shortlist curation', () => {
  const tempDirs: string[] = [];
  const servers: http.Server[] = [];
  let activeDb: SqliteDatabase | undefined;

  afterEach(async () => {
    activeDb?.close();
    activeDb = undefined;
    for (const srv of servers.splice(0, servers.length)) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function startMockLlm(replies: LlmReply[]): Promise<{
    baseUrl: string;
    requests: CapturedLlmRequest[];
  }> {
    const requests: CapturedLlmRequest[] = [];
    const server = http.createServer((req, res) => {
      // Kein Ollama: Die eigene Schnittstelle von Ollama gibt es hier nicht.
      if (req.url !== '/v1/chat/completions') {
        res.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', async () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const captured: CapturedLlmRequest = {
          raw,
          body: JSON.parse(raw) as CapturedLlmRequest['body'],
        };
        requests.push(captured);
        const next = replies.shift() ?? { status: 500 };
        const reply = typeof next === 'function' ? await next(captured) : next;
        res.writeHead(reply.status, { 'Content-Type': 'application/json' });
        res.end(
          reply.content === undefined
            ? JSON.stringify({ error: 'mock' })
            : JSON.stringify({
                choices: [
                  {
                    index: 0,
                    message: { role: 'assistant', content: reply.content },
                  },
                ],
              }),
        );
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const port = (server.address() as AddressInfo).port;
    return { baseUrl: `http://127.0.0.1:${String(port)}/v1`, requests };
  }

  async function setupApp(trackCount: number): Promise<{
    app: Awaited<ReturnType<typeof buildServer>>;
    adminKey: string;
    db: SqliteDatabase;
    mediaRoot: string;
  }> {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'sonora-ai-curation-'),
    );
    tempDirs.push(tmpDir);
    const mediaRoot = path.join(tmpDir, 'music');
    fs.mkdirSync(mediaRoot, { recursive: true });
    for (let i = 1; i <= trackCount; i += 1) {
      writeSyntheticAudioFile(
        path.join(
          mediaRoot,
          `Artist ${String(i)}/Album/0${String(i)} - Song.wav`,
        ),
        {
          title: `Ambient Song ${String(i)}`,
          artists: [`Artist ${String(i)}`],
          albumArtist: `Artist ${String(i)}`,
          album: `Album ${String(i)}`,
          trackNumber: 1,
          discNumber: 1,
          year: 2020 + i,
          genres: ['Ambient'],
          durationMs: 1200,
          sampleRateHz: 8000,
          channels: 1,
          frequencyHz: 220 + i * 20,
        },
      );
    }

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: path.join(tmpDir, 'covers'),
      TRANSCODE_CACHE_DIR: path.join(tmpDir, 'transcodes'),
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });
    const db = createDatabase(':memory:');
    activeDb = db;
    runMigrations(db);
    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: { username: 'admin', password: 'AdminPassword!2026' },
    });
    const cookieRaw = Array.isArray(setupRes.headers['set-cookie'])
      ? (setupRes.headers['set-cookie'][0] ?? '')
      : (setupRes.headers['set-cookie'] ?? '');
    const keyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: { cookie: cookieRaw.split(';')[0] ?? '' },
      payload: { label: 'admin-key' },
    });
    const adminKey = (keyRes.json() as { apiKey: string }).apiKey;

    const libRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/libraries',
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { name: 'Bibliothek', rootPath: mediaRoot, isEnabled: true },
    });
    const libraryId = (libRes.json() as { library: { id: string } }).library.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/admin/libraries/${libraryId}/scan`,
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { waitForCompletion: true },
    });
    return { app, adminKey, db, mediaRoot };
  }

  async function enableAi(
    app: Awaited<ReturnType<typeof buildServer>>,
    adminKey: string,
    baseUrl: string,
  ): Promise<void> {
    for (const [key, value] of [
      ['ai.enabled', true],
      ['ai.base_url', baseUrl],
      ['ai.model', 'qwen2.5:1.5b'],
    ] as const) {
      await app.inject({
        method: 'PUT',
        url: `/api/v1/admin/settings/${key}`,
        headers: { authorization: `Bearer ${adminKey}` },
        payload: { value },
      });
    }
  }

  it('asks only about what the wish mentions and keeps genres to the list', () => {
    const genres = ['Rock', 'Klassik'];
    const plain = buildWishForm('Musik zum Einschlafen', genres);
    expect(plain.help).not.toMatch(/yearFrom|bpm|withoutGenres|musicalKey/);
    expect(plain.schema.safeParse(CALM_WISH).success).toBe(false);
    expect(
      plain.schema.safeParse({ ...CALM_WISH, genres: ['Klassik'] }).success,
    ).toBe(true);
    const rich = buildWishForm(
      'Rock aus den 90ern ab 120 BPM in Moll, aber keine Klassik',
      genres,
    );
    for (const field of ['yearFrom', 'bpm', 'withoutGenres', 'musicalScale']) {
      expect(rich.help).toContain(field);
    }
  });

  it('drops filters the wish never asked for and snaps genres to the catalog spelling', () => {
    const genres = ['Electronic', 'Rock', 'Hip-Hop', 'Klassik'];
    const overfilled = {
      ...CALM_WISH,
      genres: ['Rock', 'Electronik', 'rock', 'Polka'],
      withoutGenres: ['Klassik'],
      energy: 'high' as const,
      yearFrom: 2019,
      yearTo: 2010,
      minRating: 4,
      musicalKey: 'C' as const,
      musicalScale: 'minor' as const,
    };
    const translate = (text: string) => {
      const { translation } = toTranslation(overfilled, {
        text,
        genres,
        artistNames: [],
        limit: 10,
      });
      const { strategy } = translation;
      return strategy.kind === 'ranked_query' ? strategy.query : null;
    };
    expect(translate('Energiegeladener Rock und Elektro')).toMatchObject({
      genres: ['Rock', 'Electronic'],
      yearFrom: null,
      yearTo: null,
      minRating: null,
      onlyFavorites: false,
      musicalKey: null,
      musicalScale: null,
      targetEnergy: 0.85,
      sortBy: 'energy_desc',
    });
    expect(
      translate(
        'Lieblingssongs mit 4 Sternen aus den 2010ern in c-Moll, keine Klassik',
      ),
    ).toMatchObject({
      withoutGenres: ['Klassik'],
      yearFrom: 2010,
      yearTo: 2019,
      minRating: 4,
      onlyFavorites: true,
      musicalScale: 'minor',
    });
    expect(translate('Etwas wie mein Lieblingskünstler')).toMatchObject({
      onlyFavorites: false,
    });
  });

  it('turns a wish of plain facts into rules that can fill themselves', () => {
    const { translation } = toTranslation(
      { ...CALM_WISH, energy: 'any', yearFrom: 1990, yearTo: 1999 },
      {
        text: 'Ambient aus den 90ern',
        genres: ['Ambient'],
        artistNames: [],
        limit: 10,
      },
    );
    expect(translation.strategy).toMatchObject({
      kind: 'smart_rules',
      rules: {
        match: 'all',
        conditions: [
          { field: 'genre', operator: 'is', value: 'Ambient' },
          { field: 'year', operator: 'gte', value: 1990 },
          { field: 'year', operator: 'lte', value: 1999 },
        ],
      },
    });
  });

  it('finds artists named in the wish without asking the model', () => {
    const pick = (wish: string, artists: string[]) =>
      pickNamedArtists(wish, artists, ['Rock']);
    expect(
      pick('Etwas wie rammstein und die ärzte', [
        'Die Ärzte',
        'Rammstein',
        'Ärzte',
      ]),
    ).toEqual(['Die Ärzte', 'Rammstein']);
    expect(pick('AC/DC und Sia bitte', ['AC/DC', 'Sia'])).toHaveLength(2);
    expect(pick('das und rock dann', ['Dann', 'Rock', 'Das'])).toEqual([]);
  });

  it('relaxes hard ranked-query filters step by step', () => {
    const steps = relaxedRankedQueries({
      genres: ['Ambient'],
      withoutGenres: [],
      artistNames: [],
      withoutArtistNames: [],
      searchTerms: [],
      yearFrom: 2000,
      yearTo: 2009,
      minRating: 4,
      onlyFavorites: true,
      musicalKey: 'C',
      musicalScale: 'minor',
      sortBy: 'title_asc',
      limit: 10,
    });
    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatchObject({
      minRating: null,
      musicalKey: null,
      yearFrom: 2000,
    });
    expect(steps[1]).toMatchObject({
      yearFrom: null,
      yearTo: null,
      onlyFavorites: true,
    });
    expect(steps[2]).toMatchObject({
      onlyFavorites: false,
      genres: ['Ambient'],
    });
  });

  it('treats the former default model from old stacks as not chosen', () => {
    const db = createDatabase(':memory:');
    activeDb = db;
    runMigrations(db);
    const repos = createRepositories(db);
    const model = (name?: string) =>
      resolveAiLlmConfig(
        parseEnvConfig({
          NODE_ENV: 'test',
          ...(name === undefined ? {} : { AI_LLM_MODEL: name }),
        }),
        repos,
      ).model;
    expect(model()).toBe('gemma4:e2b');
    expect(model('qwen2.5:1.5b')).toBe('gemma4:e2b');
    expect(model('mistral')).toBe('mistral');
    repos.settings.setSetting('ai.model', 'qwen2.5:1.5b');
    expect(model()).toBe('qwen2.5:1.5b');
  });

  it('sizes the candidate shortlist at twice the limit, between 20 and 80 tracks', () => {
    expect(aiCandidatePoolSize(5)).toBe(20);
    expect(aiCandidatePoolSize(20)).toBe(40);
    expect(aiCandidatePoolSize(100)).toBe(80);
  });

  it('asks for structured output, repairs an invalid answer once, then lets the LLM strike out what does not fit', async () => {
    const { app, adminKey, mediaRoot } = await setupApp(6);
    const mock = await startMockLlm([
      // 1) translation misses "explanation" -> repair turn
      {
        status: 200,
        content: JSON.stringify({ ...CALM_WISH, explanation: undefined }),
      },
      // 2) repaired translation
      { status: 200, content: CALM_ANSWER },
      // 3) review: strikes out songs 5 and 2, plus an invented number that must be ignored
      (req) => {
        const numberOf = (song: string) =>
          Number(
            new RegExp(`^(\\d+)\\. Artist \\d - ${song}\\b`, 'm').exec(
              req.body.messages[1]?.content ?? '',
            )?.[1],
          );
        const drop = [
          numberOf('Ambient Song 5'),
          99,
          numberOf('Ambient Song 2'),
        ];
        return { status: 200, content: JSON.stringify({ drop }) };
      },
    ]);
    await enableAi(app, adminKey, mock.baseUrl);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/ai-playlists/generate',
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { prompt: 'Ruhige Musik für den Abend', limit: 6 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as GenerateAiPlaylistResponse;
    expect(body.reranked).toBe(true);
    // Lieber vier passende als sechs beliebige.
    expect(body.tracks.map((t) => t.title).sort()).toEqual([
      'Ambient Song 1',
      'Ambient Song 3',
      'Ambient Song 4',
      'Ambient Song 6',
    ]);

    expect(mock.requests).toHaveLength(3);
    const first = mock.requests[0];
    expect(first?.body.response_format?.type).toBe('json_schema');
    expect(first?.body.response_format?.json_schema?.schema).toHaveProperty(
      'properties.genres.items.enum',
      ['Ambient'],
    );
    // Kleine Modelle hören sonst manchmal nie auf zu schreiben.
    expect(first?.body.max_tokens).toBe(400);
    expect(first?.body.reasoning_effort).toBe('none');
    const repair = mock.requests[1]?.body.messages ?? [];
    expect(repair.at(-1)?.content).toContain('explanation');
    expect(
      isReviewRequest(
        mock.requests[2] ?? { body: { model: '', messages: [] }, raw: '' },
      ),
    ).toBe(true);
    for (const req of mock.requests) {
      expect(req.raw).not.toContain(mediaRoot);
      expect(req.raw).not.toContain('.wav');
    }
    await app.close();
  });

  it('behält das Beste, auch wenn die KI fast alles streicht', async () => {
    const { app, adminKey } = await setupApp(6);
    const mock = await startMockLlm([
      { status: 200, content: CALM_ANSWER },
      { status: 200, content: JSON.stringify({ drop: [1, 2, 3, 4, 5, 6] }) },
    ]);
    await enableAi(app, adminKey, mock.baseUrl);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/ai-playlists/generate',
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { prompt: 'Ruhige Musik für den Abend', limit: 6 },
    });
    const body = res.json() as GenerateAiPlaylistResponse;
    expect(body.reranked).toBe(true);
    expect(body.tracks).toHaveLength(3);
    await app.close();
  });

  it('füllt nach dem Streichen mit den nächstbesten Treffern auf', async () => {
    const { app, adminKey } = await setupApp(26);
    const dropped: string[] = [];
    const mock = await startMockLlm([
      { status: 200, content: CALM_ANSWER },
      (req) => {
        const listed = req.body.messages[1]?.content ?? '';
        const drop = Array.from({ length: 14 }, (_, index) => index + 1);
        for (const number of drop) {
          const line = new RegExp(`^${String(number)}\\. .* - (.+?) \\(`, 'm');
          dropped.push(line.exec(listed)?.[1] ?? '');
        }
        return { status: 200, content: JSON.stringify({ drop }) };
      },
    ]);
    await enableAi(app, adminKey, mock.baseUrl);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/ai-playlists/generate',
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { prompt: 'Ruhige Musik für den Abend', limit: 10 },
    });
    const titles = (res.json() as GenerateAiPlaylistResponse).tracks.map(
      (track) => track.title,
    );
    expect(titles).toHaveLength(10);
    expect(new Set(titles).size).toBe(10);
    expect(dropped.every((title) => title.startsWith('Ambient Song'))).toBe(
      true,
    );
    expect(titles.filter((title) => dropped.includes(title))).toEqual([]);
    await app.close();
  });

  it('sagt dem Nutzer unterwegs, wie weit sein Wunsch ist', async () => {
    const { app, adminKey } = await setupApp(6);
    const wishNow = async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/ai-playlists/status',
        headers: { authorization: `Bearer ${adminKey}` },
      });
      return (res.json() as AiPlaylistsStatusResponse).wish;
    };
    const seen: Awaited<ReturnType<typeof wishNow>>[] = [];
    const mock = await startMockLlm([
      async () => {
        seen.push(await wishNow());
        return { status: 200, content: CALM_ANSWER };
      },
      async () => {
        seen.push(await wishNow());
        return { status: 200, content: JSON.stringify({ drop: [] }) };
      },
    ]);
    await enableAi(app, adminKey, mock.baseUrl);
    expect(await wishNow()).toBeNull();
    await app.inject({
      method: 'POST',
      url: '/api/v1/ai-playlists/generate',
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { prompt: 'Ruhige Musik für den Abend', limit: 2 },
    });
    expect(seen).toEqual([
      { phase: 'reading', name: null, found: null, coverIds: [] },
      expect.objectContaining({
        phase: 'choosing',
        name: CALM_WISH.name,
        found: 6,
      }),
    ]);
    expect(await wishNow()).toBeNull();
    await app.close();
  });

  it('falls back to JSON mode on servers without json_schema and keeps the database selection when the review is unusable', async () => {
    const { app, adminKey } = await setupApp(5);
    const mock = await startMockLlm([
      { status: 400 },
      { status: 200, content: CALM_ANSWER },
      { status: 200, content: JSON.stringify({ drop: [42, 77] }) },
    ]);
    await enableAi(app, adminKey, mock.baseUrl);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/ai-playlists/generate',
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { prompt: 'Ruhige Musik für den Abend', limit: 2 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as GenerateAiPlaylistResponse;
    expect(body.reranked).toBe(false);
    expect(new Set(body.tracks.map((t) => t.title)).size).toBe(2);
    expect(mock.requests[0]?.body.response_format?.type).toBe('json_schema');
    expect(mock.requests[1]?.body.response_format?.type).toBe('json_object');
    // The endpoint is remembered: the re-ranking call goes straight to JSON mode.
    expect(mock.requests[2]?.body.response_format?.type).toBe('json_object');
    await app.close();
  });

  /** Ollama mit fehlendem Modell; `finish` schließt den Download ab. */
  async function startMockOllama(lines: string[]): Promise<{
    baseUrl: string;
    calls: string[];
    finish: () => void;
  }> {
    const calls: string[] = [];
    let isLoaded = false;
    let finish = () => {};
    const server = http.createServer((req, res) => {
      req.resume();
      calls.push(req.url ?? '');
      if (req.url === '/api/version') {
        res.end('{"version":"0.40.0"}');
      } else if (req.url === '/api/pull') {
        res.write(`${lines[0] ?? ''}\n`);
        finish = () => {
          isLoaded = true;
          res.end(`${lines.slice(1).join('\n')}\n`);
        };
      } else if (!isLoaded) {
        res.writeHead(404).end('{"error":"model not found"}');
      } else {
        res.end(
          JSON.stringify({ choices: [{ message: { content: CALM_ANSWER } }] }),
        );
      }
    });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const port = (server.address() as AddressInfo).port;
    return {
      baseUrl: `http://127.0.0.1:${String(port)}/v1`,
      calls,
      finish: () => {
        finish();
      },
    };
  }

  it('loads a missing model itself, shows the progress and then answers', async () => {
    const { app, adminKey } = await setupApp(3);
    const ollama = await startMockOllama([
      '{"status":"pulling","digest":"a","total":200,"completed":86}',
      '{"status":"success"}',
    ]);
    await enableAi(app, adminKey, ollama.baseUrl);
    const headers = { authorization: `Bearer ${adminKey}` };
    const generate = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/ai-playlists/generate',
        headers,
        payload: { prompt: 'Ruhige Musik', limit: 3 },
      });
    const status = async () =>
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/ai-playlists/status',
          headers,
        })
      ).json() as AiPlaylistsStatusResponse;

    const first = await generate();
    expect(first.statusCode).toBe(502);
    expect(first.body).toContain('fehlte noch und lädt jetzt');
    await vi.waitFor(async () => {
      expect((await status()).download).toEqual({ percent: 43 });
    });
    // Ein zweiter Wunsch beginnt keinen zweiten Download.
    await generate();
    expect(ollama.calls.filter((url) => url === '/api/pull')).toHaveLength(1);

    ollama.finish();
    await vi.waitFor(async () => {
      expect(await status()).toMatchObject({ download: null, problem: null });
    });
    const later = await generate();
    expect(later.statusCode).toBe(200);
    expect((later.json() as GenerateAiPlaylistResponse).tracks).toHaveLength(3);
    await app.close();
  });

  it('says in plain words why a model cannot be loaded', async () => {
    const ollama = await startMockOllama([
      '{"status":"pulling manifest"}',
      '{"error":"pull model manifest: 412: requires a newer version of Ollama"}',
    ]);
    const loader = createAiModelLoader();
    expect(await loader.ensure(ollama.baseUrl, 'gemma4:e2b')).toBe('loading');
    await vi.waitFor(() => {
      expect(ollama.calls).toContain('/api/pull');
    });
    ollama.finish();
    await vi.waitFor(() => {
      expect(loader.getProblem()).toContain('dein Ollama zu alt');
    });
    expect(loader.getDownload()).toBeNull();
    // Andere KI-Server kennen diesen Weg nicht.
    const other = http.createServer((_req, res) => {
      res.writeHead(404).end();
    });
    servers.push(other);
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
    const { port } = other.address() as AddressInfo;
    expect(
      await loader.ensure(`http://127.0.0.1:${String(port)}/v1`, 'x'),
    ).toBeNull();
    loader.close();
  });

  it('shows the model only genres of libraries the user may open', async () => {
    const { app, db } = await setupApp(3);
    const { aiPlaylists, libraries } = createRepositories(db);
    expect(aiPlaylists.listGenreNames()).toEqual(['Ambient']);
    expect(aiPlaylists.listGenreNames([])).toEqual([]);
    const ids = libraries.listLibraries().map((library) => library.id);
    expect(aiPlaylists.listGenreNames(ids)).toEqual(['Ambient']);
    expect(aiPlaylists.findArtistNamesIn('nur artist 2', ids)).toEqual([
      'Artist 2',
    ]);
    expect(aiPlaylists.findArtistNamesIn('nur artist 2', [])).toEqual([]);
    await app.close();
  });

  it('keeps out genres the wish rules out', async () => {
    const { app, db } = await setupApp(2);
    const { aiPlaylists } = createRepositories(db);
    const query = {
      genres: [],
      artistNames: [],
      withoutArtistNames: [],
      searchTerms: [],
      onlyFavorites: false,
      sortBy: 'title_asc' as const,
      limit: 10,
    };
    expect(
      aiPlaylists.evaluateRankedQuery('x', { ...query, withoutGenres: [] }),
    ).toHaveLength(2);
    expect(
      aiPlaylists.evaluateRankedQuery('x', {
        ...query,
        withoutGenres: ['ambient'],
      }),
    ).toEqual([]);
    await app.close();
  });
});
