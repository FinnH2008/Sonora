import type {
  Album,
  CollectionDetailItem,
  InternetRadioStation,
  Track,
} from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  collectPlayableTracks,
  fanAngle,
  openIdeas,
} from '../features/collections/collection-helpers.js';
import {
  folderAncestors,
  folderDepth,
} from '../features/folders/folder-path.js';
import {
  buildSpeakerStreamUrl,
  detuning,
  sortForDial,
  stationInitials,
  stationTint,
} from '../features/radio/radio-helpers.js';
import { sortByIds } from '../studio/EditableList.js';

describe('Sammlungen', () => {
  const track = (id: string, albumId: string) => ({ id, albumId }) as Track;
  const entry = (part: Partial<CollectionDetailItem>) =>
    part as CollectionDetailItem;

  it('sammelt Titel in der Reihenfolge der Einträge ohne Dopplungen', () => {
    const catalog = [track('1', 'a'), track('2', 'b'), track('3', 'b')];
    const items = [
      entry({ track: catalog[2] }),
      entry({ album: { id: 'b' } as Album }),
    ];
    expect(collectPlayableTracks(items, catalog).map((t) => t.id)).toEqual([
      '3',
      '2',
    ]);
  });

  it('fächert symmetrisch auf und sortiert nach IDs', () => {
    expect(fanAngle(0, 1, 40)).toBe(0);
    expect(fanAngle(0, 5, 40)).toBe(-20);
    expect(fanAngle(4, 5, 40)).toBe(20);
    expect(sortByIds(['a', 'b', 'c'], ['c', 'x', 'a'], (id) => id)).toEqual([
      'c',
      'a',
    ]);
  });
});

describe('Ordner', () => {
  it('kennt alle Ebenen über dem aktuellen Ordner', () => {
    expect(folderAncestors('', 'Musik')).toEqual([]);
    expect(folderAncestors('Ostwind/Salzwasser', 'Musik')).toEqual([
      { name: 'Musik', path: '' },
      { name: 'Ostwind', path: 'Ostwind' },
    ]);
    expect(folderDepth('Ostwind/Salzwasser')).toBe(2);
  });
});

describe('Senderskala', () => {
  const station = (name: string, isFavorite = false) =>
    ({ id: name, name, isFavorite }) as InternetRadioStation;

  it('rauscht zwischen den Sendern und ist auf dem Sender klar', () => {
    expect(detuning(2, 4)).toBe(0);
    expect(detuning(1.5, 4)).toBe(1);
    expect(detuning(-0.25, 4)).toBe(0.5);
    expect(detuning(0, 0)).toBe(1);
  });

  it('stellt Favoriten nach vorn', () => {
    expect(
      sortForDial([station('B'), station('A'), station('Z', true)]).map(
        (item) => item.name,
      ),
    ).toEqual(['Z', 'A', 'B']);
  });

  it('gibt jedem Sender Farbe, Kürzel und Adresse', () => {
    expect(stationTint('FIP')).toBe(stationTint('FIP'));
    expect(stationInitials('Radio Paradise')).toBe('RP');
    expect(stationInitials('FIP')).toBe('FI');
    expect(stationInitials('…')).toBe('R');
    expect(
      buildSpeakerStreamUrl({ id: 'a b', codec: 'unknown' }, 'http://nas'),
    ).toBe('http://nas/dlna/radio/a%20b.mp3');
  });
});

describe('Vorschläge für Sammlungen', () => {
  it('lässt weg, was es schon gibt', () => {
    const all = openIdeas(new Set());
    const rest = openIdeas(new Set(['Neu entdeckt']));
    expect(rest).toHaveLength(all.length - 1);
    expect(rest.map(({ name }) => name)).not.toContain('Neu entdeckt');
  });
});
