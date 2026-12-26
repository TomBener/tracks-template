import type { Style } from 'mapbox-gl';
import type { MapboxMap } from 'react-map-gl';
import {
  IS_CHINESE,
  MAP_TILE_ACCESS_TOKEN,
  MAP_TILE_STYLE_DARK,
  MAP_TILE_STYLE_LIGHT,
  MAP_TILE_VENDOR,
} from '@/utils/const';
import { MAPBOX_ATTRIBUTION } from '@/utils/terrain';
import { getMapStyle } from '@/utils/utils';

// the address of a theme's map style
export const styleFor = (theme: string) =>
  getMapStyle(MAP_TILE_VENDOR, theme, MAP_TILE_ACCESS_TOKEN);

// ---------- satellite imagery, on the map page ----------

// The visitor's pick, which outlasts the page: satellite imagery under the
// basemap's labels and borders, or the basemap as it is.
const SATELLITE_KEY = 'map-satellite';
export const readSatellite = () => {
  try {
    return localStorage.getItem(SATELLITE_KEY) === 'on';
  } catch {
    return false;
  }
};
export const writeSatellite = (on: boolean) => {
  try {
    localStorage.setItem(SATELLITE_KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the pick lasts the visit
  }
};

/**
 * The style shown. Satellite takes the light one in both themes: of its
 * own only the borders and labels are left, and its pale borders show on
 * the imagery, which is dark in both.
 */
export const styleNameFor = (dark: boolean, satellite: boolean) =>
  dark && !satellite ? MAP_TILE_STYLE_DARK : MAP_TILE_STYLE_LIGHT;

// The imagery: Mapbox Satellite, through the map's own token (its URL
// restrictions must list the site's address). Its tiles are billed with the
// map loads, not on their own. In China it is on the GPS's WGS-84 like the
// routes, not shifted as China's own maps are.
export const SATELLITE_IMAGERY = {
  url: 'mapbox://mapbox.satellite',
  // Mapbox's credit, then the imagery's own; the terrain's, Mapbox's alone,
  // is a part of it, so the map shows it once
  attribution: `${MAPBOX_ATTRIBUTION} <a href="https://www.maxar.com/" target="_blank">© Maxar</a>`,
};
export const SATELLITE_LAYER = 'basemap-satellite';

/**
 * Runs `then`, after which the basemap is cleared, once the imagery just
 * put in under it has come. Until then the basemap's background hides it:
 * cleared at once, the map would show the page through it, then the images
 * tile by tile. Returns a function that stops the wait.
 */
export function revealImagery(map: MapboxMap, then: () => void) {
  // a layer just added has no tiles yet, which counts as loaded: wait for
  // its first image, then for the rest in view (or for the map to settle,
  // when some never come). A camera that keeps moving (a flight along the
  // route) fetches new ones all the while and never lets the map settle:
  // once it has moved, the rest come in after the basemap is cleared, a
  // second or so after the first.
  let came = false;
  let timer = 0;
  const camera = () =>
    `${map.getCenter().toArray()} ${map.getZoom()} ${map.getBearing()}`;
  const from = camera();
  const done = () => {
    stop();
    then();
  };
  const onData = (e: { sourceId?: string; tile?: unknown }) => {
    if (e.sourceId !== SATELLITE_LAYER) return;
    if (e.tile && !came) {
      came = true;
      timer = window.setInterval(() => {
        if (camera() !== from) done();
      }, 1000);
    }
    if (came && map.isSourceLoaded(SATELLITE_LAYER)) done();
  };
  const onIdle = () => {
    if (came) done();
  };
  const stop = () => {
    window.clearInterval(timer);
    map.off('sourcedata', onData);
    map.off('idle', onIdle);
  };
  map.on('sourcedata', onData);
  map.on('idle', onIdle);
  return stop;
}

/**
 * Where the imagery goes: under the basemap's background, which hides it
 * until tuneBasemap clears the basemap over it, so that only its borders
 * and labels show. (A layer of no opacity hides it as well, but then its
 * images aren't fetched.) Its id, from the map's style.
 */
export const satelliteBefore = (map: MapboxMap | undefined) =>
  map?.getStyle()?.layers?.find((layer) => layer.type === 'background')?.id;

// mapbox-gl writes its own controls and hints in English (the tooltips on
// zoom and fullscreen, "Use two fingers to move the map"); these are its
// string IDs, all of them as of 2.15. It reads them once, when the map is
// made, which is fine: the language is fixed for the page.
export const MAP_LOCALE_ZH: Record<string, string> = {
  'AttributionControl.ToggleAttribution': '显示或隐藏版权信息',
  'AttributionControl.MapFeedback': '地图反馈',
  'FullscreenControl.Enter': '全屏',
  'FullscreenControl.Exit': '退出全屏',
  'GeolocateControl.FindMyLocation': '定位到我的位置',
  'GeolocateControl.LocationNotAvailable': '无法获取位置',
  'LogoControl.Title': 'Mapbox 标志',
  'Map.Title': '地图',
  'NavigationControl.ResetBearing': '指北',
  'NavigationControl.ZoomIn': '放大',
  'NavigationControl.ZoomOut': '缩小',
};

// Chinese place names are drawn from a system font on the page, not
// downloaded glyph by glyph; these read better than the default
export const IDEOGRAPH_FONTS =
  "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif";

// 台湾's place in the basemap's labels (its Wikidata item)
const TAIWAN = 'Q865';

// Carto's styles label districts / countries with name_en but villages and
// roads with the local name, so a Chinese map mixes both languages. In
// Chinese, a place whose local name is written in Chinese characters (the
// tiles' `script` is Han: China, and Taiwan and Japan too) keeps that name;
// everywhere else keeps the style's own label, English or local, rather than
// a Chinese translation, which often reads badly. In English, prefer name:en
// and fall back to the local name, so no place loses its label. (English
// doesn't fall back to pinyin: its tone letters ǎ / ǐ are missing from the
// basemap font.) Towns, villages, districts and lakes switch from English to
// the local name by zoom, with a step that mapbox-gl only takes at the top
// of the expression, so the choice goes into each of the step's labels.
const hanOr = (label: unknown) => [
  'case',
  // 台湾 as a province of China, in simplified characters (followChina)
  ['==', ['get', 'wikidata'], TAIWAN],
  '台湾',
  ['==', ['get', 'script'], 'Han'],
  ['get', 'name'],
  label,
];

const labelTextField = (original: unknown): unknown => {
  if (!IS_CHINESE) return ['coalesce', ['get', 'name:en'], ['get', 'name']];
  if (Array.isArray(original) && original[0] === 'step') {
    // ['step', input, label, stop, label, stop, label, ...]
    const [, input, ...rest] = original;
    return ['step', input, ...rest.map((v, i) => (i % 2 ? v : hanOr(v)))];
  }
  return hanOr(original);
};

export function localizeLabels(map: MapboxMap) {
  map.getStyle().layers.forEach((layer) => {
    if (layer.type !== 'symbol') return;
    const textField = layer.layout?.['text-field'];
    // only name labels; leave house numbers, road refs and the like alone.
    // In Chinese, labels the style writes the old way, as '{name_en}' tokens
    // or {stops} functions (Carto's styles before its v2 tiles), can't go
    // inside the expression and keep the style's own text, often English.
    if (!textField || !/name/.test(JSON.stringify(textField))) return;
    if (IS_CHINESE && !Array.isArray(textField)) return;
    map.setLayoutProperty(layer.id, 'text-field', labelTextField(textField));
  });
}

// Labels for places smaller than a town wait for a closer zoom than
// Carto's styles give them: over a city, they write the name of every
// village and community, a carpet of grey text under the routes. Districts
// and cities keep their zooms.
const MIN_ZOOM: Record<string, number> = {
  place_villages: 13,
  place_hamlet: 14,
  place_suburbs: 14,
};
// Town names stay on closer in than Carto's styles keep them (to zoom 14):
// a leg opened on the travel page is framed up to zoom 15, where only its
// villages were named, not the towns it went between.
const MAX_ZOOM: Record<string, number> = {
  place_town: 17,
};

// The names of places, cities to neighbourhoods, which Carto's styles
// write over the point they name, from zoom 8 on
const NAME_ON_POINT = /^place_(city_r\d|town|villages|suburbs|hamlet)$/;

/**
 * The travel map's dots sit on the places they mark, often a town or a
 * city, whose name the style writes right over that point: the dot, and
 * the lines that end at it, hid the middle of the name. The names go just
 * under their points instead, so that a dot sits over its name.
 *
 * A city's name from zoom 4 to 8 stays as Carto's styles write it, ending
 * at a small dot of its own, to the left of it. Under the point it was no
 * better: by a city with no dot of ours the gap that clears our dots
 * looked loose, and a line going south crossed the name. Where our dot is
 * on the city's own point it covers the name's last character.
 *
 * Kept through a recolouring (recolorBasemap changes no layout); run again
 * after a style loads.
 */
export function namesUnderPoints(map: MapboxMap) {
  map.getStyle()?.layers?.forEach(({ id }) => {
    if (!NAME_ON_POINT.test(id)) return;
    map.setLayoutProperty(id, 'text-anchor', 'top');
    map.setLayoutProperty(id, 'text-offset', [0, 0.8]);
  });
}

// Nature reserves and national parks aren't drawn at all: the big ones
// (羌塘, 珠峰, 三江源) showed through the lit regions as paler patches, and
// their edges, along a border, as lines of their own beside it.
export const HIDDEN = ['park_nature_reserve', 'park_national_park'];

const MAJOR_ROAD = /(mot|trunk|pri)/;

// A paint value set at once. Mapbox fades every colour, opacity and width
// it is given over 300 ms, so a theme switch passed through greys under
// the page's own circle (Header).
const paintAtOnce = (
  map: MapboxMap,
  id: string,
  property: string,
  value: unknown
) => {
  if (/-(color|opacity|width)$/.test(property)) {
    map.setPaintProperty(id, `${property}-transition`, {
      duration: 0,
      delay: 0,
    });
  }
  map.setPaintProperty(id, property, value);
};

/**
 * Quiets Carto's basemap so the routes lead: fewer small place names, no
 * nature reserves or national parks, no country lines (the boundary tiles
 * draw every border), and on the dark map darker roads without casings, a
 * background matching the page, and water kept faintly visible so West
 * Lake still reads.
 * The light map keeps its road casings, which are what draws its white
 * roads on the pale ground, at half strength, and its paths turn paler.
 * Runs after every style load and recolouring (recolorBasemap), which
 * put the style's own values back.
 * Over satellite imagery only the borders and labels are left, the labels
 * white on a dark halo.
 */
export function tuneBasemap(map: MapboxMap, dark: boolean, satellite = false) {
  const style = map.getStyle();
  if (!style?.layers) return;
  const paint = (id: string, property: string, value: unknown) => {
    if (!map.getLayer(id)) return;
    try {
      paintAtOnce(map, id, property, value);
    } catch {
      // a property this layer doesn't have in another vendor's style
    }
  };

  style.layers.forEach((layer) => {
    const { id, type } = layer;
    if (id in MIN_ZOOM || id in MAX_ZOOM) {
      const { minzoom, maxzoom } = layer as {
        minzoom?: number;
        maxzoom?: number;
      };
      map.setLayerZoomRange(
        id,
        MIN_ZOOM[id] ?? minzoom ?? 0,
        MAX_ZOOM[id] ?? maxzoom ?? 24
      );
    }
    if (type === 'line' && /^(rail|tunnel_rail|aeroway)/.test(id)) {
      paint(id, 'line-opacity', 0.3);
    }
    if (!dark) {
      if (type === 'line' && /^(road|tunnel|bridge)_/.test(id)) {
        if (id.includes('_case')) paint(id, 'line-opacity', 0.5);
        else if (id.includes('_path')) paint(id, 'line-color', '#e6e6e3');
      }
      return;
    }
    if (type === 'line' && /^(road|tunnel|bridge)_/.test(id)) {
      if (id.includes('_case')) paint(id, 'line-opacity', 0);
      else paint(id, 'line-color', MAJOR_ROAD.test(id) ? '#2a2f3a' : '#1c2029');
    }
    if (type === 'symbol') {
      paint(id, 'text-opacity', 0.75);
      paint(id, 'text-halo-color', 'rgba(11, 13, 18, 0.9)');
    }
  });

  // House numbers, from zoom 17: the style keeps them clear (transparent),
  // and in the dark the halo all labels are given drew them alone, dark
  // smudges on the buildings. They are grey on the buildings' own colour.
  paint('housenumber', 'text-color', dark ? '#9a9a9a' : '#737373');
  paint('housenumber', 'text-halo-color', dark ? '#393939' : '#ededed');
  paint('housenumber', 'text-opacity', 1);

  if (dark) {
    paint('background', 'background-color', '#0b0d12');
    paint('water', 'fill-color', '#18232f');
    paint('water_shadow', 'fill-color', '#18232f');
    paint('waterway', 'line-color', '#1a2632');
  }

  // the basemap's own tiles, not the routes or the boundary tiles drawn
  // over them
  const base = (map.getLayer('water') as { source?: string } | undefined)
    ?.source;
  if (satellite && base) {
    style.layers.forEach((layer) => {
      const { id, type } = layer;
      const { source, 'source-layer': from } = layer as BasemapLayer & {
        source?: string;
      };
      if (type === 'background') {
        paint(id, 'background-opacity', 0);
        return;
      }
      if (source !== base) return;
      if (type === 'fill') paint(id, 'fill-opacity', 0);
      else if (type === 'line' && from !== 'boundaries') {
        paint(id, 'line-opacity', 0);
      } else if (type === 'symbol') {
        paint(id, 'text-color', '#ffffff');
        paint(id, 'text-halo-color', 'rgba(0, 0, 0, 0.7)');
        paint(id, 'text-opacity', 1);
      }
    });
  }

  NEVER_SHOWN.forEach((id) => {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  });
  followChina(map);
}

// ---------- China's borders as China's maps draw them ----------

// Carto's borders follow the lines of actual control: 藏南 on India's side
// of the McMahon Line, some places on the border with India and Bhutan
// where they run, no line round 香港 and 澳门, 台湾's counties drawn as
// provinces and 台湾 labelled as a country.
//
// Its country lines are hidden everywhere: the boundary tiles
// (ChinaBoundaries.tsx) draw every country's border, China's as China's
// maps have it, from the same shapes as the lit countries, so that a lit
// edge and its line are one at every zoom.
//
// Its province lines stay. Carto's tiles put all the lines of a kind in a
// tile in one feature, and a filter can only take or leave a feature
// whole, so the maps hide them only where they aren't China's:
// - 台湾's counties, drawn as provinces;
// - India's and Bhutan's state and district lines in the places China
//   claims and they hold, and every line marked disputed round the
//   disputed places (the tiles draw the lines China's maps have there,
//   and round 香港 and 澳门);
// - in 藏南, the places not named in Chinese.
type Shape = { type: 'MultiPolygon'; coordinates: number[][][][] };
// scripts/boundaries/build.mjs
type Zone = {
  foreign: Shape;
  wide: Shape;
  south: Shape;
  taiwan: Shape;
};
// The zone's file, asked for at once but on its own, so that it comes with
// the map rather than in every page's code. A style that loads before it
// waits for it.
let zone: Zone | null = null;
const zoneLoad = import('@/static/boundaries/zone.json').then((file) => {
  zone = file.default as Zone;
});
// the basemap's layers drawing borders between countries, a halo and a line
export const COUNTRY_BORDERS = [
  'boundary_country_outline',
  'boundary_country_inner',
];
// the basemap's layers the maps never show: turning the basemap back on
// (the lights) leaves them hidden
export const NEVER_SHOWN = [...HIDDEN, ...COUNTRY_BORDERS];
const PROVINCE_LINES = 'boundary_state';
const COUNTRY_LABELS = ['place_country_1', 'place_country_2'];
const PROVINCE_LABELS = 'place_state';

type BasemapLayer = {
  id: string;
  type: string;
  'source-layer'?: string;
};

// whether a style's province lines have our filters already: a style
// recoloured in place at a theme switch keeps them (Carto's own filters
// don't use within)
const followed = (map: MapboxMap) =>
  map.getLayer(PROVINCE_LINES) !== undefined &&
  JSON.stringify(map.getFilter(PROVINCE_LINES) ?? null).includes('"within"');

/**
 * The basemap's province lines and labels, as China's own maps have them.
 * Runs with tuneBasemap: once a style is loaded it adds its filters, which
 * stay through a theme switch.
 */
function followChina(map: MapboxMap) {
  const shapes = zone;
  if (!shapes) {
    zoneLoad.then(
      () => {
        try {
          if (map.getStyle()) followChina(map);
        } catch {
          // the map gone in the meantime
        }
      },
      () => {} // the basemap's own lines, then
    );
    return;
  }
  const layers = map.getStyle()?.layers as unknown as BasemapLayer[];
  if (!layers || followed(map)) return;
  const also = (id: string, test: unknown, any = false) => {
    const filter = map.getFilter(id);
    if (!filter) map.setFilter(id, test as never);
    else map.setFilter(id, [any ? 'any' : 'all', filter, test] as never);
  };
  layers.forEach((layer) => {
    const from = layer['source-layer'];
    if (from === 'boundaries') {
      if (COUNTRY_BORDERS.includes(layer.id)) return;
      const tests: unknown[] = [
        ['all', ['==', ['get', 'disputed'], true], ['within', shapes.wide]],
        ['within', shapes.foreign],
      ];
      if (layer.id === PROVINCE_LINES) tests.push(['within', shapes.taiwan]);
      also(layer.id, ['!', ['any', ...tests]]);
    } else if (layer.type === 'symbol' && from) {
      also(layer.id, [
        'any',
        ['==', ['get', 'script'], 'Han'],
        ['!', ['within', shapes.south]],
      ]);
    }
  });
  COUNTRY_LABELS.forEach((id) => {
    if (map.getLayer(id)) also(id, ['!=', ['get', 'wikidata'], TAIWAN]);
  });
  if (map.getLayer(PROVINCE_LABELS)) {
    also(PROVINCE_LABELS, ['==', ['get', 'wikidata'], TAIWAN], true);
  }
}

// the style files fetched, by address: the map fetches both themes' once
// it is up, so a theme switch has them at hand
const styleFiles = new Map<string, Promise<Style>>();

/** A map style file, fetched once; one that failed is fetched again. */
export function fetchStyle(url: string): Promise<Style> {
  let file = styleFiles.get(url);
  if (!file) {
    file = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return response.json() as Promise<Style>;
    });
    file.catch(() => styleFiles.delete(url));
    styleFiles.set(url, file);
  }
  return file;
}

