import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_VERSION,
  type BackupsResponse,
  type EnvConfig,
  parseEnvConfig,
} from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  DEFAULT_MIGRATIONS_DIR,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import {
  applyWaitingRestore,
  BackupService,
  type BackupServiceOptions,
  lastNight,
} from '../backup.js';
import { generateSessionToken } from '../crypto.js';
import { type SonoraRuntime, startSonora } from '../runtime.js';

let directory: string;
let config: EnvConfig;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-backup-'));
  config = {
    ...parseEnvConfig({
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: path.join(directory, 'sonora.db'),
      MEDIA_ROOT: path.join(directory, 'music'),
      COVER_CACHE_DIR: path.join(directory, 'covers'),
      TRANSCODE_CACHE_DIR: path.join(directory, 'transcodes'),
      RENDER_CACHE_DIR: path.join(directory, 'renders'),
      AUDIO_ANALYSIS_ENABLED: 'false',
      BACKUP_KEEP: '3',
    }),
    PORT: 0,
  };
});

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
});

const leftovers = () =>
  fs
    .readdirSync(path.join(directory, 'backups'))
    .filter((name) => name.startsWith('.'));

describe('BackupService', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;

  beforeEach(() => {
    db = createDatabase(config.DATABASE_PATH);
    runMigrations(db);
    repos = createRepositories(db);
    repos.users.createUser({
      username: 'Anna',
      passwordHash: 'x',
      roleName: 'admin',
    });
  });

  afterEach(() => {
    if (db.open) db.close();
  });

  const service = (options: Partial<BackupServiceOptions> = {}) =>
    new BackupService({ config, db, restart: () => undefined, ...options });

  it('sichert im laufenden Betrieb und bringt den alten Stand zurück', async () => {
    const backups = service();
    await backups.save('manual');
    const [backup] = await backups.list();
    expect(backup).toMatchObject({ reason: 'manual', version: APP_VERSION });
    expect(backup?.sizeBytes).toBeGreaterThan(0);
    expect(leftovers()).toEqual([]);
    expect(
      fs.statSync(await backups.locate(backup?.id ?? '')).mode & 0o077,
    ).toBe(0);

    repos.users.createUser({
      username: 'Ben',
      passwordHash: 'x',
      roleName: 'user',
    });
    await backups.prepareRestore(backup?.id ?? '');
    // Bis zum Neustart ändert sich nichts.
    expect(repos.users.listUsers()).toHaveLength(2);
    db.close();
    expect(applyWaitingRestore(config.DATABASE_PATH)).toBe(true);
    expect(applyWaitingRestore(config.DATABASE_PATH)).toBe(false);

    db = createDatabase(config.DATABASE_PATH);
    repos = createRepositories(db);
    expect(repos.users.listUsers().map(({ username }) => username)).toEqual([
      'Anna',
    ]);
    // Auch das Zurückspielen lässt sich zurücknehmen.
    const again = service();
    const before = (await again.list()).find(
      ({ reason }) => reason === 'restore',
    );
    await again.prepareRestore(before?.id ?? '');
    db.close();
    applyWaitingRestore(config.DATABASE_PATH);
    db = createDatabase(config.DATABASE_PATH);
    expect(createRepositories(db).users.listUsers()).toHaveLength(2);
  });

  it('sichert jede Nacht einmal, holt Verpasstes nach und räumt auf', async () => {
    let now = new Date(2026, 5, 1, 12, 0);
    const backups = service({ now: () => now });
    await backups.save('manual');
    expect(await backups.saveIfDue()).toBe(true);
    expect(await backups.saveIfDue()).toBe(false);
    now = new Date(2026, 5, 2, 3, 59);
    expect(await backups.saveIfDue()).toBe(false);
    for (let day = 2; day <= 6; day += 1) {
      now = new Date(2026, 5, day, 4, 5);
      expect(await backups.saveIfDue()).toBe(true);
    }
    const list = await backups.list();
    expect(list.filter(({ reason }) => reason === 'nightly')).toHaveLength(3);
    expect(list.filter(({ reason }) => reason === 'manual')).toHaveLength(1);
    expect(list[0]?.createdAt).toBe(new Date(2026, 5, 6, 4, 5).toISOString());
  });

  it('kennt die letzte Nacht', () => {
    expect(lastNight(new Date(2026, 0, 1, 3, 0))).toEqual(
      new Date(2025, 11, 31, 4, 0),
    );
    expect(lastNight(new Date(2026, 0, 1, 4, 0))).toEqual(
      new Date(2026, 0, 1, 4, 0),
    );
  });

  it('sichert vor einem Update, aber nicht bei jedem Start', async () => {
    const reasons = async () =>
      (await service().list()).map(({ reason, version }) => [reason, version]);
    await service().saveBeforeUpdate();
    expect(await reasons()).toEqual([['update', null]]);
    fs.rmSync(path.join(directory, 'backups'), { recursive: true });

    service().rememberVersion();
    await service().saveBeforeUpdate();
    expect(await reasons()).toEqual([]);

    repos.settings.setSetting('system.last_version', '1.0.0');
    await service().saveBeforeUpdate();
    expect(await reasons()).toEqual([['update', '1.0.0']]);
    fs.rmSync(path.join(directory, 'backups'), { recursive: true });

    service().rememberVersion();
    const newer = path.join(directory, 'migrations');
    fs.cpSync(DEFAULT_MIGRATIONS_DIR, newer, { recursive: true });
    fs.writeFileSync(path.join(newer, '999_neu.sql'), 'SELECT 1;');
    await service({ migrationsDir: newer }).saveBeforeUpdate();
    expect(await reasons()).toEqual([['update', APP_VERSION]]);
  });

  it('nimmt keine fremden, kaputten oder zu neuen Dateien an', async () => {
    const backups = service();
    const send = (content: Buffer) => backups.receive(Readable.from([content]));
    await expect(send(Buffer.from('Hallo Welt, kein Band'))).rejects.toThrow(
      'keine Sicherung von Sonora',
    );
    await expect(
      send(zlib.gzipSync('auch gepackt keine Datenbank')),
    ).rejects.toThrow('keine lesbare Sicherung');
    const other = path.join(directory, 'fremd.db');
    const foreign = createDatabase(other);
    foreign.exec('CREATE TABLE a (b)');
    foreign.close();
    await expect(send(fs.readFileSync(other))).rejects.toThrow(
      'keine Sonora-Daten',
    );
    await backups.save('manual');
    const [good] = await backups.list();
    const packed = fs.readFileSync(await backups.locate(good?.id ?? ''));
    await expect(send(packed.subarray(0, packed.length / 2))).rejects.toThrow(
      'beschädigt',
    );
    expect(leftovers()).toEqual([]);

    db.prepare(
      "INSERT INTO _migrations (name) VALUES ('999_zukunft.sql')",
    ).run();
    await backups.save('manual');
    const newest = (await backups.list())[0]?.id ?? '';
    await expect(backups.prepareRestore(newest)).rejects.toThrow(
      'neueren Version',
    );
    expect(applyWaitingRestore(config.DATABASE_PATH)).toBe(false);
  });

  it('gibt nur Sicherungen heraus, keine anderen Dateien', async () => {
    const backups = service();
    await backups.save('manual');
    const folder = path.join(directory, 'backups');
    fs.writeFileSync(path.join(folder, 'notiz.txt'), 'x');
    fs.symlinkSync(config.DATABASE_PATH, path.join(folder, 'verweis.db'));
    fs.copyFileSync(config.DATABASE_PATH, path.join(folder, 'von Hand.db'));
    expect((await backups.list()).map(({ id }) => id)).toEqual(
      expect.arrayContaining(['von Hand.db']),
    );
    expect(await backups.list()).toHaveLength(2);
    for (const id of ['notiz.txt', 'verweis.db', '../sonora.db', '..']) {
      await expect(backups.locate(id)).rejects.toThrow('gibt es nicht mehr');
    }
  });

  it('meldet, wenn kein Platz ist, statt still zu scheitern', async () => {
    vi.spyOn(fs.promises, 'statfs').mockResolvedValue({
      bavail: 10,
      bsize: 4096,
    } as fs.StatsFs);
    const backups = service();
    expect(await backups.saveIfDue()).toBe(false);
    vi.restoreAllMocks();
    expect((await backups.status()).lastError).toContain('zu wenig Platz');
    // Nicht alle zehn Minuten von vorn.
    expect(await backups.saveIfDue()).toBe(false);
    await backups.save('manual');
    expect((await backups.status()).lastError).toBeNull();
  });
});

