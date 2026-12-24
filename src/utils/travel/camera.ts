import type { LatLon } from './geo';

const RAD = Math.PI / 180;
type Vec = [number, number, number];

const vec = ([lat, lon]: LatLon): Vec => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];

/** Where a point falls on the plane touching the globe at c, seen from far above: x east, y north, in earth radii; front ≤ 0 is behind the globe. */
function onPlane([lat, lon]: LatLon, [lat0, lon0]: LatLon) {
  const p = lat * RAD;
  const l = (lon - lon0) * RAD;
  const p0 = lat0 * RAD;
  return {
    x: Math.cos(p) * Math.sin(l),
    y: Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l),
    front:
      Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l),
  };
}

/** The point on the globe under (x, y) of the plane touching it at c. */
function offPlane(x: number, y: number, [lat0, lon0]: LatLon): LatLon {
  const r = Math.hypot(x, y);
  if (r < 1e-12) return [lat0, lon0];
  const c = Math.asin(Math.min(1, r));
  const p0 = lat0 * RAD;
  const lat = Math.asin(
    Math.cos(c) * Math.sin(p0) + (y * Math.sin(c) * Math.cos(p0)) / r
  );
  const lon =
    lon0 * RAD +
    Math.atan2(
      x * Math.sin(c),
      r * Math.cos(p0) * Math.cos(c) - y * Math.sin(p0) * Math.sin(c)
    );
  return [lat / RAD, ((((lon / RAD + 180) % 360) + 360) % 360) - 180];
}

export interface Camera {
  /** [lat, lon], lon within ±180° */
  center: LatLon;
  zoom: number;
}

// the flat map stops at 85.05° N and S
const MAX_LAT = 85;
// the whole globe, from far enough out to see all of one side
const WHOLE = 0.92;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The radius of mapbox-gl 2.15's globe on screen, in pixels, at a zoom and
 * a centre latitude, as measured in the browser. Zoomed out to 3 it has
 * the flat map's scale at 45°, whatever the centre; from zoom 5 the scale
 * at the centre's latitude, which the flat map keeps from zoom 6; between 3
 * and 5 it eases from one to the other (a smoothstep).
 */
export function globeRadius(zoom: number, lat: number): number {
  const at45 = Math.SQRT2;
  const atCentre =
    1 / Math.cos(Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD);
  const k = at45 + (atCentre - at45) * smoothstep(3, 5, zoom);
  return ((512 * 2 ** zoom) / (2 * Math.PI)) * k;
}

/** The zoom at which the globe has this radius on screen. */
function zoomFor(radius: number, lat: number): number {
  // the radius grows with the zoom: halve the range until it is found
  let lo = -2;
  let hi = 24;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (globeRadius(mid, lat) < radius) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The view that shows the points in a box of this size (the part of the
 * map the page's cards leave free), on the globe or the flat map.
 *
 * The middle is the middle of the points' extent on the globe, not of their
 * longitudes and latitudes: the flight from Boston to Beijing goes over the
 * pole, and the view centres there. Points spread over more than one side
 * of the globe get the whole globe, turned to where most of them are.
 *
 * The zoom is the one at which the globe is as big as that (globeRadius);
 * over a small area the flat map has the same scale.
 */
export function cameraFor(
  points: LatLon[],
  box: { width: number; height: number },
  maxZoom: number
): Camera {
  const w = Math.max(40, box.width);
  const h = Math.max(40, box.height);
  const sum = points
    .map(vec)
    .reduce<Vec>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
  let center: LatLon =
    Math.hypot(...sum) < 1e-9
      ? points[0]
      : [
          Math.atan2(sum[2], Math.hypot(sum[0], sum[1])) / RAD,
          Math.atan2(sum[1], sum[0]) / RAD,
        ];
  let half: { x: number; y: number } | null = null;
  // the middle of the extent, found again around itself, then the extent
  // around that middle
  for (let round = 0; round < 3; round++) {
    const xy = points.map((p) => onPlane(p, center));
    if (xy.some((p) => p.front < 0.05)) {
      half = null;
      break;
    }
    const xs = xy.map((p) => p.x);
    const ys = xy.map((p) => p.y);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    half = { x: (x1 - x0) / 2, y: (y1 - y0) / 2 };
    if (round < 2) center = offPlane((x0 + x1) / 2, (y0 + y1) / 2, center);
  }
  // earth radii to pixels: the radius of the globe on screen
  const radius = half
    ? Math.min(w / 2 / Math.max(half.x, 1e-9), h / 2 / Math.max(half.y, 1e-9))
    : (Math.min(w, h) / 2) * WHOLE;
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, center[0]));
  // no closer than zoom 0, the map's own limit
  const zoom = Math.max(0, zoomFor(Math.min(radius, 1e7), lat));
  return { center: [lat, center[1]], zoom: Math.min(zoom, maxZoom) };
}

/** How far in from each edge a map is covered (the travel map's panel,
 * caption and buttons): its view is fitted to the part left free, and
 * centred in it. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// room round what a view shows, inside the part of the map that shows
const ROOM = 24;

/**
 * The camera that shows the points in the part of a map this big that the
 * insets leave free. cameraFor centres them on the globe, not on their
 * longitudes and latitudes: a flight from Boston to Beijing over the pole
 * is seen from above the pole, not from over Alaska.
 */
export function fitCamera(
  points: LatLon[],
  maxZoom: number,
  width: number,
  height: number,
  insets: Insets
): Camera {
  const free = {
    width: width - insets.left - insets.right,
    height: height - insets.top - insets.bottom,
  };
  // less room on a small map, a phone's under the header
  const room = Math.min(
    ROOM,
    Math.round(Math.min(free.width, free.height) / 12)
  );
  return cameraFor(
    points,
    {
      width: Math.max(1, free.width - 2 * room),
      height: Math.max(1, free.height - 2 * room),
    },
    maxZoom
  );
}
