// The footprint recorded by the Fog of World app (世界迷雾), kept as its
// own sync data in src/static/fog-of-world: a valid "Sync" folder,
// which the app can sync back in. The app records where the phone has been
// and nothing else: no time, no order, no activities.
//
// The format, as read by CaviarChen/fog-machine (editor/src/utils/
// FowTile.ts): the Web Mercator world is a grid of 512 × 512 tiles (zoom 9),
// one zlib-compressed file each. Inside, a 128 × 128 index of blocks
// (little-endian u16, 0 for none, else the block's number from 1), then the
// blocks, 515 bytes each: a 64 × 64 bitmap, rows of 8 bytes with the left
// pixel in the high bit, a set bit for a pixel visited; then 3 bytes, the
// region the block is in and the count of its set bits. The world is so
// 2^22 pixels wide: a pixel is 9.6 m at the equator, 8 m or so in China.
//
// Nothing here reads files or compresses: vite.config.ts hands in the bytes
// and the zlib functions (node:zlib), so the module runs in tests as is.

import { FOG_UNTIL } from '../static/site.ts';

// The day of the last journey the footprint shows (its files keep no
// dates), one of the site's settings: the tab draws the journeys up to it
// over the footprint.
export { FOG_UNTIL };

// FOG_UNTIL as the page writes it: 2019 年 12 月 31 日, 31 Dec 2019; the
// page adds 前后, about, the footprint having no dates of its own
const [untilY, untilM, untilD] = FOG_UNTIL.split('-').map(Number);
export const FOG_UNTIL_ZH = `${untilY} 年 ${untilM} 月 ${untilD} 日`;
export const FOG_UNTIL_EN = new Date(
  Date.UTC(untilY, untilM - 1, untilD)
).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** The world is 2^22 of the app's pixels wide. */
export const WORLD_BITS = 22;
const MAP_WIDTH = 512;
const BLOCKS_PER_TILE = 128;
const BLOCK_WIDTH = 64;
const BITMAP_BYTES = (BLOCK_WIDTH * BLOCK_WIDTH) / 8;
const BLOCK_BYTES = BITMAP_BYTES + 3;
const INDEX_BYTES = BLOCKS_PER_TILE * BLOCKS_PER_TILE * 2;
const EARTH_CIRCUMFERENCE_M = 40075016.686;

// A tile's id (y * 512 + x) is in its file name, each digit as a letter,
// after four characters of an MD5 and before two that check the last two
// digits: e.g. "1d26lotihwzx" is tile 107923. iCloud names a copy it keeps
// from a sync conflict "<name> 2", which reads as no tile.
const DIGITS = 'olhwjsktri';
const CHECK = 'eizxdwknmo';

/** The tile id in a sync file's name, or null for another file. */
export const tileIdFromName = (name: string): number | null => {
  const letters = name.slice(4, -2);
  if (!/^[olhwjsktri]+$/.test(letters)) return null;
  const id = [...letters].map((c) => DIGITS.indexOf(c)).join('');
  const check = [...id]
    .map((d) => CHECK[Number(d)])
    .join('')
    .slice(-2);
  return name.slice(-2) === check ? Number(id) : null;
};

/** The visited pixels, in the app's world pixels (0 to 2^22). */
export interface FogPixels {
  x: number[];
  y: number[];
}

/**
 * Add the visited pixels of one tile (its file's bytes, inflated) to
 * `into`. A block whose count doesn't match its bitmap throws: the file is
 * damaged.
 */
export const readTile = (id: number, data: Uint8Array, into: FogPixels) => {
  const tileX = (id % MAP_WIDTH) * BLOCKS_PER_TILE * BLOCK_WIDTH;
  const tileY = Math.floor(id / MAP_WIDTH) * BLOCKS_PER_TILE * BLOCK_WIDTH;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let i = 0; i < BLOCKS_PER_TILE * BLOCKS_PER_TILE; i++) {
    const number = view.getUint16(i * 2, true);
    if (!number) continue;
    const at = INDEX_BYTES + (number - 1) * BLOCK_BYTES;
    if (at + BLOCK_BYTES > data.length) {
      throw new Error(`tile ${id}: block ${i} is past the end of the file`);
    }
    const left = tileX + (i % BLOCKS_PER_TILE) * BLOCK_WIDTH;
    const top = tileY + Math.floor(i / BLOCKS_PER_TILE) * BLOCK_WIDTH;
    let visited = 0;
    for (let row = 0; row < BLOCK_WIDTH; row++) {
      for (let col = 0; col < 8; col++) {
        const byte = data[at + row * 8 + col];
        if (!byte) continue;
        for (let bit = 0; bit < 8; bit++) {
          if (byte & (0x80 >> bit)) {
            into.x.push(left + col * 8 + bit);
            into.y.push(top + row);
            visited++;
          }
        }
      }
    }
    const count = (view.getUint16(at + BITMAP_BYTES + 1, false) & 0x3fff) >> 1;
    if (count !== visited) {
      throw new Error(
        `tile ${id}: block ${i} counts ${count} pixels, its bitmap ${visited}`
      );
    }
  }
};

