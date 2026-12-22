import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ForbiddenError,
  calculateJamDriftCorrection,
  computeAuthoritativeJamPositionMs,
  type JamEventPayload,
  type JamSession,
  MAX_JAM_QUEUE_ITEMS,
  NotFoundError,
  parseEnvConfig,
  type PartyGuestSession,
  type PartyGuestStateResponse,
} from '@sonora/core';
import { createDatabase, createRepositories, runMigrations } from '@sonora/db';
import {
  createSyntheticPngBuffer,
  scanLibrary,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import { buildServer, TEST_ARGON2ID_PARAMS } from '../index.js';
import { JamSessionManager } from '../jam.js';

function collectSseEvents(
  url: string,
  cookieHeader: string,
): {
  events: JamEventPayload[];
  waitForEvent: (
    predicate: (ev: JamEventPayload) => boolean,
    timeoutMs?: number,
  ) => Promise<JamEventPayload>;
  waitForClose: (timeoutMs?: number) => Promise<void>;
  close: () => void;
} {
  const events: JamEventPayload[] = [];
  const waiters: Array<{
    predicate: (ev: JamEventPayload) => boolean;
    resolve: (ev: JamEventPayload) => void;
    reject: (err: Error) => void;
  }> = [];
  const closeWaiters: Array<() => void> = [];
  let closed = false;

  const req = http.get(
    url,
    {
      headers: {
        Cookie: cookieHeader,
        Accept: 'text/event-stream',
      },
    },
    (res) => {
      res.setEncoding('utf8');
      let buffer = '';
      res.on('data', (chunk: string) => {
        buffer += chunk;
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          for (const line of frame.split('\n')) {
            if (line.startsWith('data: ')) {
              const jsonStr = line.slice(6).trim();
              try {
                const parsed = JSON.parse(jsonStr) as JamEventPayload;
                events.push(parsed);
                for (let i = waiters.length - 1; i >= 0; i -= 1) {
                  const waiter = waiters[i];
                  if (waiter && waiter.predicate(parsed)) {
                    waiters.splice(i, 1);
                    waiter.resolve(parsed);
                  }
                }
              } catch {
                // ignore
              }
            }
          }
        }
      });
      res.on('end', () => {
        closed = true;
        for (const cb of closeWaiters.splice(0)) {
          cb();
        }
      });
    },
  );

  return {
    events,
    waitForEvent(predicate, timeoutMs = 4000) {
      const existing = events.find(predicate);
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise<JamEventPayload>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Timed out waiting for SSE event'));
        }, timeoutMs);
        waiters.push({
          predicate,
          resolve: (ev) => {
            clearTimeout(timer);
            resolve(ev);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });
      });
    },
    waitForClose(timeoutMs = 4000) {
      if (closed) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('Timed out waiting for SSE stream close'));
        }, timeoutMs);
        closeWaiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
    close() {
      req.destroy();
    },
  };
}

