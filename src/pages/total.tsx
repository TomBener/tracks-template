import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import CountUp from '@/components/CountUp';
import Card from '@/components/Summary/Card';
import Layout from '@/components/Layout';
import CalendarHeatmap from '@/components/Panel/CalendarHeatmap';
import YearTabs from '@/components/Panel/YearTabs';
import CumulativeChart from '@/components/Summary/CumulativeChart';
import Bikes from '@/components/Summary/Bikes';
import MonthlyChart from '@/components/Summary/MonthlyChart';
import Records from '@/components/Summary/Records';
import RouteGrid, {
  ROUTE_VIEW,
  type RouteView,
} from '@/components/Summary/RouteGrid';
import SportTable from '@/components/Summary/SportTable';
import { HourChart, MonthChart } from '@/components/Summary/TimeCharts';
import WeeklyMatrix from '@/components/Summary/WeeklyMatrix';
import useActivities from '@/hooks/useActivities';
import { useThemeChangeCounter } from '@/hooks/useTheme';
import { bikeSpans, totalsByBike } from '@/utils/bikes';
import { t } from '@/utils/const';
import {
  rememberYear,
  rememberedYear,
  showYear,
  yearInAddress,
} from '@/utils/rememberYear';
import { DIST_UNIT, ELEV_UNIT, hasRoute } from '@/utils/utils';
import {
  formatDistance,
  formatElevation,
  formatHours,
  totalsByDay,
  totalsByType,
  totalsFor,
} from '@/utils/stats';

const wholeNumber = (v: number) => Math.round(v).toLocaleString();

// The year picked, how far down the page is, and how the routes are shown,
// kept in the page's history entry: Back or Forward to the page, e.g. from an
// activity opened on the map, shows it as it was left. A visit by a link or a
// tab starts afresh.
interface Kept {
  year: string;
  y: number;
  routes: RouteView;
}
const readKept = (): Kept | null => {
  const kept = window.history.state?.summary;
  return typeof kept?.year === 'string' && typeof kept?.y === 'number'
    ? { year: kept.year, y: kept.y, routes: kept.routes ?? ROUTE_VIEW }
    : null;
};
const keep = (kept: Kept) => {
  try {
    window.history.replaceState({ ...window.history.state, summary: kept }, '');
  } catch {
    // Safari allows only so many calls in a few seconds
  }
};

/**
 * The summary page: every year, or one, in numbers, two charts, its
 * calendar, the hours and months it was active in, its sports, its
 * records and its routes.
 */
