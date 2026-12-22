import type { Track } from '@sonora/core';
import {
  animate,
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react';
import { useEffect } from 'react';
import { Cover } from '../../design-system/components.js';
import { SPRING } from '../../studio/motion.js';
import { trackCoverUrl } from './playlist-helpers.js';

const MAX_TILES = 48;

/**
 * Coverwand der Regeln: Jede Änderung lässt Titel hereinkippen, herausfallen
 * und die übrigen nachrücken; die Zahl läuft mit.
 */
export function RuleWall({
  tracks,
  isLoading,
}: {
  tracks: readonly Track[];
  isLoading: boolean;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const count = useMotionValue(0);
  const countText = useTransform(count, (value) => String(Math.round(value)));
  useEffect(() => {
    const run = animate(
      count,
      tracks.length,
      reduceMotion ? { duration: 0 } : { duration: 0.6, ease: 'easeOut' },
    );
    return () => {
      run.stop();
    };
  }, [count, tracks.length, reduceMotion]);
  const signature = tracks.map((track) => track.id).join();

  return (
    <div className="ps-wall p-3.5">
      <span key={signature} aria-hidden="true" className="ps-wall__scan" />
      <p className="st-display relative mb-2.5 flex items-baseline gap-2 text-[22px] font-bold">
        <motion.span aria-hidden="true" className="st-tabular text-[34px]">
          {countText}
        </motion.span>
        <span aria-hidden="true">
          {tracks.length === 1 ? 'Titel passt' : 'Titel passen'}
        </span>
        <span className="sr-only" role="status">
          {isLoading ? '' : `${String(tracks.length)} passende Titel`}
        </span>
      </p>
      <div className="ps-wall__grid" aria-hidden="true">
        <AnimatePresence mode="popLayout">
          {tracks.slice(0, MAX_TILES).map((track, index) => (
            <motion.span
              key={track.id}
              layout
              initial={{ opacity: 0, rotateY: 110, scale: 0.6 }}
              animate={{ opacity: 1, rotateY: 0, scale: 1 }}
              exit={{ opacity: 0, y: 70, rotate: 24, scale: 0.7 }}
              transition={{
                ...SPRING.soft,
                delay: Math.min(0.35, index * 0.016),
              }}
              className="block aspect-square overflow-hidden rounded-[9px]"
            >
              <Cover
                title={track.title}
                src={trackCoverUrl(track, '128')}
                size="fill"
                className="rounded-none"
              />
            </motion.span>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
