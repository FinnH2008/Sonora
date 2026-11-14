import type { Track } from '@sonora/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { sonoraApi } from '../../client.js';
import { ChevronRightIcon } from '../../components/StudioIcons.js';
import { TrackActionSheet } from '../../components/TrackActionSheet.js';
import {
  Cover,
  EmptyState,
  ErrorState,
  Input,
  List,
  Skeleton,
  TrackRow,
  useToast,
} from '../../design-system/components.js';
import { resolveArtworkTintFromString } from '../../design-system/theme.js';
import { usePlayer } from '../../player/PlayerContext.js';
import type { CatalogSharedProps } from './catalogTypes.js';
import { useCatalogLookup } from './useCatalogLookup.js';

export function SearchCatalogView(
  props: CatalogSharedProps & {
    externalQuery?: string | undefined;
    onExternalQueryChange?: ((next: string) => void) | undefined;
  },
) {
  const player = usePlayer();
  const { pushToast } = useToast();
  const { metaByTrackId } = useCatalogLookup(props.libraryId);
  const [localQuery, setLocalQuery] = useState('');
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const query = props.externalQuery ?? localQuery;
  const setQuery = (next: string) => {
    setLocalQuery(next);
    props.onExternalQueryChange?.(next);
  };

  const trimmed = query.trim();
  const searchQuery = useQuery({
    queryKey: ['catalog', 'search', props.libraryId ?? 'all', trimmed],
    queryFn: () => sonoraApi.search(trimmed, 30, props.libraryId),
    enabled: trimmed.length > 0,
  });

  const results = searchQuery.data;

  return (
    <div className="space-y-6">
      <div className="sn-surface p-5">
        <Input
          label="Mediathek durchsuchen"
          type="search"
          placeholder="Alben, Künstler, Titel suchen"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          helperText="Volltextsuche über Alben, Künstler und Titel."
        />
      </div>

      {trimmed.length === 0 ? (
        <EmptyState
          title="Mediathek durchsuchen"
          description="Gib oben einen Suchbegriff ein (z. B. Künstler, Album oder Titel), um deine Mediathek in Echtzeit zu durchsuchen."
        />
      ) : searchQuery.isError ? (
        <ErrorState
          title="Suche fehlgeschlagen"
          message={
            searchQuery.error instanceof Error
              ? searchQuery.error.message
              : undefined
          }
          onRetry={() => {
            void searchQuery.refetch();
          }}
        />
      ) : searchQuery.isLoading ? (
        <Skeleton variant="row" count={5} />
      ) : results ? (
        results.tracks.length === 0 &&
        results.albums.length === 0 &&
        results.artists.length === 0 ? (
          <EmptyState
            title={`Keine Treffer für „${trimmed}“`}
            description="Versuche einen anderen Suchbegriff oder wähle „Alle Mediatheken“."
            action={{
              label: 'Suche leeren',
              onClick: () => {
                setQuery('');
              },
            }}
          />
        ) : (
          <div className="space-y-6">
            <section className="space-y-3">
              <h2 className="sn-headline">
                Gefundene Titel ({String(results.tracks.length)})
              </h2>
              {results.tracks.length === 0 ? (
                <p className="sn-text-muted text-xs">Keine passenden Titel.</p>
              ) : (
                <List ariaLabel="Gefundene Titel">
                  {results.tracks.map((track, idx) => (
                    <TrackRow
                      key={track.id}
                      index={idx + 1}
                      title={track.title}
                      artist={
                        metaByTrackId[track.id]?.artistCredit ??
                        'Sonora Künstler'
                      }
                      album={metaByTrackId[track.id]?.albumTitle}
                      coverSrc={
                        track.coverArtPath
                          ? sonoraApi.getCoverUrl(track.id, '128')
                          : null
                      }
                      durationSeconds={Math.max(
                        1,
                        Math.round(track.durationMs / 1000),
                      )}
                      codec={track.codec}
                      sampleRateHz={track.sampleRateHz}
                      bitsPerSample={track.bitsPerSample}
                      showInlineQualityBadge={false}
                      showFormatChip={false}
                      isPlaying={player.currentItem?.track.id === track.id}
                      isFavorite={props.favoriteTrackIds.has(track.id)}
                      onPlay={() => {
                        player.playTrackList(
                          results.tracks,
                          idx,
                          metaByTrackId,
                        );
                      }}
                      onToggleFavorite={() => {
                        props.onToggleFavorite('track', track.id);
                      }}
                      onAddToQueue={() => {
                        player.enqueue(track, metaByTrackId[track.id]);
                        pushToast(
                          `„${track.title}“ in die Warteschlange`,
                          'info',
                        );
                      }}
                      onOpenMenu={() => {
                        setActionTrack(track);
                      }}
                    />
                  ))}
                </List>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="sn-headline">
                Gefundene Alben ({String(results.albums.length)})
              </h2>
              {results.albums.length === 0 ? (
                <p className="sn-text-muted text-xs">Keine passenden Alben.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {results.albums.map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => {
                        props.onSelectAlbum(al.id);
                      }}
                      className="sn-surface-interactive flex items-center justify-between gap-3 p-3.5 text-left hover:border-brand/40 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Cover
                          title={al.title}
                          src={
                            al.coverArtPath
                              ? sonoraApi.getCoverUrl(al.id, '128')
                              : null
                          }
                          tint={resolveArtworkTintFromString(al.title)}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="sn-text-primary truncate text-sm font-semibold">
                            {al.title}
                          </p>
                          <p className="sn-text-muted text-xs">
                            {al.releaseYear
                              ? `Album · ${String(al.releaseYear)}`
                              : 'Album'}
                          </p>
                        </div>
                      </div>
                      <ChevronRightIcon className="w-4 h-4 shrink-0 sn-text-muted" />
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="sn-headline">
                Gefundene Künstler ({String(results.artists.length)})
              </h2>
              {results.artists.length === 0 ? (
                <p className="sn-text-muted text-xs">
                  Keine passenden Künstler.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {results.artists.map((ar) => (
                    <button
                      key={ar.id}
                      type="button"
                      onClick={() => {
                        props.onSelectArtist(ar.id);
                      }}
                      className="sn-surface-interactive flex items-center justify-between gap-3 p-3.5 text-left hover:border-brand/40 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Cover
                          title={ar.name}
                          subtitle="Künstler"
                          tint={resolveArtworkTintFromString(ar.name)}
                          size="sm"
                          className="rounded-full"
                        />
                        <div className="min-w-0">
                          <p className="sn-text-primary truncate text-sm font-semibold">
                            {ar.name}
                          </p>
                          <p className="sn-text-muted text-xs">Künstler</p>
                        </div>
                      </div>
                      <ChevronRightIcon className="w-4 h-4 shrink-0 sn-text-muted" />
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )
      ) : null}

      <TrackActionSheet
        track={actionTrack}
        artistCredit={
          actionTrack ? metaByTrackId[actionTrack.id]?.artistCredit : undefined
        }
        albumTitle={
          actionTrack ? metaByTrackId[actionTrack.id]?.albumTitle : undefined
        }
        playlists={props.playlists}
        isFavorite={
          actionTrack ? props.favoriteTrackIds.has(actionTrack.id) : false
        }
        metaByTrackId={metaByTrackId}
        onClose={() => {
          setActionTrack(null);
        }}
        onToggleFavorite={(trackId) => {
          props.onToggleFavorite('track', trackId);
        }}
        onAddTrackToPlaylist={props.onAddTrackToPlaylist}
        onSelectAlbum={props.onSelectAlbum}
        onSelectArtist={props.onSelectArtist}
      />
    </div>
  );
}
