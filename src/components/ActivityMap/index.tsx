import React, {
  type CSSProperties,
  useRef,
  useCallback,
  useState,
  useEffect,
  useMemo,
} from 'react';
import Map, { Layer, Marker, Source, MapRef } from 'react-map-gl';
import type { MapLayerMouseEvent } from 'react-map-gl';
import type { MapboxMap } from 'react-map-gl';
import type { Expression, Fog } from 'mapbox-gl';
import footprint from 'virtual:footprint';
import { routeLights, type RouteLight } from '@/utils/routeLights';
import useActivities from '@/hooks/useActivities';
import {
  IS_CHINESE,
  t,
  ROAD_LABEL_DISPLAY,
  MAPBOX_TOKEN,
  USE_DASH_LINE,
  LINE_OPACITY,
  PRIVACY_MODE,
  LIGHTS_ON,
  MAP_TILE_VENDOR,
  MAP_TILE_STYLE_DARK,
  MAP_TILE_STYLE_LIGHT,
  getRuntimeSingleColor,
} from '@/utils/const';
import {
  Activity,
  Coordinate,
  DIST_UNIT,
  ELEV_UNIT,
  IViewState,
  M_TO_ELEV,
  ROUTE_MAX_ZOOM,
  type RegionGeometry,
  fitPadding,
  isTouchDevice,
  labelForType,
  piecesOf,
  titleForActivity,
} from '@/utils/utils';
import { formatDistance, formatWhen } from '@/utils/stats';
import {
  RouteMetric,
  gapProgress,
  gradientStops,
  hideGaps,
  metricRamp,
  metricRange,
  metricValues,
  routeMetrics,
} from '@/utils/routeMetric';
import {
  DEM_SOURCE,
  RouteProfile,
  areaRelief,
  routeProfile,
  routeWalker,
  streamsProfile,
} from '@/utils/terrain';
import { useScrub } from '@/hooks/useScrub';
import type { Streams } from '@/hooks/useStreams';
import { RouteAnimator } from '@/utils/routeAnimation';
import RouteMarker from './RouteMarker';
import styles from './style.module.css';
import type { FeatureCollection } from 'geojson';
import activityRegions from 'virtual:activity-regions';
import './mapbox.css';
import MapToolbar from './MapToolbar';
import SatelliteImagery from './SatelliteImagery';
import { useRouteFlight } from './useRouteFlight';
import ChinaBoundaries, { type ChinaLit } from './ChinaBoundaries';
import FlightButtons from './FlightButtons';
import FlightProgress from './FlightProgress';
import { useBasemapStyle, useMapFullscreen } from './mapShell';
import RouteMetricControl from './RouteMetricControl';
import {
  IDEOGRAPH_FONTS,
  MAP_LOCALE_ZH,
  NEVER_SHOWN,
  fetchStyle,
  localizeLabels,
  styleFor,
  tuneBasemap,
} from './basemap';
import { useThemeChangeCounter } from '@/hooks/useTheme';
import { useHoldPageFade } from '@/utils/holdPageFade';
import { prefetchTravelTiles } from '@/pages/loadPages';

// layers that stay when the basemap is hidden: the routes and everything
// drawn on them, and the 3D map's relief
const keepWhenLightsOff = (id: string) =>
  /^(routes|route-|animated-|scrub)/.test(id) || id === 'terrain-hillshade';

type TerrainSpec = { source: string; exaggeration: number };

// Terrain and fog are set on the map itself, not through react-map-gl's
// props: those set the terrain again on every source update, which cuts the
// camera's tilt off at its first frame. The map loses both with its style
// (a theme switch), so they are set again then, once the source is back.
// The fog is the 3D map's horizon, or the sky around the globe.
function applyTerrain(
  map: MapboxMap,
  terrain: TerrainSpec | null,
  fog: Fog | null
) {
  if (terrain && !map.getSource(terrain.source)) {
    map.once('sourcedata', () => applyTerrain(map, terrain, fog));
    return;
  }
  map.setTerrain(terrain);
  map.setFog(fog);
}

const GLOBE = { name: 'globe' as const };

// Zoomed out, the map is a globe (mapbox turns it into the flat map between
// zooms 5 and 6). Below this zoom it has its sky: space and stars on the
// dark map, a pale haze on the light one. Above it the map is flat and seen
// from straight above, where a sky would only show on a map tilted by hand.
const SKY_BELOW_ZOOM = 6.5;

// The lights on the globe (src/utils/routeLights.ts). From space a city is
// one light; they fade between zooms 6 and 7, as the camera comes down and
// the routes themselves show. Gone by 7, not 8: on a phone a city's routes
// all shown sit near zoom 7.7, where a light at an eighth of
// its strength still left a smudge on every route. Zoomed out that far the visitor looks at the
// whole: every year's lights are there (virtual:footprint), dim, and those
// of the routes shown are lit, a soft glow under a small bright core, so
// the year (or the one route) stands out in it.
const lightsData = (lights: RouteLight[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: lights.map(([lng, lat, count]) => ({
    type: 'Feature',
    properties: { n: count },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  })),
});
// bigger where more activities went, up to 1.6 times the size
const lightSize = (px: number): Expression => [
  '*',
  px,
  ['interpolate', ['linear'], ['sqrt', ['get', 'n']], 1, 1, 20, 1.6],
];
const lightRadius = (scale: number): Expression => [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  0,
  lightSize(2.6 * scale),
  2,
  lightSize(4 * scale),
  6,
  lightSize(10 * scale),
  8,
  lightSize(12 * scale),
];
const lightOpacity = (opacity: number): Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  6,
  opacity,
  7,
  0,
];
// the sizes of a lit light's glow and core. A glow twice as big and as
// strong glared, and ran a city's lights together into one blob.
const LIGHT_GLOW = 1.5;
const LIGHT_CORE = 0.42;
const LIGHTS = {
  dark: {
    glow: '#ff7a3d',
    glowOpacity: 0.16,
    core: '#ffd6ae',
    coreOpacity: 0.85,
    other: '#8c867e',
    otherOpacity: 0.5,
  },
  light: {
    glow: '#e8590c',
    glowOpacity: 0.13,
    core: '#c2410c',
    coreOpacity: 0.85,
    other: '#8c867e',
    otherOpacity: 0.45,
  },
};
const LIGHT_FADE = { duration: 700, delay: 0 };

// route width by zoom: fine lines over a city or a country, 2px or so at
// street level; a fixed 2px covered the overview like a marker pen
const routeWidth = (extra = 0): Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  8,
  1 + extra,
  12,
  1.5 + extra,
  16,
  2.5 + extra,
];

// the heat look's soft halo. No other route has one: under hundreds of
// routes they blurred into a glaring band, and the visitor found them
// untidy on a route pointed at or being drawn as well.
const glowWidth = (scale = 1): Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  8,
  4 * scale,
  12,
  7 * scale,
  16,
  12 * scale,
];
const glowBlur = (scale = 1): Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  8,
  3 * scale,
  12,
  5 * scale,
  16,
  8 * scale,
];

