import { createPrivateKey, X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEnvConfig } from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SqliteDatabase,
} from '@sonora/db';
import { buildServer } from '../app.js';
import {
  createHomeAuthority,
  createServerCertificate,
  isHomeHost,
} from '../certificate.js';
import { TEST_ARGON2ID_PARAMS } from '../crypto.js';
import { createLanHttps } from '../lan-https.js';

const PASSWORD = 'SuperSecurePassword123!';

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        resolve(address && typeof address === 'object' ? address.port : 0);
      });
    });
  });
}

function get(
  url: string,
  options: https.RequestOptions,
): Promise<{ status: number; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { ...options, agent: false }, (response) => {
        response.resume();
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
          });
        });
      })
      .on('error', reject);
  });
}

describe('Home certificates', () => {
  it('covers private addresses and home names only', () => {
    for (const host of [
      '192.168.178.20',
      '10.0.0.4',
      '172.31.255.1',
      '100.100.1.2',
      'localhost',
      'nas.local',
      'nas.fritz.box',
    ]) {
      expect(isHomeHost(host), host).toBe(true);
    }
    for (const host of [
      '8.8.8.8',
      '172.32.0.1',
      '192.169.0.1',
      'example.com',
      'evil.local.com',
      'notlocal',
      'a b.local',
      '',
    ]) {
      expect(isHomeHost(host), host).toBe(false);
    }
  });

  it('refuses to vouch for a public website', () => {
    const now = new Date();
    const authority = createHomeAuthority('Sonora Heimnetz', now);
    const cert = new X509Certificate(authority.certificatePem);
    expect(cert.ca).toBe(true);
    expect(cert.verify(cert.publicKey)).toBe(true);
    expect(() =>
      createServerCertificate({
        commonName: 'Sonora Server',
        hosts: ['bank.example.com'],
        authority: {
          name: 'Sonora Heimnetz',
          key: createPrivateKey(authority.privateKeyPem),
          publicKey: cert.publicKey,
        },
        now,
        validDays: 397,
      }),
    ).toThrow(/Heimnetz/);
  });
});

