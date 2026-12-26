import {
  Activity,
  DIST_UNIT,
  M_TO_DIST,
  M_TO_ELEV,
  convertMovingTime2Sec,
  distanceIn,
  locationForActivity,
  standardizeCountryName,
} from '@/utils/utils';
import { IS_CHINESE, t } from '@/utils/const';

export interface Totals {
  count: number;
  // metres
  distance: number;
  // moving time, seconds
  seconds: number;
  // metres
  elevation: number;
  // distinct days with at least one activity
  days: number;
  // longest run of consecutive active days
  streak: number;
}

const DAY_MS = 86400000;

// "YYYY-MM-DD" -> days since the epoch, in UTC so DST never skips a day
const dayNumber = (day: string) =>
  Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / DAY_MS;

const longestStreak = (days: Iterable<string>) => {
  const sorted = [...days].map(dayNumber).sort((a, b) => a - b);
  let best = 0;
  let current = 0;
  sorted.forEach((d, i) => {
    current = i > 0 && d === sorted[i - 1] + 1 ? current + 1 : 1;
    best = Math.max(best, current);
  });
  return best;
};

/** The totals of the activities; with a city picked, their distance inside
 * it (distanceIn). */
export const totalsFor = (
  activities: Activity[],
  city: string | null = null
): Totals => {
  const days = new Set<string>();
  let distance = 0;
  let seconds = 0;
  let elevation = 0;
  activities.forEach((activity) => {
    distance += distanceIn(activity, city);
    seconds += convertMovingTime2Sec(activity.moving_time);
    elevation += activity.elevation_gain || 0;
    days.add(activity.start_date_local.slice(0, 10));
  });
  return {
    count: activities.length,
    distance,
    seconds,
    elevation,
    days: days.size,
    streak: longestStreak(days),
  };
};

export interface TypeTotals extends Totals {
  type: string;
}

// per activity type, most frequent first
export const totalsByType = (
  activities: Activity[],
  city: string | null = null
): TypeTotals[] => {
  const groups = new Map<string, Activity[]>();
  activities.forEach((activity) => {
    const group = groups.get(activity.type);
    if (group) group.push(activity);
    else groups.set(activity.type, [activity]);
  });
  return [...groups]
    .map(([type, group]) => ({ type, ...totalsFor(group, city) }))
    .sort((a, b) => b.count - a.count || b.distance - a.distance);
};

// A sport done this share of the time, or one of the two done most, is a
// main one. The rest (a game of table tennis, three sessions on a
// treadmill) can wait behind one row that opens them; a single sport
// isn't worth hiding behind a row of its own.
const MAIN_SHARE = 0.02;
const ALWAYS_MAIN = 2;

/** `items` (largest first) split into the main ones and the rest, by the
 * share of the total each has. */
export const mainShare = <T>(
  items: T[],
  value: (item: T) => number
): { main: T[]; rest: T[] } => {
  const total = items.reduce((sum, item) => sum + value(item), 0);
  const main = items.filter(
    (item, i) => i < ALWAYS_MAIN || value(item) / total >= MAIN_SHARE
  );
  const rest = items.slice(main.length);
  return rest.length > 1 ? { main, rest } : { main: items, rest: [] };
};

export interface PlaceTotals {
  countries: string[];
  /** provinces, and US states */
  provinces: string[];
  /** metres in each place */
  cities: Record<string, number>;
}

/** Where the activities went, as 足迹 counts them: the countries and
 * provinces they start in, and the distance in each place. A route through
 * more than one city in China counts in each, with the part of its distance
 * inside it; any other activity where it starts. */
export const placesOf = (activities: Activity[]): PlaceTotals => {
  const cities: Record<string, number> = {};
  const provinces = new Set<string>();
  const countries = new Set<string>();
  for (const activity of activities) {
    const { city, province, country } = locationForActivity(activity);
    const distances =
      activity.city_distances ??
      (city.length > 1 ? { [city]: activity.distance } : {});
    for (const [name, distance] of Object.entries(distances))
      cities[name] = (cities[name] ?? 0) + distance;
    if (province) provinces.add(province);
    if (country) countries.add(standardizeCountryName(country));
  }
  return { countries: [...countries], provinces: [...provinces], cities };
};

/** `types` (most frequent first) split into the main sports and the rest. */
export const mainSports = <T extends { count: number }>(types: T[]) =>
  mainShare(types, ({ count }) => count);

export interface DayTotals {
  distance: number;
  count: number;
}

export const DAY = 86400000;

