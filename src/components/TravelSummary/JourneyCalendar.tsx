import { memo, useState, type MouseEvent } from 'react';
import { t } from '@/utils/const';
import { monthDay } from '@/utils/travel/format';
import type { JourneyDay } from '@/utils/travel/summary';
import MonthNames from '@/components/Panel/MonthNames';
import DayKey from './DayKey';
import { ACCENT, dayOpacity, dayText } from './days';

const CELL = 11;
const GAP = 2;
const STEP = CELL + GAP;
const DAY = 86400000;

/**
 * A year of days, one square each, weeks running left to right from
 * Monday, as on the activities' summary: the days a journey took, faint
 * where it stayed, darker the further it went that day.
 */
const JourneyCalendar = ({
  year,
  days,
  title,
}: {
  year: number;
  days: Map<string, JourneyDay>;
  /** a journey's title, by its id */
  title: (_id: string) => string;
}) => {
  const [hover, setHover] = useState<string | null>(null);
  const jan1 = Date.UTC(year, 0, 1);
  const offset = (new Date(jan1).getUTCDay() + 6) % 7;
  const length = (Date.UTC(year + 1, 0, 1) - jan1) / DAY;
  const columns = Math.ceil((offset + length) / 7);
  const cells = Array.from({ length }, (_, i) => {
    const day = new Date(jan1 + i * DAY).toISOString().slice(0, 10);
    const slot = offset + i;
    return { day, x: Math.floor(slot / 7) * STEP, y: (slot % 7) * STEP };
  });
  const months = cells.filter((c) => c.day.endsWith('-01'));
  const width = columns * STEP - GAP;
  const readout = (day: string) => dayText(monthDay(day), days.get(day), title);

  return (
    <div>
      <MonthNames at={months.map((m) => m.x / width)} />
      <svg
        viewBox={`0 0 ${width} ${7 * STEP - GAP}`}
        className="block h-auto w-full"
        role="img"
        aria-label={t(`${year} 年旅程日历`, `${year} journey calendar`)}
        onMouseOver={(e: MouseEvent<SVGSVGElement>) =>
          setHover((e.target as Element).getAttribute('data-day'))
        }
        onMouseLeave={() => setHover(null)}
      >
        {cells.map(({ day, x, y }) => {
          const opacity = dayOpacity(days.get(day));
          return (
            <rect
              key={day}
              data-day={day}
              x={x}
              y={y}
              width={CELL}
              height={CELL}
              rx={2.5}
              fill={opacity === null ? 'var(--color-surface-2)' : ACCENT}
              fillOpacity={opacity ?? 1}
              stroke={day === hover ? 'var(--color-text)' : undefined}
              strokeWidth={1.5}
            >
              <title>{readout(day)}</title>
            </rect>
          );
        })}
      </svg>
      <div className="mt-2 flex min-h-4 flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span className="tabular truncate" aria-live="polite">
          {hover ? readout(hover) : ''}
        </span>
        <DayKey />
      </div>
    </div>
  );
};

export default memo(JourneyCalendar);
