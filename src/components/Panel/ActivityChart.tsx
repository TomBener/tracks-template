import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import FlightButtons from '@/components/ActivityMap/FlightButtons';
import type { RouteFlight } from '@/components/ActivityMap/useRouteFlight';
import { useRoutesVersion } from '@/hooks/useRoutes';
import { passScrub, setScrub, useScrub } from '@/hooks/useScrub';
import useToolbar from '@/hooks/useToolbar';
import type { Streams } from '@/hooks/useStreams';
import { t } from '@/utils/const';
import { streamAxis } from '@/utils/streamAxis';
import { Activity, ELEV_UNIT, isIndoorActivity } from '@/utils/utils';
import {
  formatElevation,
  hasPaceOrSpeed,
  paceOrSpeedOf,
  readsInSpeed,
} from '@/utils/stats';

const W = 1000;
const H = 100;

type MetricKey = 'altitude' | 'heartrate' | 'speed';

interface Metric {
  key: MetricKey;
  label: string;
  values: (number | null)[];
  // one value, with its unit
  format: (_value: number) => string;
  // the line at rest: the highest point, the fastest pace, ...
  summary: (_values: number[]) => string;
  // the chart's bottom and top
  domain: (_values: number[]) => [number, number];
}

const present = (values?: (number | null)[]) =>
  values?.some((v) => v !== null) ? values : null;

// a centred moving average over about a fiftieth of the activity: a hike
// stops and starts all the time, and its raw speed is a wall of spikes.
// Gaps stay gaps.
const smooth = (values: (number | null)[]) => {
  const r = Math.max(2, Math.round(values.length / 100));
  return values.map((v, i) => {
    if (v === null) return null;
    let sum = 0;
    let count = 0;
    const end = Math.min(values.length - 1, i + r);
    for (let k = Math.max(0, i - r); k <= end; k++) {
      const x = values[k];
      if (x !== null) {
        sum += x;
        count++;
      }
    }
    return sum / count;
  });
};

const metricsFor = (activity: Activity, streams: Streams): Metric[] => {
  const metrics: Metric[] = [];
  const altitude = present(streams.altitude);
  if (altitude && !isIndoorActivity(activity)) {
    const format = (v: number) => `${formatElevation(v)} ${ELEV_UNIT}`;
    metrics.push({
      key: 'altitude',
      label: t('海拔', 'Elevation'),
      values: altitude,
      format,
      summary: (v) =>
        `${t('最高', 'Highest')} ${format(Math.max(...v))} · ${t('最低', 'Lowest')} ${format(Math.min(...v))}`,
      // at least 30 m tall, so a flat ride doesn't turn its noise into hills
      domain: (v) => [Math.min(...v), Math.max(...v, Math.min(...v) + 30)],
    });
  }
  const heartrate = present(streams.heartrate);
  if (heartrate) {
    const format = (v: number) => `${Math.round(v)} bpm`;
    metrics.push({
      key: 'heartrate',
      label: t('心率', 'Heart rate'),
      values: heartrate,
      format,
      summary: (v) => `${t('最高', 'Max')} ${format(Math.max(...v))}`,
      domain: (v) => [Math.min(...v), Math.max(...v, Math.min(...v) + 20)],
    });
  }
  const speed = present(streams.velocity_smooth);
  if (speed && activity.distance > 0 && hasPaceOrSpeed(activity.type)) {
    const inSpeed = readsInSpeed(activity.type);
    const format = (v: number) => {
      // a standstill has no pace
      if (!inSpeed && v < 0.3) return '—';
      const { value, unit } = paceOrSpeedOf(activity.type, v);
      // 25.3 km/h, but 12'30"/km
      return `${value}${inSpeed ? ' ' : ''}${unit}`;
    };
    metrics.push({
      key: 'speed',
      label: inSpeed ? t('速度', 'Speed') : t('配速', 'Pace'),
      values: smooth(speed),
      format,
      summary: (v) => `${t('最快', 'Fastest')} ${format(Math.max(...v))}`,
      // faster is higher, for pace too
      domain: (v) => [0, Math.max(...v, 0.5)],
    });
  }
  return metrics;
};

// the chart last shown, kept for the next activity opened
let preferred: MetricKey = 'altitude';

/**
 * What the watch recorded along the open activity: elevation, heart rate
 * and pace (or speed), over distance, or over time indoors. Point at it, or
 * use the arrow keys, and a dot follows on the map. On the flat map its
 * buttons fly the camera along the route, and a click or a drag on it goes
 * on from there, as a mouse merely passing over it doesn't.
 */
