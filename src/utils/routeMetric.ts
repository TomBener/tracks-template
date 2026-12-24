import type { Streams } from '@/hooks/useStreams';
import { t } from '@/utils/const';
import { haversine } from '@/utils/routeAnimation';
import type { Coordinate } from '@/utils/utils';
import { hasPaceOrSpeed, paceOrSpeedOf, readsInSpeed } from '@/utils/stats';

/** What an open activity's route can be coloured by. */
export type RouteMetric = 'speed' | 'heartrate' | 'grade';

// Sequential, for speed and heart rate: slow or low is a dim violet, fast or
// high a bright yellow, so the eye goes to the fast stretches on the dark
// map. On the light map the bright end stops at amber, which still reads
// on a pale ground.
const SEQUENTIAL = {
  dark: ['#4c1d95', '#9d2a8f', '#e0457b', '#ff7f3d', '#ffd166'],
  light: ['#4c1d95', '#86198f', '#db2777', '#ea580c', '#d97706'],
};
// Diverging, for grade: downhill blue, flat grey, uphill red.
const DIVERGING = {
  dark: ['#3b82f6', '#60a5fa', '#9ca3af', '#fb923c', '#ef4444'],
  light: ['#1d4ed8', '#3b82f6', '#9ca3af', '#ea580c', '#b91c1c'],
};
// the grade scale is fixed, so a flat ride doesn't paint its noise
const GRADE_RANGE: [number, number] = [-8, 8];
// stops in the line's gradient: enough for the shape of a ride, few enough
// for mapbox to build the gradient quickly
const MAX_STOPS = 120;

const present = (values?: (number | null)[]) =>
  !!values && values.some((v) => v !== null && v !== undefined);

// the watch measured distance along the way
const hasDistance = (streams: Streams) => {
  const d = streams.distance;
  return !!d && d.length > 1 && d[d.length - 1] > d[0];
};

/** The metrics this activity's recording can colour its route by. */
export const routeMetrics = (type: string, streams: Streams): RouteMetric[] => {
  if (!hasDistance(streams)) return [];
  const metrics: RouteMetric[] = [];
  if (present(streams.velocity_smooth) && hasPaceOrSpeed(type)) {
    metrics.push('speed');
  }
  if (present(streams.heartrate)) metrics.push('heartrate');
  if (present(streams.altitude)) metrics.push('grade');
  return metrics;
};

// The windows below count samples and were set for files of 500; a file
// with more (the sync keeps up to 1000) widens them to span as long a
// stretch of the route, so it colours the same.
const widen = (r: number, samples: number) =>
  Math.max(r, Math.round((r * samples) / 500));

// a centred moving average; gaps stay gaps
const smooth = (values: (number | null)[], r: number) =>
  values.map((v, i) => {
    if (v === null || v === undefined) return null;
    let sum = 0;
    let count = 0;
    const end = Math.min(values.length - 1, i + r);
    for (let k = Math.max(0, i - r); k <= end; k++) {
      const x = values[k];
      if (x !== null && x !== undefined) {
        sum += x;
        count++;
      }
    }
    return sum / count;
  });

// percent grade over a few samples either side, where the watch moved far
// enough for the climb to mean something
const grades = (streams: Streams) => {
  const distance = streams.distance ?? [];
  const altitude = streams.altitude ?? [];
  const n = distance.length;
  const w = widen(4, n);
  return smooth(
    distance.map((_, i) => {
      const j = Math.max(0, i - w);
      const k = Math.min(n - 1, i + w);
      const a = altitude[j];
      const b = altitude[k];
      const run = distance[k] - distance[j];
      if (a === null || a === undefined || b === null || b === undefined) {
        return null;
      }
      return run > 30 ? (100 * (b - a)) / run : 0;
    }),
    widen(2, n)
  );
};

