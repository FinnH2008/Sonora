import type {
  InternetRadioStation,
  RemotePlayerOrder,
  RemotePlayerOrderMessage,
  SoundSettings,
  Track,
  UpnpCommandRequest,
  UpnpRepeatMode,
} from '@sonora/core';
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { sonoraApi } from '../client.js';
import { speakerOffer } from '../utils/speaker-offer.js';
import type { QueueState } from './queue.js';
import {
  describePlayer,
  type PlayerSnapshot,
  rebuildQueue,
  type SharedWindow,
  shareWindow,
  withModes,
} from './remote-orders.js';

/** So lange braucht React höchstens, bis ein Auftrag im Player steht. */
const SETTLE_MS = 90;
/** Weicht die Stelle im Lied stärker ab als gedacht, wurde gespult. */
const JUMP_SEC = 1.5;
const HEARTBEAT_MS = 15_000;
const RETRY_MS = [3000, 6000, 15_000, 60_000] as const;
/** So lange nach dem letzten Auftrag gilt das andere Gerät als Fernbedienung. */
const SENDER_MS = 45_000;

/** Was ein fremder Auftrag am Player auslösen kann. */
export interface RemoteActions {
  /** Neue Musik von außen: Party verlassen, Überblendung beenden. */
  start: (music: {
    queue: QueueState;
    positionSec: number;
    autoPlay: boolean;
  }) => void;
  /** Ändert die Warteschlange, ohne den laufenden Titel zu stören. */
  setQueue: (queue: QueueState) => void;
  playStation: (station: InternetRadioStation) => void;
  play: () => void;
  pause: () => void;
  next: () => void;
  previous: () => void;
  jump: (index: number) => void;
  seek: (seconds: number) => void;
  setVolume: (percent: number) => void;
  setMuted: (isMuted: boolean) => void;
  sleep: (option: number | 'off' | 'end-of-track') => void;
  setSound: (sound: SoundSettings) => void;
  toQueue: (
    tracks: readonly Track[],
    index: number,
    modes: { repeat: UpnpRepeatMode; shuffle: boolean },
  ) => QueueState;
}

export interface RemoteSender {
  name: string;
  /** Zählt mit jedem Auftrag hoch, damit die Oberfläche kurz aufleuchten kann. */
  count: number;
}

interface Shared {
  window: SharedWindow;
  ids: string;
  revision: string;
}

/**
 * Macht dieses Gerät zum Lautsprecher für die anderen des Kontos: hört auf
 * Aufträge, führt sie am Player aus und erzählt, was gerade läuft.
 */
