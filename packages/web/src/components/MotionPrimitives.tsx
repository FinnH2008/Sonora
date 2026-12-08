import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
} from 'react';
import { PauseIcon, PlayIcon } from './StudioIcons.js';

export interface MorphPlayPauseIconProps {
  isPlaying: boolean;
  className?: string | undefined;
  playOffsetClassName?: string | undefined;
}

/**
 * Spring-animated Play/Pause icon that morphs with a crisp quarter-turn and
 * scale overshoot on state changes while respecting prefers-reduced-motion.
 */
export function MorphPlayPauseIcon({
  isPlaying,
  className = 'w-5 h-5',
  playOffsetClassName = 'ml-0.5',
}: MorphPlayPauseIconProps) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return isPlaying ? (
      <PauseIcon className={`${className} shrink-0`.trim()} />
    ) : (
      <PlayIcon
        className={`${className} ${playOffsetClassName} shrink-0`.trim()}
      />
    );
  }

  return (
    <span className="relative inline-flex items-center justify-center shrink-0">
      <AnimatePresence mode="popLayout" initial={false}>
        {isPlaying ? (
          <motion.span
            key="pause"
            initial={{ opacity: 0, scale: 0.45, rotate: -75 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.45, rotate: 75 }}
            transition={{
              type: 'spring',
              stiffness: 480,
              damping: 24,
              mass: 0.65,
            }}
            className="inline-flex items-center justify-center"
          >
            <PauseIcon className={`${className} shrink-0`.trim()} />
          </motion.span>
        ) : (
          <motion.span
            key="play"
            initial={{ opacity: 0, scale: 0.45, rotate: 75 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.45, rotate: -75 }}
            transition={{
              type: 'spring',
              stiffness: 480,
              damping: 24,
              mass: 0.65,
            }}
            className="inline-flex items-center justify-center"
          >
            <PlayIcon
              className={`${className} ${playOffsetClassName} shrink-0`.trim()}
            />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

export interface TiltCoverCardProps {
  children: ReactNode;
  className?: string | undefined;
  style?: CSSProperties | undefined;
}

/**
 * Mouse-only interactive 3D sleeve tilt with cursor-tracking specular glint.
 * Writes CSS custom properties straight to the DOM node via rAF so cursor
 * tracking produces zero React re-renders.
 */
export function TiltCoverCard({
  children,
  className = '',
  style,
}: TiltCoverCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const latestCoordsRef = useRef<{
    rx: number;
    ry: number;
    gx: number;
    gy: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    latestCoordsRef.current = {
      rx: (0.5 - py) * 11,
      ry: (px - 0.5) * 11,
      gx: px * 100,
      gy: py * 100,
    };

    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const node = cardRef.current;
      const coords = latestCoordsRef.current;
      if (!node || !coords) return;
      node.style.setProperty('--sn-rx', `${coords.rx.toFixed(2)}deg`);
      node.style.setProperty('--sn-ry', `${coords.ry.toFixed(2)}deg`);
      node.style.setProperty('--sn-gx', `${coords.gx.toFixed(1)}%`);
      node.style.setProperty('--sn-gy', `${coords.gy.toFixed(1)}%`);
      node.style.setProperty('--sn-glint', '1');
    });
  };

  const handleReset = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    latestCoordsRef.current = null;
    const node = cardRef.current;
    if (!node) return;
    node.style.setProperty('--sn-rx', '0deg');
    node.style.setProperty('--sn-ry', '0deg');
    node.style.setProperty('--sn-glint', '0');
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handleReset}
      onPointerCancel={handleReset}
      style={style}
      className={`sn-tilt-card ${className}`.trim()}
    >
      {children}
      <span aria-hidden="true" className="sn-tilt-glint" />
    </div>
  );
}

export interface TabPanelTransitionProps {
  activeKey: string;
  children: ReactNode;
  className?: string | undefined;
}

/**
 * Smoothly crossfades and lifts tab/sub-view content when switching keys,
 * respecting prefers-reduced-motion.
 */
export function TabPanelTransition({
  activeKey,
  children,
  className,
}: TabPanelTransitionProps) {
  const prefersReducedMotion = useReducedMotion();
  const classProps = className ? { className } : {};

  if (prefersReducedMotion) {
    return <div {...classProps}>{children}</div>;
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={activeKey}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        {...classProps}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
