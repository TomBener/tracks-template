import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Map as MapboxMap } from 'mapbox-gl';
import { describe, expect, it } from 'vitest';
import {
  HELD_ZOOMS,
  finerOver,
  holdCoarserTiles,
  holdIn,
  type Painter,
  type TileStore,
} from './coarserTiles';

// a tile's id as mapbox-gl has it, by its zoom and its column and row
const id = (z: number, x: number, y: number) => ({
  key: z * 1e8 + x * 1e4 + y,
  overscaledZ: z,
  x,
  y,
  scaledTo(zoom: number) {
    return id(zoom, x >> (z - zoom), y >> (z - zoom));
  },
});
type ID = ReturnType<typeof id>;

// a store that keeps the tiles of the view, as mapbox-gl's does when they
// have all loaded, and with them the coarser ones it draws for a missing
// tile (drawn)
const store = (drawn: ID[] = []) => {
  const asked: number[][] = [];
  const s = {
    asked,
    _coveredTiles: {} as Record<number, boolean>,
    _updateRetainedTiles(ideal: ID[]) {
      return Object.fromEntries([...ideal, ...drawn].map((t) => [t.key, t]));
    },
    _addTile(t: ID) {
      asked.push([t.overscaledZ, t.x, t.y]);
    },
  };
  return s as typeof s & TileStore;
};
const zooms = (retain: Record<number, unknown>) =>
  Object.values(retain as Record<number, ID>)
    .map((t) => t.overscaledZ)
    .sort((a, b) => a - b);
// the zooms of the tiles kept that are not drawn
const hidden = (s: TileStore, retain: Record<number, unknown>) =>
  zooms(
    Object.fromEntries(
      Object.entries(retain).filter(([key]) => s._coveredTiles[+key])
    )
  );

describe('the coarser tiles held', () => {
  it('are those above each tile in view, at every zoom held', () => {
    const s = store();
    holdIn(s);
    const retain = s._updateRetainedTiles([id(12, 1000, 2500)]);
    expect(zooms(retain)).toEqual([...HELD_ZOOMS, 12]);
    expect(s.asked).toEqual([
      [3, 1, 4],
      [6, 15, 39],
      [9, 125, 312],
    ]);
  });

  it('are asked for once, for tiles side by side', () => {
    const s = store();
    holdIn(s);
    const retain = s._updateRetainedTiles([
      id(12, 1000, 2500),
      id(12, 1001, 2500),
      id(12, 1000, 2501),
    ]);
    expect(zooms(retain)).toEqual([3, 6, 9, 12, 12, 12]);
    expect(s.asked).toHaveLength(3);
  });

  it('are only those above a tile: none for a tile at a zoom held or under', () => {
    const s = store();
    holdIn(s);
    expect(zooms(s._updateRetainedTiles([id(6, 15, 39)]))).toEqual([3, 6]);
    expect(zooms(s._updateRetainedTiles([id(2, 0, 2)]))).toEqual([2]);
  });

  it('are not drawn while the tiles under them are there', () => {
    const s = store();
    holdIn(s);
    const retain = s._updateRetainedTiles([id(12, 1000, 2500)]);
    expect(hidden(s, retain)).toEqual(HELD_ZOOMS);
  });

  it('are drawn as mapbox-gl draws one, for a tile missing: that one only', () => {
    const s = store([id(9, 125, 312)]);
    holdIn(s);
    const retain = s._updateRetainedTiles([id(12, 1000, 2500)]);
    expect(zooms(retain)).toEqual([3, 6, 9, 12]);
    expect(hidden(s, retain)).toEqual([3, 6]);
    expect(s.asked).toHaveLength(2);
  });

  it('are held once, however often it is asked', () => {
    const s = store();
    expect(holdIn(s)).toBe(true);
    const once = s._updateRetainedTiles;
    expect(holdIn(s)).toBe(false);
    expect(s._updateRetainedTiles).toBe(once);
  });
});

