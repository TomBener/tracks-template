import { memo, useMemo } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { IS_CHINESE, t } from '@/utils/const';
import { Activity, DIST_UNIT, M_TO_DIST } from '@/utils/utils';
import { Legend, compact, niceTicks, tooltipStyle } from './chart';

const MONTHS_EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
// day of the year each month starts on (a common year)
const MONTH_STARTS = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];

const dayOfYear = (date: string) =>
  Math.round(
    (Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) -
      Date.UTC(+date.slice(0, 4), 0, 1)) /
      86400000
  ) + 1;

interface ICumulativeChartProps {
  activities: Activity[];
  years: string[];
  // the year drawn in the accent; the others are grey context
  highlight: string;
}

/**
 * Distance added up over each year, one line per year on the same calendar,
 * so this year can be held against the others at any point.
 */
const CumulativeChart = ({
  activities,
  years,
  highlight,
}: ICumulativeChartProps) => {
  const data = useMemo(() => {
    const rows: Record<string, number>[] = Array.from(
      { length: 366 },
      (_, i) => ({ day: i + 1 })
    );
    const now = new Date();
    const today = dayOfYear(
      `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}-${`${now.getDate()}`.padStart(2, '0')}`
    );
    years.forEach((year) => {
      const daily = new Array<number>(366).fill(0);
      activities.forEach((activity) => {
        if (activity.start_date_local.startsWith(year)) {
          daily[dayOfYear(activity.start_date_local) - 1] +=
            activity.distance / M_TO_DIST;
        }
      });
      // the current year stops at today
      const last = Number(year) === now.getFullYear() ? today : 366;
      let sum = 0;
      for (let i = 0; i < last; i++) {
        sum += daily[i];
        rows[i][year] = Math.round(sum * 10) / 10;
      }
    });
    return rows;
  }, [activities, years]);

  // every year's total so far, the current one included (it stops at today)
  const ticks = niceTicks(
    Math.max(...years.map((y) => Math.max(...data.map((r) => r[y] ?? 0))))
  );
  const ordered = [...years.filter((y) => y !== highlight), highlight];

  return (
    <div>
      <Legend
        series={[
          { key: highlight, label: highlight, color: 'var(--color-accent)' },
          {
            key: 'others',
            label: t('其他年份', 'Other years'),
            color: 'var(--color-text-muted)',
          },
        ]}
      />
      <div className="mt-3 h-64">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 4, right: 8, left: -12 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis
              dataKey="day"
              type="number"
              domain={[1, 366]}
              ticks={MONTH_STARTS.filter((_, i) => i % 2 === 0)}
              tickFormatter={(d: number) => {
                const m = MONTH_STARTS.indexOf(d);
                return IS_CHINESE ? `${m + 1} 月` : MONTHS_EN[m];
              }}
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
              tickFormatter={compact}
              width={44}
            />
            <Tooltip
              cursor={{ stroke: 'var(--color-text-muted)', strokeWidth: 1 }}
              labelFormatter={(d) => {
                const day = Number(d);
                const m = MONTH_STARTS.findLastIndex((s) => s <= day);
                const date = day - MONTH_STARTS[m] + 1;
                const pad = (n: number) => `${n}`.padStart(2, '0');
                return IS_CHINESE
                  ? `${pad(m + 1)}-${pad(date)}`
                  : `${MONTHS_EN[m]} ${date}`;
              }}
              formatter={(value, name) => [
                `${Number(value).toLocaleString('en-US')} ${DIST_UNIT}`,
                name,
              ]}
              itemSorter={(item) => -Number(item.value)}
              {...tooltipStyle}
            />
            {ordered.map((year) => (
              <Line
                key={year}
                dataKey={year}
                name={year}
                type="monotone"
                dot={false}
                activeDot={
                  year === highlight
                    ? { r: 4, strokeWidth: 2, stroke: 'var(--color-surface)' }
                    : false
                }
                stroke={
                  year === highlight
                    ? 'var(--color-accent)'
                    : 'var(--color-text-muted)'
                }
                strokeOpacity={year === highlight ? 1 : 0.35}
                strokeWidth={year === highlight ? 2.5 : 1.25}
                isAnimationActive={false}
                connectNulls={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default memo(CumulativeChart);
