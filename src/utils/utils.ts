import * as mapboxPolyline from '@mapbox/polyline';
import gcoord from 'gcoord';
import { WebMercatorViewport } from '@math.gl/web-mercator';
import { chinaCities, COUNTRY_STANDARDIZATION } from '@/utils/city';
import { cityName } from '@/utils/cityName';
import {
  MUNICIPALITY_CITIES_ARR,
  NEED_FIX_MAP,
  SPORT_TITLES,
  RIDE_COLOR,
  VIRTUAL_RIDE_COLOR,
  EBIKE_RIDE_COLOR,
  HIKE_COLOR,
  WALK_COLOR,
  SWIM_COLOR,
  ROWING_COLOR,
  ROAD_TRIP_COLOR,
  FLIGHT_COLOR,
  RUN_COLOR,
  KAYAKING_COLOR,
  SNOWBOARD_COLOR,
  TRAIL_RUN_COLOR,
  RICH_TITLE,
  MAP_TILE_STYLES,
  getVendorStyles,
  getRuntimeSingleColor,
  RACKET_COLOR,
  GYM_COLOR,
  BALL_COLOR,
  INDOOR_TYPES,
  TYPE_EMOJI,
  TYPES_MAPPING,
  IS_CHINESE,
} from './const';
import { isYearPath } from './rememberYear';
import type {
  FeatureCollection,
  LineString,
  MultiPolygon,
  Polygon,
} from 'geojson';

export type Coordinate = [number, number];

export type ActivityIds = Array<number> | [];

// Check for units environment variable
const IS_IMPERIAL = import.meta.env.VITE_USE_IMPERIAL === 'true';
export const M_TO_DIST = IS_IMPERIAL ? 1609.344 : 1000; // Meters to Mi or Km
export const M_TO_ELEV = IS_IMPERIAL ? 3.28084 : 1; // Meters to Feet or Meters
export const DIST_UNIT = IS_IMPERIAL ? 'mi' : 'km'; // Label
export const ELEV_UNIT = IS_IMPERIAL ? 'ft' : 'm'; // Label

export interface Activity {
  activity_id: number;
  name: string;
  distance: number;
  moving_time: string;
  type: string;
  start_date_local: string;
  // the start's address, cut to its cities, province or state, and country
  // (src/utils/shortAddress.ts)
  location_country?: string | null;
  summary_polyline?: string | null;
  // where the recording broke off (a bus ride, lost GPS): the indices of
  // the route's points it breaks after (sync/route_gaps.py)
  gaps?: number[];
  // has a route, loaded or not yet (see src/hooks/useRoutes.ts)
  has_route?: boolean;
  average_heartrate?: number | null;
  elevation_gain: number | null;
  average_speed: number;
  // the bike picked on strava, when one was (src/utils/bikes.ts)
  bike_id?: number;
  // the city and province or US state it starts in, when its address can't
  // give them: abroad, or an address in China that names no city
  // (src/utils/startCity.ts, added by vite.config.ts)
  start_city?: string;
  start_province?: string;
  // a route through more than one city in China: the metres of its
  // distance inside each (src/utils/routeCities.ts, added by vite.config.ts)
  city_distances?: Record<string, number>;
}

// True when the activity has a GPS route we can draw on the map, also while
// the route itself is still loading.
const hasRoute = (activity: Activity): boolean =>
  !!activity.summary_polyline || !!activity.has_route;

// An open activity is in the address as /activities/<id>. activityPath is
// that path for the router, whose basename adds the site's base path;
// activityUrl is the whole address for history.pushState, with the base
// path and the page's ?lang=. With none open the address names the year,
// /2019 (rememberYear.ts).
const activityPath = (activityId: number) => `/activities/${activityId}`;
const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '');
const activityUrl = (activityId: number) =>
  `${BASE_PATH}${activityPath(activityId)}${window.location.search}`;

const withoutBase = (pathname: string, base: string) =>
  pathname.startsWith(base) ? pathname.slice(base.length) : pathname;

