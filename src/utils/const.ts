// Constants
import { MAPBOX_TOKEN as SITE_TOKEN } from '@/static/site';

// The token is the one in src/static/site.ts, unless the build is given
// another as VITE_MAPBOX_TOKEN: a site whose repository is public (the
// template's demo) keeps its token out of the repository that way.
const MAPBOX_TOKEN: string =
  (import.meta.env.VITE_MAPBOX_TOKEN as string | undefined) || SITE_TOKEN;

const MUNICIPALITY_CITIES_ARR = [
  '北京市',
  '上海市',
  '天津市',
  '重庆市',
  '香港特别行政区',
  '澳门特别行政区',
];

// styling: set to `true` if you want dash-line route
const USE_DASH_LINE = false;
// styling: route line opacity: [0, 1]
const LINE_OPACITY = 0.8;
//set to `false` if you want to hide the road label characters
const ROAD_LABEL_DISPLAY = true;
// updated on 2024/11/17: privacy mode is set to true by default
//set to `true` if you want to display only the routes without showing the map.
const PRIVACY_MODE = false;
// updated on 2024/11/17: lights are turned off by default
//set to `false` if you want to make light off as default, only effect when `PRIVACY_MODE` = false
const LIGHTS_ON = true;
//set to `true` if you want to show the 'Elevation Gain' column
const SHOW_ELEVATION_GAIN = true;
// richer title for the activity types (like garmin style)
const RICH_TITLE = true;

// The interface is Chinese for every visitor; ?lang=en in the URL switches it
// to English.
const detectChinese = (): boolean => {
  if (typeof window === 'undefined') return true;
  const override = new URLSearchParams(window.location.search).get('lang');
  return !override || /^zh/i.test(override);
};
const IS_CHINESE = detectChinese();

// pick the string for the interface language
const t = (zh: string, en: string): string => (IS_CHINESE ? zh : en);
const FULL_MARATHON_RUN_TITLE = IS_CHINESE ? '全程马拉松' : 'Full Marathon';
const HALF_MARATHON_RUN_TITLE = IS_CHINESE ? '半程马拉松' : 'Half Marathon';
const RUN_TITLE = IS_CHINESE ? '跑步' : 'Run';
const TRAIL_RUN_TITLE = IS_CHINESE ? '越野跑' : 'Trail Run';
const SWIM_TITLE = IS_CHINESE ? '游泳' : 'Swim';
const RIDE_TITLE = IS_CHINESE ? '骑行' : 'Ride';
const INDOOR_RIDE_TITLE = IS_CHINESE ? '室内骑行' : 'Indoor Ride';
const EBIKE_RIDE_TITLE = IS_CHINESE ? '电动车骑行' : 'E-Bike Ride';
const VIRTUAL_RIDE_TITLE = IS_CHINESE ? '虚拟骑行' : 'Virtual Ride';
// two types, as on Strava and on the watch: a walk is any walking about, a
// hike a route out in nature (a trail, a mountain, a scenic area's paths)
const WALK_TITLE = IS_CHINESE ? '步行' : 'Walk';
const HIKE_TITLE = IS_CHINESE ? '徒步' : 'Hike';
const ROWING_TITLE = IS_CHINESE ? '划船' : 'Rowing';
const KAYAKING_TITLE = IS_CHINESE ? '皮划艇' : 'Kayaking';
const SNOWBOARD_TITLE = IS_CHINESE ? '单板滑雪' : 'Snowboard';
const SKI_TITLE = IS_CHINESE ? '双板滑雪' : 'Ski';
const BACKCOUNTRY_SKI_TITLE = IS_CHINESE ? '野外滑雪' : 'Backcountry Ski';
const ROAD_TRIP_TITLE = IS_CHINESE ? '自驾' : 'Road Trip';
const FLIGHT_TITLE = IS_CHINESE ? '飞行' : 'Flight';
const RUN_TREADMILL_TITLE = IS_CHINESE ? '跑步机' : 'Treadmill Run';
const WORKOUT_TITLE = IS_CHINESE ? '健身' : 'Workout';
const WEIGHT_TRAINING_TITLE = IS_CHINESE ? '力量训练' : 'Weight Training';
const BADMINTON_TITLE = IS_CHINESE ? '羽毛球' : 'Badminton';
const TABLE_TENNIS_TITLE = IS_CHINESE ? '乒乓球' : 'Table Tennis';
const TENNIS_TITLE = IS_CHINESE ? '网球' : 'Tennis';
const PICKLEBALL_TITLE = IS_CHINESE ? '匹克球' : 'Pickleball';
const SQUASH_TITLE = IS_CHINESE ? '壁球' : 'Squash';
const BASKETBALL_TITLE = IS_CHINESE ? '篮球' : 'Basketball';
const SOCCER_TITLE = IS_CHINESE ? '足球' : 'Soccer';
const YOGA_TITLE = IS_CHINESE ? '瑜伽' : 'Yoga';
const HIIT_TITLE = IS_CHINESE ? '高强度间歇' : 'HIIT';
const ELLIPTICAL_TITLE = IS_CHINESE ? '椭圆机' : 'Elliptical';
const LOADING_TEXT = IS_CHINESE ? '加载中...' : 'Loading...';

