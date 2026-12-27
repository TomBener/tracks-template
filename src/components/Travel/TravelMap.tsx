import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from 'react';
import Map, { Layer, Popup, Source, type MapRef } from 'react-map-gl';
import type { MapLayerMouseEvent, MapboxMap } from 'react-map-gl';
import type { Expression, Fog, PaddingOptions } from 'mapbox-gl';
import type { FeatureCollection, LineString, Point } from 'geojson';
import {
  IS_CHINESE,
  MAPBOX_TOKEN,
  MAP_TILE_STYLE_DARK,
  MAP_TILE_STYLE_LIGHT,
  getRuntimeSingleColor,
  t,
} from '@/utils/const';
import { isTouchDevice } from '@/utils/utils';
import { useThemeChangeCounter } from '@/hooks/useTheme';
import {
  IDEOGRAPH_FONTS,
  MAP_LOCALE_ZH,
  fetchStyle,
  localizeLabels,
  namesUnderPoints,
  styleFor,
  tuneBasemap,
} from '@/components/ActivityMap/basemap';
import ChinaBoundaries from '@/components/ActivityMap/ChinaBoundaries';
import '@/components/ActivityMap/mapbox.css';
import mapStyles from '@/components/ActivityMap/style.module.css';
import MapToolbar from '@/components/ActivityMap/MapToolbar';
import {
  useBasemapStyle,
  useMapFullscreen,
} from '@/components/ActivityMap/mapShell';
import { type Camera, type Insets, fitCamera } from '@/utils/travel/camera';
import type { LatLon } from '@/utils/travel/geo';
import { legDots } from '@/utils/travel/lines';
import { openingCamera } from '@/utils/travel/view';
import { litRegions } from '@/utils/travel/regions';
import {
  MODE_KEY,
  fullDate,
  journeyTitle,
  legName,
  legPlaces,
  monthDay,
  placeName,
} from '@/utils/travel/format';
import { shownJourneys } from '@/utils/travel/stats';
import { legsOverFog } from '@/utils/travel/fog';
import {
  MODES,
  type Dataset,
  type Journey,
  type Mode,
} from '@/utils/travel/types';
import { useHoldPageFade } from '@/utils/holdPageFade';
import {
  FOG_LAYER,
  MAX_ZOOM as FOG_MAX_ZOOM,
  type FogData,
} from '@/utils/fogOfWorld';
import styles from './travel.module.css';

/** The camera's moves, made by the page after it has drawn what they fit. */
export interface TravelMapHandle {
  /** to a journey; closing it moves nothing: the map stays where it is */
  showJourney(id: string): void;
  showLeg(index: number): void;
  /** every leg shown: the year's, or all, of the mode picked */
  showAll(): void;
  /** close the place's list of journeys; false if none was open */
  dismiss(): boolean;
  /** to the whole of the Fog of World footprint: [[west, south], [east,
   * north]] */
  showFog(bounds: FogData['bounds']): void;
}

interface TravelMapProps {
  data: Dataset;
  /** each leg's line (legLines) */
  lines: LatLon[][];
  year: number | null;
  mode: Mode | null;
  selected: string | null;
  /** the journey the page opens on, from its address; null for none */
  initial: string | null;
  /** the leg of it the address names, which the map opens on instead */
  initialLeg: number | null;
  /** the leg picked in the open journey's list */
  focusedLeg: number | null;
  /** what the map shows, in its caption */
  caption: string;
  /** the caption's ×: back from one journey to all of them */
  onClear?: () => void;
  /** a journey picked on the map */
  onPick: (id: string) => void;
  /** a leg of the open journey picked on the map */
  onPickLeg: (index: number) => void;
  insets: () => Insets;
  /** the Fog of World footprint, shown in place of the journeys */
  fog?: FogData | null;
  /** the legs the footprint could meet (legsOverFog), drawn over it,
   * which the pointer doesn't pick */
  fogLegs?: boolean;
  ref?: Ref<TravelMapHandle>;
}

// a leg, or a place by one of its dots: where the dot is ([lon, lat]), and
// whether it is the end of a ride or walk
type Hit =
  { leg: number } | { place: string; at: [number, number]; end: boolean };

interface View {
  longitude: number;
  latitude: number;
  zoom: number;
  padding: PaddingOptions;
}

const LEGS = 'travel-legs';
const FOG = 'fog-of-world';
const PLACES = 'travel-places';
const ENDS = 'travel-ends';
const HIT_LAYERS = ['travel-places', 'travel-ends', 'travel-legs-hit'];

// The Fog of World footprint is drawn from raster tiles, only some of which
// exist (FogData's have): the map asks for the empty one in place of the
// others, which would otherwise come back as the page itself. Set while
// the footprint is shown; the map reads it through transformRequest, an
// option it takes once, when it is made.
let fogTiles: {
  prefix: string;
  have: Set<string>;
  empty: string;
  from: FogData;
} | null = null;
const fogTileUrl = (fog: FogData) => window.location.origin + fog.tiles;
const transformRequest = (url: string) => {
  const tiles = fogTiles;
  if (tiles && url.startsWith(tiles.prefix)) {
    const key = url.slice(tiles.prefix.length).replace(/\.pbf$/, '');
    if (!tiles.have.has(key)) return { url: tiles.empty };
  }
  return { url };
};
// The footprint's lines (--color-fog) are 2 px wide: the lines of cells
// side by side, a pixel apart at their tiles' own zoom and up to 2 a zoom
// in, close up into the area they cover. Further in, where its pixels are
// wider than that, they are 1.25 of the app's pixels wide, so that they
// close up there too.
const FOG_WIDTH: Expression = [
  'interpolate',
  ['exponential', 2],
  ['zoom'],
  FOG_MAX_ZOOM + Math.log2(2 / 1.25),
  2,
  22,
  1.25 * 2 ** (22 - FOG_MAX_ZOOM),
];