describe('Prompt 16: Shared Listening Sessions (Jam)', () => {
  let tempDir: string;
  let mediaRoot: string;
  let coverCacheDir: string;
  let transcodeCacheDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-jam-test-'));
    mediaRoot = path.join(tempDir, 'media');
    coverCacheDir = path.join(tempDir, 'covers');
    transcodeCacheDir = path.join(tempDir, 'transcodes');
    fs.mkdirSync(mediaRoot, { recursive: true });
    fs.mkdirSync(coverCacheDir, { recursive: true });
    fs.mkdirSync(transcodeCacheDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes server-authoritative playback position and client drift correction thresholds accurately', () => {
    // 1. Paused state stays at basePositionMs regardless of elapsed time
    expect(
      computeAuthoritativeJamPositionMs(
        {
          isPlaying: false,
          basePositionMs: 12_500,
          anchorServerTimeMs: 100_000,
          playbackRate: 1.0,
          trackDurationMs: 180_000,
        },
        115_000,
      ),
    ).toBe(12_500);

    // 2. Playing state advances by elapsed time * playbackRate and clamps to trackDurationMs
    expect(
      computeAuthoritativeJamPositionMs(
        {
          isPlaying: true,
          basePositionMs: 10_000,
          anchorServerTimeMs: 100_000,
          playbackRate: 1.0,
          trackDurationMs: 180_000,
        },
        104_250,
      ),
    ).toBe(14_250);

    expect(
      computeAuthoritativeJamPositionMs(
        {
          isPlaying: true,
          basePositionMs: 175_000,
          anchorServerTimeMs: 100_000,
          playbackRate: 1.0,
          trackDurationMs: 180_000,
        },
        110_000,
      ),
    ).toBe(180_000);

    // 3. Drift correction: <250ms => 'none', 250..1200ms => 'soft_seek', >1200ms => 'hard_seek'
    const inSync = calculateJamDriftCorrection({
      localPositionMs: 15_120,
      serverPositionMs: 15_000,
      elapsedSinceReceiptMs: 50,
      isPlaying: true,
      playbackRate: 1.0,
    });
    expect(inSync.action).toBe('none');
    expect(inSync.absDriftMs).toBe(70);

    const softDrift = calculateJamDriftCorrection({
      localPositionMs: 15_600,
      serverPositionMs: 15_000,
      elapsedSinceReceiptMs: 0,
      isPlaying: true,
      playbackRate: 1.0,
    });
    expect(softDrift.action).toBe('soft_seek');
    expect(softDrift.absDriftMs).toBe(600);

    const hardDrift = calculateJamDriftCorrection({
      localPositionMs: 20_000,
      serverPositionMs: 15_000,
      elapsedSinceReceiptMs: 100,
      isPlaying: true,
      playbackRate: 1.0,
    });
    expect(hardDrift.action).toBe('hard_seek');
    expect(hardDrift.expectedPositionMs).toBe(15_100);
  });

  it('enforces per-session authorization, roles (host controls vs listener suggestions), join/leave, host change, SSE reconnect, and clean teardown', async () => {
    const track1Path = path.join(mediaRoot, '01 - Horizon Jam.wav');
    const track2Path = path.join(mediaRoot, '02 - Midnight Sync.wav');
    const track3Path = path.join(mediaRoot, '03 - Suggested Pulse.wav');

    writeSyntheticAudioFile(track1Path, {
      title: 'Horizon Jam',
      artists: ['Studio Ensemble'],
      album: 'Jam Sessions Vol. 1',
      trackNumber: 1,
      year: 2025,
      genres: ['Electronic'],
      durationMs: 60_000,
      sampleRateHz: 8000,
      channels: 1,
      frequencyHz: 440,
    });
    writeSyntheticAudioFile(track2Path, {
      title: 'Midnight Sync',
      artists: ['Studio Ensemble'],
      album: 'Jam Sessions Vol. 1',
      trackNumber: 2,
      year: 2025,
      genres: ['Ambient'],
      durationMs: 60_000,
      sampleRateHz: 8000,
      channels: 1,
      frequencyHz: 523.25,
    });
    writeSyntheticAudioFile(track3Path, {
      title: 'Suggested Pulse',
      artists: ['Studio Ensemble'],
      album: 'Jam Sessions Vol. 1',
      trackNumber: 3,
      year: 2025,
      genres: ['Ambient'],
      durationMs: 60_000,
      sampleRateHz: 8000,
      channels: 1,
      frequencyHz: 329.63,
    });

    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Jam Library',
      rootPath: mediaRoot,
      isEnabled: true,
    });
    await scanLibrary(repos, lib.id, {
      coverCacheDir,
    });

    const tracks = repos.catalog.listActiveTracks();
    expect(tracks.length).toBe(3);
    const [track1, track2, track3] = tracks;
    if (!track1 || !track2 || !track3) {
      throw new Error('Expected 3 indexed tracks');
    }

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected TCP server address');
    }
    const baseUrl = `http://127.0.0.1:${String(address.port)}`;

    try {
      // 1. Setup host user ('hostuser') and create two additional users ('alice', 'bob')
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'hostuser', password: 'HostPassword!123' },
      });
      expect(setupRes.statusCode).toBe(201);
      const hostCookie = setupRes.headers['set-cookie'];
      const hostCookieStr = Array.isArray(hostCookie)
        ? (hostCookie[0] ?? '')
        : (hostCookie ?? '');

      const createAliceRes = await app.inject({
        method: 'POST',
        url: '/api/admin/users',
        headers: { cookie: hostCookieStr },
        payload: {
          username: 'alice',
          password: 'AlicePassword!123',
          roleName: 'user',
        },
      });
      expect(createAliceRes.statusCode).toBe(201);
      const aliceUser = (createAliceRes.json() as { user: { id: string } })
        .user;

      const createBobRes = await app.inject({
        method: 'POST',
        url: '/api/admin/users',
        headers: { cookie: hostCookieStr },
        payload: {
          username: 'bob',
          password: 'BobPassword!123',
          roleName: 'user',
        },
      });
      expect(createBobRes.statusCode).toBe(201);
      const bobUser = (createBobRes.json() as { user: { id: string } }).user;

      const loginAlice = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'alice', password: 'AlicePassword!123' },
      });
      const aliceCookie = loginAlice.headers['set-cookie'];
      const aliceCookieStr = Array.isArray(aliceCookie)
        ? (aliceCookie[0] ?? '')
        : (aliceCookie ?? '');

      const loginBob = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'bob', password: 'BobPassword!123' },
      });
      const bobCookie = loginBob.headers['set-cookie'];
      const bobCookieStr = Array.isArray(bobCookie)
        ? (bobCookie[0] ?? '')
        : (bobCookie ?? '');

      // 2. Host creates a Jam session
      const createJamRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jams',
        headers: { cookie: hostCookieStr },
        payload: {
          name: 'Studio Sync Session',
          initialTrackIds: [track1.id, track2.id],
          currentTrackId: track1.id,
          isPlaying: false,
          positionMs: 0,
        },
      });
      expect(createJamRes.statusCode).toBe(201);
      const createdJam = (createJamRes.json() as { session: JamSession })
        .session;
      expect(createdJam.name).toBe('Studio Sync Session');
      expect(createdJam.inviteCode).toHaveLength(8);
      expect(createdJam.participants).toHaveLength(1);
      expect(createdJam.participants[0]?.role).toBe('host');

      // 3. Uninvited user ('alice') cannot view, join without invite code, or subscribe to SSE
      const unauthGetRes = await app.inject({
        method: 'GET',
        url: `/api/v1/jams/${createdJam.id}`,
        headers: { cookie: aliceCookieStr },
      });
      expect(unauthGetRes.statusCode).toBe(403);

      const unauthJoinRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/join`,
        headers: { cookie: aliceCookieStr },
        payload: {},
      });
      expect(unauthJoinRes.statusCode).toBe(403);

      const unauthEventsRes = await app.inject({
        method: 'GET',
        url: `/api/v1/jams/${createdJam.id}/events`,
        headers: { cookie: aliceCookieStr },
      });
      expect(unauthEventsRes.statusCode).toBe(403);

      // 4. Host explicitly invites 'alice' by username; Alice joins; Bob joins using the inviteCode
      const inviteAliceRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/invite`,
        headers: { cookie: hostCookieStr },
        payload: { username: 'alice' },
      });
      expect(inviteAliceRes.statusCode).toBe(200);

      const aliceJoinRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/join`,
        headers: { cookie: aliceCookieStr },
        payload: {},
      });
      expect(aliceJoinRes.statusCode).toBe(200);

      const bobJoinByCodeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jams/join',
        headers: { cookie: bobCookieStr },
        payload: { inviteCode: createdJam.inviteCode },
      });
      expect(bobJoinByCodeRes.statusCode).toBe(200);
      const afterBothJoined = (
        bobJoinByCodeRes.json() as { session: JamSession }
      ).session;
      expect(afterBothJoined.participants).toHaveLength(3);

      // 5. Connect real SSE streams for Host and Alice
      const hostStream = collectSseEvents(
        `${baseUrl}/api/v1/jams/${createdJam.id}/events`,
        hostCookieStr,
      );
      const aliceStream = collectSseEvents(
        `${baseUrl}/api/v1/jams/${createdJam.id}/events`,
        aliceCookieStr,
      );

      const hostInit = await hostStream.waitForEvent(
        (ev) => ev.type === 'jam:init',
      );
      const aliceInit = await aliceStream.waitForEvent(
        (ev) => ev.type === 'jam:init',
      );
      expect(hostInit.type).toBe('jam:init');
      expect(aliceInit.type).toBe('jam:init');

      // 6. Role enforcement: Listener ('alice') cannot invoke /control or /host
      const aliceControlRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/control`,
        headers: { cookie: aliceCookieStr },
        payload: { action: 'play' },
      });
      expect(aliceControlRes.statusCode).toBe(403);

      const aliceTransferRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/host`,
        headers: { cookie: aliceCookieStr },
        payload: { newHostUserId: aliceUser.id },
      });
      expect(aliceTransferRes.statusCode).toBe(403);

      // 7. Host starts playback at 5000ms; Alice receives jam:state over SSE in real time
      const hostPlayRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/control`,
        headers: { cookie: hostCookieStr },
        payload: { action: 'play', positionMs: 5000 },
      });
      expect(hostPlayRes.statusCode).toBe(200);

      const alicePlayEvent = await aliceStream.waitForEvent(
        (ev) => ev.type === 'jam:state' && ev.reason === 'control:play',
      );
      if (alicePlayEvent.type !== 'jam:state') {
        throw new Error('Expected jam:state event');
      }
      expect(alicePlayEvent.session.isPlaying).toBe(true);
      expect(alicePlayEvent.session.basePositionMs).toBe(5000);

      // 8. Reconnect test: Alice disconnects SSE, Host seeks to 18000ms while Alice is disconnected, Alice reconnects and gets updated jam:init
      aliceStream.close();

      const hostSeekRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/control`,
        headers: { cookie: hostCookieStr },
        payload: { action: 'seek', positionMs: 18_000 },
      });
      expect(hostSeekRes.statusCode).toBe(200);

      const aliceReconnectedStream = collectSseEvents(
        `${baseUrl}/api/v1/jams/${createdJam.id}/events`,
        aliceCookieStr,
      );
      const reconnectedInit = await aliceReconnectedStream.waitForEvent(
        (ev) => ev.type === 'jam:init',
      );
      if (reconnectedInit.type !== 'jam:init') {
        throw new Error('Expected jam:init on reconnect');
      }
      expect(reconnectedInit.session.currentPositionMs).toBeGreaterThanOrEqual(
        18_000,
      );

      // 9. Listener ('alice') suggests track3; Host accepts it into the shared queue
      const suggestRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/suggestions`,
        headers: { cookie: aliceCookieStr },
        payload: {
          trackId: track3.id,
          note: 'Play this ambient piece next!',
        },
      });
      expect(suggestRes.statusCode).toBe(201);
      const suggestionId = (suggestRes.json() as { suggestion: { id: string } })
        .suggestion.id;

      const hostSuggestionEvent = await hostStream.waitForEvent(
        (ev) =>
          ev.type === 'jam:suggestions' &&
          ev.suggestions.some((s) => s.id === suggestionId),
      );
      expect(hostSuggestionEvent.type).toBe('jam:suggestions');

      const acceptRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/suggestions/${suggestionId}/resolve`,
        headers: { cookie: hostCookieStr },
        payload: { decision: 'accept', playNext: false },
      });
      expect(acceptRes.statusCode).toBe(200);
      const afterAccept = (acceptRes.json() as { session: JamSession }).session;
      expect(afterAccept.queueTrackIds).toEqual([
        track1.id,
        track2.id,
        track3.id,
      ]);

      // 10. Explicit Host Change: Host transfers host role to Alice; Alice can now control playback
      const transferToAliceRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/host`,
        headers: { cookie: hostCookieStr },
        payload: { newHostUserId: aliceUser.id },
      });
      expect(transferToAliceRes.statusCode).toBe(200);
      const afterTransfer = (
        transferToAliceRes.json() as { session: JamSession }
      ).session;
      expect(afterTransfer.hostUserId).toBe(aliceUser.id);
      expect(afterTransfer.hostUsername).toBe('alice');

      const alicePauseRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/control`,
        headers: { cookie: aliceCookieStr },
        payload: { action: 'pause' },
      });
      expect(alicePauseRes.statusCode).toBe(200);

      // 11. Automatic Host Succession on Host Leave: Alice (current host) leaves; earliest remaining participant becomes host
      const aliceLeaveRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${createdJam.id}/leave`,
        headers: { cookie: aliceCookieStr },
        payload: {},
      });
      expect(aliceLeaveRes.statusCode).toBe(200);
      const leaveBody = aliceLeaveRes.json() as {
        status: string;
        previousHostUserId: string;
        newHostUserId: string | null;
        session: JamSession | null;
      };
      expect(leaveBody.status).toBe('active');
      expect(leaveBody.previousHostUserId).toBe(aliceUser.id);
      expect(leaveBody.newHostUserId).toBeTruthy();
      expect(leaveBody.newHostUserId).not.toBe(aliceUser.id);
      expect(leaveBody.session?.participants).toHaveLength(2);

      // Transfer host to Bob, then Bob closes the session; verify jam:closed and clean SSE teardown
      const newHostCookie =
        leaveBody.newHostUserId === bobUser.id ? bobCookieStr : hostCookieStr;
      const closeRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/jams/${createdJam.id}`,
        headers: { cookie: newHostCookie },
      });
      expect(closeRes.statusCode).toBe(200);

      const closedEvent = await hostStream.waitForEvent(
        (ev) => ev.type === 'jam:closed',
      );
      expect(closedEvent.type).toBe('jam:closed');
      await hostStream.waitForClose();

      hostStream.close();
      aliceReconnectedStream.close();
    } finally {
      await app.close();
      db.close();
    }
  });

  it('enforces Party Mode QR guest permissions, maxTracksPerGuest quota, cooldownSeconds timeout, guest blocking, and Admin Remote queue reordering', async () => {
    const track1Path = path.join(mediaRoot, '01 - Party Opener.wav');
    const track2Path = path.join(mediaRoot, '02 - Club Groove.wav');
    const track3Path = path.join(mediaRoot, '03 - Late Night Drop.wav');

    const coverPng = createSyntheticPngBuffer();
    writeSyntheticAudioFile(track1Path, {
      title: 'Party Opener',
      artists: ['DJ Sonora'],
      album: 'Party Pack',
      trackNumber: 1,
      year: 2025,
      genres: ['Dance'],
      durationMs: 60_000,
      sampleRateHz: 8000,
      channels: 1,
      frequencyHz: 440,
      pictureBytes: coverPng,
      pictureMimeType: 'image/png',
    });
    writeSyntheticAudioFile(track2Path, {
      title: 'Club Groove',
      artists: ['DJ Sonora'],
      album: 'Party Pack',
      trackNumber: 2,
      year: 2025,
      genres: ['Dance'],
      durationMs: 60_000,
      sampleRateHz: 8000,
      channels: 1,
      frequencyHz: 523.25,
    });
    writeSyntheticAudioFile(track3Path, {
      title: 'Late Night Drop',
      artists: ['DJ Sonora'],
      album: 'Party Pack',
      trackNumber: 3,
      year: 2025,
      genres: ['Dance'],
      durationMs: 60_000,
      sampleRateHz: 8000,
      channels: 1,
      frequencyHz: 659.25,
    });

    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Party Library',
      rootPath: mediaRoot,
      isEnabled: true,
    });
    await scanLibrary(repos, lib.id, { coverCacheDir });

    const tracks = repos.catalog.listActiveTracks();
    expect(tracks.length).toBe(3);
    const [track1, track2, track3] = tracks;
    if (!track1 || !track2 || !track3) {
      throw new Error('Expected 3 indexed tracks');
    }

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'adminhost', password: 'AdminPassword!123' },
      });
      expect(setupRes.statusCode).toBe(201);
      const adminCookie = setupRes.headers['set-cookie'];
      const adminCookieStr = Array.isArray(adminCookie)
        ? (adminCookie[0] ?? '')
        : (adminCookie ?? '');

      // 1. Admin creates a Party Jam session
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jams',
        headers: { cookie: adminCookieStr },
        payload: {
          name: 'iPhone QR Party',
          initialTrackIds: [track1.id],
          currentTrackId: track1.id,
          isPlaying: true,
          positionMs: 0,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const jam = (createRes.json() as { session: JamSession }).session;

      // 2. Admin configures granular Party rules: maxTracksPerGuest = 1, cooldownSeconds = 60, allowGuestPlayPause = false
      const updatePermsRes = await app.inject({
        method: 'PUT',
        url: `/api/v1/jams/${jam.id}/party-permissions`,
        headers: { cookie: adminCookieStr },
        payload: {
          guestAccessEnabled: true,
          queueMode: 'direct',
          maxTracksPerGuest: 1,
          cooldownSeconds: 60,
          allowGuestPlayPause: false,
          allowGuestSkip: false,
          allowGuestRemoveTrack: false,
        },
      });
      expect(updatePermsRes.statusCode).toBe(200);
      const updatedSession = (updatePermsRes.json() as { session: JamSession })
        .session;
      expect(updatedSession.partyPermissions?.maxTracksPerGuest).toBe(1);
      expect(updatedSession.partyPermissions?.cooldownSeconds).toBe(60);

      // 3. Unauthenticated iPhone guest scans QR code and joins via /api/v1/party/:inviteCode/join
      const joinGuestRes = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/join`,
        payload: { nickname: 'Max iPhone' },
      });
      expect(joinGuestRes.statusCode).toBe(200);
      const guestJoinBody = joinGuestRes.json() as {
        session: JamSession;
        guest: { guestId: string; nickname: string; tracksAddedCount: number };
      };
      expect(guestJoinBody.guest.nickname).toBe('Max iPhone');
      const guestId = guestJoinBody.guest.guestId;

      const stateRes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${jam.inviteCode}/state?guestId=${encodeURIComponent(guestId)}`,
      });
      expect(stateRes.statusCode).toBe(200);
      const stateBody = stateRes.json() as { remainingQuota: number };
      expect(stateBody.remainingQuota).toBe(1);

      // 4. Guest adds 1st song to the queue -> succeeds
      const addFirstRes = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/action`,
        payload: {
          guestId,
          action: 'add_track',
          trackId: track2.id,
        },
      });
      expect(addFirstRes.statusCode).toBe(200);
      const afterFirstAdd = addFirstRes.json() as {
        session: JamSession;
        remainingQuota: number;
        cooldownRemainingSec: number;
      };
      expect(afterFirstAdd.remainingQuota).toBe(0);
      expect(afterFirstAdd.cooldownRemainingSec).toBeGreaterThan(0);
      expect(afterFirstAdd.session.queueTracks.map((t) => t.id)).toEqual([
        track1.id,
        track2.id,
      ]);

      // 5. Guest tries to add a 2nd song -> rejected (403 Forbidden due to maxTracksPerGuest = 1)
      const addSecondRes = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/action`,
        payload: {
          guestId,
          action: 'add_track',
          trackId: track3.id,
        },
      });
      expect(addSecondRes.statusCode).toBe(403);

      // 6. Guest tries to pause playback while allowGuestPlayPause is false -> rejected (403)
      const guestPauseDenied = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/action`,
        payload: {
          guestId,
          action: 'pause',
        },
      });
      expect(guestPauseDenied.statusCode).toBe(403);

      // 7. Admin resets guest quota and sets cooldownSeconds = 0 + allowGuestPlayPause = true
      await app.inject({
        method: 'PUT',
        url: `/api/v1/jams/${jam.id}/party-permissions`,
        headers: { cookie: adminCookieStr },
        payload: {
          cooldownSeconds: 0,
          maxTracksPerGuest: 2,
          allowGuestPlayPause: true,
        },
      });

      const resetQuotaRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${jam.id}/party-guests/${guestId}/manage`,
        headers: { cookie: adminCookieStr },
        payload: { action: 'reset_quota' },
      });
      expect(resetQuotaRes.statusCode).toBe(200);

      // 8. Guest can now add track3 and toggle pause
      const addThirdRes = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/action`,
        payload: {
          guestId,
          action: 'add_track',
          trackId: track3.id,
        },
      });
      expect(addThirdRes.statusCode).toBe(200);

      const guestPauseAllowed = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/action`,
        payload: {
          guestId,
          action: 'pause',
        },
      });
      expect(guestPauseAllowed.statusCode).toBe(200);

      // 9. Admin Remote reorders queue using move_queue_item
      const moveQueueRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${jam.id}/control`,
        headers: { cookie: adminCookieStr },
        payload: {
          action: 'move_queue_item',
          fromIndex: 2,
          toIndex: 1,
        },
      });
      expect(moveQueueRes.statusCode).toBe(200);
      const reordered = (moveQueueRes.json() as { session: JamSession })
        .session;
      expect(reordered.queueTrackIds).toEqual([
        track1.id,
        track3.id,
        track2.id,
      ]);

      // 10. Unauthenticated guest cover art endpoint (200 + ETag + 304 + access guard)
      const partyCoverRes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${jam.inviteCode}/cover/${track1.id}?size=256`,
      });
      expect(partyCoverRes.statusCode).toBe(200);
      expect(partyCoverRes.headers['content-type']).toContain('image/');
      const partyCoverEtag = String(partyCoverRes.headers.etag ?? '');
      expect(partyCoverEtag).toBeTruthy();

      const partyCover304 = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${jam.inviteCode}/cover/${track1.id}?size=256`,
        headers: { 'if-none-match': partyCoverEtag },
      });
      expect(partyCover304.statusCode).toBe(304);

      const invalidCodeCover = await app.inject({
        method: 'GET',
        url: `/api/v1/party/INVALID9/cover/${track1.id}?size=256`,
      });
      expect(invalidCodeCover.statusCode).toBe(404);

      // Disable guest access -> party cover endpoint rejects unauthenticated guest access
      await app.inject({
        method: 'PUT',
        url: `/api/v1/jams/${jam.id}/party-permissions`,
        headers: { cookie: adminCookieStr },
        payload: { guestAccessEnabled: false },
      });
      const disabledGuestCover = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${jam.inviteCode}/cover/${track1.id}?size=256`,
      });
      expect([403, 404]).toContain(disabledGuestCover.statusCode);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('limits Party guests to the libraries and wishes that are theirs to see', () => {
    const db = createDatabase(':memory:');
    try {
      runMigrations(db);
      const repos = createRepositories(db);
      const makeTrack = (name: string) => {
        const library = repos.libraries.createLibrary({
          name,
          rootPath: `/srv/${name}`,
          isEnabled: true,
        });
        return repos.catalog.upsertTrack({
          libraryId: library.id,
          title: `${name} Song`,
          filePath: `/srv/${name}/song.flac`,
          fileSizeBytes: 1000,
          fileMtimeMs: 1,
          fileHashSha256: name.padEnd(64, '0'),
          codec: 'flac',
          container: 'flac',
          durationMs: 60_000,
        });
      };
      const open = makeTrack('open');
      const secret = makeTrack('secret');
      const host = repos.users.createUser({
        username: 'member',
        passwordHash: 'x',
        roleName: 'user',
      });
      repos.users.setLibraryAccess(host.id, 'restricted', [open.libraryId]);
      const manager = new JamSessionManager({ repos });
      const jam = manager.createSession({
        name: 'Kleine Party',
        hostUserId: host.id,
        initialTrackIds: [open.id],
        partyPermissions: { queueMode: 'approval', cooldownSeconds: 0 },
      });
      const { inviteCode } = jam;
      const join = (nickname: string) =>
        manager.joinPartyGuest({ inviteCode, nickname }).guest.guestId;
      const mia = join('Mia');
      const jo = join('Jo');

      expect(manager.getPartyGuestLibraryIds(inviteCode)).toEqual([
        open.libraryId,
      ]);
      expect(
        manager
          .getPartyGuestState({ inviteCode, guestId: mia })
          .catalogTracks.map((track) => track.id),
      ).toEqual([open.id]);
      expect(() =>
        manager.applyPartyGuestAction({
          inviteCode,
          request: { action: 'add_track', guestId: mia, trackId: secret.id },
        }),
      ).toThrow(NotFoundError);

      manager.applyPartyGuestAction({
        inviteCode,
        request: { action: 'add_track', guestId: mia, trackId: open.id },
      });
      const wishesOf = (guestId: string) =>
        manager.getPartyGuestState({ inviteCode, guestId }).session.suggestions
          .length;
      expect(wishesOf(mia)).toBe(1);
      expect(wishesOf(jo)).toBe(0);
    } finally {
      db.close();
    }
  });

  it('lets members and guests vote on what plays next and shows reactions', () => {
    const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-vote-'));
    const db = createDatabase(':memory:');
    try {
      runMigrations(db);
      const repos = createRepositories(db);
      const library = repos.libraries.createLibrary({
        name: 'Musik',
        rootPath: mediaRoot,
        isEnabled: true,
      });
      const [playing, first, second, third] = ['0', '1', '2', '3'].map(
        (name) =>
          repos.catalog.upsertTrack({
            libraryId: library.id,
            title: name,
            filePath: path.join(mediaRoot, `${name}.flac`),
            fileSizeBytes: 1000,
            fileMtimeMs: 1,
            fileHashSha256: name.padEnd(64, '0'),
            codec: 'flac',
            container: 'flac',
            durationMs: 60_000,
          }).id,
      ) as [string, string, string, string];
      const host = repos.users.createUser({
        username: 'mia',
        passwordHash: 'x',
        roleName: 'user',
      });
      const stranger = repos.users.createUser({
        username: 'fremd',
        passwordHash: 'x',
        roleName: 'user',
      });
      const manager = new JamSessionManager({ repos });
      const { id, inviteCode } = manager.createSession({
        name: 'Wahlabend',
        hostUserId: host.id,
        initialTrackIds: [playing, first, second],
        partyPermissions: { cooldownSeconds: 0 },
      });
      const join = (nickname: string) =>
        manager.joinPartyGuest({ inviteCode, nickname }).guest.guestId;
      const jo = join('Jo');
      const li = join('Li');
      const guestVote = (guestId: string, trackId: string, isOn = true) =>
        manager.applyPartyGuestAction({
          inviteCode,
          request: { action: 'vote', guestId, trackId, isOn },
        });
      const queue = () =>
        manager.getAuthorizedSession(id, host.id).queueTrackIds;

      const seen = guestVote(jo, second).session;
      expect(queue()).toEqual([playing, second, first]);
      expect(seen.votes).toEqual([{ trackId: second, count: 1, isMine: true }]);
      expect(JSON.stringify(seen)).not.toContain(jo);

      // Zweimal tippen zählt nicht doppelt
      guestVote(jo, second);
      manager.voteForTrack({
        sessionId: id,
        userId: host.id,
        trackId: first,
        isOn: true,
      });
      guestVote(li, first);
      expect(queue()).toEqual([playing, first, second]);

      // Ein neuer Wunsch bringt die eigene Stimme mit
      manager.applyPartyGuestAction({
        inviteCode,
        request: { action: 'add_track', guestId: li, trackId: third },
      });
      expect(queue()).toEqual([playing, first, second, third]);
      guestVote(jo, second, false);
      expect(queue()).toEqual([playing, first, third, second]);

      expect(() => guestVote(jo, playing)).toThrow(NotFoundError);
      expect(() =>
        manager.voteForTrack({
          sessionId: id,
          userId: stranger.id,
          trackId: first,
          isOn: true,
        }),
      ).toThrow(ForbiddenError);

      // Was läuft, verliert seine Stimmen; gesperrte Gäste ihre auch
      manager.applyControl({
        sessionId: id,
        actorUserId: host.id,
        control: { action: 'next' },
      });
      const votedIds = () =>
        manager
          .getAuthorizedSession(id, host.id)
          .votes.map((entry) => entry.trackId);
      expect(votedIds()).toEqual([third]);
      manager.managePartyGuest({
        sessionId: id,
        actorUserId: host.id,
        guestId: li,
        action: 'toggle_block',
      });
      expect(votedIds()).toEqual([]);

      const events: JamEventPayload[] = [];
      const broadcast = vi
        .spyOn(manager, 'broadcastToSession')
        .mockImplementation((_, payload) => {
          events.push(payload);
        });
      manager.reactAsPartyGuest({ inviteCode, guestId: jo, reaction: '🔥' });
      expect(events).toEqual([
        { type: 'jam:reaction', sessionId: id, reaction: '🔥', name: 'Jo' },
      ]);
      expect(() => {
        manager.reactAsPartyGuest({ inviteCode, guestId: li, reaction: '🔥' });
      }).toThrow(ForbiddenError);
      broadcast.mockRestore();

      manager.updatePartyPermissions({
        sessionId: id,
        actorUserId: host.id,
        updates: { queueMode: 'direct' },
      });
      expect(() => guestVote(jo, second)).toThrow(ForbiddenError);
    } finally {
      db.close();
      fs.rmSync(mediaRoot, { recursive: true, force: true });
    }
  });

  it('moves on by itself when the playing track is removed from the library', () => {
    const db = createDatabase(':memory:');
    const response = new http.ServerResponse(
      new http.IncomingMessage(new net.Socket()),
    );
    try {
      runMigrations(db);
      const repos = createRepositories(db);
      const library = repos.libraries.createLibrary({
        name: 'Musik',
        rootPath: '/srv/musik',
        isEnabled: true,
      });
      const trackIds = ['Eins', 'Zwei'].map(
        (title) =>
          repos.catalog.upsertTrack({
            libraryId: library.id,
            title,
            filePath: `/srv/musik/${title}.flac`,
            fileSizeBytes: 1000,
            fileMtimeMs: 1,
            fileHashSha256: title.padEnd(64, '0'),
            codec: 'flac',
            container: 'flac',
            durationMs: 60_000,
          }).id,
      );
      const host = repos.users.createUser({
        username: 'gastgeber',
        passwordHash: 'x',
        roleName: 'user',
      });
      const manager = new JamSessionManager({ repos });
      const jam = manager.createSession({
        name: 'Party',
        hostUserId: host.id,
        initialTrackIds: trackIds,
        isPlaying: true,
      });
      manager.attachSseClient({
        sessionId: jam.id,
        userId: host.id,
        rawResponse: response,
      });

      const current = () => {
        const session = manager.getAuthorizedSession(jam.id, host.id);
        return {
          title: session.currentTrack?.title ?? null,
          isPlaying: session.isPlaying,
        };
      };
      manager.emitPeriodicSync();
      expect(current()).toEqual({ title: 'Eins', isPlaying: true });

      repos.catalog.softDeleteTrack(trackIds[0] ?? '');
      manager.emitPeriodicSync();
      expect(current()).toEqual({ title: 'Zwei', isPlaying: true });

      repos.catalog.softDeleteTrack(trackIds[1] ?? '');
      manager.emitPeriodicSync();
      expect(current()).toEqual({ title: null, isPlaying: false });
      manager.shutdown();
    } finally {
      response.destroy();
      db.close();
    }
  });

  it('prevents Party guestId token leaks across guests and closes active SSE streams promptly during app.close()', async () => {
    const trackPath = path.join(mediaRoot, '01 - Teardown Beat.wav');
    writeSyntheticAudioFile(trackPath, {
      title: 'Teardown Beat',
      artists: ['Sync Test'],
      album: 'SSE Album',
      trackNumber: 1,
      year: 2025,
      genres: ['Electronic'],
      durationMs: 30_000,
    });

    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Teardown Lib',
      rootPath: mediaRoot,
      isEnabled: true,
    });
    await scanLibrary(repos, lib.id, { coverCacheDir });

    const tracks = repos.catalog.listActiveTracks();
    const firstTrack = tracks[0];
    if (!firstTrack) {
      throw new Error('Expected indexed track');
    }

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      const address = await app.listen({ port: 0, host: '127.0.0.1' });

      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'ssehost', password: 'HostPassword!123' },
      });
      expect(setupRes.statusCode).toBe(201);
      const rawCookie = setupRes.headers['set-cookie'];
      const hostCookieStr = Array.isArray(rawCookie)
        ? (rawCookie[0] ?? '')
        : (rawCookie ?? '');

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jams',
        headers: { cookie: hostCookieStr },
        payload: {
          name: 'Guest Isolation Party',
          initialTrackIds: [firstTrack.id],
          currentTrackId: firstTrack.id,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const jam = (createRes.json() as { session: JamSession }).session;

      // Guests hold only the invite code: no paths, hashes, members or ids of others
      const expectNoSecrets = (body: string): void => {
        expect(body).not.toContain(mediaRoot);
        expect(body).not.toMatch(
          /filePath|fileHashSha256|rawTags|coverArtPath|participants|invitedUserIds|partyGuests|hostUserId/,
        );
      };

      const joinARes = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/join`,
        payload: { nickname: 'Guest Alpha' },
      });
      expect(joinARes.statusCode).toBe(200);
      const bodyA = joinARes.json() as {
        session: PartyGuestSession;
        guest: { guestId: string };
      };
      expectNoSecrets(joinARes.body);

      const joinBRes = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/join`,
        payload: { nickname: 'Guest Beta' },
      });
      expect(joinBRes.statusCode).toBe(200);
      const bodyB = joinBRes.json() as {
        session: PartyGuestSession;
        guest: { guestId: string };
      };
      expectNoSecrets(joinBRes.body);
      expect(joinBRes.body).not.toContain(bodyA.guest.guestId);

      // Polling /state with and without a guestId
      const stateARes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${jam.inviteCode}/state?guestId=${encodeURIComponent(bodyA.guest.guestId)}`,
      });
      expect(stateARes.statusCode).toBe(200);
      expectNoSecrets(stateARes.body);
      expect(stateARes.body).not.toContain(bodyB.guest.guestId);
      expect(
        (stateARes.json() as PartyGuestStateResponse).catalogTracks[0],
      ).toEqual({
        id: firstTrack.id,
        albumId: firstTrack.albumId,
        artistName: 'Sync Test',
        albumTitle: 'SSE Album',
        title: 'Teardown Beat',
        durationMs: firstTrack.durationMs,
        hasCover: Boolean(firstTrack.coverArtPath),
      });

      const anonStateRes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${jam.inviteCode}/state`,
      });
      expect(anonStateRes.statusCode).toBe(200);
      expectNoSecrets(anonStateRes.body);
      expect(anonStateRes.body).not.toContain('guest_');

      // Guest action answers with the same reduced view
      const actionARes = await app.inject({
        method: 'POST',
        url: `/api/v1/party/${jam.inviteCode}/action`,
        payload: {
          guestId: bodyA.guest.guestId,
          action: 'add_track',
          trackId: firstTrack.id,
        },
      });
      expect(actionARes.statusCode).toBe(200);
      expectNoSecrets(actionARes.body);
      expect(actionARes.body).not.toContain(bodyB.guest.guestId);

      // Connect live SSE client and verify app.close() tears down promptly via preClose hook
      const sseClient = collectSseEvents(
        `${address}/api/v1/jams/${jam.id}/events`,
        hostCookieStr,
      );
      await sseClient.waitForEvent((ev) => ev.type === 'jam:init');

      const startedCloseAt = Date.now();
      await Promise.all([app.close(), sseClient.waitForClose(2000)]);
      expect(Date.now() - startedCloseAt).toBeLessThan(1500);
      sseClient.close();
    } finally {
      await app.close().catch(() => undefined);
      db.close();
    }
  });

  it('supports Party/Jam queues exceeding 200 items up to MAX_JAM_QUEUE_ITEMS across creation and set_queue', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const repos = createRepositories(db);
    const lib = repos.libraries.createLibrary({
      name: 'Large Queue Lib',
      rootPath: mediaRoot,
      isEnabled: true,
    });

    const createdTrackIds: string[] = [];
    db.transaction(() => {
      for (let i = 1; i <= 260; i += 1) {
        const track = repos.catalog.upsertTrack({
          libraryId: lib.id,
          title: `Queue Track ${String(i).padStart(3, '0')}`,
          trackNumber: i,
          discNumber: 1,
          durationMs: 120_000,
          filePath: `disc/track-${String(i).padStart(3, '0')}.flac`,
          fileSizeBytes: 1_024_000,
          fileMtimeMs: 1_700_000_000_000 + i,
          fileHashSha256: String(i).padStart(64, '0'),
          codec: 'flac',
          container: 'FLAC',
          sampleRateHz: 44_100,
          channels: 2,
          bitsPerSample: 16,
        });
        createdTrackIds.push(track.id);
      }
    })();

    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });

    try {
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        payload: { username: 'queuehost', password: 'HostPassword!123' },
      });
      expect(setupRes.statusCode).toBe(201);
      const rawCookie = setupRes.headers['set-cookie'];
      const hostCookieStr = Array.isArray(rawCookie)
        ? (rawCookie[0] ?? '')
        : (rawCookie ?? '');

      // 1. Creating a Jam session with 260 items must succeed (no longer fails at >200)
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jams',
        headers: { cookie: hostCookieStr },
        payload: {
          name: 'Big Library Party',
          initialTrackIds: createdTrackIds,
          currentTrackId: createdTrackIds[10],
          isPlaying: true,
          positionMs: 15_000,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const jam = (createRes.json() as { session: JamSession }).session;
      expect(jam.queueTracks).toHaveLength(260);
      expect(jam.currentIndex).toBe(10);
      expect(jam.currentTrackId).toBe(createdTrackIds[10]);

      // 2. Updating the Jam queue with set_queue (>200 tracks) must also succeed
      const reversedIds = [...createdTrackIds].reverse();
      const setQueueRes = await app.inject({
        method: 'POST',
        url: `/api/v1/jams/${jam.id}/control`,
        headers: { cookie: hostCookieStr },
        payload: {
          action: 'set_queue',
          trackIds: reversedIds,
          currentIndex: 250,
          isPlaying: true,
        },
      });
      expect(setQueueRes.statusCode).toBe(200);
      const updatedJam = (setQueueRes.json() as { session: JamSession })
        .session;
      expect(updatedJam.queueTracks).toHaveLength(260);
      expect(updatedJam.currentIndex).toBe(250);
      expect(updatedJam.currentTrackId).toBe(reversedIds[250]);

      // 3. Payloads strictly exceeding MAX_JAM_QUEUE_ITEMS must be rejected cleanly with 400
      const oversizedIds = Array.from(
        { length: MAX_JAM_QUEUE_ITEMS + 1 },
        (_, idx) => createdTrackIds[idx % createdTrackIds.length] ?? 'trk-1',
      );
      const oversizedRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jams',
        headers: { cookie: hostCookieStr },
        payload: {
          name: 'Too Many Items Party',
          initialTrackIds: oversizedIds,
        },
      });
      expect(oversizedRes.statusCode).toBe(400);
    } finally {
      await app.close().catch(() => undefined);
      db.close();
    }
  });

  it('exposes lanBaseUrl on Jam responses and allows direct RFC-1918 LAN HTTP Party access under FORCE_HTTPS=true', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-jam-lan-'));
    const mediaRoot = path.join(dir, 'music');
    const coverCacheDir = path.join(dir, 'covers');
    const transcodeCacheDir = path.join(dir, 'transcode');
    fs.mkdirSync(mediaRoot, { recursive: true });
    fs.mkdirSync(coverCacheDir, { recursive: true });
    fs.mkdirSync(transcodeCacheDir, { recursive: true });

    const db = createDatabase(':memory:');
    runMigrations(db);
    const config = parseEnvConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: ':memory:',
      MEDIA_ROOT: mediaRoot,
      COVER_CACHE_DIR: coverCacheDir,
      TRANSCODE_CACHE_DIR: transcodeCacheDir,
      SETUP_TOKEN_REQUIRED: 'false',
      AUDIO_ANALYSIS_ENABLED: 'false',
      TRUST_PROXY: 'true',
      FORCE_HTTPS: 'true',
      PUBLIC_BASE_URL: 'https://sonora.tailnet.ts.net',
    });

    const app = await buildServer({
      config,
      db,
      argon2Params: TEST_ARGON2ID_PARAMS,
    });
    try {
      const setupRes = await app.inject({
        method: 'POST',
        url: '/api/setup',
        headers: { 'x-forwarded-proto': 'https' },
        payload: {
          username: 'lanhost',
          password: 'LanHostPassword123!',
        },
      });
      expect(setupRes.statusCode).toBe(201);
      const rawCookie = setupRes.headers['set-cookie'];
      const hostCookie = Array.isArray(rawCookie)
        ? (rawCookie[0] ?? '')
        : (rawCookie ?? '');

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/jams',
        headers: {
          cookie: hostCookie,
          'x-forwarded-proto': 'https',
        },
        payload: { name: 'LAN QR Party' },
      });
      expect(createRes.statusCode).toBe(201);
      const body = createRes.json() as {
        session: JamSession;
        lanBaseUrl: string | null;
      };
      expect('lanBaseUrl' in body).toBe(true);
      if (body.lanBaseUrl !== null) {
        expect(body.lanBaseUrl).toMatch(/^http:\/\/\d+\.\d+\.\d+\.\d+:\d+$/);
      }

      // Direct LAN IPv4 guest request over plain HTTP must succeed (no 308 redirect to Tailscale, no HSTS)
      const lanGuestRes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${body.session.inviteCode}/state`,
        headers: { host: '192.168.178.42:3000' },
      });
      expect(lanGuestRes.statusCode).toBe(200);
      expect(lanGuestRes.headers['strict-transport-security']).toBeUndefined();
      expect(
        String(lanGuestRes.headers['content-security-policy'] ?? ''),
      ).not.toContain('upgrade-insecure-requests');

      // Public / non-LAN HTTP host must still redirect to PUBLIC_BASE_URL under FORCE_HTTPS=true
      const publicHttpRes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${body.session.inviteCode}/state`,
        headers: { host: 'sonora.tailnet.ts.net' },
      });
      expect(publicHttpRes.statusCode).toBe(308);
      expect(publicHttpRes.headers.location).toBe(
        `https://sonora.tailnet.ts.net/api/v1/party/${body.session.inviteCode}/state`,
      );

      // Spoofed LAN Host header from a public remote IP must still be redirected (308)
      const spoofedClientRes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${body.session.inviteCode}/state`,
        remoteAddress: '203.0.113.42',
        headers: { host: '192.168.178.42:3000' },
      });
      expect(spoofedClientRes.statusCode).toBe(308);

      // Malformed RFC-1918 octet Host header must be redirected (308)
      const invalidOctetRes = await app.inject({
        method: 'GET',
        url: `/api/v1/party/${body.session.inviteCode}/state`,
        headers: { host: '192.168.999.1:3000' },
      });
      expect(invalidOctetRes.statusCode).toBe(308);
    } finally {
      await app.close().catch(() => undefined);
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
