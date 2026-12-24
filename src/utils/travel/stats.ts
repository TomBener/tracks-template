import {
  MODES,
  type Dataset,
  type Journey,
  type Leg,
  type Mode,
} from './types';

/** the year's journeys (all of them for null), newest first */
export const inYear = (data: Dataset, year: number | null): Journey[] =>
  data.journeys.filter((j) => year === null || j.year === year);

/** the journeys shown: the year's, and of those the ones that took the
 * mode, when one is picked */
export const shownJourneys = (
  data: Dataset,
  year: number | null,
  mode: Mode | null = null
): Journey[] =>
  inYear(data, year).filter(
    (j) => mode === null || j.legs.some((i) => data.legs[i].mode === mode)
  );

export const legsOf = (data: Dataset, journeys: Journey[]): Leg[] =>
  journeys.flatMap((j) => j.legs.map((i) => data.legs[i]));

/** the years with a journey, newest first */
export const yearsOf = (data: Dataset): number[] =>
  [...new Set(data.journeys.map((j) => j.year))].sort((a, b) => b - a);

export interface Totals {
  journeys: number;
  legs: number;
  km: number;
  /** the countries' codes, in the order first reached */
  countries: string[];
  places: number;
  /** each mode's legs and kilometres */
  byMode: Record<Mode, { legs: number; km: number }>;
}

/**
 * What the shown journeys add up to: the chosen year's, or every year's;
 * with a mode picked, only its legs, and the places they went between.
 */
export function totals(
  data: Dataset,
  year: number | null,
  mode: Mode | null = null
): Totals {
  const journeys = shownJourneys(data, year, mode);
  const legs = legsOf(data, journeys).filter(
    (l) => mode === null || l.mode === mode
  );
  // oldest first, for the order the countries were first reached in
  const places = new Set(
    mode === null
      ? journeys.toReversed().flatMap((j) => j.route)
      : legs.toReversed().flatMap((l) => [l.from, l.to])
  );
  const byMode = Object.fromEntries(
    MODES.map((m) => {
      const of = legs.filter((l) => l.mode === m);
      return [m, { legs: of.length, km: of.reduce((s, l) => s + l.km, 0) }];
    })
  ) as Totals['byMode'];
  return {
    journeys: journeys.length,
    legs: legs.length,
    km: legs.reduce((sum, l) => sum + l.km, 0),
    countries: [...new Set([...places].map((p) => data.places[p].country))],
    // places of one name are one: 成都, and where a ride across it began
    places: new Set([...places].map((p) => data.places[p].name)).size,
    byMode,
  };
}

export interface YearRow {
  year: number;
  journeys: number;
  km: Record<Mode, number>;
  total: number;
}

/** Every year from the first journey to the last, empty years included. */
export function yearRows(data: Dataset): YearRow[] {
  if (!data.journeys.length) return [];
  const years = data.journeys.map((j) => j.year);
  const rows: YearRow[] = [];
  for (let y = Math.min(...years); y <= Math.max(...years); y++) {
    const js = data.journeys.filter((j) => j.year === y);
    const km = Object.fromEntries(MODES.map((m) => [m, 0])) as Record<
      Mode,
      number
    >;
    for (const j of js)
      for (const i of j.legs) km[data.legs[i].mode] += data.legs[i].km;
    rows.push({
      year: y,
      journeys: js.length,
      km,
      total: MODES.reduce((t, m) => t + km[m], 0),
    });
  }
  return rows;
}

/** How far round the Earth (the equator, 40,075 km) a distance goes. */
export function aroundEarth(km: number): {
  turns: number;
  percent: number;
} {
  const turns = km / 40075;
  return { turns, percent: Math.round(turns * 100) };
}
