import { encode } from '@mapbox/polyline';
import { describe, expect, it } from 'vitest';
import { activity } from '@/test/activity';
import type { Activity } from '@/utils/utils';
import { routeMatches, sameRoute } from './sameRoute';

// a 5 km ride in Hangzhou: east, then north-east, as [lat, lng]
const PATH: [number, number][] = Array.from({ length: 11 }, (_, i) =>
  i <= 5
    ? [30.26, 120.1 + i * 0.006]
    : [30.26 + (i - 5) * 0.004, 120.13 + (i - 5) * 0.003]
);

const ride = (
  path: [number, number][],
  overrides: Partial<Activity> = {}
): Activity =>
  activity({
    type: 'Ride',
    distance: 5300,
    summary_polyline: encode(path),
    ...overrides,
  });

const shifted = (dLat: number) =>
  PATH.map(([lat, lng]) => [lat + dLat, lng] as [number, number]);

describe('sameRoute', () => {
  const open = ride(PATH, { start_date_local: '2026-05-01 09:00:00' });

  it('finds the same way again, a little off, newest first', () => {
    const again = ride(PATH, { start_date_local: '2026-06-01 09:00:00' });
    // GPS 55 m to the north all along
    const near = ride(shifted(0.0005), {
      start_date_local: '2026-04-01 09:00:00',
    });
    expect(sameRoute(open, [near, open, again])).toEqual([again, open, near]);
  });

  it('finds the way back too, marked as gone the other way round', () => {
    const back = ride([...PATH].reverse(), {
      start_date_local: '2026-05-01 18:00:00',
    });
    const again = ride(PATH, { start_date_local: '2026-04-01 09:00:00' });
    expect(routeMatches(open, [again, back, open])).toEqual([
      { activity: back, reversed: true },
      { activity: open, reversed: false },
      { activity: again, reversed: false },
    ]);
    // and the other way round, from the way back
    expect(routeMatches(back, [open, back])).toEqual([
      { activity: back, reversed: false },
      { activity: open, reversed: true },
    ]);
  });

  it('counts a loop done the other way round as the same route', () => {
    // out east and back along a road 330 m to the north: a loop
    const loop: [number, number][] = [
      ...PATH.slice(0, 6),
      ...PATH.slice(0, 6)
        .reverse()
        .map(([lat, lng]) => [lat + 0.003, lng] as [number, number]),
    ];
    const first = ride(loop, { start_date_local: '2026-05-01 09:00:00' });
    const otherWay = ride([...loop].reverse(), {
      start_date_local: '2026-05-02 09:00:00',
    });
    expect(routeMatches(first, [first, otherWay])).toEqual([
      { activity: otherWay, reversed: true },
      { activity: first, reversed: false },
    ]);
  });

  it('leaves out another way, another sport and a much shorter ride', () => {
    const others = [
      // 1.1 km to the north all along
      ride(shifted(0.01)),
      ride(PATH, { type: 'Hike' }),
      ride(PATH.slice(0, 7), { distance: 3500 }),
    ];
    expect(sameRoute(open, [open, ...others])).toEqual([open]);
  });

  it('takes a walk and a hike over one path for the same route', () => {
    const walk = ride(PATH, {
      type: 'Walk',
      start_date_local: '2026-05-01 09:00:00',
    });
    const hike = ride(PATH, {
      type: 'Hike',
      start_date_local: '2026-05-02 09:00:00',
    });
    expect(sameRoute(walk, [walk, hike, open])).toEqual([hike, walk]);
  });

  it('is empty for an activity without a route', () => {
    const indoor = activity({ type: 'Ride', summary_polyline: null });
    expect(sameRoute(indoor, [indoor, open])).toEqual([]);
  });
});