// The heat look: every route in one warm colour, half transparent, so the
// roads gone down most often build up to the brightest; a thin pale core
// adds up to near white on the busiest. On the light map the core is dark
// instead, and the busiest roads deepen.
const HEAT = {
  dark: {
    line: '#ff5a1f',
    glow: '#ff4d00',
    core: '#ffe2a0',
    coreOpacity: 0.13,
  },
  light: {
    line: '#c2410c',
    glow: '#ea580c',
    core: '#7c2d12',
    coreOpacity: 0.1,
  },
};

// the visitor's picks that outlast the page: how an open route is coloured,
// and the heat look
const METRIC_KEY = 'route-metric';
const HEAT_KEY = 'map-heat';
const readPref = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writePref = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private mode: the pick lasts the visit
  }
};
const readMetricPref = (): RouteMetric | 'none' => {
  const saved = readPref(METRIC_KEY);
  return saved === 'none' ||
    saved === 'speed' ||
    saved === 'heartrate' ||
    saved === 'grade'
    ? saved
    : 'speed';
};

// metres of rise and fall around a route under which the 3D map draws the
// ground flat
const FLAT_RELIEF = 40;

// The route, whole: north up, as a rotated frame zooms out to fit its own
// corners. Tilted onto the terrain, a steeper tilt hides valley floors
// behind the near ridge; flat, as the route was first shown (at the end of
// a flight along it).
const frameRoute = (map: MapboxMap, route: Coordinate[], tilted: boolean) => {
  const lngs = route.map(([lng]) => lng);
  const lats = route.map(([, lat]) => lat);
  const container = map.getContainer();
  map.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    {
      pitch: tilted ? 45 : 0,
      bearing: 0,
      // clear of the caption and the route-colour panel under it, and the
      // controls; the map's own padding keeps the list clear
      padding: tilted
        ? { top: 140, bottom: 60, left: 50, right: 70 }
        : fitPadding(
            {
              width: container.clientWidth - (map.getPadding().left ?? 0),
              height: container.clientHeight,
            },
            true
          ),
      maxZoom: ROUTE_MAX_ZOOM,
      duration: 1200,
    }
  );
};

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// the opacity a layer takes, faded in or out by mapbox itself
const FADE = { duration: 600, delay: 0 };

// The visited countries, provinces and cities are lit on the globe and on
// down to China filling the screen, where a city is big enough to see. The
// countries and provinces are lit in full up to zoom 5 and gone by 6.5,
// before they tint the whole map. The cities fade from zoom 6 to 8, as the
// routes themselves show (the lights are gone by 7). Lit only on the globe, up to zoom
// 3 and gone by 4, a city was a few pixels and China on the flat map unlit.
const FILLS_UNTIL = { regions: 6.5, cities: 8 };
// Nothing lit over satellite imagery: the areas run out to sea (a coastal
// city's waters, a country's territorial sea), which the basemap's water
// hides on the plain map and the imagery doesn't.
const NOTHING_LIT: ChinaLit = {
  countries: [],
  states: [],
  china: false,
  provinces: [],
  cities: [],
  pieces: [],
};
// the dark theme's page background (--color-bg in src/styles/index.css),
// round the routes on dark ground: the dark map, and imagery in both themes
const DARK_PAGE = '#0a0c10';
const byZoom = (...stops: number[]): Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops,
];

// how long a year's routes take to grow onto the map, and how long one
// route waits at most: a filter with a handful of routes (a city's) shows
// them all within a moment, not one every second
const GROW_MS = 3000;
const GROW_ROUTE_MS = 120;

// A route's width by zoom, or none while it waits its turn as a year's
// routes grow (its feature state `hidden`, see `grow`). Not its colour:
// below an opacity of 1, mapbox-gl 2 draws a layer's lines through the
// stencil, each pixel once, so a route in no colour still takes its pixels
// from the routes drawn after it, and they break up where they share a
// street. A route of no width has no pixels. Nor its opacity, which
// changes with the basemap: a paint value that reads the feature state
// has the routes laid out again whenever it changes.
const whenShown = ([op, curve, input, ...stops]: Expression): Expression => [
  op,
  curve,
  input,
  ...stops.map((value, k) =>
    k % 2
      ? ['case', ['boolean', ['feature-state', 'hidden'], false], 0, value]
      : value
  ),
];

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

// the routes as drawn: broken where the recording broke off, not joined by a
// straight line (piecesOf)
const drawnRoutes = (geoData: FeatureCollection<RegionGeometry>) => ({
  ...geoData,
  features: geoData.features.map((feature) => {
    const gaps = feature.properties?.gaps as number[] | undefined;
    return gaps?.length
      ? {
          ...feature,
          geometry: {
            type: 'MultiLineString' as const,
            coordinates: piecesOf(
              feature.geometry.coordinates as Coordinate[],
              gaps
            ),
          },
        }
      : feature;
  }),
});

// The card beside the mouse over routes: the activity's name, when and
// what; or how many routes are under it. A click opens or lists them.
const RouteTip = React.forwardRef<
  HTMLDivElement,
  { ids: number[]; byId: ReadonlyMap<number, Activity> }
>(({ ids, byId }, ref) => {
  const one = ids.length === 1 ? byId.get(ids[0]) : undefined;
  return (
    <div ref={ref} className={styles.tooltip} role="tooltip">
      {one ? (
        <>
          <div className={styles.tooltipTitle}>{titleForActivity(one)}</div>
          <div className={styles.tooltipMeta}>
            {formatWhen(one, true)} · {labelForType(one.type)}
            {one.distance > 0 &&
              ` · ${formatDistance(one.distance)} ${DIST_UNIT}`}
          </div>
        </>
      ) : (
        <>
          <div className={styles.tooltipTitle}>
            {t(`${ids.length} 条轨迹`, `${ids.length} routes`)}
          </div>
          <div className={styles.tooltipMeta}>
            {t('点击查看', 'Click to list them')}
          </div>
        </>
      )}
    </div>
  );
});
RouteTip.displayName = 'RouteTip';
// a line-gradient for a hidden layer: the property takes no plain colour
const PLAIN_GRADIENT: Expression = [
  'interpolate',
  ['linear'],
  ['line-progress'],
  0,
  '#ffffff',
  1,
  '#ffffff',
];

/**
 * Toggle visibility of map layers based on lights setting
 * @param map - The Mapbox map instance
 * @param lights - Whether lights are on or off
 */
function switchLayerVisibility(map: MapboxMap, lights: boolean) {
  const styleJson = map.getStyle();
  styleJson.layers.forEach((it: { id: string }) => {
    if (keepWhenLightsOff(it.id)) return;
    const shown = lights && !NEVER_SHOWN.includes(it.id);
    map.setLayoutProperty(it.id, 'visibility', shown ? 'visible' : 'none');
  });
}

// The point picked on the activity's charts, on its route. A circle layer,
// not a Marker: on the 3D map, a mapbox-gl 2 Marker moved while the camera
// stands still is placed at a stale terrain height and floats off the route,
// the further the higher the ground.
const ScrubPoint = ({
  route,
  color,
}: {
  route: Coordinate[];
  color: string;
}) => {
  const fraction = useScrub();
  const walker = useMemo(() => routeWalker(route), [route]);
  if (fraction === null || walker.length === 0) return null;
  return (
    <Source
      id="scrub"
      type="geojson"
      data={{
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: walker.at(fraction) },
      }}
    >
      <Layer
        id="scrub"
        type="circle"
        paint={{
          'circle-radius': 5,
          'circle-color': color,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        }}
      />
    </Source>
  );
};