/** One value per sample of the metric, smoothed. */
export const metricValues = (
  metric: RouteMetric,
  streams: Streams
): (number | null)[] => {
  const n = streams.time.length;
  if (metric === 'speed') {
    return smooth(streams.velocity_smooth ?? [], widen(4, n));
  }
  if (metric === 'heartrate') {
    return smooth(streams.heartrate ?? [], widen(3, n));
  }
  return grades(streams);
};

/**
 * The values the colour scale runs between: the grade's fixed range, or the
 * middle 90% of the values, so a stop at a light or a fast descent doesn't
 * push every other stretch to one end. Speed counts only the samples taken
 * while moving (`moving`, when the watch recorded it): a hike's breaks
 * would otherwise set its slow end near standstill.
 */
export const metricRange = (
  metric: RouteMetric,
  values: (number | null)[],
  moving?: number[]
): [number, number] => {
  if (metric === 'grade') return GRADE_RANGE;
  const all = values.filter((v): v is number => v !== null);
  const whileMoving =
    metric === 'speed' && moving
      ? values.filter((v, i): v is number => v !== null && moving[i] !== 0)
      : all;
  const sorted = (whileMoving.length >= 10 ? whileMoving : all).sort(
    (a, b) => a - b
  );
  if (!sorted.length) return [0, 1];
  const lo = sorted[Math.floor(sorted.length * 0.05)];
  const hi =
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return hi - lo > 1e-6 ? [lo, hi] : [lo, lo + 1];
};

export const metricRamp = (metric: RouteMetric, dark: boolean) =>
  (metric === 'grade' ? DIVERGING : SEQUENTIAL)[dark ? 'dark' : 'light'];

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The ramp's colour a fraction (0 to 1) of the way along it. */
export const rampColor = (ramp: string[], fraction: number) => {
  const f = Math.min(1, Math.max(0, fraction)) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(f));
  const a = rgb(ramp[i]);
  const b = rgb(ramp[i + 1]);
  const mix = a.map((x, k) => Math.round(x + (b[k] - x) * (f - i)));
  return `rgb(${mix.join(',')})`;
};

/**
 * The stops of a mapbox `line-gradient`: [progress, colour, progress,
 * colour, ...], progress running 0 to 1 along the line and rising at every
 * stop. A sample sits at its share of the distance the watch measured; the
 * route on the map is a little shorter or longer, so a colour lands within a
 * few dozen metres of where it was recorded. Null when there are too few
 * samples to draw.
 */
export const gradientStops = (
  streams: Streams,
  values: (number | null)[],
  [lo, hi]: [number, number],
  ramp: string[]
): (number | string)[] | null => {
  const distance = streams.distance ?? [];
  const n = Math.min(distance.length, values.length);
  if (n < 2) return null;
  const first = distance[0];
  const span = distance[n - 1] - first;
  if (span <= 0) return null;
  const step = Math.max(1, Math.ceil(n / MAX_STOPS));
  const stops: (number | string)[] = [];
  let last = -1;
  let colour: string | null = null;
  for (let i = 0; i < n; i += step) {
    const v = values[i];
    if (v !== null && v !== undefined) {
      colour = rampColor(ramp, (v - lo) / (hi - lo));
    }
    const progress = (distance[i] - first) / span;
    if (colour === null || progress <= last + 1e-4) continue;
    if (!stops.length && progress > 0) stops.push(0, colour);
    stops.push(progress, colour);
    last = progress;
  }
  if (!stops.length || colour === null) return null;
  if (last < 1) stops.push(1, colour);
  return stops.length >= 4 ? stops : null;
};