describe('Sicherungen über die Schnittstelle', () => {
  let runtime: SonoraRuntime | null = null;
  let headers: Record<string, string>;

  function signIn(roleName: 'admin' | 'user', username: string) {
    const { repos } = runtime as SonoraRuntime;
    const user = repos.users.createUser({
      username,
      passwordHash: 'x',
      roleName,
    });
    const { rawToken, tokenHash } = generateSessionToken();
    repos.sessions.createSession({
      userId: user.id,
      tokenHash,
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    return { 'x-sonora-session': rawToken };
  }

  async function start(): Promise<void> {
    runtime = await startSonora(config, {
      print: () => undefined,
      restart: () => {
        const old = runtime;
        runtime = null;
        void old?.close().then(start);
      },
    });
  }

  beforeEach(async () => {
    await start();
    headers = signIn('admin', 'Anna');
  });

  afterEach(async () => {
    await runtime?.close();
    runtime = null;
  });

  const call = async (method: string, url: string, init: RequestInit = {}) => {
    const { port } = runtime?.app.server.address() as AddressInfo;
    return fetch(
      `http://127.0.0.1:${String(port)}/api/v1/admin/backups${url}`,
      {
        method,
        headers,
        ...init,
      },
    );
  };
  const status = async () =>
    (await (await call('GET', '')).json()) as BackupsResponse;

  it('sichert, lädt herunter und wieder hoch und spielt zurück', async () => {
    expect((await call('POST', '')).status).toBe(202);
    await vi.waitFor(async () => {
      expect((await status()).backups).toHaveLength(1);
    });
    const first = await status();
    const id = first.backups[0]?.id ?? '';
    expect(first).toMatchObject({ canRestore: true, job: null, keepNights: 3 });

    const file = await call('GET', `/${id}/download`);
    expect(file.headers.get('content-disposition')).toContain(id);
    const bytes = Buffer.from(await file.arrayBuffer());
    expect(bytes).toHaveLength(first.backups[0]?.sizeBytes ?? 0);

    const sent = await call('POST', `/upload?name=${id}`, {
      headers: { ...headers, 'content-type': 'application/octet-stream' },
      body: bytes,
    });
    expect(sent.status).toBe(201);
    expect(await sent.json()).toMatchObject({
      backup: {
        reason: 'upload',
        createdAt: first.backups[0]?.createdAt,
        version: APP_VERSION,
      },
    });
    expect((await call('DELETE', `/${id}`)).status).toBe(200);
    expect((await call('DELETE', `/${id}`)).status).toBe(404);

    signIn('user', 'Ben');
    const [upload] = (await status()).backups;
    const restored = await call('POST', `/${upload?.id ?? ''}/restore`);
    expect(restored.status).toBe(202);
    await vi.waitFor(async () => {
      expect((await status()).bootId).not.toBe(first.bootId);
    });
    const { repos } = runtime as unknown as SonoraRuntime;
    expect(repos.users.listUsers()).toHaveLength(1);
    expect(repos.auditLog.listRecent(1)[0]?.action).toBe(
      'admin.backup_restored',
    );
    expect((await status()).backups.map(({ reason }) => reason)).toEqual([
      'restore',
      'upload',
    ]);
  });

  it('ist nur für die Verwaltung', async () => {
    headers = signIn('user', 'Ben');
    for (const [method, url] of [
      ['GET', ''],
      ['POST', ''],
      ['GET', '/x/download'],
      ['DELETE', '/x'],
      ['POST', '/x/restore'],
      ['POST', '/upload'],
    ] as const) {
      const res = await call(method, url, {
        ...(url === '/upload'
          ? {
              headers: { ...headers, 'content-type': 'application/gzip' },
              body: 'x',
            }
          : {}),
      });
      expect([method, url, res.status]).toEqual([method, url, 403]);
    }
  });
});