// Zoomed out the map is a globe, as on the map page, which mapbox turns
// into the flat map between zooms 5 and 6; below this zoom it has its sky.
const GLOBE = { name: 'globe' as const };
const SKY_BELOW_ZOOM = 6.5;
// The countries reached and China's provinces on the way, lit as on the
// map page, but at every zoom: in full over the globe and the country,
// fainter close in, where they would tint the whole street map.
const lit = (far: unknown, close: unknown): Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  5,
  far,
  9,
  close,
];
// the open journey's other legs while one of its legs is picked or
// pointed at: clearly behind it, still plainly part of the journey. And,
// with no journey open, the other journeys while a leg is pointed at.
const FADED = 0.3;
// The lines' width by zoom, as the map page's routes: fine over the globe
// and the country, wider close in. A little wider than the routes: the
// lines are few, and their colours are the key to them.
const lineWidth = (extra = 0): Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  3,
  1.5 + extra,
  8,
  2 + extra,
  12,
  2.5 + extra,
  16,
  3 + extra,
];
// the same widths for the features in a state, and none for the rest
const onlyWhen = (
  state: unknown,
  [op, curve, input, ...stops]: Expression
): Expression => [
  op,
  curve,
  input,
  ...stops.map((value, k) => (k % 2 ? ['case', state, value, 0] : value)),
];

const reducedMotion = () =>
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const on = (key: string): Expression => [
  'boolean',
  ['feature-state', key],
  false,
];

// Two kinds of dot (legDots). A place's own, where the lines without a
// route (a train's, a coach's, a flight's) end: a city or a town, roughly.
// And the two ends of a ride or walk drawn along its route, on the route's
// first and last points: smaller, a ring in the line's colour, so that it
// is not read as the place. From far out, where a few km of route are a
// speck, its two rings close up into one mark for the stop.
const END_RADIUS: Expression = [
  'interpolate',
  ['linear'],
  ['zoom'],
  3,
  2,
  8,
  2.5,
  12,
  3,
  16,
  3.5,
];
const END_STROKE = 1.5;

// How close the map may come framing a journey or one leg: close enough
// for a ride round an island or a 3 km bus to fill the view.
const JOURNEY_ZOOM = 13;
const LEG_ZOOM = 15;

// the feature ids: mapbox reads an id of 0 as none
const legId = (index: number) => index + 1;
// the leg the open journey shows: the one picked, else the one of its own
// pointed at. Another journey's faint line under the pointer fades nothing.
const shownLeg = (
  picked: number | null,
  hovered: Hit | null,
  open: readonly number[]
) =>
  picked ??
  (hovered && 'leg' in hovered && open.includes(hovered.leg)
    ? hovered.leg
    : null);
// With no journey open, the journey of the leg pointed at: it keeps its
// colour and the others fade, as its other legs do once it is open. One
// line a little wider among a year's lines was hard to make out.
const nearJourney = (
  hovered: Hit | null,
  open: readonly number[],
  legs: readonly { journey: string }[]
) =>
  open.length === 0 && hovered && 'leg' in hovered
    ? (legs[hovered.leg]?.journey ?? null)
    : null;

/** The view of a camera, with the insets it was fitted inside. */
const viewAt = (cam: Camera, padding: Insets): View => ({
  longitude: cam.center[1],
  latitude: cam.center[0],
  zoom: cam.zoom,
  padding,
});

/** The view that shows the points in the part of a map this big that the
 * insets leave free (fitCamera). */
const viewOf = (
  points: LatLon[],
  maxZoom: number,
  width: number,
  height: number,
  padding: Insets
): View => viewAt(fitCamera(points, maxZoom, width, height, padding), padding);

