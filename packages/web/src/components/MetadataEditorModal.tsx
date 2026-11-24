import type { Album, AlbumReleaseType, Artist, Track } from '@sonora/core';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { sonoraApi } from '../client.js';
import { Button, Input, Sheet, useToast } from '../design-system/components.js';
import { ShieldIcon } from './StudioIcons.js';

export type MetadataEditorTarget =
  | {
      kind: 'track';
      track: Track;
      artistName?: string | undefined;
      albumTitle?: string | undefined;
      releaseYear?: number | null | undefined;
      genres?: readonly string[] | undefined;
    }
  | {
      kind: 'album';
      album: Album;
    }
  | {
      kind: 'artist';
      artist: Artist;
    };

export interface MetadataEditorModalProps {
  open: boolean;
  target: MetadataEditorTarget | null;
  onClose: () => void;
  onSaved?: (() => void) | undefined;
}

const RELEASE_TYPE_OPTIONS: ReadonlyArray<{
  value: AlbumReleaseType;
  label: string;
}> = [
  { value: 'album', label: 'Album' },
  { value: 'ep', label: 'EP' },
  { value: 'single', label: 'Single' },
  { value: 'live', label: 'Live-Album' },
  { value: 'compilation', label: 'Compilation / Sampler' },
  { value: 'soundtrack', label: 'Soundtrack' },
];