const longitudeOf = (x: number) => (x / 2 ** WORLD_BITS) * 360 - 180;
const latitudeOf = (y: number) =>
  (Math.atan(Math.sinh(Math.PI - (2 * Math.PI * y) / 2 ** WORLD_BITS)) * 180) /
  Math.PI;

// The map draws the footprint from vector tiles (the Mapbox Vector Tile
// format), as lines it gives a width on screen: a road a pixel wide stays
// some 2 pixels wide at every zoom. Raster tiles halved it at every half
// zoom, where the map swapped a zoom's tiles for the next one's. A tile is
// TILE_CELLS cells across, a cell a screen pixel at the tile's own zoom:
// one of the app's pixels at MAX_ZOOM, twice as wide each zoom out. The map
// enlarges MAX_ZOOM's tiles further in.
const TILE_CELLS = 512;
const TILE_BITS = Math.log2(TILE_CELLS);
export const MAX_ZOOM = WORLD_BITS - TILE_BITS;
// a tile's coordinates: 8 to a cell, a cell's line through its middle
const EXTENT = 4096;
const UNIT = EXTENT / TILE_CELLS;
/** The tiles' one layer. */
export const FOG_LAYER = 'fog';

/**
 * The cells of one zoom with a visited pixel in them, by tile ("z/x/y"),
 * each a bitset of TILE_CELLS × TILE_CELLS, row by row.
 */
export const cellTiles = (
  pixels: FogPixels,
  zoom: number
): Map<string, Uint8Array> => {
  const shift = MAX_ZOOM - zoom;
  const tiles = new Map<string, Uint8Array>();
  for (let k = 0; k < pixels.x.length; k++) {
    const x = pixels.x[k] >> shift;
    const y = pixels.y[k] >> shift;
    const key = `${zoom}/${x >> TILE_BITS}/${y >> TILE_BITS}`;
    let bits = tiles.get(key);
    if (!bits) {
      bits = new Uint8Array((TILE_CELLS * TILE_CELLS) / 8);
      tiles.set(key, bits);
    }
    const i = (y & (TILE_CELLS - 1)) * TILE_CELLS + (x & (TILE_CELLS - 1));
    bits[i >> 3] |= 0x80 >> (i & 7);
  }
  return tiles;
};