const SPORT_TITLES = {
  FULL_MARATHON_RUN_TITLE,
  HALF_MARATHON_RUN_TITLE,
  RUN_TITLE,
  TRAIL_RUN_TITLE,

  SWIM_TITLE,
  RIDE_TITLE,
  INDOOR_RIDE_TITLE,
  EBIKE_RIDE_TITLE,
  VIRTUAL_RIDE_TITLE,
  WALK_TITLE,
  HIKE_TITLE,
  ROWING_TITLE,
  KAYAKING_TITLE,
  SNOWBOARD_TITLE,
  SKI_TITLE,
  BACKCOUNTRY_SKI_TITLE,
  ROAD_TRIP_TITLE,
  FLIGHT_TITLE,
  RUN_TREADMILL_TITLE,
  WORKOUT_TITLE,
  WEIGHT_TRAINING_TITLE,
  BADMINTON_TITLE,
  TABLE_TENNIS_TITLE,
  TENNIS_TITLE,
  PICKLEBALL_TITLE,
  SQUASH_TITLE,
  BASKETBALL_TITLE,
  SOCCER_TITLE,
  YOGA_TITLE,
  HIIT_TITLE,
  ELLIPTICAL_TITLE,
};

const TYPES_MAPPING = {
  'Full Marathon': SPORT_TITLES.FULL_MARATHON_RUN_TITLE,
  'Half Marathon': SPORT_TITLES.HALF_MARATHON_RUN_TITLE,
  Run: SPORT_TITLES.RUN_TITLE,
  'Trail Run': SPORT_TITLES.TRAIL_RUN_TITLE,
  Swim: SPORT_TITLES.SWIM_TITLE,
  Ride: SPORT_TITLES.RIDE_TITLE,
  EBikeRide: SPORT_TITLES.EBIKE_RIDE_TITLE,
  VirtualRide: SPORT_TITLES.VIRTUAL_RIDE_TITLE,
  'Indoor Ride': SPORT_TITLES.INDOOR_RIDE_TITLE,
  Walk: SPORT_TITLES.WALK_TITLE,
  Hike: SPORT_TITLES.HIKE_TITLE,
  Rowing: SPORT_TITLES.ROWING_TITLE,
  Kayaking: SPORT_TITLES.KAYAKING_TITLE,
  Snowboard: SPORT_TITLES.SNOWBOARD_TITLE,
  Ski: SPORT_TITLES.SKI_TITLE,
  RoadTrip: SPORT_TITLES.ROAD_TRIP_TITLE,
  Flight: SPORT_TITLES.FLIGHT_TITLE,
  'Treadmill Run': SPORT_TITLES.RUN_TREADMILL_TITLE,
  Workout: SPORT_TITLES.WORKOUT_TITLE,
  'Weight Training': SPORT_TITLES.WEIGHT_TRAINING_TITLE,
  Badminton: SPORT_TITLES.BADMINTON_TITLE,
  'Table Tennis': SPORT_TITLES.TABLE_TENNIS_TITLE,
  Tennis: SPORT_TITLES.TENNIS_TITLE,
  Pickleball: SPORT_TITLES.PICKLEBALL_TITLE,
  Squash: SPORT_TITLES.SQUASH_TITLE,
  Basketball: SPORT_TITLES.BASKETBALL_TITLE,
  Soccer: SPORT_TITLES.SOCCER_TITLE,
  Yoga: SPORT_TITLES.YOGA_TITLE,
  HIIT: SPORT_TITLES.HIIT_TITLE,
  Elliptical: SPORT_TITLES.ELLIPTICAL_TITLE,
};

