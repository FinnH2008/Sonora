import type { TrackLyrics } from '@sonora/core';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, RefreshIcon } from '../../components/StudioIcons.js';

export interface LyricsPanelProps {
  trackId: string;
  trackTitle: string;
  trackLyrics: TrackLyrics | null;
  isLoadingLyrics: boolean;
  activeLyricIndex: number;
  activeLyricLineRef: RefObject<HTMLButtonElement | null>;
  lyricsOffsetMs?: number | undefined;
  onAdjustLyricsOffset?: ((deltaMs: number | 'reset') => void) | undefined;
  onRefreshLyrics: () => void;
  onSeekToSeconds: (seconds: number) => void;
}

export function computeLyricLineSeekSeconds(
  timeMs: number,
  offsetMs = 0,
): number {
  return Math.max(0, (timeMs - offsetMs) / 1000 + 0.05);
}

export function LyricsPanel({
  trackId,
  trackTitle,
  trackLyrics,
  isLoadingLyrics,
  activeLyricIndex,
  activeLyricLineRef,
  lyricsOffsetMs = 0,
  onAdjustLyricsOffset,
  onRefreshLyrics,
  onSeekToSeconds,
}: LyricsPanelProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const userInteractedRef = useRef(false);
  const [isUserScrolledAway, setIsUserScrolledAway] = useState(false);

  const scrollActiveLineIntoViewport = () => {
    const viewport = viewportRef.current;
    const activeLine = activeLyricLineRef.current;
    if (!viewport || !activeLine) return;
    const viewportRect = viewport.getBoundingClientRect();
    const lineRect = activeLine.getBoundingClientRect();
    const targetTop =
      viewport.scrollTop +
      (lineRect.top - viewportRect.top) -
      viewport.clientHeight / 2 +
      lineRect.height / 2;
    if (typeof viewport.scrollTo === 'function') {
      viewport.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    } else {
      viewport.scrollTop = Math.max(0, targetTop);
    }
  };

  // Reset scroll lock when switching tracks
  useEffect(() => {
    setIsUserScrolledAway(false);
    userInteractedRef.current = false;
  }, [trackId]);

  // Smooth auto-scroll inside the lyrics viewport only (never scroll parent containers)
  useEffect(() => {
    if (isUserScrolledAway || isLoadingLyrics) return;
    scrollActiveLineIntoViewport();
  }, [
    activeLyricIndex,
    activeLyricLineRef,
    isLoadingLyrics,
    isUserScrolledAway,
    trackLyrics,
  ]);

  const handleRecenter = () => {
    setIsUserScrolledAway(false);
    userInteractedRef.current = false;
    scrollActiveLineIntoViewport();
  };

  const formattedOffsetLabel =
    lyricsOffsetMs === 0
      ? '0,0s'
      : `${lyricsOffsetMs > 0 ? '+' : ''}${(lyricsOffsetMs / 1000).toFixed(1).replace('.', ',')}s`;

  return (
    <div className="relative flex flex-col h-full max-h-[calc(100dvh-7.5rem)]">
      {/* Top Status, Sync-Offset & Refresh Bar */}
      <div className="flex flex-wrap items-center justify-end gap-2 pb-1">
        {trackLyrics?.source && trackLyrics.source !== 'none' ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sn-text-secondary)]">
            {trackLyrics.isSynced ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-brand"
                />
                <span>Live-Sync</span>
              </>
            ) : (
              <span>Nur Text (ohne Zeitstempel)</span>
            )}
          </span>
        ) : null}

        {trackLyrics?.isSynced && onAdjustLyricsOffset ? (
          <div
            className="sn-surface-interactive inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold text-[var(--sn-text-secondary)]"
            role="group"
            aria-label="Songtext-Timing anpassen"
          >
            <button
              type="button"
              onClick={() => {
                onAdjustLyricsOffset(-500);
              }}
              aria-label="Songtext 0,5 Sekunden später"
              title="Songtext 0,5s verzögern"
              className="min-h-9 rounded-full px-2.5 py-1 hover:bg-[var(--sn-bg-interactive)] hover:text-[var(--sn-text-primary)] transition cursor-pointer"
            >
              −0,5s
            </button>
            <button
              type="button"
              onClick={() => {
                onAdjustLyricsOffset('reset');
              }}
              disabled={lyricsOffsetMs === 0}
              title="Timing zurücksetzen"
              className="sn-tabular min-h-9 rounded-full px-2 py-1 text-[10px] font-mono text-[var(--sn-text-primary)] hover:bg-[var(--sn-bg-interactive)] disabled:opacity-60 transition cursor-pointer"
            >
              {formattedOffsetLabel}
            </button>
            <button
              type="button"
              onClick={() => {
                onAdjustLyricsOffset(500);
              }}
              aria-label="Songtext 0,5 Sekunden früher"
              title="Songtext 0,5s vorziehen"
              className="min-h-9 rounded-full px-2.5 py-1 hover:bg-[var(--sn-bg-interactive)] hover:text-[var(--sn-text-primary)] transition cursor-pointer"
            >
              +0,5s
            </button>
          </div>
        ) : null}

        <button
          type="button"
          disabled={isLoadingLyrics}
          onClick={onRefreshLyrics}
          className="sn-surface-interactive inline-flex items-center gap-1.5 min-h-9 rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--sn-text-secondary)] hover:bg-[var(--sn-bg-interactive)] hover:text-[var(--sn-text-primary)] transition cursor-pointer disabled:opacity-40"
        >
          <RefreshIcon
            className={`w-3.5 h-3.5 ${isLoadingLyrics ? 'animate-spin' : ''}`}
          />
          <span>{isLoadingLyrics ? 'Suche…' : 'Aktualisieren'}</span>
        </button>
      </div>

      {/* Scrollable Lyrics Viewport */}
      <div
        ref={viewportRef}
        onWheel={() => {
          userInteractedRef.current = true;
          if (trackLyrics?.isSynced) {
            setIsUserScrolledAway(true);
          }
        }}
        onTouchMove={() => {
          userInteractedRef.current = true;
          if (trackLyrics?.isSynced) {
            setIsUserScrolledAway(true);
          }
        }}
        onScroll={() => {
          if (userInteractedRef.current && trackLyrics?.isSynced) {
            setIsUserScrolledAway(true);
          }
        }}
        className="sn-lyrics-viewport sn-lyrics-mask flex-1 overflow-y-auto px-2 sm:px-6 py-10 sm:py-14"
        role="region"
        aria-label="Synchronisierte Songtexte"
      >
        {isLoadingLyrics ? (
          <div className="py-24 flex items-center justify-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--sn-text-muted)] animate-pulse" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--sn-text-muted)] animate-pulse [animation-delay:180ms]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--sn-text-muted)] animate-pulse [animation-delay:360ms]" />
          </div>
        ) : trackLyrics &&
          trackLyrics.isSynced &&
          trackLyrics.lines.length > 0 ? (
          <div className="space-y-6 sm:space-y-7 pb-24">
            {/* Instrumental / Intro dots before first sung line */}
            {activeLyricIndex < 0 ? (
              <div
                aria-label="Instrumental-Intro"
                className="flex items-center gap-2.5 py-2"
              >
                <span className="h-3 w-3 rounded-full bg-[var(--sn-text-primary)] animate-pulse" />
                <span className="h-3 w-3 rounded-full bg-[var(--sn-text-primary)] opacity-75 animate-pulse [animation-delay:180ms]" />
                <span className="h-3 w-3 rounded-full bg-[var(--sn-text-primary)] opacity-45 animate-pulse [animation-delay:360ms]" />
              </div>
            ) : null}

            {trackLyrics.lines.map((line, idx) => {
              const isActive = idx === activeLyricIndex;
              const distance =
                activeLyricIndex < 0
                  ? idx + 1
                  : Math.abs(idx - activeLyricIndex);
              const lineSec = computeLyricLineSeekSeconds(
                line.timeMs,
                lyricsOffsetMs,
              );
              const depthClass = isActive
                ? 'sn-lyric-active opacity-100 scale-[1.03] blur-0 transition-all duration-300'
                : distance === 1
                  ? 'text-[var(--sn-text-primary)] opacity-55 scale-[0.99] blur-[0.35px] hover:opacity-95 hover:blur-0 hover:scale-[1.01] transition-all duration-300'
                  : distance === 2
                    ? 'text-[var(--sn-text-primary)] opacity-35 scale-[0.98] blur-[0.75px] hover:opacity-95 hover:blur-0 hover:scale-[1.01] transition-all duration-300'
                    : 'text-[var(--sn-text-primary)] opacity-25 scale-[0.97] blur-[1.1px] hover:opacity-95 hover:blur-0 hover:scale-[1.01] transition-all duration-300';

              const isInstrumentalGap = !line.text.trim();

              return (
                <button
                  key={`${String(line.timeMs)}-${String(idx)}`}
                  ref={isActive ? activeLyricLineRef : null}
                  type="button"
                  onClick={() => {
                    setIsUserScrolledAway(false);
                    userInteractedRef.current = false;
                    onSeekToSeconds(lineSec);
                  }}
                  className={`sn-lyric-line block w-full rounded-xl px-2 -mx-2 py-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 ${depthClass}`}
                >
                  {isInstrumentalGap ? (
                    <span
                      aria-label="Instrumentalpause"
                      className="inline-flex items-center gap-2 py-1"
                    >
                      <span
                        className={`h-2.5 w-2.5 rounded-full bg-current ${isActive ? 'animate-pulse' : ''}`}
                      />
                      <span
                        className={`h-2.5 w-2.5 rounded-full bg-current opacity-70 ${isActive ? 'animate-pulse [animation-delay:180ms]' : ''}`}
                      />
                      <span
                        className={`h-2.5 w-2.5 rounded-full bg-current opacity-40 ${isActive ? 'animate-pulse [animation-delay:360ms]' : ''}`}
                      />
                    </span>
                  ) : (
                    <span className="block text-2xl sm:text-3xl lg:text-[34px] font-extrabold leading-[1.18] tracking-tight">
                      {line.text}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : trackLyrics?.rawLyrics ? (
          <div className="space-y-4 pb-20">
            {trackLyrics.rawLyrics.split(/\r?\n/).map((rawLine, idx) => {
              const trimmed = rawLine.trim();
              if (!trimmed) {
                return (
                  <div
                    key={`gap-${String(idx)}`}
                    className="h-5"
                    aria-hidden="true"
                  />
                );
              }
              return (
                <p
                  key={`line-${String(idx)}`}
                  className="text-xl sm:text-2xl lg:text-[28px] font-extrabold leading-[1.24] tracking-tight text-[var(--sn-text-primary)] opacity-85 hover:opacity-100 transition-opacity"
                >
                  {trimmed}
                </p>
              );
            })}
          </div>
        ) : (
          <div className="py-24 text-center space-y-2">
            <p className="text-xl font-bold text-[var(--sn-text-primary)]">
              Kein Songtext verfügbar
            </p>
            <p className="text-sm text-[var(--sn-text-muted)] max-w-sm mx-auto">
              Für „{trackTitle}“ wurden weder ein eingebetteter Songtext noch
              eine .lrc-Datei oder ein LRCLIB-Eintrag gefunden.
            </p>
          </div>
        )}
      </div>

      {/* Floating Re-Center Pill after manual scrolling */}
      {isUserScrolledAway && trackLyrics?.isSynced ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
          <button
            type="button"
            onClick={handleRecenter}
            className="pointer-events-auto sn-btn sn-btn-primary text-xs shadow-xl"
          >
            <ChevronDownIcon className="w-3.5 h-3.5" />
            <span>Zur aktuellen Zeile</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
