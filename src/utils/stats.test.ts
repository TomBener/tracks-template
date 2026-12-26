import { describe, expect, it } from 'vitest';
import { activity } from '@/test/activity';
import {
  formatClock,
  formatDistance,
  formatHours,
  formatWhen,
  mainSports,
  paceOrSpeed,
  paceOrSpeedOf,
  placesOf,
  totalsByDay,
  totalsByType,
  totalsFor,
  weekOf,
  weeksIn,
} from './stats';

describe('totalsFor', () => {
  it('adds up distance, time and climb, and counts days and the streak', () => {
    const totals = totalsFor([
      activity({ start_date_local: '2026-02-27 08:00:00', distance: 1000 }),
      activity({ start_date_local: '2026-02-28 08:00:00', distance: 2000 }),
      // the same day again: one day, not two
      activity({ start_date_local: '2026-02-28 18:00:00', distance: 500 }),
      // across the month end, so the streak is 3
      activity({ start_date_local: '2026-03-01 08:00:00', elevation_gain: 40 }),
      activity({
        start_date_local: '2026-03-05 08:00:00',
        elevation_gain: null,
      }),
    ]);
    expect(totals).toEqual({
      count: 5,
      distance: 1000 + 2000 + 500 + 10000 + 10000,
      seconds: 5 * 2400,
      elevation: 40,
      days: 4,
      streak: 3,
    });
  });

  it('counts only the distance inside the city picked', () => {
    const across = activity({
      distance: 155000,
      city_distances: { 杭州市: 64800, 嘉兴市: 90200 },
    });
    const walk = activity({ distance: 2000 });
    expect(totalsFor([across, walk], '嘉兴市').distance).toBe(90200 + 2000);
    expect(totalsFor([across, walk]).distance).toBe(155000 + 2000);
  });

  it('is all zeros for no activities', () => {
    expect(totalsFor([])).toEqual({
      count: 0,
      distance: 0,
      seconds: 0,
      elevation: 0,
      days: 0,
      streak: 0,
    });
  });
});

describe('placesOf', () => {
  it('counts a route in each city it passes, and the rest where they start', () => {
    const across = activity({
      distance: 155000,
      location_country: '西湖区, 杭州市, 浙江省, 中国',
      city_distances: { 杭州市: 64800, 嘉兴市: 90200 },
    });
    const walk = activity({
      distance: 2000,
      location_country: '西湖区, 杭州市, 浙江省, 中国',
    });
    const abroad = activity({
      distance: 5000,
      location_country: 'Quincy, Norfolk County, 美国',
      start_city: 'Boston',
      start_province: '马萨诸塞州',
    });
    const places = placesOf([across, walk, abroad]);
    expect(places.cities).toEqual({
      杭州市: 64800 + 2000,
      嘉兴市: 90200,
      Boston: 5000,
    });
    expect(places.provinces).toEqual(['浙江省', '马萨诸塞州']);
    expect(places.countries).toHaveLength(2);
  });

  it('has no place for an activity without an address', () => {
    expect(placesOf([activity()])).toEqual({
      countries: [],
      provinces: [],
      cities: {},
    });
  });
});

describe('totalsByType', () => {
  it('puts the most frequent sport first, then the longest', () => {
    const types = totalsByType([
      activity({ type: 'Hike', distance: 3000 }),
      activity({ type: 'Ride', distance: 20000 }),
      activity({ type: 'Hike', distance: 4000 }),
      activity({ type: 'Run', distance: 5000 }),
    ]);
    expect(types.map((t) => [t.type, t.count, t.distance])).toEqual([
      ['Hike', 2, 7000],
      ['Ride', 1, 20000],
      ['Run', 1, 5000],
    ]);
  });
});

describe('totalsByDay', () => {
  const activities = [
    activity({ start_date_local: '2026-01-10 08:00:00', distance: 1000 }),
    activity({ start_date_local: '2026-01-10 18:00:00', distance: 2000 }),
    activity({ start_date_local: '2026-12-31 23:00:00', distance: 500 }),
  ];

  it('groups by local day', () => {
    expect(totalsByDay(activities)).toEqual(
      new Map([
        ['2026-01-10', { distance: 3000, count: 2 }],
        ['2026-12-31', { distance: 500, count: 1 }],
      ])
    );
  });
});

