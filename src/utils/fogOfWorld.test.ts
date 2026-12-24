/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import {
  FOG_LAYER,
  MAX_ZOOM,
  type FogPixels,
  areaByRegion,
  cellTiles,
  encodeTile,
  readTile,
  summarize,
  tileIdFromName,
  tileLines,
} from './fogOfWorld';

const INDEX_BYTES = 128 * 128 * 2;

// a tile file's bytes (inflated) with one block at (bx, by) holding these
// pixels of it, and the count the app writes after the bitmap
const tileWith = (
  bx: number,
  by: number,
  pixels: [number, number][],
  count = pixels.length
) => {
  const data = new Uint8Array(INDEX_BYTES + 515);
  const view = new DataView(data.buffer);
  view.setUint16((by * 128 + bx) * 2, 1, true);
  for (const [x, y] of pixels) {
    data[INDEX_BYTES + y * 8 + (x >> 3)] |= 0x80 >> (x & 7);
  }
  view.setUint16(INDEX_BYTES + 513, (count << 1) | 1, false);
  return data;
};

const read = (id: number, data: Uint8Array) => {
  const into: FogPixels = { x: [], y: [] };
  readTile(id, data, into);
  return into;
};

describe('tileIdFromName', () => {
  it('reads the tile id', () => {
    expect(tileIdFromName('1d26lotihwzx')).toBe(107923);
    expect(tileIdFromName('ed09lotihjzd')).toBe(107924);
  });
  it("doesn't take iCloud's conflict copies or other files", () => {
    expect(tileIdFromName('1d26lotihwzx 2')).toBeNull();
    expect(tileIdFromName('FoW-Sync-Lock')).toBeNull();
    expect(tileIdFromName('README.md')).toBeNull();
  });
  it('checks the last two digits', () => {
    expect(tileIdFromName('1d26lotihwzz')).toBeNull();
  });
});

describe('readTile', () => {
  it('places each set bit in the world', () => {
    // tile 107923 is x 403, y 210; the block is 5 across, 2 down
    const { x, y } = read(
      107923,
      tileWith(5, 2, [
        [0, 0],
        [63, 1],
      ])
    );
    expect(x).toEqual([403 * 8192 + 5 * 64, 403 * 8192 + 5 * 64 + 63]);
    expect(y).toEqual([210 * 8192 + 2 * 64, 210 * 8192 + 2 * 64 + 1]);
  });
  it('throws on a block whose count is wrong', () => {
    expect(() => read(0, tileWith(0, 0, [[1, 1]], 2))).toThrow(/counts 2/);
  });
});

describe('cellTiles', () => {
  const x = 403 * 8192 + 1000;
  const y = 210 * 8192 + 7;
  const one: FogPixels = { x: [x], y: [y] };
  // the set cells of a tile, as [x, y] in it
  const set = (bits: Uint8Array) => {
    const out: [number, number][] = [];
    bits.forEach((byte, i) => {
      for (let b = 0; b < 8; b++) {
        if (byte & (0x80 >> b)) {
          const p = i * 8 + b;
          out.push([p % 512, Math.floor(p / 512)]);
        }
      }
    });
    return out;
  };
  it("has a cell for each of the app's pixels at the deepest zoom", () => {
    const tiles = cellTiles(one, MAX_ZOOM);
    const key = `${MAX_ZOOM}/${Math.floor(x / 512)}/${Math.floor(y / 512)}`;
    expect([...tiles.keys()]).toEqual([key]);
    expect(set(tiles.get(key)!)).toEqual([[x % 512, y % 512]]);
  });
  it('halves the cells each zoom out', () => {
    const [bits] = cellTiles(one, MAX_ZOOM - 1).values();
    expect(set(bits)).toEqual([[(x >> 1) % 512, (y >> 1) % 512]]);
  });
  it('puts the whole world in one tile at zoom 0', () => {
    expect([...cellTiles(one, 0).keys()]).toEqual(['0/0/0']);
  });
});

describe('tileLines', () => {
  // the lines of tile 0/0 at the deepest zoom with these cells set, in
  // cells (a cell's middle at its number)
  const linesOf = (cells: [number, number][], tx = 0, ty = 0) => {
    const tiles = cellTiles(
      { x: cells.map(([cx]) => cx), y: cells.map(([, cy]) => cy) },
      MAX_ZOOM
    );
    return tileLines(tiles, MAX_ZOOM, tx, ty).map((line) =>
      line.map(([lx, ly]) => [(lx - 4) / 8, (ly - 4) / 8])
    );
  };
  it('draws a straight run as one line', () => {
    expect(
      linesOf([
        [10, 5],
        [11, 5],
        [12, 5],
      ])
    ).toEqual([
      [
        [10, 5],
        [12, 5],
      ],
    ]);
  });
  it("straightens the grid's stair steps", () => {
    expect(
      linesOf([
        [10, 5],
        [11, 5],
        [12, 5],
        [13, 5],
        [14, 6],
        [15, 6],
        [16, 6],
        [17, 6],
      ])
    ).toEqual([
      [
        [10, 5],
        [17, 6],
      ],
    ]);
  });
  it('joins the cells round a corner end to end, and keeps the corner', () => {
    const lines = linesOf([
      [10, 5],
      [11, 5],
      [12, 5],
      [12, 6],
      [12, 7],
    ]);
    expect(lines).toEqual([
      [
        [10, 5],
        [12, 5],
        [12, 7],
      ],
    ]);
  });
  it('goes across to a cell diagonally next to it, if not round', () => {
    expect(
      linesOf([
        [10, 5],
        [11, 6],
      ])
    ).toEqual([
      [
        [10, 5],
        [11, 6],
      ],
    ]);
  });
  it('draws a square of four as one line, round and back', () => {
    const lines = linesOf([
      [10, 5],
      [11, 5],
      [10, 6],
      [11, 6],
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0][0]).toEqual(lines[0].at(-1));
  });
  it('draws a cell alone as a dot, an eighth of a cell long', () => {
    expect(linesOf([[10, 5]])).toEqual([
      [
        [10, 5],
        [10.125, 5],
      ],
    ]);
  });
  it('draws the line to a cell in the next tile in both tiles', () => {
    const cells: [number, number][] = [
      [511, 5],
      [512, 5],
    ];
    expect(linesOf(cells, 0)).toEqual([
      [
        [511, 5],
        [512, 5],
      ],
    ]);
    expect(linesOf(cells, 1)).toEqual([
      [
        [-1, 5],
        [0, 5],
      ],
    ]);
  });
  it('has nothing for a tile with no cell in or round it', () => {
    expect(linesOf([[600, 5]], 0)).toEqual([]);
  });
});

