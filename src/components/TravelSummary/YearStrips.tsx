import { memo, useState, type MouseEvent } from 'react';
import { t } from '@/utils/const';
import { fullDate } from '@/utils/travel/format';
import type { JourneyDay } from '@/utils/travel/summary';
import MonthNames from '@/components/Panel/MonthNames';
import DayKey from './DayKey';
import { ACCENT, dayOpacity, dayText } from './days';

const DAY = 86400000;
// where each month starts in a year of 366 days, as a share of the row
const MONTH_STARTS = Array.from(
  { length: 12 },
  (_, m) => (Date.UTC(2024, m, 1) - Date.UTC(2024, 0, 1)) / DAY / 366
);

/**
 * Every year in a row of its days, newest first, January to December: the
 * days a journey took, faint where it stayed, darker the further it went
 * that day. A year's name opens that year.
 */
const YearStrips = ({
  years,
  days,
  title,
  onPick,
}: {
  /** newest first */
  years: number[];
  days: Map<string, JourneyDay>;
  title: (_id: string) => string;
  onPick: (_year: string) => void;
}) => {
  const [hover, setHover] = useState<string | null>(null);
  const byYear = new Map<number, [string, JourneyDay][]>();
  for (const [day, d] of days) {
    const y = Number(day.slice(0, 4));
    byYear.set(y, [...(byYear.get(y) ?? []), [day, d]]);
  }
  const readout = (day: string) => dayText(fullDate(day), days.get(day), title);

  return (
    <div onMouseLeave={() => setHover(null)}>
      <div className="grid grid-cols-[2.75rem_1fr] gap-x-3">
        <span />
        <MonthNames at={MONTH_STARTS} />
        {years.map((y) => {
          const jan1 = Date.UTC(y, 0, 1);
          return (
            <div key={y} className="contents">
              <button
                type="button"
                onClick={() => onPick(String(y))}
                className="tabular py-1 text-left text-xs font-medium text-muted transition-colors hover:text-ink"
                aria-label={t(`看 ${y} 年`, `Show ${y}`)}
              >
                {y}
              </button>
              <svg
                viewBox="0 0 366 10"
                preserveAspectRatio="none"
                className="my-1 block h-3.5 w-full"
                role="img"
                aria-label={t(
                  `${y} 年：${(byYear.get(y) ?? []).length} 天在旅程中`,
                  `${y}: ${(byYear.get(y) ?? []).length} days on journeys`
                )}
                onMouseOver={(e: MouseEvent<SVGSVGElement>) => {
                  const day = (e.target as Element).getAttribute('data-day');
                  if (day) setHover(day);
                }}
              >
                <rect
                  width={366}
                  height={10}
                  rx={1.5}
                  fill="var(--color-surface-2)"
                />
                {(byYear.get(y) ?? []).map(([day, d]) => (
                  <rect
                    key={day}
                    data-day={day}
                    x={(Date.parse(`${day}T00:00:00Z`) - jan1) / DAY}
                    width={1}
                    height={10}
                    fill={ACCENT}
                    fillOpacity={dayOpacity(d) ?? 0}
                  >
                    <title>{readout(day)}</title>
                  </rect>
                ))}
              </svg>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex min-h-4 flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span className="tabular truncate" aria-live="polite">
          {hover ? readout(hover) : ''}
        </span>
        <DayKey />
      </div>
    </div>
  );
};

export default memo(YearStrips);
