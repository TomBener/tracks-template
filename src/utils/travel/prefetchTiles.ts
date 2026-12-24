import { LngLat, type Map as MapboxMap, type PaddingOptions } from 'mapbox-gl';
import { loadTravelData } from './data';
import boundaryTiles from '@/static/boundaries/tiles.json';
import { fetchStyle, styleFor } from '@/components/ActivityMap/basemap';
import { MAP_TILE_STYLE_DARK, MAP_TILE_STYLE_LIGHT } from '@/utils/const';
import { mapInsets } from './insets';
import { openingCamera } from './view';

// The tiles the travel map opens on, the basemap's and the boundaries',
// fetched ahead of time on the map page once its own map has drawn
// (loadPages.ts). The browser keeps them, Carto's for 30 days and the
// boundaries' for a year, so the travel page's map, opened from there,
// draws at once instead of waiting a second or more for them. The map page
// lays out its map and panel as the travel page does, so the view is
// worked out from them, as TravelMap works out its own.

// mapbox-gl 2.15's camera, which its types leave out: a copy of the map
// page's, moved to the travel map's view, gives the tiles mapbox would
// load there. On the globe it loads every tile whose box reaches into the
// view, a few at a lower zoom, and one or two round the far side.
interface Transform {
  clone(): Transform;
  elevation: unknown;
  setProjection(projection: { name: string }): boolean;
  setMercatorFromTransition(): boolean;
  resize(width: number, height: number): void;
  padding: PaddingOptions;
  bearing: number;
  pitch: number;
  zoom: number;
  center: LngLat;
  coveringTiles(options: {
    tileSize: number;
    minzoom: number;
    maxzoom: number;
    reparseOverscaled: boolean;
  }): { canonical: { z: number; x: number; y: number } }[];
}

// where mapbox turns the globe into the flat map (GLOBE_ZOOM_THRESHOLD_MAX)
const FLAT_FROM = 6;
// a tile address mapbox fills in with no more than the tile's z, x and y
const PLAIN = /^[^{}]*(\{[zxy]\}[^{}]*)+$/;

/** Fetches the travel map's opening tiles, worked out with the map page's
 * map. Leaves them if anything about that fails. */
export async function prefetchOpeningTiles(map: MapboxMap) {
  const box = document.getElementById('map-container');
  if (!box?.clientWidth || !box.clientHeight) return;
  const data = await loadTravelData();
  const { clientWidth: width, clientHeight: height } = box;
  const insets = mapInsets();
  const camera = openingCamera(data, width, height, insets);

  const own = (map as unknown as { transform?: Transform }).transform;
  if (typeof own?.clone !== 'function') return;
  const view = own.clone();
  if (typeof view.coveringTiles !== 'function') return;
  // without the map page's 3D relief, on the globe the travel map has,
  // which mapbox swaps for the flat map from zoom 6
  view.elevation = null;
  view.setProjection({ name: 'globe' });
  view.resize(width, height);
  view.padding = insets;
  view.bearing = 0;
  view.pitch = 0;
  view.zoom = camera.zoom;
  view.center = new LngLat(camera.center[1], camera.center[0]);
  if (camera.zoom >= FLAT_FROM) view.setMercatorFromTransition();

  // both themes' tiles are the same; the style file is in already, fetched
  // by the map page's map
  const theme =
    document.documentElement.dataset.theme === 'light'
      ? MAP_TILE_STYLE_LIGHT
      : MAP_TILE_STYLE_DARK;
  const style = await fetchStyle(styleFor(theme));
  const sources = [
    ...Object.values(style.sources).flatMap((source) =>
      source.type === 'vector' && source.tiles?.length
        ? [
            {
              tiles: source.tiles,
              minzoom: source.minzoom ?? 0,
              maxzoom: source.maxzoom ?? 22,
            },
          ]
        : []
    ),
    {
      tiles: [boundaryTiles.tiles],
      minzoom: 0,
      maxzoom: boundaryTiles.maxzoom,
    },
  ];
  const urls = new Set(
    sources
      .filter(({ tiles }) => tiles.every((tile) => PLAIN.test(tile)))
      .flatMap(({ tiles, minzoom, maxzoom }) =>
        // a vector source's, as mapbox asks for them
        view
          .coveringTiles({
            tileSize: 512,
            minzoom,
            maxzoom,
            reparseOverscaled: true,
          })
          .map(({ canonical: { z, x, y } }) =>
            // from the source's addresses in turn, as mapbox takes them
            tiles[(x + y) % tiles.length]
              .replace(/{z}/g, String(z))
              .replace(/{x}/g, String(x))
              .replace(/{y}/g, String(y))
          )
      )
  );
  // read to the end, so the browser keeps them whole
  await Promise.all(
    [...urls].map((url) =>
      fetch(url, { priority: 'low' })
        .then((response) => response.arrayBuffer())
        .catch(() => {})
    )
  );
}
