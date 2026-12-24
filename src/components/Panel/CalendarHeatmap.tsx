import { memo, useState, type MouseEvent } from 'react';
import { IS_CHINESE, t } from '@/utils/const';
import { DIST_UNIT, M_TO_DIST } from '@/utils/utils';
import { DayTotals, formatDistance } from '@/utils/stats';
import MonthNames from './MonthNames';

interface ICalendarHeatmapProps {
  year: string;
  days: Map<string, DayTotals>;
  selected?: string | null;
  onSelect?: (_day: string) => void;
  // the less / more key; one is enough when calendars are stacked
  legend?: boolean;
  className?: string;
}

const CELL = 11;
const GAP = 2;
const STEP = CELL + GAP;
// daily distance (display unit) where the next, darker step starts
const LEVELS = [5, 10, 20];
const OPACITY = [0.3, 0.5, 0.75, 1];

const MONTHS_EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

const dayLabel = (day: string) =>
  IS_CHINESE
    ? day.slice(5)
    : `${MONTHS_EN[+day.slice(5, 7) - 1]} ${+day.slice(8, 10)}`;

const level = (metres: number) => {
  const d = metres / M_TO_DIST;
  return LEVELS.filter((l) => d >= l).length;
};

/**
 * A year of days, one square each, weeks running left to right from Monday;
 * the darker the square, the further that day went. Days with an activity
 * can be picked.
 */
const CalendarHeatmap = ({
  year,
  days,
  selected,
  onSelect,
  legend = true,
  className = '',
}: ICalendarHeatmapProps) => {
  const [hover, setHover] = useState<string | null>(null);
  const y = Number(year);
  const jan1 = Date.UTC(y, 0, 1);
  const offset = (new Date(jan1).getUTCDay() + 6) % 7;
  const length = (Date.UTC(y + 1, 0, 1) - jan1) / 86400000;
  const columns = Math.ceil((offset + length) / 7);
  const now = new Date();
  const today = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}-${`${now.getDate()}`.padStart(2, '0')}`;

  const cells = Array.from({ length }, (_, i) => {
    const day = new Date(jan1 + i * 86400000).toISOString().slice(0, 10);
    const slot = offset + i;
    return {
      day,
      x: Math.floor(slot / 7) * STEP,
      y: (slot % 7) * STEP,
      totals: days.get(day),
    };
  });
  const months = cells.filter((c) => c.day.endsWith('-01'));
  const width = columns * STEP - GAP;

  const dayAt = (event: MouseEvent<SVGSVGElement>) =>
    (event.target as Element).getAttribute('data-day');

  const readout = (day: string) => {
    const d = days.get(day);
    if (!d) return `${dayLabel(day)} · ${t('休息', 'rest')}`;
    const count = t(`${d.count} 次`, `${d.count}×`);
    return d.distance > 0
      ? `${dayLabel(day)} · ${count} · ${formatDistance(d.distance)} ${DIST_UNIT}`
      : `${dayLabel(day)} · ${count}`;
  };

  return (
    <div className={className}>
      {/* the month names in html, so they keep their size however wide
          the calendar is drawn */}
      <MonthNames at={months.map((m) => m.x / width)} />
      <svg
        viewBox={`0 0 ${width} ${7 * STEP - GAP}`}
        className="block h-auto w-full"
        role="img"
        aria-label={t(`${year} 年活动日历`, `${year} activity calendar`)}
        onMouseOver={(e) => setHover(dayAt(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const day = dayAt(e);
          if (day && days.has(day)) onSelect?.(day);
        }}
      >
        {cells.map(({ day, x, y: cy, totals }) => (
          <rect
            key={day}
            data-day={day}
            x={x}
            y={cy}
            width={CELL}
            height={CELL}
            rx={2.5}
            fill={totals ? 'var(--color-accent)' : 'var(--color-surface-2)'}
            fillOpacity={
              totals ? OPACITY[level(totals.distance)] : day > today ? 0.4 : 1
            }
            stroke={
              day === selected || day === hover
                ? 'var(--color-text)'
                : undefined
            }
            strokeWidth={1.5}
            className={totals && onSelect ? 'cursor-pointer' : undefined}
          >
            <title>{readout(day)}</title>
          </rect>
        ))}
      </svg>
      <div className="mt-2 flex min-h-4 items-center justify-between gap-3 text-xs text-muted">
        <span className="tabular truncate" aria-live="polite">
          {hover ? readout(hover) : selected ? readout(selected) : ''}
        </span>
        {legend && (
          <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
            {t('少', 'Less')}
            {[null, ...OPACITY].map((o, i) => (
              <span
                key={i}
                className="h-2.5 w-2.5 rounded-[3px]"
                style={{
                  backgroundColor:
                    o === null
                      ? 'var(--color-surface-2)'
                      : 'var(--color-accent)',
                  opacity: o ?? 1,
                }}
              />
            ))}
            {t('多', 'More')}
          </span>
        )}
      </div>
    </div>
  );
};

export default memo(CalendarHeatmap);