// The activity an address names: /activities/<id>, or the hash of an older
// link (#activity_<id>, and #run_<id> before that), which still opens it.
const activityIdFromAddress = (
  pathname: string,
  hash: string,
  base: string = BASE_PATH
): number | null => {
  const match =
    /^\/activities\/(\d+)\/?$/.exec(withoutBase(pathname, base)) ??
    /^#(?:activity|run)_(\d+)$/.exec(hash);
  return match ? Number(match[1]) : null;
};

// the map page's addresses: /, a year's (/2019, /all) and
// /activities/<id> (the router's pathname has no base path: pass '')
const isMapPath = (pathname: string, base: string = BASE_PATH) => {
  const path = withoutBase(pathname, base);
  return isYearPath(path, '') || /^\/activities\/[^/]+\/?$/.test(path);
};

// A new history entry for an address the map page writes itself, outside
// the router. It carries the router's state of the current entry, its key
// above all: the router reads the key back on Back / Forward, and a new key
// would remake the map page (see MapPage in main.tsx).
const pushMapAddress = (url: string) => {
  const now = window.history.state as {
    usr?: unknown;
    key?: string;
    idx?: number;
  } | null;
  const state = now
    ? { usr: now.usr ?? null, key: now.key, idx: now.idx }
    : null;
  window.history.pushState(state, '', url);
};

// Open an activity on the map page from a link on that page, as Back /
// Forward would: the page reads the new address on popstate.
const goToActivity = (activityId: number) => {
  pushMapAddress(activityUrl(activityId));
  window.dispatchEvent(new PopStateEvent('popstate'));
};

// Indoor sport or a no-GPS recording of an outdoor sport (treadmill run, ...).
const isIndoorActivity = (activity: Activity): boolean =>
  INDOOR_TYPES.has(activity.type) || !hasRoute(activity);

const emojiForType = (type: string): string => TYPE_EMOJI[type] ?? '💪';

// "1h 23min" / "45min" / "30s"

const convertMovingTime2Sec = (moving_time: string): number => {
  if (!moving_time) {
    return 0;
  }
  // moving_time : '2 days, 12:34:56' or '12:34:56';
  const splits = moving_time.split(', ');
  const days = splits.length == 2 ? parseInt(splits[0]) : 0;
  const time = splits.splice(-1)[0];
  const [hours, minutes, seconds] = time.split(':').map(Number);
  const totalSeconds = ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
  return totalSeconds;
};

const extractCities = (str: string): string[] => {
  const locations = [];
  let match;
  const pattern = /([\u4e00-\u9fa5]{2,}(市|自治州|特别行政区|盟|地区))/g;
  while ((match = pattern.exec(str)) !== null) {
    locations.push(match[0]);
  }

  return locations;
};

const extractCoordinate = (str: string): [number, number] | null => {
  const pattern = /'latitude': ([-]?\d+\.\d+).*?'longitude': ([-]?\d+\.\d+)/;
  const match = str.match(pattern);

  if (match) {
    const latitude = parseFloat(match[1]);
    const longitude = parseFloat(match[2]);
    return [longitude, latitude];
  }

  return null;
};

const cities = chinaCities.map((c) => c.name);

// a country by the one Chinese name the maps light it by, whichever form an
// activity's address writes it in (美利坚合众国, 美国;美國 → 美国)
const standardizeCountryName = (country: string): string => {
  for (const [pattern, standardName] of COUNTRY_STANDARDIZATION) {
    if (country.includes(pattern)) return standardName;
  }
  return country;
};