describe('Home network HTTPS', () => {
  let directory: string;
  let app: FastifyInstance | null = null;
  let db: SqliteDatabase | null = null;
  let port = 0;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-tls-'));
    port = await freePort();
  });

  async function stop(): Promise<void> {
    await app?.close();
    db?.close();
    app = null;
    db = null;
  }

  afterEach(async () => {
    await stop();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  async function start(overrides: Record<string, string> = {}) {
    const config = parseEnvConfig({
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: path.join(directory, 'sonora.db'),
      LAN_HTTPS_PORT: String(port),
      DLNA_ENABLED: 'false',
      ...overrides,
    });
    db = createDatabase(config.DATABASE_PATH);
    runMigrations(db);
    app = await buildServer({
      config,
      db,
      staticDir: '/non-existent-static-dir',
      argon2Params: TEST_ARGON2ID_PARAMS,
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    return app;
  }

  async function signIn(server: FastifyInstance, url: string) {
    const response = await server.inject({
      method: 'POST',
      url,
      payload: { username: 'admin', password: PASSWORD },
    });
    return {
      'x-sonora-session': String(response.headers['x-sonora-session']),
    };
  }

  const toggle = (
    server: FastifyInstance,
    headers: Record<string, string>,
    enabled: unknown,
    host = '192.168.178.20:3000',
  ) =>
    server.inject({
      method: 'PUT',
      url: '/api/v1/admin/lan-https',
      headers: { ...headers, host },
      payload: { enabled },
    });

  it('answers over a trusted certificate, survives a restart and stops again', async () => {
    let server = await start();
    let headers = await signIn(server, '/api/setup');
    expect((await server.inject('/api/v1/lan-https')).json()).toEqual({
      port: null,
    });
    expect(
      (await server.inject('/api/v1/lan-https/certificate')).statusCode,
    ).toBe(404);

    const on = await toggle(server, headers, true);
    expect(on.statusCode).toBe(200);
    expect(on.json()).toMatchObject({ available: true, enabled: true, port });
    expect(on.json().hosts).toContain('192.168.178.20');

    const download = await server.inject('/api/v1/lan-https/certificate');
    expect(download.headers['content-type']).toBe('application/x-x509-ca-cert');
    const ca = new X509Certificate(download.rawPayload).toString();

    const url = `https://127.0.0.1:${String(port)}/healthz`;
    const health = await get(url, { ca });
    expect(health.status).toBe(200);
    expect(health.headers['strict-transport-security']).toBeUndefined();
    await expect(get(url, {})).rejects.toThrow(/certificate/);
    // The address the admin typed in the browser is covered as well.
    await expect(
      get(url, {
        ca,
        checkServerIdentity: (_host, cert) =>
          cert.subjectaltname?.includes('192.168.178.20')
            ? undefined
            : new Error('address missing'),
      }),
    ).resolves.toMatchObject({ status: 200 });

    const tls = path.join(directory, 'tls');
    for (const file of fs.readdirSync(tls)) {
      expect(fs.statSync(path.join(tls, file)).mode & 0o077, file).toBe(0);
    }

    await stop();
    server = await start();
    await vi.waitFor(async () => {
      expect((await server.inject('/api/v1/lan-https')).json()).toEqual({
        port,
      });
    });
    // Same authority: devices that trust it stay happy.
    expect((await get(url, { ca })).status).toBe(200);

    headers = await signIn(server, '/api/auth/login');
    const off = await toggle(server, headers, false);
    expect(off.json()).toMatchObject({ enabled: false, port: null });
    await expect(get(url, { ca })).rejects.toThrow(/ECONNREFUSED/);
  });

  it('marks the cookie Secure and keeps plain HTTP working', async () => {
    const server = await start();
    const headers = await signIn(server, '/api/setup');
    await toggle(server, headers, true);
    const ca = new X509Certificate(
      (await server.inject('/api/v1/lan-https/certificate')).rawPayload,
    ).toString();
    const session = await get(
      `https://127.0.0.1:${String(port)}/api/auth/session`,
      { ca, headers },
    );
    expect(String(session.headers['set-cookie'])).toMatch(/Secure/);
    expect((await server.inject('/healthz')).statusCode).toBe(200);
  });

  it('is for administrators and only through its own switch', async () => {
    const server = await start();
    expect((await toggle(server, {}, true)).statusCode).toBe(401);
    const headers = await signIn(server, '/api/setup');
    expect((await toggle(server, headers, 'ja')).statusCode).toBe(400);
    const raw = await server.inject({
      method: 'PUT',
      url: '/api/v1/admin/settings/network.lan_https',
      headers,
      payload: { value: { enabled: true } },
    });
    expect(raw.statusCode).toBe(400);
  });

  it('never lists a public host name', async () => {
    const server = await start();
    const headers = await signIn(server, '/api/setup');
    const on = await toggle(server, headers, true, 'music.example.com');
    expect(on.json().hosts).not.toContain('music.example.com');
  });

  it('explains a busy port and stays off', async () => {
    const server = await start();
    const headers = await signIn(server, '/api/setup');
    const blocker = net.createServer();
    await new Promise<void>((resolve) => {
      blocker.listen(port, '127.0.0.1', resolve);
    });
    try {
      const response = await toggle(server, headers, true);
      expect(response.statusCode).toBe(502);
      expect(response.json().error.message).toContain('belegt');
      const status = await server.inject({
        url: '/api/v1/admin/lan-https',
        headers,
      });
      expect(status.json()).toMatchObject({ enabled: false, port: null });
    } finally {
      blocker.close();
    }
  });

  it('can be switched off for good with LAN_HTTPS_PORT=0', async () => {
    const server = await start({ LAN_HTTPS_PORT: '0' });
    const headers = await signIn(server, '/api/setup');
    expect((await toggle(server, headers, true)).statusCode).toBe(400);
  });

  it('issues a fresh certificate before the old one runs out', async () => {
    const config = parseEnvConfig({
      HOST: '127.0.0.1',
      DATABASE_PATH: path.join(directory, 'sonora.db'),
      LAN_HTTPS_PORT: String(port),
    });
    db = createDatabase(config.DATABASE_PATH);
    runMigrations(db);
    const repos = createRepositories(db);
    const silent = { info: () => undefined, warn: () => undefined };
    let time = new Date();
    const lan = createLanHttps({
      config,
      repos,
      handler: (_request, response) => response.end(),
      logger: silent,
      now: () => time,
    });
    const file = path.join(directory, 'tls', 'server.pem');
    const expiry = () =>
      new X509Certificate(fs.readFileSync(file)).validToDate.getTime();
    try {
      await lan.setEnabled(true, {});
      const authority = lan.getAuthorityCertificate();
      const first = expiry();
      time = new Date(time.getTime() + 380 * 86_400_000);
      await lan.setEnabled(true, {});
      expect(expiry()).toBeGreaterThan(first);
      expect(lan.getAuthorityCertificate()).toEqual(authority);
    } finally {
      await lan.close();
    }
  });
});
