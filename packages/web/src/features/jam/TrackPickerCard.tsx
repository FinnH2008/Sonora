import type { Track } from '@sonora/core';
import { useMemo, useState } from 'react';
import { sonoraApi } from '../../client.js';
import { CloseIcon, SearchIcon } from '../../components/StudioIcons.js';
import { Button, Cover, Input } from '../../design-system/components.js';
import {
  formatDurationSeconds,
  resolveArtworkTintFromString,
} from '../../design-system/theme.js';

export interface TrackPickerNoteConfig {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}

export interface TrackPickerCardProps {
  title: string;
  description?: string | undefined;
  tracks: Track[];
  metaByTrackId: Record<
    string,
    { artistCredit?: string | undefined; albumTitle?: string | undefined }
  >;
  primaryActionLabel: string;
  onPrimaryAction: (trackId: string) => Promise<void> | void;
  secondaryActionLabel?: string | undefined;
  onSecondaryAction?: ((trackId: string) => Promise<void> | void) | undefined;
  noteInput?: TrackPickerNoteConfig | undefined;
  disabled?: boolean | undefined;
  busyTrackId?: string | null | undefined;
  emptyMessage?: string | undefined;
  searchAriaLabel?: string | undefined;
}

const DEFAULT_VISIBLE_LIMIT = 10;

export function TrackPickerCard({
  title,
  description,
  tracks,
  metaByTrackId,
  primaryActionLabel,
  onPrimaryAction,
  secondaryActionLabel,
  onSecondaryAction,
  noteInput,
  disabled = false,
  busyTrackId = null,
  emptyMessage = 'Keine passenden Titel in der Mediathek.',
  searchAriaLabel = 'Titel in der Mediathek suchen',
}: TrackPickerCardProps) {
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(DEFAULT_VISIBLE_LIMIT);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((t) => {
      const meta = metaByTrackId[t.id];
      const artist = meta?.artistCredit?.toLowerCase() ?? '';
      const album = meta?.albumTitle?.toLowerCase() ?? '';
      return (
        t.title.toLowerCase().includes(q) ||
        artist.includes(q) ||
        album.includes(q)
      );
    });
  }, [tracks, metaByTrackId, query]);

  const shownTracks = filteredTracks.slice(0, visibleLimit);

  return (
    <div className="rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-interactive)] p-4 space-y-3">
      <div>
        <h4 className="text-sm font-bold">{title}</h4>
        {description ? (
          <p className="sn-text-secondary text-xs mt-0.5">{description}</p>
        ) : null}
      </div>

      <div className="relative">
        <SearchIcon className="w-4 h-4 sn-text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          aria-label={searchAriaLabel}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setVisibleLimit(DEFAULT_VISIBLE_LIMIT);
          }}
          placeholder="Titel, Künstler oder Album suchen…"
          className="sn-input w-full pl-9 pr-11 text-sm [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
        />
        {query ? (
          <button
            type="button"
            aria-label="Titelsuche leeren"
            onClick={() => {
              setQuery('');
              setVisibleLimit(DEFAULT_VISIBLE_LIMIT);
            }}
            className="sn-text-muted absolute right-0 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl hover:bg-[var(--sn-bg-elevated)] cursor-pointer"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {noteInput ? (
        <Input
          label={noteInput.label}
          placeholder={noteInput.placeholder}
          value={noteInput.value}
          onChange={(e) => {
            noteInput.onChange(e.target.value);
          }}
        />
      ) : null}

      {filteredTracks.length === 0 ? (
        <p className="sn-text-secondary py-4 text-center text-xs">
          {emptyMessage}
        </p>
      ) : (
        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {shownTracks.map((track) => {
            const meta = metaByTrackId[track.id];
            const isBusy = busyTrackId === track.id;
            return (
              <div
                key={track.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Cover
                    title={track.title}
                    src={
                      track.coverArtPath
                        ? sonoraApi.getCoverUrl(
                            track.albumId ?? track.id,
                            '128',
                          )
                        : null
                    }
                    tint={resolveArtworkTintFromString(track.title)}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-sm">
                      {track.title}
                    </p>
                    <p className="sn-text-secondary sn-tabular truncate text-[11px]">
                      {meta?.artistCredit ?? 'Sonora Künstler'} ·{' '}
                      {formatDurationSeconds(
                        Math.floor(track.durationMs / 1000),
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {secondaryActionLabel && onSecondaryAction ? (
                    <Button
                      variant="secondary"
                      disabled={disabled || isBusy}
                      onClick={() => {
                        void onSecondaryAction(track.id);
                      }}
                    >
                      {secondaryActionLabel}
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    disabled={disabled || isBusy}
                    onClick={() => {
                      void onPrimaryAction(track.id);
                    }}
                  >
                    {isBusy ? 'Bitte warten…' : primaryActionLabel}
                  </Button>
                </div>
              </div>
            );
          })}

          {filteredTracks.length > visibleLimit ? (
            <div className="pt-1 text-center">
              <Button
                variant="ghost"
                onClick={() => {
                  setVisibleLimit((prev) => prev + 20);
                }}
              >
                Weitere Titel anzeigen (
                {String(filteredTracks.length - visibleLimit)} übrig)
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
