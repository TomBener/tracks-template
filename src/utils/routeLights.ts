// The lights on the globe: one for each cell of some 10 km that routes went
// through. From space a city is one light; closer, the roads out of it are
// a string of them. Summed up at build time for every year's routes
// (virtual:footprint, in vite.config.ts), and on the page for the routes
// shown, which are lit brighter.

// The side of a cell, in degrees: some 10 km.
const CELL = 0.1;

// [longitude, latitude, activities through the cell, the cell's key]. The
// light sits where the routes in the cell are on average, not at its middle.
export type RouteLight = [number, number, number, number];

// one number for each cell, the same at build time and on the page
const keyOf = (lng: number, lat: number) =>
  (Math.floor(lng / CELL) + 1800) * 4000 + Math.floor(lat / CELL) + 900;

/** The lights of some routes, each a list of [longitude, latitude] points. */
export const routeLights = (
  routes: Iterable<ArrayLike<number>[]>
): RouteLight[] => {
  const cells = new Map<
    number,
    { lng: number; lat: number; points: number; count: number }
  >();
  // the cells the current route went through, to count it once in each
  const seen = new Set<number>();
  for (const points of routes) {
    seen.clear();
    for (const point of points) {
      const [lng, lat] = [point[0], point[1]];
      const key = keyOf(lng, lat);
      let cell = cells.get(key);
      if (!cell) {
        cell = { lng: 0, lat: 0, points: 0, count: 0 };
        cells.set(key, cell);
      }
      cell.lng += lng;
      cell.lat += lat;
      cell.points += 1;
      if (!seen.has(key)) {
        seen.add(key);
        cell.count += 1;
      }
    }
  }
  return [...cells].map(([key, { lng, lat, points, count }]) => [
    Number((lng / points).toFixed(3)),
    Number((lat / points).toFixed(3)),
    count,
    key,
  ]);
};
