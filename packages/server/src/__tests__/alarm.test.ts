import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlarmsResponse,
  NotFoundError,
  parseEnvConfig,
  type UpnpCommandRequest,
  type UpnpRendererDevice,
  type UpnpRendererStatus,
} from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SaveAlarmInput,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import { type AlarmClock, createAlarmClock } from '../alarm-clock.js';
import { buildServer } from '../app.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';
import type { UpnpControlPoint } from '../upnp-control-point.js';

const MINUTE = 60_000;
const START = Date.parse('2026-01-12T05:59:00Z');

/** Lautsprecher im Speicher, der sich wie ein echter merkt, was er tut. */
function fakeSpeaker(id = 'bett', supportsVolume = true) {
  const state = {
    isOnline: true,
    transport: 'STOPPED' as UpnpRendererStatus['transportState'],
    volume: 55,
    muted: true,
    queue: [] as string[],
    log: [] as string[],
  };
  const device: UpnpRendererDevice = {
    id,
    udn: id,
    friendlyName: 'Schlafzimmer',
    manufacturer: null,
    modelName: null,
    modelDescription: null,
    modelNumber: null,
    ipAddress: '192.168.1.20',
    profile: 'generic-hifi',
    profileLabel: 'Hi-Fi',
    supportsVolume,
    supportsMute: true,
    supportsSeek: true,
    iconUrl: null,
    lastSeenAt: '2026-01-01T00:00:00.000Z',
  };
  const list = () => ({
    renderers: state.isOnline ? [device] : [],
    lastScanAt: null,
  });
  const getStatus = async (): Promise<UpnpRendererStatus> => {
    if (!state.isOnline) throw new NotFoundError('weg');
    return {
      rendererId: id,
      transportState: state.transport,
      volume: state.volume,
      muted: state.muted,
      positionSec: 0,
      durationSec: 0,
      currentTitle: null,
      currentArtist: null,
      currentAlbum: null,
      currentArtUrl: null,
      currentUri: null,
      queueIndex: null,
      queueLength: 0,
      queueRevision: null,
      queueNextIndex: null,
      queueEnded: false,
      repeat: 'off',
      shuffle: false,
      radioStationId: null,
      sleepMode: 'off',
      sleepRemainingSec: null,
      sound: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
  };
  const upnp: UpnpControlPoint = {
    listRenderers: list,
    discoverRenderers: async () => list(),
    registerRendererByLocation: async () => (state.isOnline ? device : null),
    getRendererLocation: () => 'http://192.168.1.20/device.xml',
    getStatus,
    castMedia: getStatus,
    castQueue: async (_id, items) => {
      state.transport = 'PLAYING';
      state.queue = items.map((item) => item.title);
      state.log.push(`play@${String(state.volume)}`);
      return {
        status: await getStatus(),
        queuedCount: items.length,
        nextQueued: false,
      };
    },
    updateQueue: getStatus,
    getQueue: () => null,
    sendCommand: async (_id, command: UpnpCommandRequest) => {
      if (command.command === 'volume') state.volume = command.volume;
      if (command.command === 'mute') state.muted = command.muted;
      if (command.command === 'stop') state.transport = 'STOPPED';
      state.log.push(command.command);
      return getStatus();
    },
    close: () => undefined,
  };
  return { upnp, state };
}

function alarmInput(overrides: Partial<SaveAlarmInput> = {}): SaveAlarmInput {
  return {
    minuteOfDay: 7 * 60,
    weekdays: [],
    timeZone: 'Europe/Berlin',
    source: 'favorites',
    sourceId: null,
    rendererId: 'bett',
    rendererName: 'Schlafzimmer',
    rendererLocation: 'http://192.168.1.20/device.xml',
    volume: 33,
    fadeMinutes: 10,
    isEnabled: true,
    nextRunAt: '2026-01-12T06:00:00.000Z',
    ...overrides,
  };
}

describe('Musik-Wecker', () => {
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let userId: string;
  let trackIds: string[];
  let nowMs: number;
  let speaker: ReturnType<typeof fakeSpeaker>;
  let clock: AlarmClock;

  beforeEach(() => {
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    userId = repos.users.createUser({
      username: 'mara',
      passwordHash: 'x',
      roleName: 'admin',
    }).id;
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
    nowMs = START;
    speaker = fakeSpeaker();
    clock = createAlarmClock({
      repos,
      upnp: speaker.upnp,
      buildQueue: async (_user, _renderer, ids) =>
        ids.map((title) => ({
          streamUrl: '',
          mimeType: 'audio/flac',
          contentFeatures: '',
          title,
        })),
      logger: { info: () => undefined, warn: () => undefined },
      now: () => nowMs,
    });
  });

  afterEach(() => {
    clock.close();
    db.close();
  });

  const ringOf = (id: string) =>
    clock.withRing(repos.alarms.getForUser(id, userId)).ring;
  /** Läuft in Schritten von zehn Sekunden weiter. */
  async function passMinutes(minutes: number): Promise<void> {
    for (let i = 0; i < minutes * 6; i += 1) {
      nowMs += 10_000;
      await clock.tick();
    }
  }

  it('beginnt leise, wird lauter und schaltet sich als einmaliger Wecker aus', async () => {
    repos.favorites.star({
      userId,
      entityType: 'track',
      targetId: trackIds[1] ?? '',
    });
    const alarm = repos.alarms.create(userId, alarmInput());
    await clock.tick();
    expect(speaker.state.log).toEqual([]);

    await passMinutes(1);
    expect(speaker.state.log.slice(0, 3)).toEqual(['mute', 'volume', 'play@3']);
    expect(speaker.state.queue).toEqual([trackIds[1]]);
    expect(ringOf(alarm.id)?.phase).toBe('rising');

    await passMinutes(5);
    expect(speaker.state.volume).toBeGreaterThan(8);
    expect(speaker.state.volume).toBeLessThan(25);
    await passMinutes(6);
    expect(speaker.state.volume).toBe(33);
    expect(ringOf(alarm.id)?.phase).toBe('playing');

    const stored = repos.alarms.getForUser(alarm.id, userId);
    expect(stored).toMatchObject({
      isEnabled: false,
      nextRunAt: null,
      lastOutcome: 'rang',
    });
    await clock.stop(alarm.id);
    expect(speaker.state).toMatchObject({ transport: 'STOPPED', volume: 55 });
  });

  it('stellt sich auf den nächsten Wochentag und nimmt ohne Lieblingslieder die Mediathek', async () => {
    const alarm = repos.alarms.create(userId, alarmInput({ weekdays: [1, 2] }));
    await passMinutes(1);
    expect(repos.alarms.getForUser(alarm.id, userId)).toMatchObject({
      isEnabled: true,
      nextRunAt: '2026-01-13T06:00:00.000Z',
    });
    expect([...speaker.state.queue].sort()).toEqual([...trackIds].sort());
  });

  it('lässt den Lautsprecher in Ruhe, sobald jemand eingreift', async () => {
    const alarm = repos.alarms.create(userId, alarmInput());
    await passMinutes(3);
    speaker.state.volume = 12;
    await passMinutes(5);
    expect(speaker.state.volume).toBe(12);
    expect(ringOf(alarm.id)).toBeNull();

    await clock.test(alarm);
    await clock.tick();
    speaker.state.transport = 'STOPPED';
    await passMinutes(1);
    expect(ringOf(alarm.id)).toBeNull();
    expect(speaker.state.transport).toBe('STOPPED');
  });

  it('schlummert neun Minuten und beginnt dann wieder leise', async () => {
    const alarm = repos.alarms.create(userId, alarmInput());
    await passMinutes(6);
    await clock.snooze(alarm.id);
    expect(speaker.state.transport).toBe('STOPPED');
    expect(ringOf(alarm.id)?.phase).toBe('snoozed');
    await passMinutes(8);
    expect(speaker.state.transport).toBe('STOPPED');
    await passMinutes(2);
    expect(speaker.state.transport).toBe('PLAYING');
    expect(speaker.state.volume).toBeLessThan(10);
    await clock.stop(alarm.id);
    expect(speaker.state.volume).toBe(55);
    await expect(clock.stop(alarm.id)).rejects.toThrow(NotFoundError);
  });

  it('sucht einen fehlenden Lautsprecher weiter und meldet, wenn er nicht kommt', async () => {
    speaker.state.isOnline = false;
    const alarm = repos.alarms.create(userId, alarmInput());
    await passMinutes(3);
    expect(ringOf(alarm.id)?.phase).toBe('starting');
    speaker.state.isOnline = true;
    await passMinutes(1);
    expect(speaker.state.transport).toBe('PLAYING');

    await clock.stop(alarm.id);
    speaker.state.isOnline = false;
    repos.alarms.schedule(alarm.id, new Date(nowMs).toISOString());
    await passMinutes(7);
    expect(ringOf(alarm.id)).toBeNull();
    expect(repos.alarms.getForUser(alarm.id, userId).lastOutcome).toBe(
      'speaker_missing',
    );
  });

  it('klingelt nicht Stunden zu spät und nicht für gesperrte Konten', async () => {
    const alarm = repos.alarms.create(userId, alarmInput());
    nowMs = START + 120 * MINUTE;
    await clock.tick();
    expect(speaker.state.log).toEqual([]);
    expect(repos.alarms.getForUser(alarm.id, userId).lastOutcome).toBe(
      'missed',
    );

    repos.alarms.schedule(alarm.id, new Date(nowMs).toISOString());
    db.prepare('UPDATE users SET is_active = 0').run();
    await passMinutes(1);
    expect(speaker.state.log).toEqual([]);
  });
});

describe('Wecker-Schnittstelle', () => {
  it('legt an, schaltet, probiert aus und löscht, aber nur die eigenen', async () => {
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-alarm-'));
    const db = createDatabase(':memory:');
    runMigrations(db);
    const speaker = fakeSpeaker();
    const app = await buildServer({
      config: parseEnvConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATABASE_PATH: ':memory:',
        COVER_CACHE_DIR: cache,
        AUDIO_ANALYSIS_ENABLED: 'false',
        DLNA_ENABLED: 'false',
      }),
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
      upnpControlPoint: speaker.upnp,
    });
    try {
      const setup = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'admin', password: 'SuperSecurePassword123!' },
      });
      const cookie = String(setup.headers['set-cookie']).split(';')[0] ?? '';
      const call = async (
        method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url: string,
        payload?: object,
      ) => {
        const res = await app.inject({
          method,
          url: `/api/v1/alarms${url}`,
          headers: { cookie },
          ...(payload ? { payload } : {}),
        });
        return { code: res.statusCode, body: res.json<AlarmsResponse>() };
      };
      const {
        rendererName: _n,
        rendererLocation: _l,
        nextRunAt: _r,
        ...body
      } = alarmInput({ weekdays: [1, 2, 3, 4, 5] });

      expect(
        (await app.inject({ method: 'GET', url: '/api/v1/alarms' })).statusCode,
      ).toBe(401);
      const wrong = { ...body, rendererId: 'unbekannt' };
      expect((await call('POST', '', wrong)).code).toBe(400);
      const created = await call('POST', '', body);
      expect(created.code).toBe(201);
      const alarm = created.body.alarms[0];
      expect(alarm).toMatchObject({
        rendererName: 'Schlafzimmer',
        weekdays: [1, 2, 3, 4, 5],
        ring: null,
      });
      expect(JSON.stringify(alarm)).not.toContain('device.xml');
      const id = `/${alarm?.id ?? ''}`;

      createRepositories(db).settings.setSetting('dlna.enabled', false);
      expect((await call('POST', '', body)).code).toBe(400);
      createRepositories(db).settings.setSetting('dlna.enabled', true);

      const off = await call('PATCH', id, { isEnabled: false });
      expect(off.body.alarms[0]).toMatchObject({
        isEnabled: false,
        nextRunAt: null,
      });
      // Ein ausgeschalteter Lautsprecher darf das Ändern nicht verhindern.
      speaker.state.isOnline = false;
      const changed = await call('PUT', id, { ...body, volume: 20 });
      expect(changed.body.alarms[0]).toMatchObject({
        volume: 20,
        isEnabled: true,
        rendererName: 'Schlafzimmer',
      });
      expect((await call('POST', `${id}/test`)).code).toBe(400);

      const other = createRepositories(db).users.createUser({
        username: 'gast',
        passwordHash: 'x',
        roleName: 'user',
      });
      db.prepare('UPDATE alarms SET user_id = ?').run(other.id);
      expect((await call('GET', '')).body.alarms).toEqual([]);
      expect((await call('DELETE', id)).code).toBe(404);
      db.prepare(
        "UPDATE alarms SET user_id = (SELECT id FROM users WHERE username = 'admin')",
      ).run();
      expect((await call('DELETE', id)).body.alarms).toEqual([]);
    } finally {
      await app.close();
      if (db.open) db.close();
      fs.rmSync(cache, { recursive: true, force: true });
    }
  });
});
