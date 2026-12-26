// .ts in the paths: vite.config.ts loads this file as it is
import polyline from '@mapbox/polyline';
import {
  locator,
  stateLocator,
  type States,
  type Units,
} from '../boundaries.ts';
import { readTable } from './csv.ts';
import { distanceKm } from './geo.ts';
import { cityName } from '../cityName.ts';
import { shortName, titleIn } from './title.ts';
import {
  MODES,
  type Dataset,
  type Journey,
  type Leg,
  type Mode,
  type Place,
} from './types.ts';

// legs.csv: one leg to a row, each whole on its own: where and when it
// went, and the id of the journey it is part of. It holds only what the
// page shows; what a leg was for and the kind of car or bus aren't
// written. A journey's title is made from its legs; `title` on one of
// its rows overrides it.
export const LEG_COLUMNS = [
  'date',
  'from',
  'to',
  'mode',
  'time',
  'arrive_date',
  'arrive_time',
  'number',
  'carrier',
  'from_station',
  'to_station',
  'journey',
  'title',
];
export const PLACE_COLUMNS = [
  'id',
  'label',
  'name_en',
  'country',
  'lat',
  'lon',
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// "14:35", "约 07:10", "约 14:00 后", "14:35（计划）"
const TIME = /^(约 )?([01]\d|2[0-3]):[0-5]\d( 后)?(（[^）]+）)?$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// a year, every year, the Fog of World footprint and the summary are
// addresses of their own
const TAKEN = /^(\d{4}|all|fog|summary)$/;

export const isDate = (s: string) => {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const isTime = (s: string) => TIME.test(s);

const DAY = 86400000;

/**
 * A journey's title, 起点 → 目的地: where its first leg leaves from, and
 * where it stayed longest (the days from arriving to the next leg); of two
 * with the same days, the one further from the start. One that ends away
 * from where it began stays where it ends: 成都 → 什邡, by way of 德阳 the
 * same day, not 成都 → 德阳.
 */
export function madeTitle(legs: Leg[], places: Record<string, Place>): string {
  const start = places[legs[0].from];
  const stay = new Map<string, number>();
  legs.forEach((leg, k) => {
    if (shortName(places[leg.to]) === shortName(start)) return;
    const next = legs[k + 1];
    const days = next
      ? (Date.parse(next.date) - Date.parse(leg.arriveDate || leg.date)) / DAY
      : Infinity;
    stay.set(leg.to, (stay.get(leg.to) ?? 0) + days);
  });
  const away = (id: string) =>
    distanceKm([start.lat, start.lon], [places[id].lat, places[id].lon]);
  const [end] = [...stay].sort(
    (a, b) => b[1] - a[1] || away(b[0]) - away(a[0])
  )[0];
  return `${shortName(start)} → ${shortName(places[end])}`;
}

export interface DataFiles {
  legs: string;
  places: string;
  /** src/static/boundaries/units.json, China's provinces and cities as the
   * maps light them, for each place in China's own; may be left out */
  units?: string;
  /** src/static/boundaries/states.json, the US's states as the maps light
   * them, for each place in the US's own; may be left out */
  states?: string;
  /** names.csv, English for the stations, airlines and cities written in
   * Chinese; may be left out */
  names?: string;
  /** activities.json, the rides and walks a 骑行, 步行 or 电动车 leg is
   * found among;
   * may be left out */
  activities?: string;
}

// A 骑行 or 步行 leg's ride or walk on the map page: one that day whose
// route passes near where the leg leaves and then near where it arrives.
// An 电动车 leg is drawn along that day's e-bike ride too, when it was
// recorded (most are not, and stay a straight line).
const NEAR_KM = 30;
const TRACK_TYPES: Partial<Record<Mode, string[]>> = {
  骑行: ['Ride', 'EBikeRide'],
  步行: ['Walk', 'Hike'],
  电动车: ['EBikeRide'],
};
type Ride = {
  id: number;
  type: string;
  date: string;
  /** minutes from midnight, local */
  minute: number;
  /** metres */
  distance: number;
  /** the map page's line of it, encoded */
  line: string;
  path: [number, number][];
};
function readRides(text: string): Ride[] {
  const all: {
    activity_id: number;
    type: string;
    start_date_local: string;
    distance?: number;
    summary_polyline?: string | null;
  }[] = JSON.parse(text);
  return all
    .filter(
      (a) =>
        Object.values(TRACK_TYPES).flat().includes(a.type) && a.summary_polyline
    )
    .map((a) => ({
      id: a.activity_id,
      type: a.type,
      date: a.start_date_local.slice(0, 10),
      minute: minuteOf(a.start_date_local.slice(11, 16)) ?? 0,
      distance: a.distance ?? 0,
      line: a.summary_polyline!,
      path: polyline.decode(a.summary_polyline!),
    }));
}
// "07:10", "约 07:10", "14:35（计划）" → minutes from midnight
const minuteOf = (time: string) => {
  const m = /(\d{2}):(\d{2})/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};
// how far from a leg's time an activity may start and still be taken for
// it, when that day has others
const SAME_TIME = 60;
const rideOf = (
  rides: Ride[],
  mode: Mode,
  date: string,
  time: string,
  from: Place,
  to: Place
) => {
  // a leg with a time: that day's ride or walk that starts about then, if
  // any (a ride to the coach in the morning, another home at night)
  const at = minuteOf(time);
  const day = rides.filter(
    (r) => r.date === date && TRACK_TYPES[mode]?.includes(r.type)
  );
  const then =
    at === undefined
      ? []
      : day.filter((r) => Math.abs(r.minute - at) <= SAME_TIME);
  // how far the route keeps from the leg's two places, passing near where
  // it leaves and later near where it arrives (a ride there and back
  // serves both its legs, a ride round an island leaves and arrives at
  // one place); the closest of that day's
  let best: (Ride & { off: number }) | undefined;
  for (const ride of then.length ? then : day) {
    const { path } = ride;
    const away = (k: number, at: Place) =>
      distanceKm(path[k], [at.lat, at.lon]);
    let left = away(0, from);
    let off = Infinity;
    for (let k = 1; k < path.length; k++) {
      off = Math.min(off, left + away(k, to));
      left = Math.min(left, away(k, from));
    }
    if (off < 2 * NEAR_KM && (!best || off < best.off)) best = { ...ride, off };
  }
  return best;
};

export { cityName };

/**
 * Check src/static/travel/*.csv and turn them into what the page draws.
 * Every problem is reported with its file and line. A row with a problem is
 * left out of the data, and so are the rows that need it (the legs of a
 * place or a journey left out), so a build can still go out with the rest;
 * `pnpm run ci` fails on any problem (dataset.test.ts).
 */
export function buildDataset(files: DataFiles): {
  data: Dataset;
  errors: string[];
} {
  const errors: string[] = [];
  const fail = (file: string, line: number, message: string) =>
    errors.push(`${file} 第 ${line} 行：${message}`);
  const table = (file: string, text: string, columns: string[]) => {
    let t: ReturnType<typeof readTable>;
    try {
      t = readTable(text);
    } catch (e) {
      errors.push(`${file}：${(e as Error).message}`);
      return { header: columns, records: [] };
    }
    const missing = columns.filter((c) => !t.header.includes(c));
    if (missing.length) errors.push(`${file} 缺少列：${missing.join('、')}`);
    return t;
  };

  // a row with a problem: left out, and the rows that need it with it,
  // without a second error for each
  const badPlaces = new Set<string>();

  // places.csv
  const places: Record<string, Place> = {};
  for (const r of table('places.csv', files.places, PLACE_COLUMNS).records) {
    const before = errors.length;
    const id = r.get('id');
    const lat = Number(r.get('lat'));
    const lon = Number(r.get('lon'));
    const country = r.get('country');
    if (!id) fail('places.csv', r.line, 'id 是空的');
    else if (places[id]) fail('places.csv', r.line, `id「${id}」重复了`);
    if (r.get('lat') === '' || !(Math.abs(lat) <= 90))
      fail('places.csv', r.line, `纬度「${r.get('lat')}」不对`);
    if (r.get('lon') === '' || !(Math.abs(lon) <= 180))
      fail('places.csv', r.line, `经度「${r.get('lon')}」不对`);
    if (!/^[A-Z]{2}$/.test(country))
      fail(
        'places.csv',
        r.line,
        `国家代码「${country}」应是两个大写字母，如 CN`
      );
    else if (country !== 'CN' && /\p{Script=Han}/u.test(id))
      fail('places.csv', r.line, `国外地点的 id「${id}」要用英文，如 Boston`);
    if (id && errors.length > before) badPlaces.add(id);
    else if (id && !places[id])
      places[id] = {
        id,
        name: country === 'CN' ? r.get('label') || id : r.get('name_en') || id,
        nameEn: r.get('name_en'),
        country,
        lat,
        lon,
      };
  }
  // the province and city each place in China lies in, as the maps light
  // them; the city of a place whose own name doesn't say it, for search
  if (files.units) {
    let locate: ReturnType<typeof locator> | undefined;
    try {
      locate = locator(JSON.parse(files.units) as Units, { near: true });
    } catch (e) {
      errors.push(`units.json：${(e as Error).message}`);
    }
    for (const place of Object.values(places)) {
      if (place.country !== 'CN' || !locate) continue;
      const r = locate([place.lon, place.lat]);
      if (!r) continue;
      place.province = r.provinceName;
      place.prefecture = r.cityName;
      place.region = {
        province: r.province,
        city: r.city,
        ...(r.piece ? { piece: r.piece } : {}),
      };
      // 港澳台's city is itself: none to name
      if (r.city === r.province && !r.cityName.endsWith('市')) continue;
      const city = cityName(r.cityName);
      const own = shortName(place);
      if (!city.startsWith(own) && !own.startsWith(city)) place.city = city;
    }
  }

  // the state each place in a country lit state by state (the US) lies in
  if (files.states) {
    try {
      const states = JSON.parse(files.states) as States;
      const locate = stateLocator(states, { near: true });
      const byState = new Set(
        Object.keys(states.names).map((code) => code.split('-')[0])
      );
      for (const place of Object.values(places)) {
        if (!byState.has(place.country)) continue;
        const state = locate([place.lon, place.lat]);
        if (state) place.state = state;
      }
    } catch (e) {
      errors.push(`states.json：${(e as Error).message}`);
    }
  }

  // names.csv: English for the stations, airlines and cities written in
  // Chinese, for ?lang=en
  const names: Record<string, string> = {};
  if (files.names)
    for (const r of table('names.csv', files.names, ['name', 'name_en'])
      .records) {
      const name = r.get('name');
      const en = r.get('name_en');
      if (!name || !en) fail('names.csv', r.line, 'name 和 name_en 都要写');
      else if (names[name]) fail('names.csv', r.line, `「${name}」重复了`);
      else names[name] = en;
    }
  // the English name of the city a place lies in, which search finds it by:
  // a place's of that name (成都, Chengdu), or names.csv's (舟山, Zhoushan)
  const englishOf = new Map(
    Object.values(places).map((p) => [p.name, p.nameEn])
  );
  for (const place of Object.values(places)) {
    const en = place.city && (names[place.city] ?? englishOf.get(place.city));
    if (en) place.cityEn = en;
  }

  const placeOk = (file: string, line: number, id: string, what: string) => {
    if (!id) fail(file, line, `${what}是空的`);
    else if (!places[id] && !badPlaces.has(id))
      fail(file, line, `${what}「${id}」不在 places.csv 里`);
    return !!places[id];
  };

  let rides: Ride[] = [];
  if (files.activities)
    try {
      rides = readRides(files.activities);
    } catch (e) {
      errors.push(`activities.json：${(e as Error).message}`);
    }

  // legs.csv. The rows can be in any order: a journey is the rows
  // with its id, and its legs go by date
  const FILE = 'legs.csv';
  const rows = table(FILE, files.legs, LEG_COLUMNS).records;
  const titles = new Map<string, string>();
  const seen = new Set<string>();
  // a journey with a bad id: its rows go with it, with no error of their own
  const badJourneys = new Set<string>();
  const legs: Leg[] = [];
  for (const r of rows) {
    const before = errors.length;
    const f = (msg: string) => fail(FILE, r.line, msg);
    const id = r.get('journey');
    if (!id) f('journey 是空的');
    else if (!seen.has(id)) {
      seen.add(id);
      if (!SLUG.test(id)) {
        f(`journey「${id}」只能用小写字母、数字和连字符，如 2025-xian`);
        badJourneys.add(id);
      } else if (TAKEN.test(id)) {
        // the travel pages' own addresses: /travel/2019, /travel/all,
        // /travel/fog, /travel/summary
        f(`journey「${id}」是网址里另有用处的词，换一个，如 2025-xian`);
        badJourneys.add(id);
      }
    }
    const ok = !!id && !badJourneys.has(id);
    const title = r.get('title');
    if (ok && title) {
      const other = titles.get(id);
      if (other && other !== title)
        f(`旅程「${id}」有两个 title：「${other}」和「${title}」，只留一个`);
      else titles.set(id, title);
    }

    const date = r.get('date');
    const mode = r.get('mode') as Mode;
    if (!isDate(date)) f(`date「${date}」应是 YYYY-MM-DD 格式的日期`);
    for (const key of ['time', 'arrive_time']) {
      const v = r.get(key);
      if (v && !isTime(v)) f(`${key}「${v}」应写成 14:35 或「约 14:35」`);
    }
    const arrive = r.get('arrive_date');
    if (arrive && (!isDate(arrive) || arrive < date))
      f(`arrive_date「${arrive}」不对`);
    if (!MODES.includes(mode))
      f(`mode「${mode}」应是 ${MODES.join('、')} 之一`);
    // the file holds only what the page shows: an airline, a flight's or a
    // train's number; a bus's operator and number aren't written
    const carrier = r.get('carrier');
    if (carrier && mode !== '飞机')
      f(`carrier「${carrier}」只写航班的航空公司，${mode}的运营方不写`);
    const number = r.get('number');
    if (number && (mode === '汽车' || mode === '摩托车' || mode === '地铁'))
      f(`number「${number}」不写${mode}的${mode === '地铁' ? '线路' : '班次'}`);
    const fromOk = placeOk(FILE, r.line, r.get('from'), '出发地 from');
    const toOk = placeOk(FILE, r.line, r.get('to'), '目的地 to');
    // a ride or walk round and back, drawn along its activity, may start
    // and end at one place; an e-bike's leg joins a station to where one
    // stays, and one round and back is a ride, written 骑行
    const round = r.get('from') === r.get('to');
    if (fromOk && toOk && round && (mode === '电动车' || !TRACK_TYPES[mode]))
      f('出发地和目的地是同一个地方');
    for (const [end, column] of [
      ['from', 'from_station'],
      ['to', 'to_station'],
    ] as const) {
      const station = r.get(column);
      const place = places[r.get(end)];
      if (place && place.country !== 'CN' && /\p{Script=Han}/u.test(station))
        f(`${column}「${station}」在国外，要用英文，如 Boston Logan BOS`);
    }
    if (!ok || !fromOk || !toOk || errors.length > before) continue;
    const from = places[r.get('from')];
    const to = places[r.get('to')];
    const ride = TRACK_TYPES[mode]
      ? rideOf(rides, mode, date, r.get('time'), from, to)
      : undefined;
    if (round && !ride && files.activities) {
      f(`${mode}绕一圈回到出发地，要有当天经过那里的运动记录`);
      continue;
    }
    legs.push({
      journey: id,
      date,
      time: r.get('time'),
      arriveDate: arrive,
      arriveTime: r.get('arrive_time'),
      mode,
      number: r.get('number'),
      carrier: r.get('carrier'),
      from: from.id,
      fromStation: r.get('from_station'),
      to: to.id,
      toStation: r.get('to_station'),
      activity: ride?.id,
      track: ride?.line,
      // a ride's or walk's own length; the rest as the crow flies
      km: Math.round(
        ride?.distance
          ? ride.distance / 1000
          : distanceKm([from.lat, from.lon], [to.lat, to.lon])
      ),
    });
  }

  // one ride or walk for two legs (to the coach in the morning and home
  // from it at night, recorded as one): each leg takes its own part of the
  // route, cut where it comes nearest the place between them, and that
  // part's share of the distance (rounded along the way, so the parts add
  // up to the whole)
  const served = new Map<number, number[]>();
  legs.forEach((leg, i) => {
    if (leg.activity !== undefined)
      served.set(leg.activity, [...(served.get(leg.activity) ?? []), i]);
  });
  for (const [id, idx] of served) {
    if (idx.length < 2) continue;
    const ride = rides.find((r) => r.id === id)!;
    const { path } = ride;
    const run = [0];
    for (let k = 1; k < path.length; k++)
      run.push(run[k - 1] + distanceKm(path[k - 1], path[k]));
    let start = 0;
    idx.forEach((i, n) => {
      const leg = legs[i];
      let end = path.length - 1;
      if (n < idx.length - 1) {
        const to = places[leg.to];
        const off = (k: number) => distanceKm(path[k], [to.lat, to.lon]);
        end = start;
        for (let k = start + 1; k < path.length; k++)
          if (off(k) < off(end)) end = k;
      }
      leg.track = polyline.encode(path.slice(start, end + 1));
      const scale = ride.distance / 1000 / run[run.length - 1];
      if (scale && Number.isFinite(scale))
        leg.km = Math.round(scale * run[end]) - Math.round(scale * run[start]);
      start = end;
    });
  }

  // journeys: legs by date (same day: file order), then newest journey first
  const order = legs.map((leg, i) => ({ leg, i }));
  order.sort((a, b) => a.leg.date.localeCompare(b.leg.date) || a.i - b.i);
  const sortedLegs = order.map((o) => o.leg);
  const journeys: Journey[] = [];
  for (const id of seen) {
    const idx = sortedLegs.flatMap((leg, i) => (leg.journey === id ? [i] : []));
    if (!idx.length) continue;
    const js = idx.map((i) => sortedLegs[i]);
    const route: string[] = [js[0].from];
    for (const leg of js) {
      if (route[route.length - 1] !== leg.from) route.push(leg.from);
      // a ride or walk round and back to where it left adds no place
      if (route[route.length - 1] !== leg.to) route.push(leg.to);
    }
    const end = js.reduce((e, leg) => {
      const d = leg.arriveDate || leg.date;
      return d > e ? d : e;
    }, js[0].date);
    journeys.push({
      id,
      title: titles.get(id) ?? madeTitle(js, places),
      legs: idx,
      start: js[0].date,
      end,
      year: Number(js[0].date.slice(0, 4)),
      km: js.reduce((s, leg) => s + leg.km, 0),
      route,
      modes: MODES.filter((mode) => js.some((leg) => leg.mode === mode)),
    });
  }
  journeys.sort(
    (a, b) => b.start.localeCompare(a.start) || b.end.localeCompare(a.end)
  );

  // only the places the page needs
  const used = new Set(journeys.flatMap((j) => j.route));
  const shownPlaces = Object.fromEntries(
    Object.entries(places).filter(([id]) => used.has(id))
  );

  return {
    data: { places: shownPlaces, legs: sortedLegs, journeys, names },
    errors,
  };
}

/** a journey an activity was a leg of, as the activity page links to it */
export interface JourneyLink {
  id: string;
  /** which leg of it, counted from 1: the first, when the ride or walk
   * serves two (there and back) */
  leg: number;
  zh: string;
  en: string;
  start: string;
  end: string;
}

/** each ride's or walk's journeys, by its activity id */
export function journeyLinks(data: Dataset): Record<number, JourneyLink[]> {
  const links: Record<number, JourneyLink[]> = {};
  for (const j of data.journeys)
    for (const [k, i] of j.legs.entries()) {
      const { activity } = data.legs[i];
      if (activity === undefined) continue;
      const list = (links[activity] ??= []);
      if (list.some((l) => l.id === j.id)) continue;
      list.push({
        id: j.id,
        leg: k + 1,
        zh: titleIn(data, j, true),
        en: titleIn(data, j, false),
        start: j.start,
        end: j.end,
      });
    }
  return links;
}
