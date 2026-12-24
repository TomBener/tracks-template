import polyline from '@mapbox/polyline';

// China's provinces and cities from OpenStreetMap, as the maps' vector
// tiles light them (scripts/boundaries/build.mjs writes both). The site's
// build reads src/static/boundaries/units.json to tell which province and
// city a place or a route is in; the maps light what it finds by the same
// ids. Its shapes are simplified to about 50 m. The US is lit state by
// state the same way, from states.json (scripts/boundaries/world.py).

/** src/static/boundaries/units.json */
export type Units = {
  /** the OpenStreetMap data's date, the tiles' version */
  date: string;
  /** OSM id → [name, ISO 3166-2] */
  provinces: Record<string, [string, string]>;
  /** OSM id → [name, the province's id]; a municipality's (and 港澳台's)
   * city is the province itself, under the same id */
  cities: Record<string, [string, string]>;
  /** [city, piece, host, polygons of encoded rings ([lat, lon], 5 places)]:
   * a city's shape, and on their own its pieces of 兵团 land, which light
   * with their host city, and 深汕特别合作区, 深圳's, with no host */
  shapes: [string, string | null, string | null, string[][]][];
};

/** Where a point in China is, by the tiles' ids and names. */
export type Region = {
  province: string;
  provinceName: string;
  city: string;
  cityName: string;
  /** a piece of 兵团 land, or 深汕特别合作区: lit when a place in it is
   * visited, not with its city */
  piece?: string;
};

/** src/static/boundaries/states.json: the states of the countries the maps
 * light state by state (the US), from Overture's divisions
 * (scripts/boundaries/world.py), simplified to about 200 m */
export type States = {
  /** the Overture release */
  overture: string;
  /** ISO 3166-2 code → Chinese name */
  names: Record<string, string>;
  /** [code, polygons of encoded rings ([lat, lon], 5 places)] */
  shapes: [string, string[][]][];
};

type Ring = number[]; // x, y, x, y…
type Outline = {
  polygons: Ring[][];
  bbox: [number, number, number, number];
};
type Shape = Outline & {
  city: string;
  piece?: string;
};

