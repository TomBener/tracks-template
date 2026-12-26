import { describe, expect, it, vi } from 'vitest';
import { activity } from '@/test/activity';
import { bikeOf, bikeSpans, totalsByBike } from './bikes';

// a site's bikes: a road bike picked on Strava, and a folding bike its
// rules give the rides before 2024 with no bike picked
vi.mock('@/static/bikes', () => ({
  OWN_BIKES: [
    { key: 'road', name: 'Road bike', current: true },
    { key: 'folding', name: 'Folding bike' },
  ],
  ON_STRAVA: { 12345678: 'road' },
  inferBike: (ride: { start_date_local: string }) =>
    ride.start_date_local < '2024' ? 'folding' : 'other',
}));

const ride = (day: string, more = {}) =>
  activity({ start_date_local: `${day} 09:00:00`, ...more });

describe('bikeOf', () => {
  it('takes the bike picked on Strava over the rules', () => {
    expect(bikeOf(ride('2023-05-01', { bike_id: 12345678 }))).toBe('road');
    // a bike on Strava that isn't one of the site's
    expect(bikeOf(ride('2023-05-01', { bike_id: 1 }))).toBe('other');
  });

  it("goes by the site's rules with no bike picked", () => {
    expect(bikeOf(ride('2023-05-01'))).toBe('folding');
    expect(bikeOf(ride('2025-03-22'))).toBe('other');
  });

  it('is only for rides', () => {
    expect(bikeOf(ride('2025-03-22', { type: 'EBikeRide' }))).toBe(null);
    expect(bikeOf(ride('2025-03-22', { type: 'Hike' }))).toBe(null);
  });
});

describe('totalsByBike', () => {
  it("adds up each bike that has rides, in the site's order", () => {
    const totals = totalsByBike([
      ride('2023-05-01', { distance: 10000 }),
      ride('2023-05-02', { distance: 5000 }),
      ride('2025-09-24', {
        bike_id: 12345678,
        distance: 20000,
        moving_time: '1:00:00',
      }),
      ride('2023-05-03', { type: 'Hike' }),
    ]);
    expect(
      totals.map(({ bike, count, distance }) => [bike.key, count, distance])
    ).toEqual([
      ['road', 1, 20000],
      ['folding', 2, 15000],
    ]);
    expect(totals[0].seconds).toBe(3600);
  });
});

describe('bikeSpans', () => {
  it("gives the months of each bike's first and last ride", () => {
    expect(
      bikeSpans([
        ride('2023-05-01'),
        ride('2022-03-01'),
        ride('2025-09-24', { bike_id: 12345678 }),
        ride('2023-05-03', { type: 'Hike' }),
      ])
    ).toEqual({
      folding: ['2022-03', '2023-05'],
      road: ['2025-09', '2025-09'],
    });
  });
});
