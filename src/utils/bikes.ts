import { t } from '@/utils/const';
import { totalsFor } from '@/utils/stats';
import type { Activity } from '@/utils/utils';

/*
 * Which bike a ride was on: the one picked on Strava. A ride with no bike
 * picked, or on a bike not listed here (a shared, borrowed or rented one),
 * is "other". The 统计 page lists the bikes once one of your own has a ride.
 *
 * To infer the bike of rides with none picked (by the date or the place),
 * add rules to bikeOf.
 */

export type BikeKey = string;

export interface Bike {
  key: BikeKey;
  name: string;
  /** still ridden */
  current?: boolean;
}

// your bikes, the one still ridden first, then the others by when they were
// last ridden; "other" last
export const BIKES: Bike[] = [
  // { key: 'road', name: 'Giant TCR', current: true },
  { key: 'other', name: t('其他', 'Other') },
];

// your bikes on Strava by gear id (the number in the address of the bike's
// page on Strava, strava.com/bikes/<id>), e.g. { 12345678: 'road' }
const ON_STRAVA: Record<number, BikeKey> = {};

export const bikeOf = (activity: Activity): BikeKey | null => {
  if (activity.type !== 'Ride') return null;
  if (activity.bike_id) return ON_STRAVA[activity.bike_id] ?? 'other';
  return 'other';
};

export interface BikeTotals {
  bike: Bike;
  count: number;
  /** metres */
  distance: number;
  /** moving seconds */
  seconds: number;
}

/** The rides of each bike that has any, in BIKES' order. */
export const totalsByBike = (activities: Activity[]): BikeTotals[] =>
  BIKES.map((bike) => {
    const { count, distance, seconds } = totalsFor(
      activities.filter((activity) => bikeOf(activity) === bike.key)
    );
    return { bike, count, distance, seconds };
  }).filter(({ count }) => count > 0);

/** The month of each bike's first and last ride, as YYYY-MM. */
export const bikeSpans = (
  activities: Activity[]
): Partial<Record<BikeKey, [string, string]>> => {
  const spans: Partial<Record<BikeKey, [string, string]>> = {};
  activities.forEach((activity) => {
    const key = bikeOf(activity);
    if (!key) return;
    const month = activity.start_date_local.slice(0, 7);
    const span = spans[key];
    if (!span) spans[key] = [month, month];
    else {
      if (month < span[0]) span[0] = month;
      if (month > span[1]) span[1] = month;
    }
  });
  return spans;
};
