import { readFileSync } from 'node:fs';
import polyline from '@mapbox/polyline';
import { describe, expect, it } from 'vitest';
import countries from '@/static/boundaries/countries.json';
import tiles from '@/static/boundaries/tiles.json';
import zone from '@/static/boundaries/zone.json';
import {
  litOf,
  locator,
  stateLocator,
  type States,
  type Units,
} from './boundaries';
import {
  type Activity,
  locationForActivity,
  standardizeCountryName,
} from './utils';

// a square from (x0, y0) to (x1, y1), as units.json writes a ring
const ring = (x0: number, y0: number, x1: number, y1: number) =>
  polyline.encode(
    [
      [y0, x0],
      [y0, x1],
      [y1, x1],
      [y1, x0],
      [y0, x0],
    ],
    5
  );

// a province of two cities: A with a hole, and in the hole B, an enclave;
// and C, a piece of 兵团 land of B's, lit with A round it
const UNITS: Units = {
  date: '2026-01-01',
  provinces: { 1: ['甲省', 'CN-AA'] },
  cities: { 10: ['A 市', '1'], 20: ['B 市', '1'] },
  shapes: [
    ['10', null, null, [[ring(0, 0, 10, 10), ring(4, 4, 6, 6)]]],
    ['20', null, null, [[ring(4, 4, 6, 6)]]],
    ['20', '20.1', '10', [[ring(20, 0, 21, 1)]]],
  ],
};

describe('locator', () => {
  const locate = locator(UNITS);
  it('finds the city a point is in, and not the one round it', () => {
    expect(locate([2, 2])?.city).toBe('10');
    expect(locate([5, 5])?.city).toBe('20');
    expect(locate([2, 2])).toEqual({
      province: '1',
      provinceName: '甲省',
      city: '10',
      cityName: 'A 市',
    });
  });
  it('finds a piece of 兵团 land as itself', () => {
    expect(locate([20.5, 0.5])).toMatchObject({ city: '20', piece: '20.1' });
  });
  it('takes a point just off the shapes into the nearest only when asked', () => {
    const near = locator(UNITS, { near: true });
    expect(locate([10.1, 10.1])).toBeUndefined();
    expect(near([10.1, 10.1])?.city).toBe('10');
    expect(near([11, 11])).toBeUndefined();
  });
});

// two states side by side, and the first with an island
const STATES: States = {
  overture: '2026-01-01.0',
  names: { 'US-AA': '甲州', 'US-BB': '乙州' },
  shapes: [
    ['US-AA', [[ring(0, 0, 10, 10)], [ring(0, 20, 1, 21)]]],
    ['US-BB', [[ring(10, 0, 20, 10)]]],
  ],
};

describe('stateLocator', () => {
  const locate = stateLocator(STATES);
  it('finds the state a point is in, on its island too', () => {
    expect(locate([2, 2])).toBe('US-AA');
    expect(locate([15, 5])).toBe('US-BB');
    expect(locate([0.5, 20.5])).toBe('US-AA');
    expect(locate([30, 30])).toBeUndefined();
  });
  it('takes a point just off the shapes into the nearest only when asked', () => {
    const near = stateLocator(STATES, { near: true });
    expect(locate([20.1, 10.1])).toBeUndefined();
    expect(near([20.1, 10.1])).toBe('US-BB');
    expect(near([21, 11])).toBeUndefined();
  });
});

describe('litOf', () => {
  it('lights a piece of 兵团 land without its city, and every province', () => {
    expect(
      litOf([
        { province: '1', city: '10' },
        { province: '1', city: '20', piece: '20.1' },
        undefined,
      ])
    ).toEqual({ provinces: ['1'], cities: ['10'], pieces: ['20.1'] });
  });
});

describe('src/static/boundaries', () => {
  // the ids the site lights by are the tiles' own: units.json and the
  // tiles come from one build (scripts/boundaries/publish.sh)
  it('names the tiles of the data units.json was made from', () => {
    const units = JSON.parse(
      readFileSync(
        new URL('../static/boundaries/units.json', import.meta.url),
        'utf8'
      )
    ) as Units;
    expect(tiles.version.startsWith(units.date)).toBe(true);
    expect(tiles.tiles).toContain(`/${tiles.version}/`);
    expect(Object.keys(units.provinces)).toHaveLength(34);
  });

  // the activity map lights the countries of the activities by their
  // Chinese names, from the tiles' countries: those the journeys reached
  // (scripts/boundaries/countries.mjs)
  it('lights every country an activity was in', () => {
    const activities = JSON.parse(
      readFileSync(
        new URL('../static/activities.json', import.meta.url),
        'utf8'
      )
    ) as Activity[];
    const lit = new Set(['中国', ...Object.values(countries)]);
    for (const activity of activities) {
      const { country } = locationForActivity(activity);
      if (!country) continue;
      const name = standardizeCountryName(country);
      expect(
        lit.has(name),
        `${activity.activity_id} ${name}: a journey there in src/static/travel, then the boundaries workflow`
      ).toBe(true);
    }
  });
});

// where the basemap's province lines and labels give way to China's maps'
// (scripts/boundaries/build.mjs)
describe('zone.json', () => {
  type Shape = { coordinates: number[][][][] };
  const inRing = ([x, y]: number[], ring: number[][]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    return inside;
  };
  const within = (shape: Shape, point: number[]) =>
    shape.coordinates.some(
      ([outer, ...holes]) =>
        inRing(point, outer) && !holes.some((hole) => inRing(point, hole))
    );

  it('takes in the places China holds or claims', () => {
    for (const p of [
      [91.86, 27.59], // 达旺
      [93.62, 27.08], // 伊塔那加, in 藏南
      [79.5, 35.2], // 阿克赛钦
      [79.95, 30.8], // 巴里加斯
      [114.17, 22.3], // 香港
      [121.56, 25.04], // 台北
    ])
      expect(within(zone.wide, p), String(p)).toBe(true);
    expect(within(zone.taiwan, [121.56, 25.04])).toBe(true);
  });

  it('leaves the neighbours out', () => {
    expect(within(zone.wide, [77.21, 28.61])).toBe(false); // 新德里
    expect(within(zone.wide, [85.32, 27.72])).toBe(false); // 加德满都
    expect(within(zone.wide, [89.64, 27.47])).toBe(false); // 廷布
  });

  // India's and Bhutan's state and district lines give way in the
  // disputed areas they hold, not round them
  it('takes India’s lines away in the places China claims, not round them', () => {
    expect(within(zone.foreign, [93.62, 27.08])).toBe(true); // 伊塔那加
    expect(within(zone.foreign, [79.5, 35.2])).toBe(false); // China holds 阿克赛钦
    for (const p of [
      [94.91, 27.47], // Dibrugarh
      [91.74, 26.14], // Guwahati
      [97.0, 26.5], // the border of India and Myanmar
      [83.9, 28.3], // Nepal
    ])
      expect(within(zone.foreign, p), String(p)).toBe(false);
  });

  it("hides India's names in 藏南 but not on the plain below", () => {
    expect(within(zone.south, [93.62, 27.08])).toBe(true); // 伊塔那加
    expect(within(zone.south, [94.91, 27.47])).toBe(false); // Dibrugarh
    expect(within(zone.south, [91.74, 26.14])).toBe(false); // Guwahati
  });
});
