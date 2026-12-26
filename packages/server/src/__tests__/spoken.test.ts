import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type Audiobook,
  type AudiobookDetail,
  AudiobookDetailSchema,
  type FreeAudiobook,
  parseEnvConfig,
  type Podcast,
  PodcastDetailResponseSchema,
  type PodcastSuggestion,
  type SpokenHomeResponse,
  SpokenHomeResponseSchema,
  ValidationError,
} from '@sonora/core';
import {
  createDatabase,
  createRepositories,
  runMigrations,
  type SonoraRepositories,
  type SqliteDatabase,
} from '@sonora/db';
import {
  createSyntheticPngBuffer,
  writeSyntheticAudioFile,
} from '@sonora/scanner';
import { buildServer } from '../app.js';
import { hashPasswordArgon2id, TEST_ARGON2ID_PARAMS } from '../crypto.js';

const FEED = 'https://feeds.example.org/kaffee.xml';
const AUDIO = Buffer.from('0123456789');

type Handler = (request: { url: string; headers: Headers }) => Response;

const json = (value: unknown) => Response.json(value);
const redirect = (to: string) =>
  new Response(null, { status: 302, headers: { location: to } });

const episode = (n: number, extra = '') =>
  `<item><title>Folge ${String(n)}</title><guid>f${String(n)}</guid>
   <pubDate>${new Date(Date.now() - (10 - n) * 3_600_000).toUTCString()}</pubDate>
   <enclosure url="https://count.example.org/f${String(n)}.mp3" type="audio/mpeg"/>${extra}</item>`;

const feed = (...episodes: number[]) =>
  `<rss><channel><title>Kaffee</title><itunes:author>Mara</itunes:author>
   <itunes:image href="https://feeds.example.org/bild.png"/>
   ${episodes.map((n) => episode(n)).join('')}</channel></rss>`;

/** A small internet: every address has its answer, everything else is gone. */
function fakeWeb() {
  const handlers = new Map<string, Handler>();
  const asked: string[] = [];
  return {
    asked,
    on(url: string, handler: Handler) {
      handlers.set(url, handler);
    },
    options: {
      fetchImpl: (async (input, init) => {
        const url = String(input);
        asked.push(url);
        const handler =
          handlers.get(url) ?? handlers.get(url.split('?')[0] ?? '');
        return handler
          ? handler({ url, headers: new Headers(init?.headers) })
          : new Response('weg', { status: 404 });
      }) as typeof fetch,
      validateUrl: async (url: string) => {
        if (url.includes('192.168.')) {
          throw new ValidationError('Adresse im eigenen Netz.');
        }
        return url;
      },
    },
  };
}

const sendRange: Handler = ({ headers }) => {
  const [, from] = /^bytes=(\d+)-/.exec(headers.get('range') ?? '') ?? [];
  const body = AUDIO.subarray(Number(from ?? 0));
  return new Response(new Uint8Array(body), {
    status: from ? 206 : 200,
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(body.length),
      'accept-ranges': 'bytes',
      'set-cookie': 'spur=1',
      ...(from ? { 'content-range': `bytes ${from}-9/10` } : {}),
    },
  });
};