/** A metric's value with its unit, as the legend writes it. */
export const formatMetric = (
  metric: RouteMetric,
  value: number,
  type: string
): string => {
  if (metric === 'heartrate') return `${Math.round(value)} bpm`;
  if (metric === 'grade') {
    const v = Math.round(value);
    return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%`;
  }
  const { value: shown, unit } = paceOrSpeedOf(type, Math.max(value, 0.3));
  // 25.3 km/h, but 12'30"/km
  return `${shown}${readsInSpeed(type) ? ' ' : ''}${unit}`;
};

export const metricLabel = (metric: RouteMetric, type: string) =>
  metric === 'speed'
    ? readsInSpeed(type)
      ? t('速度', 'Speed')
      : t('配速', 'Pace')
    : metric === 'heartrate'
      ? t('心率', 'Heart rate')
      : t('坡度', 'Grade');

const SEE_THROUGH = 'rgba(0, 0, 0, 0)';

/**
 * Where a route's recording gaps (indices of the points it breaks after)
 * lie along the drawn line, as [from, to] shares of its length: the
 * line-progress a gradient hides them at.
 */
export const gapProgress = (
  route: Coordinate[],
  gaps?: number[] | null
): [number, number][] => {
  if (!gaps?.length || route.length < 2) return [];
  const along = [0];
  for (let i = 1; i < route.length; i++) {
    along.push(along[i - 1] + haversine(route[i - 1], route[i]));
  }
  const total = along[along.length - 1];
  if (total <= 0) return [];
  return gaps
    .filter((gap) => gap >= 0 && gap < route.length - 1)
    .sort((a, b) => a - b)
    .map((gap) => [along[gap] / total, along[gap + 1] / total]);
};

/**
 * Gradient stops ([progress, colour, ...]) made see-through across the
 * gaps, so a line drawn over the whole route breaks where the route does.
 */
export const hideGaps = (
  stops: (number | string)[],
  gaps: [number, number][]
): (number | string)[] => {
  if (!gaps.length || stops.length < 2) return stops;
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < stops.length; i += 2) {
    pairs.push([stops[i] as number, stops[i + 1] as string]);
  }
  // the colour of the last stop at or before p
  const colourAt = (p: number) =>
    pairs.reduce((colour, [q, c]) => (q <= p ? c : colour), pairs[0][1]);
  const out = pairs.filter(([p]) => !gaps.some(([a, b]) => p > a && p < b));
  for (const [a, b] of gaps) {
    const e = Math.min(1e-4, (b - a) / 4);
    out.push(
      [a, colourAt(a)],
      [a + e, SEE_THROUGH],
      [b - e, SEE_THROUGH],
      [b, colourAt(b)]
    );
  }
  out.sort((x, y) => x[0] - y[0]);
  // the stops must rise
  const result: (number | string)[] = [];
  let last = -Infinity;
  for (const [p, c] of out) {
    if (p <= last) continue;
    result.push(p, c);
    last = p;
  }
  return result;
};

/**
 * A chart's x values with stretches [from, to] left out: a value moves back
 * by the length of the stretches before it, and one inside a stretch sits
 * at its start. `breaks` holds the step across each stretch, where the line
 * breaks.
 */
export const leaveOut = (
  x: number[],
  stretches: [number, number][]
): { shown: number[]; breaks: Set<number> } => {
  const cut = (v: number) =>
    stretches.reduce(
      (sum, [a, b]) => sum + Math.min(Math.max(v - a, 0), b - a),
      0
    );
  const breaks = new Set<number>();
  for (const [a, b] of stretches) {
    // the step across most of it
    let step = -1;
    let most = 0;
    for (let i = 1; i < x.length; i++) {
      const overlap = Math.min(b, x[i]) - Math.max(a, x[i - 1]);
      if (overlap > most) {
        most = overlap;
        step = i;
      }
    }
    if (step > 0) breaks.add(step);
  }
  return { shown: x.map((v) => v - cut(v)), breaks };
};

/**
 * Where v on one rising axis falls on another of the same samples: between
 * the first sample at or past it and the one before.
 */
export const mapAxis = (from: number[], to: number[], v: number): number => {
  let lo = 0;
  let hi = from.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (from[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return to[0];
  const span = from[lo] - from[lo - 1];
  const f = span > 0 ? Math.min(1, (v - from[lo - 1]) / span) : 0;
  return to[lo - 1] + f * (to[lo] - to[lo - 1]);
};
