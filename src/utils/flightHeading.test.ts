import { describe, expect, it } from 'vitest';
import type { Coordinate } from '@/utils/utils';
import { routeHeading, swingToward } from './flightHeading';
import { routeWalker } from './terrain';

// on the equator, 0.001° is about 111 m either way
const M = 0.001 / 111.32;

// the short way from one bearing to another, in degrees
const between = (a: number, b: number) =>
  Math.abs(((((b - a) % 360) + 540) % 360) - 180);

describe('routeHeading', () => {
  it('goes the way of a straight route, steadily', () => {
    const walker = routeWalker([
      [0, 0],
      [3000 * M, 0],
    ]);
    const way = routeHeading(walker, 1000, 100, 700);
    expect(way?.bearing).toBeCloseTo(90, 5);
    expect(way?.steady).toBeCloseTo(1, 5);
  });

  // north in legs of 50 m, each 45° off it to the east and then the west
  const zigzag: Coordinate[] = [[0, 0]];
  for (let i = 1; i <= 80; i++) {
    const [lng, lat] = zigzag[i - 1];
    const side = i % 2 ? 1 : -1;
    zigzag.push([lng + side * 35.36 * M, lat + 35.36 * M]);
  }
  const winding = routeWalker(zigzag);

  it('looks past a zigzag to the way it goes', () => {
    for (const d of [500, 525, 1000, 1040, 2000]) {
      const way = routeHeading(winding, d, 100, 700);
      expect(between(way!.bearing, 0)).toBeLessThan(8);
    }
  });

  it('turns with each leg of a zigzag over a few metres', () => {
    // the bearing a chord of a few metres would give
    const way = routeHeading(winding, 525, 5, 5);
    expect(between(way!.bearing, 0)).toBeGreaterThan(40);
  });

  it('is less steady where the route doubles back', () => {
    const walker = routeWalker([
      [0, 0],
      [1000 * M, 0],
      [0, 0],
    ]);
    expect(routeHeading(walker, 200, 100, 700)!.steady).toBeGreaterThan(0.99);
    expect(routeHeading(walker, 700, 100, 700)!.steady).toBeLessThan(0.5);
  });

  it('has nothing to tell on a route of a metre or two', () => {
    const walker = routeWalker([
      [0, 0],
      [2 * M, 0],
    ]);
    expect(routeHeading(walker, 1, 1, 1)).toBeNull();
  });
});

describe('swingToward', () => {
  const swing = { rate: 1.2, pull: 1, most: 30 };
  const run = (from: number, to: number, seconds: number, options = swing) => {
    let state: [number, number] = [from, 0];
    const path = [];
    for (let i = 0; i < seconds * 60; i++) {
      state = swingToward(state[0], state[1], to, 1 / 60, options);
      path.push(state);
    }
    return path;
  };

  it('eases into a turn, comes to rest at the heading and not past it', () => {
    const path = run(0, 90, 8);
    expect(path[0][1]).toBeLessThan(3);
    expect(Math.max(...path.map(([angle]) => angle))).toBeLessThanOrEqual(90);
    expect(path[path.length - 1][0]).toBeCloseTo(90, 0);
  });

  it('turns no faster than it may', () => {
    const path = run(0, 179, 8);
    expect(Math.max(...path.map(([, turning]) => turning))).toBe(30);
  });

  it('turns the short way round', () => {
    const path = run(170, -170, 8);
    expect(path[0][1]).toBeGreaterThan(0);
    expect(between(path[path.length - 1][0], -170)).toBeLessThan(1);
  });

  it('holds the heading with nothing pulling it', () => {
    const path = run(10, 90, 2, { ...swing, pull: 0 });
    expect(path[path.length - 1][0]).toBe(10);
  });
});
