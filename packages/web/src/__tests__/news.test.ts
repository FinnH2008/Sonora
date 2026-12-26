import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_VERSION } from '@sonora/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { parseStudioHash } from '../App.js';
import { NEWS, type NewsRecord } from '../features/news/news.js';
import {
  compareVersions,
  decideNews,
  isFresh,
  loadSeenVersion,
  newestVersion,
  recordsFor,
  rememberVersion,
  sidesOf,
  tracksOf,
} from '../features/news/news-model.js';
import { SleeveArt } from '../features/news/SleeveArt.js';
import { encodeRoomHash, parseRoomHash } from '../features/spoken/route.js';

const css = readFileSync(
  fileURLToPath(new URL('../features/news/news.css', import.meta.url)),
  'utf8',
);

function memory(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

const record = (version: string, ...since: string[]): NewsRecord => ({
  version,
  title: version,
  date: '2026-01-01',
  motif: 'first',
  sideA: since.map((item) => ({ since: item, title: item, text: item })),
  sideB: [],
});

describe('Liste der Neuigkeiten', () => {
  it('erzählt überall etwas über die aktuelle Version', () => {
    for (const isDesktop of [true, false]) {
      for (const isAdmin of [true, false]) {
        expect(
          newestVersion(recordsFor(NEWS, { isDesktop, isAdmin })),
          `Eintrag für ${APP_VERSION} in features/news/news.ts fehlt`,
        ).toBe(APP_VERSION);
      }
    }
    expect(
      newestVersion(
        recordsFor(NEWS, {
          isDesktop: true,
          isAdmin: true,
          isStandalone: true,
        }),
      ),
    ).toBe(APP_VERSION);
  });

  it('ist lückenlos sortiert, und jeder Titel liegt auf seiner Platte', () => {
    const versions = NEWS.map(({ version }) => version);
    expect(versions).toEqual(
      [...versions].sort((a, b) => compareVersions(b, a)),
    );
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.at(-1)).toBe('1.0');
    for (const item of NEWS) {
      expect(Number.isNaN(Date.parse(item.date))).toBe(false);
      expect(item.sideA.length).toBeGreaterThan(0);
      for (const track of tracksOf(item)) {
        expect(track.since.startsWith(`${item.version}.`), track.title).toBe(
          true,
        );
        expect(`${track.title}${track.text}`).not.toMatch(/[–—]| {2}/);
      }
    }
  });

  it('gibt jeder Version eine eigene Hülle', () => {
    expect(new Set(NEWS.map(({ motif }) => motif)).size).toBe(NEWS.length);
    for (const { motif, version } of NEWS) {
      const art = renderToStaticMarkup(
        createElement(SleeveArt, { motif, version }),
      );
      expect(art).toContain(`>${version}</text>`);
      expect(art).not.toMatch(/NaN|undefined/);
      for (const [, name] of art.matchAll(/class="(nw-[a-z]+)/g)) {
        expect(css, name).toContain(`.${name ?? ''}`);
      }
    }
  });

  it('führt nur an Orte, die es gibt und die erlaubt sind', () => {
    for (const { place, isForAdmins, title } of NEWS.flatMap(tracksOf)) {
      if (!place) continue;
      if ('room' in place) {
        expect(parseRoomHash(encodeRoomHash(place.room)), title).toEqual(
          place.room,
        );
        continue;
      }
      const hash = `#/${place.section}${place.subRoute ? `/${place.subRoute}` : ''}`;
      expect(parseStudioHash(hash), title).toMatchObject({
        section: place.section,
        subRoute: place.subRoute ?? null,
      });
      if (place.section === 'admin') expect(isForAdmins, title).toBe(true);
    }
  });
});

describe('Wer was sieht', () => {
  const titles = (isDesktop: boolean, isAdmin: boolean) =>
    recordsFor(NEWS, { isDesktop, isAdmin })
      .flatMap(tracksOf)
      .map(({ title }) => title);

  it('trennt Handy, Windows und Verwaltung', () => {
    expect(titles(false, true)).toContain('Updates ohne Neustart');
    expect(titles(true, true)).not.toContain('Updates ohne Neustart');
    expect(titles(true, true)).toContain('Kleiner Plattenspieler');
    expect(titles(false, true)).not.toContain('Kleiner Plattenspieler');
    expect(titles(false, true)).toContain('Ein Platz für die KI');
    expect(titles(false, false)).not.toContain('Ein Platz für die KI');
  });

  it('verschweigt ohne Server, was nur mit einem geht', () => {
    const alone = recordsFor(NEWS, {
      isDesktop: true,
      isAdmin: true,
      isStandalone: true,
    })
      .flatMap(tracksOf)
      .map(({ title }) => title);
    expect(titles(true, true)).toContain('Dein Passwort ändern');
    expect(alone).not.toContain('Dein Passwort ändern');
    expect(alone).toContain('Jede Nacht eine Kassette');
  });

  it('lässt Platten weg, auf denen nichts übrig bleibt', () => {
    const adminOnly: NewsRecord = {
      ...record('2.0'),
      sideA: [{ since: '2.0.0', title: 'a', text: 'a', isForAdmins: true }],
    };
    const list = [adminOnly, record('1.9', '1.9.0')];
    const seen = recordsFor(list, { isDesktop: false, isAdmin: false });
    expect(seen.map(({ version }) => version)).toEqual(['1.9']);
    expect(newestVersion(seen)).toBe('1.9.0');
  });
});

describe('Neu seit dem letzten Mal', () => {
  it('vergleicht Versionen als Zahlen', () => {
    expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersions('1.7', '1.7.0')).toBe(0);
    expect(compareVersions('1.7.0', '1.7.1')).toBeLessThan(0);
  });

  it('zeigt sich nach einem Update genau einmal', () => {
    const storage = memory();
    const look = (newest: string) =>
      decideNews({
        newest,
        lastSeen: loadSeenVersion(storage),
        isNewcomer: false,
      });
    expect(look('1.7.1')).toBe('show');
    rememberVersion('1.7.1', storage);
    expect(look('1.7.1')).toBe('nothing');
    expect(look('1.8.0')).toBe('show');
  });

  it('überlässt ganz Neue dem Rundgang', () => {
    const decide = (lastSeen: string | null, newest: string | null) =>
      decideNews({ newest, lastSeen, isNewcomer: true });
    expect(decide(null, '1.7.1')).toBe('remember');
    expect(decide('1.7.1', '1.8.0')).toBe('show');
    expect(decide(null, null)).toBe('nothing');
  });

  it('bleibt nach einem Rückschritt auf eine alte Version still', () => {
    expect(
      decideNews({ newest: '1.6.1', lastSeen: '1.7.1', isNewcomer: false }),
    ).toBe('nothing');
  });

  it('markiert alles, was dazukam, auch über mehrere Versionen', () => {
    const records = [
      record('1.8', '1.8.0'),
      record('1.7', '1.7.1', '1.7.0'),
      record('1.6', '1.6.0'),
    ];
    const fresh = (lastSeen: string | null) =>
      records.flatMap((item) =>
        tracksOf(item)
          .filter((track) => isFresh(track, item, records, lastSeen))
          .map(({ since }) => since),
      );
    expect(fresh('1.7.0')).toEqual(['1.8.0', '1.7.1']);
    expect(fresh('1.8.0')).toEqual([]);
    expect(fresh(null)).toEqual(['1.8.0']);
  });

  it('legt Neues als Zugabe obenauf, statt es zwischen Bekanntem zu verstecken', () => {
    const platte: NewsRecord = {
      ...record('1.7', '1.7.0', '1.7.1'),
      sideB: ['1.7.2', '1.7.1'].map((since) => ({
        since,
        title: `b${since}`,
        text: since,
      })),
    };
    const view = (lastSeen: string | null) =>
      sidesOf(platte, [platte], lastSeen).map(({ mark, tracks }) => [
        mark,
        ...tracks.map(({ since }) => since),
      ]);
    expect(view('1.7.1')).toEqual([
      ['Z', '1.7.2'],
      ['A', '1.7.0', '1.7.1'],
      ['B', '1.7.1'],
    ]);
    const plain = [
      ['A', '1.7.0', '1.7.1'],
      ['B', '1.7.2', '1.7.1'],
    ];
    expect(view('1.6.0')).toEqual(plain);
    expect(view('1.7.2')).toEqual(plain);
    expect(view(null)).toEqual(plain);
  });

  it('kommt mit kaputtem oder gesperrtem Speicher zurecht', () => {
    expect(
      loadSeenVersion(memory({ 'sonora.news.seen.v1': '{oops' })),
    ).toBeNull();
    const locked = {
      getItem: vi.fn(() => {
        throw new DOMException('gesperrt');
      }),
      setItem: vi.fn(() => {
        throw new DOMException('gesperrt');
      }),
    };
    expect(loadSeenVersion(locked)).toBeNull();
    expect(() => {
      rememberVersion('1.7.1', locked);
    }).not.toThrow();
  });
});
