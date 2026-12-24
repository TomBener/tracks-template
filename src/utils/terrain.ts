import type { Coordinate } from '@/utils/utils';
import type { Streams } from '@/hooks/useStreams';
import { haversine } from '@/utils/routeAnimation';
import { MAPBOX_TOKEN } from '@/utils/const';

// Mapbox Terrain-DEM, through the map's own token: the 3D map's terrain and
// relief come with the map loads; the profile's tiles below, fetched here,
// are Raster Tiles API requests, billed on their own (750,000 a month free).
// The AWS tiles they replaced (one S3 region, over HTTP/1.1) came about
// four times slower.
const DEM_TILESET = 'mapbox.mapbox-terrain-dem-v1';
// Mapbox's credit, as its tilesets give it but for their © OpenStreetMap,
// which the basemap's (CARTO's) already gives: one fewer in the line along
// the foot of the map. The feedback link's address is filled in by the map.
export const MAPBOX_ATTRIBUTION =
  '<a href="https://www.mapbox.com/about/maps/" target="_blank">© Mapbox</a> ' +
  '<a class="mapbox-improve-map" href="https://apps.mapbox.com/feedback/" target="_blank">Improve this map</a>';
export const DEM_SOURCE = {
  url: `mapbox://${DEM_TILESET}`,
  attribution: MAPBOX_ATTRIBUTION,
  tileSize: 512,
  maxzoom: 14,
};
// the same tiles, lossless, for reading heights off; @2x for 512 pixels a
// side, not 256
const DEM_TILES = `https://api.mapbox.com/v4/${DEM_TILESET}/{z}/{x}/{y}@2x.pngraw?access_token=${MAPBOX_TOKEN}`;

const TILE_SIZE = 512;
const SAMPLES = 240;

export interface RouteProfile {
  // evenly spaced along the route
  points: Coordinate[];
  // metres from the start
  distance: number[];
  // metres above sea level, from the watch or the terrain
  elevation: number[];
  // index of the highest point
  summit: number;
  min: number;
  max: number;
}

/**
 * The route's length in metres, and the point a fraction (0 to 1) of the
 * way along it.
 */
