import { t } from '@/utils/const';
import { totalsFor } from '@/utils/stats';
import type { Activity } from '@/utils/utils';
import { OWN_BIKES, ON_STRAVA, inferBike } from '@/static/bikes';

/*
 * Which bike a ride was on: the one picked on Strava when there is one,
 * otherwise what the site's own rules make of it (src/static/bikes.ts,
 * where its bikes are listed too). A ride on anything but those bikes (a
 * shared, borrowed or rented one) is "other". The 统计 page lists the bikes
 * once one of them has a ride.
 */

/** a bike's key in src/static/bikes.ts, or "other" */
export type BikeKey = string;

export interface Bike {
  key: BikeKey;
  name: string;
  /** still ridden */
  current?: boolean;
}

// the site's bikes in their own order, then the rest
export const BIKES: Bike[] = [
  ...OWN_BIKES,
  { key: 'other', name: t('其他', 'Other') },
];

export const bikeOf = (activity: Activity): BikeKey | null => {
  if (activity.type !== 'Ride') return null;
  // a bike picked on Strava that isn't one of the site's is "other"
  if (activity.bike_id) return ON_STRAVA[activity.bike_id] ?? 'other';
  return inferBike(activity);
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