export function useRemoteOrders({
  isBlocked,
  readPlayer,
  actions,
}: {
  /** Steuert dieser Player selbst gerade ein anderes Sonora? */
  isBlocked: boolean;
  readPlayer: RefObject<(() => PlayerSnapshot) | null>;
  actions: RefObject<RemoteActions | null>;
}): { sender: RemoteSender | null; tellOthers: () => void } {
  const offer = useSyncExternalStore(
    speakerOffer.subscribe,
    speakerOffer.read,
    speakerOffer.read,
  );
  const [sender, setSender] = useState<RemoteSender | null>(null);
  const tellRef = useRef<(() => void) | null>(null);
  const id = offer?.id ?? null;
  const name = offer?.name ?? '';

  useEffect(() => {
    if (!id || isBlocked) return undefined;
    let isGone = false;
    let isOpen = false;
    let source: EventSource | null = null;
    let failures = 0;
    let retryTimer = 0;
    let tellTimer = 0;
    let senderTimer = 0;
    let shared: Shared | null = null;
    let sentRevision: string | null = null;
    let told = { positionSec: 0, atMs: 0, speed: 0 };
    let revisions = 0;
    const birth = Date.now().toString(36);

    /** Der Ausschnitt der Warteschlange, den die anderen gerade kennen. */
    const share = (queue: QueueState): Shared => {
      const window = shareWindow(
        queue.items.length,
        queue.currentIndex,
        shared?.window ?? null,
      );
      const ids = queue.items
        .slice(window.start, window.start + window.length)
        .map(({ track }) => track.id)
        .join(' ');
      if (shared?.ids !== ids || shared.window.start !== window.start) {
        revisions += 1;
        shared = { window, ids, revision: `${birth}-${String(revisions)}` };
      }
      return shared;
    };

    const tell = async (answers?: string): Promise<void> => {
      const player = readPlayer.current?.();
      if (!player || !isOpen) return;
      const { window, ids, revision } = share(player.queue);
      const report = describePlayer(player, window, revision);
      const queue = { revision, trackIds: ids ? ids.split(' ') : [] };
      const isKnown = sentRevision === revision;
      told = {
        positionSec: report.positionSec,
        atMs: Date.now(),
        speed: player.isPlaying ? report.speed : 0,
      };
      const send = (withQueue: boolean) =>
        sonoraApi.reportRemotePlayer(id, {
          ...report,
          ...(answers ? { answers } : {}),
          ...(withQueue && report.queueRevision !== null ? { queue } : {}),
        });
      try {
        const { needsQueue } = await send(!isKnown);
        if (needsQueue) await send(true);
        sentRevision = report.queueRevision;
      } catch {
        // Beim nächsten Verbinden geht alles noch einmal hinüber.
        sentRevision = null;
      }
    };
    const tellSoon = () => {
      window.clearTimeout(tellTimer);
      tellTimer = window.setTimeout(() => void tell(), SETTLE_MS);
    };

    const carryOut = (order: RemotePlayerOrder) => {
      const player = readPlayer.current?.();
      const act = actions.current;
      if (!player || !act) return;
      const { window } = share(player.queue);
      switch (order.type) {
        case 'queue':
          act.start({
            queue: act.toQueue(order.tracks, order.startIndex, order),
            positionSec: order.positionSec,
            autoPlay: order.autoPlay,
          });
          return;
        case 'update':
          act.setQueue(rebuildQueue(player.queue, window, order));
          return;
        case 'radio':
          act.playStation(order.station);
          return;
        case 'command':
          obey(order.command, act, player, window);
      }
    };

    const connect = () => {
      if (isGone) return;
      const stream = new EventSource(
        sonoraApi.getRemoteOrdersUrl({ id, name }),
        { withCredentials: true },
      );
      source = stream;
      stream.addEventListener('hello', () => {
        failures = 0;
        isOpen = true;
        sentRevision = null;
        void tell();
      });
      stream.addEventListener('order', (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as RemotePlayerOrderMessage;
        carryOut(message.order);
        window.setTimeout(() => void tell(message.id), SETTLE_MS);
        setSender((before) => ({
          name: message.from,
          count: (before?.count ?? 0) + 1,
        }));
        window.clearTimeout(senderTimer);
        senderTimer = window.setTimeout(() => {
          setSender(null);
        }, SENDER_MS);
      });
      stream.onerror = () => {
        isOpen = false;
        // Solange der Browser es selbst noch einmal versucht, reicht warten.
        if (stream.readyState !== EventSource.CLOSED || isGone) return;
        stream.close();
        const pause = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
        failures += 1;
        retryTimer = window.setTimeout(connect, pause);
      };
    };

    // Spulen meldet kein Zustand, die Uhr verrät es.
    const watch = window.setInterval(() => {
      const player = isOpen ? readPlayer.current?.() : null;
      if (!player) return;
      const passed = Date.now() - told.atMs;
      const expected = told.positionSec + (passed / 1000) * told.speed;
      if (
        Math.abs(player.positionSec - expected) > JUMP_SEC ||
        (player.isPlaying && passed > HEARTBEAT_MS)
      ) {
        void tell();
      }
    }, 1000);
    const leave = () => {
      if (isOpen) void sonoraApi.closeRemotePlayer(id).catch(() => undefined);
    };

    tellRef.current = tellSoon;
    connect();
    window.addEventListener('pagehide', leave);
    return () => {
      isGone = true;
      tellRef.current = null;
      window.removeEventListener('pagehide', leave);
      window.clearInterval(watch);
      window.clearTimeout(retryTimer);
      window.clearTimeout(tellTimer);
      window.clearTimeout(senderTimer);
      leave();
      source?.close();
      setSender(null);
    };
  }, [actions, id, isBlocked, name, readPlayer]);

  const tellOthers = useCallback(() => {
    tellRef.current?.();
  }, []);
  return { sender, tellOthers };
}

function obey(
  command: UpnpCommandRequest,
  act: RemoteActions,
  player: PlayerSnapshot,
  window: SharedWindow,
): void {
  switch (command.command) {
    case 'play':
      act.play();
      return;
    case 'pause':
    case 'stop':
    case 'release':
      // Zieht die Musik auf das andere Gerät um, bleibt sie hier nur stehen.
      act.pause();
      return;
    case 'next':
      act.next();
      return;
    case 'previous':
      act.previous();
      return;
    case 'seek':
      act.seek(command.positionSec);
      return;
    case 'volume':
      act.setVolume(command.volume);
      return;
    case 'mute':
      act.setMuted(command.muted);
      return;
    case 'jump':
      act.jump(window.start + command.index);
      return;
    case 'mode':
      act.setQueue(withModes(player.queue, command.repeat, command.shuffle));
      return;
    case 'sleep':
      act.sleep(
        command.mode === 'timed' ? (command.minutes ?? 30) : command.mode,
      );
      return;
    case 'sound':
      act.setSound(command.sound);
  }
}
