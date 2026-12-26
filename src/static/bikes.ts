import type { Bike } from '@/utils/bikes';
import type { Activity } from '@/utils/utils';

// This site's bikes (src/utils/bikes.ts counts the rides of each): which
// they are, which is which on Strava, and which one a ride with no bike
// picked there was on.

// the bike still ridden first, then the others by when they were last
// ridden
export const OWN_BIKES: Bike[] = [
  { key: 'road', name: 'Giant TCR', current: true },
  { key: 'hybrid', name: 'Merida Crossway' },
];

// the bikes on Strava by gear id (the number in the address of the bike's
// page there, strava.com/bikes/<id>)
export const ON_STRAVA: Record<number, string> = {
  12045871: 'road',
};

/** The bike of a ride with none picked on Strava: one of OWN_BIKES' keys,
 * or "other" (a shared, borrowed or rented bike). Here the rides in 北京
 * before the road bike came were on the hybrid; any other was on a hired
 * or borrowed bike. */
export const inferBike = (activity: Activity): string =>
  activity.start_date_local < '2023-09-09' &&
  activity.location_country?.includes('北京市')
    ? 'hybrid'
    : 'other';