describe('the ground of two tiles drawn together', () => {
  const clipped = { isTileClipped: () => true };
  // a painter that marks as mapbox-gl's does: not again for the source
  // marked last, nor for one whose tiles are all among those marked
  const painter = () => {
    const marked: { source: string; zooms: number[] }[] = [];
    const p = {
      marked,
      currentStencilSource: undefined as string | undefined,
      _tileClippingMaskIDs: undefined as Record<number, number> | undefined,
      _renderTileClippingMasks(
        layer: { isTileClipped(): boolean },
        store?: { id: string },
        ids?: ID[]
      ) {
        if (!store || p.currentStencilSource === store.id) return;
        if (!layer.isTileClipped() || !ids?.length) return;
        const there = p._tileClippingMaskIDs;
        if (there && ids.every((t) => there[t.key] !== undefined)) return;
        p.currentStencilSource = store.id;
        p._tileClippingMaskIDs = Object.fromEntries(
          ids.map((t, i) => [t.key, i + 1])
        );
        marked.push({ source: store.id, zooms: ids.map((t) => t.overscaledZ) });
      },
    };
    return p as typeof p & Painter;
  };
  const coarser = id(6, 15, 39);
  const finer = [id(7, 30, 78), id(7, 31, 78)];

  it("is the finer one's: marked last, whichever way they come", () => {
    for (const tiles of [
      [coarser, ...finer],
      [...finer, coarser],
    ]) {
      const p = painter();
      finerOver(p);
      const given = [...tiles];
      p._renderTileClippingMasks(clipped, { id: 'shapes' }, given);
      expect(p.marked).toEqual([{ source: 'shapes', zooms: [6, 7, 7] }]);
      // the list mapbox-gl draws from is left as it was
      expect(given).toEqual(tiles);
    }
  });

  it('is marked anew for a source with fewer tiles than those marked', () => {
    const p = painter();
    finerOver(p);
    p._renderTileClippingMasks(clipped, { id: 'shapes' }, [coarser, ...finer]);
    // the basemap has the coarser tile and one finer: by the shapes' marks
    // its coarser tile could not draw under the finer tile it lacks
    p._renderTileClippingMasks(clipped, { id: 'base' }, [coarser, finer[0]]);
    expect(p.marked).toEqual([
      { source: 'shapes', zooms: [6, 7, 7] },
      { source: 'base', zooms: [6, 7] },
    ]);
  });

  it('is left as marked for the same source, or another with the same tiles', () => {
    const p = painter();
    finerOver(p);
    p._renderTileClippingMasks(clipped, { id: 'shapes' }, finer);
    p._renderTileClippingMasks(clipped, { id: 'shapes' }, [finer[0]]);
    p._renderTileClippingMasks(clipped, { id: 'base' }, [...finer].reverse());
    expect(p.marked).toEqual([{ source: 'shapes', zooms: [7, 7] }]);
  });

  it("is left as marked by a layer that draws over its tiles' edges", () => {
    const p = painter();
    finerOver(p);
    p._renderTileClippingMasks(clipped, { id: 'shapes' }, finer);
    const marks = p._tileClippingMaskIDs;
    p._renderTileClippingMasks(
      { isTileClipped: () => false },
      { id: 'names' },
      [finer[0]]
    );
    p._renderTileClippingMasks(clipped, undefined, undefined);
    expect(p._tileClippingMaskIDs).toBe(marks);
    expect(p.marked).toHaveLength(1);
  });
});

describe("the map's store", () => {
  const marks = { _renderTileClippingMasks() {} };
  const mapOf = (stores: unknown, painter: unknown = marks) => {
    const map = {
      style: { _sourceCaches: stores },
      painter,
      updates: 0,
      _update() {
        map.updates++;
      },
    };
    return map as typeof map & MapboxMap;
  };

  it('has the map ask for the tiles at once, the first time only', () => {
    const map = mapOf({ 'other:shapes': store() });
    holdCoarserTiles(map, 'shapes');
    holdCoarserTiles(map, 'shapes');
    expect(map.updates).toBe(1);
  });

  it("is the source's own, not that of its labels", () => {
    const own = store();
    const labels = store();
    holdCoarserTiles(
      mapOf({ 'other:shapes': own, 'symbol:shapes': labels }),
      'shapes'
    );
    expect(zooms(own._updateRetainedTiles([id(12, 0, 0)]))).toHaveLength(4);
    expect(zooms(labels._updateRetainedTiles([id(12, 0, 0)]))).toHaveLength(1);
  });

  it('is left alone where there is none, or not one as 2.15 has it', () => {
    expect(() => holdCoarserTiles({} as MapboxMap, 'shapes')).not.toThrow();
    expect(() => holdCoarserTiles(mapOf({}), 'shapes')).not.toThrow();
    expect(() =>
      holdCoarserTiles(mapOf({ 'other:shapes': {} }), 'shapes')
    ).not.toThrow();
  });

  it('is left alone without the painter that puts the finer tiles over', () => {
    const own = store();
    holdCoarserTiles(mapOf({ 'other:shapes': own }, {}), 'shapes');
    expect(zooms(own._updateRetainedTiles([id(12, 0, 0)]))).toHaveLength(1);
  });

  // an upgrade that renames them would bring the squares back unseen
  it('is still in the mapbox-gl installed, under these names', () => {
    const built = readFileSync(
      createRequire(import.meta.url).resolve('mapbox-gl'),
      'utf8'
    );
    for (const name of [
      '_sourceCaches[',
      '"other:"',
      '_updateRetainedTiles(',
      '_addTile(',
      '_coveredTiles[',
      'this.painter=new',
      '_update(',
      'this._sourcesDirty=',
      'this._renderTileClippingMasks(',
      'this.currentStencilSource===',
      'this._tileClippingMaskIDs[',
      '.isTileClipped()',
      'scaledTo(',
      'overscaledZ',
    ])
      expect(built, name).toContain(name);
  });
});