export const routeWalker = (route: Coordinate[]) => {
  const along = [0];
  for (let i = 1; i < route.length; i++) {
    along.push(along[i - 1] + haversine(route[i - 1], route[i]));
  }
  const length = along[along.length - 1];
  const at = (fraction: number): Coordinate => {
    const d = Math.min(1, Math.max(0, fraction)) * length;
    // the first point at or past d
    let lo = 1;
    let hi = route.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (along[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const span = along[lo] - along[lo - 1];
    const f = span > 0 ? (d - along[lo - 1]) / span : 0;
    const [lng1, lat1] = route[lo - 1];
    const [lng2, lat2] = route[lo];
    return [lng1 + (lng2 - lng1) * f, lat1 + (lat2 - lat1) * f];
  };
  return { length, at };
};

const withSummit = (
  points: Coordinate[],
  distance: number[],
  elevation: number[]
): RouteProfile => {
  let summit = 0;
  for (let i = 1; i < elevation.length; i++) {
    if (elevation[i] > elevation[summit]) summit = i;
  }
  return {
    points,
    distance,
    elevation,
    summit,
    min: Math.min(...elevation),
    max: elevation[summit],
  };
};

/**
 * The elevation profile the watch recorded, spaced evenly along the route
 * like the terrain's. Null when the activity has no altitude or distance.
 */
export const streamsProfile = (
  route: Coordinate[],
  streams: Streams
): RouteProfile | null => {
  const { distance: along, altitude } = streams;
  if (route.length < 2 || !along || !altitude) return null;
  const samples = along
    .map((d, i) => [d, altitude[i]])
    .filter((s): s is [number, number] => s[1] !== null);
  if (samples.length < 2) return null;
  const first = samples[0][0];
  const length = samples[samples.length - 1][0] - first;
  if (length <= 0) return null;

  const walker = routeWalker(route);
  const points: Coordinate[] = [];
  const distance: number[] = [];
  const elevation: number[] = [];
  for (let s = 0, j = 1; s < SAMPLES; s++) {
    const d = (length * s) / (SAMPLES - 1);
    while (j < samples.length - 1 && samples[j][0] - first < d) j++;
    const [d1, e1] = samples[j - 1];
    const [d2, e2] = samples[j];
    const f = d2 > d1 ? (first + d - d1) / (d2 - d1) : 0;
    points.push(walker.at(s / (SAMPLES - 1)));
    distance.push(d);
    elevation.push(e1 + (e2 - e1) * Math.min(1, Math.max(0, f)));
  }
  return withSummit(points, distance, elevation);
};

const toRad = (deg: number) => (deg * Math.PI) / 180;

// fractional tile coordinates of a point at zoom z (web mercator)
const tileXY = ([lng, lat]: Coordinate, z: number) => {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const y =
    ((1 - Math.log(Math.tan(toRad(lat)) + 1 / Math.cos(toRad(lat))) / Math.PI) /
      2) *
    n;
  return [x, y];
};

/**
 * The height, in metres, a Terrain-RGB tile's pixels (`data`, RGBA) give at
 * a point in it: `x` and `y` are its tile coordinates, whose fractions are
 * where in the tile.
 */
export const heightAt = (data: Uint8ClampedArray, x: number, y: number) => {
  const px = Math.min(TILE_SIZE - 1, Math.floor((x % 1) * TILE_SIZE));
  const py = Math.min(TILE_SIZE - 1, Math.floor((y % 1) * TILE_SIZE));
  const i = (py * TILE_SIZE + px) * 4;
  return -10000 + (data[i] * 65536 + data[i + 1] * 256 + data[i + 2]) * 0.1;
};

// Decoded tiles, a megabyte each, so a route revisited is instant: the
// latest MOST_TILES (a route reads up to 20).
const MOST_TILES = 48;
const tiles = new Map<string, Promise<Uint8ClampedArray | null>>();

const loadTile = (z: number, x: number, y: number) => {
  const key = `${z}/${x}/${y}`;
  let tile = tiles.get(key);
  if (tile) {
    // the latest again
    tiles.delete(key);
    tiles.set(key, tile);
    return tile;
  }
  tile = fetch(
    DEM_TILES.replace('{z}', `${z}`)
      .replace('{x}', `${x}`)
      .replace('{y}', `${y}`)
  )
    .then((response) => {
      // open sea has no tile; any other failure is retried on the next route
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${response.status}`);
      return response.blob();
    })
    .then((blob) =>
      // the pixels as stored: they are heights, not colours
      blob
        ? createImageBitmap(blob, {
            colorSpaceConversion: 'none',
            premultiplyAlpha: 'none',
          })
        : null
    )
    .then((bitmap) => {
      if (!bitmap) return null;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TILE_SIZE;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) {
        bitmap.close();
        return null;
      }
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      return context.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
    })
    .catch(() => {
      tiles.delete(key);
      return null;
    });
  tiles.set(key, tile);
  // the one used longest ago goes
  if (tiles.size > MOST_TILES) tiles.delete(tiles.keys().next().value!);
  return tile;
};

// the most detailed zoom at which the route spans at most 4 tiles a side
const zoomFor = (points: Coordinate[]) => {
  for (let z = 14; z > 8; z--) {
    const xs = points.map((p) => tileXY(p, z)[0]);
    const ys = points.map((p) => tileXY(p, z)[1]);
    const span = Math.max(
      Math.floor(Math.max(...xs)) - Math.floor(Math.min(...xs)),
      Math.floor(Math.max(...ys)) - Math.floor(Math.min(...ys))
    );
    if (span < 4) return z;
  }
  return 8;
};

/**
 * The route's elevation profile, read from the terrain tiles, for an
 * activity without the watch's (see streamsProfile). The terrain is smoother
 * than a barometer, so its climbs come out lower than the recorded ones.
 */
export const routeProfile = async (
  route: Coordinate[]
): Promise<RouteProfile | null> => {
  if (route.length < 2) return null;
  const walker = routeWalker(route);
  if (walker.length === 0) return null;

  // resample evenly, so the profile's x axis is distance
  const points: Coordinate[] = [];
  const distance: number[] = [];
  for (let s = 0; s < SAMPLES; s++) {
    points.push(walker.at(s / (SAMPLES - 1)));
    distance.push((walker.length * s) / (SAMPLES - 1));
  }

  const z = zoomFor(points);
  const pixels = points.map((p) => {
    const [x, y] = tileXY(p, z);
    return { x, y };
  });
  const needed = new Set(
    pixels.map(({ x, y }) => `${Math.floor(x)}/${Math.floor(y)}`)
  );
  const loaded = new Map<string, Uint8ClampedArray | null>();
  await Promise.all(
    [...needed].map(async (key) => {
      const [x, y] = key.split('/').map(Number);
      loaded.set(key, await loadTile(z, x, y));
    })
  );

  const raw = pixels.map(({ x, y }) => {
    const data = loaded.get(`${Math.floor(x)}/${Math.floor(y)}`);
    return data ? heightAt(data, x, y) : NaN;
  });
  if (raw.every(Number.isNaN)) return null;

  // Terrain tiles can have holes, filled with nonsense (the AWS tiles used
  // before had -257 m beside a reservoir near Hangzhou). A change steeper than 100%, plus 10 m of slack, is not
  // ground anyone walked or rode: drop it and bridge the gap.
  const sorted = raw.filter((e) => !Number.isNaN(e)).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  let anchor = Number.isNaN(raw[0]) || Math.abs(raw[0] - median) > 300 ? -1 : 0;
  for (let i = anchor + 1; i < raw.length; i++) {
    const from = anchor < 0 ? median : raw[anchor];
    const activity = anchor < 0 ? 0 : distance[i] - distance[anchor];
    if (Math.abs(raw[i] - from) > 10 + activity + (anchor < 0 ? 300 : 0)) {
      raw[i] = NaN;
    } else if (!Number.isNaN(raw[i])) {
      anchor = i;
    }
  }
  raw.forEach((e, i) => {
    if (!Number.isNaN(e)) return;
    let a = i - 1;
    while (a >= 0 && Number.isNaN(raw[a])) a--;
    let b = i + 1;
    while (b < raw.length && Number.isNaN(raw[b])) b++;
    if (a < 0 && b >= raw.length) raw[i] = median;
    else if (a < 0) raw[i] = raw[b];
    else if (b >= raw.length) raw[i] = raw[a];
    else raw[i] = raw[a] + ((raw[b] - raw[a]) * (i - a)) / (b - a);
  });

  // a short moving average takes the pixel steps out of the line
  const elevation = raw.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (
      let k = Math.max(0, i - 2);
      k <= Math.min(raw.length - 1, i + 2);
      k++
    ) {
      if (!Number.isNaN(raw[k])) {
        sum += raw[k];
        count++;
      }
    }
    return count ? sum / count : 0;
  });

  return withSummit(points, distance, elevation);
};

// the ground counted as around a route: this far beyond it each way
const AROUND = 1000;
// points read a side, over that ground
const AREA_SAMPLES = 64;

/**
 * How much the ground rises and falls around a route, in metres: the span
 * of the terrain's heights over the route and AROUND metres beyond it, the
 * highest and lowest 2% left out (a hole in the tiles, a tower). Null with
 * no tiles to read.
 */
export const areaRelief = async (
  route: Coordinate[]
): Promise<number | null> => {
  if (!route.length) return null;
  const lngs = route.map(([lng]) => lng);
  const lats = route.map(([, lat]) => lat);
  const middle = (Math.min(...lats) + Math.max(...lats)) / 2;
  const dLat = AROUND / 111320;
  const dLng = AROUND / (111320 * Math.cos(toRad(middle)));
  const west = Math.min(...lngs) - dLng;
  const east = Math.max(...lngs) + dLng;
  const south = Math.min(...lats) - dLat;
  const north = Math.max(...lats) + dLat;

  // the most detailed zoom at which the ground spans at most 2 tiles a side
  let z = 12;
  for (; z > 6; z--) {
    const [x1, y1] = tileXY([west, north], z);
    const [x2, y2] = tileXY([east, south], z);
    if (
      Math.floor(x2) - Math.floor(x1) < 2 &&
      Math.floor(y2) - Math.floor(y1) < 2
    )
      break;
  }

  const points: Coordinate[] = [];
  for (let i = 0; i < AREA_SAMPLES; i++) {
    for (let j = 0; j < AREA_SAMPLES; j++) {
      points.push([
        west + ((east - west) * (i + 0.5)) / AREA_SAMPLES,
        south + ((north - south) * (j + 0.5)) / AREA_SAMPLES,
      ]);
    }
  }
  const pixels = points.map((p) => tileXY(p, z));
  const needed = new Set(
    pixels.map(([x, y]) => `${Math.floor(x)}/${Math.floor(y)}`)
  );
  const loaded = new Map<string, Uint8ClampedArray | null>();
  await Promise.all(
    [...needed].map(async (key) => {
      const [x, y] = key.split('/').map(Number);
      loaded.set(key, await loadTile(z, x, y));
    })
  );
  const heights: number[] = [];
  pixels.forEach(([x, y]) => {
    const data = loaded.get(`${Math.floor(x)}/${Math.floor(y)}`);
    if (data) heights.push(heightAt(data, x, y));
  });
  if (!heights.length) return null;
  heights.sort((a, b) => a - b);
  const at = (q: number) => heights[Math.floor(q * (heights.length - 1))];
  return at(0.98) - at(0.02);
};
