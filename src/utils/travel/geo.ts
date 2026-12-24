export type LatLon = [number, number];

const R = 6371;
const RAD = Math.PI / 180;

/** Great-circle distance in km. */
export function distanceKm([lat1, lon1]: LatLon, [lat2, lon2]: LatLon): number {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Points along the great circle from a to b, as one unbroken line. Past the
 * 180° meridian the longitudes keep going (to 190°, or -190°) instead of
 * jumping to the other side, so a path that crosses it ends at b's
 * longitude plus or minus 360°. The flat map draws those points in the
 * next copy of the world, which it repeats; the globe has just the one.
 */
export function greatCircle(a: LatLon, b: LatLon, steps = 64): LatLon[] {
  const v = ([lat, lon]: LatLon) => [
    Math.cos(lat * RAD) * Math.cos(lon * RAD),
    Math.cos(lat * RAD) * Math.sin(lon * RAD),
    Math.sin(lat * RAD),
  ];
  const A = v(a);
  const B = v(b);
  const dot = Math.min(
    1,
    Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])
  );
  const w = Math.acos(dot);
  if (w < 1e-9) return [a, [b[0], b[1] + turns(b[1], a[1])]];
  const points: LatLon[] = [a];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const s1 = Math.sin((1 - t) * w) / Math.sin(w);
    const s2 = Math.sin(t * w) / Math.sin(w);
    const x = s1 * A[0] + s2 * B[0];
    const y = s1 * A[1] + s2 * B[1];
    const z = s1 * A[2] + s2 * B[2];
    const lon = Math.atan2(y, x) / RAD;
    points.push([
      Math.atan2(z, Math.hypot(x, y)) / RAD,
      lon + turns(lon, points[i - 1][1]),
    ]);
  }
  const end = points[steps][1];
  points[steps] = [b[0], b[1] + turns(b[1], end)];
  return points;
}

const vec = ([lat, lon]: LatLon): [number, number, number] => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];

/**
 * Points along an arc from a to b that bows off the great circle to the
 * left of the way travelled: at its middle by `bulge` of the distance,
 * less towards the ends. A trip there and one back curve to either side;
 * a wider bulge keeps another trip between the same places apart from the
 * first. Unbroken over the 180° meridian, as greatCircle is.
 */
export function arc(a: LatLon, b: LatLon, bulge: number, steps = 64): LatLon[] {
  const A = vec(a);
  const B = vec(b);
  const dot = Math.min(
    1,
    Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])
  );
  const w = Math.acos(dot);
  // the left of the way from a to b: the pole of their great circle
  const n = [
    A[1] * B[2] - A[2] * B[1],
    A[2] * B[0] - A[0] * B[2],
    A[0] * B[1] - A[1] * B[0],
  ];
  const len = Math.hypot(n[0], n[1], n[2]);
  if (w < 1e-9 || len < 1e-9) return greatCircle(a, b, steps);
  const N = n.map((c) => c / len);
  const points: LatLon[] = [a];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const s1 = Math.sin((1 - t) * w) / Math.sin(w);
    const s2 = Math.sin(t * w) / Math.sin(w);
    // on the great circle, then turned towards its pole
    const d = bulge * w * Math.sin(Math.PI * t);
    const [x, y, z] = [0, 1, 2].map(
      (k) => Math.cos(d) * (s1 * A[k] + s2 * B[k]) + Math.sin(d) * N[k]
    );
    const lon = Math.atan2(y, x) / RAD;
    points.push([
      Math.atan2(z, Math.hypot(x, y)) / RAD,
      lon + turns(lon, points[i - 1][1]),
    ]);
  }
  points.push([b[0], b[1] + turns(b[1], points[steps - 1][1])]);
  return points;
}

/**
 * The map draws lines only up to 85.05° N and S, and fills a wedge where a
 * line goes further. A great circle that nearly crosses the pole (Boston →
 * Beijing, up to 85.73°) is eased below it instead, from 70° up, so it
 * stays a smooth arc: its top comes down to 84.9°, and at 70° the easing
 * starts at the line's own slope, so it has no bend there. (Starting at 78°
 * bent the arc where it comes over the pole on the globe.)
 */
export function underPole(points: LatLon[], max = 84.9, from = 70): LatLon[] {
  const top = Math.max(...points.map(([lat]) => Math.abs(lat)));
  if (top <= max) return points;
  // 1 − (1 − u)^n climbs from 0 to 1 with a slope of n at the start, which
  // keeps the line's slope at 78°, and of 0 at the top
  const n = (top - from) / (max - from);
  return points.map(([lat, lon]) => {
    const above = Math.abs(lat) - from;
    if (above <= 0) return [lat, lon];
    const u = above / (top - from);
    return [Math.sign(lat) * (from + (max - from) * (1 - (1 - u) ** n)), lon];
  });
}

/** The whole turns (a multiple of 360°) that bring lon nearest to ref. */
export function turns(lon: number, ref: number): number {
  return Math.round((ref - lon) / 360) * 360;
}
