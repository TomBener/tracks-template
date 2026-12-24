import { describe, expect, it } from 'vitest';
import { activity } from '@/test/activity';
import {
  activityPath,
  activityIdFromAddress,
  isMapPath,
  convertMovingTime2Sec,
  densestStart,
  mainCity,
  startPlace,
  filterTypeActivities,
  filterYearActivities,
  getBoundsForGeoData,
  ROUTE_MAX_ZOOM,
  isIndoorActivity,
  piecesOf,
  sortDateFunc,
} from './utils';
import type { Coordinate } from './utils';

describe('convertMovingTime2Sec', () => {
  it('reads h:mm:ss, with days when there are any', () => {
    expect(convertMovingTime2Sec('1:02:03')).toBe(3723);
    expect(convertMovingTime2Sec('0:40:00')).toBe(2400);
    expect(convertMovingTime2Sec('2 days, 1:00:00')).toBe(49 * 3600);
    expect(convertMovingTime2Sec('')).toBe(0);
  });
});

describe('filters', () => {
  it('filterYearActivities compares the local start year', () => {
    const sample = activity({ start_date_local: '2025-12-31 23:30:00' });
    expect(filterYearActivities(sample, '2025')).toBe(true);
    expect(filterYearActivities(sample, '2026')).toBe(false);
  });

  it('filterTypeActivities matches the type, and marathons by distance', () => {
    expect(filterTypeActivities(activity({ type: 'Hike' }), 'Hike')).toBe(true);
    expect(filterTypeActivities(activity({ type: 'Hike' }), 'Ride')).toBe(
      false
    );
    const marathon = activity({ type: 'Run', distance: 42195 });
    const half = activity({ type: 'Trail Run', distance: 21100 });
    expect(filterTypeActivities(marathon, 'Full Marathon')).toBe(true);
    expect(filterTypeActivities(half, 'Full Marathon')).toBe(false);
    expect(filterTypeActivities(half, 'Half Marathon')).toBe(true);
    // a 42 km ride is not a marathon
    const ride = activity({ type: 'Ride', distance: 42195 });
    expect(filterTypeActivities(ride, 'Full Marathon')).toBe(false);
  });
});

describe('sortDateFunc', () => {
  it('puts the newest first', () => {
    const activities = [
      activity({ start_date_local: '2026-01-02 08:00:00', name: 'b' }),
      activity({ start_date_local: '2026-03-01 08:00:00', name: 'c' }),
      activity({ start_date_local: '2025-12-31 08:00:00', name: 'a' }),
    ];
    expect(activities.sort(sortDateFunc).map((r) => r.name)).toEqual([
      'c',
      'b',
      'a',
    ]);
  });
});

describe('isIndoorActivity', () => {
  it('is true for an indoor sport or for no route', () => {
    expect(isIndoorActivity(activity({ type: 'Badminton' }))).toBe(true);
    expect(isIndoorActivity(activity({ type: 'Ride' }))).toBe(true);
    expect(
      isIndoorActivity(
        activity({ type: 'Ride', summary_polyline: '_p~iF~ps|U' })
      )
    ).toBe(false);
  });
});

describe('activityPath', () => {
  it('is the path the page opens an activity from', () => {
    expect(activityPath(12345678901)).toBe('/activities/12345678901');
  });
});

describe('activityIdFromAddress', () => {
  it('reads the id from the path', () => {
    expect(activityIdFromAddress('/activities/12345678901', '')).toBe(
      12345678901
    );
    expect(activityIdFromAddress('/activities/9202001011200/', '')).toBe(
      9202001011200
    );
  });

  it('reads it under a base path', () => {
    expect(activityIdFromAddress('/tracks/activities/123', '', '/tracks')).toBe(
      123
    );
  });

  it('still opens the older hash links', () => {
    expect(activityIdFromAddress('/', '#activity_123')).toBe(123);
    expect(activityIdFromAddress('/', '#run_123')).toBe(123);
  });

  it('finds no activity in other addresses', () => {
    expect(activityIdFromAddress('/', '')).toBeNull();
    expect(activityIdFromAddress('/summary', '')).toBeNull();
    expect(activityIdFromAddress('/activities/abc', '')).toBeNull();
    expect(activityIdFromAddress('/activities/123/x', '')).toBeNull();
    expect(activityIdFromAddress('/', '#activity_abc')).toBeNull();
  });
});