describe('Podcasts und Hörbücher', () => {
  let base: string;
  let db: SqliteDatabase;
  let repos: SonoraRepositories;
  let app: FastifyInstance;
  let web: ReturnType<typeof fakeWeb>;
  let anna: Record<string, string>;
  let ben: Record<string, string>;

  const writeBook = (name: string) => {
    const file = path.join(base, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeSyntheticAudioFile(file, { durationMs: 1000, sampleRateHz: 8000 });
    return file;
  };

  async function signIn(username: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password: 'ein-Passwort-1' },
    });
    return { 'x-sonora-session': String(res.headers['x-sonora-session']) };
  }

  beforeEach(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-spoken-'));
    fs.mkdirSync(path.join(base, 'books'));
    fs.mkdirSync(path.join(base, 'music'));
    db = createDatabase(':memory:');
    runMigrations(db);
    repos = createRepositories(db);
    web = fakeWeb();
    app = await buildServer({
      config: parseEnvConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        COVER_CACHE_DIR: path.join(base, 'covers'),
        AUDIOBOOKS_ROOT: path.join(base, 'books'),
      }),
      db,
      spokenWeb: web.options,
    });
    const passwordHash = hashPasswordArgon2id(
      'ein-Passwort-1',
      TEST_ARGON2ID_PARAMS,
    );
    for (const [username, roleName] of [
      ['anna', 'admin'],
      ['ben', 'user'],
    ] as const) {
      repos.users.createUser({ username, passwordHash, roleName });
    }
    anna = await signIn('anna');
    ben = await signIn('ben');

    web.on(FEED, () => new Response(feed(1, 2), { headers: { etag: '"a"' } }));
    web.on(
      'https://feeds.example.org/bild.png',
      () => new Response(new Uint8Array(createSyntheticPngBuffer())),
    );
  });

  afterEach(async () => {
    await app.close();
    db.close();
    fs.rmSync(base, { recursive: true, force: true });
  });

  async function call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    headers: Record<string, string>,
    payload?: object,
  ) {
    const res = await app.inject({
      method,
      url: `/api/v1/spoken${url}`,
      headers,
      ...(payload ? { payload } : {}),
    });
    return {
      status: res.statusCode,
      headers: res.headers,
      text: res.body,
      body: (res.headers['content-type']?.toString().includes('json')
        ? res.json()
        : null) as T,
    };
  }
  const home = async (who: Record<string, string>) =>
    (await call<SpokenHomeResponse>('GET', '/home', who)).body;
  const openPodcast = async (who = anna) =>
    (
      await call<{ podcast: Podcast }>('POST', '/podcasts', who, {
        feedUrl: FEED,
      })
    ).body.podcast;

  /** The shelf is read in the background; wait until it is. */
  async function readShelf(): Promise<Audiobook[]> {
    await call('POST', '/refresh', anna);
    for (;;) {
      const { folder, books } = await home(anna);
      if (!folder.isScanning) return books;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  it('needs an account', async () => {
    for (const url of ['/home', '/podcasts/search', '/books/x/parts/0/audio']) {
      expect((await call('GET', url, {})).status).toBe(401);
    }
    const res = await call('PUT', '/folder', ben, { path: base });
    expect(res.status).toBe(403);
  });

  describe('podcasts', () => {
    it('opens, follows and plays one, each account for itself', async () => {
      const podcast = await openPodcast();
      expect(podcast).toMatchObject({
        title: 'Kaffee',
        author: 'Mara',
        episodeCount: 2,
        hasCover: true,
        isSubscribed: false,
      });
      const cover = await call('GET', `/podcasts/${podcast.id}/cover`, ben);
      expect(cover.headers['content-type']).toContain('image/');

      await call('PUT', `/podcasts/${podcast.id}/subscription`, anna);
      const mine = SpokenHomeResponseSchema.parse(await home(anna));
      expect(mine.podcasts).toHaveLength(1);
      expect(mine.newEpisodes.map(({ title }) => title)).toEqual([
        'Folge 2',
        'Folge 1',
      ]);
      expect((await home(ben)).podcasts).toEqual([]);

      const [newest] = mine.newEpisodes;
      const saved = await call('PUT', '/progress', anna, {
        kind: 'episode',
        id: newest?.id,
        positionSec: 61.5,
      });
      expect(saved.body).toMatchObject({
        progress: { positionSec: 61.5, isFinished: false },
      });
      const after = await home(anna);
      expect(after.newEpisodes).toHaveLength(1);
      expect(after.continue).toMatchObject([
        { kind: 'episode', episode: { progress: { positionSec: 61.5 } } },
      ]);
      expect((await home(ben)).continue).toEqual([]);

      await call('PUT', '/progress', anna, {
        kind: 'episode',
        id: newest?.id,
        positionSec: 900,
        isFinished: true,
      });
      expect((await home(anna)).continue).toEqual([]);

      await call('DELETE', `/podcasts/${podcast.id}/subscription`, anna);
      expect((await home(anna)).podcasts).toEqual([]);
    });

    it('adds new episodes and keeps the old ones', async () => {
      const { id } = await openPodcast();
      await call('PUT', `/podcasts/${id}/subscription`, anna);
      db.prepare('UPDATE podcasts SET checked_at = ?').run('2020-01-01');
      let condition: string | null = null;
      web.on(FEED, ({ headers }) => {
        condition = headers.get('if-none-match');
        return new Response(feed(3), { headers: { etag: '"b"' } });
      });
      await call('POST', '/refresh', ben);
      await expect
        .poll(async () => {
          const { body } = await call('GET', `/podcasts/${id}`, anna);
          return PodcastDetailResponseSchema.parse(body).episodes.map(
            ({ title }) => title,
          );
        })
        .toEqual(['Folge 3', 'Folge 2', 'Folge 1']);
      expect(condition).toBe('"a"');
    });

    it('tells on the page when a feed is down', async () => {
      const { id } = await openPodcast();
      await call('PUT', `/podcasts/${id}/subscription`, anna);
      db.prepare('UPDATE podcasts SET checked_at = ?').run('2020-01-01');
      web.on(FEED, () => new Response('', { status: 503 }));
      await call('POST', '/refresh', anna);
      await expect
        .poll(async () => (await home(anna)).podcasts[0]?.lastError)
        .toContain('HTTP 503');
    });

    it('searches the directory and opens a hit without a feed address', async () => {
      const hit = {
        collectionId: 7,
        collectionName: 'Kaffee',
        artworkUrl600: 'https://is1-ssl.mzstatic.com/a/b.jpg/600x600bb.jpg',
        feedUrl: FEED,
      };
      web.on('https://itunes.apple.com/search', ({ url }) =>
        json({
          results: url.includes('term=kaffee+%26+kabel')
            ? [hit, { collectionId: 8, collectionName: 'Ohne Feed' }, 'kaputt']
            : [],
        }),
      );
      web.on('https://itunes.apple.com/lookup', () => json({ results: [hit] }));
      const search = () =>
        call<{ items: PodcastSuggestion[] }>(
          'GET',
          '/podcasts/search?q=kaffee%20%26%20kabel',
          anna,
        );
      expect((await search()).body.items).toEqual([
        {
          directoryId: 7,
          title: 'Kaffee',
          author: null,
          coverUrl: 'https://is1-ssl.mzstatic.com/a/b.jpg/400x400bb.jpg',
          feedUrl: FEED,
        },
      ]);
      const count = web.asked.length;
      await search();
      expect(web.asked).toHaveLength(count);

      const opened = await call<{ podcast: Podcast }>(
        'POST',
        '/podcasts',
        anna,
        { directoryId: 7 },
      );
      expect(opened.body.podcast.title).toBe('Kaffee');
    });

    it('hands the sound through with ranges, past the counters', async () => {
      const { id } = await openPodcast();
      const { episodes } = PodcastDetailResponseSchema.parse(
        (await call('GET', `/podcasts/${id}`, anna)).body,
      );
      const url = `/episodes/${String(episodes[0]?.id)}/audio`;
      web.on('https://count.example.org/f2.mp3', () =>
        redirect('https://cdn.example.org/ton'),
      );
      web.on('https://cdn.example.org/ton', sendRange);

      const all = await call('GET', url, anna);
      expect(all.status).toBe(200);
      expect(all.text).toBe('0123456789');
      expect(all.headers['content-type']).toBe('audio/mpeg');
      expect(all.headers['set-cookie']).toBeUndefined();

      web.asked.length = 0;
      const rest = await call('GET', url, { ...anna, range: 'bytes=4-' });
      expect(rest.status).toBe(206);
      expect(rest.text).toBe('456789');
      expect(rest.headers['content-range']).toBe('bytes 4-9/10');
      expect(web.asked).toEqual(['https://cdn.example.org/ton']);
    });

    it('never follows a feed into the own network', async () => {
      web.on(FEED, () => redirect('http://192.168.1.1/admin'));
      const res = await call('POST', '/podcasts', anna, { feedUrl: FEED });
      expect(res.status).toBe(400);
      expect(web.asked).toEqual([FEED]);
    });

    it('refuses web pages, endless detours and unknown places for pictures', async () => {
      const at = 'https://feeds.example.org/seite';
      web.on(at, () => new Response('<html></html>'));
      const page = await call('POST', '/podcasts', anna, { feedUrl: at });
      expect(page.status).toBe(502);
      web.on(at, () => redirect(at));
      const loop = await call('POST', '/podcasts', anna, { feedUrl: at });
      expect(loop.status).toBe(502);
      const art = await call(
        'GET',
        `/art?url=${encodeURIComponent('https://mzstatic.com.example.org/a.png')}`,
        anna,
      );
      expect(art.status).toBe(400);
      web.on(
        'https://is1-ssl.mzstatic.com/a.png',
        () =>
          new Response('<svg/>', {
            headers: { 'content-type': 'image/svg+xml' },
          }),
      );
      const svg = await call(
        'GET',
        `/art?url=${encodeURIComponent('https://is1-ssl.mzstatic.com/a.png')}`,
        anna,
      );
      expect(svg.status).toBe(502);
    });
  });

  describe('audiobooks', () => {
    it('plays books from the folder and remembers the place', async () => {
      const file = writeBook('books/Michael Ende/Momo/1.wav');
      writeBook('books/Michael Ende/Momo/2.wav');
      const [book] = await readShelf();
      expect(book).toMatchObject({ title: 'Momo', author: 'Michael Ende' });
      const id = String(book?.id);

      const audio = await call('GET', `/books/${id}/parts/0/audio`, {
        ...ben,
        range: 'bytes=0-3',
      });
      expect(audio.status).toBe(206);
      expect(audio.headers['content-type']).toBe('audio/wav');
      expect(audio.headers['content-range']).toBe(
        `bytes 0-3/${String(fs.statSync(file).size)}`,
      );
      expect(
        (await call('GET', `/books/${id}/parts/2/audio`, ben)).status,
      ).toBe(404);

      await call('PUT', '/progress', ben, {
        kind: 'book',
        id,
        positionSec: 1.25,
      });
      const { body } = await call<{ book: AudiobookDetail }>(
        'GET',
        `/books/${id}`,
        ben,
      );
      expect(AudiobookDetailSchema.parse(body.book)).toMatchObject({
        progress: { positionSec: 1.25, isFinished: false },
        parts: [{ startSec: 0 }, { startSec: 1 }],
      });
      expect((await home(ben)).continue).toMatchObject([{ kind: 'book' }]);
    });

    it('lets an admin pick another folder, but not the music itself', async () => {
      const music = path.join(base, 'music');
      writeBook('music/Lied.wav');
      writeBook('music/Hörbücher/Momo/1.wav');
      repos.libraries.createLibrary({
        name: 'Musik',
        rootPath: music,
        isEnabled: true,
      });
      const set = (folder: string | null) =>
        call<{ folder: { path: string }; error: { message: string } }>(
          'PUT',
          '/folder',
          anna,
          { path: folder },
        );
      for (const wrong of [music, base, 'Hörbücher', '/etc', `${base}/nix`]) {
        const { status } = await set(wrong);
        expect([400, 403], wrong).toContain(status);
      }
      const chosen = path.join(music, 'Hörbücher');
      expect((await set(chosen)).body.folder.path).toBe(chosen);
      expect(await readShelf()).toMatchObject([{ title: 'Momo' }]);
      // Die Musik liest sich von selbst neu ein, ohne das Hörbuch.
      await expect
        .poll(() =>
          db
            .prepare('SELECT file_path FROM tracks WHERE deleted_at IS NULL')
            .all(),
        )
        .toEqual([{ file_path: 'Lied.wav' }]);

      // Fehlt der andere Ordner, bleiben auch keine toten Bücher zurück.
      fs.rmSync(path.join(base, 'books'), { recursive: true });
      expect((await set(null)).body.folder.path).toBe(path.join(base, 'books'));
      expect(await readShelf()).toEqual([]);
      await set(chosen);
      expect(await readShelf()).toMatchObject([{ title: 'Momo' }]);
    });
  });

  describe('LibriVox', () => {
    const item = (collection: string[]) => ({
      metadata: {
        title: 'Die Verwandlung, von Franz Kafka (Librivox)',
        creator: 'Franz Kafka',
        description:
          '<a href="http://librivox.org/">LibriVox</a> recording of <i>Die Verwandlung</i>, by Franz Kafka.\nRead in German by Mark F. Muster.\n\nGregor <i>Samsa</i>\nerwacht.\n\nFor further information, including links, visit <a href="http://librivox.org/">LibriVox</a>.\n\nBuch in M4B Format',
        collection,
      },
      files: [
        ...[2, 1].flatMap((n) =>
          ['64Kbps MP3', '128Kbps MP3'].map((format) => ({
            name: `v ${String(n)}_${format.slice(0, 3).trim()}.mp3`,
            format,
            title: `0${String(n)} - Kapitel ${n === 1 ? 'Eins' : 'Zwei'}`,
            track: `${String(n)}/2`,
            length: n === 1 ? '90.5' : '02:00',
          })),
        ),
        { name: 'v_mp3.zip.old', format: '128Kbps MP3', length: '9' },
        { name: 'bild.jpg', format: 'JPEG', size: '99' },
        { name: 'tonkurve.png', format: 'PNG', size: '999' },
        { name: 'x_meta.xml', format: 'Metadata' },
      ],
    });

    it('finds, opens and shelves a free book', async () => {
      web.on('https://archive.org/advancedsearch.php', ({ url }) => {
        const query = new URL(url).searchParams;
        expect(query.get('q')).toBe(
          'collection:librivoxaudio AND mediatype:audio AND language:(German OR Deutsch OR ger OR deu) AND (title:"kafka" OR creator:"kafka") AND (title:"OR" OR creator:"OR")',
        );
        return json({
          response: {
            docs: [
              {
                identifier: 'verwandlung_librivox',
                title: 'Die Verwandlung',
                creator: ['Franz Kafka'],
                runtime: '2:12:05',
              },
              {
                identifier: 'dracula_librivox',
                title: 'Dracula',
                creator: 'Unknown',
                runtime: '16:31.09',
              },
            ],
          },
        });
      });
      const found = await call<{ items: FreeAudiobook[] }>(
        'GET',
        `/books/search?q=${encodeURIComponent('kafka) OR *:"')}`,
        ben,
      );
      expect(found.body.items).toEqual([
        {
          identifier: 'verwandlung_librivox',
          title: 'Die Verwandlung',
          author: 'Franz Kafka',
          coverUrl: 'https://archive.org/services/img/verwandlung_librivox',
          durationSec: 7925,
        },
        {
          identifier: 'dracula_librivox',
          title: 'Dracula',
          author: null,
          coverUrl: 'https://archive.org/services/img/dracula_librivox',
          durationSec: 59469,
        },
      ]);

      web.on('https://archive.org/metadata/verwandlung_librivox', () =>
        json(item(['librivoxaudio', 'audio'])),
      );
      const place = 'https://archive.org/download/verwandlung_librivox';
      // Das große Bild fehlt gerade, dann reicht das kleine aus der Suche.
      web.on(`${place}/bild.jpg`, () => new Response('', { status: 503 }));
      web.on(
        'https://archive.org/services/img/verwandlung_librivox',
        () => new Response(new Uint8Array(createSyntheticPngBuffer())),
      );
      web.on(`${place}/v%201_128.mp3`, () =>
        redirect('https://ia800.us.archive.org/1/v1.mp3'),
      );
      web.on('https://ia800.us.archive.org/1/v1.mp3', sendRange);
      const opened = await call<{ book: AudiobookDetail }>(
        'POST',
        '/books',
        ben,
        { identifier: 'verwandlung_librivox' },
      );
      const { book } = opened.body;
      expect(book).toMatchObject({
        source: 'librivox',
        title: 'Die Verwandlung',
        author: 'Franz Kafka',
        narrator: 'Mark F. Muster',
        description: 'Gregor Samsa\nerwacht.',
        hasCover: true,
        isOnShelf: false,
        durationSec: 210.5,
        chapters: [
          { title: 'Kapitel Eins', startSec: 0 },
          { title: 'Kapitel Zwei', startSec: 90.5 },
        ],
      });
      const audio = await call('GET', `/books/${book.id}/parts/0/audio`, ben);
      expect(audio.text).toBe('0123456789');
      expect(audio.headers['content-type']).toBe('audio/mpeg');

      expect((await home(ben)).books).toEqual([]);
      await call('PUT', `/books/${book.id}/shelf`, ben);
      expect((await home(ben)).books).toHaveLength(1);
      expect((await home(anna)).books).toEqual([]);
      await call('DELETE', `/books/${book.id}/shelf`, ben);
      expect((await home(ben)).books).toEqual([]);
    });

    it.each([
      [
        ['1. Teil', '2. Teil'],
        ['1. Teil', '2. Teil'],
      ],
      [
        ['114_frau_holle', '120_das_rätsel'],
        ['Frau holle', 'Das rätsel'],
      ],
      [
        ['wonderland_ch_01', 'wonderland_ch_02'],
        ['Kapitel 1', 'Kapitel 2'],
      ],
      [
        ['01 Die Klippe', '02 Für und Wider'],
        ['Die Klippe', 'Für und Wider'],
      ],
      [
        ['1 Plans - 2 War', '3 Attack - 4 Rest'],
        ['1 Plans - 2 War', '3 Attack - 4 Rest'],
      ],
      [
        ['Die Verwandlung - Teil 01', 'Die Verwandlung - Teil 02'],
        ['Teil 01', 'Teil 02'],
      ],
    ])('names the chapters %j', async (titles, shown) => {
      const raw = item(['librivoxaudio']);
      for (const file of raw.files) {
        if ('track' in file) {
          file.title = titles[Number(file.track.charAt(0)) - 1] ?? '';
        }
      }
      web.on('https://archive.org/metadata/faust', () => json(raw));
      const { body } = await call<{ book: AudiobookDetail }>(
        'POST',
        '/books',
        ben,
        { identifier: 'faust' },
      );
      expect(body.book.chapters.map(({ title }) => title)).toEqual(shown);
    });

    it('opens nothing from elsewhere in the archive', async () => {
      web.on('https://archive.org/metadata/film', () => json(item(['movies'])));
      const res = await call('POST', '/books', ben, { identifier: 'film' });
      expect(res.status).toBe(404);
      const odd = await call('POST', '/books', ben, { identifier: '../x' });
      expect(odd.status).toBe(400);
    });
  });
});
