// modules made from src/static/activities.json by splitActivities in
// vite.config.ts
declare module 'virtual:activities' {
  import type { Activity } from '@/utils/utils';
  const activities: Activity[];
  export default activities;
}

declare module 'virtual:routes-latest' {
  // the newest year with a route
  export const year: string;
  // summary_polyline by activity_id
  const routes: Record<string, string>;
  export default routes;
}

declare module 'virtual:routes-index' {
  // the URL of each older year's routes, a JSON file of summary_polyline by
  // activity_id, fetched on demand
  const urls: Record<string, string>;
  export default urls;
}

declare module 'virtual:footprint' {
  // where every year's routes went, in cells of some 10 km
  import type { RouteLight } from '@/utils/routeLights';
  const cells: RouteLight[];
  export default cells;
}

declare module 'virtual:activity-regions' {
  // the cities in China (and pieces of 兵团 land, and 深汕特别合作区) the
  // routes pass through, by the boundary tiles' ids, the provinces' ids by
  // name, and the US states the routes pass through, by their codes
  // (splitActivities in vite.config.ts)
  const regions: {
    cities: string[];
    pieces: string[];
    states: string[];
    provinces: Record<string, string>;
  };
  export default regions;
}

declare module 'virtual:activity-addresses' {
  // the whole address (but its postcode) of each activity whose address
  // virtual:activities cut, by activity_id, for the list's search
  // (src/utils/search.ts)
  const addresses: Record<string, string>;
  export default addresses;
}

declare module 'virtual:fog-of-world' {
  // the URL of the Fog of World footprint's data (FogData), a JSON file
  // under assets/travel/ (fogOfWorld in vite.config.ts), fetched when its
  // tab on the travel page is opened
  const url: string;
  export default url;
}

declare module 'virtual:travel-urls' {
  // URLs of the standalone travel dataset and activity-to-journey link map
  // emitted under assets/travel/ (travelData in vite.config.ts)
  const urls: {
    data: string;
    links: string;
  };
  export default urls;
}
