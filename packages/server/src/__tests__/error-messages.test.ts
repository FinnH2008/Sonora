import { afterEach, describe, expect, it } from 'vitest';
import {
  DatabaseError,
  parseEnvConfig,
  SonoraError,
  UpstreamError,
} from '@sonora/core';
import { createDatabase, runMigrations, type SqliteDatabase } from '@sonora/db';
import { z } from 'zod';
import { buildServer } from '../index.js';
import { describeValidationIssue } from '../validation-messages.js';

interface ErrorBody {
  error: { code: string; message: string };
}

describe('Fehlermeldungen des Servers', () => {
  let db: SqliteDatabase | undefined;

  afterEach(() => {
    db?.close();
    db = undefined;
  });

  async function makeApp() {
    db = createDatabase(':memory:');
    runMigrations(db);
    return buildServer({
      config: parseEnvConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATABASE_PATH: ':memory:',
        SETUP_TOKEN_REQUIRED: 'false',
      }),
      db,
    });
  }

  it('keeps paths and process output out of internal errors', async () => {
    const app = await makeApp();
    app.get('/boom/ffmpeg', () => {
      throw new SonoraError('ffmpeg exited with 1: /music/geheim.flac');
    });
    app.get('/boom/db', () => {
      throw new DatabaseError('SELECT * FROM users failed');
    });
    app.get('/boom/radio', () => {
      throw new UpstreamError('Der Sender schickt gerade nichts.');
    });
    try {
      for (const url of ['/boom/ffmpeg', '/boom/db']) {
        const res = await app.inject({ method: 'GET', url });
        expect(res.statusCode).toBe(500);
        expect(res.json<ErrorBody>().error.message).toMatch(
          /^Auf dem Server ist etwas schiefgegangen/,
        );
      }
      const radio = await app.inject({ method: 'GET', url: '/boom/radio' });
      expect(radio.statusCode).toBe(502);
      expect(radio.json<ErrorBody>().error).toEqual({
        code: 'UPSTREAM_ERROR',
        message: 'Der Sender schickt gerade nichts.',
      });
    } finally {
      await app.close();
    }
  });

  it('answers broken JSON with 400 instead of a server error', async () => {
    const app = await makeApp();
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'content-type': 'application/json' },
        payload: '{"username":',
      });
      expect(res.statusCode).toBe(400);
      expect(res.json<ErrorBody>().error.message).toBe(
        'Die Anfrage ist unlesbar.',
      );
    } finally {
      await app.close();
    }
  });

  it('describes validation rules in plain German', () => {
    const messages = z
      .object({
        name: z.string().min(1),
        password: z.string().min(8),
        rating: z.number().max(5),
        mode: z.enum(['a', 'b']),
        missing: z.string(),
      })
      .safeParse(
        { name: '', password: 'kurz', rating: 9, mode: 'c' },
        { error: describeValidationIssue },
      )
      .error?.issues.map((issue) => issue.message);
    expect(messages).toEqual([
      'Hier fehlt noch etwas.',
      'Das ist zu kurz, es braucht mindestens 8 Zeichen.',
      'Der Wert darf höchstens 5 sein.',
      'Diese Auswahl gibt es nicht.',
      'Es fehlt eine Angabe.',
    ]);
  });
});
