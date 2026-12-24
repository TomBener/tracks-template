import type { Coordinate } from '@/utils/utils';

// The heading of the camera that flies along a route (useRouteFlight):
// the way the route goes over a stretch, and a steady turn towards it.

const RAD = Math.PI / 180;
// points the stretch is read at
const SAMPLES = 48;
// the far end of the stretch counts this much of the near end
const FAR = 1 / 3;

/**
 * The way a route goes about `d` metres along it, from `behind` metres
 * back to `ahead` metres on, the nearer counting more: the mean of its
 * directions, so a bend or a wiggle is outweighed by the rest. And how
 * steady that way is: 1 on a straight, less the more the route turns, near
 * 0 where it doubles back (switchbacks, an out-and-back). Null on a
 * stretch too short to tell.
 */
export const routeHeading = (
  walker: { length: number; at: (fraction: number) => Coordinate },
  d: number,
  behind: number,
  ahead: number
): { bearing: number; steady: number } | null => {
  const { length, at } = walker;
  const from = Math.max(0, d - behind);
  const to = Math.min(length, d + ahead);
  if (to - from < 5) return null;
  const step = (to - from) / SAMPLES;
  let east = 0;
  let north = 0;
  let weight = 0;
  let [lng, lat] = at(from / length);
  for (let i = 1; i <= SAMPLES; i++) {
    const mid = from + step * (i - 0.5);
    const w = 1 - (1 - FAR) * Math.min(1, Math.max(0, (mid - d) / ahead));
    const [nextLng, nextLat] = at((from + step * i) / length);
    east += w * (nextLng - lng) * 111320 * Math.cos(lat * RAD);
    north += w * (nextLat - lat) * 111320;
    weight += w * step;
    [lng, lat] = [nextLng, nextLat];
  }
  return {
    bearing: Math.atan2(east, north) / RAD,
    steady: Math.min(1, Math.hypot(east, north) / weight),
  };
};

/** An angle in degrees, from -180 to 180. */
const wrap = (angle: number) => ((((angle + 180) % 360) + 360) % 360) - 180;

/**
 * A heading `angle` turning `turning` degrees a second, `dt` seconds on: a
 * spring pulls it the short way towards `target` at `rate` (a second),
 * weakened by `pull` (0 to 1), and it is damped to come to rest there
 * without swinging past, so it eases into a turn and out of it; never
 * faster than `most` degrees a second.
 */
export const swingToward = (
  angle: number,
  turning: number,
  target: number,
  dt: number,
  { rate, pull, most }: { rate: number; pull: number; most: number }
): [angle: number, turning: number] => {
  const diff = wrap(target - angle);
  const pulled = rate * rate * pull * diff - 2 * rate * turning;
  const next = Math.max(-most, Math.min(most, turning + pulled * dt));
  return [wrap(angle + next * dt), next];
};
