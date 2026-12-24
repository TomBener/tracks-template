import {
  Activity,
  colorFromType,
  emojiForType,
  pathForActivity,
  piecesOf,
} from '@/utils/utils';
import { useRoutesVersion } from '@/hooks/useRoutes';

export const SIZE = 100;
const PAD = 10;
// enough points for the shape, few enough for hundreds of rows
const MAX_POINTS = 80;

// the route's outline in a SIZE x SIZE box, by activity; '' when it has none
const paths = new Map<number, string>();

export const outline = (activity: Activity) => {
  let d = paths.get(activity.activity_id);
  if (d !== undefined) return d;
  // still loading: nothing to draw yet, and nothing to remember
  if (!activity.summary_polyline && activity.has_route) return '';
  const points = pathForActivity(activity);
  d = '';
  if (points.length > 1) {
    const step = Math.ceil(points.length / MAX_POINTS);
    // broken where the recording broke off, like the map draws it; each
    // piece keeps its ends
    const pieces = piecesOf(points, activity.gaps).map((piece) =>
      piece.filter((_, i) => i % step === 0 || i === piece.length - 1)
    );
    const kept = pieces.flat();
    // equirectangular, with longitude shrunk by the latitude so the shape
    // isn't stretched sideways
    const k = Math.cos(((kept[0]?.[1] ?? 0) * Math.PI) / 180);
    const xs = kept.map(([lng]) => lng * k);
    const ys = kept.map(([, lat]) => -lat);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY);
    if (span > 0) {
      const scale = (SIZE - 2 * PAD) / span;
      // centre the shorter side
      const dx = (SIZE - (Math.max(...xs) - minX) * scale) / 2;
      const dy = (SIZE - (Math.max(...ys) - minY) * scale) / 2;
      // a piece starts with a move, not a line from the last one
      const starts = new Set<number>();
      let at = 0;
      for (const piece of pieces) {
        starts.add(at);
        at += piece.length;
      }
      d = xs
        .map(
          (x, i) =>
            `${starts.has(i) ? 'M' : 'L'}${(dx + (x - minX) * scale).toFixed(1)},${(
              dy +
              (ys[i] - minY) * scale
            ).toFixed(1)}`
        )
        .join('');
    }
  }
  paths.set(activity.activity_id, d);
  return d;
};

/**
 * A thumbnail of the activity: its route in the sport's colour, or the
 * sport's glyph when it has no route.
 */
const RouteThumb = ({ activity }: { activity: Activity }) => {
  // the rows are memoised: this redraws the thumbnail once its route arrives
  useRoutesVersion();
  const d = outline(activity);
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-ink/6"
    >
      {d ? (
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full">
          <path
            d={d}
            fill="none"
            stroke={colorFromType(activity.type)}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : (
        <span className="text-lg leading-none">
          {emojiForType(activity.type)}
        </span>
      )}
    </span>
  );
};

export default RouteThumb;
