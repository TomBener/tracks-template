import { memo, useMemo, useState, type MouseEvent } from 'react';
import CalendarHeatmap from '@/components/Panel/CalendarHeatmap';
import { IS_CHINESE, t } from '@/utils/const';
import { Activity, DIST_UNIT, M_TO_DIST } from '@/utils/utils';
import {
  DAY,
  firstMonday,
  formatDistance,
  totalsByDay,
  weekOf,
  weeksIn,
} from '@/utils/stats';

const CELL = 11;
const GAP = 2;
const STEP = CELL + GAP;
// weekly distance (display unit) where the next, darker step starts
const LEVELS = [20, 50, 100];
// as the day calendar's steps
const OPACITY = [0.3, 0.5, 0.75, 1];

const MONTHS_EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

interface Week {
  distance: number;
  count: number;
}

// in Chinese a date is all numbers, as in the panel's calendar: 03-09
const dayLabel = (at: number) => {
  const d = new Date(at);
  return IS_CHINESE
    ? d.toISOString().slice(5, 10)
    : `${MONTHS_EN[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

const level = (metres: number) => {
  const d = metres / M_TO_DIST;
  return LEVELS.filter((l) => d >= l).length;
};

/**
 * Every year in one chart: a row a year, newest at the top, a square a
 * week; the darker the square, the further that week went. Rows line up
 * by week, so years compare at a glance. A year picked by its row opens
 * its day calendar underneath.
 */
const WeeklyMatrix = ({
  activities,
  years,
}: {
  activities: Activity[];
  // newest first
  years: string[];
}) => {
  const [hover, setHover] = useState<{ year: string; week: number } | null>(
    null
  );
  const [picked, setPicked] = useState<string | null>(null);

  const weeks = useMemo(() => {
    const byYear = new Map<string, Map<number, Week>>(
      years.map((y) => [y, new Map()])
    );
    activities.forEach((activity) => {
      const day = activity.start_date_local.slice(0, 10);
      const year = byYear.get(day.slice(0, 4));
      if (!year) return;
      const week = weekOf(day);
      const totals = year.get(week) ?? { distance: 0, count: 0 };
      totals.distance += activity.distance || 0;
      totals.count += 1;
      year.set(week, totals);
    });
    return byYear;
  }, [activities, years]);
  const pickedDays = useMemo(
    () =>
      picked
        ? totalsByDay(
            activities.filter((r) => r.start_date_local.startsWith(picked))
          )
        : null,
    [activities, picked]
  );

  const columns = Math.max(...years.map((y) => weeksIn(+y)));
  const width = columns * STEP - GAP;
  const now = new Date();
  const thisYear = `${now.getFullYear()}`;
  const thisWeek = weekOf(
    `${thisYear}-${`${now.getMonth() + 1}`.padStart(2, '0')}-${`${now.getDate()}`.padStart(2, '0')}`
  );
  // every third month over the newest year's weeks: twelve crowd on a
  // phone
  const newest = +years[0];
  const months = [0, 3, 6, 9].map((m) => ({
    m,
    x:
      Math.floor((Date.UTC(newest, m, 1) - firstMonday(newest)) / (7 * DAY)) *
      STEP,
  }));

  const readout = (year: string, week: number) => {
    const y = +year;
    const from = Math.max(firstMonday(y) + week * 7 * DAY, Date.UTC(y, 0, 1));
    const to = Math.min(
      firstMonday(y) + (week * 7 + 6) * DAY,
      Date.UTC(y, 11, 31)
    );
    const totals = weeks.get(year)?.get(week);
    const when = `${year} · ${dayLabel(from)}${IS_CHINESE ? ' – ' : '–'}${dayLabel(to)}`;
    if (!totals) return `${when} · ${t('休息', 'rest')}`;
    const count = t(`${totals.count} 次`, `${totals.count}×`);
    return totals.distance > 0
      ? `${when} · ${count} · ${formatDistance(totals.distance)} ${DIST_UNIT}`
      : `${when} · ${count}`;
  };
  const weekAt = (event: MouseEvent<SVGSVGElement>) => {
    const week = (event.target as Element).getAttribute('data-week');
    return week === null ? null : +week;
  };
  const toggle = (year: string) =>
    setPicked((open) => (open === year ? null : year));

  return (
    <div>
      <div className="flex gap-2" aria-hidden="true">
        <span className="w-10 shrink-0" />
        {/* the month names in html, so they keep their size however wide
            the chart is drawn */}
        <div className="relative h-4 flex-1 text-[0.625rem] text-muted">
          {months.map(({ m, x }) => (
            <span
              key={m}
              className="absolute top-0"
              style={{ left: `${(x / width) * 100}%` }}
            >
              {IS_CHINESE ? `${m + 1} 月` : MONTHS_EN[m]}
            </span>
          ))}
        </div>
      </div>
      <div className="space-y-1" onMouseLeave={() => setHover(null)}>
        {years.map((year) => {
          const rows = weeks.get(year);
          const count = weeksIn(+year);
          return (
            <div key={year} className="flex items-center gap-2">
              <button
                type="button"
                aria-expanded={picked === year}
                aria-label={t(`${year} 年的日历`, `${year} calendar`)}
                onClick={() => toggle(year)}
                className={`tabular w-10 shrink-0 text-left text-[0.6875rem] leading-none font-semibold transition-colors hover:text-brand ${
                  picked === year ? 'text-brand' : 'text-ink'
                }`}
              >
                {year}
              </button>
              <svg
                viewBox={`0 0 ${width} ${CELL}`}
                className="block h-auto min-w-0 flex-1 cursor-pointer"
                role="img"
                aria-label={t(`${year} 年每周距离`, `${year} weekly distance`)}
                onMouseOver={(e) => {
                  const week = weekAt(e);
                  setHover(week === null ? null : { year, week });
                }}
                onClick={() => toggle(year)}
              >
                {Array.from({ length: count }, (_, week) => {
                  const totals = rows?.get(week);
                  const future = year === thisYear && week > thisWeek;
                  const pointed = hover?.year === year && hover.week === week;
                  return (
                    <rect
                      key={week}
                      data-week={week}
                      x={week * STEP}
                      y={0}
                      width={CELL}
                      height={CELL}
                      rx={2.5}
                      fill={
                        totals
                          ? 'var(--color-accent)'
                          : 'var(--color-surface-2)'
                      }
                      fillOpacity={
                        totals
                          ? OPACITY[level(totals.distance)]
                          : future
                            ? 0.4
                            : 1
                      }
                      stroke={pointed ? 'var(--color-text)' : undefined}
                      strokeWidth={1.5}
                    >
                      <title>{readout(year, week)}</title>
                    </rect>
                  );
                })}
              </svg>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex min-h-4 items-center justify-between gap-3 text-xs text-muted">
        <span className="tabular truncate" aria-live="polite">
          {hover
            ? readout(hover.year, hover.week)
            : picked
              ? ''
              : t('点一行，展开这一年的日历', 'Pick a row for its calendar')}
        </span>
        <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
          {t('少', 'Less')}
          {[null, ...OPACITY].map((o, i) => (
            <span
              key={i}
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{
                backgroundColor:
                  o === null ? 'var(--color-surface-2)' : 'var(--color-accent)',
                opacity: o ?? 1,
              }}
            />
          ))}
          {t('多', 'More')}
        </span>
      </div>
      {picked && pickedDays && (
        <div className="mt-5">
          <p className="tabular pb-1.5 text-xs font-semibold">{picked}</p>
          <CalendarHeatmap year={picked} days={pickedDays} legend={false} />
        </div>
      )}
    </div>
  );
};

export default memo(WeeklyMatrix);
