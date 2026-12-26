import { BIKES, bikeOf } from '@/utils/bikes';
import { type Activity, labelForType, placeLine } from '@/utils/utils';

// A search over a list (SearchField.tsx): its words, any of them in any
// order, each found somewhere in what an item is called and where it went.
// Letters match whatever their case.

/** the words searched for: none for an empty search */
export const searchWords = (query: string) =>
  query.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** whether every word is in the text (searchText's) */
export const matchesWords = (text: string, words: string[]) =>
  words.every((word) => text.includes(word));

// The activities' whole addresses, by activity_id: the page's data has only
// their cities, province and country (src/utils/shortAddress.ts). Loaded
// once, when the search is first used; none if that fails, and tried again
// the next time.
export type Addresses = Record<string, string>;
let addresses: Promise<Addresses> | null = null;
export const loadAddresses = () =>
  (addresses ??= import('virtual:activity-addresses').then(
    (module) => module.default,
    () => {
      addresses = null;
      return {};
    }
  ));

/**
 * What an activity is found by: its name, its kind (骑行, Ride), the day
 * (2024-04-03), where it starts as its row says and as its address has it
 * (the whole address, a street or a campus, once loaded), the cities its
 * route passes through, and a ride's bike.
 */
export const activitySearchText = (
  activity: Activity,
  addresses?: Addresses
) => {
  const bike = bikeOf(activity);
  return [
    activity.name,
    activity.type,
    labelForType(activity.type),
    activity.start_date_local.slice(0, 10),
    placeLine(activity),
    addresses?.[activity.activity_id] ?? activity.location_country,
    activity.start_city,
    activity.start_province,
    ...Object.keys(activity.city_distances ?? {}),
    bike && bike !== 'other' ? BIKES.find((b) => b.key === bike)?.name : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
};
