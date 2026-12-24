import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { MapRef } from 'react-map-gl';
import { pickedScrub, setScrub } from '@/hooks/useScrub';
import { routeHeading, swingToward } from '@/utils/flightHeading';
import { routeWalker } from '@/utils/terrain';
import type { Coordinate, IViewState } from '@/utils/utils';

// A flight along the open route on the flat map: the camera straight above
// a point that runs along it, the map turned the way it goes, as if riding
// it again over the satellite imagery.
// The point is the one the charts pick (useScrub): a flight starts from the
// point picked, the open activity's chart in the list follows it, and plays
// and seeks it (useFlightControls).

// The ground a flight covers a second, and the zoom it is seen from: further
// out the faster, so the imagery keeps up and the ground goes by on screen
// at much the same pace.
export const FLIGHT_SPEEDS = [
  { label: '1×', metres: 100, zoom: 16 },
  { label: '2×', metres: 200, zoom: 15.5 },
  { label: '4×', metres: 400, zoom: 15 },
  // a long ride's: 150 km in a minute and a half
  { label: '8×', metres: 800, zoom: 14.5 },
  { label: '16×', metres: 1600, zoom: 14 },
];
// The point sits below the middle of the view, with more of the road ahead
// above it than behind: at this share of the map's height from its top.
const POINT_AT = 0.65;
// The camera faces the way the route goes over the next few seconds, not
// this moment, so a bend or a wiggle in the road doesn't turn it: from
// BEHIND seconds back to AHEAD seconds on, at the flight's pace (routeHeading).
const BEHIND = 1;
const AHEAD = 7;
// It turns that way like a camera on a steadicam (swingToward), at SWING a
// second, more slowly where the route is less steady than STEADY, and never
// faster than TURN degrees a second.
const SWING = 1.2;
const STEADY = 0.5;
const TURN = 30;
// into the flight from where the camera is
const EASE_IN = 1500;

const RAD = Math.PI / 180;
// metres round the equator
const EARTH = 40075016.686;

// a point some hundreds of metres off, on a flat earth
const offset = (
  [lng, lat]: Coordinate,
  bearing: number,
  metres: number
): Coordinate => [
  lng + (metres * Math.sin(bearing * RAD)) / (111320 * Math.cos(lat * RAD)),
  lat + (metres * Math.cos(bearing * RAD)) / 111320,
];

export interface RouteFlight {
  flying: boolean;
  speed: string;
  toggle: () => void;
  nextSpeed: () => void;
  /** go on from a fraction (0 to 1) of the way along */
  seek: (fraction: number) => void;
}