export function MetadataEditorModal({
  open,
  target,
  onClose,
  onSaved,
}: MetadataEditorModalProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [isSaving, setIsSaving] = useState(false);
  const [lockedFields, setLockedFields] = useState<Set<string>>(
    () => new Set(),
  );

  // Track fields
  const [trackTitle, setTrackTitle] = useState('');
  const [trackArtistName, setTrackArtistName] = useState('');
  const [trackAlbumTitle, setTrackAlbumTitle] = useState('');
  const [trackNumberStr, setTrackNumberStr] = useState('');
  const [discNumberStr, setDiscNumberStr] = useState('1');
  const [trackYearStr, setTrackYearStr] = useState('');
  const [trackGenresStr, setTrackGenresStr] = useState('');

  // Album fields
  const [albumTitle, setAlbumTitle] = useState('');
  const [albumSortTitle, setAlbumSortTitle] = useState('');
  const [albumYearStr, setAlbumYearStr] = useState('');
  const [albumReleaseType, setAlbumReleaseType] =
    useState<AlbumReleaseType>('album');
  const [albumIsCompilation, setAlbumIsCompilation] = useState(false);

  // Artist fields
  const [artistName, setArtistName] = useState('');
  const [artistSortName, setArtistSortName] = useState('');
  const [artistBio, setArtistBio] = useState('');

  useEffect(() => {
    if (!target) return;
    if (target.kind === 'track') {
      const { track } = target;
      setTrackTitle(track.title);
      setTrackArtistName(target.artistName ?? '');
      setTrackAlbumTitle(target.albumTitle ?? '');
      setTrackNumberStr(
        track.trackNumber !== null && track.trackNumber !== undefined
          ? String(track.trackNumber)
          : '',
      );
      setDiscNumberStr(String(track.discNumber || 1));
      setTrackYearStr(
        target.releaseYear !== null && target.releaseYear !== undefined
          ? String(target.releaseYear)
          : '',
      );
      setTrackGenresStr((target.genres ?? []).join(', '));
      setLockedFields(new Set(track.metadataLockedFields ?? []));
    } else if (target.kind === 'album') {
      const { album } = target;
      setAlbumTitle(album.title);
      setAlbumSortTitle(album.sortTitle ?? '');
      setAlbumYearStr(
        album.releaseYear !== null && album.releaseYear !== undefined
          ? String(album.releaseYear)
          : '',
      );
      setAlbumReleaseType(
        album.releaseType ?? (album.isCompilation ? 'compilation' : 'album'),
      );
      setAlbumIsCompilation(album.isCompilation);
      setLockedFields(new Set(album.metadataLockedFields ?? []));
    } else {
      const { artist } = target;
      setArtistName(artist.name);
      setArtistSortName(artist.sortName ?? '');
      setArtistBio(artist.bio ?? '');
      setLockedFields(new Set(artist.metadataLockedFields ?? []));
    }
  }, [target]);

  if (!open || !target) return null;

  const toggleFieldLock = (field: string) => {
    setLockedFields((prev) => {
      const next = new Set(prev);
      if (next.has(field)) {
        next.delete(field);
      } else {
        next.add(field);
      }
      return next;
    });
  };

  const renderLockButton = (field: string, label: string) => {
    const isLocked = lockedFields.has(field);
    return (
      <button
        type="button"
        aria-pressed={isLocked}
        aria-label={`Feld ${label} gegen Überschreiben beim Scan ${isLocked ? 'entsperren' : 'sperren'}`}
        onClick={() => {
          toggleFieldLock(field);
        }}
        className={`shrink-0 min-h-9 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
          isLocked
            ? 'border-brand/50 bg-brand/15 text-brand'
            : 'border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] text-[var(--sn-text-muted)] hover:text-[var(--sn-text-primary)]'
        }`}
      >
        {isLocked ? 'Gesperrt' : 'Scan-offen'}
      </button>
    );
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!target) return;
    setIsSaving(true);
    try {
      const lockedList = Array.from(lockedFields);
      if (target.kind === 'track') {
        const cleanTitle = trackTitle.trim();
        if (!cleanTitle) {
          pushToast('Titel darf nicht leer sein', 'danger');
          setIsSaving(false);
          return;
        }
        const parsedTrackNo =
          trackNumberStr.trim().length > 0 ? Number(trackNumberStr) : null;
        const parsedDiscNo =
          discNumberStr.trim().length > 0 ? Number(discNumberStr) : 1;
        const parsedYear =
          trackYearStr.trim().length > 0 ? Number(trackYearStr) : null;
        const parsedGenres = trackGenresStr
          .split(',')
          .map((g) => g.trim())
          .filter((g) => g.length > 0);

        await sonoraApi.updateTrackMetadata(target.track.id, {
          title: cleanTitle,
          artistName: trackArtistName.trim() || undefined,
          albumTitle: trackAlbumTitle.trim() || undefined,
          trackNumber:
            parsedTrackNo !== null && Number.isFinite(parsedTrackNo)
              ? Math.max(1, Math.round(parsedTrackNo))
              : null,
          discNumber: Number.isFinite(parsedDiscNo)
            ? Math.max(1, Math.round(parsedDiscNo))
            : 1,
          releaseYear:
            parsedYear !== null &&
            Number.isFinite(parsedYear) &&
            parsedYear >= 1800 &&
            parsedYear <= 2100
              ? Math.round(parsedYear)
              : undefined,
          genres: parsedGenres.length > 0 ? parsedGenres : undefined,
          lockedFields: lockedList,
        });
        pushToast(`Metadaten für „${cleanTitle}“ gespeichert`, 'success');
      } else if (target.kind === 'album') {
        const cleanTitle = albumTitle.trim();
        if (!cleanTitle) {
          pushToast('Albumtitel darf nicht leer sein', 'danger');
          setIsSaving(false);
          return;
        }
        const parsedYear =
          albumYearStr.trim().length > 0 ? Number(albumYearStr) : null;

        await sonoraApi.updateAlbumMetadata(target.album.id, {
          title: cleanTitle,
          sortTitle: albumSortTitle.trim() || null,
          releaseYear:
            parsedYear !== null &&
            Number.isFinite(parsedYear) &&
            parsedYear >= 1800 &&
            parsedYear <= 2100
              ? Math.round(parsedYear)
              : null,
          releaseType: albumReleaseType,
          isCompilation:
            albumIsCompilation || albumReleaseType === 'compilation',
          lockedFields: lockedList,
        });
        pushToast(`Album-Metadaten für „${cleanTitle}“ gespeichert`, 'success');
      } else {
        const cleanName = artistName.trim();
        if (!cleanName) {
          pushToast('Künstlername darf nicht leer sein', 'danger');
          setIsSaving(false);
          return;
        }
        await sonoraApi.updateArtistMetadata(target.artist.id, {
          name: cleanName,
          sortName: artistSortName.trim() || null,
          bio: artistBio.trim() || null,
          lockedFields: lockedList,
        });
        pushToast(
          `Künstler-Metadaten für „${cleanName}“ gespeichert`,
          'success',
        );
      }

      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      onSaved?.();
      onClose();
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : 'Metadaten konnten nicht gespeichert werden',
        'danger',
      );
    } finally {
      setIsSaving(false);
    }
  }

  const modalTitle =
    target.kind === 'track'
      ? `Titel bearbeiten: ${target.track.title}`
      : target.kind === 'album'
        ? `Album bearbeiten: ${target.album.title}`
        : `Künstler bearbeiten: ${target.artist.name}`;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      eyebrow="Metadaten-Studio"
      title={modalTitle}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Read-Only Safe (:ro) Badge */}
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
          <ShieldIcon className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-[var(--sn-text-primary)]">
              Datenbank-Overlay (:ro-sicher)
            </p>
            <p className="text-[11px] text-[var(--sn-text-secondary)]">
              Änderungen werden in der Sonora-Datenbank gespeichert, ohne
              Audiodateien in <code className="font-mono">/music</code> zu
              verändern. Gesperrte Felder bleiben bei künftigen Scans erhalten.
            </p>
          </div>
        </div>

        {target.kind === 'track' ? (
          <div className="space-y-3.5">
            <Input
              label="Titel"
              value={trackTitle}
              onChange={(e) => {
                setTrackTitle(e.target.value);
                setLockedFields((prev) => new Set(prev).add('title'));
              }}
              rightSlot={renderLockButton('title', 'Titel')}
            />
            <Input
              label="Künstler"
              value={trackArtistName}
              placeholder="Hauptkünstler"
              onChange={(e) => {
                setTrackArtistName(e.target.value);
                setLockedFields((prev) => new Set(prev).add('artistName'));
              }}
              rightSlot={renderLockButton('artistName', 'Künstler')}
            />
            <Input
              label="Album"
              value={trackAlbumTitle}
              placeholder="Albumtitel"
              onChange={(e) => {
                setTrackAlbumTitle(e.target.value);
                setLockedFields((prev) => new Set(prev).add('albumTitle'));
              }}
              rightSlot={renderLockButton('albumTitle', 'Album')}
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="Titelnummer"
                type="number"
                min={1}
                max={9999}
                value={trackNumberStr}
                onChange={(e) => {
                  setTrackNumberStr(e.target.value);
                  setLockedFields((prev) => new Set(prev).add('trackNumber'));
                }}
                rightSlot={renderLockButton('trackNumber', 'Titelnummer')}
              />
              <Input
                label="CD / Disc"
                type="number"
                min={1}
                max={999}
                value={discNumberStr}
                onChange={(e) => {
                  setDiscNumberStr(e.target.value);
                  setLockedFields((prev) => new Set(prev).add('discNumber'));
                }}
                rightSlot={renderLockButton('discNumber', 'CD-Nummer')}
              />
              <Input
                label="Erscheinungsjahr"
                type="number"
                min={1800}
                max={2100}
                placeholder="z. B. 2026"
                value={trackYearStr}
                onChange={(e) => {
                  setTrackYearStr(e.target.value);
                  setLockedFields((prev) => new Set(prev).add('releaseYear'));
                }}
                rightSlot={renderLockButton('releaseYear', 'Jahr')}
              />
            </div>
            <Input
              label="Genres (kommagetrennt)"
              placeholder="z. B. Electronic, Ambient, Synthwave"
              value={trackGenresStr}
              onChange={(e) => {
                setTrackGenresStr(e.target.value);
                setLockedFields((prev) => new Set(prev).add('genres'));
              }}
              rightSlot={renderLockButton('genres', 'Genres')}
            />
          </div>
        ) : target.kind === 'album' ? (
          <div className="space-y-3.5">
            <Input
              label="Albumtitel"
              value={albumTitle}
              onChange={(e) => {
                setAlbumTitle(e.target.value);
                setLockedFields((prev) => new Set(prev).add('title'));
              }}
              rightSlot={renderLockButton('title', 'Albumtitel')}
            />
            <Input
              label="Sortiertitel (optional)"
              placeholder="Für alphabetische Sortierung"
              value={albumSortTitle}
              onChange={(e) => {
                setAlbumSortTitle(e.target.value);
                setLockedFields((prev) => new Set(prev).add('sortTitle'));
              }}
              rightSlot={renderLockButton('sortTitle', 'Sortiertitel')}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Erscheinungsjahr"
                type="number"
                min={1800}
                max={2100}
                placeholder="z. B. 2026"
                value={albumYearStr}
                onChange={(e) => {
                  setAlbumYearStr(e.target.value);
                  setLockedFields((prev) => new Set(prev).add('releaseYear'));
                }}
                rightSlot={renderLockButton('releaseYear', 'Erscheinungsjahr')}
              />
              <div className="flex flex-col gap-1.5">
                <label className="sn-text-secondary text-sm font-medium">
                  Veröffentlichungstyp
                </label>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Veröffentlichungstyp"
                    value={albumReleaseType}
                    onChange={(e) => {
                      setAlbumReleaseType(e.target.value as AlbumReleaseType);
                      setLockedFields((prev) =>
                        new Set(prev).add('releaseType'),
                      );
                    }}
                    className="sn-input flex-1"
                  >
                    {RELEASE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {renderLockButton('releaseType', 'Veröffentlichungstyp')}
                </div>
              </div>
            </div>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)] px-3.5 py-2.5 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-[var(--sn-text-primary)]">
                  Sampler / Compilation verschiedener Künstler
                </p>
                <p className="text-[11px] text-[var(--sn-text-muted)]">
                  Gruppiert Titel unter einem gemeinsamen Sampler-Album
                </p>
              </div>
              <input
                type="checkbox"
                checked={albumIsCompilation}
                onChange={(e) => {
                  setAlbumIsCompilation(e.target.checked);
                  setLockedFields((prev) => new Set(prev).add('isCompilation'));
                }}
                className="h-4 w-4 accent-[var(--sn-accent)]"
              />
            </label>
          </div>
        ) : (
          <div className="space-y-3.5">
            <Input
              label="Künstlername"
              value={artistName}
              onChange={(e) => {
                setArtistName(e.target.value);
                setLockedFields((prev) => new Set(prev).add('name'));
              }}
              rightSlot={renderLockButton('name', 'Künstlername')}
            />
            <Input
              label="Sortiername (optional)"
              placeholder="z. B. Nachname, Vorname"
              value={artistSortName}
              onChange={(e) => {
                setArtistSortName(e.target.value);
                setLockedFields((prev) => new Set(prev).add('sortName'));
              }}
              rightSlot={renderLockButton('sortName', 'Sortiername')}
            />
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="sn-artist-bio-input"
                  className="sn-text-secondary text-sm font-medium"
                >
                  Biografie &amp; Beschreibung
                </label>
                {renderLockButton('bio', 'Biografie')}
              </div>
              <textarea
                id="sn-artist-bio-input"
                rows={4}
                placeholder="Hintergrund, Stil und Diskografie-Notizen zum Künstler…"
                value={artistBio}
                onChange={(e) => {
                  setArtistBio(e.target.value);
                  setLockedFields((prev) => new Set(prev).add('bio'));
                }}
                className="sn-input min-h-24 py-2.5"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[var(--sn-border-subtle)]">
          <Button variant="secondary" disabled={isSaving} onClick={onClose}>
            Abbrechen
          </Button>
          <Button type="submit" variant="primary" disabled={isSaving}>
            {isSaving ? 'Speichere…' : 'Metadaten speichern'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
