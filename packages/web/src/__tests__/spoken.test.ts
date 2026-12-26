import type {
  AudiobookDetail,
  PodcastEpisode,
  SaveSpokenProgressRequest,
  SpokenHomeResponse,
  SpokenProgress,
} from '@sonora/core';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookKey, HOME_KEY } from '../features/spoken/api.js';
import { clothFor, spineFor } from '../features/spoken/cloth.js';
import {
  clock,
  friendlyDate,
  heardShare,
  rateLabel,
  remainingLabel,
  roughDuration,
} from '../features/spoken/format.js';
import { applyProgress } from '../features/spoken/player/instance.js';
import {
  SpokenPlayer,
  type SpokenItem,
} from '../features/spoken/player/spoken-player.js';
import {
  chapterAt,
  isAsGoodAsFinished,
  lampLight,
  partAt,
  rewindAfterPause,
} from '../features/spoken/player/timeline.js';
import { encodeRoomHash, parseRoomHash } from '../features/spoken/route.js';
import { currentTurn, takeTurn } from '../player/audio-turn.js';

const MINUTE = 60_000;

function makeBook(patch: Partial<AudiobookDetail> = {}): AudiobookDetail {
  return {
    id: 'momo',
    source: 'folder',
    title: 'Momo',
    author: 'Michael Ende',
    narrator: null,
    description: null,
    year: null,
    durationSec: 300,
    chapterCount: 3,
    hasCover: false,
    isOnShelf: true,
    addedAt: '2026-01-01T00:00:00.000Z',
    progress: null,
    parts: [
      { index: 0, startSec: 0, durationSec: 100 },
      { index: 1, startSec: 100, durationSec: 200 },
    ],
    chapters: [
      { title: 'Eins', startSec: 0 },
      { title: 'Zwei', startSec: 100 },
      { title: 'Drei', startSec: 220 },
    ],
    ...patch,
  };
}

function makeEpisode(patch: Partial<PodcastEpisode> = {}): PodcastEpisode {
  return {
    id: 'folge',
    podcastId: 'kaffee',
    podcastTitle: 'Kaffee',
    title: 'Folge 1',
    description: null,
    publishedAt: '2026-01-01T00:00:00.000Z',
    durationSec: 60,
    chapters: [],
    progress: null,
    ...patch,
  };
}

