import { useSyncExternalStore } from 'react';
import activities from 'virtual:activities';
import latestRoutes, { year as latestYear } from 'virtual:routes-latest';
import urls from 'virtual:routes-index';

// The routes (summary_polyline) come apart from the activities: the newest
// year's with the page, the others when a view needs them, or in the
// background once the page is up. A loaded route is set on its activity, so
// every helper that reads summary_polyline works as before; the version
// tells React that more have arrived.

const byId = new Map(
  activities.map((activity) => [activity.activity_id, activity])
);
const loaded = new Set<string>();
const pending = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;

const attach = (routes: Record<string, string>) => {
  for (const [id, polyline] of Object.entries(routes)) {
    const activity = byId.get(Number(id));
    if (activity) activity.summary_polyline = polyline;
  }
};

attach(latestRoutes);
loaded.add(latestYear);

const allYears = Object.keys(urls);
// the years still to load; 'Total' is all of them
const missing = (years: string[]) =>
  (years.includes('Total') ? allYears : years).filter(
    (year) => !loaded.has(year) && year in urls
  );

/** True when every route of these years is on its activity. */
export const routesLoaded = (years: string[]): boolean =>
  missing(years).length === 0;

// the year a link opened the page on, asked for by the page's head as it
// arrived (earlyRoutes in vite.config.ts), taken once
declare global {
  interface Window {
    __earlyRoutes?: Record<string, Promise<Response>>;
  }
}
const takeEarly = (year: string) => {
  const early = window.__earlyRoutes?.[year];
  if (early) delete window.__earlyRoutes![year];
  return early;
};

const fetchRoutes = async (year: string, priority: RequestPriority) => {
  const early = takeEarly(year);
  const response = await (early
    ? early.catch(() => fetch(urls[year]))
    : fetch(urls[year], { priority }));
  if (!response.ok) throw new Error(`${response.status} ${urls[year]}`);
  return (await response.json()) as Record<string, string>;
};

/**
 * Load the routes of these years. It rejects when one fails to load; asked
 * again, it fetches that year again. A view waiting for them asks at the
 * browser's usual priority; the prefetch below at a low one, so it doesn't
 * hold up what the page shows, such as the map's tiles.
 */
export const loadRoutes = (
  years: string[],
  priority: RequestPriority = 'auto'
): Promise<void> => {
  return Promise.all(
    missing(years).map((year) => {
      let load = pending.get(year);
      if (!load) {
        load = fetchRoutes(year, priority)
          .then((routes) => {
            attach(routes);
            loaded.add(year);
            version += 1;
            listeners.forEach((notify) => notify());
          })
          .finally(() => pending.delete(year));
        pending.set(year, load);
      }
      return load;
    })
  ).then(() => undefined);
};

/** Fetch the rest once the page has loaded and is idle. */
export const prefetchRoutes = () => {
  // a year that fails here loads when a view needs it
  const start = () => void loadRoutes(allYears, 'low').catch(() => {});
  const idle = () => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(start);
    else setTimeout(start, 1000);
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

/** Changes each time more routes arrive. */
export const useRoutesVersion = () =>
  useSyncExternalStore(subscribe, () => version);
