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
import {
  Legend,
  compact,
  niceTicks,
  shortTicks,
  tooltipStyle,
} from '@/components/Summary/chart';
import { modeColor } from '@/components/Travel/ModeBreakdown';
import { IS_CHINESE } from '@/utils/const';
import { modeName, nf } from '@/utils/travel/format';
import type { PeriodRow } from '@/utils/travel/summary';
import { MODES } from '@/utils/travel/types';

const MONTHS_EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
// the mode on top of each bar, which gets the rounded corners
const TOP = 'top';

/**
 * The kilometres of each year, or of each month of one, stacked by the way
 * they were covered, in the modes' colours. A year's bar opens that year.
 */
const PeriodChart = ({
  rows,
  byYear,
  onPick,
}: {
  rows: PeriodRow[];
  byYear: boolean;
  onPick?: (_year: string) => void;
  /** changes on a theme switch */
  themeKey: number;
}) => {
  const modes = useMemo(
    () => MODES.filter((m) => rows.some((r) => r.km[m] > 0)),
    [rows]
  );
  // the chart's width, for its labels (shortTicks)
  const [width, setWidth] = useState(0);
  const data = useMemo(
    () =>
      rows.map((r) => {
        const row: Record<string, number | string> = {
          key: r.key,
          label: byYear
            ? r.key
            : IS_CHINESE
              ? `${r.key} 月`
              : MONTHS_EN[Number(r.key) - 1],
        };
        for (const m of modes) row[m] = Math.round(r.km[m]);
        row[TOP] = modes.findLast((m) => r.km[m] > 0) ?? '';
        return row;
      }),
    [rows, modes, byYear]
  );
  const ticks = niceTicks(Math.max(...rows.map((r) => r.total)));
  const series = modes.map((m) => ({
    key: m,
    label: modeName(m),
    color: modeColor(m),
  }));
  const pick = byYear ? onPick : undefined;

  return (
    <div>
      <Legend series={series} />
      <div className="mt-3 h-64">
        <ResponsiveContainer onResize={setWidth}>
          {/* a new chart for other modes: recharts stacks the bars in the
              order they were added */}
          <BarChart
            key={modes.join()}
            data={data}
            margin={{ top: 4, right: 4, left: -12 }}
          >
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis
              dataKey="label"
              tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-border)' }}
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
                `${nf.format(Number(value))} km`,
                modeName(name as (typeof MODES)[number]),
              ]}
              // the legend's order; recharts sorts by name
              itemSorter={(item) => modes.indexOf(item.dataKey as never)}
              {...tooltipStyle}
            />
            {modes.map((m) => (
              <Bar
                key={m}
                dataKey={m}
                stackId="km"
                fill={modeColor(m)}
                // a hairline of the card between stacked segments
                stroke="var(--color-surface)"
                strokeWidth={1.5}
                maxBarSize={24}
                onClick={
                  pick
                    ? (entry: { payload?: { key?: string } }) => {
                        const key = entry.payload?.key;
                        if (key) pick(key);
                      }
                    : undefined
                }
                shape={(props: BarShapeProps) => (
                  <Rectangle
                    {...props}
                    className={pick ? 'cursor-pointer' : undefined}
                    radius={props.payload?.[TOP] === m ? [4, 4, 0, 0] : 0}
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

export default memo(PeriodChart);