export {
  t,
  MAPBOX_TOKEN,
  MUNICIPALITY_CITIES_ARR,
  IS_CHINESE,
  ROAD_LABEL_DISPLAY,
  SPORT_TITLES,
  USE_DASH_LINE,
  LINE_OPACITY,
  PRIVACY_MODE,
  LIGHTS_ON,
  SHOW_ELEVATION_GAIN,
  RICH_TITLE,
  TYPES_MAPPING,
  LOADING_TEXT,
};

// Activity-type palette. Each entry is [dark theme, light theme]; the dark
// values sit around the same lightness so no type shouts over the others,
// and the light values are darkened for contrast on a pale map.
const blue = ['#60a5fa', '#1d4ed8'];
// green, not emerald: emerald-700 is a dull blue-green, and its routes read
// close to Ride blue where the two overlap. Green-600 on light is lighter
// than blue-700 as well as greener, so the two differ in two ways.
const green = ['#4ade80', '#16a34a'];
const rose = ['#fb7185', '#e11d48'];
const violet = ['#a78bfa', '#7c3aed'];
const sky = ['#38bdf8', '#0284c7'];
const cyan = ['#22d3ee', '#0e7490'];
const purple = ['#c084fc', '#9333ea'];
const red = ['#f87171', '#dc2626'];
const slate = ['#94a3b8', '#64748b'];
// yellow, not lime: lime reads as the same green as Walk in a small dot
const yellow = ['#facc15', '#ca8a04'];
// between purple and fuchsia, where the hue is as far from Ride blue as from
// Run rose (OKLab ΔE 18 from each on the dark map, 24 on the light one):
// purple itself is 14 from the blue on the dark map
const orchid = ['#d97dfa', '#b529d9'];
// a warm grey for the sports there are few of. Not slate: a blue-grey, 11 from
// Ride blue on the dark map, where this is 15
const stone = ['#a8a29e', '#78716c'];

// If your map has an offset please change this line
// issues #92 and #198
export const NEED_FIX_MAP = false;
// brand accent, per theme; must match --color-accent in src/styles/index.css.
// The selected route and the visited provinces / countries are drawn in it.
export const MAIN_COLOR = '#ff7a3d';
const MAIN_COLOR_LIGHT = '#e8590c';

// where an open route starts and ends: a dot, ringed in white, on the map
// (ActivityMap/RouteMarker.tsx) and on its share image (utils/shareImage.ts)
export const ROUTE_START_COLOR = '#22c55e';
export const ROUTE_END_COLOR = '#ef4444';

// asked once: every route and list row reads its colour through
// getRuntimeSingleColor
let darkQuery: MediaQueryList | undefined;

// the colour for the current theme: [dark, light]
export const getRuntimeSingleColor = (
  typeColor: string[] = [MAIN_COLOR, MAIN_COLOR_LIGHT]
): string => {
  if (typeof window === 'undefined') return typeColor[0];

  // The theme store in src/hooks/useTheme.ts writes the theme onto the DOM
  // before any component hears of a change, so the attribute wins; the OS
  // preference covers the moment before it is written.
  const dataTheme = document.documentElement.getAttribute('data-theme');
  darkQuery ??= window.matchMedia?.('(prefers-color-scheme: dark)');
  const systemDark = !!darkQuery?.matches;

  const isDark = dataTheme === 'dark' || (!dataTheme && systemDark);

  return isDark ? typeColor[0] : typeColor[1];
};

// route colours, by sport: [dark, light]
export const RUN_COLOR = rose;
export const RIDE_COLOR = blue;
export const VIRTUAL_RIDE_COLOR = violet;
// grey: a ride, but not one's own legs, and there are few. A lighter blue
// than Ride's (sky) read as Ride's own.
export const EBIKE_RIDE_COLOR = stone;
// The sports with routes on the map each have a hue of their own: Walk green,
// Hike orchid, Ride blue, Run rose. The brand amber (title, selected states,
// visited-country fill) is reserved for the UI, so no route colour sits on
// its hue.
export const WALK_COLOR = green;
export const HIKE_COLOR = orchid;
export const SWIM_COLOR = cyan;
export const ROWING_COLOR = sky;
export const ROAD_TRIP_COLOR = purple;
export const FLIGHT_COLOR = slate;
export const KAYAKING_COLOR = red;
export const SNOWBOARD_COLOR = slate;
// shares Walk's green: a run, but on a trail
export const TRAIL_RUN_COLOR = green;
// the sports without a route are told apart in lists and charts only: yellow
// since Hike took purple's hue, and the gym's few sessions grey
export const RACKET_COLOR = yellow;
export const GYM_COLOR = stone;
export const BALL_COLOR = cyan;