interface IActivityMapProps {
  title: string;
  viewState: IViewState;
  setViewState: (_viewState: IViewState) => void;
  geoData: FeatureCollection<RegionGeometry>;
  // a new number each time a year's routes are to grow onto the map, in
  // date order; null draws them all at once
  grow?: number | null;
  // the routes are a filter's, not an activity opened: one alone is drawn
  // whole at once, as a filter's routes are, rather than traced from its
  // start (a click on the map still traces it)
  filtered?: boolean;
  // the selected activity, when it has a route the 3D map can show
  terrainActivity?: Activity | null;
  // what the watch recorded on the selected activity, if it is loaded
  streams?: Streams | null;
  // tilt the map onto the terrain
  terrain?: boolean;
  onToggleTerrain?: () => void;
  // back from one activity or day to the whole selection
  onClear?: () => void;
  // a click on the routes shown: the activities whose routes are under it
  onPickRoutes?: (_activityIds: number[]) => void;
}

// how far from the pointer a route still counts as under it, in pixels:
// the routes are 1 to 2.5 px wide, and a finger is less exact than a mouse
const pickSlop = () => (isTouchDevice() ? 10 : 4);

const ActivityMap = ({
  title,
  viewState,
  setViewState,
  geoData,
  grow = null,
  filtered = false,
  terrainActivity,
  streams = null,
  terrain = false,
  onToggleTerrain,
  onClear,
  onPickRoutes,
}: IActivityMapProps) => {
  const { activities, countries, provinces } = useActivities();
  // set once the base style has loaded; doubles as a "map ready" flag
  const mapRef = useRef<MapRef | null>(null);
  // the base style has loaded, so layers can be put under its roads and
  // labels; goes up by one at every later style load (a theme switch)
  const [styleLoads, setStyleLoads] = useState(0);
  const [lights, setLights] = useState(PRIVACY_MODE ? false : LIGHTS_ON);
  // latest value for map event handlers registered once at mount
  const lightsRef = useRef(lights);
  lightsRef.current = lights;
  // all routes in one warm colour that brightens where they overlap
  const [heat, setHeat] = useState(() => readPref(HEAT_KEY) === 'on');
  const toggleHeat = useCallback(
    () =>
      setHeat((on) => {
        writePref(HEAT_KEY, on ? 'off' : 'on');
        return !on;
      }),
    []
  );
  // what an open route is coloured by
  const [metricPref, setMetricPref] = useState(readMetricPref);
  const pickMetric = useCallback((metric: RouteMetric | 'none') => {
    writePref(METRIC_KEY, metric);
    setMetricPref(metric);
  }, []);
  // (Map here is react-map-gl's map)
  const activityById = useMemo(
    () =>
      new globalThis.Map<number, Activity>(
        activities.map((a) => [a.activity_id, a])
      ),
    [activities]
  );
  const [mapError, setMapError] = useState<string | null>(null);

  // the base map's style for the theme, recoloured in place at a switch
  // (mapShell.ts, shared with the travel map)
  const {
    shownTheme,
    isDark: isDarkMap,
    darkRef,
    satellite,
    satelliteRef,
    imageryShown,
    mapStyle,
    toggleSatellite,
    imageryFailed,
  } = useBasemapStyle(mapRef, true);
  // The imagery on the map: not with the basemap hidden (the map's lights
  // off), when what is drawn over it is as on the page's background.
  // Imagery is dark in both themes; what is drawn over it changes once it
  // shows, not while it comes.
  const imageryOn = imageryShown && lights;
  const darkGround = isDarkMap || imageryOn;
  // Listen for theme changes to update the single activity's colour
  const themeChangeCounter = useThemeChangeCounter();

  // the theme-aware colour of a single activity, which updates when the
  // theme changes; the visited provinces and countries are lit in the same
  // accent
  const singleActivityColor = useMemo(
    () => getRuntimeSingleColor(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [themeChangeCounter]
  );
  // the page's own background and surface, for the route casing and the 3D
  // horizon, and its accent, for the point picked on a chart: read from the
  // tokens in src/styles/index.css
  const pageColors = useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    return {
      bg: css.getPropertyValue('--color-bg').trim(),
      surface: css.getPropertyValue('--color-surface').trim(),
      accent: css.getPropertyValue('--color-accent').trim(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeChangeCounter, isDarkMap]);

  // A style loaded anew: react-map-gl sets it (setting it here as well
  // built it twice, and these settings went with the first). Styles that
  // differ in their sprite are built from scratch, which fires style.load
  // once their layers are in; a style the map can apply as a diff fires
  // only styledata. The settings go on at both.
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    const setUp = () => {
      try {
        switchLayerVisibility(map, lightsRef.current);
        localizeLabels(map);
        tuneBasemap(map, darkRef.current, satelliteRef.current);
        const { terrainSpec, fog } = terrainRef.current;
        applyTerrain(map, terrainSpec, fog);
        setStyleLoads((n) => n + 1);
      } catch (error) {
        console.warn('Error applying map style changes:', error);
      }
    };
    map.once('styledata', setUp);
    map.on('style.load', setUp);
    return () => {
      map.off('styledata', setUp);
      map.off('style.load', setUp);
    };
  }, [mapStyle, darkRef, satelliteRef]);

  // full screen (mapShell.ts, shared with the travel map)
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { isFullscreen, isNativeFullscreen, toggleFullscreen } =
    useMapFullscreen(rootRef, mapRef);

  // animation state (single activity only)
  const [animatedPoints, setAnimatedPoints] = useState<Coordinate[]>([]);
  // the route (by its key, below) that has been drawn: its head fades out,
  // and its colours by speed (or the like) fade in. Keyed by the route, so
  // a new route is not drawn finished for a frame before its animation.
  const [doneKey, setDoneKey] = useState<string | null>(null);
  const routeAnimatorRef = useRef<RouteAnimator | null>(null);
  const lastRouteKeyRef = useRef<string | null>(null);

  // The visited countries, lit on the globe, and in China (from the
  // boundary tiles) the provinces and the cities the routes pass through
  // (virtual:activity-regions), and in the US the states they pass through.
  const chinaLit = useMemo<ChinaLit>(
    () => ({
      countries,
      states: activityRegions.states,
      china: countries.includes('中国'),
      provinces: provinces.flatMap(
        (name) => activityRegions.provinces[name] ?? []
      ),
      cities: activityRegions.cities,
      pieces: activityRegions.pieces,
    }),
    [countries, provinces]
  );

  // Apply layer visibility when lights setting changes
  useEffect(() => {
    if (mapRef.current) {
      const map = mapRef.current.getMap();
      // Add a small delay to ensure map is ready
      setTimeout(() => {
        try {
          switchLayerVisibility(map, lights);
        } catch (error) {
          console.warn('Error switching layer visibility:', error);
        }
      }, 50);
    }
  }, [lights]);

  // runs when the map mounts (and with null on unmount); it must not depend on
  // state, or React would re-run it and stack up controls and listeners
  // out of sight until this map has drawn, and on a page switch the old
  // page on screen till then (holdPageFade.ts)
  const holdFadeFor = useHoldPageFade(rootRef);
  const mapRefCallback = useCallback(
    (ref: MapRef | null) => {
      if (ref === null) {
        return;
      }
      const map = ref.getMap();
      // errors before the style is ready mean the basemap itself failed;
      // after that they are individual tiles, so only warn once they pile up
      let tileErrorCount = 0;
      const MAX_TILE_ERRORS = 10;
      map.on('error', (e: { error?: Error }) => {
        if (mapRef.current) {
          tileErrorCount++;
          if (tileErrorCount === MAX_TILE_ERRORS) {
            console.error(
              `❌ ${MAX_TILE_ERRORS}+ tile loading errors detected`
            );
            console.info(
              '💡 Try switching to a different provider in src/utils/const.ts'
            );
          }
          return;
        }
        console.error('❌ Map style failed to load:', e.error ?? e);
        setMapError(
          t(
            '地图加载失败，请检查网络连接。',
            'Map tiles failed to load. Please check your internet connection.'
          )
        );
        if (MAP_TILE_VENDOR === 'mapcn') {
          console.warn('⚠️ Carto Basemaps (MapCN) failed to load.');
          console.info('💡 Possible solutions:');
          console.info('   1. Check your internet connection');
          console.info(
            '   2. If in China, Carto may be blocked.  Try fallback:'
          );
          console.info('      - Change MAP_TILE_VENDOR to "mapcn_openfreemap"');
          console.info(
            '      - Or use MAP_TILE_VENDOR = "maptiler" with free token'
          );
        }
      });

      // all style resources have been downloaded
      // and the first visually complete rendering of the base style has occurred.
      // it's odd. when use style other than mapbox, the style.load event is not triggered.
      // so I use data event instead of style.load event and make sure we handle it only once.
      const handleStyleData = (event: { dataType?: string }) => {
        if (event.dataType !== 'style') {
          return;
        }
        map.off('data', handleStyleData);
        if (!ROAD_LABEL_DISPLAY) {
          const layers = map.getStyle().layers;
          const labelLayerNames = layers
            .filter(
              (layer) =>
                layer.type === 'symbol' && layer.layout?.['text-field'] != null
            )
            .map((layer) => layer.id);
          labelLayerNames.forEach((layerId: string) => {
            map.removeLayer(layerId);
          });
        }
        mapRef.current = ref;
        switchLayerVisibility(map, lightsRef.current);
        localizeLabels(map);
        tuneBasemap(map, darkRef.current, satelliteRef.current);
        setStyleLoads((n) => n + 1);
        // both themes' style files, for a theme switch
        [MAP_TILE_STYLE_LIGHT, MAP_TILE_STYLE_DARK].forEach((theme) => {
          fetchStyle(styleFor(theme)).catch(() => {});
        });
      };
      map.on('data', handleStyleData);
      holdFadeFor(map);
      // and once it has drawn all it shows, the travel map's opening tiles
      // are fetched ahead of time (loadPages.ts)
      map.once('idle', () => prefetchTravelTiles(map));
    },
    [darkRef, satelliteRef, holdFadeFor]
  );

  const isBigMap = (viewState.zoom ?? 0) <= 3;
  const drawnGeoData = useMemo(() => drawnRoutes(geoData), [geoData]);
  // the lights of the routes shown, and every year's others, dim
  const { shownLights, otherLights } = useMemo(() => {
    const shown = routeLights(
      geoData.features.flatMap((f) =>
        f.geometry.type === 'LineString' ? [f.geometry.coordinates] : []
      )
    );
    const lit = new Set(shown.map((light) => light[3]));
    return {
      shownLights: lightsData(shown),
      otherLights: lightsData(footprint.filter((light) => !lit.has(light[3]))),
    };
  }, [geoData]);

  // Memoize expensive calculations
  const { isSingleActivity, startLon, startLat, endLon, endLat } =
    useMemo(() => {
      const isSingle =
        geoData.features.length === 1 &&
        geoData.features[0].geometry.coordinates.length;

      let startLon = 0;
      let startLat = 0;
      let endLon = 0;
      let endLat = 0;

      if (isSingle) {
        const points = geoData.features[0].geometry.coordinates as Coordinate[];
        [startLon, startLat] = points[0];
        [endLon, endLat] = points[points.length - 1];
      }

      return { isSingleActivity: isSingle, startLon, startLat, endLon, endLat };
    }, [geoData]);

  // routes only: the source also carries the country/province polygons,
  // which would otherwise get a black (colourless) outline, glaring on the
  // light map
  const routeFilter = useMemo(
    () => ['==', ['geometry-type'], 'LineString'],
    []
  );

  // A year's routes grow onto the map in date order, oldest first. They
  // are on the map from the start, hidden by their feature state, and come
  // into sight one by one: only the state changes, so the routes aren't
  // laid out again. A route's `i`, its place in geoData (newest first), is
  // its feature id. The time goes to the routes in view: a year begun in
  // another city doesn't leave the map empty for its first months, and a
  // route out of view comes on with the next one in view.
  const growDataRef = useRef(geoData);
  growDataRef.current = geoData;
  // the routes grow once the map has loaded
  const mapReady = styleLoads > 0;
  // goes up when the routes' source wasn't on the map yet, to look again
  const [sourceLooks, setSourceLooks] = useState(0);
  useEffect(() => {
    const map = mapRef.current?.getMap();
    const { features } = growDataRef.current;
    const count = features.length;
    if (grow === null || !mapReady || count < 2) return;
    if (!map) return;
    if (!map.getSource('data')) {
      // as the page loads, the map can be ready a moment before its sources
      const lookAgain = () => setSourceLooks((n) => n + 1);
      map.once('sourcedata', lookAgain);
      return () => {
        map.off('sourcedata', lookAgain);
      };
    }
    if (reducedMotion()) return;
    const source = 'data';
    const show = (i: number, hidden: boolean) => {
      try {
        map.setFeatureState({ source, id: i }, { hidden });
      } catch {
        // the style is being replaced (a theme switch): all show
      }
    };
    for (let i = 0; i < count; i++) show(i, true);
    // oldest first
    const order = features.map((_, k) => count - 1 - k);
    // places in `order` of the routes in view, found at the first frame,
    // once the camera has the year's view
    let inView: number[] = [];
    let shown = 0;
    let frame = 0;
    let start = 0;
    const step = (now: number) => {
      if (!start) {
        start = now;
        const view = map.getBounds();
        inView = order.flatMap((i, k) => {
          const { geometry } = features[i];
          if (geometry.type !== 'LineString') return [];
          let [w, s, e, n] = [180, 90, -180, -90];
          geometry.coordinates.forEach(([lng, lat]) => {
            w = Math.min(w, lng);
            e = Math.max(e, lng);
            s = Math.min(s, lat);
            n = Math.max(n, lat);
          });
          const meets =
            w <= view.getEast() &&
            e >= view.getWest() &&
            s <= view.getNorth() &&
            n >= view.getSouth();
          return meets ? [k] : [];
        });
      }
      const total = inView.length;
      const duration = Math.min(GROW_MS, total * GROW_ROUTE_MS);
      const done = Math.min(
        total,
        Math.ceil(((now - start) / Math.max(1, duration)) * total)
      );
      // up to the latest route in view that is due, and all at the end
      const due = done >= total ? count : done > 0 ? inView[done - 1] + 1 : 0;
      for (; shown < due; shown++) show(order[shown], false);
      if (shown < count) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      try {
        map.removeFeatureState({ source });
      } catch {
        // gone with the style
      }
    };
  }, [grow, mapReady, sourceLooks]);

  const dash = useMemo(() => {
    return USE_DASH_LINE && !isSingleActivity && !isBigMap ? [2, 2] : [2, 0];
  }, [isSingleActivity, isBigMap]);

  // 3D: the route's elevation profile, for its highest point and how tall
  // the hills are drawn: as the watch recorded it or, without that, read
  // from the terrain tiles. Keyed by the route itself: a theme
  // switch hands over new geoData for the same route. The watch's streams
  // may arrive after the terrain was asked for; they replace it.
  const route = isSingleActivity
    ? (geoData.features[0].geometry.coordinates as Coordinate[])
    : null;
  const routeRef = useRef(route);
  routeRef.current = route;
  const routeKey = route
    ? `${route.length}-${route[0]}-${route[route.length - 1]}`
    : '';
  const routeDone = !!routeKey && doneKey === routeKey;

  // The open route coloured by what the watch recorded: the pick
  // remembered, or else the first the recording has. A route opened from a
  // day or a spot has no terrainActivity and stays one colour.
  const metrics = useMemo(
    () =>
      routeKey && streams && terrainActivity
        ? routeMetrics(terrainActivity.type, streams)
        : [],
    [routeKey, streams, terrainActivity]
  );
  const metric: RouteMetric | null =
    metricPref === 'none'
      ? null
      : metrics.includes(metricPref)
        ? metricPref
        : (metrics[0] ?? null);
  // the open route's recording gaps, as shares of its length: the lines
  // drawn over the whole of it are see-through there
  const openGaps = isSingleActivity
    ? (geoData.features[0].properties?.gaps as number[] | undefined)
    : undefined;
  const gapsKey = openGaps?.join(',') ?? '';
  const gapRanges = useMemo(
    () => (routeRef.current ? gapProgress(routeRef.current, openGaps) : []),
    // the route and its gaps, by their keys
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routeKey, gapsKey]
  );
  const gradient = useMemo(() => {
    if (!metric || !streams) return null;
    const values = metricValues(metric, streams);
    const range = metricRange(metric, values, streams.moving);
    const ramp = metricRamp(metric, darkGround);
    const stops = gradientStops(streams, values, range, ramp);
    if (!stops) return null;
    const expression: Expression = [
      'interpolate',
      ['linear'],
      ['line-progress'],
      ...hideGaps(stops, gapRanges),
    ];
    return { range, ramp, expression };
  }, [metric, streams, darkGround, gapRanges]);
  // on the dark page's background, on imagery as well
  const casingColor = darkGround ? DARK_PAGE : '#ffffff';
  const casingGradient = useMemo<Expression>(
    () => [
      'interpolate',
      ['linear'],
      ['line-progress'],
      ...hideGaps([0, casingColor, 1, casingColor], gapRanges),
    ],
    [casingColor, gapRanges]
  );
  const showGradient = !!gradient && !!routeKey;
  // the open route as a line whose length mapbox measures, for the gradient
  const routeLine = useMemo(
    () =>
      routeRef.current && routeKey
        ? {
            type: 'Feature' as const,
            properties: {},
            geometry: {
              type: 'LineString' as const,
              coordinates: routeRef.current,
            },
          }
        : null,
    [routeKey]
  );

  // undefined while it is read, null when there is none to be had: no
  // terrain tiles for the route (open sea), or they didn't load
  const [profile, setProfile] = useState<RouteProfile | null | undefined>(
    undefined
  );
  useEffect(() => {
    setProfile(undefined);
    if (!terrain || !routeRef.current) return;
    const recorded = streams && streamsProfile(routeRef.current, streams);
    if (recorded) {
      setProfile(recorded);
      return;
    }
    let current = true;
    routeProfile(routeRef.current).then(
      (p) => {
        if (current) setProfile(p);
      },
      () => {
        if (current) setProfile(null);
      }
    );
    return () => {
      current = false;
    };
  }, [terrain, routeKey, streams]);

  // how much the ground rises and falls around the route (areaRelief):
  // undefined while it is read, null when it can't be
  const [relief, setRelief] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    setRelief(undefined);
    if (!terrain || !routeRef.current) return;
    let current = true;
    areaRelief(routeRef.current).then(
      (r) => {
        if (current) setRelief(r);
      },
      () => {
        if (current) setRelief(null);
      }
    );
    return () => {
      current = false;
    };
  }, [terrain, routeKey]);

  // Flat ground, rising and falling less than FLAT_RELIEF around the route
  // (a city on a plain), is drawn flat, unshaded: its few metres of rise and
  // fall, raised, swell and sink under the streets and the buildings, which
  // stand flat on the imagery. Until the ground is read, the route's own
  // profile tells.
  const flat =
    typeof relief === 'number'
      ? relief < FLAT_RELIEF
      : !!profile && profile.max - profile.min < FLAT_RELIEF;
  // The 3D map draws the ground true to scale: raised, the terrain's
  // smoothed heights made hills look made up. Low hills (under 300 m from
  // bottom to top and under 600 m high, most rides here) are shaded
  // more strongly, so they still read.
  const lowHills =
    !!profile && profile.max - profile.min < 300 && profile.max < 600;
  // flat ground has no terrain at all: of none raised, the map would
  // still fetch and drape its tiles
  const terrainSpec = useMemo(
    () =>
      terrain && !flat ? { source: 'terrain-dem', exaggeration: 1 } : null,
    [terrain, flat]
  );
  // the horizon of the tilted map fades into the page
  const horizon = useMemo<Fog>(
    () => ({
      color: pageColors.bg,
      'high-color': pageColors.surface,
      'horizon-blend': 0.1,
    }),
    [pageColors]
  );
  // the sky around the globe: space in the page's own background, so the
  // map has no edge against the page, with stars and a thin blue rim of
  // air on the dark map and a pale haze on the light one
  const sky = useMemo<Fog>(
    () =>
      isDarkMap
        ? {
            color: 'rgb(36, 52, 78)',
            'high-color': 'rgb(20, 38, 80)',
            'horizon-blend': 0.035,
            'space-color': pageColors.bg,
            'star-intensity': 0.55,
            range: [0.8, 8],
          }
        : {
            color: '#ffffff',
            'high-color': '#cfd8e6',
            'horizon-blend': 0.04,
            'space-color': pageColors.bg,
            'star-intensity': 0,
            range: [0.8, 8],
          },
    [isDarkMap, pageColors]
  );
  const skyInSight = (viewState.zoom ?? 0) < SKY_BELOW_ZOOM;
  const fog = terrain ? horizon : skyInSight ? sky : null;
  const terrainRef = useRef({ terrainSpec, fog });
  terrainRef.current = { terrainSpec, fog };
  // before the camera effect below, so the tilt starts on the terrain
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (map && mapReady) applyTerrain(map, terrainSpec, fog);
  }, [terrainSpec, fog, mapReady]);

  // tilt onto the terrain, framing the route (again when another activity is
  // picked in 3D), or back to a flat map
  const tiltedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current?.getMap();
    const route = routeRef.current;
    if (!map) return;
    // on a phone the page makes the map taller in 3D; mapbox-gl only
    // follows the window's size, so it measures the new one here
    map.resize();
    if (terrain && route) {
      tiltedRef.current = true;
      frameRoute(map, route, true);
    } else if (!terrain && tiltedRef.current) {
      tiltedRef.current = false;
      map.easeTo({ pitch: 0, bearing: 0, duration: 800 });
    }
  }, [terrain, routeKey]);

  // a flight along the route on the flat map, played from the open
  // activity's chart in the list (not a filter's one route, which has
  // none); back to the whole route at its end
  const flight = useRouteFlight({
    mapRef,
    route,
    routeKey,
    active: !terrain && !!terrainActivity,
    viewState,
    setViewState,
    onEnd: () => {
      const map = mapRef.current?.getMap();
      if (map && routeRef.current) frameRoute(map, routeRef.current, false);
    },
  });

  // In full screen, Space plays the flight or pauses it, unless a field or
  // a button that Space works itself has the keyboard; the arrow keys go on
  // moving the map. So the map takes the keyboard there, from the
  // full-screen button, and again after a click or a drag on the flight's
  // bar (a keyboard on the bar keeps it).
  const filling = isFullscreen || isNativeFullscreen;
  const flightRef = useRef(flight);
  flightRef.current = flight;
  const keysToMap = useCallback(() => {
    mapRef.current?.getMap().getCanvas().focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!filling) return;
    keysToMap();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat || e.metaKey || e.ctrlKey || e.altKey)
        return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'input:not([type="range"]), textarea, select, button, a[href], [contenteditable="true"]'
        )
      )
        return;
      if (!flightRef.current) return;
      e.preventDefault();
      flightRef.current.toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filling, keysToMap]);

  const onMove = useCallback(
    ({ viewState }: { viewState: IViewState }) => {
      setViewState(viewState);
    },
    [setViewState]
  );

  // the map fills its container, which the page sizes
  const style: React.CSSProperties = useMemo(
    () => ({ width: '100%', height: '100%' }),
    []
  );

  // filling the page or back: the page measures the room the panel leaves
  // anew (none in full screen), as at a resize
  const filledRef = useRef(isFullscreen);
  useEffect(() => {
    if (filledRef.current !== isFullscreen) {
      filledRef.current = isFullscreen;
      window.dispatchEvent(new Event('resize'));
    }
    if (mapRef.current) {
      setTimeout(() => mapRef.current?.getMap().resize(), 50);
    }
  }, [isFullscreen]);

  // start route animation using RouteAnimator; `whole` draws the route at
  // once instead
  const startRouteAnimation = useCallback(
    (whole = false) => {
      if (!isSingleActivity) return;
      const points = geoData.features[0].geometry.coordinates as Coordinate[];
      if (!points || points.length < 2) return;

      // Stop any existing animation
      if (routeAnimatorRef.current) {
        routeAnimatorRef.current.stop();
      }

      const key = `${points.length}-${points[0]}-${points[points.length - 1]}`;
      // with reduced motion, the whole route at once
      if (whole || reducedMotion()) {
        routeAnimatorRef.current = null;
        setAnimatedPoints(points);
        setDoneKey(key);
        return;
      }
      setDoneKey(null);

      // Create new animator
      routeAnimatorRef.current = new RouteAnimator(
        points,
        setAnimatedPoints,
        () => {
          routeAnimatorRef.current = null;
          setDoneKey(key);
        }
      );

      // Start animation
      routeAnimatorRef.current.start();
    },
    [geoData, isSingleActivity]
  );

  // autoplay once when the single activity changes; geoData also changes
  // identity when the theme recolours the same route, which must not stop or
  // replay it
  useEffect(() => {
    if (!isSingleActivity) {
      routeAnimatorRef.current?.stop();
      // picking the same activity again replays it
      lastRouteKeyRef.current = null;
      return;
    }
    const pts = geoData.features[0].geometry.coordinates as Coordinate[];
    // a filter's one route opened as an activity is traced then
    const key = `${filtered ? 'filter' : 'open'}-${pts.length}-${pts[0]?.join(',')}-${pts[pts.length - 1]?.join(',')}`;
    if (key && key !== lastRouteKeyRef.current) {
      lastRouteKeyRef.current = key;
      startRouteAnimation(filtered);
    }
  }, [geoData, isSingleActivity, startRouteAnimation, filtered]);

  // cleanup on unmount
  useEffect(() => () => routeAnimatorRef.current?.stop(), []);

  const toggleLights = useCallback(() => setLights((on) => !on), []);
  // a flight stops for the map's zoom buttons, as for a hand on the map
  const zoomBy = useCallback(
    (by: 1 | -1) => {
      if (flight?.flying) flight.toggle();
      const map = mapRef.current?.getMap();
      if (by > 0) map?.zoomIn({ duration: 250 });
      else map?.zoomOut({ duration: 250 });
    },
    [flight]
  );

  // the activities whose routes are drawn under a point on the map
  const routesAt = useCallback((point: { x: number; y: number }) => {
    const map = mapRef.current?.getMap();
    if (!map?.getLayer('routes')) return [];
    const slop = pickSlop();
    const features = map.queryRenderedFeatures(
      [
        [point.x - slop, point.y - slop],
        [point.x + slop, point.y + slop],
      ],
      { layers: ['routes'] }
    );
    // a route comes back once for each tile it crosses; one still hidden
    // as the routes grow isn't there yet
    const ids = new Set<number>();
    features.forEach((f) => {
      if (f.state?.hidden) return;
      const id = f.properties?.activity_id;
      if (typeof id === 'number') ids.add(id);
    });
    return [...ids];
  }, []);

  // one activity shown: a click replays its route; several: a click on
  // them picks the ones under it
  const handleMapClick = useCallback(
    (e: MapLayerMouseEvent) => {
      if (isSingleActivity) {
        startRouteAnimation(false);
        return;
      }
      if (!onPickRoutes) return;
      const ids = routesAt(e.point);
      if (ids.length) onPickRoutes(ids);
    },
    [isSingleActivity, startRouteAnimation, onPickRoutes, routesAt]
  );

  // A mouse over routes that a click would pick shows a pointer and names
  // them in a card beside it. The card follows the mouse by its style alone: the map doesn't render
  // again at every move.
  const [overRoute, setOverRoute] = useState(false);
  const [tipIds, setTipIds] = useState<number[] | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const tipAt = useRef({ x: 0, y: 0, width: 0, height: 0 });
  const placeTip = useCallback(() => {
    const el = tipRef.current;
    if (!el) return;
    const { x, y, width, height } = tipAt.current;
    // beside the pointer, on the side with room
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
  const clearTip = useCallback(() => {
    setOverRoute(false);
    setTipIds(null);
  }, []);
  const handleMouseMove = useCallback(
    (e: MapLayerMouseEvent) => {
      const ids = !isSingleActivity && onPickRoutes ? routesAt(e.point) : [];
      if (!ids.length) {
        clearTip();
        return;
      }
      const box = e.target.getContainer();
      tipAt.current = {
        x: e.point.x,
        y: e.point.y,
        width: box.clientWidth,
        height: box.clientHeight,
      };
      placeTip();
      setOverRoute(true);
      setTipIds((old) =>
        old && old.length === ids.length && old.every((id, i) => id === ids[i])
          ? old
          : ids
      );
    },
    [isSingleActivity, onPickRoutes, routesAt, placeTip, clearTip]
  );
  // other routes, or one opened: the card goes
  useEffect(clearTip, [geoData, clearTip]);
  useEffect(() => clearTip, [clearTip]);

  // all routes in one warm colour, when several are shown
  const heatOn = heat && !isSingleActivity;
  // the open route as it is drawn: the same object until it grows, not one
  // whose thousands of points react-map-gl compares at every frame the
  // camera moves (a flight)
  const animatedData = useMemo<FeatureCollection>(
    () =>
      isSingleActivity && animatedPoints.length > 0
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'MultiLineString',
                  coordinates: piecesOf(animatedPoints, openGaps),
                },
              },
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'Point',
                  coordinates: animatedPoints[animatedPoints.length - 1],
                },
              },
            ],
          }
        : EMPTY,
    [isSingleActivity, animatedPoints, openGaps]
  );
  const heatColors = HEAT[darkGround ? 'dark' : 'light'];
  const lightColors = LIGHTS[darkGround ? 'dark' : 'light'];

  // the lit countries and provinces go under the basemap's water, so its
  // coasts and lakes are theirs
  const underWater = useMemo(
    () =>
      styleLoads > 0 && mapRef.current?.getMap().getLayer('waterway')
        ? 'waterway'
        : undefined,
    [styleLoads]
  );

  return (
    <div
      ref={rootRef}
      className={`${
        isFullscreen ? styles.mobileFullscreen : styles.mapRoot
      } ${isTouchDevice() ? styles.touch : ''} ${
        imageryOn ? styles.onImagery : ''
      }`}
      // filling the page, the map has no panel beside it
      style={
        isFullscreen ? ({ '--map-left': '0px' } as CSSProperties) : undefined
      }
      data-fills-page={isFullscreen || undefined}
    >
      <Map
        {...viewState}
        onMove={onMove}
        onClick={handleMapClick}
        onMouseMove={isTouchDevice() ? undefined : handleMouseMove}
        onMouseOut={isTouchDevice() ? undefined : clearTip}
        cursor={overRoute && !isSingleActivity ? 'pointer' : undefined}
        style={style}
        mapStyle={mapStyle}
        ref={mapRefCallback}
        locale={IS_CHINESE ? MAP_LOCALE_ZH : undefined}
        // mapbox-gl requires a token even when the tiles come from another vendor
        mapboxAccessToken={MAPBOX_TOKEN}
        maxPitch={70}
        // zoomed out, the world is a globe
        projection={GLOBE}
        // Chinese place names are drawn from a system font on the page, not
        // downloaded glyph by glyph; these read better than the default
        localIdeographFontFamily={IDEOGRAPH_FONTS}
      >
        {mapError && (
          <div className={styles.mapErrorNotification}>
            <span>⚠️ {mapError}</span>
            <button onClick={() => window.location.reload()}>
              {t('重新加载', 'Reload Page')}
            </button>
          </div>
        )}
        {/* elevation for the 3D map; no tile is fetched until it is shown */}
        <Source id="terrain-dem" type="raster-dem" {...DEM_SOURCE} />
        {/* the terrain doesn't shade the basemap draped over it: a hillshade
            under the water and roads does */}
        <Source id="hillshade-dem" type="raster-dem" {...DEM_SOURCE} />
        <SatelliteImagery
          show={satellite}
          styleLoads={styleLoads}
          visible={lights}
          onFail={imageryFailed}
        />
        {/* Only on the 3D map: the flat map shows no relief, the route's
            grade colours say where it climbs; flat ground has none to
            show. After the style has loaded, so it can go under its water.
            Imagery has its own shade. */}
        {terrain && styleLoads > 0 && !imageryOn && !flat && (
          <Layer
            id="terrain-hillshade"
            type="hillshade"
            source="hillshade-dem"
            beforeId={
              mapRef.current?.getMap().getLayer('waterway')
                ? 'waterway'
                : undefined
            }
            paint={{
              'hillshade-exaggeration': lowHills ? 0.9 : 0.6,
              'hillshade-exaggeration-transition': FADE,
              'hillshade-shadow-color': isDarkMap ? '#000000' : '#85857a',
              'hillshade-highlight-color': isDarkMap ? '#4b5262' : '#ffffff',
              'hillshade-accent-color': isDarkMap ? '#000000' : '#9a9a90',
            }}
          />
        )}
        {/* the lights on the globe, under the routes: every year's, dim,
            under the lit ones of the routes shown */}
        <Source id="route-lights-others" type="geojson" data={otherLights}>
          <Layer
            id="route-lights-others"
            type="circle"
            paint={{
              'circle-radius': lightRadius(0.4),
              'circle-blur': 0.4,
              'circle-color': lightColors.other,
              'circle-opacity': lightOpacity(lightColors.otherOpacity),
              'circle-pitch-alignment': 'map',
            }}
          />
        </Source>
        <Source id="route-lights" type="geojson" data={shownLights}>
          <Layer
            id="route-lights-glow"
            type="circle"
            paint={{
              'circle-radius': lightRadius(LIGHT_GLOW),
              'circle-blur': 1,
              'circle-color': lightColors.glow,
              'circle-opacity': lightOpacity(lightColors.glowOpacity),
              'circle-opacity-transition': LIGHT_FADE,
              'circle-pitch-alignment': 'map',
            }}
          />
          <Layer
            id="route-lights-core"
            type="circle"
            paint={{
              'circle-radius': lightRadius(LIGHT_CORE),
              'circle-blur': 0.4,
              'circle-color': lightColors.core,
              'circle-opacity': lightOpacity(lightColors.coreOpacity),
              'circle-opacity-transition': LIGHT_FADE,
              'circle-pitch-alignment': 'map',
            }}
          />
        </Source>
        <Source id="data" type="geojson" data={drawnGeoData} promoteId="i">
          {/* the heat look's wide glow, under its routes */}
          <Layer
            id="routes-heat-glow"
            type="line"
            filter={routeFilter}
            paint={{
              'line-color': heatColors.glow,
              'line-width': whenShown(glowWidth(1.3)),
              'line-blur': glowBlur(1.2),
              'line-opacity': 0.05,
            }}
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
              visibility: heatOn ? 'visible' : 'none',
            }}
          />
          {/* A thin halo in the page background colour under every route, so
              the route colours separate from the basemap's road network
              (dark-matter's roads are a blue-grey that swallows Ride blue),
              and from each other where they crowd. Not in the heat look,
              whose routes build up where they overlap. */}
          <Layer
            id="routes-casing"
            type="line"
            paint={{
              'line-color': casingColor,
              'line-width': whenShown(routeWidth(1)),
              'line-opacity': lights && !heatOn ? 0.55 : 0,
            }}
            filter={routeFilter}
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
            }}
          />
          <Layer
            id="routes"
            type="line"
            filter={routeFilter}
            paint={{
              'line-color': heatOn ? heatColors.line : ['get', 'color'],
              'line-width': whenShown(heatOn ? routeWidth(0.3) : routeWidth()),
              'line-dasharray': dash,
              // the same on both maps: the light theme used to draw at 0.6
              // plus blur, which washed its darker colours out to grey. An
              // open route waits faintly while it is drawn.
              'line-opacity': isSingleActivity
                ? routeDone
                  ? 1
                  : 0.3
                : heatOn
                  ? darkGround
                    ? 0.17
                    : 0.2
                  : isBigMap || !lights
                    ? 1
                    : LINE_OPACITY,
            }}
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
            }}
          />
          {/* the heat look's pale core, which adds up to near white on the
              roads gone down most */}
          <Layer
            id="routes-heat-core"
            type="line"
            filter={routeFilter}
            paint={{
              'line-color': heatColors.core,
              'line-width': whenShown(routeWidth(-0.4)),
              'line-opacity': heatColors.coreOpacity,
            }}
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
              visibility: heatOn ? 'visible' : 'none',
            }}
          />
        </Source>
        {/* The sources below stay on the map, empty when they have nothing
            to show, so their layers keep their order: each new one goes on
            top. */}
        <ChinaBoundaries
          theme={shownTheme}
          styleLoads={styleLoads}
          under={underWater}
          lit={imageryOn ? NOTHING_LIT : chinaLit}
          color={singleActivityColor}
          // China's own fill faint, its provinces fainter than the
          // countries, as the cities are lit over them. The cities stand out from afar and soften as the camera comes down, so the
          // routes remain the foreground.
          opacity={{
            countries: byZoom(5, 0.25, FILLS_UNTIL.regions, 0),
            china: byZoom(5, 0.08, FILLS_UNTIL.regions, 0),
            provinces: byZoom(5, 0.12, FILLS_UNTIL.regions, 0),
            cities: byZoom(3, 0.45, 6, 0.35, FILLS_UNTIL.cities, 0),
          }}
          fillsUntil={FILLS_UNTIL}
          // A line round each lit city once the map has province lines,
          // from zoom 6 (the basemap's and ChinaBoundaries' own), in their
          // style, a little finer: further out there are none, and a line
          // round the cities alone stood out. In the accent they read as
          // routes, and in a darker grey they stood out more than the
          // province lines.
          cityEdges={{
            opacity: byZoom(6, 1, FILLS_UNTIL.cities, 0),
            from: 6,
            // the light map's province lines, a pale pink, don't show on a
            // lit city: a deeper shade of them
            color: isDarkMap ? undefined : '#c49a9e',
          }}
        />
        {/* the open route as it is drawn, its head a point that fades
            once it is */}
        <Source id="animated-route" type="geojson" data={animatedData}>
          <Layer
            id="animated-route"
            type="line"
            filter={['==', ['geometry-type'], 'LineString']}
            paint={{
              'line-color': singleActivityColor,
              'line-width': routeWidth(1),
              'line-opacity': 1,
            }}
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
            }}
          />
          <Layer
            id="animated-head"
            type="circle"
            filter={['==', ['geometry-type'], 'Point']}
            paint={{
              'circle-radius': 4.5,
              'circle-color': '#ffffff',
              'circle-stroke-color': singleActivityColor,
              'circle-stroke-width': 2.5,
              'circle-opacity': routeDone ? 0 : 1,
              'circle-stroke-opacity': routeDone ? 0 : 1,
              'circle-opacity-transition': FADE,
              'circle-stroke-opacity-transition': FADE,
              'circle-pitch-alignment': 'map',
            }}
          />
        </Source>
        {/* the open route coloured by speed, heart rate or grade, fading in
            once it is drawn */}
        <Source
          id="route-metric"
          type="geojson"
          lineMetrics
          data={routeLine ?? EMPTY}
        >
          <Layer
            id="route-metric-casing"
            type="line"
            paint={{
              'line-gradient': casingGradient,
              'line-width': routeWidth(3.2),
              'line-opacity': routeDone ? 0.85 : 0,
              'line-opacity-transition': FADE,
            }}
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
              visibility: showGradient ? 'visible' : 'none',
            }}
          />
          <Layer
            id="route-metric"
            type="line"
            paint={{
              'line-gradient': gradient?.expression ?? PLAIN_GRADIENT,
              'line-width': routeWidth(1.6),
              'line-opacity': routeDone ? 1 : 0,
              'line-opacity-transition': FADE,
            }}
            layout={{
              'line-join': 'round',
              'line-cap': 'round',
              visibility: showGradient ? 'visible' : 'none',
            }}
          />
        </Source>
        {terrain && profile && (
          <Marker
            longitude={profile.points[profile.summit][0]}
            latitude={profile.points[profile.summit][1]}
            anchor="bottom"
          >
            <div className={styles.summit} title={t('最高点', 'Highest point')}>
              <span>
                {Math.round(profile.max * M_TO_ELEV).toLocaleString('en-US')}{' '}
                {ELEV_UNIT}
              </span>
              <svg viewBox="0 0 12 10" aria-hidden="true">
                <polygon points="6,0.75 11.25,9.25 0.75,9.25" />
              </svg>
            </div>
          </Marker>
        )}
        {route && <ScrubPoint route={route} color={pageColors.accent} />}
        {isSingleActivity && (
          <RouteMarker
            startLat={startLat}
            startLon={startLon}
            endLat={endLat}
            endLon={endLon}
            drawn={routeDone}
          />
        )}
        {title && (
          <div className={`glass ${styles.activityTitle}`}>
            <span className={styles.activityTitleText} title={title}>
              {title}
            </span>
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                className={styles.activityTitleClear}
                aria-label={t('返回全部轨迹', 'Back to all routes')}
                title={t('返回全部轨迹', 'Back to all routes')}
              >
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
                </svg>
              </button>
            )}
          </div>
        )}
        {tipIds && (
          <RouteTip ref={tipRefCallback} ids={tipIds} byId={activityById} />
        )}
        {title && metrics.length > 0 && terrainActivity && (
          <RouteMetricControl
            type={terrainActivity.type}
            metrics={metrics}
            metric={showGradient ? metric : null}
            range={gradient?.range ?? null}
            ramp={gradient?.ramp ?? null}
            onChange={pickMetric}
          />
        )}
        <MapToolbar
          fullscreen={isFullscreen || isNativeFullscreen}
          onToggleFullscreen={toggleFullscreen}
          lights={lights}
          onToggleLights={PRIVACY_MODE ? undefined : toggleLights}
          satellite={satellite}
          // with the basemap shown
          onToggleSatellite={lights ? toggleSatellite : undefined}
          heat={heat}
          // in the 3D button's place, which shows with one route only
          onToggleHeat={isSingleActivity ? undefined : toggleHeat}
          terrain={terrain}
          onToggleTerrain={onToggleTerrain}
          // a touch screen pinches to zoom
          onZoom={isTouchDevice() ? undefined : zoomBy}
        />
      </Map>
      {/* full screen hides the list, and the chart that plays the flight */}
      {flight && terrainActivity && filling && (
        <div className={`glass ${styles.flightBar}`} onPointerUp={keysToMap}>
          <FlightButtons flight={flight} />
          <FlightProgress
            activity={terrainActivity}
            streams={streams}
            flight={flight}
          />
        </div>
      )}
    </div>
  );
};

export default ActivityMap;
