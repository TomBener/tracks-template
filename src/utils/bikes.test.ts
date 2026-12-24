import { describe, expect, it } from 'vitest';
import { activity } from '@/test/activity';
import { bikeOf, bikeSpans, totalsByBike } from './bikes';

const ride = (day: string, more = {}) =>
  activity({ start_date_local: `${day} 09:00:00`, ...more });

describe('bikeOf', () => {
  it('takes a ride on a bike not listed for "other"', () => {
    expect(bikeOf(ride('2025-03-22'))).toBe('other');
    expect(bikeOf(ride('2025-03-22', { bike_id: 1 }))).toBe('other');
  });

  it('has no bike for anything but a ride', () => {
    expect(bikeOf(ride('2025-03-22', { type: 'EBikeRide' }))).toBe(null);
    expect(bikeOf(ride('2025-03-22', { type: 'Hike' }))).toBe(null);
  });
});

describe('totalsByBike', () => {
  it('adds up each bike that has rides', () => {
    const totals = totalsByBike([
      ride('2025-09-24', { distance: 20000, moving_time: '1:00:00' }),
      ride('2023-05-01', { distance: 10000 }),
      ride('2023-05-03', { type: 'Hike' }),
    ]);
    expect(
      totals.map(({ bike, count, distance }) => [bike.key, count, distance])
    ).toEqual([['other', 2, 30000]]);
    expect(totals[0].seconds).toBe(3600 + 2400);
  });
});

describe('bikeSpans', () => {
  it("has the month of each bike's first and last ride", () => {
    expect(
      bikeSpans([
        ride('2023-05-01'),
        ride('2022-03-01'),
        ride('2023-05-03', { type: 'Hike' }),
      ])
    ).toEqual({ other: ['2022-03', '2023-05'] });
  });
});
