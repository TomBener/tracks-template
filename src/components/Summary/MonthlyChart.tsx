import { memo, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from 'recharts';
import { IS_CHINESE, t } from '@/utils/const';
import {
  Activity,
  DIST_UNIT,
  M_TO_DIST,
  colorFromType,
  labelForType,
} from '@/utils/utils';
import { totalsByType } from '@/utils/stats';
import { Legend, compact, niceTicks, shortTicks, tooltipStyle } from './chart';

const MONTHS_EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const OTHER = 'other';
// the series on top of each bar, which gets the rounded corners
const TOP = 'top';
// sports named in the legend: up to this many, each with at least this
// share of the distance; the rest share one colour
const NAMED = 3;
const MIN_SHARE = 0.03;

interface IMonthlyChartProps {
  activities: Activity[];
  // 'Total': one bar per year; otherwise one per month of that year
  year: string;
  years: string[];
  /** changes on a theme switch, so the sport colours are picked again */
  themeKey: number;
}

/**
 * Distance per month (or per year), stacked by sport: the sports that
 * cover the most ground (up to three) get their own colour, the rest share
 * one.
 */
const MonthlyChart = ({ activities, year, years }: IMonthlyChartProps) => {
  const byYear = year === 'Total';
  const sports = useMemo(() => {
    const types = totalsByType(activities).filter((s) => s.distance > 0);
    const total = types.reduce((sum, s) => sum + s.distance, 0);
    return types
      .sort((a, b) => b.distance - a.distance)
      .slice(0, NAMED)
      .filter((s) => s.distance >= total * MIN_SHARE)
      .map((s) => s.type);
  }, [activities]);

  // the chart's width, for its labels (shortTicks)
  const [width, setWidth] = useState(0);
  const data = useMemo(() => {
    const keys = byYear
      ? years.toReversed()
      : Array.from({ length: 12 }, (_, i) => `${i + 1}`);
    const rows = keys.map((key) => {
      const row: Record<string, number | string> = {
        label: byYear
          ? key
          : IS_CHINESE
            ? `${key} 月`
            : MONTHS_EN[Number(key) - 1],
        [OTHER]: 0,
      };
      sports.forEach((s) => (row[s] = 0));
      return row;
    });
    activities.forEach((activity) => {
      const i = byYear
        ? keys.indexOf(activity.start_date_local.slice(0, 4))
        : Number(activity.start_date_local.slice(5, 7)) - 1;
      const group = sports.includes(activity.type) ? activity.type : OTHER;
      rows[i][group] =
        (rows[i][group] as number) + activity.distance / M_TO_DIST;
    });
    const stacked = [...sports, OTHER];
    rows.forEach((row) => {
      stacked.forEach(
        (k) => (row[k] = Math.round((row[k] as number) * 10) / 10)
      );
      // the bars stack in this order: the top one is the last with any
      // distance
      row[TOP] = stacked.findLast((k) => (row[k] as number) > 0) ?? '';
    });
    return rows;
  }, [activities, sports, byYear, years]);

  const peak = Math.max(
    ...data.map((row) =>
      [...sports, OTHER].reduce((sum, k) => sum + (row[k] as number), 0)
    )
  );
  const ticks = niceTicks(peak);

  const series = [
    ...sports.map((s) => ({
      key: s,
      label: labelForType(s, 2),
      color: colorFromType(s),
    })),
    ...(data.some((row) => (row[OTHER] as number) > 0)
      ? [
          {
            key: OTHER,
            label: t('其他', 'Other'),
            color: 'var(--color-text-muted)',
          },
        ]
      : []),
  ];

  return (
    <div>
      <Legend series={series} />
      <div className="mt-3 h-64">
        <ResponsiveContainer onResize={setWidth}>
          {/* a new chart for new sports: recharts stacks the bars in the
              order they were added, so a sport added on a year switch
              would land on top whatever its place in the legend */}
          <BarChart
            key={series.map((s) => s.key).join()}
            data={data}
            margin={{ top: 4, right: 4, left: -12 }}
          >
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis
              dataKey="label"
              tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-border)' }}
              // a narrow chart shortens its labels, and skips any that would
              // still overlap
              tickFormatter={shortTicks(width, data.length)}
              interval="preserveStartEnd"
              minTickGap={4}
            />
            <YAxis
              tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              ticks={ticks}
              domain={[0, ticks[ticks.length - 1]]}
              tickFormatter={compact}
              width={44}
            />
            <Tooltip
              cursor={{ fill: 'var(--color-accent-soft)' }}
              formatter={(value, name) => [
                `${Number(value).toLocaleString('en-US')} ${DIST_UNIT}`,
                series.find((s) => s.key === name)?.label ?? name,
              ]}
              // the legend's order, biggest sport first; recharts sorts by name
              itemSorter={(item) =>
                series.findIndex((s) => s.key === item.dataKey)
              }
              {...tooltipStyle}
            />
            {series.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId="distance"
                fill={s.color}
                // a hairline of the card between stacked segments
                stroke="var(--color-surface)"
                strokeWidth={1.5}
                maxBarSize={24}
                // rounded at the top of the bar, whichever sport is there
                shape={(props: BarShapeProps) => (
                  <Rectangle
                    {...props}
                    radius={props.payload?.[TOP] === s.key ? [4, 4, 0, 0] : 0}
                  />
                )}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default memo(MonthlyChart);
