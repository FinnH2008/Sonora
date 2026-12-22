import type { GalaxyStar } from '@sonora/core';
import { describe, expect, it } from 'vitest';
import {
  clampCamera,
  describeRoute,
  flightAt,
  frameCamera,
  HOME_CAMERA,
  MAX_ALTITUDE,
  MIN_ALTITUDE,
  neighboursOf,
  panCamera,
  pickStar,
  placeStars,
  projectPoint,
  routeAlongPath,
  samplePath,
  starColor,
  zoomCamera,
} from '../features/galaxy/galaxy-camera.js';
import {
  buildPointData,
  starDensity,
} from '../features/galaxy/galaxy-renderer.js';

const view = { width: 390, height: 760 };

function star(id: string, x: number, y: number): GalaxyStar {
  return {
    id,
    title: `Titel ${id}`,
    artist: null,
    hasCover: false,
    x,
    y,
    energy: (x + 1) / 2,
    valence: 0.5,
  };
}

const grid = placeStars(
  Array.from({ length: 121 }, (_, i) =>
    star(String(i), ((i % 11) - 5) / 6, (Math.floor(i / 11) - 5) / 6),
  ),
);

describe('Kamera der Galaxie', () => {
  it('hält beim Zoomen die Stelle unter dem Finger fest', () => {
    const anchor = { x: 90, y: 500 };
    const before = HOME_CAMERA;
    const after = zoomCamera(before, view, anchor, 2);
    const perPixel = (z: number) => z / (view.width * 0.54);
    const world = (camera: typeof before) => ({
      x: camera.x + (anchor.x - view.width / 2) * perPixel(camera.z),
      y: camera.y + (anchor.y - view.height / 2) * perPixel(camera.z),
    });
    expect(world(after).x).toBeCloseTo(world(before).x, 6);
    expect(world(after).y).toBeCloseTo(world(before).y, 6);
  });

  it('verliert die Galaxie nie aus dem Blick', () => {
    const lost = panCamera(HOME_CAMERA, view, 90_000, -90_000);
    expect(Math.hypot(lost.x, lost.y)).toBeLessThanOrEqual(1.1501);
    expect(clampCamera({ x: 0, y: 0, z: 9 }).z).toBe(MAX_ALTITUDE);
    expect(clampCamera({ x: 0, y: 0, z: 0 }).z).toBe(MIN_ALTITUDE);
  });

  it('steigt auf weiten Flügen auf und kommt genau an', () => {
    const from = { x: -0.9, y: 0, z: 0.1 };
    const to = { x: 0.9, y: 0.2, z: 0.2 };
    expect(flightAt(from, to, 0)).toEqual(from);
    expect(flightAt(from, to, 0.5).z).toBeGreaterThan(0.7);
    const end = flightAt(from, to, 1);
    expect(end.x).toBeCloseTo(to.x);
    expect(end.z).toBeCloseTo(to.z);
  });

  it('rückt ein Sternbild zwischen Kopfleiste und Karte', () => {
    const points = [
      { x: -0.8, y: -0.2, z: 0 },
      { x: 0.8, y: 0.3, z: 0 },
    ];
    const camera = frameCamera(points, view, {
      top: 120,
      bottom: 390,
      left: 0,
    });
    for (const point of points) {
      const seen = projectPoint(point, camera, view);
      expect(seen?.x).toBeGreaterThan(0);
      expect(seen?.x).toBeLessThan(view.width);
      expect(seen?.y).toBeGreaterThan(119);
      expect(seen?.y).toBeLessThan(view.height - 389);
    }
  });
});

describe('Sterne auswählen', () => {
  it('trifft den Stern unter dem Finger und sonst keinen', () => {
    const target = grid[60];
    const at = target ? projectPoint(target, HOME_CAMERA, view) : null;
    expect(at).not.toBeNull();
    if (!at) return;
    expect(pickStar(grid, HOME_CAMERA, view, at)).toBe(60);
    expect(pickStar(grid, HOME_CAMERA, view, { x: 2, y: 2 })).toBe(-1);
  });

  it('macht aus einer Linie eine Reihe ohne doppelte Titel', () => {
    const path = Array.from({ length: 40 }, (_, i) => ({
      x: 20 + i * 9,
      y: 330,
    }));
    const route = routeAlongPath(grid, HOME_CAMERA, view, path);
    expect(route.length).toBeGreaterThanOrEqual(5);
    expect(new Set(route).size).toBe(route.length);
    const placed = route.flatMap((index) => grid[index] ?? []);
    expect(describeRoute(placed)).toBe('Von ruhig zu wild');
    expect(describeRoute([...placed].reverse())).toBe('Von wild zu ruhig');
  });

  it('verteilt Punkte gleichmäßig, auch auf einer leeren Linie', () => {
    expect(samplePath([], 5)).toEqual([]);
    const points = samplePath(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 100, y: 0 },
      ],
      5,
    );
    expect(points.map((point) => Math.round(point.x))).toEqual([
      0, 25, 50, 75, 100,
    ]);
  });

  it('findet Nachbarn und beginnt beim Stern selbst', () => {
    const found = neighboursOf(grid, 60, 5);
    expect(found[0]).toBe(60);
    expect([...found].sort((a, b) => a - b)).toEqual([49, 59, 60, 61, 71]);
    expect(neighboursOf(grid, 999, 5)).toEqual([]);
  });
});

describe('Aussehen der Sterne', () => {
  it('leuchtet ruhig blau und wild orange', () => {
    const [calmRed, , calmBlue] = starColor(0);
    const [wildRed, , wildBlue] = starColor(1);
    expect(calmBlue).toBeGreaterThan(calmRed);
    expect(wildRed).toBeGreaterThan(wildBlue);
  });

  it('liefert vollständige Punktdaten für jeden Titel', () => {
    const data = buildPointData(grid);
    expect(data.length % 9).toBe(0);
    expect(data.length / 9).toBeGreaterThanOrEqual(grid.length);
    expect(data.every((value) => Number.isFinite(value))).toBe(true);
    expect(starDensity(30_000)).toBeLessThan(starDensity(100));
  });
});
