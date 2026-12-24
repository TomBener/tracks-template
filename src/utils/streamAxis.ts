import type { Streams } from '@/hooks/useStreams';
import { gapProgress, leaveOut, mapAxis } from '@/utils/routeMetric';
import { formatClock, formatDistance } from '@/utils/stats';
import { type Activity, DIST_UNIT, pathForActivity } from '@/utils/utils';

/**
 * The x axis of an activity's charts (ActivityChart) and of its flight's
 * progress over the full-screen map (FlightProgress): distance when the
 * watch measured it, time otherwise.
 */
export interface StreamAxis {
  // each sample's x from the start, and the last
  x: number[];
  span: number;
  // the same with the route's gaps left out, as the chart is drawn, and the
  // samples the line breaks at
  shown: number[];
  shownSpan: number;
  breaks: Set<number>;
  // an x, with its unit, and without it
  label: (_value: number) => string;
  figure: (_value: number) => string;
  // a share of the chart's width as the picked point (useScrub), a share of
  // the recording, and back
  toScrub: (_share: number) => number;
  fromScrub: (_fraction: number) => number;
  // the sample nearest the picked point, if there is one
  nearest: (_fraction: number | null) => number | null;
}

export const streamAxis = (
  activity: Activity,
  streams: Streams
): StreamAxis => {
  const distance = streams.distance;
  const byDistance = !!distance && distance[distance.length - 1] > distance[0];
  const raw = byDistance ? distance : streams.time;
  const x = raw.map((v) => v - raw[0]);
  const span = x[x.length - 1];
  // The recording's distance can take in the route's gaps (a bus ride
  // with the watch paused) that the activity's distance leaves out. The
  // chart leaves them out too, and breaks there, when that brings it
  // nearer the activity's distance. The picked point (useScrub) stays a
  // share of the recording's distance, as the map reads it.
  let shown = x;
  let breaks = new Set<number>();
  if (byDistance && activity.gaps?.length) {
    const stretches = gapProgress(pathForActivity(activity), activity.gaps).map(
      ([a, b]): [number, number] => [a * span, b * span]
    );
    const cut = leaveOut(x, stretches);
    const left = cut.shown[cut.shown.length - 1];
    if (Math.abs(left - activity.distance) < Math.abs(span - activity.distance))
      ({ shown, breaks } = cut);
  }
  const shownSpan = shown[shown.length - 1];
  const figure = (v: number) =>
    byDistance ? formatDistance(v) : formatClock(Math.round(v));
  return {
    x,
    span,
    shown,
    shownSpan,
    breaks,
    label: (v) => (byDistance ? `${figure(v)} ${DIST_UNIT}` : figure(v)),
    figure,
    toScrub: (c) => mapAxis(shown, x, c * shownSpan) / span,
    fromScrub: (f) => mapAxis(x, shown, f * span) / shownSpan,
    nearest: (fraction) => {
      if (fraction === null) return null;
      const target = fraction * span;
      let lo = 0;
      let hi = x.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (x[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      return lo > 0 && target - x[lo - 1] < x[lo] - target ? lo - 1 : lo;
    },
  };
};