const at = (positionSec: number, patch: Partial<SpokenProgress> = {}) => ({
  positionSec,
  isFinished: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

describe('Kopfkino: Adressen', () => {
  it('reads every page back from its own address', () => {
    for (const route of [
      { page: 'start' },
      { page: 'shelf' },
      { page: 'podcasts' },
      { page: 'player' },
      { page: 'search', tab: 'books' },
      { page: 'search', tab: 'podcasts' },
      { page: 'book', id: 'a/b ü' },
      { page: 'podcast', id: '7' },
    ] as const) {
      expect(parseRoomHash(encodeRoomHash(route))).toEqual(route);
    }
  });

  it('leaves the music alone and forgives odd addresses', () => {
    expect(parseRoomHash('#/overview')).toBeNull();
    expect(parseRoomHash('#/kopfkinos')).toBeNull();
    expect(parseRoomHash('')).toBeNull();
    expect(parseRoomHash('#/kopfkino/quatsch')).toEqual({ page: 'start' });
    expect(parseRoomHash('#/kopfkino/book')).toEqual({ page: 'start' });
    expect(parseRoomHash('#/kopfkino/book/%E0%A4%A')).toEqual({
      page: 'start',
    });
  });
});

describe('Kopfkino: Worte', () => {
  it('says roughly how long something takes', () => {
    expect(roughDuration(20)).toBe('unter 1 Min.');
    expect(roughDuration(3599)).toBe('1 Std.');
    expect(roughDuration(9000)).toBe('2 Std. 30 Min.');
    expect(roughDuration(Number.NaN)).toBe('');
    expect(clock(3729)).toBe('1:02:09');
    expect(clock(247.9)).toBe('4:07');
    expect(rateLabel(1.35)).toBe('1,35×');
  });

  it('names days the way people do', () => {
    const now = new Date(2026, 11, 25, 9);
    const day = (month: number, date: number, year = 2026) =>
      friendlyDate(new Date(year, month, date, 22).toISOString(), now);
    expect(day(11, 25)).toBe('Heute');
    expect(day(11, 24)).toBe('Gestern');
    expect(day(11, 22)).toBe('Dienstag');
    expect(day(11, 3)).toBe('3. Dez.');
    expect(day(11, 3, 2024)).toBe('3. Dez. 2024');
    expect(friendlyDate('nie', now)).toBe('');
  });

  it('knows how much is left', () => {
    expect(remainingLabel(null, 600)).toBe('10 Min.');
    expect(remainingLabel(at(300), 600)).toBe('noch 5 Min.');
    expect(remainingLabel(at(600, { isFinished: true }), 600)).toBe(
      'Zu Ende gehört',
    );
    expect(heardShare(at(150), 600)).toBe(0.25);
    expect(heardShare(at(150), null)).toBe(0);
    expect(heardShare(at(0, { isFinished: true }), 600)).toBe(1);
  });
});

describe('Kopfkino: Einbände', () => {
  it('always binds a book the same way and long ones thicker', () => {
    expect(clothFor('Momo')).toEqual(clothFor('Momo'));
    const short = spineFor({ title: 'Momo', durationSec: 3600 });
    const long = spineFor({ title: 'Momo', durationSec: 40 * 3600 });
    const endless = spineFor({ title: 'Momo', durationSec: 400 * 3600 });
    expect(long.widthPx).toBeGreaterThan(short.widthPx);
    expect(endless.widthPx).toBe(long.widthPx);
    expect(long.base).toBe(short.base);
  });
});

describe('Kopfkino: Zeitachse', () => {
  const { parts, chapters } = makeBook();

  it('finds the file and the chapter', () => {
    expect([0, 99.9, 100, 299].map((sec) => partAt(parts, sec))).toEqual([
      0, 0, 1, 1,
    ]);
    expect(partAt([], 5)).toBe(0);
    expect(chapterAt(chapters, 150, 300)).toMatchObject({
      index: 1,
      title: 'Zwei',
      endSec: 220,
    });
    expect(chapterAt(chapters, 299, 300)).toMatchObject({ endSec: 300 });
    expect(chapterAt(chapters, 99.98, 300)).toMatchObject({ index: 1 });
    expect(chapterAt([], 5, 300)).toBeNull();
  });

  it('goes back a little after a break and forgives the credits', () => {
    expect([5_000, 5 * MINUTE, 90 * MINUTE].map(rewindAfterPause)).toEqual([
      0, 5, 15,
    ]);
    expect(isAsGoodAsFinished(3575, 3600)).toBe(true);
    expect(isAsGoodAsFinished(3500, 3600)).toBe(false);
    expect(isAsGoodAsFinished(40, 60)).toBe(false);
    expect(isAsGoodAsFinished(5, 0)).toBe(false);
  });

  it('dims the lamp while the sleep timer runs', () => {
    const sleep = { kind: 'time', startedAt: 0, until: 100 } as const;
    expect(lampLight(null, 0)).toBe(1);
    expect(lampLight(sleep, 0)).toBeGreaterThan(lampLight(sleep, 50));
    expect(lampLight(sleep, 500)).toBe(lampLight(sleep, 100));
    expect(lampLight(sleep, 500)).toBeGreaterThan(0);
  });
});

/** Gerade genug von einem `<audio>`, um den Abspieler zu treiben. */
class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  duration = Number.NaN;
  readyState = 0;
  volume = 1;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  preload = '';
  paused = true;
  ended = false;
  seeking = false;
  play = vi.fn(() => {
    this.paused = false;
    this.ended = false;
    return Promise.resolve();
  });
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.emit('pause');
  }
  removeAttribute() {
    this.src = '';
  }
  emit(type: string) {
    this.dispatchEvent(new Event(type));
  }
  /** Die Datei ist da und läuft los. */
  arrive(duration: number) {
    this.readyState = 4;
    this.duration = duration;
    this.currentTime = 0;
    this.emit('loadedmetadata');
    this.emit('canplay');
    if (!this.paused) this.emit('playing');
  }
  reach(sec: number) {
    this.currentTime = sec;
    this.emit('timeupdate');
  }
  finish() {
    this.paused = true;
    this.ended = true;
    this.emit('pause');
    this.emit('ended');
  }
}

