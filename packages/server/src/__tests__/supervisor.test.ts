import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESTART_EXIT_CODE, supervise } from '../supervisor.js';

describe('supervise', () => {
  let directory: string;
  let log: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-supervisor-'));
    log = path.join(directory, 'starts');
  });
  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  /** Notes every start, then runs `body` with `starts` as their number. */
  const run = (body: string) =>
    supervise(process.execPath, [
      '-e',
      `const fs = require('node:fs');
       fs.appendFileSync(${JSON.stringify(log)}, process.env.SONORA_SUPERVISED + '\\n');
       const starts = fs.readFileSync(${JSON.stringify(log)}, 'utf8').trim().split('\\n').length;
       ${body}`,
    ]);
  const starts = () =>
    fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];

  it('startet neu, solange darum gebeten wird, und meldet dann das Ende', async () => {
    expect(
      await run(`process.exit(starts < 3 ? ${String(RESTART_EXIT_CODE)} : 4)`),
    ).toBe(4);
    expect(starts()).toEqual(['true', 'true', 'true']);
  });

  it('reicht das Beenden durch und räumt hinter sich auf', async () => {
    const before = process.listenerCount('SIGTERM');
    const ended = run(
      `process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000);
       fs.appendFileSync(${JSON.stringify(log)}, 'bereit\\n');`,
    );
    await vi.waitFor(() => {
      expect(starts()).toContain('bereit');
    }, 5000);
    process.emit('SIGTERM', 'SIGTERM');
    expect(await ended).toBe(0);
    expect(process.listenerCount('SIGTERM')).toBe(before);
  });
});