// The flight on the map, for the open activity's chart in the list, which
// is in another part of the page: null with no route to fly.
let controls: RouteFlight | null = null;
const listeners = new Set<() => void>();
const publish = (next: RouteFlight | null) => {
  if (next === controls) return;
  controls = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useFlightControls = () =>
  useSyncExternalStore(subscribe, () => controls);

/**
 * Flies the camera along `route` while `active` (the flat map), through the
 * page's view state: the map's camera is the page's (react-map-gl), and a
 * camera moved on the map alone is put back. Stops at the end (then
 * `onEnd`), when the map is moved by hand, on another route and in 3D.
 */
export function useRouteFlight({
  mapRef,
  route,
  routeKey,
  active,
  viewState,
  setViewState,
  onEnd,
}: {
  mapRef: RefObject<MapRef | null>;
  route: Coordinate[] | null;
  routeKey: string;
  active: boolean;
  viewState: IViewState;
  setViewState: (_viewState: IViewState) => void;
  onEnd: () => void;
}): RouteFlight | null {
  const [flying, setFlying] = useState(false);
  const flyingRef = useRef(false);
  const [speed, setSpeed] = useState(0);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  // the latest view state, for the room it keeps clear of the panel
  const viewRef = useRef(viewState);
  viewRef.current = viewState;
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  // the route, by its key: a theme switch hands over the same route anew;
  // none that goes nowhere
  const walker = useMemo(
    () => {
      const way = route && route.length > 1 ? routeWalker(route) : null;
      return way && way.length > 0 ? way : null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routeKey]
  );
  // metres along it: the flight's own, not the charts' point, which a
  // mouse passing over them moves and clears
  const along = useRef(0);
  const heading = useRef<number | null>(null);
  // degrees a second
  const turning = useRef(0);
  const zoom = useRef(FLIGHT_SPEEDS[0].zoom);
  const frame = useRef(0);
  const easing = useRef(false);
  // each start's own, so a callback of an earlier one does nothing
  const run = useRef(0);

  const camera = useCallback(
    (dt: number) => {
      if (!walker) return null;
      const { length, at } = walker;
      const pace = FLIGHT_SPEEDS[speedRef.current];
      const d = along.current;
      const way = routeHeading(
        walker,
        d,
        BEHIND * pace.metres,
        AHEAD * pace.metres
      );
      if (way && heading.current === null) {
        heading.current = way.bearing;
        turning.current = 0;
      } else if (way && heading.current !== null) {
        [heading.current, turning.current] = swingToward(
          heading.current,
          turning.current,
          way.bearing,
          dt,
          { rate: SWING, pull: Math.min(1, way.steady / STEADY), most: TURN }
        );
      }
      const bearing = heading.current ?? 0;
      // a new speed's zoom comes over a second or so
      zoom.current += (pace.zoom - zoom.current) * Math.min(1, dt * 2);
      // the middle of the view, that far ahead of the point, puts it at
      // POINT_AT: the middle of what the map's padding leaves
      const point = at(d / length);
      let ahead = 0;
      const map = mapRef.current?.getMap();
      if (map) {
        const height = map.getContainer().clientHeight;
        const { top, bottom } = map.getPadding();
        const middle = top + (height - top - bottom) / 2;
        // 512-pixel tiles
        const metresPerPixel =
          (EARTH * Math.cos(point[1] * RAD)) / (512 * 2 ** zoom.current);
        ahead = (height * POINT_AT - middle) * metresPerPixel;
      }
      const center = offset(point, bearing, ahead);
      return {
        longitude: center[0],
        latitude: center[1],
        zoom: zoom.current,
        pitch: 0,
        bearing,
      };
    },
    [walker, mapRef]
  );

  // `hand`: the map was taken by hand, which stops the way in itself
  const halt = useCallback(
    (hand = false) => {
      run.current++;
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      if (easing.current && !hand) mapRef.current?.getMap().stop();
      easing.current = false;
      flyingRef.current = false;
      setFlying(false);
    },
    [mapRef]
  );

  const pause = useCallback(
    (hand = false) => {
      halt(hand);
      // the point stays where the flight left it
      if (walker) setScrub(along.current / walker.length);
    },
    [halt, walker]
  );

  const fly = useCallback(() => {
    if (!walker) return;
    let last: number | null = null;
    const step = (now: number) => {
      // a frame long held (another tab) doesn't leap ahead
      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      along.current = Math.min(
        walker.length,
        along.current + FLIGHT_SPEEDS[speedRef.current].metres * dt
      );
      setScrub(along.current / walker.length);
      const next = camera(dt);
      if (next) setViewState({ ...viewRef.current, ...next });
      if (along.current >= walker.length) {
        halt();
        setScrub(null);
        onEndRef.current();
        return;
      }
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [walker, camera, setViewState, halt]);

  // into the flight from where the camera is, at `along`
  const easeIn = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map || !walker) return;
    heading.current = null;
    zoom.current = FLIGHT_SPEEDS[speedRef.current].zoom;
    const first = camera(0);
    if (!first) return;
    const id = ++run.current;
    flyingRef.current = true;
    setFlying(true);
    setScrub(along.current / walker.length);
    easing.current = true;
    // a move under way (the tilt out of 3D, the frame at a flight's end, a
    // way in to another point) ends first, so that its end isn't taken for
    // this one's; with less motion asked for, mapbox-gl makes the way in a
    // jump, which ends as it starts
    map.stop();
    map.once('moveend', () => {
      if (run.current !== id) return;
      easing.current = false;
      fly();
    });
    map.easeTo({
      center: [first.longitude, first.latitude],
      zoom: first.zoom,
      pitch: first.pitch,
      bearing: first.bearing,
      duration: EASE_IN,
    });
  }, [mapRef, walker, camera, fly]);

  // from the point picked on the chart (where the flight was paused, or
  // one picked since), or else from the start; from the start again at
  // the end
  const play = useCallback(() => {
    if (!walker) return;
    const from = pickedScrub();
    along.current = from === null ? 0 : from * walker.length;
    if (along.current >= walker.length - 1) along.current = 0;
    easeIn();
  }, [walker, easeIn]);

  const toggle = useCallback(() => {
    if (flyingRef.current) pause();
    else play();
  }, [pause, play]);

  const nextSpeed = useCallback(
    () => setSpeed((s) => (s + 1) % FLIGHT_SPEEDS.length),
    []
  );

  const seek = useCallback(
    (fraction: number) => {
      if (!walker) return;
      along.current = Math.min(1, Math.max(0, fraction)) * walker.length;
      // the camera turns to the new place's heading at once; still on its
      // way in, it goes to the new place instead
      heading.current = null;
      if (easing.current) easeIn();
    },
    [walker, easeIn]
  );

  // a hand on the map takes it back: the map's own gestures and keys come
  // with the event that started them, the flight's moves with none (the
  // zoom buttons pause it themselves). A key's pan starts a move alone.
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!flying || !map) return;
    const onGesture = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) pause(true);
    };
    const gestures = [
      'movestart',
      'dragstart',
      'zoomstart',
      'rotatestart',
      'pitchstart',
    ];
    gestures.forEach((type) => map.on(type, onGesture));
    return () => gestures.forEach((type) => map.off(type, onGesture));
  }, [flying, mapRef, pause]);

  // another route, into 3D or the map gone: no flight; the next goes on
  // from the point picked, as it stays on the chart
  useEffect(() => halt, [routeKey, active, halt]);

  const flight = useMemo(
    () =>
      walker && active
        ? {
            flying,
            speed: FLIGHT_SPEEDS[speed].label,
            toggle,
            nextSpeed,
            seek,
          }
        : null,
    [walker, active, flying, speed, toggle, nextSpeed, seek]
  );
  useEffect(() => publish(flight), [flight]);
  useEffect(() => () => publish(null), []);
  return flight;
}