// A tile's window: its cells and a ring of one round them, whose lines
// reach into it (half a line's width is at most a cell). Made at the first
// tile and kept, cleared after each.
const SIDE = TILE_CELLS + 2;
let inWindow = new Uint8Array(0);
// each cell's lines not drawn yet, a bit for each way out of it: east,
// south-east, south, south-west, west, north-west, north, north-east
let ways = new Uint8Array(0);
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
const STEP = DX.map((dx, d) => dx + DY[d] * SIDE);
const STRAIGHTEN = 1;
// the square of the distance from p to the segment from a to b
const distance2 = (
  [px, py]: [number, number],
  [ax, ay]: [number, number],
  [bx, by]: [number, number]
) => {
  const [dx, dy] = [bx - ax, by - ay];
  const length2 = dx * dx + dy * dy;
  const t = length2
    ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2))
    : 0;
  const [ex, ey] = [ax + t * dx - px, ay + t * dy - py];
  return ex * ex + ey * ey;
};
// the points of a line to keep, so that it stays within `tolerance` of the
// rest (Douglas–Peucker)
const straighten = (line: [number, number][], tolerance: number) => {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const spans: [number, number][] = [[0, line.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    let [far, worst] = [tolerance * tolerance, -1];
    for (let k = a + 1; k < b; k++) {
      const d = distance2(line[k], line[a], line[b]);
      if (d > far) [far, worst] = [d, k];
    }
    if (worst >= 0) {
      keep[worst] = 1;
      spans.push([a, worst], [worst, b]);
    }
  }
  return line.filter((_, k) => keep[k]);
};
const lowestWay = (bits: number) => 31 - Math.clz32(bits & -bits);
const wayCount = (bits: number) => {
  let n = 0;
  for (let b = bits; b; b &= b - 1) n++;
  return n;
};

/**
 * The lines of one tile, in its coordinates (EXTENT across; those of its
 * ring are just outside): a line from each cell to each next to it, joined
 * end to end into as few lines as there are. Of a cell's two ways to the
 * one diagonally next to it, round a corner or across, only the way round:
 * a line as wide as a cell covers the corner. Each line is then
 * straightened as far as it stays within STRAIGHTEN of a cell of every
 * cell on it: the grid's stair steps go, a cell high and often two cells
 * thick, and a line 2 px wide still covers its cells but for slivers. A
 * cell with no other next to it is a dot, a line an eighth of a cell long. None for a tile
 * with no cell in its window.
 */
export const tileLines = (
  cells: Map<string, Uint8Array>,
  zoom: number,
  tx: number,
  ty: number
): [number, number][][] => {
  if (!inWindow.length) {
    inWindow = new Uint8Array(SIDE * SIDE);
    ways = new Uint8Array(SIDE * SIDE);
  }
  const filled: number[] = [];
  // the window's cells from this tile and its ring from the 8 round it
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const bits = cells.get(`${zoom}/${tx + dx}/${ty + dy}`);
      if (!bits) continue;
      const [x0, x1] =
        dx < 0
          ? [TILE_CELLS - 1, TILE_CELLS]
          : dx > 0
            ? [0, 1]
            : [0, TILE_CELLS];
      const [y0, y1] =
        dy < 0
          ? [TILE_CELLS - 1, TILE_CELLS]
          : dy > 0
            ? [0, 1]
            : [0, TILE_CELLS];
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = y * TILE_CELLS + x;
          if (dx === 0 && (x & 7) === 0 && !bits[i >> 3]) {
            x += 7;
            continue;
          }
          if (!(bits[i >> 3] & (0x80 >> (i & 7)))) continue;
          const v =
            (y + 1 + dy * TILE_CELLS) * SIDE + (x + 1 + dx * TILE_CELLS);
          inWindow[v] = 1;
          filled.push(v);
        }
      }
    }
  }
  const has = (v: number, d: number) => {
    const x = (v % SIDE) + DX[d];
    const y = Math.floor(v / SIDE) + DY[d];
    return (
      x >= 0 && x < SIDE && y >= 0 && y < SIDE && inWindow[v + STEP[d]] === 1
    );
  };
  const join = (v: number, d: number) => {
    ways[v] |= 1 << d;
    ways[v + STEP[d]] |= 1 << ((d + 4) & 7);
  };
  for (const v of filled) {
    if (has(v, 0)) join(v, 0);
    if (has(v, 2)) join(v, 2);
    if (has(v, 1) && !has(v, 0) && !has(v, 2)) join(v, 1);
    if (has(v, 3) && !has(v, 4) && !has(v, 2)) join(v, 3);
  }
  const at = (v: number): [number, number] => [
    ((v % SIDE) - 1) * UNIT + UNIT / 2,
    (Math.floor(v / SIDE) - 1) * UNIT + UNIT / 2,
  ];
  const lines: [number, number][][] = [];
  const dots = filled.filter((v) => !ways[v]);
  // from a cell along its lines not drawn yet, straight on where it can
  const walk = (start: number) => {
    const line = [at(start)];
    let v = start;
    let last = -1;
    while (ways[v]) {
      const d = last >= 0 && ways[v] & (1 << last) ? last : lowestWay(ways[v]);
      const next = v + STEP[d];
      ways[v] &= ~(1 << d);
      ways[next] &= ~(1 << ((d + 4) & 7));
      if (d === last) line[line.length - 1] = at(next);
      else line.push(at(next));
      last = d;
      v = next;
    }
    lines.push(straighten(line, STRAIGHTEN * UNIT));
  };
  // from the ends first, so that a line runs from one end to the next
  for (const v of filled) while (wayCount(ways[v]) % 2) walk(v);
  for (const v of filled) while (ways[v]) walk(v);
  for (const v of dots) {
    const [x, y] = at(v);
    lines.push([
      [x, y],
      [x + 1, y],
    ]);
  }
  for (const v of filled) inWindow[v] = 0;
  return lines;
};

const varint = (out: number[], n: number) => {
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
};
const zigzag = (n: number) => (n << 1) ^ (n >> 31);
const field = (out: number[], key: number, body: number[]) => {
  out.push(key);
  varint(out, body.length);
  for (const b of body) out.push(b);
};

/**
 * A vector tile with one layer, FOG_LAYER, of one feature holding all the
 * lines; with none, the layer has no feature (the empty tile).
 */