const locationCache = new Map<number, ReturnType<typeof locationForActivity>>();
const locationForActivity = (
  activity: Activity
): {
  country: string;
  province: string;
  city: string;
  coordinate: [number, number] | null;
} => {
  if (locationCache.has(activity.activity_id)) {
    return locationCache.get(activity.activity_id)!;
  }
  const location = activity.location_country;
  let [city, province, country] = ['', '', ''];
  let coordinate = null;
  if (location) {
    // China's prefecture-level city and province, from the address
    const cityMatch = extractCities(location);
    const provinceMatch = location.match(/[\u4e00-\u9fa5]{2,}(省|自治区)/);

    if (cityMatch) {
      city = cities.find((value) => cityMatch.includes(value)) as string;

      if (!city) {
        city = '';
      }
    }
    if (provinceMatch) {
      // Only set province if it's in China
      if (location.includes('中国')) {
        [province] = provinceMatch;
        // try to extract city coord from location_country info
        coordinate = extractCoordinate(location);
      }
    }
    const l = location.split(',');
    // or to handle keep location format
    let countryMatch = l[l.length - 1].match(
      /[\u4e00-\u9fa5].*[\u4e00-\u9fa5]/
    );
    if (!countryMatch && l.length >= 3) {
      countryMatch = l[2].match(/[\u4e00-\u9fa5].*[\u4e00-\u9fa5]/);
    }
    if (countryMatch) {
      [country] = countryMatch;
    }
  }
  // a municipality is a province, and one city: 上海市
  if (MUNICIPALITY_CITIES_ARR.includes(city)) province = city;
  // abroad, the city of the travel page's place nearest the start, and in
  // the US the state, which counts with China's provinces; in China, where
  // the address names no city, the city and province the start lies in
  if (activity.start_city) city = activity.start_city;
  if (activity.start_province) province = activity.start_province;

  const r = { country, province, city, coordinate };
  locationCache.set(activity.activity_id, r);
  return r;
};

const pathForActivity = (activity: Activity): Coordinate[] => {
  try {
    if (!activity.summary_polyline) {
      return [];
    }
    const c = mapboxPolyline.decode(activity.summary_polyline);
    // reverse lat long for mapbox
    c.forEach((arr) => {
      [arr[0], arr[1]] = !NEED_FIX_MAP
        ? [arr[1], arr[0]]
        : gcoord.transform([arr[1], arr[0]], gcoord.GCJ02, gcoord.WGS84);
    });
    // use the city's coordinate instead if the route is incomplete
    if (c.length === 2 && String(c[0]) === String(c[1])) {
      const { coordinate } = locationForActivity(activity);
      if (coordinate?.[0] && coordinate?.[1]) {
        return [coordinate, coordinate];
      }
    }
    return c;
  } catch (_err) {
    return [];
  }
};

// The route as drawn: the pieces between its recording gaps, not a
// straight line across each. A piece of one point draws nothing.
const piecesOf = (
  points: Coordinate[],
  gaps?: number[] | null
): Coordinate[][] => {
  if (!gaps?.length) return [points];
  const pieces: Coordinate[][] = [];
  let from = 0;
  for (const gap of gaps.toSorted((a, b) => a - b)) {
    if (gap < from || gap >= points.length - 1) continue;
    pieces.push(points.slice(from, gap + 1));
    from = gap + 1;
  }
  pieces.push(points.slice(from));
  return pieces.filter((piece) => piece.length > 1);
};

const geoJsonForActivities = (
  activities: Activity[]
): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: activities.map((activity, i) => {
    const points = pathForActivity(activity);
    const color = colorFromType(activity.type);
    return {
      type: 'Feature',
      properties: {
        color: color,
        type: activity.type,
        // tells a click on the map which activities it hit
        activity_id: activity.activity_id,
        // the year animation draws the routes up to an index
        i,
        ...(activity.gaps?.length ? { gaps: activity.gaps } : {}),
      },
      geometry: {
        type: 'LineString',
        coordinates: points,
      },
      name: activity.name,
    };
  }),
});

// re-read the theme-dependent route colours without decoding the polylines again
const recolorGeoData = (
  geoData: FeatureCollection<LineString>
): FeatureCollection<LineString> => ({
  ...geoData,
  features: geoData.features.map((feature) => ({
    ...feature,
    properties: {
      ...feature.properties,
      color: colorFromType(feature.properties?.type),
    },
  })),
});

