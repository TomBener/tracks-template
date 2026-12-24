import { memo, useMemo } from 'react';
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
import { Activity, colorFromType, labelForType } from '@/utils/utils';
import { totalsByType } from '@/utils/stats';
import { Legend, niceTicks, tooltipStyle } from './chart';

const OTHER = 'other';
// the series on top of each bar, which gets the rounded corners
const TOP = 'top';
// sports named in the legend: up to this many, each with at least this
// share of the activities; the rest share one colour
const NAMED = 3;
const MIN_SHARE = 0.03;

interface ICountChartProps {
  activities: Activity[];
  // the bars, in order
  labels: string[];
  // the bar an activity counts in; stable, so the counts are kept
  bucketOf: (_activity: Activity) => number;
  // a bar's name in the tooltip
  title: (_index: number) => string;
  // the bars named under the axis; every one when left out
  ticks?: string[];
  /** changes on a theme switch, so the sport colours are picked again */
  themeKey: number;
}

/**
 * How many activities fall in each bar, stacked by sport: the most
 * frequent sports (up to three) get their own colour, the rest share one.
 */
const CountChart = ({
  activities,
  labels,
  bucketOf,
  title,
  ticks: xTicks,
}: ICountChartProps) => {
  const sports = useMemo(() => {
    const total = activities.length;
    // most frequent first
    return totalsByType(activities)
      .slice(0, NAMED)
      .filter((s) => s.count >= total * MIN_SHARE)
      .map((s) => s.type);
  }, [activities]);

  const data = useMemo(() => {
    const rows = labels.map((label) => {
      const row: Record<string, number | string> = { label, [OTHER]: 0 };
      sports.forEach((s) => (row[s] = 0));
      return row;
    });
    activities.forEach((activity) => {
      const row = rows[bucketOf(activity)];
      const group = sports.includes(activity.type) ? activity.type : OTHER;
      row[group] = (row[group] as number) + 1;
    });
    const stacked = [...sports, OTHER];
    rows.forEach((row) => {
      // the bars stack in this order: the top one is the last with any
      row[TOP] = stacked.findLast((k) => (row[k] as number) > 0) ?? '';
    });
    return rows;
  }, [activities, sports, labels, bucketOf]);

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
      <div className="mt-3 h-56">
        <ResponsiveContainer>
          {/* a new chart for new sports: recharts stacks the bars in the
              order they were added (see MonthlyChart) */}
          <BarChart
            key={series.map((s) => s.key).join()}
            data={data}
            margin={{ top: 4, right: 4, left: -12 }}
          >
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis
              dataKey="label"
              ticks={xTicks}
              interval={0}
              tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-border)' }}
            />
            <YAxis
              tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              ticks={ticks}
              domain={[0, ticks[ticks.length - 1]]}
              allowDecimals={false}
              width={44}
            />
            <Tooltip
              cursor={{ fill: 'var(--color-accent-soft)' }}
              labelFormatter={(label) => title(labels.indexOf(String(label)))}
              formatter={(value, name) => [
                t(`${value} 次`, `${value}×`),
                series.find((s) => s.key === name)?.label ?? name,
              ]}
              // the legend's order, most frequent sport first
              itemSorter={(item) =>
                series.findIndex((s) => s.key === item.dataKey)
              }
              {...tooltipStyle}
            />
            {series.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId="count"
                fill={s.color}
                // a hairline of the card between stacked segments
                stroke="var(--color-surface)"
                strokeWidth={1.5}
                maxBarSize={24}
                // rounded at the top of the bar, whichever sport is there
                shape={(props: BarShapeProps) => (
                  <Rectangle
                    {...props}
                    radius={props.payload?.[TOP] === s.key ? [3, 3, 0, 0] : 0}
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

const HOURS = Array.from({ length: 24 }, (_, h) => `${h}`);
// every third hour under the axis: all 24 crowd on a phone
const HOUR_TICKS = HOURS.filter((_, h) => h % 3 === 0);
// the local time where the activity happened
const hourOf = (activity: Activity) => +activity.start_date_local.slice(11, 13);
const hourTitle = (h: number) => `${h}:00–${h + 1}:00`;

const MONTHS_EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
// bare numbers in Chinese: "10 月 11 月 12 月" run together on a phone, and the
// card is titled 月份
const MONTHS = IS_CHINESE
  ? Array.from({ length: 12 }, (_, m) => `${m + 1}`)
  : MONTHS_EN;
// January 0 ... December 11
const monthOf = (activity: Activity) =>
  +activity.start_date_local.slice(5, 7) - 1;
const monthTitle = (m: number) => (IS_CHINESE ? `${m + 1} 月` : MONTHS_EN[m]);

interface ITimeChartProps {
  activities: Activity[];
  themeKey: number;
}

/** How many activities started in each hour of the day, local time. */
export const HourChart = memo(({ activities, themeKey }: ITimeChartProps) => (
  <CountChart
    activities={activities}
    labels={HOURS}
    bucketOf={hourOf}
    title={hourTitle}
    ticks={HOUR_TICKS}
    themeKey={themeKey}
  />
));
HourChart.displayName = 'HourChart';

/**
 * How many activities fell in each month of the year: every year shown
 * added together, so the seasons stand out.
 */
export const MonthChart = memo(({ activities, themeKey }: ITimeChartProps) => (
  <CountChart
    activities={activities}
    labels={MONTHS}
    bucketOf={monthOf}
    title={monthTitle}
    themeKey={themeKey}
  />
));
MonthChart.displayName = 'MonthChart';