type StyleLayer = Record<string, unknown> & {
  id: string;
  paint?: Record<string, unknown>;
};

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return (
    keys.length === Object.keys(y).length &&
    keys.every((key) => same(x[key], y[key]))
  );
};

/**
 * Turns the basemap from one style into another in place, when the two
 * differ only in colours and where some layers sit, as Carto's dark and
 * light styles do (their sprites differ only in address: the image is the
 * same). The map keeps its tiles and the routes, and changes in the same
 * frame as the page. Setting the other style instead builds the map again
 * from nothing: blank for a moment, then filling in tile by tile, the
 * routes and the place names last. Returns false, having changed nothing,
 * when the styles differ in more than that. tuneBasemap has to run again
 * afterwards.
 */
export function recolorBasemap(map: MapboxMap, from: Style, to: Style) {
  const before = new Map(
    (from.layers as unknown as StyleLayer[]).map((layer) => [layer.id, layer])
  );
  const layers = to.layers as unknown as StyleLayer[];
  const alike = (layer: StyleLayer) => {
    const old = before.get(layer.id);
    if (!old || !map.getLayer(layer.id)) return false;
    const keys = new Set([...Object.keys(old), ...Object.keys(layer)]);
    return [...keys].every(
      (key) =>
        key === 'paint' || key === 'metadata' || same(old[key], layer[key])
    );
  };
  if (
    !same(from.sources, to.sources) ||
    from.glyphs !== to.glyphs ||
    before.size !== layers.length ||
    !layers.every(alike)
  ) {
    return false;
  }

  // the colours, against those shown, which tuneBasemap changed as well
  const shown = new Map(
    (map.getStyle().layers as unknown as StyleLayer[]).map((layer) => [
      layer.id,
      layer,
    ])
  );
  layers.forEach(({ id, paint = {} }) => {
    const now = shown.get(id)?.paint ?? {};
    new Set([...Object.keys(now), ...Object.keys(paint)]).forEach((key) => {
      // paintAtOnce's own settings stay
      if (key.endsWith('-transition')) return;
      if (!same(now[key], paint[key])) paintAtOnce(map, id, key, paint[key]);
    });
  });

  // the order: each layer just under the one above it in the new style
  const order = [...shown.keys()].filter((id) => before.has(id));
  for (let k = layers.length - 2; k >= 0; k--) {
    const { id } = layers[k];
    const above = layers[k + 1].id;
    const at = order.indexOf(id);
    if (order[at + 1] === above) continue;
    map.moveLayer(id, above);
    order.splice(at, 1);
    order.splice(order.indexOf(above), 0, id);
  }
  return true;
}