/** A route's or region's shape. */
export type RegionGeometry = LineString | Polygon | MultiPolygon;

const titleForType = (type: string): string => {
  switch (type) {
    case 'Run':
      return SPORT_TITLES.RUN_TITLE;
    case 'Full Marathon':
      return SPORT_TITLES.FULL_MARATHON_RUN_TITLE;
    case 'Half Marathon':
      return SPORT_TITLES.HALF_MARATHON_RUN_TITLE;
    case 'Trail Run':
      return SPORT_TITLES.TRAIL_RUN_TITLE;
    case 'Treadmill Run':
      return SPORT_TITLES.RUN_TREADMILL_TITLE;
    case 'Ride':
      return SPORT_TITLES.RIDE_TITLE;
    case 'Indoor Ride':
      return SPORT_TITLES.INDOOR_RIDE_TITLE;
    case 'EBikeRide':
      return SPORT_TITLES.EBIKE_RIDE_TITLE;
    case 'VirtualRide':
      return SPORT_TITLES.VIRTUAL_RIDE_TITLE;
    case 'Walk':
      return SPORT_TITLES.WALK_TITLE;
    case 'Hike':
      return SPORT_TITLES.HIKE_TITLE;
    case 'Rowing':
      return SPORT_TITLES.ROWING_TITLE;
    case 'Swim':
      return SPORT_TITLES.SWIM_TITLE;
    case 'RoadTrip':
      return SPORT_TITLES.ROAD_TRIP_TITLE;
    case 'Flight':
      return SPORT_TITLES.FLIGHT_TITLE;
    case 'Kayaking':
      return SPORT_TITLES.KAYAKING_TITLE;
    case 'Snowboard':
      return SPORT_TITLES.SNOWBOARD_TITLE;
    case 'BackcountrySki':
      return SPORT_TITLES.BACKCOUNTRY_SKI_TITLE;
    case 'Ski':
      return SPORT_TITLES.SKI_TITLE;
    case 'Workout':
      return SPORT_TITLES.WORKOUT_TITLE;
    case 'Weight Training':
      return SPORT_TITLES.WEIGHT_TRAINING_TITLE;
    case 'Badminton':
      return SPORT_TITLES.BADMINTON_TITLE;
    case 'Table Tennis':
      return SPORT_TITLES.TABLE_TENNIS_TITLE;
    case 'Tennis':
      return SPORT_TITLES.TENNIS_TITLE;
    case 'Pickleball':
      return SPORT_TITLES.PICKLEBALL_TITLE;
    case 'Squash':
      return SPORT_TITLES.SQUASH_TITLE;
    case 'Basketball':
      return SPORT_TITLES.BASKETBALL_TITLE;
    case 'Soccer':
      return SPORT_TITLES.SOCCER_TITLE;
    case 'Yoga':
      return SPORT_TITLES.YOGA_TITLE;
    case 'HIIT':
      return SPORT_TITLES.HIIT_TITLE;
    case 'Elliptical':
      return SPORT_TITLES.ELLIPTICAL_TITLE;
    default:
      return SPORT_TITLES.RUN_TITLE;
  }
};

// English plurals only for sports counted as sessions ("3 Rides"); the rest
// read as "3 Table Tennis", "2 Yoga"
const COUNTABLE_TYPES = new Set([
  'Run',
  'Trail Run',
  'Treadmill Run',
  'Ride',
  'EBikeRide',
  'Indoor Ride',
  'VirtualRide',
  'Walk',
  'Hike',
  'Swim',
  'Workout',
  'RoadTrip',
  'Flight',
  'Full Marathon',
  'Half Marathon',
]);

