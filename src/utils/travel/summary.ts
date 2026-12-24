import { inYear, legsOf, yearRows } from './stats';
import { MODES, type Dataset, type Journey, type Mode } from './types';

// What the travel summary page shows (src/pages/travelSummary.tsx): the
// year's journeys, or every year's, counted the way the travel page's panel
// counts them (stats.ts), so the two pages' numbers agree.

const emptyKm = () =>
  Object.fromEntries(MODES.map((m) => [m, 0])) as Record<Mode, number>;

export interface PeriodRow {
  /** the year, "2019", or the month, "1" to "12" */
  key: string;
  km: Record<Mode, number>;
  total: number;
}

/** Kilometres by mode in each year, oldest first with the empty years, or
 * in each month of the year, by the legs' own dates. */
export function periodRows(data: Dataset, year: number | null): PeriodRow[] {
  if (year === null)
    return yearRows(data).map((r) => ({
      key: String(r.year),
      km: r.km,
      total: r.total,
    }));
  const rows = Array.from({ length: 12 }, (_, i) => ({
    key: String(i + 1),
    km: emptyKm(),
    total: 0,
  }));
  for (const leg of legsOf(data, inYear(data, year))) {
    // a journey is the year it starts in; a leg dated in the next one (none
    // yet) stays in the year, in December
    const month =
      leg.date.slice(0, 4) === String(year) ? Number(leg.date.slice(5, 7)) : 12;
    const row = rows[month - 1];
    row.km[leg.mode] += leg.km;
    row.total += leg.km;
  }
  return rows;
}

export interface JourneyDay {
  /** the journeys under way that day */
  journeys: string[];
  /** the legs that left that day, and how far they went */
  legs: number;
  km: number;
}

const DAY = 86400000;
const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);

/** Each day a journey took, from the day its first leg left to the day the
 * last one did; a day of two journeys is one. A year has only its own
 * days: a journey over New Year is the year it starts in, and its days in
 * January belong to the next year's calendar. */
export function journeyDays(
  data: Dataset,
  year: number | null
): Map<string, JourneyDay> {
  const days = new Map<string, JourneyDay>();
  const inScope = (day: string) => year === null || day.startsWith(`${year}-`);
  const at = (day: string) => {
    let d = days.get(day);
    if (!d) days.set(day, (d = { journeys: [], legs: 0, km: 0 }));
    return d;
  };
  for (const j of inYear(data, year)) {
    for (let day = j.start; day <= j.end; day = dayAfter(day))
      if (inScope(day)) at(day).journeys.push(j.id);
    for (const i of j.legs) {
      if (!inScope(data.legs[i].date)) continue;
      const d = at(data.legs[i].date);
      d.legs += 1;
      d.km += data.legs[i].km;
    }
  }
  return days;
}

export interface PlaceRow {
  /** the name places of one name share: 成都 */
  name: string;
  /** a place by that name, for its English name and country */
  id: string;
  /** the first day on record that a journey reached it, in any year: the
   * records start in 2015 */
  first: string;
  /** the journeys shown that went there */
  journeys: number;
}

export interface CountryRow {
  code: string;
  first: string;
  /** the journeys shown that went to a place in it */
  journeys: number;
}

export interface Reached {
  countries: CountryRow[];
  /** China's provinces and the US's states, as the map lights them */
  provinces: number;
  /** every place on the journeys' way, most journeys first */
  places: PlaceRow[];
}

/**
 * Where the journeys shown went: every place and country on their way, the
 * one each set out from too, with how many journeys reached it and the
 * first day on record one did, in any year, so a year's list can tell what
 * was new.
 */
