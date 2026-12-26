import { haversine } from '@/utils/routeAnimation';
import { routeWalker } from '@/utils/terrain';
import {
  Activity,
  Coordinate,
  hasRoute,
  isIndoorActivity,
  pathForActivity,
  sortDateFunc,
} from '@/utils/utils';

// points compared along each route
const SAMPLES = 20;

interface Shape {
  // metres
  length: number;
  // evenly spaced along the route, start to end
  points: Coordinate[];
}

// decoded once per activity, for the page's lifetime
const shapes = new Map<number, Shape | null>();

const shapeOf = (activity: Activity): Shape | null => {
  let shape = shapes.get(activity.activity_id);
  // still loading: no shape yet, and nothing to remember
  if (shape === undefined && !activity.summary_polyline && activity.has_route) {
    return null;
  }
  if (shape === undefined) {
    const route = pathForActivity(activity);
    const walker = route.length > 1 ? routeWalker(route) : null;
    shape =
      walker && walker.length > 0
        ? {
            length: walker.length,
            points: Array.from({ length: SAMPLES }, (_, i) =>
              walker.at(i / (SAMPLES - 1))
            ),
          }
        : null;
    shapes.set(activity.activity_id, shape);
  }
  return shape;
};

const last = SAMPLES - 1;

// Lengths within 15% of each other, and the routes within 150 m of each
// other on average along the way (3% of the length on a long one), either
// way round: a loop done the other way, or the way back, is the same route,
// gone the other way. A route that comes back on itself (there and back on
// one road) matches its own way first.
const wayOf = (a: Shape, b: Shape): 'same' | 'reversed' | null => {
  const longer = Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > 0.15 * longer) return null;
  const limit = Math.max(150, 0.03 * longer);
  // b's i-th point read from its start, or from its end
  const along = (at: (i: number) => Coordinate) => {
    if (
      haversine(a.points[0], at(0)) > 3 * limit ||
      haversine(a.points[last], at(last)) > 3 * limit
    ) {
      return false;
    }
    let apart = 0;
    for (let i = 0; i < SAMPLES; i++) {
      apart += haversine(a.points[i], at(i));
    }
    return apart / SAMPLES < limit;
  };
  if (along((i) => b.points[i])) return 'same';
  if (along((i) => b.points[last - i])) return 'reversed';
  return null;
};

export interface RouteMatch {
  activity: Activity;
  // went the route the other way round from the open activity
  reversed: boolean;
}

// A walk and a hike over one path are the same route: which of the two a
// recording is was picked on the watch that day.
const sportOf = (type: string) => (type === 'Hike' ? 'Walk' : type);

/**
 * Every activity of the same sport that went this one's route, either way
 * round, this one included, newest first. Empty for an activity without a
 * route.
 */
export const routeMatches = (
  activity: Activity,
  all: Activity[]
): RouteMatch[] => {
  const shape =
    hasRoute(activity) && !isIndoorActivity(activity)
      ? shapeOf(activity)
      : null;
  if (!shape) return [];
  const matches: RouteMatch[] = [];
  for (const other of all) {
    if (other.activity_id === activity.activity_id) {
      matches.push({ activity: other, reversed: false });
      continue;
    }
    if (sportOf(other.type) !== sportOf(activity.type) || !hasRoute(other))
      continue;
    // a cheap first cut before decoding the other route
    const longer = Math.max(other.distance, activity.distance);
    if (Math.abs(other.distance - activity.distance) > 0.2 * longer) continue;
    const otherShape = shapeOf(other);
    const way = otherShape && wayOf(shape, otherShape);
    if (way) matches.push({ activity: other, reversed: way === 'reversed' });
  }
  return matches.sort((a, b) => sortDateFunc(a.activity, b.activity));
};

/** The activities of routeMatches, either way round. */
export const sameRoute = (activity: Activity, all: Activity[]): Activity[] =>
  routeMatches(activity, all).map((m) => m.activity);
