import {
  IDEOGRAPH_FONTS,
  localizeLabels,
  styleFor,
  tuneBasemap,
} from '@/components/ActivityMap/basemap';
import {
  MAP_TILE_STYLE_DARK,
  MAP_TILE_STYLE_LIGHT,
  MAPBOX_TOKEN,
  ROUTE_END_COLOR,
  ROUTE_START_COLOR,
} from '@/utils/const';
import type { Coordinate } from '@/utils/utils';

// The route on the map for a share image (ShareImage.tsx): a map of the
// picture's box made off screen, in the site's own style (its labels in
// Chinese, its borders as China's maps have them: tuneBasemap), with the
// route under the labels, so a town's name stays whole, and a dot at each
// end; read off once it has drawn, then put away. It is laid out at half the box's size, so its
// labels come out twice as large on the picture, as large as they read on
// a phone; a screen of two device pixels to one draws it at the box's size
// exactly.

const SCALE = 2;
// a map that hasn't drawn by then (offline, or the token refused on this
// address) leaves the route on a plain card
const WAIT_MS = 8000;

export async function renderRouteMap(
  pieces: Coordinate[][],
  route: { color: string; casing: string },
  width: number,
  height: number,
  dark: boolean,
  // the box's foot hidden under the picture's sheet, kept clear of the route
  hidden: number
): Promise<HTMLCanvasElement | null> {
  const points = pieces.flat();
  if (points.length < 2) return null;
  const { default: mapboxgl } = await import('mapbox-gl');
  const box = document.createElement('div');
  Object.assign(box.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: `${width / SCALE}px`,
    height: `${height / SCALE}px`,
    pointerEvents: 'none',
  });
  document.body.append(box);
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  const map = new mapboxgl.Map({
    container: box,
    accessToken: MAPBOX_TOKEN,
    style: styleFor(dark ? MAP_TILE_STYLE_DARK : MAP_TILE_STYLE_LIGHT),
    bounds: [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    fitBoundsOptions: {
      padding: { top: 48, right: 48, bottom: 48 + hidden / SCALE, left: 48 },
      maxZoom: 16,
    },
    interactive: false,
    attributionControl: false,
    preserveDrawingBuffer: true,
    fadeDuration: 0,
    localIdeographFontFamily: IDEOGRAPH_FONTS,
  });
  map.on('style.load', () => {
    localizeLabels(map as never);
    tuneBasemap(map as never, dark);
    // over every road and building, under the labels drawn after them
    const layers = map.getStyle().layers;
    const lastShape = layers.findLastIndex((l) => l.type !== 'symbol');
    const labels = layers[lastShape + 1]?.id;
    map.addSource('route', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'MultiLineString',
          coordinates: pieces.filter((piece) => piece.length > 1),
        },
      },
    });
    for (const [id, color, width] of [
      ['route-casing', route.casing, 5],
      ['route', route.color, 3],
    ] as const) {
      map.addLayer(
        {
          id,
          type: 'line',
          source: 'route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': color, 'line-width': width },
        },
        labels
      );
    }
    const first = pieces.find((piece) => piece.length > 1)!;
    const last = pieces.findLast((piece) => piece.length > 1)!;
    map.addSource('ends', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: (
          [
            [first[0], ROUTE_START_COLOR],
            [last[last.length - 1], ROUTE_END_COLOR],
          ] as const
        ).map(([point, color]) => ({
          type: 'Feature' as const,
          properties: { color },
          geometry: { type: 'Point' as const, coordinates: point },
        })),
      },
    });
    map.addLayer({
      id: 'ends',
      type: 'circle',
      source: 'ends',
      paint: {
        'circle-radius': 4,
        'circle-color': ['get', 'color'],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    });
  });
  try {
    const drawn = await Promise.race([
      new Promise<boolean>((done) => map.once('idle', () => done(true))),
      new Promise<boolean>((done) => setTimeout(() => done(false), WAIT_MS)),
    ]);
    if (!drawn) return null;
    // a copy: the map's own canvas goes with the map
    const image = document.createElement('canvas');
    image.width = width;
    image.height = height;
    image.getContext('2d')!.drawImage(map.getCanvas(), 0, 0, width, height);
    return image;
  } catch {
    return null;
  } finally {
    map.remove();
    box.remove();
  }
}