/** Polygons of encoded rings ([lat, lon], 5 places), and their box. */
function outline(polygons: string[][]): Outline {
  const bbox: Outline['bbox'] = [Infinity, Infinity, -Infinity, -Infinity];
  const rings = polygons.map((poly) =>
    poly.map((encoded) => {
      const ring: Ring = [];
      for (const [lat, lon] of polyline.decode(encoded, 5)) {
        ring.push(lon, lat);
        if (lon < bbox[0]) bbox[0] = lon;
        if (lat < bbox[1]) bbox[1] = lat;
        if (lon > bbox[2]) bbox[2] = lon;
        if (lat > bbox[3]) bbox[3] = lat;
      }
      return ring;
    })
  );
  return { polygons: rings, bbox };
}

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i];
    const yi = ring[i + 1];
    const xj = ring[j];
    const yj = ring[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

const inShape = (shape: Outline, x: number, y: number) =>
  shape.polygons.some(
    ([outer, ...holes]) =>
      inRing(x, y, outer) && !holes.some((hole) => inRing(x, y, hole))
  );

const inBox = ({ bbox }: Outline, x: number, y: number) =>
  x >= bbox[0] && x <= bbox[2] && y >= bbox[1] && y <= bbox[3];

// how far off every shape a place may lie and still count as in the
// nearest, in degrees (about 20 km): an island the shapes leave out (嵊泗)
const NEAR = 0.2;

/** Of the shapes given, the one with a corner nearest the point, within
 * NEAR. */
function nearestOf<T extends Outline>(
  shapes: Iterable<T>,
  x: number,
  y: number
): T | undefined {
  let nearest: T | undefined;
  let best = NEAR;
  for (const s of shapes)
    for (const [outer] of s.polygons)
      for (let i = 0; i < outer.length; i += 2) {
        const d = Math.hypot(outer[i] - x, outer[i + 1] - y);
        if (d < best) [best, nearest] = [d, s];
      }
  return nearest;
}
// the grid the shapes are filed in, degrees
const CELL = 1;

/**
 * A function from a point (longitude, latitude) to the province and city it
 * lies in, or with `near` the nearest within about 20 km; undefined outside
 * China. Places take the nearest; routes and the footprint, whose points
 * off the shapes are at sea or abroad, don't.
 */
export function locator(units: Units, { near = false } = {}) {
  const shapes: Shape[] = units.shapes.map(([city, piece, , polygons]) => ({
    city,
    piece: piece ?? undefined,
    ...outline(polygons),
  }));
  const grid = new Map<string, Shape[]>();
  const cell = (x: number, y: number) =>
    `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  for (const shape of shapes) {
    const [x0, y0, x1, y1] = shape.bbox;
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++)
      for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) {
        const key = `${x},${y}`;
        const list = grid.get(key);
        if (list) list.push(shape);
        else grid.set(key, [shape]);
      }
  }
  const region = (shape: Shape): Region => {
    const [cityName, province] = units.cities[shape.city];
    return {
      province,
      provinceName: units.provinces[province][0],
      city: shape.city,
      cityName,
      ...(shape.piece ? { piece: shape.piece } : {}),
    };
  };
  let last: Shape | undefined;
  return ([x, y]: [number, number]): Region | undefined => {
    // a route's next point is mostly in the last one's shape
    if (last && inShape(last, x, y)) return region(last);
    const inside = (grid.get(cell(x, y)) ?? []).find(
      (s) => inBox(s, x, y) && inShape(s, x, y)
    );
    if (inside) {
      last = inside;
      return region(inside);
    }
    if (!near) return undefined;
    const around = new Set<Shape>();
    for (const dx of [-NEAR, 0, NEAR])
      for (const dy of [-NEAR, 0, NEAR])
        for (const s of grid.get(cell(x + dx, y + dy)) ?? []) around.add(s);
    const nearest = nearestOf(around, x, y);
    return nearest && region(nearest);
  };
}

/**
 * A function from a point (longitude, latitude) to the code of the state it
 * lies in (US-MA), or with `near` the nearest within about 20 km; undefined
 * elsewhere. As with locator, places take the nearest and routes don't.
 */
export function stateLocator(states: States, { near = false } = {}) {
  const shapes = states.shapes.map(([code, polygons]) => ({
    code,
    ...outline(polygons),
  }));
  let last: (typeof shapes)[number] | undefined;
  return ([x, y]: [number, number]): string | undefined => {
    if (last && inShape(last, x, y)) return last.code;
    const inside = shapes.find((s) => inBox(s, x, y) && inShape(s, x, y));
    if (inside) {
      last = inside;
      return inside.code;
    }
    if (!near) return undefined;
    const around = shapes.filter(
      ({ bbox }) =>
        x >= bbox[0] - NEAR &&
        x <= bbox[2] + NEAR &&
        y >= bbox[1] - NEAR &&
        y <= bbox[3] + NEAR
    );
    return nearestOf(around, x, y)?.code;
  };
}

/** The ids the maps light, by the places or routes found in them. */
export type Lit = {
  provinces: string[];
  cities: string[];
  /** pieces of 兵团 land, and 深汕特别合作区, with a place in them */
  pieces: string[];
};

/** What a set of regions lights: their provinces, cities and pieces. */
export function litOf(
  regions: Iterable<
    { province: string; city: string; piece?: string } | undefined
  >
): Lit {
  const provinces = new Set<string>();
  const cities = new Set<string>();
  const pieces = new Set<string>();
  for (const r of regions) {
    if (!r) continue;
    provinces.add(r.province);
    if (r.piece) pieces.add(r.piece);
    else cities.add(r.city);
  }
  return {
    provinces: [...provinces].sort(),
    cities: [...cities].sort(),
    pieces: [...pieces].sort(),
  };
}
