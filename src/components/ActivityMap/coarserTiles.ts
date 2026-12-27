import type { Map as MapboxMap } from 'mapbox-gl';

// A tile that has not loaded yet, mapbox-gl draws from loaded ones over the
// same ground, a coarser one above it or finer ones below, but only from
// those it still holds, and it drops each one once no tile in view needs
// it. So when the camera pulls back, the ground coming into view has
// nothing to draw until its own tiles load, a tenth of a second or more
// each, and again at every zoom the move crosses: a fill from the source
// is missing there and comes in square by square. With a few coarser tiles
// held for every tile in view there is always something to draw, the same
// shapes a little rougher at their edges, until the tile itself has loaded.
//
// A coarser tile is held without being drawn, and drawn only as mapbox-gl
// draws one of its own: while a tile under it is missing, and then only
// where no finer tile has loaded.

// mapbox-gl 2.15's store of a source's tiles and its painter, which its
// types leave out
interface TileID {
  key: number;
  overscaledZ: number;
  scaledTo(zoom: number): TileID;
}
export interface TileStore {
  /** the tiles to keep for those of the view, the coarser and finer ones
   * to draw in place of a missing one among them: what is not kept is
   * dropped */
  _updateRetainedTiles(ideal: TileID[]): Record<number, TileID>;
  /** the tile, asked for if it is not held yet */
  _addTile(id: TileID): unknown;
  /** the tiles kept that are not drawn, set anew before each keeping */
  _coveredTiles: Record<number, boolean>;
}
export interface Painter {
  /** marks on the screen what each tile of a source may draw on, in the
   * order given: where two overlap, the later has the ground. Marks
   * already there are left, if they are this source's or have its tiles
   * among them. */
  _renderTileClippingMasks(
    layer: { isTileClipped(): boolean },
    store?: { id: string },
    ids?: TileID[]
  ): void;
  /** the source the marks were made for */
  currentStencilSource?: string;
  /** the tiles marked, by their keys */
  _tileClippingMaskIDs?: Record<number, number>;
}

// The zooms held, for every tile in view below them: three zooms apart, a
// tile is drawn from one at most eight times coarser, and each zoom up
// takes a quarter of the tiles, so the three add few.
export const HELD_ZOOMS = [3, 6, 9];

const held = new WeakSet<object>();

/** Hold the coarser tiles of a store's tiles in view: false if they are
 * held already. */
export const holdIn = (store: TileStore) => {
  if (held.has(store)) return false;
  held.add(store);
  const retained = store._updateRetainedTiles.bind(store);
  store._updateRetainedTiles = (ideal) => {
    // with the coarser tiles mapbox-gl draws now, for a tile missing
    const retain = retained(ideal);
    for (const id of ideal)
      for (const zoom of HELD_ZOOMS) {
        if (zoom >= id.overscaledZ) break;
        const above = id.scaledTo(zoom);
        if (retain[above.key]) continue;
        store._addTile(above);
        retain[above.key] = above;
        store._coveredTiles[above.key] = true;
      }
    return retain;
  };
  return true;
};

/**
 * Where a coarser tile and finer ones are drawn together, give the ground
 * to the finer, in every source. mapbox-gl 2.15 does so for the layers it
 * draws see-through, but not always:
 *
 * - for the solid layers it takes the tiles finest first, and the coarser
 *   tile then has all its ground: the finer ones draw nothing;
 * - a source draws by the marks made for another when its tiles are among
 *   those marked, though the other has more: where the other has a finer
 *   tile this one lacks, this one's coarser tile cannot draw, and the
 *   ground is bare for that square.
 *
 * So the marks are made coarsest first, and anew for a source unless those
 * there are for the very same tiles.
 */
export const finerOver = (painter: Painter) => {
  if (held.has(painter)) return;
  held.add(painter);
  const mark = painter._renderTileClippingMasks.bind(painter);
  painter._renderTileClippingMasks = (layer, store, ids) => {
    const marked = painter._tileClippingMaskIDs;
    if (
      store &&
      ids?.length &&
      marked &&
      store.id !== painter.currentStencilSource &&
      layer.isTileClipped() &&
      Object.keys(marked).length !== ids.length
    )
      // none of them this source's own: mapbox-gl marks its tiles again
      painter._tileClippingMaskIDs = {};
    mark(
      layer,
      store,
      // finest first is coarsest first turned round
      ids && ids.length > 1 && ids[0].overscaledZ > ids.at(-1)!.overscaledZ
        ? [...ids].reverse()
        : ids
    );
  };
};

/**
 * Hold the coarser tiles of a vector source's tiles in view, once the map
 * has the source: to call again as its sources load, since a new style
 * brings a new store. The tiles are asked for at once, not at the map's
 * next move. Without mapbox-gl's store and painter as 2.15 has them,
 * nothing is held, and the map draws as it did.
 */
export const holdCoarserTiles = (map: MapboxMap, source: string) => {
  const { style, painter, _update } = map as unknown as {
    style?: { _sourceCaches?: Record<string, Partial<TileStore>> };
    painter?: Partial<Painter>;
    /** has the map work out its tiles again for its next frame */
    _update?: () => unknown;
  };
  const store = style?._sourceCaches?.[`other:${source}`];
  if (
    typeof store?._updateRetainedTiles !== 'function' ||
    typeof store._addTile !== 'function' ||
    typeof store._coveredTiles !== 'object' ||
    typeof painter?._renderTileClippingMasks !== 'function'
  )
    return;
  finerOver(painter as Painter);
  if (holdIn(store as TileStore) && typeof _update === 'function')
    _update.call(map);
};
