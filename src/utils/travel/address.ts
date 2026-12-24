// The travel page's addresses: /travel, a year's (/travel/2019, /travel/all
// for every year: rememberYear.ts), the Fog of World footprint's tab's
// (/travel/fog), /travel/<journey id> for an open
// journey, as the map page has /activities/<id>, and /travel/<journey
// id>/<n> for its nth leg, counted from 1. An older link's hash
// (/travel#2025-xian) still opens its journey. `base` is the site's base
// path; the router's own pathname has none (pass '').

const withoutBase = (pathname: string, base: string) =>
  base && pathname.startsWith(base) ? pathname.slice(base.length) : pathname;

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return null; // a broken address such as /travel/%
  }
};

// a journey's address, and a leg's: /travel/2025-xian, /travel/2025-xian/3
const JOURNEY = /^\/travel\/([^/]+)(?:\/([1-9]\d*))?\/?$/;
// the words a journey's id can't be (dataset.ts): a year's address, every
// year's, the footprint's, and the summary's (/travel/summary,
// /travel/summary/2019)
const NOT_JOURNEY = /^(?:\d{4}|all|fog|summary)$/;

/** The address of the Fog of World footprint's tab. */
export const FOG_PATH = '/travel/fog';

/** Whether the address is the footprint's tab's. */
export const isFogPath = (pathname: string, base = '') =>
  /^\/travel\/fog\/?$/.test(withoutBase(pathname, base));

/** Whether the address is the travel page's: none open, a year, a
 * journey, or a leg of one; not the summary's. */
export const isTravelPath = (pathname: string, base = '') => {
  const path = withoutBase(pathname, base);
  const named = JOURNEY.exec(path);
  return /^\/travel\/?$/.test(path) || (!!named && named[1] !== 'summary');
};

/** The journey id an address names, whether or not there is one by it. */
export function journeyInAddress(
  pathname: string,
  hash: string,
  base = ''
): string | null {
  const path = withoutBase(pathname, base);
  const named = JOURNEY.exec(path);
  // a year's address names none, nor the summary's
  if (named) return NOT_JOURNEY.test(named[1]) ? null : decode(named[1]);
  if (/^\/travel\/?$/.test(path) && hash.length > 1)
    return decode(hash.slice(1));
  return null;
}

/** The leg the address names in its journey, counted from 1, whether or
 * not the journey has one by that number. */
export function legInAddress(pathname: string, base = ''): number | null {
  const named = JOURNEY.exec(withoutBase(pathname, base));
  return named?.[2] ? Number(named[2]) : null;
}

/** The address of a journey, of its nth leg (counted from 1), or of the
 * page with none open. */
export const travelPath = (id: string | null, leg: number | null = null) =>
  id === null
    ? '/travel'
    : `/travel/${encodeURIComponent(id)}${leg === null ? '' : `/${leg}`}`;
