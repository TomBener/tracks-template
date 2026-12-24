import type { ComponentType } from 'react';
import type { Map as MapboxMap } from 'mapbox-gl';
import { hasTravelAccess } from '@/utils/scope';
import { loadTravelData } from '@/utils/travel/data';

// The pages whose code loads on demand, the two summary pages and the
// travel page: main.tsx renders each with use(). The header starts a page's
// download at once when its link is pointed at, and the summary page's
// also downloads ahead of time once the map page has loaded. The promise
// records its result on itself (status / value / reason), the way React
// reads a promise, so use() returns the page at once when its code is
// already in instead of suspending for a moment.
const pageLoader = (load: () => Promise<{ default: ComponentType }>) => {
  let loading: Promise<ComponentType> | undefined;
  const get = (): Promise<ComponentType> => {
    if (!loading) {
      const promise = load().then((module) => module.default);
      promise.then(
        (value) => Object.assign(promise, { status: 'fulfilled', value }),
        (reason) => {
          Object.assign(promise, { status: 'rejected', reason });
          // tried again the next time
          if (loading === promise) loading = undefined;
        }
      );
      loading = promise;
    }
    return loading;
  };
  // a download ahead of time: if it fails, opening the page deals with it
  const prefetch = () => {
    get().catch(() => {});
  };
  return { get, prefetch };
};

const summary = pageLoader(() => import('./total'));
export const loadSummary = summary.get;
export const prefetchSummary = summary.prefetch;

const travel = pageLoader(async () => {
  const [mod] = await Promise.all([import('./travel'), loadTravelData()]);
  return mod;
});
export const loadTravel = travel.get;
export const prefetchTravel = travel.prefetch;

const travelSummary = pageLoader(async () => {
  const [mod] = await Promise.all([
    import('./travelSummary'),
    loadTravelData(),
  ]);
  return mod;
});
export const loadTravelSummary = travelSummary.get;
export const prefetchTravelSummary = travelSummary.prefetch;

// The travel map's opening tiles (utils/travel/prefetchTiles.ts), fetched
// once a visit, when the map page's map has drawn all it shows and the
// browser has a moment, so they don't hold up that map's own: on a phone
// there is no pointing at the travel page's link to start anything early.
// That map works out which tiles they are, so only while it is still on
// the page and not full screen, laid out unlike the travel page; if not,
// the map page's next map tries again. Not on a connection that asks to
// save data, or a slow one.
type Connection = { saveData?: boolean; effectiveType?: string };
/** a connection that asks to save data, or a slow one: nothing ahead of time */
export const sparingConnection = () => {
  const connection = (navigator as Navigator & { connection?: Connection })
    .connection;
  return !!connection?.saveData || /2g/.test(connection?.effectiveType ?? '');
};
let tilesAsked = false;
export const prefetchTravelTiles = (map: MapboxMap) => {
  if (!hasTravelAccess()) return;
  if (tilesAsked || sparingConnection()) return;
  const fetchTiles = () => {
    const box = document.getElementById('map-container');
    if (
      tilesAsked ||
      !box?.contains(map.getContainer()) ||
      document.fullscreenElement
    )
      return;
    tilesAsked = true;
    import('@/utils/travel/prefetchTiles')
      .then((module) => module.prefetchOpeningTiles(map))
      .catch(() => {});
  };
  if ('requestIdleCallback' in window)
    requestIdleCallback(fetchTiles, { timeout: 5000 });
  else setTimeout(fetchTiles, 2000);
};