export function reached(data: Dataset, year: number | null): Reached {
  const firstPlace = new Map<string, string>();
  const firstCountry = new Map<string, string>();
  for (const j of data.journeys.toReversed())
    for (const i of j.legs) {
      const leg = data.legs[i];
      for (const id of [leg.from, leg.to]) {
        const p = data.places[id];
        if (!firstPlace.has(p.name)) firstPlace.set(p.name, leg.date);
        if (!firstCountry.has(p.country)) firstCountry.set(p.country, leg.date);
      }
    }
  const provinces = new Set<string>();
  const places = new Map<string, PlaceRow>();
  const countries = new Map<string, CountryRow>();
  for (const j of inYear(data, year)) {
    // each place and country once a journey, however often it was passed
    const names = new Set<string>();
    const codes = new Set<string>();
    for (const id of j.route) {
      const p = data.places[id];
      if (p.province ?? p.state) provinces.add(p.province ?? p.state!);
      const place =
        places.get(p.name) ??
        places
          .set(p.name, {
            name: p.name,
            id,
            first: firstPlace.get(p.name)!,
            journeys: 0,
          })
          .get(p.name)!;
      const country =
        countries.get(p.country) ??
        countries
          .set(p.country, {
            code: p.country,
            first: firstCountry.get(p.country)!,
            journeys: 0,
          })
          .get(p.country)!;
      if (!names.has(p.name)) {
        names.add(p.name);
        place.journeys += 1;
      }
      if (!codes.has(p.country)) {
        codes.add(p.country);
        country.journeys += 1;
      }
    }
  }
  const byFirst = <T extends { first: string }>(a: T, b: T) =>
    a.first.localeCompare(b.first);
  return {
    countries: [...countries.values()].sort(byFirst),
    provinces: provinces.size,
    places: [...places.values()].sort(
      (a, b) => b.journeys - a.journeys || byFirst(a, b)
    ),
  };
}

export interface Count {
  name: string;
  count: number;
}

const counted = (names: string[]): Count[] => {
  const counts = new Map<string, number>();
  for (const n of names) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

/** The stations and airports the legs left from or came to, the busiest
 * first. */
export const stations = (data: Dataset, year: number | null): Count[] =>
  counted(
    legsOf(data, inYear(data, year)).flatMap((l) => [
      l.fromStation,
      l.toStation,
    ])
  );

/** The airlines flown, the most flown first. */
export const airlines = (data: Dataset, year: number | null): Count[] =>
  counted(legsOf(data, inYear(data, year)).map((l) => l.carrier));

export interface Route {
  /** the two places' names, in either direction */
  between: [string, string];
  /** a place by each name, for its English name */
  ids: [string, string];
  count: number;
  km: number;
}

/** The journeys' legs by the two places they went between, either way
 * round, the most often taken first. */
export function routes(data: Dataset, year: number | null): Route[] {
  const byPair = new Map<string, Route>();
  for (const leg of legsOf(data, inYear(data, year))) {
    const a = data.places[leg.from].name;
    const b = data.places[leg.to].name;
    if (a === b) continue;
    const [between, ids]: [[string, string], [string, string]] =
      a < b
        ? [
            [a, b],
            [leg.from, leg.to],
          ]
        : [
            [b, a],
            [leg.to, leg.from],
          ];
    const key = between.join('\u0000');
    const r = byPair.get(key);
    if (r) {
      r.count += 1;
      r.km += leg.km;
    } else byPair.set(key, { between, ids, count: 1, km: leg.km });
  }
  return [...byPair.values()].sort((x, y) => y.count - x.count || y.km - x.km);
}

export interface TravelRecord {
  kind: 'flight' | 'train' | 'road' | 'longest' | 'farthest';
  journey: Journey;
  /** the leg's index in data.legs, for a record leg */
  leg?: number;
  /** kilometres, or days for the longest journey */
  value: number;
}

const days = (j: Journey) =>
  (Date.parse(j.end) - Date.parse(j.start)) / DAY + 1;

/** The longest flight, train and leg by road, the journey that took the
 * most days and the one that went furthest: the first of equals, newest
 * first. */
export function records(data: Dataset, year: number | null): TravelRecord[] {
  const journeys = inYear(data, year);
  const list: TravelRecord[] = [];
  const legRecord = (kind: TravelRecord['kind'], mode: Mode) => {
    let best: TravelRecord | null = null;
    for (const journey of journeys)
      for (const leg of journey.legs) {
        const { mode: m, km } = data.legs[leg];
        if (m === mode && (!best || km > best.value))
          best = { kind, journey, leg, value: km };
      }
    if (best) list.push(best);
  };
  legRecord('flight', '飞机');
  legRecord('train', '火车');
  legRecord('road', '汽车');
  const most = (kind: TravelRecord['kind'], score: (j: Journey) => number) => {
    const best = journeys.reduce<Journey | null>(
      (top, j) => (!top || score(j) > score(top) ? j : top),
      null
    );
    if (best) list.push({ kind, journey: best, value: score(best) });
  };
  most('longest', days);
  most('farthest', (j) => j.km);
  return list;
}
