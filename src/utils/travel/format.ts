import countries from '@/static/boundaries/countries.json';
import { IS_CHINESE, t } from '@/utils/const';
import { aroundEarth } from './stats';
import { titleIn } from './title';
import type { Dataset, Journey, Leg, Mode, Place } from './types';

// How the travel page writes its data: in Chinese, as the data is written;
// with ?lang=en, the modes, dates, places, countries, stations and airlines
// in English (places.csv's name_en, names.csv), and the times' notes.

export const nf = new Intl.NumberFormat(IS_CHINESE ? 'zh-CN' : 'en');

/** each mode's colour token (src/styles/index.css: --color-mode-<key>) */
export const MODE_KEY: Record<Mode, string> = {
  飞机: 'plane',
  火车: 'train',
  地铁: 'metro',
  汽车: 'road',
  摩托车: 'motorbike',
  电动车: 'ebike',
  轮渡: 'ferry',
  骑行: 'bike',
  步行: 'walk',
};

const MODE_EN: Record<Mode, string> = {
  飞机: 'Flight',
  火车: 'Train',
  地铁: 'Metro',
  汽车: 'Road',
  摩托车: 'Motorbike',
  电动车: 'E-bike',
  轮渡: 'Ferry',
  骑行: 'Bike',
  步行: 'Walk',
};

export const modeName = (mode: Mode) => (IS_CHINESE ? mode : MODE_EN[mode]);

// in Chinese the short names: 中国, 美国, and those the boundary tiles give
// the countries the maps light (阿联酋, for Intl's 阿拉伯联合酋长国)
const COUNTRY_ZH: Record<string, string> = {
  ...countries,
  CN: '中国',
  US: '美国',
};

const regionNames = (() => {
  try {
    return new Intl.DisplayNames([IS_CHINESE ? 'zh-CN' : 'en'], {
      type: 'region',
    });
  } catch {
    return null;
  }
})();

/** a country's name, from its two-letter code */
export const countryName = (code: string) =>
  (IS_CHINESE ? COUNTRY_ZH[code] : undefined) ?? regionNames?.of(code) ?? code;

/** a place's name: in Chinese the label in places.csv, e.g. 汤口（黄山）,
 * in English name_en. The city it lies in is left out (都江堰, not
 * 都江堰（成都）): the map shows where it is, and search still finds it by
 * its city (search.ts) */
export const placeName = (place: Place): string =>
  IS_CHINESE ? place.name : place.nameEn || place.name;

/** a station's or an airline's name in the page's language: in English
 * names.csv's, or as written when it has none */
export const nameIn = (data: Dataset, text: string) =>
  IS_CHINESE ? text : (data.names?.[text] ?? text);

/** a station's name in the page's language (nameIn), an airport's code in
 * brackets as Apple Maps writes it: legs.csv's 北京首都 PEK is shown
 * 北京首都 (PEK), Beijing Capital (PEK) */
export const stationName = (data: Dataset, text: string) =>
  nameIn(data, text).replace(/ ([A-Z]{3})$/, ' ($1)');

/** A journey's title, 起点 → 目的地, in the page's language (titleIn) */
export const journeyTitle = (data: Dataset, journey: Journey): string =>
  titleIn(data, journey, IS_CHINESE);

const parts = (date: string) => date.split('-').map(Number);
const dayFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);

// In Chinese a date is all numbers, as on the map page: 04-03, 2024-04-03,
// with no 月 or 日 run up against the digits.

/** "04-03", "Apr 3" */
export function monthDay(date: string): string {
  return IS_CHINESE ? date.slice(5) : dayFormat.format(asDate(date));
}

/** "2024-04-03", "Apr 3, 2024" */
export function fullDate(date: string): string {
  return IS_CHINESE ? date : `${monthDay(date)}, ${parts(date)[0]}`;
}

/**
 * "04-03 – 04-09", "2025-12-30 – 2026-01-02";
 * "Apr 3 – 9", "Jul 28 – Aug 2", "Dec 30, 2025 – Jan 2, 2026"
 */
export function dateRange(start: string, end: string): string {
  if (start === end) return monthDay(start);
  const [y1, m1] = parts(start);
  const [y2, m2, d2] = parts(end);
  if (y1 !== y2) return `${fullDate(start)} – ${fullDate(end)}`;
  if (m1 === m2 && !IS_CHINESE) return `${monthDay(start)} – ${d2}`;
  return `${monthDay(start)} – ${monthDay(end)}`;
}