const TravelMap = ({
  data,
  lines,
  year,
  mode,
  selected,
  initial,
  initialLeg,
  focusedLeg,
  caption,
  onClear,
  onPick,
  onPickLeg,
  insets,
  fog = null,
  fogLegs = false,
  ref,
}: TravelMapProps) => {
  if (fog && fogTiles?.from !== fog) {
    fogTiles = {
      prefix: fogTileUrl(fog).slice(0, -'{z}/{x}/{y}.pbf'.length),
      have: new Set(fog.have),
      empty: window.location.origin + fog.empty,
      from: fog,
    };
  }
  const fogRef = useRef(fog);
  fogRef.current = fog;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapRef | null>(null);
  // out of sight until this map has drawn, and on a page switch the old
  // page on screen till then (holdPageFade.ts)
  const holdFadeFor = useHoldPageFade(rootRef);
  const [loaded, setLoaded] = useState(false);
  // goes up by one at every style load, after which the states are set again
  const [styleLoads, setStyleLoads] = useState(0);
  const touch = isTouchDevice();

  const journeyOf = useMemo(
    () => new globalThis.Map(data.journeys.map((j) => [j.id, j])),
    [data]
  );
  const placeIds = useMemo(() => Object.keys(data.places), [data]);
  const placeIndex = useMemo(
    () => new globalThis.Map(placeIds.map((id, k) => [id, k + 1])),
    [placeIds]
  );
  const ll = useCallback(
    (id: string): LatLon => [data.places[id].lat, data.places[id].lon],
    [data]
  );

  // What the map shows: the legs of the journeys shown, or with a mode
  // picked only that mode's, and the open journey's whole way; long ones
  // first so the short ones stay on top and easy to point at. The places
  // the legs go between, and the journeys shown through each (newest
  // first), big dots first. Over the footprint, no journeys, or the legs
  // it could meet (legsOverFog), without their places.
  const shown = useMemo(() => {
    const journeys = fog ? [] : shownJourneys(data, year, mode);
    const legIds = new Set(
      fog
        ? fogLegs
          ? legsOverFog(
              data,
              fog.provinces.map(([province]) => province)
            )
          : []
        : journeys
            .flatMap((j) => j.legs)
            .filter((i) => mode === null || data.legs[i].mode === mode)
    );
    const open = selected ? journeyOf.get(selected) : undefined;
    open?.legs.forEach((i) => legIds.add(i));
    const legList = [...legIds].sort(
      (a, b) => data.legs[b].km - data.legs[a].km
    );
    const at = new Set(
      fog ? [] : legList.flatMap((i) => [data.legs[i].from, data.legs[i].to])
    );
    const through = new globalThis.Map<string, Journey[]>();
    for (const j of journeys)
      for (const p of j.route) {
        if (!at.has(p)) continue;
        const list = through.get(p) ?? [];
        if (!list.includes(j)) list.push(j);
        through.set(p, list);
      }
    const radius = (id: string) =>
      2.5 + Math.sqrt(through.get(id)?.length ?? 1) * 1.1;
    const legs: FeatureCollection<LineString> = {
      type: 'FeatureCollection',
      features: legList.map((i) => ({
        type: 'Feature',
        id: legId(i),
        properties: { i, mode: MODE_KEY[data.legs[i].mode] },
        geometry: {
          type: 'LineString',
          coordinates: lines[i].map(([lat, lon]) => [lon, lat]),
        },
      })),
    };
    const dots = fog ? { ends: [], spots: [] } : legDots(data, lines, legList);
    const ends: FeatureCollection<Point> = {
      type: 'FeatureCollection',
      features: dots.ends.map(({ leg, place, at: [lat, lon] }) => ({
        type: 'Feature',
        id: legId(leg),
        properties: { place, mode: MODE_KEY[data.legs[leg].mode] },
        geometry: { type: 'Point', coordinates: [lon, lat] },
      })),
    };
    const places: FeatureCollection<Point> = {
      type: 'FeatureCollection',
      features: dots.spots
        .sort(
          (a, b) =>
            (through.get(b.place)?.length ?? 0) -
            (through.get(a.place)?.length ?? 0)
        )
        .map(({ place, at: [lat, lon] }) => ({
          type: 'Feature',
          id: placeIndex.get(place)!,
          properties: { id: place, r: radius(place) },
          geometry: { type: 'Point', coordinates: [lon, lat] },
        })),
    };
    return { through, radius, legs, ends, places, at: [...at] };
  }, [data, year, mode, selected, journeyOf, lines, placeIndex, fog, fogLegs]);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // ---------- the base map and the colours, by the theme ----------

  // the base map's style for the theme, recoloured in place at a switch,
  // as on the map page (mapShell.ts)
  const { mapTheme, isDark, darkRef, mapStyle } = useBasemapStyle(mapRef);
  const themeChange = useThemeChangeCounter();
  // the nine modes' colours, the dots' and the page's: read from the tokens
  // in src/styles/index.css; the regions lit in the map page's accent
  const colors = useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return {
      mode: Object.fromEntries(
        MODES.map((m) => [MODE_KEY[m], v(`--color-mode-${MODE_KEY[m]}`)])
      ),
      dot: v('--color-text-muted'),
      fog: v('--color-fog'),
      surface: v('--color-surface'),
      bg: v('--color-bg'),
      region: getRuntimeSingleColor(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeChange, isDark]);

  // the sky round the globe, as on the map page: space in the page's own
  // background, with stars on the dark map and a pale haze on the light one
  const [skyInSight, setSkyInSight] = useState(true);
  const sky = useMemo<Fog | null>(() => {
    if (!skyInSight) return null;
    return isDark
      ? {
          color: 'rgb(36, 52, 78)',
          'high-color': 'rgb(20, 38, 80)',
          'horizon-blend': 0.035,
          'space-color': colors.bg,
          'star-intensity': 0.55,
          range: [0.8, 8],
        }
      : {
          color: '#ffffff',
          'high-color': '#cfd8e6',
          'horizon-blend': 0.04,
          'space-color': colors.bg,
          'star-intensity': 0,
          range: [0.8, 8],
        };
  }, [skyInSight, isDark, colors]);
  const skyRef = useRef(sky);
  skyRef.current = sky;
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (map && loaded) map.setFog(sky);
  }, [sky, loaded]);

  // the base map's own settings, at every style load: Chinese labels where
  // the place is written in Chinese characters, quieter roads, place names
  // under the dots rather than behind them, the sky
  const setUpStyle = useCallback(
    (map: MapboxMap) => {
      try {
        localizeLabels(map);
        tuneBasemap(map, darkRef.current);
        namesUnderPoints(map);
        map.setFog(skyRef.current);
        setStyleLoads((n) => n + 1);
      } catch (error) {
        console.warn('Error applying map style changes:', error);
      }
    },
    [darkRef]
  );
  // The first style is set up as soon as its layers are in, before the map
  // draws it: by onLoad, it has drawn it whole, Carto's own borders and all.
  const firstSetUp = useRef(false);
  const onStyleData = useCallback(
    (e: { target: MapboxMap }) => {
      if (firstSetUp.current) return;
      firstSetUp.current = true;
      setUpStyle(e.target);
    },
    [setUpStyle]
  );
  // A style loaded anew (one that couldn't be recoloured), as on the map
  // page: styles that differ in their sprite are built from scratch, which
  // fires style.load; a style applied as a diff fires only styledata.
  const firstStyle = useRef(mapStyle);
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || mapStyle === firstStyle.current) return;
    firstStyle.current = '';
    const setUp = () => setUpStyle(map);
    map.once('styledata', setUp);
    map.on('style.load', setUp);
    return () => {
      map.off('styledata', setUp);
      map.off('style.load', setUp);
    };
  }, [mapStyle, setUpStyle]);

  // ---------- the countries, provinces and cities reached ----------

  // All lit from the boundary tiles (ChinaBoundaries): the countries, in
  // China its provinces faintly and the cities reached over them, and in
  // the US the states reached. The same over the footprint: only where
  // the journeys went, not where it went.
  const regions = useMemo(() => litRegions(data), [data]);
  const chinaLit = useMemo(
    () => ({ ...regions, china: regions.countries.includes('CN') }),
    [regions]
  );

  // The lit regions go under the base map's water and its borders, so its
  // coasts and lakes are theirs: the outlines run out to sea. Once the style
  // is set up (its first styledata, before its first frame), as the layer
  // they go under must be there: waiting for the load, they were drawn over
  // the water and the names until it came.
  const underWater =
    styleLoads && mapRef.current?.getMap().getLayer('waterway')
      ? 'waterway'
      : undefined;
  // The footprint goes over the base map's roads and buildings, under its
  // names: under the first name above the roads (the light map's river
  // names are under its roads, the dark map's over its buildings). A theme
  // switch puts the base map's layers in the other theme's order, so it is
  // put back after each change to the style, at most once a frame
  // (getStyle copies the whole of it).
  const fogUnder = useCallback(() => {
    const layers = mapRef.current?.getMap().getStyle().layers ?? [];
    const roads = layers.findLastIndex((layer) =>
      /^(road|bridge|tunnel)_/.test(layer.id)
    );
    return layers.slice(roads + 1).find((layer) => layer.type === 'symbol')?.id;
  }, []);
  const fogFirstUnder = useMemo(
    () => (styleLoads ? fogUnder() : undefined),
    [styleLoads, fogUnder]
  );
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !fog) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      if (!map.getLayer(FOG)) return;
      const under = fogUnder();
      const ids = map.getStyle().layers.map((layer) => layer.id);
      if (under && ids[ids.indexOf(FOG) + 1] !== under)
        map.moveLayer(FOG, under);
    };
    const later = () => {
      frame ||= requestAnimationFrame(place);
    };
    later();
    map.on('styledata', later);
    return () => {
      map.off('styledata', later);
      cancelAnimationFrame(frame);
    };
  }, [fog, styleLoads, fogUnder]);

  // ---------- the lines and places, by what is open ----------

  const hoveredRef = useRef<Hit | null>(null);
  // The open journey's legs, and the one picked in its list, for the
  // pointer's handlers. While a leg is picked or pointed at, the journey's
  // other legs fade, rather than that one being drawn wider: a wide line
  // closed up the bends of a walk or ride on a phone.
  const openLegsRef = useRef<number[]>([]);
  const pickedLegRef = useRef<number | null>(null);
  // the journey pointed at with none open (nearJourney): every line changes
  // with it, so only when it does
  const nearRef = useRef<string | null>(null);
  // a leg's states, and the same for the two ends of its route
  const setLegState = useCallback(
    (map: MapboxMap, i: number, state: Record<string, boolean>) => {
      map.setFeatureState({ source: LEGS, id: legId(i) }, state);
      if (data.legs[i].track && map.getSource(ENDS))
        map.setFeatureState({ source: ENDS, id: legId(i) }, state);
    },
    [data]
  );
  const fadeOthers = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map?.getSource(LEGS)) return;
    const shown = shownLeg(
      pickedLegRef.current,
      hoveredRef.current,
      openLegsRef.current
    );
    for (const i of openLegsRef.current)
      setLegState(map, i, { fade: shown !== null && shown !== i });
    const near = nearJourney(
      hoveredRef.current,
      openLegsRef.current,
      data.legs
    );
    if (near === nearRef.current) return;
    nearRef.current = near;
    data.legs.forEach((leg, i) =>
      setLegState(map, i, {
        near: near !== null && leg.journey === near,
        away: near !== null && leg.journey !== near,
      })
    );
  }, [data, setLegState]);
  // the open journey's legs and places stand out, the rest fade
  const paintStates = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map || !map.getSource(LEGS) || !map.getSource(PLACES)) return;
    const j = selected ? journeyOf.get(selected) : undefined;
    const sel = new Set(j?.legs);
    const hovered = hoveredRef.current;
    openLegsRef.current = j?.legs ?? [];
    pickedLegRef.current = focusedLeg;
    const shown = shownLeg(focusedLeg, hovered, openLegsRef.current);
    const near = nearJourney(hovered, openLegsRef.current, data.legs);
    nearRef.current = near;
    data.legs.forEach((leg, i) =>
      setLegState(map, i, {
        sel: sel.has(i),
        dim: !!j && !sel.has(i),
        fade: sel.has(i) && shown !== null && shown !== i,
        near: near !== null && leg.journey === near,
        away: near !== null && leg.journey !== near,
        focus: focusedLeg === i,
        hover: !!hovered && 'leg' in hovered && hovered.leg === i,
      })
    );
    const ps = new Set(j?.route);
    placeIds.forEach((p) =>
      map.setFeatureState(
        { source: PLACES, id: placeIndex.get(p)! },
        { sel: ps.has(p), dim: !!j && !ps.has(p) }
      )
    );
  }, [
    selected,
    focusedLeg,
    journeyOf,
    data,
    placeIds,
    placeIndex,
    setLegState,
  ]);
  useEffect(() => {
    if (loaded) paintStates();
  }, [paintStates, loaded, styleLoads, shown]);
  // Painted as soon as the sources are in, before the map has loaded (a
  // journey in the address is open on the first frame, the rest faded
  // already), and again when a style loaded anew brings them back.
  const onSourceData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
    if (
      (e.sourceId === LEGS || e.sourceId === ENDS || e.sourceId === PLACES) &&
      e.isSourceLoaded
    )
      paintStates();
  };

  // The lines in each mode's colour. Hidden lines (a leg not in the open
  // journey, on the layer that draws that journey) are drawn 0 wide, never
  // in a clear colour: mapbox-gl draws a line layer that isn't opaque
  // through a stencil, and a clear line there would take the pixels of a
  // visible one drawn after it.
  const lineColor = useMemo<Expression>(
    () => [
      'match',
      ['get', 'mode'],
      ...MODES.flatMap((m) => [MODE_KEY[m], colors.mode[MODE_KEY[m]]]),
      colors.dot,
    ],
    [colors]
  );

  // ---------- pointing at the lines and places ----------

  const [hit, setHit] = useState<Hit | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const tipAt = useRef({ x: 0, y: 0, width: 0, height: 0 });
  // the card beside the pointer, on the side with room; it follows the
  // pointer by its style alone
  const placeTip = useCallback(() => {
    const el = tipRef.current;
    if (!el) return;
    const { x, y, width, height } = tipAt.current;
    const dx = x > width - 260 ? 'calc(-100% - 14px)' : '14px';
    const dy = y > height - 90 ? 'calc(-100% - 14px)' : '14px';
    el.style.transform = `translate(${x}px, ${y}px) translate(${dx}, ${dy})`;
  }, []);
  const tipRefCallback = useCallback(
    (el: HTMLDivElement | null) => {
      tipRef.current = el;
      placeTip();
    },
    [placeTip]
  );

  const pick = useCallback((point: { x: number; y: number }): Hit | null => {
    const map = mapRef.current?.getMap();
    if (fogRef.current || !map?.getLayer('travel-legs-hit')) return null;
    const [f] = map.queryRenderedFeatures(
      [
        [point.x - 3, point.y - 3],
        [point.x + 3, point.y + 3],
      ],
      { layers: HIT_LAYERS }
    );
    if (!f) return null;
    if (f.geometry.type === 'Point') {
      const [lon, lat] = f.geometry.coordinates;
      const end = f.layer.id === 'travel-ends';
      const place = end ? f.properties?.place : f.properties?.id;
      return { place, at: [lon, lat], end };
    }
    const leg = f.properties?.i;
    return typeof leg === 'number' ? { leg } : null;
  }, []);
  const same = (a: Hit | null, b: Hit | null) =>
    JSON.stringify(a) === JSON.stringify(b);
  // only the leg pointed at changes, not every line
  const setHover = (h: Hit | null, hover: boolean) => {
    const map = mapRef.current?.getMap();
    if (!map?.getSource(LEGS) || !h || !('leg' in h)) return;
    map.setFeatureState({ source: LEGS, id: legId(h.leg) }, { hover });
  };
  const clearHover = useCallback(() => {
    const h = hoveredRef.current;
    hoveredRef.current = null;
    const map = mapRef.current?.getMap();
    if (map?.getSource(LEGS) && h && 'leg' in h)
      map.setFeatureState({ source: LEGS, id: legId(h.leg) }, { hover: false });
    fadeOthers();
    setHit(null);
  }, [fadeOthers]);
  const onMouseMove = (e: MapLayerMouseEvent) => {
    const h = pick(e.point);
    if (!same(h, hoveredRef.current)) {
      setHover(hoveredRef.current, false);
      setHover(h, true);
      hoveredRef.current = h;
      fadeOthers();
      setHit(h);
    }
    const box = e.target.getContainer();
    tipAt.current = {
      x: e.point.x,
      y: e.point.y,
      width: box.clientWidth,
      height: box.clientHeight,
    };
    placeTip();
  };
  // another year or mode: what was pointed at may have gone
  useEffect(clearHover, [shown, clearHover]);

  // a place: the journeys through it, to open one
  const [placeOpen, setPlaceOpen] = useState<string | null>(null);
  // the dot it was opened from
  const [placeAt, setPlaceAt] = useState<{
    at: [number, number];
    end: boolean;
  } | null>(null);
  const [popupRight, setPopupRight] = useState(false);
  const placeOpenRef = useRef(placeOpen);
  placeOpenRef.current = placeOpen;
  useEffect(() => setPlaceOpen(null), [year, mode, fog]);
  const onClick = (e: MapLayerMouseEvent) => {
    const h = pick(e.point);
    if (!h) return;
    clearHover();
    if ('place' in h) {
      // beside the panel, the list opens to the right, clear of it
      setPopupRight(e.point.x - insets().left < 150);
      setPlaceOpen(h.place);
      setPlaceAt({ at: h.at, end: h.end });
    } else if (data.legs[h.leg].journey === selected)
      // in the open journey a line is its leg, as its row in the list is;
      // any other line opens the journey it belongs to
      onPickLeg(h.leg);
    else onPick(data.legs[h.leg].journey);
  };

  // ---------- moving the map ----------

  // The view the map opens on, worked out before it is made, so its first
  // frame is already there (not the whole globe, and then a jump): where
  // the newest journey ended, or the journey in the address, or its leg. The part of
  // the map that shows is measured here, once the page is laid out and
  // before it is painted.
  const [initialView, setInitialView] = useState<View | null>(null);
  useLayoutEffect(() => {
    const box = rootRef.current;
    if (!box) return;
    const padding = insets();
    const at = (points: LatLon[], maxZoom: number) =>
      viewOf(points, maxZoom, box.clientWidth, box.clientHeight, padding);
    const openingView = viewAt(
      openingCamera(data, box.clientWidth, box.clientHeight, padding),
      padding
    );
    const j = initial ? journeyOf.get(initial) : undefined;
    const view =
      j && initialLeg !== null
        ? at(lines[initialLeg], LEG_ZOOM)
        : j
          ? at(
              j.legs.flatMap((i) => lines[i]),
              JOURNEY_ZOOM
            )
          : openingView;
    setInitialView(view);
    // the first view only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // moves asked for before the map has loaded wait for it
  const waiting = useRef<((map: MapboxMap) => void)[]>([]);
  const loadedRef = useRef(false);
  const withMap = useCallback((move: (map: MapboxMap) => void) => {
    const map = mapRef.current?.getMap();
    if (map && loadedRef.current) move(map);
    else waiting.current.push(move);
  }, []);

  // what covers the map now: nothing of the page while it fills the page
  const fullRef = useRef(false);
  const cover = useCallback((): Insets => {
    const padding = insets();
    return fullRef.current ? { ...padding, left: 12 } : padding;
  }, [insets]);

  // what the map is flying to, while it is: its window can change on the
  // way (fitPadding)
  const flying = useRef<{ points: LatLon[]; maxZoom: number } | null>(null);
  const show = useCallback(
    (points: LatLon[], maxZoom: number) =>
      withMap((map) => {
        if (!points.length) return;
        const box = map.getContainer();
        const v = viewOf(
          points,
          maxZoom,
          box.clientWidth,
          box.clientHeight,
          cover()
        );
        const to = {
          center: [v.longitude, v.latitude] as [number, number],
          zoom: v.zoom,
          padding: v.padding,
          bearing: 0,
          pitch: 0,
        };
        if (reducedMotion()) {
          map.jumpTo(to);
          return;
        }
        const flight = { points, maxZoom };
        flying.current = flight;
        map.flyTo({ ...to, duration: 1000 });
        // after flyTo, which ends the flight before it: there or stopped
        // on the way, by a drag or by another move
        map.once('moveend', () => {
          if (flying.current === flight) flying.current = null;
        });
      }),
    [withMap, cover]
  );

  const showAll = useCallback(
    () => show(shownRef.current.at.map(ll), 6),
    [show, ll]
  );

  useImperativeHandle(
    ref,
    () => ({
      showJourney(id) {
        const j = journeyOf.get(id);
        if (!j) return;
        show(
          j.legs.flatMap((i) => lines[i]),
          JOURNEY_ZOOM
        );
      },
      showLeg(index) {
        show(lines[index], LEG_ZOOM);
      },
      showAll,
      showFog([[west, south], [east, north]]) {
        show(
          [
            [south, west],
            [north, east],
          ],
          JOURNEY_ZOOM
        );
      },
      dismiss() {
        if (placeOpenRef.current === null) return false;
        const inside = document
          .querySelector(`.${styles.placePopup}`)
          ?.contains(document.activeElement);
        setPlaceOpen(null);
        if (inside)
          mapRef.current?.getMap().getCanvas().focus({ preventScroll: true });
        return true;
      },
    }),
    [journeyOf, show, showAll, lines]
  );

  const onLoad = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    holdFadeFor(map);
    // north stays up and the map stays flat: dragging turns the globe
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    onStyleData({ target: map });
    setLoaded(true);
    loadedRef.current = true;
    // both themes' style files, for a theme switch
    [MAP_TILE_STYLE_LIGHT, MAP_TILE_STYLE_DARK].forEach((theme) => {
      fetchStyle(styleFor(theme)).catch(() => {});
    });
    for (const move of waiting.current.splice(0)) move(map);
  }, [onStyleData, holdFadeFor]);

  // A wider or narrower window moves the panel's edge, and full screen
  // takes it away: the middle of the view goes with the part of the map
  // that shows. Only then: a phone's address bar folding away as the page
  // scrolls is a resize too, and a move here would stop the flight to a
  // journey just picked. On a flight the map goes on to where it was
  // going, as that now fits: moving the middle alone would end the flight
  // where it is.
  const fitPadding = useCallback(
    () =>
      withMap((map) => {
        const to = cover();
        const at = map.getPadding();
        if (
          at.top === to.top &&
          at.right === to.right &&
          at.bottom === to.bottom &&
          at.left === to.left
        )
          return;
        const flight = flying.current;
        if (flight) show(flight.points, flight.maxZoom);
        else map.easeTo({ padding: to, duration: 0 });
      }),
    [withMap, cover, show]
  );
  useEffect(() => {
    window.addEventListener('resize', fitPadding);
    return () => window.removeEventListener('resize', fitPadding);
  }, [fitPadding]);

  // Full screen, as on the map page (mapShell.ts); in it the map has no
  // panel beside it, so the fitted journeys move over
  const { isFullscreen, isNativeFullscreen, toggleFullscreen } =
    useMapFullscreen(rootRef, mapRef, (on) => {
      fullRef.current = on;
      fitPadding();
    });
  fullRef.current = isFullscreen || isNativeFullscreen;
  useEffect(() => {
    mapRef.current?.getMap().resize();
    fitPadding();
  }, [isFullscreen, fitPadding]);

  const onZoom = useCallback((e: { viewState: { zoom: number } }) => {
    const inSight = e.viewState.zoom < SKY_BELOW_ZOOM;
    setSkyInSight((was) => (was === inSight ? was : inSight));
  }, []);

  const zoomBy = (by: 1 | -1) =>
    withMap((map) =>
      by > 0 ? map.zoomIn({ duration: 250 }) : map.zoomOut({ duration: 250 })
    );

  const tipLeg = hit && 'leg' in hit ? data.legs[hit.leg] : null;
  const tipPlace = hit && 'place' in hit ? hit.place : null;
  const popupPlace = placeOpen ? data.places[placeOpen] : null;

  return (
    <div
      ref={rootRef}
      className={`${isFullscreen ? mapStyles.mobileFullscreen : mapStyles.mapRoot} ${
        touch ? mapStyles.touch : ''
      }`}
      // filling the page, the map has no panel beside it
      style={
        isFullscreen ? ({ '--map-left': '0px' } as CSSProperties) : undefined
      }
    >
      {initialView && (
        <Map
          ref={mapRef}
          initialViewState={initialView}
          style={{ width: '100%', height: '100%' }}
          mapStyle={mapStyle}
          mapboxAccessToken={MAPBOX_TOKEN}
          locale={IS_CHINESE ? MAP_LOCALE_ZH : undefined}
          localIdeographFontFamily={IDEOGRAPH_FONTS}
          transformRequest={transformRequest}
          projection={GLOBE}
          dragRotate={false}
          pitchWithRotate={false}
          touchPitch={false}
          maxPitch={0}
          onLoad={onLoad}
          onStyleData={onStyleData}
          onSourceData={onSourceData}
          onZoom={onZoom}
          onClick={onClick}
          onMouseMove={touch ? undefined : onMouseMove}
          onMouseOut={touch ? undefined : clearHover}
          cursor={hit ? 'pointer' : undefined}
        >
          {/* under the base map's water, and the lines and places over them */}
          <ChinaBoundaries
            theme={mapTheme}
            styleLoads={styleLoads}
            under={underWater}
            lit={chinaLit}
            color={colors.region}
            // fainter than the map page's: the cities are lit over them,
            // and China's own fill fainter still
            opacity={{
              countries: lit(0.25, 0.12),
              china: lit(0.08, 0.04),
              provinces: lit(0.12, 0.06),
              cities: lit(0.3, 0.14),
            }}
          />
          {/* the Fog of World footprint, under the place names */}
          {fog && styleLoads > 0 && (
            <Source
              id="fog-of-world"
              type="vector"
              tiles={[fogTileUrl(fog)]}
              maxzoom={fog.maxzoom}
              bounds={[...fog.bounds[0], ...fog.bounds[1]]}
            >
              {/* An opacity that is one number: mapbox-gl then draws each
                  pixel of the layer once, so lines that cross don't show
                  darker where they do. */}
              <Layer
                id={FOG}
                type="line"
                source-layer={FOG_LAYER}
                beforeId={fogFirstUnder}
                layout={{ 'line-cap': 'round', 'line-join': 'round' }}
                paint={{
                  'line-color': colors.fog,
                  'line-width': FOG_WIDTH,
                  // faint enough for the journeys over it to read
                  'line-opacity': 0.8,
                }}
              />
            </Source>
          )}
          <Source id={LEGS} type="geojson" data={shown.legs}>
            {/* As on the map page, a thin halo in the page's background
                under every line, so the lines stand apart from the base
                map's roads and from each other where they cross; none
                under a faded one. */}
            <Layer
              id="travel-legs-casing"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': isDark ? colors.bg : '#ffffff',
                'line-width': onlyWhen(
                  ['!', ['any', on('dim'), on('fade'), on('away')]],
                  lineWidth(1.5)
                ),
                'line-opacity': 0.55,
              }}
            />
            {/* every leg, faded while another journey is open, or pointed
                at with none open; the open journey's faded legs only on the
                layer above */}
            <Layer
              id="travel-legs"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': lineColor,
                'line-width': onlyWhen(['!', on('fade')], lineWidth()),
                'line-opacity': ['case', on('dim'), 0.16, on('away'), FADED, 1],
              }}
            />
            {/* with no journey open, the legs of the one pointed at, again
                and above the faded rest, which would cut them where they
                cross */}
            <Layer
              id="travel-legs-near"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': lineColor,
                'line-width': onlyWhen(on('near'), lineWidth()),
              }}
            />
            {/* the open journey's legs, above the rest */}
            <Layer
              id="travel-legs-sel"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': lineColor,
                'line-width': onlyWhen(on('sel'), lineWidth(1)),
                'line-opacity': ['case', on('fade'), FADED, 1],
              }}
            />
            {/* the leg pointed at, or picked in the journey's list, at the
                open journey's width, above its faded legs */}
            <Layer
              id="travel-legs-focus"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': lineColor,
                'line-width': onlyWhen(
                  ['any', on('hover'), on('focus')],
                  lineWidth(1)
                ),
              }}
            />
            {/* wider and unseen: what the pointer finds */}
            <Layer
              id="travel-legs-hit"
              type="line"
              paint={{ 'line-width': 16, 'line-opacity': 0 }}
            />
          </Source>
          {/* the ends of the rides and walks drawn along their routes: rings
              in their lines' colours, over the lines and under the places */}
          <Source id={ENDS} type="geojson" data={shown.ends}>
            <Layer
              id="travel-ends"
              type="circle"
              paint={{
                'circle-radius': END_RADIUS,
                'circle-color': colors.surface,
                'circle-opacity': [
                  'case',
                  on('dim'),
                  0.16,
                  ['any', on('fade'), on('away')],
                  FADED,
                  1,
                ],
                'circle-stroke-color': lineColor,
                'circle-stroke-width': END_STROKE,
                'circle-stroke-opacity': [
                  'case',
                  on('dim'),
                  0.16,
                  ['any', on('fade'), on('away')],
                  FADED,
                  1,
                ],
              }}
            />
          </Source>
          <Source id={PLACES} type="geojson" data={shown.places}>
            <Layer
              id="travel-places"
              type="circle"
              paint={{
                'circle-radius': ['get', 'r'],
                'circle-color': colors.dot,
                'circle-opacity': ['case', on('dim'), 0.27, 0.9],
                'circle-stroke-color': colors.surface,
                'circle-stroke-width': 1.5,
                'circle-stroke-opacity': ['case', on('dim'), 0.3, 1],
              }}
            />
            {/* the open journey's places, above the faded ones */}
            <Layer
              id="travel-places-sel"
              type="circle"
              paint={{
                'circle-radius': ['case', on('sel'), ['get', 'r'], 0],
                'circle-color': colors.dot,
                'circle-opacity': 0.9,
                'circle-stroke-color': colors.surface,
                'circle-stroke-width': ['case', on('sel'), 1.5, 0],
              }}
            />
          </Source>
          {popupPlace && placeOpen && (
            <Popup
              longitude={placeAt?.at[0] ?? popupPlace.lon}
              latitude={placeAt?.at[1] ?? popupPlace.lat}
              offset={(placeAt?.end ? 4 : shown.radius(placeOpen)) + 4}
              closeButton={false}
              focusAfterOpen={false}
              maxWidth="260px"
              anchor={popupRight ? 'left' : undefined}
              className={styles.placePopup}
              onClose={() => setPlaceOpen(null)}
            >
              <div className={styles.pop}>
                <b>{placeName(popupPlace)}</b>
                {(shown.through.get(placeOpen) ?? []).map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => {
                      setPlaceOpen(null);
                      onPick(j.id);
                    }}
                  >
                    {/* the titles repeat (杭州 → 成都, more than once): the day
                        tells them apart */}
                    <span>{fullDate(j.start)}</span>
                    {journeyTitle(data, j)}
                  </button>
                ))}
              </div>
            </Popup>
          )}
        </Map>
      )}
      {/* the map's caption, as on the map page: what it shows, and the way
          back from one journey to all of them */}
      <div className={`glass ${mapStyles.activityTitle}`}>
        <span className={mapStyles.activityTitleText} title={caption}>
          {caption}
        </span>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className={mapStyles.activityTitleClear}
            aria-label={t('返回全部旅程', 'Back to all journeys')}
            title={t('返回全部旅程', 'Back to all journeys')}
          >
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
            </svg>
          </button>
        )}
      </div>
      {/* the map page's buttons: full screen, and zoom for a mouse (a
          touch screen pinches) */}
      <MapToolbar
        fullscreen={isFullscreen || isNativeFullscreen}
        onToggleFullscreen={toggleFullscreen}
        lights
        heat={false}
        terrain={false}
        onZoom={touch ? undefined : zoomBy}
      />
      {(tipLeg || tipPlace) && (
        <div ref={tipRefCallback} className={styles.tip} role="tooltip">
          {tipLeg ? (
            <>
              <div className={styles.tipTitle}>
                {monthDay(tipLeg.date)} · {legName(tipLeg)}
              </div>
              <div>{legPlaces(data, tipLeg)}</div>
              <div className={styles.tipMeta}>
                {journeyTitle(data, journeyOf.get(tipLeg.journey)!)}
              </div>
            </>
          ) : tipPlace ? (
            <>
              <div className={styles.tipTitle}>
                {placeName(data.places[tipPlace])}
              </div>
              <div className={styles.tipMeta}>
                {t(
                  `${shown.through.get(tipPlace)?.length ?? 0} 段旅程经过`,
                  `${shown.through.get(tipPlace)?.length ?? 0} journeys`
                )}
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};

export default TravelMap;