// types that never carry a GPS route; keep in sync with INDOOR_TYPES in sync/config.py
export const INDOOR_TYPES = new Set([
  'Indoor Ride',
  'Treadmill Run',
  'Workout',
  'Weight Training',
  'Badminton',
  'Table Tennis',
  'Tennis',
  'Pickleball',
  'Squash',
  'Basketball',
  'Soccer',
  'Yoga',
  'HIIT',
  'Elliptical',
]);

// glyph shown on the stat card that replaces the map for indoor activities
export const TYPE_EMOJI: Record<string, string> = {
  Run: '🏃',
  'Trail Run': '🏃',
  'Treadmill Run': '🏃',
  Ride: '🚴',
  'Indoor Ride': '🚴',
  EBikeRide: '🚲',
  VirtualRide: '🚴',
  Walk: '🚶',
  Hike: '🥾',
  Swim: '🏊',
  Rowing: '🚣',
  Workout: '🏋️',
  'Weight Training': '🏋️',
  Badminton: '🏸',
  'Table Tennis': '🏓',
  Tennis: '🎾',
  Pickleball: '🏓',
  Squash: '🎾',
  Basketball: '🏀',
  Soccer: '⚽',
  Yoga: '🧘',
  HIIT: '🔥',
  Elliptical: '🏃',
};

// map tiles vendor, maptiler or mapbox or stadiamaps
// if you want to use maptiler, set the access token in MAP_TILE_ACCESS_TOKEN
export const MAP_TILE_VENDOR = 'mapcn';

// map tiles style name, see MAP_TILE_STYLES for more details
// positron: a quiet grey basemap, so the coloured routes (green hikes in
// particular) don't compete with voyager's yellow roads and green parks
export const MAP_TILE_STYLE_LIGHT = 'positron';
export const MAP_TILE_STYLE_DARK = 'dark-matter';

// access token. you can apply a new one, it's free.
// maptiler: Gt5R0jT8tuIYxW6sNrAg | sign up at https://cloud.maptiler.com/auth/widget
// stadiamaps: 8a769c5a-9125-4936-bdcf-a6b90cb5d0a4 | sign up at https://client.stadiamaps.com/signup/
// mapcn: empty
export const MAP_TILE_ACCESS_TOKEN = '';

