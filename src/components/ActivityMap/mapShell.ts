import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { MapRef } from 'react-map-gl';
import { useMapTheme } from '@/hooks/useTheme';
import { MAP_TILE_STYLE_DARK } from '@/utils/const';
import { isTouchDevice } from '@/utils/utils';
import {
  fetchStyle,
  readSatellite,
  recolorBasemap,
  revealImagery,
  styleFor,
  styleNameFor,
  tuneBasemap,
  writeSatellite,
} from './basemap';

// What the two maps, 地图 and 旅程, share around what each draws: the base
// map's style for the theme, and full screen. Each map still sets up a style
// as it needs it (labels, terrain, sky) and answers full screen in its own
// way (refitting, resizing).

/**
 * The base map's style for the theme, and on the map page the satellite
 * imagery if picked (`withSatellite`; basemap.ts). react-map-gl loads the
 * first style; a theme switch or the imagery recolours it in place
 * (recolorBasemap), so the map keeps its tiles and what is drawn on it;
 * only a style that can't be recoloured (another vendor's) is loaded anew,
 * which builds the map again from nothing. `mapTheme` is the style for the
 * theme and the pick; `shownTheme` and `imageryShown` are what the map
 * shows, which lag the pick while imagery just picked comes, for what is
 * drawn over the basemap to change with it. `darkRef` and `satelliteRef`
 * are for a style's setup, which runs outside a render; the imagery itself
 * is the map's to draw (SatelliteImagery.tsx), which tells
 * `imageryFailed` when none comes at all (its address refused, or no
 * network): the basemap is shown again, and the pick is off for the visit.
 */
export function useBasemapStyle(
  mapRef: RefObject<MapRef | null>,
  withSatellite = false
) {
  const isDark = useMapTheme() === MAP_TILE_STYLE_DARK;
  const [picked, setPicked] = useState(readSatellite);
  const [failed, setFailed] = useState(false);
  const satellite = withSatellite && picked && !failed;
  const mapTheme = styleNameFor(isDark, satellite);
  // the style set up is the dark one (satellite takes the light one)
  const darkRef = useRef(isDark);
  darkRef.current = mapTheme === MAP_TILE_STYLE_DARK;
  const satelliteRef = useRef(satellite);
  satelliteRef.current = satellite;
  const [mapStyle, setMapStyle] = useState(() => styleFor(mapTheme));
  // the style whose colours the map shows, and whether tuned for imagery;
  // in a state as well, for what is drawn over the basemap
  const shownRef = useRef({ theme: mapTheme, satellite });
  const [shown, setShown] = useState(shownRef.current);
  useEffect(() => {
    const from = shownRef.current;
    const to = { theme: mapTheme, satellite };
    if (from.theme === to.theme && from.satellite === to.satellite) return;
    let stale = false;
    let stopWaiting = () => {};
    const reload = () => {
      if (stale) return;
      shownRef.current = to;
      setShown(to);
      setMapStyle(styleFor(to.theme));
    };
    const map = mapRef.current?.getMap();
    if (!map) {
      reload();
      return;
    }
    // the imagery, just put in under the basemap, shown once it has come:
    // until then the basemap stays as it is, the dark one too (recoloured
    // at once, the light one would show while the imagery comes)
    const imagery =
      satellite && !from.satellite
        ? new Promise<void>((resolve) => {
            stopWaiting = revealImagery(map, resolve);
          })
        : undefined;
    // the same style recoloured into itself puts its own colours back,
    // after the imagery's; the imagery needs none put back to come
    const same = from.theme === to.theme;
    Promise.all([
      same ? undefined : fetchStyle(styleFor(from.theme)),
      same && to.satellite ? undefined : fetchStyle(styleFor(to.theme)),
      imagery,
    ]).then(
      ([before, after]) => {
        if (stale) return;
        if (after && !recolorBasemap(map, before ?? after, after)) {
          reload();
          return;
        }
        shownRef.current = to;
        setShown(to);
        tuneBasemap(map, to.theme === MAP_TILE_STYLE_DARK, to.satellite);
      },
      () => {
        if (stale) return;
        // no style file: another style is loaded anew; the same one, whose
        // colours only the file puts back, stays as it is, the imagery on
        if (same) setPicked(from.satellite);
        else reload();
      }
    );
    return () => {
      stale = true;
      stopWaiting();
    };
  }, [mapTheme, satellite, mapRef]);
  const toggleSatellite = useCallback(() => {
    writeSatellite(!satellite);
    setPicked(!satellite);
    setFailed(false);
  }, [satellite]);
  const imageryFailed = useCallback(() => setFailed(true), []);
  // the imagery picked but not yet shown: the basemap keeps its own style
  const coming = satellite && !shown.satellite;
  return {
    mapTheme,
    shownTheme: coming ? shown.theme : mapTheme,
    imageryShown: satellite && !coming,
    isDark,
    darkRef,
    satellite,
    satelliteRef,
    mapStyle,
    toggleSatellite,
    imageryFailed,
  };
}

/**
 * Full screen: with a mouse, the browser's own, of the map's root and what
 * lies over it; on a touch screen (an iPhone has none to ask for), or where
 * the browser refuses it, the map fills the page (`isFullscreen`), which
 * stays still under it. mapbox-gl follows only the window's size, so the
 * map measures its new one when the browser's full screen comes or goes;
 * `onNativeChange` then runs, for the map's own answer.
 */
export function useMapFullscreen(
  rootRef: RefObject<HTMLDivElement | null>,
  mapRef: RefObject<MapRef | null>,
  onNativeChange?: (on: boolean) => void
) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const onChangeRef = useRef(onNativeChange);
  onChangeRef.current = onNativeChange;
  useEffect(() => {
    const change = () => {
      const on =
        !!rootRef.current && document.fullscreenElement === rootRef.current;
      setIsNativeFullscreen(on);
      mapRef.current?.getMap().resize();
      onChangeRef.current?.(on);
    };
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, [rootRef, mapRef]);
  // the page under the map filling it stays still; it scrolls again when
  // the map leaves full screen, or when the page closes while it is in it
  useEffect(() => {
    if (!isFullscreen) return;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isFullscreen]);
  const toggleFullscreen = useCallback(() => {
    const root = rootRef.current;
    if (isTouchDevice() || !root?.requestFullscreen) {
      setIsFullscreen((on) => !on);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      // refused (an embedded page without the permission): the map stays
      root.requestFullscreen().catch(() => {});
    }
  }, [rootRef]);
  return { isFullscreen, isNativeFullscreen, toggleFullscreen };
}