const SummaryPage = () => {
  const { activities, years, thisYear, countries } = useActivities();
  const themeKey = useThemeChangeCounter();
  const [kept] = useState(readKept);
  // the year in the address (/summary/2019), the one shown as the page was
  // left too, after Back or Forward or a reload; else the year picked on
  // 地图 or 旅程
  const [year, setYear] = useState(() => {
    const asked = yearInAddress('/summary', years);
    if (asked !== null) return asked;
    if (kept) return years.includes(kept.year) ? kept.year : 'Total';
    return rememberedYear(years) ?? 'Total';
  });
  // the year shown, in the address
  useEffect(() => {
    showYear('/summary', year, 'Total');
  }, [year]);
  const all = year === 'Total';
  const [routeView, setRouteView] = useState(kept?.routes ?? ROUTE_VIEW);

  useLayoutEffect(() => {
    if (kept) window.scrollTo(0, kept.y);
  }, [kept]);
  // kept at every click, before the click's own handler runs: a record or
  // a route scrolls the page to the top on its way to the map. Kept too
  // half a second after a scroll, for leaving by Back and for a reload.
  const latest = useRef({ year, routes: routeView });
  latest.current = { year, routes: routeView };
  useEffect(() => {
    const save = () => keep({ ...latest.current, y: window.scrollY });
    let timer: number | undefined;
    const saveSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 500);
    };
    window.addEventListener('click', save, true);
    window.addEventListener('scroll', saveSoon, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', save, true);
      window.removeEventListener('scroll', saveSoon);
    };
  }, []);
  // and at every year picked, sport picked or group folded, for leaving by
  // Back
  const changeYear = (picked: string) => {
    rememberYear(picked);
    setYear(picked);
    keep({ year: picked, y: window.scrollY, routes: routeView });
  };
  const changeRouteView = (view: RouteView) => {
    setRouteView(view);
    keep({ year, y: window.scrollY, routes: view });
  };

  const shown = useMemo(
    () =>
      all
        ? activities
        : activities.filter((r) => r.start_date_local.startsWith(year)),
    [activities, year, all]
  );
  const totals = useMemo(() => totalsFor(shown), [shown]);
  const types = useMemo(() => totalsByType(shown), [shown]);
  const routes = useMemo(() => shown.filter(hasRoute), [shown]);
  const bikes = useMemo(() => totalsByBike(shown), [shown]);
  const spans = useMemo(() => bikeSpans(activities), [activities]);
  // the year picked, day by day; every year is week by week (WeeklyMatrix)
  const days = useMemo(() => (all ? null : totalsByDay(shown)), [shown, all]);

  // the numbers run to their new values when the year changes
  const kpis = [
    {
      label: t('次数', 'Activities'),
      value: <CountUp value={totals.count} format={wholeNumber} />,
    },
    {
      label: t('时长', 'Moving time'),
      value: <CountUp value={totals.seconds} format={formatHours} />,
    },
    {
      label: t('爬升', 'Climb'),
      value: (
        <CountUp
          value={totals.elevation}
          format={(m) => `${formatElevation(m)} ${ELEV_UNIT}`}
        />
      ),
    },
    {
      label: t('活跃天数', 'Active days'),
      value: <CountUp value={totals.days} format={wholeNumber} />,
    },
    {
      label: t('最长连续', 'Best streak'),
      value: (
        <CountUp
          value={totals.streak}
          format={(v) => t(`${Math.round(v)} 天`, `${Math.round(v)} days`)}
        />
      ),
    },
    ...(all && countries.length > 1
      ? [{ label: t('国家', 'Countries'), value: `${countries.length}` }]
      : []),
  ];

  return (
    <Layout>
      <div className="mx-auto w-full max-w-6xl lg:px-4">
        <YearTabs years={years} year={year} flush onChange={changeYear} />
        <div className="space-y-5 px-4 pt-10 pb-20 lg:space-y-6 lg:px-1 lg:pt-14">
          {/* the distance, as large as the page allows, over a strip of
              the other numbers between two hairlines */}
          <section>
            <p className="eyebrow">
              {all
                ? years.length
                  ? `${years[years.length - 1]} – ${years[0]}`
                  : ''
                : t(`${year} 年`, year)}
            </p>
            <p className="mt-3 flex items-baseline gap-3">
              <span className="text-[clamp(4rem,17vw,8.5rem)] leading-[0.88] font-bold tracking-[-0.035em] [font-stretch:112%]">
                <CountUp value={totals.distance} format={formatDistance} />
              </span>
              <span className="text-xl font-medium text-muted lg:text-2xl">
                {DIST_UNIT}
              </span>
            </p>
            <dl className="mt-8 grid grid-cols-3 gap-y-5 border-y border-line py-5 sm:flex lg:mt-10">
              {kpis.map(({ label, value }) => (
                <div
                  key={label}
                  className="min-w-0 border-line sm:flex-1 sm:border-l sm:px-5 sm:first:border-l-0 sm:first:pl-0"
                >
                  <dt className="truncate text-xs text-muted">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold whitespace-nowrap lg:text-xl">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="grid gap-5 lg:grid-cols-5 lg:gap-6">
            <Card
              title={
                all
                  ? t('每年距离', 'Distance by year')
                  : t('每月距离', 'Distance by month')
              }
              className="lg:col-span-3"
            >
              <MonthlyChart
                activities={shown}
                year={year}
                years={years}
                themeKey={themeKey}
              />
            </Card>
            <Card
              title={t('累计距离', 'Distance so far')}
              className="lg:col-span-2"
            >
              <CumulativeChart
                activities={activities}
                years={years}
                highlight={all ? thisYear : year}
              />
            </Card>
          </div>

          {/* a year of days, or every year week by week: across the page,
              as wide as it is long */}
          <Card
            title={
              all ? t('每周距离', 'Distance by week') : t('日历', 'Calendar')
            }
          >
            {days ? (
              <CalendarHeatmap year={year} days={days} />
            ) : (
              <WeeklyMatrix activities={activities} years={years} />
            )}
          </Card>

          {/* when: the hour each activity started, in the local time where
              it happened, and the month of the year */}
          <div className="grid gap-5 lg:grid-cols-5 lg:gap-6">
            <Card
              title={t('运动时段', 'Time of day')}
              className="lg:col-span-3"
            >
              <HourChart activities={shown} themeKey={themeKey} />
            </Card>
            <Card title={t('月份', 'Month')} className="lg:col-span-2">
              <MonthChart activities={shown} themeKey={themeKey} />
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-5 lg:gap-6">
            <Card title={t('运动', 'Sports')} className="lg:col-span-3">
              <SportTable types={types} themeKey={themeKey} />
            </Card>
            <Card title={t('纪录', 'Records')} className="lg:col-span-2">
              <Records activities={shown} />
            </Card>
          </div>

          {/* only when one of the site's own bikes was ridden */}
          {bikes.some(({ bike }) => bike.key !== 'other') && (
            <Card title={t('自行车', 'Bikes')}>
              <Bikes bikes={bikes} spans={spans} />
            </Card>
          )}

          {routes.length > 0 && (
            <Card
              title={t('路线', 'Routes')}
              note={t(
                `${routes.length.toLocaleString()} 条`,
                routes.length.toLocaleString()
              )}
            >
              <RouteGrid
                routes={routes}
                year={year}
                view={routeView}
                onView={changeRouteView}
                themeKey={themeKey}
              />
            </Card>
          )}
        </div>
      </div>
    </Layout>
  );
};

export default SummaryPage;