export const MAP_TILE_STYLES = {
  mapcn: {
    'osm-bright':
      'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
    'osm-liberty':
      'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    positron: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    'dark-matter':
      'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  },
  // Alternative free tile providers for regions where Carto may be blocked
  mapcn_openfreemap: {
    'osm-bright': 'https://tiles.openfreemap.org/styles/bright',
    positron: 'https://tiles.openfreemap.org/styles/positron',
    'dark-matter': 'https://tiles.openfreemap.org/styles/dark',
  },
  mapcn_maptiler_free: {
    // Use free, tokenless styles to avoid requiring an API key
    'osm-bright': 'https://tiles.openfreemap.org/styles/bright',
    positron: 'https://tiles.openfreemap.org/styles/positron',
    'dark-matter': 'https://tiles.openfreemap.org/styles/dark',
  },
  maptiler: {
    'dataviz-light': 'https://api.maptiler.com/maps/dataviz/style.json?key=',
    'dataviz-dark':
      'https://api.maptiler.com/maps/dataviz-dark/style.json?key=',
    'basic-light': 'https://api.maptiler.com/maps/basic-v2/style.json?key=',
    'basic-dark': 'https://api.maptiler.com/maps/basic-v2-dark/style.json?key=',
    'streets-light': 'https://api.maptiler.com/maps/streets-v2/style.json?key=',
    'streets-dark':
      'https://api.maptiler.com/maps/streets-v2-dark/style.json?key=',
    'outdoor-light': 'https://api.maptiler.com/maps/outdoor-v2/style.json?key=',
    'outdoor-dark':
      'https://api.maptiler.com/maps/outdoor-v2-dark/style.json?key=',
    'bright-light': 'https://api.maptiler.com/maps/bright-v2/style.json?key=',
    'bright-dark':
      'https://api.maptiler.com/maps/bright-v2-dark/style.json?key=',
    'topo-light': 'https://api.maptiler.com/maps/topo-v2/style.json?key=',
    'topo-dark': 'https://api.maptiler.com/maps/topo-v2-dark/style.json?key=',
    'winter-light': 'https://api.maptiler.com/maps/winter-v2/style.json?key=',
    'winter-dark':
      'https://api.maptiler.com/maps/winter-v2-dark/style.json?key=',
    hybrid: 'https://api.maptiler.com/maps/hybrid/style.json?key=',
  },

  // https://docs.stadiamaps.com/themes/
  stadiamaps: {
    // light
    alidade_smooth:
      'https://tiles.stadiamaps.com/styles/alidade_smooth.json?api_key=',
    alidade_smooth_dark:
      'https://tiles.stadiamaps.com/styles/alidade_smooth_dark.json?api_key=',
    alidade_satellite:
      'https://tiles.stadiamaps.com/styles/alidade_satellite.json?api_key=',
  },

  // https://docs.mapbox.com/api/maps/styles/
  mapbox: {
    'dark-v10': 'mapbox://styles/mapbox/dark-v10',
    'dark-v11': 'mapbox://styles/mapbox/dark-v11',
    'light-v10': 'mapbox://styles/mapbox/light-v10',
    'light-v11': 'mapbox://styles/mapbox/light-v11',
    'navigation-night': 'mapbox://styles/mapbox/navigation-night-v1',
    'satellite-streets-v12': 'mapbox://styles/mapbox/satellite-streets-v12',
  },
  default: 'mapbox://styles/mapbox/dark-v10',
};

// styles of one vendor, looked up by a runtime vendor name
export const getVendorStyles = (
  vendor: string
): Record<string, string> | undefined => {
  const styles = (MAP_TILE_STYLES as Record<string, unknown>)[vendor];
  return typeof styles === 'object' && styles !== null
    ? (styles as Record<string, string>)
    : undefined;
};

// Configuration validation
if (typeof window !== 'undefined') {
  // Validate token requirements
  if (MAP_TILE_VENDOR === 'mapcn' && MAP_TILE_ACCESS_TOKEN !== '') {
    console.warn(
      '⚠️ MapCN (Carto) does not require an access token.\n' +
        '💡 You can set MAP_TILE_ACCESS_TOKEN = "" in src/utils/const.ts'
    );
  }

  if (
    ['mapbox', 'maptiler', 'stadiamaps'].includes(MAP_TILE_VENDOR) &&
    MAP_TILE_ACCESS_TOKEN === ''
  ) {
    console.error(
      `❌ ${MAP_TILE_VENDOR.toUpperCase()} requires an access token!\n` +
        `💡 Please set MAP_TILE_ACCESS_TOKEN in src/utils/const.ts\n` +
        `📚 See README.md for instructions on getting a token.\n` +
        `\n` +
        `💡 TIP: Use MAP_TILE_VENDOR = 'mapcn' for free (no token required)`
    );
  }

  // Validate style matches vendor
  const vendorStyles = getVendorStyles(MAP_TILE_VENDOR);
  if (vendorStyles && !vendorStyles[MAP_TILE_STYLE_LIGHT]) {
    console.error(
      `❌ Style "${MAP_TILE_STYLE_LIGHT}" is not valid for vendor "${MAP_TILE_VENDOR}"\n` +
        `💡 Available styles: ${Object.keys(vendorStyles).join(', ')}\n` +
        `📚 Check src/utils/const.ts MAP_TILE_STYLES for valid combinations`
    );
  }

  // Success message for correct MapCN configuration
  if (
    MAP_TILE_VENDOR === 'mapcn' &&
    MAP_TILE_ACCESS_TOKEN === '' &&
    vendorStyles?.[MAP_TILE_STYLE_LIGHT]
  ) {
    console.info(
      '✅ Using MapCN (Carto Basemaps) - Free, no token required!\n' +
        '📖 Attribution: Map tiles © CARTO, Map data © OpenStreetMap contributors'
    );
  }
}