describe('Kopfkino: Abspieler', () => {
  let now = 0;
  let audio: FakeAudio;
  let player: SpokenPlayer;
  let elsewhere: SpokenProgress | null = null;
  const save = vi.fn((progress: SaveSpokenProgressRequest) =>
    Promise.resolve({
      progress: at(progress.positionSec, {
        isFinished: progress.isFinished ?? false,
      }),
    }),
  );
  const storeRate = vi.fn();
  const book: SpokenItem = { kind: 'book', book: makeBook() };

  beforeEach(() => {
    vi.useFakeTimers();
    takeTurn('music');
    now = 1_000_000;
    elsewhere = null;
    save.mockClear();
    storeRate.mockClear();
    audio = new FakeAudio();
    player = new SpokenPlayer({
      createAudio: () => audio as unknown as HTMLAudioElement,
      getUrl: (item, part) => `${item.kind}/${String(part)}`,
      save,
      fetchProgress: () => Promise.resolve(elsewhere),
      getArtwork: () => null,
      loadRate: (kind) => (kind === 'book' ? 1 : 1.5),
      storeRate,
      now: () => now,
    });
  });
  afterEach(() => {
    player.stop();
    takeTurn('music');
    vi.useRealTimers();
  });

  it('continues where the book was left and takes its turn', () => {
    player.start({ kind: 'book', book: makeBook({ progress: at(150) }) });
    expect(audio.src).toBe('book/1');
    expect(currentTurn()).toBe('spoken');
    expect(player.getState()).toMatchObject({
      isPlaying: true,
      isWaiting: true,
      durationSec: 300,
    });
    audio.arrive(200);
    expect(audio.currentTime).toBe(50);
    expect(player.getState().isWaiting).toBe(false);
    expect(player.chapter?.title).toBe('Zwei');
  });

  it('starts a finished book over', () => {
    player.start({
      kind: 'book',
      book: makeBook({ progress: at(300, { isFinished: true }) }),
    });
    expect(player.getPosition()).toBe(0);
  });

  it('runs on into the next file and ends with the last', () => {
    player.start(book);
    audio.arrive(100);
    audio.reach(100);
    audio.finish();
    expect(audio.src).toBe('book/1');
    expect(player.getState().isPlaying).toBe(true);
    expect(player.getPosition()).toBe(100);
    audio.arrive(200);
    audio.reach(200);
    audio.finish();
    expect(player.getState().isPlaying).toBe(false);
    expect(save).toHaveBeenLastCalledWith({
      kind: 'book',
      id: 'momo',
      positionSec: 300,
      isFinished: true,
    });
  });

  it('jumps across files and only seeks inside one', () => {
    player.start(book);
    audio.arrive(100);
    player.seek(90);
    expect([audio.src, audio.currentTime]).toEqual(['book/0', 90]);
    player.skip(30);
    expect(audio.src).toBe('book/1');
    expect(player.getPosition()).toBe(120);
    audio.arrive(200);
    expect(audio.currentTime).toBe(20);
    player.skip(-500);
    expect([audio.src, player.getPosition()]).toEqual(['book/0', 0]);
  });

  it('stops when the music starts and when the headphones go', () => {
    player.start(book);
    audio.arrive(100);
    audio.reach(12);
    takeTurn('music');
    expect(player.getState().isPlaying).toBe(false);
    expect(audio.paused).toBe(true);
    player.play();
    audio.emit('playing');
    expect(currentTurn()).toBe('spoken');
    audio.pause();
    expect(player.getState().isPlaying).toBe(false);
  });

  it('saves every few seconds, on a break and tells about it', async () => {
    const heard: number[] = [];
    player.onSaved((_item, progress) => heard.push(progress.positionSec));
    player.start(book);
    audio.arrive(100);
    audio.reach(1);
    const first = save.mock.calls.length;
    now += 4000;
    audio.reach(5);
    expect(save.mock.calls.length).toBe(first);
    now += 7000;
    audio.reach(12);
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ positionSec: 12, isFinished: false }),
    );
    audio.reach(14);
    player.pause();
    await vi.advanceTimersByTimeAsync(0);
    expect(heard.at(-1)).toBe(14);
  });

  it('goes back a little after a break', () => {
    player.start(book);
    audio.arrive(100);
    audio.reach(50);
    player.pause();
    now += 5 * MINUTE;
    player.play();
    expect(player.getPosition()).toBe(45);
  });

  it('picks up what another device heard meanwhile', async () => {
    player.start(book);
    audio.arrive(100);
    audio.reach(50);
    player.pause();
    now += 30 * MINUTE;
    elsewhere = at(180, { updatedAt: new Date(now).toISOString() });
    player.play();
    await vi.advanceTimersByTimeAsync(0);
    expect(audio.src).toBe('book/1');
    expect(player.getPosition()).toBe(180);
  });

  it('gets quieter and stops with the sleep timer', () => {
    player.setVolume(0.8);
    player.start(book);
    audio.arrive(100);
    player.setSleep(10);
    now += 10 * MINUTE - 6000;
    audio.reach(40);
    expect(audio.volume).toBeCloseTo(0.4);
    now += 7000;
    audio.reach(47);
    expect(player.getState()).toMatchObject({ isPlaying: false, sleep: null });
    expect(audio.volume).toBe(0.8);
  });

  it('sleeps at the end of a file and wakes in the next one', () => {
    player.start(book);
    audio.arrive(100);
    player.setSleep('chapter');
    audio.reach(99.8);
    expect(player.getState().isPlaying).toBe(true);
    audio.finish();
    expect(player.getState().isPlaying).toBe(false);
    expect([audio.src, player.getPosition()]).toEqual(['book/1', 100]);
    player.play();
    audio.arrive(200);
    audio.reach(3);
    expect(player.getPosition()).toBe(103);
  });

  it('moves the end along when jumping to another chapter', () => {
    player.start(book);
    audio.arrive(100);
    player.setSleep('chapter');
    player.seek(230);
    expect(player.getState().sleep).toEqual({ kind: 'chapter', endSec: 300 });
  });

  it('tries again when the line drops, then says so', () => {
    player.start(book);
    audio.arrive(100);
    audio.reach(20);
    audio.emit('error');
    expect(player.getState()).toMatchObject({ isPlaying: true, error: null });
    vi.advanceTimersByTime(1000);
    audio.arrive(100);
    expect(audio.currentTime).toBe(20);
    for (let i = 0; i < 4; i += 1) {
      audio.emit('error');
      vi.advanceTimersByTime(8000);
    }
    expect(player.getState().isPlaying).toBe(false);
    expect(player.getState().error).toContain('nicht abspielen');
    player.play();
    expect(player.getState()).toMatchObject({ isPlaying: true, error: null });
  });

  it('remembers the tempo for podcasts and books apart', () => {
    const episode: SpokenItem = { kind: 'episode', episode: makeEpisode() };
    player.start(episode);
    audio.arrive(75);
    expect(audio.playbackRate).toBe(1.5);
    expect(player.getState().durationSec).toBe(75);
    player.setRate(9);
    expect(player.getState().rate).toBe(2.5);
    expect(storeRate).toHaveBeenLastCalledWith('episode', 2.5);
  });
});

