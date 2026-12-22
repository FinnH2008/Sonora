import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { type GenerateAiPlaylistResponse, parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { writeSyntheticAudioFile } from '@sonora/scanner';
import { afterEach, describe, expect, it } from 'vitest';
import {
  aiCandidatePoolSize,
  buildServer,
  groundTranslationInPrompt,
  relaxedRankedQueries,
  TEST_ARGON2ID_PARAMS,
} from '../index.js';

interface CapturedLlmRequest {
  body: {
    model: string;
    response_format?: {
      type: string;
      json_schema?: { name: string; schema: Record<string, unknown> };
    };
    messages: Array<{ role: string; content: string }>;
  };
  raw: string;
}

type LlmReply =
  | { status: number; content?: string }
  | ((req: CapturedLlmRequest) => { status: number; content?: string });

const RANKED_TRANSLATION = JSON.stringify({
  name: 'Ruhige Abendmusik',
  explanation: 'Ambient-Titel aus der eigenen Sammlung.',
  strategy: {
    kind: 'ranked_query',
    query: {
      genres: ['Ambient'],
      artistNames: [],
      searchTerms: [],
      sortBy: 'title_asc',
      limit: 2,
    },
  },
});

function isRerankRequest(req: CapturedLlmRequest): boolean {
  return (
    req.body.response_format?.json_schema?.name === 'sonora_playlist_picks'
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
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const captured: CapturedLlmRequest = {
          raw,
          body: JSON.parse(raw) as CapturedLlmRequest['body'],
        };
        requests.push(captured);
        const next = replies.shift() ?? { status: 500 };
        const reply = typeof next === 'function' ? next(captured) : next;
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

  it('drops filters the request never asked for and snaps genres to the catalog spelling', () => {
    const catalogGenres = ['Electronic', 'Rock', 'Hip-Hop', 'Jazz'];
    const overfilled = {
      name: 'Training',
      explanation: 'Energie',
      strategy: {
        kind: 'ranked_query' as const,
        query: {
          genres: ['Rock', 'Electronik', 'rock'],
          artistNames: ['Kellerquartett', 'Granitstrom'],
          searchTerms: ['Training'],
          yearFrom: 2007,
          yearTo: 2022,
          minRating: 4,
          onlyFavorites: true,
          targetEnergy: 0.9,
          musicalKey: 'C' as const,
          musicalScale: 'minor' as const,
          sortBy: 'energy_desc' as const,
          limit: 10,
        },
      },
    };

    const grounded = groundTranslationInPrompt(
      overfilled,
      'Energiegeladener Rock und Elektro fürs Training, gern Granitstrom',
      catalogGenres,
    );
    expect(grounded.strategy.kind).toBe('ranked_query');
    if (grounded.strategy.kind !== 'ranked_query') return;
    const q = grounded.strategy.query;
    expect(q.genres).toEqual(['Rock', 'Electronic']);
    expect(q.artistNames).toEqual(['Granitstrom']);
    expect(q.yearFrom).toBeNull();
    expect(q.yearTo).toBeNull();
    expect(q.minRating).toBeNull();
    expect(q.onlyFavorites).toBe(false);
    expect(q.musicalKey).toBeNull();
    expect(q.musicalScale).toBeNull();
    expect(q.targetEnergy).toBe(0.9);

    const asked = groundTranslationInPrompt(
      overfilled,
      'Meine Lieblingssongs mit 4 Sternen aus den 2010ern in c-Moll',
      catalogGenres,
    );
    if (asked.strategy.kind !== 'ranked_query') return;
    expect(asked.strategy.query.yearFrom).toBe(2007);
    expect(asked.strategy.query.minRating).toBe(4);
    expect(asked.strategy.query.onlyFavorites).toBe(true);
    expect(asked.strategy.query.musicalScale).toBe('minor');

    const rules = groundTranslationInPrompt(
      {
        name: 'Jazz',
        explanation: 'Jazz',
        strategy: {
          kind: 'smart_rules',
          rules: {
            version: 1,
            match: 'all',
            conditions: [
              { field: 'genre', operator: 'contains', value: 'jaz' },
              { field: 'rating', operator: 'gte', value: 4 },
            ],
            sortBy: 'recently_added',
            limit: 10,
          },
        },
      },
      'Entspannter Jazz',
      catalogGenres,
    );
    if (rules.strategy.kind !== 'smart_rules') return;
    expect(rules.strategy.rules.conditions).toEqual([
      { field: 'genre', operator: 'contains', value: 'Jazz' },
    ]);
  });

  it('relaxes hard ranked-query filters step by step', () => {
    const steps = relaxedRankedQueries({
      genres: ['Ambient'],
      artistNames: [],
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

  it('sizes the candidate shortlist at twice the limit, between 20 and 80 tracks', () => {
    expect(aiCandidatePoolSize(5)).toBe(20);
    expect(aiCandidatePoolSize(20)).toBe(40);
    expect(aiCandidatePoolSize(100)).toBe(80);
  });

  it('asks for structured output, repairs an invalid answer once, then lets the LLM pick from the shortlist', async () => {
    const { app, adminKey, mediaRoot } = await setupApp(6);
    const mock = await startMockLlm([
      // 1) translation misses "explanation" -> repair turn
      {
        status: 200,
        content: JSON.stringify({
          name: 'Ruhige Abendmusik',
          strategy: JSON.parse(RANKED_TRANSLATION).strategy as unknown,
        }),
      },
      // 2) repaired translation
      { status: 200, content: RANKED_TRANSLATION },
      // 3) re-ranking: picks #5 then #2, plus an invented number that must be ignored
      (req) => {
        const userMessage = req.body.messages[1]?.content ?? '';
        expect(userMessage).toContain('5. Artist 5 - Ambient Song 5');
        return { status: 200, content: JSON.stringify({ picks: [5, 99, 2] }) };
      },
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
    expect(body.reranked).toBe(true);
    expect(body.tracks.map((t) => t.title)).toEqual([
      'Ambient Song 5',
      'Ambient Song 2',
    ]);

    expect(mock.requests).toHaveLength(3);
    const first = mock.requests[0];
    expect(first?.body.response_format?.type).toBe('json_schema');
    expect(first?.body.response_format?.json_schema?.schema).toHaveProperty(
      'properties.strategy',
    );
    const repair = mock.requests[1]?.body.messages ?? [];
    expect(repair.at(-1)?.content).toContain('explanation');
    expect(
      isRerankRequest(
        mock.requests[2] ?? { body: { model: '', messages: [] }, raw: '' },
      ),
    ).toBe(true);
    for (const req of mock.requests) {
      expect(req.raw).not.toContain(mediaRoot);
      expect(req.raw).not.toContain('.wav');
    }
    await app.close();
  });

  it('falls back to JSON mode on servers without json_schema and keeps database order when picks are unusable', async () => {
    const { app, adminKey } = await setupApp(5);
    const mock = await startMockLlm([
      { status: 400 },
      { status: 200, content: RANKED_TRANSLATION },
      { status: 200, content: JSON.stringify({ picks: [42, 77] }) },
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
    expect(body.tracks.map((t) => t.title)).toEqual([
      'Ambient Song 1',
      'Ambient Song 2',
    ]);
    expect(mock.requests[0]?.body.response_format?.type).toBe('json_schema');
    expect(mock.requests[1]?.body.response_format?.type).toBe('json_object');
    // The endpoint is remembered: the re-ranking call goes straight to JSON mode.
    expect(mock.requests[2]?.body.response_format?.type).toBe('json_object');
    await app.close();
  });

  it('explains a missing model with the pull command', async () => {
    const { app, adminKey } = await setupApp(1);
    const mock = await startMockLlm([{ status: 404 }]);
    await enableAi(app, adminKey, mock.baseUrl);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/ai-playlists/generate',
      headers: { authorization: `Bearer ${adminKey}` },
      payload: { prompt: 'Ruhige Musik' },
    });
    expect(res.statusCode).toBe(502);
    expect(res.body).toContain('ollama pull qwen2.5:1.5b');
    await app.close();
  });

  it('scopes the catalog vocabulary to the given libraries and ranks artists by track count', async () => {
    const { app, db } = await setupApp(3);
    const repos = createRepositories(db);
    const all = repos.aiPlaylists.getUserLibraryVocabulary('nobody');
    expect(all.totalTracks).toBe(3);
    expect(all.artists).toHaveLength(3);

    const none = repos.aiPlaylists.getUserLibraryVocabulary('nobody', []);
    expect(none.totalTracks).toBe(0);
    expect(none.artists).toEqual([]);
    expect(none.genres).toEqual([]);

    const libraryIds = repos.libraries.listLibraries().map((l) => l.id);
    const scoped = repos.aiPlaylists.getUserLibraryVocabulary(
      'nobody',
      libraryIds,
    );
    expect(scoped.totalTracks).toBe(3);
    expect(scoped.genres).toEqual(['Ambient']);
    await app.close();
  });
});
