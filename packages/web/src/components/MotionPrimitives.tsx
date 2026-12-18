import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { PauseIcon, PlayIcon } from './StudioIcons.js';

export interface PlayPauseIconProps {
  isPlaying: boolean;
  className?: string | undefined;
  playOffsetClassName?: string | undefined;
}

/** Play/Pause-Symbol; das Dreieck wird optisch zentriert. */
export function PlayPauseIcon({
  isPlaying,
  className = 'w-5 h-5',
  playOffsetClassName = 'ml-0.5',
}: PlayPauseIconProps) {
  return isPlaying ? (
    <PauseIcon className={`${className} shrink-0`.trim()} />
  ) : (
    <PlayIcon
      className={`${className} ${playOffsetClassName} shrink-0`.trim()}
    />
  );
}

export interface TabPanelTransitionProps {
  activeKey: string;
  children: ReactNode;
  className?: string | undefined;
}

/** Kurzes Einblenden beim Wechsel von Tabs oder Unteransichten. */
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
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.12, ease: 'easeOut' }}
        {...classProps}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
