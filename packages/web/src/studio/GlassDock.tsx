import {
  AnimatePresence,
  motion,
  type PanInfo,
  useReducedMotion,
} from 'motion/react';
import { type ReactNode, useState } from 'react';
import { sonoraApi } from '../client.js';
import { usePlayer, usePlayerTime } from '../player/PlayerContext.js';
import { NextIcon, PauseIcon, PlayIcon, RadioIcon, StopIcon } from './icons.js';
import { LAYOUT_ID, SPRING } from './motion.js';

export interface DockTab {
  id: string;
  label: string;
  icon: ReactNode;
  isActive: boolean;
  badge?: string | undefined;
  onSelect: () => void;
}

export interface GlassDockProps {
  tabs: readonly DockTab[];
  /** Akzentfarbe der aktiven Filterwelt für Fortschritt und aktive Tabs. */
  worldTint: string;
}

function DockProgress({ tint }: { tint: string }) {
  const { positionSec, durationSec } = usePlayerTime();
  const pct =
    durationSec > 0
      ? Math.min(100, Math.max(0, (positionSec / durationSec) * 100))
      : 0;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-5 bottom-0 h-[2px] overflow-hidden rounded-full"
      style={{ background: 'rgba(255,255,255,0.08)' }}
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${pct.toFixed(2)}%`,
          background: tint,
          boxShadow: `0 0 calc(6px + var(--st-beat) * 10px) ${tint}`,
          transition: 'width 240ms linear, background 900ms ease',
        }}
      />
    </div>
  );
}

/** Cover mit ruhigem Ersatz (Initiale auf Verlauf), wenn keins existiert. */
function DockCover({ trackId, title }: { trackId: string; title: string }) {
  const [failedId, setFailedId] = useState<string | null>(null);
  if (failedId === trackId) {
    return (
      <span
        className="st-display flex h-full w-full items-center justify-center text-[17px] font-semibold text-[var(--st-text)]"
        style={{
          background:
            'linear-gradient(140deg, var(--st-aura-a) 0%, var(--st-aura-b) 100%)',
        }}
      >
        {title.trim().charAt(0).toUpperCase() || '♪'}
      </span>
    );
  }
  return (
    <img
      src={sonoraApi.getCoverUrl(trackId, '128')}
      alt=""
      className="h-full w-full object-cover"
      draggable={false}
      onError={() => {
        setFailedId(trackId);
      }}
    />
  );
}

const SWIPE_THRESHOLD = 48;

/**
 * Die schwebende Glasleiste: Mini-Player und Navigation in einem Element.
 * Wischen nach oben öffnet den Player, seitlich wechselt den Titel.
 */
export function GlassDock({ tabs, worldTint }: GlassDockProps) {
  const player = usePlayer();
  const reduceMotion = useReducedMotion() ?? false;
  const [swipeHint, setSwipeHint] = useState<'next' | 'prev' | null>(null);
  const item = player.currentItem;
  const station = player.activeRadioStation;
  const hasNowPlaying = Boolean(item ?? station);

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    setSwipeHint(null);
    if (station) return;
    if (info.offset.y < -SWIPE_THRESHOLD && Math.abs(info.offset.x) < 60) {
      player.setPlayerSheetOpen(true);
      return;
    }
    if (info.offset.x < -SWIPE_THRESHOLD) player.nextTrack();
    else if (info.offset.x > SWIPE_THRESHOLD) player.prevTrack();
  };

  return (
    <motion.div
      layout
      transition={SPRING.soft}
      className="st-glass fixed inset-x-0 z-[var(--sn-z-tabbar)] mx-auto w-[calc(100%-20px)] max-w-[640px] overflow-hidden"
      style={{
        bottom: 'calc(14px + env(safe-area-inset-bottom, 0px))',
        borderRadius: 'var(--st-radius-dock)',
        boxShadow: '0 20px 44px rgba(0,0,0,0.5)',
      }}
    >
      <AnimatePresence initial={false}>
        {hasNowPlaying ? (
          <motion.div
            key="now-playing"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 60, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={SPRING.soft}
            className="relative"
          >
            <motion.div
              drag={reduceMotion || station ? false : true}
              dragDirectionLock
              dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
              dragElastic={0.35}
              onDrag={(_, info) => {
                if (info.offset.x < -SWIPE_THRESHOLD) setSwipeHint('next');
                else if (info.offset.x > SWIPE_THRESHOLD) setSwipeHint('prev');
                else setSwipeHint(null);
              }}
              onDragEnd={handleDragEnd}
              className="flex h-[60px] items-center gap-3 px-3 pt-1"
            >
              <button
                type="button"
                onClick={() => {
                  if (!station) player.setPlayerSheetOpen(true);
                }}
                aria-label={
                  station
                    ? `Radio läuft: ${station.name}`
                    : `Player öffnen: ${item?.track.title ?? ''}`
                }
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <motion.div
                  layoutId={LAYOUT_ID.nowPlayingCover}
                  className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[var(--st-raised)]"
                >
                  <span
                    className="block h-full w-full"
                    style={{
                      transform: 'scale(calc(1 + var(--st-beat) * 0.08))',
                      transition: 'transform 90ms ease-out',
                    }}
                  >
                    {station ? (
                      <span className="flex h-full w-full items-center justify-center text-[var(--st-accent)]">
                        <RadioIcon size={20} />
                      </span>
                    ) : item ? (
                      <DockCover
                        trackId={item.track.id}
                        title={item.track.title}
                      />
                    ) : null}
                  </span>
                </motion.div>
                <div className="relative min-w-0 flex-1 overflow-hidden">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                      key={station?.id ?? item?.queueItemId ?? 'none'}
                      initial={{ y: 18, opacity: 0, filter: 'blur(4px)' }}
                      animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
                      exit={{ y: -18, opacity: 0, filter: 'blur(4px)' }}
                      transition={SPRING.soft}
                      className="flex min-w-0 flex-col"
                    >
                      <span className="truncate text-[14px] font-semibold text-[var(--st-text)]">
                        {station ? station.name : (item?.track.title ?? '')}
                      </span>
                      <span className="truncate text-[12px] text-[var(--st-text-2)]">
                        {station
                          ? 'Live-Radio'
                          : (item?.artistCredit ?? 'Unbekannter Künstler')}
                      </span>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </button>

              <AnimatePresence>
                {swipeHint ? (
                  <motion.span
                    key={swipeHint}
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="pointer-events-none absolute inset-y-0 flex items-center text-[11px] font-semibold text-[var(--st-text-2)]"
                    style={swipeHint === 'next' ? { right: 16 } : { left: 16 }}
                  >
                    {swipeHint === 'next'
                      ? 'Nächster Titel'
                      : 'Vorheriger Titel'}
                  </motion.span>
                ) : null}
              </AnimatePresence>

              <motion.button
                type="button"
                whileTap={{ scale: 0.86 }}
                transition={SPRING.snappy}
                onClick={() => {
                  if (station) player.stopRadio();
                  else player.togglePlayPause();
                }}
                aria-label={
                  station
                    ? 'Radio stoppen'
                    : player.isPlaying
                      ? 'Pause'
                      : 'Abspielen'
                }
                className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--st-text)]"
              >
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={station ? 'stop' : player.isPlaying ? 'pause' : 'play'}
                    initial={{ scale: 0.4, opacity: 0, rotate: -30 }}
                    animate={{ scale: 1, opacity: 1, rotate: 0 }}
                    exit={{ scale: 0.4, opacity: 0, rotate: 30 }}
                    transition={SPRING.bouncy}
                    className="flex"
                  >
                    {station ? (
                      <StopIcon />
                    ) : player.isPlaying ? (
                      <PauseIcon />
                    ) : (
                      <PlayIcon />
                    )}
                  </motion.span>
                </AnimatePresence>
              </motion.button>
              {station ? null : (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.86, x: 3 }}
                  transition={SPRING.snappy}
                  onClick={() => {
                    player.nextTrack();
                  }}
                  aria-label="Nächster Titel"
                  className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--st-text)]"
                >
                  <NextIcon size={24} />
                </motion.button>
              )}
            </motion.div>
            {station ? null : <DockProgress tint={worldTint} />}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <nav
        aria-label="Hauptnavigation"
        className="relative grid h-[54px]"
        style={{
          gridTemplateColumns: `repeat(${String(tabs.length)}, minmax(0, 1fr))`,
          borderTop: hasNowPlaying
            ? '1px solid rgba(255,255,255,0.06)'
            : 'none',
        }}
      >
        {tabs.map((tab) => (
          <motion.button
            key={tab.id}
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={SPRING.snappy}
            onClick={tab.onSelect}
            aria-current={tab.isActive ? 'page' : undefined}
            className="relative flex flex-col items-center justify-center gap-[3px] text-[10px] font-semibold"
            style={{
              color: tab.isActive ? 'var(--st-accent)' : 'var(--st-text-2)',
              transition: 'color 260ms ease',
            }}
          >
            {tab.isActive ? (
              <motion.span
                layoutId={LAYOUT_ID.tabIndicator}
                transition={SPRING.snappy}
                aria-hidden="true"
                className="absolute inset-x-2 inset-y-1.5 rounded-2xl"
                style={{ background: 'var(--st-accent-soft)' }}
              />
            ) : null}
            <motion.span
              className="relative flex"
              animate={
                tab.isActive ? { y: -1, scale: 1.08 } : { y: 0, scale: 1 }
              }
              transition={SPRING.bouncy}
            >
              {tab.icon}
              {tab.badge ? (
                <span className="absolute -right-2 -top-1 rounded-full bg-[var(--st-accent)] px-1 text-[9px] leading-[14px] text-[#1a0d06]">
                  {tab.badge}
                </span>
              ) : null}
            </motion.span>
            <span className="relative">{tab.label}</span>
          </motion.button>
        ))}
      </nav>
    </motion.div>
  );
}