export const encodeTile = (lines: [number, number][][]): Uint8Array => {
  const geometry: number[] = [];
  let [cx, cy] = [0, 0];
  for (const line of lines) {
    line.forEach(([x, y], k) => {
      // MoveTo the first point, then LineTo the rest
      if (k === 0) varint(geometry, (1 << 3) | 1);
      if (k === 1) varint(geometry, ((line.length - 1) << 3) | 2);
      varint(geometry, zigzag(x - cx));
      varint(geometry, zigzag(y - cy));
      [cx, cy] = [x, y];
    });
  }
  const layer: number[] = [];
  // version 2, the name, the feature (a line string) and the extent
  layer.push(15 << 3, 2);
  field(layer, (1 << 3) | 2, [...new TextEncoder().encode(FOG_LAYER)]);
  if (lines.length) {
    const feature: number[] = [3 << 3, 2];
    field(feature, (4 << 3) | 2, geometry);
    field(layer, (2 << 3) | 2, feature);
  }
  layer.push(5 << 3);
  varint(layer, EXTENT);
  const tile: number[] = [];
  field(tile, (3 << 3) | 2, layer);
  return Uint8Array.from(tile);
};

// The cells the footprint is summed up in for the panel and the globe, in
// degrees: some 2 km, fine enough to tell the provinces apart.
const CELL = 0.02;

export interface FogSummary {
  pixels: number;
  // what the pixels cover, in km²
  area: number;
  // [[west, south], [east, north]]
  bounds: [[number, number], [number, number]];
  // [longitude, latitude, km²]: where the pixels of a cell are on average,
  // and what they cover
  cells: [number, number, number][];
}

/** The footprint as the travel page loads it, when its tab is opened
 * (fogOfWorld in vite.config.ts). */
export interface FogData extends FogSummary {
  // [province, km²], largest first
  provinces: [string, number][];
  // the map tiles' URL, {z}/{x}/{y} to fill in; the one empty tile; and
  // the tiles that exist, as "z/x/y" (every other is empty)
  tiles: string;
  empty: string;
  have: string[];
  maxzoom: number;
}

export const summarize = (pixels: FogPixels): FogSummary => {
  const metresPerPixel = EARTH_CIRCUMFERENCE_M / 2 ** WORLD_BITS;
  const cells = new Map<
    string,
    { lng: number; lat: number; n: number; area: number }
  >();
  let area = 0;
  let [west, south, east, north] = [180, 90, -180, -90];
  // a row of pixels has one latitude, and one size
  const rows = new Map<number, { lat: number; area: number }>();
  for (let k = 0; k < pixels.x.length; k++) {
    const y = pixels.y[k];
    let row = rows.get(y);
    if (!row) {
      const lat = latitudeOf(y + 0.5);
      const side = metresPerPixel * Math.cos((lat * Math.PI) / 180);
      row = { lat, area: (side * side) / 1e6 };
      rows.set(y, row);
    }
    const lng = longitudeOf(pixels.x[k] + 0.5);
    area += row.area;
    west = Math.min(west, longitudeOf(pixels.x[k]));
    east = Math.max(east, longitudeOf(pixels.x[k] + 1));
    south = Math.min(south, latitudeOf(y + 1));
    north = Math.max(north, latitudeOf(y));
    const key = `${Math.floor(lng / CELL)},${Math.floor(row.lat / CELL)}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { lng: 0, lat: 0, n: 0, area: 0 };
      cells.set(key, cell);
    }
    cell.lng += lng;
    cell.lat += row.lat;
    cell.n += 1;
    cell.area += row.area;
  }
  const round = (v: number, digits: number) => Number(v.toFixed(digits));
  return {
    pixels: pixels.x.length,
    area,
    bounds: [
      [round(west, 5), round(south, 5)],
      [round(east, 5), round(north, 5)],
    ],
    cells: [...cells.values()].map(({ lng, lat, n, area: a }) => [
      round(lng / n, 4),
      round(lat / n, 4),
      round(a, 5),
    ]),
  };
};

/**
 * The footprint's area in each region (a province), largest first, from
 * the cells of `summarize`: a cell counts in the region its middle is in.
 */
export const areaByRegion = (
  cells: FogSummary['cells'],
  regionOf: (point: [number, number]) => string | undefined
): [string, number][] => {
  const areas = new Map<string, number>();
  for (const [lng, lat, area] of cells) {
    const region = regionOf([lng, lat]);
    if (region) areas.set(region, (areas.get(region) ?? 0) + area);
  }
  return [...areas.entries()].sort((a, b) => b[1] - a[1]);
};