/** "2024-07-28 – 08-02", "Jul 28 – Aug 2, 2024"; a range over New Year
 * names both years */
export function when(journey: Journey): string {
  const range = dateRange(journey.start, journey.end);
  if (parts(journey.start)[0] !== parts(journey.end)[0]) return range;
  return IS_CHINESE
    ? `${journey.start.slice(0, 5)}${range}`
    : `${range}, ${journey.year}`;
}

/** Days from start to end, both counted. */
export function days(start: string, end: string): number {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
}

const NOTE_EN: Record<string, string> = {
  计划: 'scheduled',
  按本人填报: 'as reported',
};

/**
 * A local time as written: "14:35（计划）" → "14:35 计划"; keeps 约 and 后.
 * In English "约 07:10" → "c. 07:10", "约 14:00 后" → "after c. 14:00".
 */
export function clock(time: string): string {
  if (IS_CHINESE) return time.replace(/（(.+)）/, ' $1');
  const note = /（(.+)）/.exec(time)?.[1];
  let text = time.replace(/（.+）/, '').trim();
  const after = text.endsWith(' 后');
  text = text.replace(/ 后$/, '').replace(/^约 /, 'c. ');
  if (after) text = `after ${text}`;
  return note ? `${text} (${NOTE_EN[note] ?? note})` : text;
}

/** a leg's mode and number: "飞机 CA123", "Flight CA123" */
export const legName = (leg: Leg) =>
  `${modeName(leg.mode)}${leg.number ? ` ${leg.number}` : ''}`;

/** "杭州 → 上海"; a ride or walk round and back to one place, or between
 * two of one name (to the coach across town), just the name: "鼓浪屿",
 * its mode and stations on the lines under it */
export function legPlaces(data: Dataset, leg: Leg): string {
  const from = placeName(data.places[leg.from]);
  const to = placeName(data.places[leg.to]);
  return from === to ? from : `${from} → ${to}`;
}

/** a place's own name when the page shows it by another, the city a point
 * in it is shown as (新南门 and 茶店子 are both 成都, Quincy is Boston);
 * none for a place shown by its own, 汤口（黄山） too */
export const ownName = (data: Dataset, place: Place): string =>
  place.name.startsWith(place.id) ? '' : nameIn(data, place.id);

// a space between Chinese and a Latin letter, a digit or a bracket round an
// airport's code: 到 Penn Station, 北京首都 (PEK) 出发
const latin = /[A-Za-z0-9()]/;
const join = (a: string, b: string) =>
  latin.test(a.at(-1) ?? '') || latin.test(b[0] ?? '') ? `${a} ${b}` : a + b;

/**
 * The line under a leg's places: its stations, "北京首都 (PEK) → London
 * Heathrow (LHR)", or the one known, "到茶店子". A station named as the
 * place above it is left out (广汉 → 什邡, not 广汉出发 under it); a place
 * shown by another name and no station is named here by its own (the ride
 * 成都, 新南门 → 茶店子).
 */
export function legStations(data: Dataset, leg: Leg): string {
  const end = (station: string, id: string) => {
    const place = data.places[id];
    if (!station) return ownName(data, place);
    const name = stationName(data, station);
    return name === placeName(place) ? '' : name;
  };
  const from = end(leg.fromStation, leg.from);
  const to = end(leg.toStation, leg.to);
  if (from && to) return from === to ? from : `${from} → ${to}`;
  if (from) return t(join(from, '出发'), `from ${from}`);
  if (to) return t(join('到', to), `to ${to}`);
  return '';
}

/** how far round the Earth, in words */
export function earthText(km: number): string {
  const { turns, percent } = aroundEarth(km);
  if (turns >= 0.95)
    return t(
      `约绕地球 ${turns.toFixed(1)} 圈`,
      `about ${turns.toFixed(1)} times round the Earth`
    );
  if (percent < 1)
    return t('不到绕地球一圈的 1%', 'under 1% of the way round the Earth');
  return t(
    `约是绕地球一圈的 ${percent}%`,
    `about ${percent}% of the way round the Earth`
  );
}
