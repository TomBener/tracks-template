import { describe, expect, it } from 'vitest';
import type { Coordinate } from '@/utils/utils';
import { heightAt, routeWalker, streamsProfile } from './terrain';

// along the equator a degree of longitude is the same length everywhere
const METRES_PER_DEGREE = 111195;

describe('routeWalker', () => {
  // 0.01° east, then 0.01° more: two legs of the same length
  const route: Coordinate[] = [
    [0, 0],
    [0.01, 0],
    [0.02, 0],
  ];
  const walker = routeWalker(route);

  it('measures the route', () => {
    expect(walker.length).toBeCloseTo(0.02 * METRES_PER_DEGREE, -1);
  });

  it('finds the point a fraction of the way along', () => {
    expect(walker.at(0)).toEqual([0, 0]);
    expect(walker.at(1)).toEqual([0.02, 0]);
    expect(walker.at(0.25)[0]).toBeCloseTo(0.005, 9);
    expect(walker.at(0.75)[0]).toBeCloseTo(0.015, 9);
  });

  it('stays on the route past either end', () => {
    expect(walker.at(-0.5)).toEqual([0, 0]);
    expect(walker.at(1.5)).toEqual([0.02, 0]);
  });
});

describe('streamsProfile', () => {
  const route: Coordinate[] = [
    [0, 0],
    [0.01, 0],
  ];

  it('is null without altitude or distance', () => {
    expect(streamsProfile(route, { time: [0, 1] })).toBeNull();
    expect(
      streamsProfile(route, { time: [0, 1], altitude: [1, 2] })
    ).toBeNull();
    expect(
      streamsProfile(route, {
        time: [0, 1],
        distance: [0, 100],
        altitude: [null, null],
      })
    ).toBeNull();
  });

  it('spaces the watch heights evenly from the first sample', () => {
    // the recording starts 200 m in (a privacy zone), climbs 100 m over
    // the next kilometre, with one sample missing its height
    const profile = streamsProfile(route, {
      time: [0, 100, 200, 300],
      distance: [200, 500, 800, 1200],
      altitude: [10, 40, null, 110],
    });
    expect(profile).not.toBeNull();
    if (!profile) return;
    const last = profile.distance.length - 1;
    expect(profile.distance[0]).toBe(0);
    expect(profile.distance[last]).toBe(1000);
    expect(profile.elevation[0]).toBe(10);
    expect(profile.elevation[last]).toBe(110);
    // halfway along: 700 m in, between 500 m (40) and 1200 m (110)
    const half = Math.round(last / 2);
    expect(profile.elevation[half]).toBeCloseTo(
      40 + (70 * (profile.distance[half] + 200 - 500)) / 700,
      6
    );
    expect(profile.max).toBe(110);
    expect(profile.min).toBe(10);
    expect(profile.summit).toBe(last);
    // the points follow the route, start to end
    expect(profile.points[0]).toEqual([0, 0]);
    expect(profile.points[last]).toEqual([0.01, 0]);
  });
});

describe('heightAt', () => {
  // a Terrain-RGB tile, 512 pixels a side, blank but for two pixels
  const tile = new Uint8ClampedArray(512 * 512 * 4);
  const paint = (px: number, py: number, [r, g, b]: number[]) => {
    tile.set([r, g, b, 255], (py * 512 + px) * 4);
  };
  // (1 × 65536 + 134 × 256 + 160) × 0.1 − 10000 = 0 m
  paint(0, 0, [1, 134, 160]);
  // 8848.6 m: 188486 tenths of a metre over −10000 m
  paint(256, 128, [2, 224, 70]);

  it('decodes the height from red, green and blue', () => {
    expect(heightAt(tile, 7, 3)).toBeCloseTo(0, 5);
    expect(heightAt(tile, 7.5, 3.25)).toBeCloseTo(8848.6, 5);
  });

  it('reads the pixel the fraction falls in, the last at the far edge', () => {
    expect(heightAt(tile, 7.5009, 3.2509)).toBeCloseTo(8848.6, 5);
    expect(heightAt(tile, 7.9999999, 3.9999999)).toBeCloseTo(-10000, 5);
  });
});