describe('isMapPath', () => {
  it('knows the map page by its addresses', () => {
    expect(isMapPath('/')).toBe(true);
    expect(isMapPath('/activities/123')).toBe(true);
    expect(isMapPath('/tracks/activities/123', '/tracks')).toBe(true);
    expect(isMapPath('/tracks', '/tracks')).toBe(true);
    expect(isMapPath('/2019')).toBe(true);
    expect(isMapPath('/all')).toBe(true);
    expect(isMapPath('/tracks/2019', '/tracks')).toBe(true);
    expect(isMapPath('/2019/x')).toBe(false);
    expect(isMapPath('/foo')).toBe(false);
    expect(isMapPath('/summary')).toBe(false);
    expect(isMapPath('/activities')).toBe(false);
    expect(isMapPath('/activities/123/x')).toBe(false);
  });
});

describe('piecesOf', () => {
  const points: Coordinate[] = [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
    [5, 0],
  ];

  it('keeps a route without gaps whole', () => {
    expect(piecesOf(points)).toEqual([points]);
    expect(piecesOf(points, [])).toEqual([points]);
  });

  it('breaks the route after each gap index', () => {
    expect(piecesOf(points, [1, 3])).toEqual([
      points.slice(0, 2),
      points.slice(2, 4),
      points.slice(4),
    ]);
  });

  it('drops a piece of one point and gaps past the end', () => {
    // 2 and 3 in a row leave point 3 alone
    expect(piecesOf(points, [3, 2, 9])).toEqual([
      points.slice(0, 3),
      points.slice(4),
    ]);
  });
});

describe('densestStart', () => {
  // the loop over every pair that it does without
  const km = ([a, b]: Coordinate, [c, d]: Coordinate) =>
    Math.hypot((a - c) * Math.cos(((b + d) / 2) * (Math.PI / 180)), b - d) *
    111.32;
  const everyPair = (starts: Coordinate[]) => {
    let best = -1;
    let center = starts[0];
    for (const a of starts) {
      const n = starts.filter((b) => km(a, b) <= 50).length;
      if (n > best) [best, center] = [n, a];
    }
    return center;
  };
  // a fixed spread of starts round three cities, some in the same place
  const starts: Coordinate[] = [];
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 400; i++) {
    const [lon, lat] = [
      [120.15, 30.28],
      [104.06, 30.66],
      [13.19, 55.7],
    ][i % 3];
    const start: Coordinate = [lon + (next() - 0.5) * 1.6, lat + next() - 0.5];
    starts.push(start, ...(i % 10 ? [] : [start]));
  }

  it('picks the start with the most others within 50 km, as every pair', () => {
    expect(densestStart(starts)).toEqual(everyPair(starts));
    expect(densestStart(starts.slice(0, 50))).toEqual(
      everyPair(starts.slice(0, 50))
    );
  });

  it('takes the first of a tie, the newest', () => {
    const tie: Coordinate[] = [
      [0, 0],
      [10, 10],
      [0, 0.1],
      [10, 10.1],
    ];
    expect(densestStart(tie)).toEqual([0, 0]);
  });
});

describe('mainCity', () => {
  it('counts a route in every city in China it passes through', () => {
    const through = () =>
      activity({ city_distances: { 杭州市: 30000, 湖州市: 20000 } });
    const boston = () => activity({ start_city: 'Boston' });
    expect(mainCity([through(), through(), boston()])).toBe('杭州市');
    expect(mainCity([through(), boston(), boston()])).toBe('Boston');
  });

  it('has none for activities with no city', () => {
    expect(mainCity([activity()])).toBeNull();
    expect(startPlace(activity())).toBeNull();
    expect(startPlace(activity({ start_city: 'Boston' }))).toBe('Boston');
  });
});

describe('getBoundsForGeoData', () => {
  const size = { width: 1000, height: 800 };
  const route = (metres: number): Coordinate[] => [
    [-71.07, 42.44],
    [-71.07 + metres / 82000, 42.44 + metres / 111320],
  ];
  const fit = (...routes: Coordinate[][]) =>
    getBoundsForGeoData(
      {
        type: 'FeatureCollection',
        features: routes.map((coordinates) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates },
        })),
      },
      size
    ).zoom;

  it('brings a short walk close, to fill the map', () => {
    // a 400 m walk some 200 m across
    expect(fit(route(200))).toBeGreaterThan(16.5);
    expect(fit(route(200))).toBeLessThanOrEqual(ROUTE_MAX_ZOOM);
  });

  it('goes no closer for a route that barely moved', () => {
    expect(fit(route(3))).toBe(ROUTE_MAX_ZOOM);
  });

  it('stops at the neighbourhood for several routes', () => {
    expect(fit(route(200), route(150))).toBe(13);
  });
});
