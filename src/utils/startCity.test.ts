import { readFileSync } from 'node:fs';
import polyline from '@mapbox/polyline';
import { describe, expect, it } from 'vitest';
import type { States, Units } from './boundaries';
import {
  ABROAD_KM,
  abroadPlaces,
  isAbroad,
  nearestPlace,
  startCities,
  startOf,
} from './startCity';
import {
  locationForActivity,
  standardizeCountryName,
  type Activity,
} from './utils';

const read = (name: string) =>
  readFileSync(new URL(`../static/${name}`, import.meta.url), 'utf8');
const units = JSON.parse(read('boundaries/units.json')) as Units;

const PLACES = `id,label,name_en,country,lat,lon
波士顿,,Boston,US,42.35883,-71.05783
Quincy,,Boston,US,42.25288,-71.00227
纽约,,New York,US,40.71273,-74.00602
巴黎,,Paris,FR,48.85661,2.35222
青城山,,Qingchengshan,CN,30.90000,103.57000
`;

const route = (...points: [number, number][]) => polyline.encode(points);

describe('abroadPlaces', () => {
  it('names a place abroad by its English name, as the travel page does', () => {
    expect(abroadPlaces(PLACES).map((p) => p.city)).toEqual([
      'Boston',
      'Boston',
      'New York',
      'Paris',
    ]);
  });
});

describe('startCities', () => {
  // one square state around Quincy
  const states: States = {
    overture: 'test',
    names: { 'US-MA': '马萨诸塞州' },
    shapes: [
      [
        'US-MA',
        [
          [
            polyline.encode([
              [42, -72],
              [43, -72],
              [43, -70],
              [42, -70],
              [42, -72],
            ]),
          ],
        ],
      ],
    ],
  };
  const activity = (
    activity_id: number,
    location_country: string,
    start: [number, number],
    day = '2026-04-24'
  ) => ({
    activity_id,
    location_country,
    start_date_local: `${day} 10:00:00`,
    summary_polyline: route(start, [start[0] + 0.01, start[1]]),
  });

  it('counts an activity abroad in the city of the place nearest its start, and its state', () => {
    const found = startCities(
      [
        activity(1, 'Quincy, Norfolk County, 美国;美國', [42.25, -71.0]),
        activity(2, '巴黎, 法兰西岛, 法国', [48.86, 2.35]),
        // further than ABROAD_KM from any place
        activity(4, 'Orléans, 法国', [47.9, 1.9]),
      ],
      { places: PLACES, states, units }
    );
    expect(found).toEqual({
      1: { city: 'Boston', province: '马萨诸塞州' },
      2: { city: 'Paris' },
    });
  });

  it("counts a place put in for one journey only on that journey's days", () => {
    // a lunch in Dedham on the way back from a day out
    const places = `${PLACES}Dedham,,Dedham,US,42.24180,-71.16620\n`;
    const legs = `date,from,to,mode,time,arrive_date,arrive_time,number,carrier,from_station,to_station,journey,title
2026-06-06,波士顿,Dedham,汽车,,,,,,,,2026-06-dedham,
2026-06-06,Dedham,波士顿,汽车,,,,,,,,2026-06-dedham,
`;
    const us = 'Massachusetts, 美国;美國';
    const found = startCities(
      [
        // a walk in Boston on another day, nearer Dedham's point than Boston's
        activity(1, us, [42.26, -71.13]),
        // the day of the lunch
        activity(2, us, [42.26, -71.13], '2026-06-06'),
        // further than ABROAD_KM from where the owner lived: the nearest of all
        activity(3, us, [42.2, -71.3]),
      ],
      { places, legs, states, units }
    );
    expect(Object.values(found).map((where) => where.city)).toEqual([
      'Boston',
      'Dedham',
      'Dedham',
    ]);
    // without legs.csv, the nearest of all, as before
    expect(
      startCities([activity(1, us, [42.26, -71.13])], { places, units })
    ).toEqual({ 1: { city: 'Dedham' } });
  });

  it('finds the city in China an address leaves out, where the activity starts', () => {
    const found = startCities(
      [
        // its address names its city
        activity(1, '锦江区, 成都市, 四川省, 中国', [30.65, 104.08]),
        activity(2, '外滩街道, 黄浦区, 200002, 中国', [31.24, 121.49]),
        activity(3, '拓东街道, 盘龙区, 云南省, 650011, 中国', [25.04, 102.72]),
      ],
      { places: PLACES, units }
    );
    expect(found).toEqual({
      2: { city: '上海市', province: '上海市' },
      3: { city: '昆明市', province: '云南省' },
    });
  });
});

describe('src/static/activities.json', () => {
  const activities = JSON.parse(read('activities.json')) as Activity[];
  const placesCsv = read('travel/places.csv');
  const places = abroadPlaces(placesCsv);
  const countries = JSON.parse(read('boundaries/countries.json')) as Record<
    string,
    string
  >;

  it(`has a place in places.csv within ${ABROAD_KM} km of where each activity abroad starts, in its country`, () => {
    const far: string[] = [];
    for (const activity of activities) {
      const start = startOf(activity);
      if (!isAbroad(activity) || !start) continue;
      const country = standardizeCountryName(
        activity.location_country!.split(',').at(-1)!.trim()
      );
      const near = nearestPlace(places, start);
      if (
        !near ||
        near.km > ABROAD_KM ||
        countries[near.place.country] !== country
      )
        far.push(
          `${activity.activity_id} ${activity.start_date_local.slice(0, 10)} ${activity.name}` +
            ` (${start.map((x) => x.toFixed(5)).join(', ')}, ${country}): ` +
            (near
              ? `nearest ${near.place.city} (${near.place.country}), ${near.km.toFixed(1)} km`
              : 'no place')
        );
    }
    expect(far, 'add a place near where each starts to places.csv').toEqual([]);
  });

  it('counts every activity with an address in a city, as the 足迹 panel does', () => {
    const found = startCities(activities, {
      places: placesCsv,
      legs: read('travel/legs.csv'),
      states: JSON.parse(read('boundaries/states.json')) as States,
      units,
    });
    const none = activities
      .filter((a) => a.location_country)
      .map((a) => ({
        ...a,
        start_city: found[a.activity_id]?.city,
        start_province: found[a.activity_id]?.province,
      }))
      .filter((a) => locationForActivity(a).city.length < 2)
      .map((a) => `${a.activity_id} ${a.name}: ${a.location_country}`);
    expect(none).toEqual([]);
  });
});