const ActivityChart = ({
  activity,
  streams,
  flight = null,
}: {
  activity: Activity;
  streams: Streams;
  // the flight along the route on the map, played and seeked from here
  flight?: RouteFlight | null;
}) => {
  const metrics = useMemo(
    () => metricsFor(activity, streams),
    [activity, streams]
  );
  const [key, setKey] = useState(preferred);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0];
  const tabs = useRef<HTMLDivElement>(null);
  const toolbar = useToolbar(tabs, { selection: true });
  const fraction = useScrub();
  // the route may arrive after the streams
  const routesVersion = useRoutesVersion();

  // x is distance when the watch measured it, time otherwise
  const axis = useMemo(
    () => streamAxis(activity, streams),
    // the route, once it has arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activity, streams, routesVersion]
  );
  const { toScrub, fromScrub } = axis;

  const chart = useMemo(() => {
    if (!metric) return null;
    const numbers = metric.values.filter((v): v is number => v !== null);
    const [lo, hi] = metric.domain(numbers);
    const px = (i: number) => (axis.shown[i] / axis.shownSpan) * W;
    const py = (v: number) => H - 4 - ((v - lo) / (hi - lo || 1)) * (H - 12);
    // a gap in the recording breaks the line
    let line = '';
    let area = '';
    let start = -1;
    metric.values.forEach((v, i) => {
      if (v === null) {
        start = -1;
        return;
      }
      // and so does a gap left out of the chart
      if (axis.breaks.has(i)) start = -1;
      const point = `${px(i).toFixed(1)},${py(v).toFixed(1)}`;
      const ends =
        i === metric.values.length - 1 ||
        metric.values[i + 1] === null ||
        axis.breaks.has(i + 1);
      line += `${start < 0 ? 'M' : 'L'}${point}`;
      area += `${start < 0 ? `M${px(i).toFixed(1)},${H}L` : 'L'}${point}`;
      if (start < 0) start = i;
      if (ends) area += `L${px(i).toFixed(1)},${H}Z`;
    });
    return { line, area, summary: metric.summary(numbers) };
  }, [metric, axis]);

  if (!metric || !chart || axis.span <= 0 || axis.shownSpan <= 0) return null;

  // the sample nearest the picked point
  const index = axis.nearest(fraction);
  const value = index === null ? null : metric.values[index];
  const reading =
    index === null
      ? null
      : `${axis.label(axis.shown[index])} · ${value === null ? '—' : metric.format(value)}`;

  const flying = !!flight?.flying;
  // a point picked by hand: the flight goes on from it
  const pick = (f: number) => {
    setScrub(f);
    flight?.seek(f);
  };

  const fractionAt = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return toScrub(
      Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    );
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const step = event.shiftKey ? 0.1 : 0.01;
    // a step is a share of the chart's width
    const from = fromScrub(fraction ?? 0);
    const moves: Record<string, number> = {
      ArrowRight: from + step,
      ArrowUp: from + step,
      ArrowLeft: from - step,
      ArrowDown: from - step,
      Home: 0,
      End: 1,
    };
    if (event.key in moves) {
      event.preventDefault();
      pick(toScrub(Math.min(1, Math.max(0, moves[event.key]))));
    } else if (event.key === 'Escape' && fraction !== null && !flying) {
      event.preventDefault();
      setScrub(null);
    }
  };

  return (
    <div className="fade-in mt-4">
      {/* the reading beside the buttons where it has room, under them
          where it hasn't (a phone): by the room left, not its own length,
          so it doesn't jump from line to line as it changes */}
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex shrink-0 items-center gap-2">
          {flight && <FlightButtons flight={flight} />}
          {metrics.length > 1 ? (
            <div
              ref={tabs}
              className="flex shrink-0 gap-0.5 rounded-lg bg-card-2 p-0.5"
              role="toolbar"
              aria-label={t('曲线', 'Chart')}
              {...toolbar}
            >
              {metrics.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={m.key === metric.key}
                  onClick={() => {
                    preferred = m.key;
                    setKey(m.key);
                  }}
                  className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                    m.key === metric.key
                      ? 'bg-card text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs text-muted">{metric.label}</span>
          )}
        </div>
        {/* in flight it changes every frame: not read out as it goes */}
        <span
          className="tabular min-w-0 grow basis-36 truncate text-right text-xs text-muted"
          aria-live={flying ? 'off' : 'polite'}
        >
          {reading ?? chart.summary}
        </span>
      </div>
      <svg
        className="block h-[72px] w-full cursor-crosshair touch-pan-y focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="slider"
        tabIndex={0}
        aria-label={metric.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((fraction ?? 0) * 100)}
        aria-valuetext={reading ?? t('未选择位置', 'No point picked')}
        onPointerDown={(e) => pick(fractionAt(e))}
        onPointerMove={(e) => {
          // a mouse shows the point under it as it passes, and the one
          // picked again when it leaves; a finger picks only while it is
          // down; in flight, only a drag
          if (e.buttons) pick(fractionAt(e));
          else if (e.pointerType === 'mouse' && !flying)
            passScrub(fractionAt(e));
        }}
        onPointerLeave={() => passScrub(null)}
        onKeyDown={onKeyDown}
      >
        <path d={chart.area} className="fill-brand-soft" />
        <path
          d={chart.line}
          className="fill-none stroke-[var(--color-accent)] [stroke-width:1.5] [vector-effect:non-scaling-stroke]"
        />
        {index !== null && (
          <line
            x1={(axis.shown[index] / axis.shownSpan) * W}
            x2={(axis.shown[index] / axis.shownSpan) * W}
            y1={0}
            y2={H}
            className="stroke-ink [stroke-width:1] [vector-effect:non-scaling-stroke]"
          />
        )}
      </svg>
      <div
        className="tabular mt-0.5 flex justify-between text-[0.6875rem] text-muted"
        aria-hidden="true"
      >
        <span>0</span>
        <span>{axis.label(axis.shownSpan)}</span>
      </div>
    </div>
  );
};

export default ActivityChart;
