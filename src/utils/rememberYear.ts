// The year last picked on 地图, 统计 or 旅程 (on the year tabs, or in the
// list of years), so that the other pages open on it: picked on 旅程, 2023
// is still the year on 地图. 'Total' is every year. A visit from another
// site opens each page on its own first year (地图 and 旅程 the newest,
// 统计 every year), and an activity or a journey in the address opens on
// its own year.
//
// The year shown is in the address too, after the page's own path: /2019
// on 地图, /summary/2019, /travel/2019, /travel/summary/2019, and /all,
// /travel/all for every year, so a link or a reload opens the page on it. The page's own first
// year leaves the page alone, so the site opens at its bare address: a
// link made on the newest year opens the newest there is. An open
// activity's or journey's address (/activities/<id>, /travel/<id>) has no
// year: it opens on its own. The router doesn't see these changes, which
// are written in place; its links between the pages go to the page alone
// (/travel), which shows the year remembered here and writes it in. The
// logo forgets it: the map as it first opens.

let remembered: string | null = null;

export const rememberYear = (year: string) => {
  remembered = year;
};

export const forgetYear = () => {
  remembered = null;
};

/** the year last picked, if `years` has it ('Total' they all have) */
export const rememberedYear = (years: readonly string[]): string | null =>
  remembered !== null && (remembered === 'Total' || years.includes(remembered))
    ? remembered
    : null;

/** A page's path: '' for 地图 (/), '/summary', '/travel' or
 * '/travel/summary'. */
export type YearPage = '' | '/summary' | '/travel' | '/travel/summary';

const ALL = 'all';
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

// the page alone, or with a year: /travel, /travel/2019, /travel/all
const yearAddress = (page: YearPage) =>
  new RegExp(`^${page}(?:/(\\d{4}|${ALL}))?/?$`);

/** Whether a path (without the site's base path) is the page's own, with a
 * year or none, not an open activity's or journey's. */
export const isYearPath = (pathname: string, page: YearPage) =>
  yearAddress(page).test(pathname);

/** The year a path names on the page, if `years` has it ('Total' for
 * every year). */
export const yearInPath = (
  pathname: string,
  page: YearPage,
  years: readonly string[]
): string | null => {
  const named = yearAddress(page).exec(pathname)?.[1];
  if (named === ALL) return 'Total';
  return named !== undefined && years.includes(named) ? named : null;
};

/** The page's path for a year: the page alone for its first one. */
export const yearPath = (page: YearPage, year: string, first: string) =>
  year === first ? page || '/' : `${page}/${year === 'Total' ? ALL : year}`;

const pathHere = () => {
  const path = window.location.pathname;
  return BASE && path.startsWith(BASE) ? path.slice(BASE.length) : path;
};

/** The year the address names on the page, not remembered. */
export const yearHere = (page: YearPage, years: readonly string[]) =>
  yearInPath(pathHere(), page, years);

/** The year in the address as the page opens, remembered for the others. */
export const yearInAddress = (
  page: YearPage,
  years: readonly string[]
): string | null => {
  const asked = yearInPath(pathHere(), page, years);
  if (asked !== null) rememberYear(asked);
  return asked;
};

/** The page's whole address for a year, with the base path and ?lang=. */
export const yearUrl = (page: YearPage, year: string, first: string) =>
  `${BASE}${yearPath(page, year, first)}${window.location.search}`;

/** The year shown, written into the address in place, the entry's state
 * (the router's) kept; never over an open activity's or journey's. */
export const showYear = (page: YearPage, year: string, first: string) => {
  if (!isYearPath(pathHere(), page)) return;
  const url = yearUrl(page, year, first) + window.location.hash;
  const now =
    window.location.pathname + window.location.search + window.location.hash;
  if (url === now) return;
  try {
    window.history.replaceState(window.history.state, '', url);
  } catch {
    // Safari allows only so many calls in a few seconds
  }
};