// Weeks run Monday to Sunday, as in the day calendar: a year's first column
// is the week of 1 January, however few of its days fall in the year.
export const firstMonday = (year: number) => {
  const jan1 = Date.UTC(year, 0, 1);
  return jan1 - ((new Date(jan1).getUTCDay() + 6) % 7) * DAY;
};
export const weekOf = (day: string) => {
  const year = +day.slice(0, 4);
  const at = Date.UTC(year, +day.slice(5, 7) - 1, +day.slice(8, 10));
  return Math.floor((at - firstMonday(year)) / (7 * DAY));
};
export const weeksIn = (year: number) => weekOf(`${year}-12-31`) + 1;

// keyed "YYYY-MM-DD"
export const totalsByDay = (activities: Activity[]) => {
  const days = new Map<string, DayTotals>();
  activities.forEach((activity) => {
    const key = activity.start_date_local.slice(0, 10);
    const day = days.get(key) ?? { distance: 0, count: 0 };
    day.distance += activity.distance || 0;
    day.count += 1;
    days.set(key, day);
  });
  return days;
};

// one formatter per number of decimals: toLocaleString builds a new one on
// every call, and the activity list formats a few numbers per row
const formatters = new Map<number, Intl.NumberFormat>();
const number = (value: number, digits = 0) => {
  let format = formatters.get(digits);
  if (!format) {
    format = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formatters.set(digits, format);
  }
  return format.format(value);
};

// distance in the display unit: whole numbers from 100 up, one decimal below
export const formatDistance = (metres: number) => {
  const value = metres / M_TO_DIST;
  return number(value, value >= 100 ? 0 : 1);
};

export const formatElevation = (metres: number) => number(metres * M_TO_ELEV);

// "12 h" / "45 min"; whole hours once past ten
export const formatHours = (seconds: number) => {
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  const hours = seconds / 3600;
  return `${number(hours, hours >= 10 ? 0 : 1)} h`;
};

// "1:02:03" / "45:10" for a single activity
export const formatClock = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const mm = `${m}`.padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${`${s}`.padStart(2, '0')}`;
};

export const MONTHS_EN =
  'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

// "10-21 15:04" / "Oct 21, 15:04"; with the year ("Oct 21, 2025, 15:04")
// when the list isn't grouped by month
export const formatWhen = (activity: Activity, withYear: boolean) => {
  const d = activity.start_date_local;
  const [y, m, day] = [d.slice(0, 4), +d.slice(5, 7), +d.slice(8, 10)];
  const time = d.slice(11, 16);
  if (IS_CHINESE) return `${d.slice(withYear ? 0 : 5, 10)} ${time}`;
  return `${MONTHS_EN[m - 1]} ${day}${withYear ? `, ${y}` : ''}, ${time}`;
};

// runs, walks and hikes read in pace
const PACE_TYPES = new Set([
  'Run',
  'Trail Run',
  'Treadmill Run',
  'Full Marathon',
  'Half Marathon',
  'Walk',
  'Hike',
]);

// rides and other wheeled or paddled sports read in speed
const SPEED_TYPES = new Set([
  'Ride',
  'EBikeRide',
  'Indoor Ride',
  'VirtualRide',
  'RoadTrip',
  'Rowing',
  'Kayaking',
  'Snowboard',
  'Ski',
  'BackcountrySki',
]);

// Court sports, gym sessions and the like read in neither: the distance a
// watch gives them is counted from steps, not covered along a course.
export const hasPaceOrSpeed = (type: string) =>
  PACE_TYPES.has(type) || SPEED_TYPES.has(type);

// the activity's average pace or speed, with its unit and label
export const paceOrSpeed = (
  activity: Activity
): { label: string; value: string; unit: string } | null => {
  if (
    !activity.average_speed ||
    !activity.distance ||
    !hasPaceOrSpeed(activity.type)
  ) {
    return null;
  }
  return paceOrSpeedOf(activity.type, activity.average_speed);
};

export const readsInSpeed = (type: string) => SPEED_TYPES.has(type);

// a speed in metres per second, read as this sport reads it
export const paceOrSpeedOf = (
  type: string,
  metresPerSecond: number
): { label: string; value: string; unit: string } => {
  if (SPEED_TYPES.has(type)) {
    return {
      label: t('均速', 'Speed'),
      value: number((metresPerSecond * 3600) / M_TO_DIST, 1),
      unit: `${DIST_UNIT}/h`,
    };
  }
  const pace = M_TO_DIST / metresPerSecond;
  const minutes = Math.floor(pace / 60);
  const seconds = Math.round(pace % 60);
  return {
    label: t('配速', 'Pace'),
    value:
      seconds === 60
        ? `${minutes + 1}'00"`
        : `${minutes}'${`${seconds}`.padStart(2, '0')}"`,
    unit: `/${DIST_UNIT}`,
  };
};
