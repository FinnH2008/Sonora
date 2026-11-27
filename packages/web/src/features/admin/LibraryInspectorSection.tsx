import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { sonoraApi } from '../../client.js';
import { RefreshIcon } from '../../components/StudioIcons.js';
import { Button, Skeleton, Tabs } from '../../design-system/components.js';

type InspectorCategory =
  'missing-covers' | 'fake-lossless' | 'duplicates' | 'unmatched';

function formatBytesMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LibraryInspectorSection() {
  const [category, setCategory] = useState<InspectorCategory>('missing-covers');
  const inspectorQuery = useQuery({
    queryKey: ['admin', 'inspector'],
    queryFn: () => sonoraApi.getLibraryInspector(50),
  });

  const data = inspectorQuery.data;

  return (
    <section className="sn-surface rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="sn-title-md">Bibliotheks-Inspektor &amp; Qualität</h2>
          <p className="text-xs sn-text-muted mt-0.5">
            Findet fehlende Album-Cover, Fake-Lossless-Verdachtsfälle, Duplikate
            und Titel ohne MusicBrainz-Zuordnung
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={inspectorQuery.isFetching}
          onClick={() => {
            void inspectorQuery.refetch();
          }}
        >
          <RefreshIcon
            className={`w-4 h-4 ${inspectorQuery.isFetching ? 'animate-spin' : ''}`}
          />
          <span>Neu prüfen</span>
        </Button>
      </div>

      {inspectorQuery.isLoading ? (
        <Skeleton className="h-28 w-full rounded-xl" />
      ) : inspectorQuery.isError || !data ? (
        <p className="text-xs text-red-400">
          Inspektor-Bericht konnte nicht geladen werden.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] p-3">
              <p className="text-[11px] sn-text-muted">Ohne Cover</p>
              <p className="text-lg font-bold sn-tabular text-[var(--sn-text-primary)]">
                {String(data.summary.missingCoverAlbums)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] p-3">
              <p className="text-[11px] sn-text-muted">Fake-Lossless</p>
              <p className="text-lg font-bold sn-tabular text-[var(--sn-text-primary)]">
                {String(data.summary.fakeLosslessTracks)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] p-3">
              <p className="text-[11px] sn-text-muted">Duplikat-Gruppen</p>
              <p className="text-lg font-bold sn-tabular text-[var(--sn-text-primary)]">
                {String(data.summary.duplicateGroups)}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] p-3">
              <p className="text-[11px] sn-text-muted">Ohne MBID</p>
              <p className="text-lg font-bold sn-tabular text-[var(--sn-text-primary)]">
                {String(data.summary.unmatchedTracks)}
              </p>
            </div>
          </div>

          <Tabs
            ariaLabel="Inspektor-Kategorie"
            activeId={category}
            onChange={(id) => setCategory(id as InspectorCategory)}
            items={[
              {
                id: 'missing-covers',
                label: `Ohne Cover (${String(data.summary.missingCoverAlbums)})`,
              },
              {
                id: 'fake-lossless',
                label: `Fake-Lossless (${String(data.summary.fakeLosslessTracks)})`,
              },
              {
                id: 'duplicates',
                label: `Duplikate (${String(data.summary.duplicateGroups)})`,
              },
              {
                id: 'unmatched',
                label: `Ohne MBID (${String(data.summary.unmatchedTracks)})`,
              },
            ]}
          />

          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
            {category === 'missing-covers' &&
              (data.missingCoverAlbums.length === 0 ? (
                <p className="text-xs sn-text-muted py-3">
                  Alle Alben besitzen bereits ein Cover.
                </p>
              ) : (
                data.missingCoverAlbums.map((alb) => (
                  <div
                    key={alb.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold truncate text-[var(--sn-text-primary)]">
                      {alb.title}
                    </span>
                    <span className="sn-text-muted shrink-0">
                      {[
                        alb.releaseYear ? String(alb.releaseYear) : null,
                        `${String(alb.trackCount)} Titel`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                ))
              ))}

            {category === 'fake-lossless' &&
              (data.fakeLosslessTracks.length === 0 ? (
                <p className="text-xs sn-text-muted py-3">
                  Keine hochskalierten Fake-Lossless-Dateien erkannt.
                </p>
              ) : (
                data.fakeLosslessTracks.map((trk) => (
                  <div
                    key={trk.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold truncate text-[var(--sn-text-primary)]">
                      {trk.title}
                    </span>
                    <span className="text-amber-400 shrink-0 sn-tabular">
                      {trk.codec.toUpperCase()}
                      {trk.cutoffHz
                        ? ` · Cutoff ${(trk.cutoffHz / 1000).toFixed(1)} kHz`
                        : ''}
                    </span>
                  </div>
                ))
              ))}

            {category === 'duplicates' &&
              (data.duplicateGroups.length === 0 ? (
                <p className="text-xs sn-text-muted py-3">
                  Keine potenziellen Duplikate gefunden.
                </p>
              ) : (
                data.duplicateGroups.map((grp) => (
                  <div
                    key={grp.key}
                    className="rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] p-2.5 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--sn-text-primary)]">
                        {grp.title}
                      </span>
                      <span className="sn-text-muted">
                        {String(grp.count)} Dateien
                      </span>
                    </div>
                    {grp.tracks.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 text-[11px] sn-text-muted"
                      >
                        <span className="truncate">{t.filePath}</span>
                        <span className="shrink-0 sn-tabular">
                          {t.codec.toUpperCase()} ·{' '}
                          {formatBytesMb(t.fileSizeBytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                ))
              ))}

            {category === 'unmatched' &&
              (data.unmatchedTracks.length === 0 ? (
                <p className="text-xs sn-text-muted py-3">
                  Alle Titel sind mit MusicBrainz verknüpft.
                </p>
              ) : (
                data.unmatchedTracks.map((trk) => (
                  <div
                    key={trk.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-canvas)] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold truncate text-[var(--sn-text-primary)]">
                      {trk.title}
                    </span>
                    <span className="text-[11px] sn-text-muted truncate max-w-[55%]">
                      {trk.filePath}
                    </span>
                  </div>
                ))
              ))}
          </div>
        </>
      )}
    </section>
  );
}
