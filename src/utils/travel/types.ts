export const MODES = [
  '飞机',
  '火车',
  '地铁',
  '汽车',
  '摩托车',
  '电动车',
  '轮渡',
  '骑行',
  '步行',
] as const;
export type Mode = (typeof MODES)[number];

/** A place a leg starts or ends at. */
export interface Place {
  id: string;
  /** what the page shows: in China the id unless places.csv gives a
   * label; abroad its English name, name_en */
  name: string;
  nameEn: string;
  /** ISO 3166-1 alpha-2 */
  country: string;
  /** the prefecture-level city a place in China lies in, when its own
   * name doesn't say so: 都江堰 → 成都; for search, the page doesn't show it */
  city?: string;
  /** a place in China: its prefecture-level city, 成都市, whatever its own
   * name says (a municipality's is the municipality, 北京市) */
  prefecture?: string;
  /** a place in China: its province, 四川省 */
  province?: string;
  /** a place in China: the ids of its province and city in the maps'
   * boundary tiles (src/utils/boundaries.ts), and of the piece of 兵团
   * land, or 深汕特别合作区, it lies in */
  region?: { province: string; city: string; piece?: string };
  /** a place in a country lit state by state (the US): its state's code in
   * the boundary tiles, US-MA (src/static/boundaries/states.json) */
  state?: string;
  /** that city's English name, for search: Chengdu */
  cityEn?: string;
  /** WGS-84 */
  lat: number;
  lon: number;
}

/** One ride: a flight, a train, a metro from one city to the next, one by
 * road (a coach or a car), a motorbike, an e-bike (off the metro, the
 * last stretch), a ferry or a bike. */
export interface Leg {
  journey: string;
  date: string;
  /** local time as written, e.g. "14:35", "约 07:10", "14:35（计划）"; may be empty */
  time: string;
  arriveDate: string;
  arriveTime: string;
  mode: Mode;
  /** a flight's or train's number (a ferry's too); never a bus's, nor a
   * metro's line */
  number: string;
  /** a flight's airline; empty on every other leg */
  carrier: string;
  from: string;
  fromStation: string;
  to: string;
  toStation: string;
  /** a ride's or walk's activity on the map page (activities.json), found
   * by its day and ends; an e-bike leg's too, when it was recorded */
  activity?: number;
  /** that activity's line, encoded as the map page has it: the leg is drawn
   * along it */
  track?: string;
  /** a ride's or walk's length; otherwise the great-circle distance
   * between the two places */
  km: number;
}

export interface Journey {
  id: string;
  /** "起点 → 目的地": places only */
  title: string;
  /** indexes into Dataset.legs, in travel order */
  legs: number[];
  start: string;
  end: string;
  year: number;
  km: number;
  /** places in the order they were reached, starting point first */
  route: string[];
  modes: Mode[];
}

export interface Dataset {
  places: Record<string, Place>;
  /** English for the stations, airlines and cities written in Chinese
   * (names.csv), for ?lang=en */
  names?: Record<string, string>;
  legs: Leg[];
  /** newest first */
  journeys: Journey[];
}