describe('Kopfkino: gemerkte Stellen', () => {
  const home = (patch: Partial<SpokenHomeResponse>): SpokenHomeResponse => ({
    continue: [],
    newEpisodes: [],
    podcasts: [],
    books: [],
    folder: { path: '/b', isReadable: true, isScanning: false, bookCount: 0 },
    ...patch,
  });

  it('shows the new place everywhere', () => {
    const client = new QueryClient();
    const book = makeBook();
    const episode = makeEpisode({ progress: at(9) });
    client.setQueryData(
      HOME_KEY,
      home({ books: [book], continue: [{ kind: 'episode', episode }] }),
    );
    client.setQueryData(bookKey('momo'), { book });

    applyProgress(client, { kind: 'book', book }, at(42));
    const after = client.getQueryData<SpokenHomeResponse>(HOME_KEY);
    expect(after?.books[0]?.progress?.positionSec).toBe(42);
    expect(after?.continue).toMatchObject([
      { kind: 'book', book: { id: 'momo', progress: { positionSec: 42 } } },
      { kind: 'episode' },
    ]);
    expect(client.getQueryData(bookKey('momo'))).toMatchObject({
      book: { progress: { positionSec: 42 } },
    });

    applyProgress(
      client,
      { kind: 'book', book },
      at(300, { isFinished: true }),
    );
    expect(
      client.getQueryData<SpokenHomeResponse>(HOME_KEY)?.continue,
    ).toMatchObject([{ kind: 'episode' }]);
  });
});
