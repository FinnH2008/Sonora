import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import { buildServer } from '../app.js';
import {
  hashPasswordArgon2id,
  TEST_ARGON2ID_PARAMS,
  verifyPasswordArgon2id,
} from '../crypto.js';
import { rescuePassword } from '../password-rescue.js';

const OLD = 'altes-Passwort-1';
const NEW = 'neues-Passwort-2';

describe('Passwörter', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let app: FastifyInstance;

  beforeEach(async () => {
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    app = await buildServer({
      config: parseEnvConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
      db,
    });
    const passwordHash = hashPasswordArgon2id(OLD, TEST_ARGON2ID_PARAMS);
    repos.users.createUser({
      username: 'Anna',
      passwordHash,
      roleName: 'admin',
    });
    repos.users.createUser({ username: 'Ben', passwordHash, roleName: 'user' });
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  async function signIn(username: string, password = OLD) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    return {
      status: res.statusCode,
      headers: { 'x-sonora-session': String(res.headers['x-sonora-session']) },
    };
  }

  const post = (
    url: string,
    headers: Record<string, string>,
    payload: object,
  ) => app.inject({ method: 'POST', url, headers, payload });

  const isSignedIn = async (headers: Record<string, string>) =>
    (await app.inject({ url: '/api/auth/me', headers })).statusCode === 200;

  it('ändert das eigene Passwort und meldet nur die anderen Geräte ab', async () => {
    const here = await signIn('Ben');
    const phone = await signIn('Ben');
    const anna = await signIn('Anna');

    const res = await post('/api/auth/password', here.headers, {
      currentPassword: OLD,
      newPassword: NEW,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', signedOutDevices: 1 });
    expect(await isSignedIn(here.headers)).toBe(true);
    expect(await isSignedIn(phone.headers)).toBe(false);
    expect(await isSignedIn(anna.headers)).toBe(true);
    expect((await signIn('Ben')).status).toBe(401);
    expect((await signIn('Ben', NEW)).status).toBe(200);
    expect(repos.auditLog.listRecent(1)[0]).toMatchObject({
      action: 'user.password_changed',
    });
  });

  it('lehnt falsche, kurze und gleiche Passwörter ab, ohne abzumelden', async () => {
    const ben = await signIn('Ben');
    const attempts = [
      { currentPassword: 'geraten!', newPassword: NEW },
      { currentPassword: OLD, newPassword: 'kurz' },
      { currentPassword: OLD, newPassword: OLD },
      { newPassword: NEW },
    ];
    for (const payload of attempts) {
      const res = await post('/api/auth/password', ben.headers, payload);
      expect(res.statusCode).toBe(400);
    }
    expect(await isSignedIn(ben.headers)).toBe(true);
    expect((await signIn('Ben')).status).toBe(200);
    expect(
      (await post('/api/auth/password', {}, attempts[0] ?? {})).statusCode,
    ).toBe(401);
  });

  it('bremst Raten über eine offene Sitzung wie bei der Anmeldung', async () => {
    const ben = await signIn('Ben');
    const guess = () =>
      post('/api/auth/password', ben.headers, {
        currentPassword: 'geraten!',
        newPassword: NEW,
      });
    for (let i = 0; i < 5; i += 1) await guess();
    const res = await post('/api/auth/password', ben.headers, {
      currentPassword: OLD,
      newPassword: NEW,
    });
    expect(res.statusCode).toBe(429);
  });

  it('lässt nur die Verwaltung anderen ein neues Passwort geben', async () => {
    const ben = await signIn('Ben');
    const anna = await signIn('Anna');
    const benId = repos.users.findUserByUsername('Ben')?.id ?? '';
    const annaId = repos.users.findUserByUsername('Anna')?.id ?? '';
    const reset = (id: string, headers: Record<string, string>) =>
      post(`/api/admin/users/${id}/password`, headers, { password: NEW });

    expect((await reset(annaId, ben.headers)).statusCode).toBe(403);
    expect((await reset(annaId, anna.headers)).statusCode).toBe(400);
    expect((await reset('gibt-es-nicht', anna.headers)).statusCode).toBe(404);

    repos.users.recordFailedLogin(benId, '2999-01-01T00:00:00.000Z');
    const res = await reset(benId, anna.headers);
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(NEW);
    expect(await isSignedIn(ben.headers)).toBe(false);
    expect((await signIn('Ben', NEW)).status).toBe(200);
  });

  describe('Notfall über RESET_PASSWORD_FOR', () => {
    const run = (name: string): string => {
      let printed = '';
      rescuePassword(
        parseEnvConfig({ NODE_ENV: 'test', RESET_PASSWORD_FOR: name }),
        repos,
        (text) => {
          printed += text;
        },
      );
      return printed;
    };
    const readPassword = (text: string) =>
      /^ +((?:[A-Za-z2-9]{4}-){3}[A-Za-z2-9]{4})$/m.exec(text)?.[1] ?? '';
    const isValid = (password: string) =>
      verifyPasswordArgon2id(
        password,
        repos.users.findUserByUsername('Anna')?.passwordHash ?? '',
      );

    it('setzt es genau einmal, bis die Variable wieder weg ist', async () => {
      const anna = await signIn('Anna');
      const first = readPassword(run('anna'));
      expect(isValid(first)).toBe(true);
      expect(await isSignedIn(anna.headers)).toBe(false);

      expect(run('anna')).toContain('schon neu gesetzt');
      expect(isValid(first)).toBe(true);

      expect(run('')).toBe('');
      const second = readPassword(run('anna'));
      expect(second).not.toBe(first);
      expect(isValid(second)).toBe(true);
    });

    it('nennt die vorhandenen Konten, wenn der Name nicht stimmt', () => {
      expect(run('Clara')).toContain('Vorhanden: Anna, Ben');
      expect(isValid(OLD)).toBe(true);
    });
  });
});
