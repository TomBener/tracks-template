import polyline from '@mapbox/polyline';
import { chinaCities } from '../static/city.ts';
import {
  locator,
  stateLocator,
  type States,
  type Units,
} from './boundaries.ts';
import { readTable } from './travel/csv.ts';
import { distanceKm, type LatLon } from './travel/geo.ts';

// The city an activity counts in on the map page's 足迹 panel is where it
// starts. In China the address names it (src/utils/utils.ts); this finds
// the ones the address can't give, when the build makes virtual:activities:
// - abroad: the city of the travel page's place (src/static/travel/
//   places.csv) nearest the start, by its English name, as the travel page
//   names it (Quincy → Boston); in the US the state too, which counts with China's provinces
// - in China, an address that names no city (…, 杨浦区, 200438, 中国): the
//   prefecture-level city and province the start lies in, as the maps
//   light them

/** how far a place may be from where an activity abroad starts; further,
 * and startCity.test.ts asks for a place nearer it in places.csv */
export const ABROAD_KM = 20;

export interface AbroadPlace {
  /** the city the place lies in */
  city: string;
  /** ISO 3166-1 alpha-2 */
  country: string;
  lat: number;
  lon: number;
}

/** places.csv's places outside China. */
export const abroadPlaces = (csv: string): AbroadPlace[] =>
  readTable(csv)
    .records.filter((r) => r.get('country') && r.get('country') !== 'CN')
    .map((r) => ({
      city: r.get('name_en') || r.get('id'),
      country: r.get('country'),
      lat: Number(r.get('lat')),
      lon: Number(r.get('lon')),
    }));

/** The place nearest a point, and how far it is. */
export function nearestPlace(
  places: AbroadPlace[],
  point: LatLon
): { place: AbroadPlace; km: number } | undefined {
  let best: { place: AbroadPlace; km: number } | undefined;
  for (const place of places) {
    const km = distanceKm(point, [place.lat, place.lon]);
    if (!best || km < best.km) best = { place, km };
  }
  return best;
}

interface RouteActivity {
  activity_id: number;
  location_country?: string | null;
  summary_polyline?: string | null;
}

/** Where an activity starts: its route's first point. */
export const startOf = (activity: RouteActivity): LatLon | undefined => {
  if (!activity.summary_polyline) return undefined;
  try {
    return polyline.decode(activity.summary_polyline)[0];
  } catch {
    return undefined;
  }
};

/** Whether an activity's address is outside China. */
export const isAbroad = (activity: RouteActivity) =>
  !!activity.location_country && !activity.location_country.includes('中国');

/** Whether an address in China names its prefecture-level city, read as
 * locationForActivity reads it (src/utils/utils.ts) */
const CITY_NAMES = new Set(chinaCities.map(({ name }) => name));
const namesCity = (address: string) =>
  (
    address.match(/[\u4e00-\u9fa5]{2,}(市|自治州|特别行政区|盟|地区)/g) ?? []
  ).some((name) => CITY_NAMES.has(name));

export interface StartCity {
  city?: string;
  /** a US state abroad (马萨诸塞州); a province in China (上海市) */
  province?: string;
}

/**
 * The city and province or state each activity with a route starts in,
 * by activity id, when its address can't give them: abroad, or in China
 * an address that names no city. An activity abroad with no place within
 * ABROAD_KM gets no city.
 */
export function startCities(
  activities: RouteActivity[],
  files: { places: string; states?: States | null; units: Units }
): Record<number, StartCity> {
  const places = abroadPlaces(files.places);
  const locateState =
    files.states && stateLocator(files.states, { near: true });
  const locate = locator(files.units, { near: true });
  const found: Record<number, StartCity> = {};
  for (const activity of activities) {
    const address = activity.location_country;
    if (!address) continue;
    const abroad = isAbroad(activity);
    if (!abroad && namesCity(address)) continue;
    const start = startOf(activity);
    if (!start) continue;
    const point: [number, number] = [start[1], start[0]];
    let where: StartCity;
    if (abroad) {
      const near = nearestPlace(places, start);
      const code = locateState?.(point);
      where = {
        ...(near && near.km <= ABROAD_KM ? { city: near.place.city } : {}),
        ...(code && files.states ? { province: files.states.names[code] } : {}),
      };
    } else {
      const r = locate(point);
      where = r ? { city: r.cityName, province: r.provinceName } : {};
    }
    if (where.city || where.province) found[activity.activity_id] = where;
  }
  return found;
}
