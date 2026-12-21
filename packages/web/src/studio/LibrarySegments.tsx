import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { LAYOUT_ID, SPRING } from './motion.js';

export interface LibrarySegment<T extends string> {
  id: T;
  label: string;
  count?: string | undefined;
}

/**
 * Wischbare Segmentleiste der Mediathek. Die Pille gleitet zwischen den
 * Bereichen, der aktive Bereich scrollt automatisch in Sicht.
 */
export function LibrarySegments<T extends string>({
  segments,
  activeId,
  onSelect,
}: {
  segments: readonly LibrarySegment<T>[];
  activeId: T;
  onSelect: (id: T) => void;
}) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const el = activeRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({
        block: 'nearest',
        inline: 'center',
        behavior: 'smooth',
      });
    }
  }, [activeId]);

  return (
    <nav
      aria-label="Mediathek-Bereiche"
      data-no-sheet-swipe="true"
      className="-mx-4 mb-5 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 [&::-webkit-scrollbar]:hidden"
    >
      <div className="flex w-max gap-1">
        {segments.map((segment, index) => {
          const active = segment.id === activeId;
          return (
            <motion.button
              key={segment.id}
              ref={active ? activeRef : undefined}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                onSelect(segment.id);
              }}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                ...SPRING.soft,
                delay: Math.min(0.24, index * 0.03),
              }}
              whileTap={{ scale: 0.94 }}
              className="relative flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"
              style={{
                color: active ? 'var(--st-bg)' : 'var(--st-text-2)',
                transition: 'color 240ms ease',
              }}
            >
              {active ? (
                <motion.span
                  layoutId={LAYOUT_ID.segmentIndicator}
                  transition={SPRING.snappy}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-[var(--st-text)]"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full border border-[var(--st-hairline)]"
                />
              )}
              <span className="relative">{segment.label}</span>
              {segment.count ? (
                <span
                  className="st-tabular relative text-[11px] font-medium"
                  style={{ opacity: 0.6 }}
                >
                  {segment.count}
                </span>
              ) : null}
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