// a protocol buffer message's fields: [number, value], a number for a
// varint and the bytes for the rest
const fieldsOf = (bytes: Uint8Array) => {
  const out: [number, number | Uint8Array][] = [];
  let i = 0;
  const varint = () => {
    let [n, shift] = [0, 0];
    for (;;) {
      const b = bytes[i++];
      n += (b & 0x7f) * 2 ** shift;
      shift += 7;
      if (!(b & 0x80)) return n;
    }
  };
  while (i < bytes.length) {
    const key = varint();
    if ((key & 7) === 0) out.push([key >> 3, varint()]);
    else {
      const length = varint();
      out.push([key >> 3, bytes.subarray(i, i + length)]);
      i += length;
    }
  }
  return out;
};
const varints = (bytes: Uint8Array) => {
  const out: number[] = [];
  let [n, shift] = [0, 0];
  for (const b of bytes) {
    n += (b & 0x7f) * 2 ** shift;
    shift += 7;
    if (!(b & 0x80)) {
      out.push(n);
      [n, shift] = [0, 0];
    }
  }
  return out;
};

describe('encodeTile', () => {
  const layerOf = (tile: Uint8Array) => {
    const [[number, layer]] = fieldsOf(tile);
    expect(number).toBe(3);
    return fieldsOf(layer as Uint8Array);
  };
  it('writes one layer, its version, name and extent', () => {
    const layer = layerOf(encodeTile([]));
    expect(layer.find(([n]) => n === 15)?.[1]).toBe(2);
    expect(
      new TextDecoder().decode(layer.find(([n]) => n === 1)?.[1] as Uint8Array)
    ).toBe(FOG_LAYER);
    expect(layer.find(([n]) => n === 5)?.[1]).toBe(4096);
    expect(layer.some(([n]) => n === 2)).toBe(false);
  });
  it('writes the lines as one line-string feature, by MoveTo and LineTo', () => {
    const layer = layerOf(
      encodeTile([
        [
          [4, 4],
          [20, 4],
          [20, 12],
        ],
        [
          [-4, 4],
          [-3, 4],
        ],
      ])
    );
    const feature = fieldsOf(layer.find(([n]) => n === 2)![1] as Uint8Array);
    expect(feature.find(([n]) => n === 3)?.[1]).toBe(2);
    const zig = (v: number) => (v % 2 ? -(v + 1) / 2 : v / 2);
    const geometry = varints(feature.find(([n]) => n === 4)![1] as Uint8Array);
    // MoveTo 1 (9), LineTo 2 (18), then MoveTo 1, LineTo 1 (10), with each
    // point from the one before
    expect(geometry.filter((_, k) => [0, 3, 8, 11].includes(k))).toEqual([
      9, 18, 9, 10,
    ]);
    expect(
      geometry.filter((_, k) => ![0, 3, 8, 11].includes(k)).map(zig)
    ).toEqual([4, 4, 16, 0, 0, 8, -24, -8, 1, 0]);
  });
});

describe('summarize', () => {
  it('measures a pixel on the equator', () => {
    const half = 2 ** 21;
    const { area, pixels, cells } = summarize({ x: [half], y: [half] });
    expect(pixels).toBe(1);
    // 40075 km / 2^22 a side: 9.55 m
    expect(area * 1e6).toBeCloseTo(9.5546 ** 2, 1);
    expect(cells).toHaveLength(1);
  });
});

describe('areaByRegion', () => {
  // two squares side by side: A from 0 to 1, B from 1 to 2
  const regionOf = ([x, y]: [number, number]) => {
    if (y < 0 || y > 1 || x < 0 || x > 2) return undefined;
    return x < 1 ? 'A' : 'B';
  };
  it('sums the cells inside each region, largest first', () => {
    expect(
      areaByRegion(
        [
          [0.5, 0.5, 1],
          [1.5, 0.5, 2],
          [1.6, 0.6, 2],
          [5, 5, 9],
        ],
        regionOf
      )
    ).toEqual([
      ['B', 4],
      ['A', 1],
    ]);
  });
});
