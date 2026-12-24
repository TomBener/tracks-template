import { describe, expect, it } from 'vitest';
import {
  arc,
  distanceKm,
  greatCircle,
  turns,
  underPole,
  type LatLon,
} from './geo';

const BOSTON: LatLon = [42.35883, -71.05783];
const BEIJING: LatLon = [39.90278, 116.40114];

describe('distanceKm', () => {
  it('matches known great-circle distances', () => {
    expect(distanceKm(BOSTON, BEIJING)).toBeGreaterThan(10_750);
    expect(distanceKm(BOSTON, BEIJING)).toBeLessThan(10_900);
    expect(distanceKm([30.57, 104.06], [30.57, 104.06])).toBe(0);
  });
});

describe('greatCircle', () => {
  it('starts and ends exactly at the two places', () => {
    const path = greatCircle([30.57, 104.06], [51.51, -0.13]);
    expect(path[0]).toEqual([30.57, 104.06]);
    expect(path[path.length - 1]).toEqual([51.51, -0.13]);
  });
  it('keeps going past the 180° meridian instead of jumping across the map', () => {
    const path = greatCircle(BOSTON, BEIJING);
    expect(path[0]).toEqual(BOSTON);
    // west from Boston over the Arctic: Beijing one world to the left
    expect(path[path.length - 1]).toEqual([BEIJING[0], BEIJING[1] - 360]);
    for (let i = 1; i < path.length; i++)
      // near the pole each step turns fast, but never a jump of ~360°
      expect(Math.abs(path[i][1] - path[i - 1][1])).toBeLessThan(90);
    expect(Math.max(...path.map((p) => p[0]))).toBeGreaterThan(80);
  });
  it('gives the same line the other way round, one world over', () => {
    const back = greatCircle(BEIJING, BOSTON);
    expect(back[back.length - 1]).toEqual([BOSTON[0], BOSTON[1] + 360]);
  });
});

describe('turns', () => {
  it('finds the copy of a longitude nearest another', () => {
    expect(turns(116, -71)).toBe(-360);
    expect(turns(-71, 116)).toBe(360);
    expect(turns(10, 20)).toBe(0);
    expect(turns(10, 720)).toBe(720);
  });
});

describe('underPole', () => {
  it('eases a flight near the pole below the edge of the flat map', () => {
    const path = greatCircle(BOSTON, BEIJING);
    const top = Math.max(...path.map(([lat]) => lat));
    expect(top).toBeGreaterThan(85.05);
    const eased = underPole(path);
    expect(Math.max(...eased.map(([lat]) => lat))).toBeCloseTo(84.9, 6);
    // below 70° nothing moves, and the ends stay where they are
    for (const [i, [lat, lon]] of path.entries()) {
      expect(eased[i][1]).toBe(lon);
      if (lat <= 70) expect(eased[i][0]).toBe(lat);
    }
    // still one way up and one way down
    const lats = eased.map(([lat]) => lat);
    const peak = lats.indexOf(Math.max(...lats));
    for (let i = 1; i <= peak; i++)
      expect(lats[i]).toBeGreaterThan(lats[i - 1]);
    for (let i = peak + 1; i < lats.length; i++)
      expect(lats[i]).toBeLessThan(lats[i - 1]);
  });

  it('leaves other lines alone', () => {
    const path = greatCircle([30.25, 120.2], [48.86, 2.35]);
    expect(underPole(path)).toBe(path);
  });
});

describe('arc', () => {
  // the angle between two points, as a share of the globe's radius
  const angle = (a: LatLon, b: LatLon) => distanceKm(a, b) / 6371;

  it('runs from one place to the other', () => {
    const path = arc([30.25, 120.2], [30.57, 104.06], 0.12, 40);
    expect(path).toHaveLength(41);
    expect(path[0]).toEqual([30.25, 120.2]);
    expect(path[40]).toEqual([30.57, 104.06]);
  });

  it('bows to the left of the way, by the share asked of the distance', () => {
    // east along the equator: left is north
    const east = arc([0, 0], [0, 40], 0.2, 64);
    const [lat, lon] = east[32];
    expect(lon).toBeCloseTo(20, 6);
    expect(lat).toBeGreaterThan(0);
    expect(angle([0, 20], [lat, lon])).toBeCloseTo(
      0.2 * angle([0, 0], [0, 40]),
      6
    );
    // and the way back bows south
    expect(arc([0, 40], [0, 0], 0.2, 64)[32][0]).toBeCloseTo(-lat, 6);
  });

  it('stays in one piece over the 180° meridian', () => {
    const path = arc([-17, 178], [-18, -178], 0.12, 32);
    for (let i = 1; i < path.length; i++)
      expect(Math.abs(path[i][1] - path[i - 1][1])).toBeLessThan(1);
    expect(path[32][1]).toBeCloseTo(182, 6);
  });

  it('is the great circle with no bulge', () => {
    const a = arc(BOSTON, BEIJING, 0, 16);
    const g = greatCircle(BOSTON, BEIJING, 16);
    for (const [i, [lat, lon]] of g.entries()) {
      expect(a[i][0]).toBeCloseTo(lat, 6);
      expect(a[i][1]).toBeCloseTo(lon, 6);
    }
  });
});