// Display name for a raw activity type in the interface language. Unlike
// `titleForType` it keeps an unmapped type readable instead of calling it a
// run; pass `count` to pluralise (English only).
const labelForType = (type: string, count = 1): string => {
  const label =
    type in TYPES_MAPPING
      ? TYPES_MAPPING[type as keyof typeof TYPES_MAPPING]
      : type;
  if (IS_CHINESE || count === 1 || !COUNTABLE_TYPES.has(type)) return label;
  return `${label}s`;
};

const typeForActivity = (activity: Activity): string => {
  const type = activity.type;
  const distance = activity.distance / 1000;
  switch (type) {
    case 'Run':
      if (distance >= 40) {
        return 'Full Marathon';
      } else if (distance > 20) {
        return 'Half Marathon';
      }
      return 'Run';
    case 'Trail Run':
      if (distance >= 40) {
        return 'Full Marathon';
      } else if (distance > 20) {
        return 'Half Marathon';
      }
      return 'Trail Run';
    default:
      return type;
  }
};

const titleForActivity = (activity: Activity): string => {
  const type = activity.type;
  if (RICH_TITLE) {
    // 1. try to use user defined name
    if (activity.name != '') {
      return activity.name;
    }
    // 2. try to use location+type if the location is available, eg. 'Shanghai Run'
    const { city } = locationForActivity(activity);
    const activity_sport = titleForType(typeForActivity(activity));
    if (city && city.length > 0 && activity_sport.length > 0) {
      return `${city} ${activity_sport}`;
    }
  }
  // 3. use time+length if location or type is not available
  if (type == 'Run' || type == 'Trail Run') {
    const runDistance = activity.distance / 1000;
    if (runDistance >= 40) {
      return SPORT_TITLES.FULL_MARATHON_RUN_TITLE;
    } else if (runDistance > 20) {
      return SPORT_TITLES.HALF_MARATHON_RUN_TITLE;
    }
  }
  return titleForType(type);
};

const colorFromType = (type: string): string => {
  switch (type) {
    case 'Run':
    case 'Treadmill Run':
      return getRuntimeSingleColor(RUN_COLOR);
    case 'Trail Run':
      return getRuntimeSingleColor(TRAIL_RUN_COLOR);
    case 'Ride':
    case 'Indoor Ride':
      return getRuntimeSingleColor(RIDE_COLOR);
    case 'EBikeRide':
      return getRuntimeSingleColor(EBIKE_RIDE_COLOR);
    case 'VirtualRide':
      return getRuntimeSingleColor(VIRTUAL_RIDE_COLOR);
    case 'Walk':
      return getRuntimeSingleColor(WALK_COLOR);
    case 'Hike':
      return getRuntimeSingleColor(HIKE_COLOR);
    case 'Rowing':
      return getRuntimeSingleColor(ROWING_COLOR);
    case 'Swim':
      return getRuntimeSingleColor(SWIM_COLOR);
    case 'RoadTrip':
      return getRuntimeSingleColor(ROAD_TRIP_COLOR);
    case 'Flight':
      return getRuntimeSingleColor(FLIGHT_COLOR);
    case 'Kayaking':
      return getRuntimeSingleColor(KAYAKING_COLOR);
    case 'Snowboard':
    case 'Ski':
    case 'BackcountrySki':
      return getRuntimeSingleColor(SNOWBOARD_COLOR);
    case 'Badminton':
    case 'Table Tennis':
    case 'Tennis':
    case 'Pickleball':
    case 'Squash':
      return getRuntimeSingleColor(RACKET_COLOR);
    case 'Workout':
    case 'Weight Training':
    case 'Yoga':
    case 'HIIT':
    case 'Elliptical':
      return getRuntimeSingleColor(GYM_COLOR);
    case 'Basketball':
    case 'Soccer':
      return getRuntimeSingleColor(BALL_COLOR);
    default:
      return getRuntimeSingleColor();
  }
};

export interface IViewState {
  longitude?: number;
  latitude?: number;
  zoom?: number;
  bearing?: number;
  pitch?: number;
  // room kept clear at the map's sides; the middle of the view is the
  // middle of what is left
  padding?: MapPadding;
}

