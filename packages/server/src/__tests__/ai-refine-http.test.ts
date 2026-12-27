import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type AiPlaylistsStatusResponse,
  type AiQuestionResponse,
  type GenerateAiPlaylistResponse,
  parseEnvConfig,
  type PlaylistDetailResponse,
  type RefineAiPlaylistResponse,
} from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import { writeSyntheticAudioFile } from '@sonora/scanner';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer, TEST_ARGON2ID_PARAMS } from '../index.js';

const PASSWORD = 'AdminPassword!2026';
const WISH = JSON.stringify({
  name: 'Abendruhe',
  explanation: 'Ambient aus deiner Sammlung.',
  genres: ['Ambient'],
  energy: 'low',
  mood: 'any',
  danceable: 'any',
  acoustic: 'any',
});

type Reply<T> = T | AiQuestionResponse;

/** Alle Fragen beantwortet hier der Test: so, als liefe die KI auf dem PC. */
describe('An einer KI-Playlist weiterarbeiten', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-ai-refine-'));
  let db: SqliteDatabase;
  let app: Awaited<ReturnType<typeof buildServer>>;
  let admin = '';
  let guest = '';

  async function login(username: string): Promise<string> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password: PASSWORD },
    });
    return String(response.headers['set-cookie']).split(';')[0] ?? '';
  }

  const send = async (cookie: string, url: string, payload: object) => {
    const response = await app.inject({
      method: 'POST',
      url,
      headers: { cookie },
      payload,
    });
    return { status: response.statusCode, body: response.json<unknown>() };
  };

  /** Beantwortet Fragen der Reihe nach und liefert das Ergebnis. */
  async function converse<T>(
    url: string,
    payload: object,
    answers: string[],
    cookie = admin,
  ) {
    const questions: AiQuestionResponse['question'][] = [];
    let { status, body } = await send(cookie, url, {
      ...payload,
      engine: 'client',
    });
    while (typeof body === 'object' && body && 'question' in body) {
      const { question } = body as AiQuestionResponse;
      questions.push(question);
      const content = answers.shift() ?? '{"drop":[]}';
      ({ status, body } = await send(
        cookie,
        `/api/v1/ai-playlists/questions/${question.id}/answer`,
        { content },
      ));
    }
    return { status, result: body as T, questions };
  }

  const refine = (payload: object, answer: object) =>
    converse<RefineAiPlaylistResponse>('/api/v1/ai-playlists/refine', payload, [
      JSON.stringify(answer),
    ]);

  beforeAll(async () => {
    const mediaRoot = path.join(tmpDir, 'music');
    for (const [genre, artist] of [
      ['Ambient', 'Weite'],
      ['Rock', 'Lautstark'],
    ] as const) {
      for (let index = 1; index <= 8; index += 1) {
        writeSyntheticAudioFile(
          path.join(mediaRoot, genre, `${String(index)}.wav`),
          {
            title: `${genre} Stück ${String(index)}`,
            artists: [`${artist} ${String(index % 4)}`],
            albumArtist: `${artist} ${String(index % 4)}`,
            album: `${genre} ${String(index % 4)}`,
            trackNumber: index,
            discNumber: 1,
            year: 2010 + index,
            genres: [genre],
            durationMs: 1100,
            sampleRateHz: 8000,
            channels: 1,
            frequencyHz: 200 + index * 20,
          },
        );
      }
    }
    db = createDatabase(':memory:');
    runMigrations(db);
    app = await buildServer({
      config: parseEnvConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATABASE_PATH: ':memory:',
        MEDIA_ROOT: mediaRoot,
        COVER_CACHE_DIR: path.join(tmpDir, 'covers'),
        TRANSCODE_CACHE_DIR: path.join(tmpDir, 'transcodes'),
        SETUP_TOKEN_REQUIRED: 'false',
        AUDIO_ANALYSIS_ENABLED: 'false',
        AUTO_CREATE_DEFAULT_LIBRARY: 'false',
        // Ohne KI auf dem Server: Es geht trotzdem.
        AI_LLM_ENABLED: 'false',
      }),
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });
    await app.inject({
      method: 'POST',
      url: '/api/setup',
      payload: { username: 'admin', password: PASSWORD },
    });
    admin = await login('admin');
    const { body } = await send(admin, '/api/v1/admin/libraries', {
      name: 'Musik',
      rootPath: mediaRoot,
      isEnabled: true,
    });
    const { library } = body as { library: { id: string } };
    await send(admin, `/api/v1/admin/libraries/${library.id}/scan`, {
      waitForCompletion: true,
    });
    const created = await send(admin, '/api/admin/users', {
      username: 'gast',
      password: PASSWORD,
      role: 'user',
    });
    const { user } = created.body as { user: { id: string } };
    await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${user.id}/libraries`,
      headers: { cookie: admin },
      payload: { mode: 'restricted', libraryIds: [] },
    });
    guest = await login('gast');
  }, 60_000);

  afterAll(async () => {
    await app.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function generate() {
    const { result } = await converse<GenerateAiPlaylistResponse>(
      '/api/v1/ai-playlists/generate',
      { prompt: 'Ruhige Musik für den Abend', limit: 6 },
      [WISH],
    );
    return result;
  }

  it('baut mit einem Modell auf dem Gerät eine Playlist und macht daran weiter', async () => {
    const first = await converse<GenerateAiPlaylistResponse>(
      '/api/v1/ai-playlists/generate',
      { prompt: 'Ruhige Musik für den Abend', limit: 6 },
      [WISH],
    );
    expect(first.status).toBe(200);
    // Erst der Wunsch, dann die Prüfung der Auswahl.
    expect(first.questions).toHaveLength(2);
    expect(first.questions[0]?.schema).toMatchObject({ type: 'object' });
    expect(first.result.translation.name).toBe('Abendruhe');
    expect(first.result.tracks).toHaveLength(6);
    expect(first.result.draft).toMatchObject({
      wish: 'Ruhige Musik für den Abend',
      query: { genres: ['Ambient'] },
      flow: 'mixed',
    });

    const trackIds = first.result.tracks.map(({ id }) => id);
    const second = await refine(
      { message: 'mehr Rock bitte', trackIds, draft: first.result.draft },
      { more: ['Rock'], without: [], changes: [] },
    );
    expect(second.status).toBe(200);
    const [question] = second.questions;
    expect(JSON.stringify(question?.messages)).toContain(
      '<request>mehr Rock bitte</request>',
    );
    // Titel und Künstler erfährt die KI hier nicht.
    expect(JSON.stringify(question)).not.toContain('Ambient Stück');
    const { tracks, addedIds, removedIds, reply, draft } = second.result;
    expect(tracks).toHaveLength(6);
    expect(addedIds.length).toBeGreaterThan(0);
    expect(removedIds).toHaveLength(addedIds.length);
    expect(tracks.filter(({ id }) => addedIds.includes(id))).toSatisfy(
      (added: typeof tracks) =>
        added.every(({ title }) => title.startsWith('Rock')),
    );
    expect(reply).toContain('Mehr Rock ist drin.');
    expect(draft.query.genres).toEqual(['Rock', 'Ambient']);
  });

  it('nimmt Künstler und einzelne Titel raus', async () => {
    const { tracks, draft } = await generate();
    const artist = tracks[0]?.artistName ?? '';
    const trackIds = tracks.map(({ id }) => id);
    const without = await refine(
      { message: `ohne ${artist.toLowerCase()}`, trackIds, draft },
      { more: [], without: [artist], changes: [] },
    );
    expect(without.result.tracks.length).toBeGreaterThan(0);
    expect(
      without.result.tracks.some(({ artistName }) => artistName === artist),
    ).toBe(false);

    const dropped = await refine(
      { message: 'das zweite Lied raus', trackIds, draft },
      { more: [], without: [], changes: ['shorter'] },
    );
    expect(dropped.result.removedIds).toEqual([trackIds[1]]);
    expect(dropped.result.understood).toBe(true);
  });

  it('arbeitet auch an Playlists weiter, die nicht von der KI sind', async () => {
    const { tracks } = await generate();
    const { result } = await refine(
      {
        message: 'nur 3 Titel',
        trackIds: [...tracks.map(({ id }) => id), 'gibt-es-nicht'],
      },
      { songs: 3, minutes: null, changes: [] },
    );
    expect(result.tracks).toHaveLength(3);
    expect(result.reply).toContain('Kürzer: jetzt 3 Titel.');
  });

  it('sagt ehrlich, wenn es nichts verstanden hat', async () => {
    const { tracks, draft } = await generate();
    const trackIds = tracks.map(({ id }) => id);
    const { result } = await refine(
      { message: 'Wie wird das Wetter?', trackIds, draft },
      { changes: [] },
    );
    expect(result.understood).toBe(false);
    expect(result.tracks.map(({ id }) => id)).toEqual(trackIds);
    const broken = await converse<{ message: string }>(
      '/api/v1/ai-playlists/refine',
      { message: 'ruhiger', trackIds, draft },
      ['Klar, mache ich!'],
    );
    expect(broken.status).toBe(502);
  });

  it('nimmt Antworten nur vom Fragenden und nur einmal', async () => {
    const start = await send(admin, '/api/v1/ai-playlists/generate', {
      prompt: 'Etwas zum Einschlafen',
      engine: 'client',
    });
    const { question } = start.body as Reply<AiQuestionResponse>;
    const url = `/api/v1/ai-playlists/questions/${question.id}/answer`;
    const status = await app.inject({
      url: '/api/v1/ai-playlists/status',
      headers: { cookie: admin },
    });
    expect(status.json<AiPlaylistsStatusResponse>().wish?.phase).toBe(
      'reading',
    );

    expect((await send(guest, url, { content: WISH })).status).toBe(404);
    expect((await send(admin, url, {})).status).toBe(400);
    const failed = await send(admin, url, {
      problem: 'Der Speicher reicht für dieses Modell nicht.',
    });
    expect(failed.status).toBe(502);
    expect(JSON.stringify(failed.body)).toContain('Der Speicher reicht');
    expect((await send(admin, url, { content: WISH })).status).toBe(404);
    const after = await app.inject({
      url: '/api/v1/ai-playlists/status',
      headers: { cookie: admin },
    });
    expect(after.json<AiPlaylistsStatusResponse>().wish).toBeNull();
  });

  it('beendet einen alten Wunsch, wenn ein neuer kommt', async () => {
    const first = await send(admin, '/api/v1/ai-playlists/generate', {
      prompt: 'Etwas zum Einschlafen',
      engine: 'client',
    });
    const { question } = first.body as AiQuestionResponse;
    await generate();
    const late = await send(
      admin,
      `/api/v1/ai-playlists/questions/${question.id}/answer`,
      { content: WISH },
    );
    expect(late.status).toBe(404);
  });

  it('sichert die neue Fassung in dieselbe Playlist', async () => {
    const { tracks } = await generate();
    const [first, second, third, fourth] = tracks.map(({ id }) => id);
    const created = await send(admin, '/api/v1/playlists', { name: 'Abend' });
    const { playlist } = created.body as { playlist: { id: string } };
    const replace = async (trackIds: unknown[], cookie = admin) => {
      const response = await app.inject({
        method: 'PUT',
        url: `/api/v1/playlists/${playlist.id}/tracks/all`,
        headers: { cookie },
        payload: { trackIds },
      });
      const { entries = [] } = response.json<Partial<PlaylistDetailResponse>>();
      return { status: response.statusCode, entries };
    };
    const before = await replace([first, second, third]);
    expect(before.entries.map(({ track }) => track.id)).toEqual([
      first,
      second,
      third,
    ]);
    const after = await replace([third, fourth, first]);
    expect(after.entries.map(({ track }) => track.id)).toEqual([
      third,
      fourth,
      first,
    ]);
    // Was bleibt, ist noch derselbe Eintrag.
    expect(after.entries[0]?.entry.id).toBe(before.entries[2]?.entry.id);

    expect((await replace([first, 'weg'])).status).toBe(404);
    expect((await replace([])).status).toBe(400);
    expect((await replace([first], guest)).status).toBe(403);
    expect((await replace([first])).entries).toHaveLength(1);
  });

  it('gibt keine Titel aus fremden Bibliotheken her', async () => {
    const { tracks, draft } = await generate();
    const payload = {
      message: 'das zweite Lied raus',
      trackIds: tracks.map(({ id }) => id),
      draft,
    };
    const { status } = await converse(
      '/api/v1/ai-playlists/refine',
      payload,
      ['{"changes":[]}'],
      guest,
    );
    expect(status).toBe(404);
    const plain = await send(guest, '/api/v1/ai-playlists/refine', {
      ...payload,
      message: 'x',
    });
    expect(plain.status).toBe(400);
  });
});
