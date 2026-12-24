import { readFileSync } from 'node:fs';
import polyline from '@mapbox/polyline';
import { describe, expect, it } from 'vitest';
import { locator, type States, type Units } from './boundaries';
import { cityDistances } from './routeCities';
import { startCities } from './startCity';
import { locationForActivity, type Activity } from './utils';

const read = (name: string) =>
  readFileSync(new URL(`../static/${name}`, import.meta.url), 'utf8');
const units = JSON.parse(read('boundaries/units.json')) as Units;
const locate = locator(units);
const activities = JSON.parse(read('activities.json')) as Activity[];

describe('cityDistances', () => {
  it('splits a ride from 杭州 to 湖州 by the length of its route in each', () => {
    // a straight line north, a point every kilometre or so
    const route = polyline.encode(
      Array.from({ length: 61 }, (_, k): [number, number] => [
        30.3 + (0.55 * k) / 60,
        120.15 - (0.05 * k) / 60,
      ])
    );
    const split = cityDistances(route, 61000, locate)!;
    expect(Object.keys(split).sort()).toEqual(['杭州市', '湖州市']);
    expect(
      Math.abs(split['杭州市'] + split['湖州市'] - 61000)
    ).toBeLessThanOrEqual(1);
  });

  it('leaves a route within one city, or out of China, alone', () => {
    const lake = polyline.encode([
      [30.25, 120.15],
      [30.26, 120.16],
    ]);
    expect(cityDistances(lake, 1500, locate)).toBeUndefined();
    const boston = polyline.encode([
      [42.35, -71.07],
      [42.36, -71.06],
    ]);
    expect(cityDistances(boston, 8000, locate)).toBeUndefined();
  });
});

describe('src/static/activities.json', () => {
  it('counts the same cities in China on the 足迹 panel as the map lights', () => {
    const found = startCities(activities, {
      places: read('travel/places.csv'),
      states: JSON.parse(read('boundaries/states.json')) as States,
      units,
    });
    const counted = new Set<string>();
    const lit = new Set<string>();
    for (const a of activities) {
      if (!a.location_country?.includes('中国')) continue;
      const split =
        a.summary_polyline &&
        cityDistances(a.summary_polyline, a.distance, locate);
      if (split) {
        for (const name of Object.keys(split)) counted.add(name);
        // the parts add up to the whole
        const sum = Object.values(split).reduce((x, y) => x + y, 0);
        expect(Math.abs(sum - a.distance), `${a.activity_id}`).toBeLessThan(
          Object.keys(split).length
        );
      } else {
        const { city } = locationForActivity({
          ...a,
          start_city: found[a.activity_id]?.city,
          start_province: found[a.activity_id]?.province,
        });
        counted.add(city);
      }
      if (a.summary_polyline)
        for (const [lat, lng] of polyline.decode(a.summary_polyline)) {
          const r = locate([lng, lat]);
          if (r) lit.add(r.cityName);
        }
    }
    expect([...counted].sort()).toEqual([...lit].sort());
  });
});
