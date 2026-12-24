import type { Activity } from '@/utils/utils';

let nextId = 1;

/** An activity for a test: a 10 km ride unless told otherwise. */
export const activity = (overrides: Partial<Activity> = {}): Activity => ({
  activity_id: nextId++,
  name: 'Test',
  distance: 10000,
  moving_time: '0:40:00',
  type: 'Ride',
  start_date_local: '2026-05-01 09:00:00',
  location_country: null,
  summary_polyline: null,
  average_heartrate: null,
  elevation_gain: 0,
  average_speed: 10000 / 2400,
  ...overrides,
});