describe('formatting', () => {
  it('formatDistance keeps one decimal under 100 km', () => {
    expect(formatDistance(12345)).toBe('12.3');
    expect(formatDistance(99940)).toBe('99.9');
    expect(formatDistance(123456)).toBe('123');
  });

  it('formatHours switches from minutes to hours at an hour', () => {
    expect(formatHours(1800)).toBe('30 min');
    expect(formatHours(5400)).toBe('1.5 h');
    expect(formatHours(36000)).toBe('10 h');
  });

  it('formatClock drops the hours when there are none', () => {
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(36000)).toBe('10:00:00');
  });

  it('formatWhen gives the local date and time', () => {
    const sample = activity({ start_date_local: '2024-05-01 10:06:38' });
    expect(formatWhen(sample, false)).toBe('05-01 10:06');
    expect(formatWhen(sample, true)).toBe('2024-05-01 10:06');
  });
});

describe('paceOrSpeedOf', () => {
  it('reads a ride as speed', () => {
    expect(paceOrSpeedOf('Ride', 5)).toMatchObject({
      value: '18.0',
      unit: 'km/h',
    });
  });

  it('reads a walk, a hike or a run as pace', () => {
    expect(paceOrSpeedOf('Run', 1000 / 300)).toMatchObject({
      value: `5'00"`,
      unit: '/km',
    });
    expect(paceOrSpeedOf('Hike', 1000 / 1064)).toMatchObject({
      value: `17'44"`,
    });
    expect(paceOrSpeedOf('Walk', 1000 / 720)).toMatchObject({
      value: `12'00"`,
    });
  });

  it('carries 59.7 seconds over to the next minute', () => {
    expect(paceOrSpeedOf('Run', 1000 / 359.7).value).toBe(`6'00"`);
  });
});

describe('paceOrSpeed', () => {
  it('is null without a speed or a distance', () => {
    expect(paceOrSpeed(activity({ average_speed: 0 }))).toBeNull();
    expect(paceOrSpeed(activity({ distance: 0 }))).toBeNull();
  });

  it('is null for a court sport, whose distance is counted from steps', () => {
    for (const type of ['Badminton', 'Basketball']) {
      expect(paceOrSpeed(activity({ type, average_speed: 1.5 }))).toBeNull();
    }
  });

  it('labels the average', () => {
    expect(paceOrSpeed(activity({ type: 'Run', average_speed: 2.5 }))).toEqual({
      label: '配速',
      value: `6'40"`,
      unit: '/km',
    });
  });
});

describe('weekOf', () => {
  it('counts weeks from the Monday on or before 1 January', () => {
    // 2026-01-01 is a Thursday: its week began on 29 December
    expect(weekOf('2026-01-01')).toBe(0);
    expect(weekOf('2026-01-04')).toBe(0);
    expect(weekOf('2026-01-05')).toBe(1);
    expect(weekOf('2026-12-31')).toBe(52);
  });

  it('gives a year 53 or 54 columns', () => {
    expect(weeksIn(2026)).toBe(53);
    // 2028 is a leap year that starts on a Saturday
    expect(weeksIn(2028)).toBe(53);
    // 2040 starts on a Sunday, and is a leap year
    expect(weeksIn(2040)).toBe(54);
  });
});

describe('mainSports', () => {
  const counts = (...all: number[]) => all.map((count) => ({ count }));

  it('keeps the two done most, and any done 2% of the time or more', () => {
    // a year: two sports and a handful of odd sessions
    const { main, rest } = mainSports(counts(150, 120, 3, 3, 3, 2, 2, 1, 1));
    expect(main.map((s) => s.count)).toEqual([150, 120]);
    expect(rest).toHaveLength(7);
    // every year: three more sports are main sports too
    const all = mainSports(counts(1000, 300, 90, 60, 40, 3, 3, 3, 1));
    expect(all.main.map((s) => s.count)).toEqual([1000, 300, 90, 60, 40]);
    expect(all.rest).toHaveLength(4);
  });

  it('hides nothing behind a row for one sport', () => {
    const types = counts(200, 100, 1);
    expect(mainSports(types)).toEqual({ main: types, rest: [] });
    expect(mainSports(counts(5))).toEqual({ main: counts(5), rest: [] });
    expect(mainSports([])).toEqual({ main: [], rest: [] });
  });

  it('keeps the two done most however rare the second is', () => {
    const { main, rest } = mainSports(counts(500, 2, 1, 1));
    expect(main.map((s) => s.count)).toEqual([500, 2]);
    expect(rest).toHaveLength(2);
  });
});
