import travelUrls from 'virtual:travel-urls';
import fogUrl from 'virtual:fog-of-world';
import type { FogData } from '@/utils/fogOfWorld';
import { reloadForNewBuild } from '@/utils/newBuild';
import type { JourneyLink } from './dataset';
import type { Dataset } from './types';

// Travel data, activity-to-journey links and the Fog of World footprint live
// in standalone JSON files under /assets/travel/ (served at /__travel/ and
// /__fog/ in `pnpm dev`), never in the app's JS chunks, so middleware.ts can
// block them for sport-only links.
// Each promise records status / value / reason on itself for React's use(),
// the same way loadPages.ts caches page chunks, and `now()` gives what has
// come without waiting, or undefined.
// A file a redeploy has removed comes back as the app's page, 200 and HTML
// (the rewrite in vercel.json): the page reloads for the new build, as for
// a chunk that is gone (newBuild.ts), and waits for that meanwhile.
function jsonLoader<T>(
  url: string,
  takeEarly?: () => Promise<Response> | undefined
) {
  let loading: Promise<T> | undefined;
  let loaded: T | undefined;
  const get = (): Promise<T> => {
    if (!loading) {
      const early = takeEarly?.();
      const response = early ? early.catch(() => fetch(url)) : fetch(url);
      const promise = response.then((res) => {
        if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
        if (!res.headers.get('content-type')?.includes('json')) {
          if (reloadForNewBuild()) return new Promise<T>(() => {});
          throw new Error(`${url} is gone: the site has a newer build`);
        }
        return res.json() as Promise<T>;
      });
      promise.then(
        (value) => {
          loaded = value;
          Object.assign(promise, { status: 'fulfilled', value });
        },
        (reason) => {
          Object.assign(promise, { status: 'rejected', reason });
          if (loading === promise) loading = undefined;
        }
      );
      loading = promise;
    }
    return loading;
  };
  return Object.assign(get, { now: () => loaded });
}

// the links, asked for by the page's head as it arrived (earlyTravelLinks
// in vite.config.ts), taken once
declare global {
  interface Window {
    __earlyTravelLinks?: Promise<Response>;
  }
}
const takeEarlyLinks = () => {
  const early = globalThis.window?.__earlyTravelLinks;
  if (early) delete window.__earlyTravelLinks;
  return early;
};

export const loadTravelData = jsonLoader<Dataset>(travelUrls.data);
export const loadTravelLinks = jsonLoader<Record<number, JourneyLink[]>>(
  travelUrls.links,
  takeEarlyLinks
);
// the Fog of World footprint, the first time its tab is opened
export const loadFog = jsonLoader<FogData>(fogUrl);