// routes starting further than this from the busiest start point are left
// out of the initial view, so a trip abroad doesn't zoom a whole year out
const HOME_RADIUS_KM = 50;

// equirectangular approximation; plenty for "is this within 50 km"
const KM_PER_DEGREE = 111.32;
const distanceKm = ([lon1, lat1]: Coordinate, [lon2, lat2]: Coordinate) => {
  const x = (lon1 - lon2) * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(x, lat1 - lat2) * KM_PER_DEGREE;
};

/**
 * The start with the most starts within HOME_RADIUS_KM (itself included),
 * the first of them on a tie. Every pair is measured once, starts in the
 * same place once with their count, and only pairs near enough north to
 * south: all years together may have thousands of starts, most of them in
 * one band of latitude, and a loop over every pair held up the page each
 * time 全部 was picked.
 */
export const densestStart = (starts: Coordinate[]): Coordinate => {
  const index = new Map<string, number>();
  const lons: number[] = [];
  const lats: number[] = [];
  const count: number[] = [];
  const at = starts.map(([lon, lat]) => {
    const key = `${lon},${lat}`;
    let i = index.get(key);
    if (i === undefined) {
      i = lons.length;
      index.set(key, i);
      lons.push(lon);
      lats.push(lat);
      count.push(0);
    }
    count[i]++;
    return i;
  });
  const alone = count.slice();
  const byLat = lons.map((_, i) => i).sort((i, j) => lats[i] - lats[j]);
  const latRange = HOME_RADIUS_KM / KM_PER_DEGREE;
  // distanceKm, squared and in degrees
  const within = latRange * latRange;
  for (let a = 0; a < byLat.length; a++) {
    const i = byLat[a];
    for (let b = a + 1; b < byLat.length; b++) {
      const j = byLat[b];
      const dy = lats[j] - lats[i];
      if (dy > latRange) break;
      const dx =
        (lons[i] - lons[j]) *
        Math.cos(((lats[i] + lats[j]) / 2) * (Math.PI / 180));
      if (dx * dx + dy * dy <= within) {
        count[i] += alone[j];
        count[j] += alone[i];
      }
    }
  }
  let best = 0;
  starts.forEach((start, k) => {
    if (count[at[k]] > count[at[best]]) best = k;
  });
  return starts[best];
};

interface MapSize {
  width: number;
  height: number;
}

export interface MapPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const NO_PADDING: MapPadding = { top: 0, bottom: 0, left: 0, right: 0 };

// from this width up, the panel floats over the left of a map that fills
// the screen (Tailwind's lg and xl, and --panel-w in src/styles/index.css)
const WIDE = 1024;
const guessedPanelRight = () =>
  window.innerWidth >= WIDE ? 12 + (window.innerWidth >= 1280 ? 480 : 440) : 0;

/**
 * The part of the map that shows, so views are fitted to it: the map fills
 * #map-container, and on a wide screen the panel (#map-panel) floats over
 * its left side. `padding` is the room the panel takes, which the camera
 * keeps clear (the middle of a view is the middle of what is left), and
 * `size` is what is left. In full screen the map has no panel over it.
 * Before the page is laid out, a guess from the window.
 */
const getMapFrame = (): { size: MapSize; padding: MapPadding } => {
  const container = document.getElementById('map-container');
  const panel = document.getElementById('map-panel');
  if (!container || !panel) {
    const left = guessedPanelRight();
    return {
      size: {
        width: window.innerWidth - left,
        height: left ? window.innerHeight : window.innerHeight / 2,
      },
      padding: { ...NO_PADDING, left },
    };
  }
  // where the panel is laid out, not where a transform has moved it (the
  // opening slides it in); none under a map in full screen, the browser's
  // or one filling the page (a touch screen's)
  const left =
    getComputedStyle(panel).position === 'absolute' &&
    !document.fullscreenElement &&
    !container.querySelector('[data-fills-page]')
      ? panel.offsetLeft + panel.offsetWidth
      : 0;
  return {
    size: {
      width: Math.max(1, container.clientWidth - left),
      height: container.clientHeight || window.innerHeight / 2,
    },
    padding: { ...NO_PADDING, left },
  };
};

// Initial view for a set of routes (newest first): fit the routes in one
// area. `densest` picks the area with the most route starts; `latest` the
// area around the newest route, so it (whole) and its neighbourhood are on
// screen. A single route is fitted on its own, with generous padding.
// The room around routes fitted to a map of `size`: in proportion to the
// map, so a phone's map isn't mostly margin, plus room for what's laid over
// the map: the caption along the top (and under a single route's caption,
// the panel of what colours it), the map controls down the right, the logo
// along the bottom.
export const fitPadding = (size: MapSize, single: boolean) => {
  const pad = Math.min(size.width, size.height) * (single ? 0.15 : 0.05);
  return {
    top: single ? Math.max(pad + 40, 140) : pad + 40,
    bottom: pad + 30,
    left: pad,
    right: pad + 40,
  };
};

// The closest a single route is fitted: a walk of a few hundred metres fills
// the map at about this, buildings and streets still around it. A route
// whose GPS barely moved (a treadmill, a walk indoors) would go on to a
// pavement slab.
export const ROUTE_MAX_ZOOM = 17;

const getBoundsForGeoData = (
  geoData: FeatureCollection<LineString>,
  size: MapSize,
  anchor: 'densest' | 'latest' | 'all' = 'densest'
): IViewState => {
  const routes = geoData.features
    .map((f) => f.geometry.coordinates as Coordinate[])
    .filter((coordinates) => coordinates.length);
  if (routes.length === 0) {
    return { longitude: 20, latitude: 20, zoom: 3, bearing: 0 };
  }

  let cluster = routes;
  // around the busiest start, or the newest; 'all' takes every route
  if (routes.length > 1 && anchor !== 'all') {
    const starts = routes.map((r) => r[0]);
    // the busiest place, or the newest route's start
    const center = anchor === 'densest' ? densestStart(starts) : starts[0];
    const near = routes.filter(
      (r) => distanceKm(r[0], center) <= HOME_RADIUS_KM
    );
    if (near.length) cluster = near;
  }

  // fit the central 90% of the points, so one long ride out of town doesn't
  // shrink everything else into a corner (a single route is fitted whole).
  // Typed arrays sort numbers natively, several times faster than an array
  // with a comparator: tens of thousands of points for all years together.
  const count = cluster.reduce((n, route) => n + route.length, 0);
  const lons = new Float64Array(count);
  const lats = new Float64Array(count);
  let i = 0;
  for (const route of cluster) {
    for (const [lon, lat] of route) {
      lons[i] = lon;
      lats[i++] = lat;
    }
  }
  lons.sort();
  lats.sort();
  // a city picked is fitted whole: its few routes, one of them long, would
  // lose a short one to the trim
  const trim = routes.length === 1 || anchor === 'all' ? 0 : 0.05;
  const at = (sorted: Float64Array, q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  let [minLon, maxLon] = [at(lons, trim), at(lons, 1 - trim)];
  let [minLat, maxLat] = [at(lats, trim), at(lats, 1 - trim)];
  // the trim would cut the far end off the newest route, the one this view
  // is opened for, so it is always fitted whole
  if (anchor === 'latest') {
    for (const [lon, lat] of routes[0]) {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
  }
  // a single point (or a route that never moved) has no extent to fit
  if (maxLon - minLon < 1e-6 && maxLat - minLat < 1e-6) {
    return { longitude: minLon, latitude: minLat, zoom: 9, bearing: 0 };
  }

  const { longitude, latitude, zoom } = new WebMercatorViewport(size).fitBounds(
    [
      [minLon, minLat],
      [maxLon, maxLat],
    ],
    { padding: fitPadding(size, routes.length === 1) }
  );
  // several routes: stop at neighbourhood level so there's context around a
  // tight cluster (e.g. walks around one park); one route may go closer.
  // North up: a flight along a route leaves the map turned its way.
  return {
    longitude,
    latitude,
    zoom: Math.min(zoom, routes.length === 1 ? ROUTE_MAX_ZOOM : 13),
    bearing: 0,
  };
};

const filterYearActivities = (activity: Activity, year: string) => {
  if (activity && activity.start_date_local) {
    return activity.start_date_local.slice(0, 4) === year;
  }
  return false;
};

// where an activity starts, as its details show it: the city alone, in
// China 杭州 or 上海, abroad Boston; no city, no line
const placeLine = (activity: Activity): string => {
  const { city } = locationForActivity(activity);
  return city && cityName(city);
};

// the activities that start in a city or, in China, pass through it
const filterCityActivities = (activity: Activity, city: string) =>
  locationForActivity(activity).city === city ||
  !!activity.city_distances?.[city];

// the place an activity starts in, as 足迹 names it (locationForActivity)
const startPlace = (activity: Activity): string | null => {
  const { city } = locationForActivity(activity);
  return city.length > 1 ? city : null;
};

// The city with the most of the activities, counted as 足迹 counts them: in
// every city in China a route passes through, else where it starts. A year
// or another filter is shown on it, every route it keeps whole, as picking
// the city would show it.
const mainCity = (activities: Activity[]): string | null => {
  const counts = new Map<string, number>();
  for (const activity of activities) {
    const start = startPlace(activity);
    const cities = activity.city_distances
      ? Object.keys(activity.city_distances)
      : start
        ? [start]
        : [];
    for (const name of cities) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  let main: string | null = null;
  let most = 0;
  for (const [name, count] of counts)
    if (count > most) [main, most] = [name, count];
  return main;
};

// the part of an activity's distance inside a city, when one is picked: a
// route through more than one city in China has a share in each
const distanceIn = (activity: Activity, city: string | null) =>
  (city ? activity.city_distances?.[city] : undefined) ??
  activity.distance ??
  0;
const filterTypeActivities = (activity: Activity, type: string) => {
  switch (type) {
    case 'Full Marathon':
      return (
        (activity.type === 'Run' || activity.type === 'Trail Run') &&
        activity.distance > 40000
      );
    case 'Half Marathon':
      return (
        (activity.type === 'Run' || activity.type === 'Trail Run') &&
        activity.distance < 40000 &&
        activity.distance > 20000
      );
    default:
      return activity.type === type;
  }
};

const sortDateFunc = (a: Activity, b: Activity) => {
  return (
    new Date(b.start_date_local.replace(' ', 'T')).getTime() -
    new Date(a.start_date_local.replace(' ', 'T')).getTime()
  );
};

const getMapStyle = (vendor: string, styleName: string, token: string) => {
  const style = getVendorStyles(vendor)?.[styleName];
  if (!style) {
    return MAP_TILE_STYLES.default;
  }
  if (vendor === 'maptiler' || vendor === 'stadiamaps') {
    return style + token;
  }
  return style;
};

const isTouchDevice = () => {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.innerWidth <= 768
  ); // Consider small screens as touch devices
};

export {
  hasRoute,
  activityPath,
  activityUrl,
  activityIdFromAddress,
  isMapPath,
  pushMapAddress,
  goToActivity,
  isIndoorActivity,
  emojiForType,
  locationForActivity,
  standardizeCountryName,
  pathForActivity,
  piecesOf,
  geoJsonForActivities,
  recolorGeoData,
  titleForActivity,
  typeForActivity,
  labelForType,
  filterYearActivities,
  filterCityActivities,
  startPlace,
  mainCity,
  distanceIn,
  placeLine,
  sortDateFunc,
  getBoundsForGeoData,
  getMapFrame,
  filterTypeActivities,
  colorFromType,
  convertMovingTime2Sec,
  getMapStyle,
  isTouchDevice,
};
