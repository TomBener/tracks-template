import { memo, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { outline, SIZE } from '@/components/Panel/RouteThumb';
import { Legend } from '@/components/Summary/chart';
import openOnMap from '@/components/Summary/openOnMap';
import { loadRoutes, useRoutesVersion } from '@/hooks/useRoutes';
import { t } from '@/utils/const';
import { formatDistance } from '@/utils/stats';
import {
  Activity,
  DIST_UNIT,
  activityPath,
  colorFromType,
  labelForType,
  titleForActivity,
} from '@/utils/utils';

// metres: an outing this long, with a route, is a long route
export const LONG_ROUTE = 10000;

export const isLongRoute = (activity: Activity) =>
  activity.distance >= LONG_ROUTE &&
  (!!activity.summary_polyline || !!activity.has_route);

// metres, longest first: the long routes are shown in these groups, each
// newest first. Named in kilometres, as the user asked, whatever unit the rest
// of the site is built with.
const GROUPS = [
  { from: 100000, to: Infinity },
  { from: 50000, to: 100000 },
  { from: LONG_ROUTE, to: 50000 },
];
const groupName = (from: number, to: number) =>
  to === Infinity
    ? t(`${from / 1000} km 以上`, `${from / 1000} km and over`)
    : `${from / 1000}–${to / 1000} km`;

/**
 * The long routes of a year, or of every year: 100 km and over, 50 to 100 km,
 * and the rest, each group newest first and named when there is more than
 * one. Each route's outline is in a square, in its sport's colour, and a
 * click opens it on the map. The sports above them filter: one picked shows
 * only its routes, picked again shows them all. The squares are there before
 * the routes arrive, so the page keeps its height (and its place on Back)
 * while they load.
 */
const LongRoutes = ({
  routes,
  year,
}: {
  routes: Activity[];
  year: string;
  /** changes on a theme switch, so the sport colours are picked again */
  themeKey: number;
}) => {
  const { search } = useLocation();
  // draws the outlines again once their routes arrive
  useRoutesVersion();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setFailed(false);
    loadRoutes([year]).catch(() => {
      if (live) setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [year, attempt]);

  const newestFirst = useMemo(
    () =>
      routes.toSorted((a, b) =>
        b.start_date_local.localeCompare(a.start_date_local)
      ),
    [routes]
  );
  // each sport's colour and how many of the routes it has, most first
  const counts = new Map<string, number>();
  routes.forEach(({ type }) => counts.set(type, (counts.get(type) ?? 0) + 1));
  const series = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => ({
      key: type,
      label: `${labelForType(type, count)} ${count}`,
      color: colorFromType(type),
    }));
  // a sport picked in another year may have no routes in this one
  const sport = picked && counts.has(picked) ? picked : null;
  const shown = sport
    ? newestFirst.filter(({ type }) => type === sport)
    : newestFirst;
  const groups = GROUPS.map(({ from, to }) => ({
    name: groupName(from, to),
    routes: shown.filter(({ distance }) => distance >= from && distance < to),
  })).filter(({ routes }) => routes.length);

  return (
    <>
      {failed && (
        <p className="pb-4 text-sm text-muted">
          {t('路线没有加载出来。', 'The routes didn’t load.')}{' '}
          <button
            type="button"
            className="font-medium text-brand"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('重试', 'Try again')}
          </button>
        </p>
      )}
      {series.length > 1 ? (
        <ul
          className="flex flex-wrap gap-1.5 text-xs text-muted"
          aria-label={t('按运动筛选', 'Filter by sport')}
        >
          {series.map(({ key, label, color }) => {
            const on = sport === key;
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked(on ? null : key)}
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors hover:bg-ink/6 ${
                    on
                      ? 'border-ink/25 bg-ink/6 text-ink'
                      : 'border-line ' + (sport ? 'opacity-50' : '')
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-[3px]"
                    style={{ backgroundColor: color }}
                  />
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Legend series={series} />
      )}
      {groups.map(({ name, routes: group }, i) => (
        <div key={name} className={i ? 'mt-5' : 'mt-4'}>
          {groups.length > 1 && (
            <h3 className="mb-2 flex items-baseline gap-2 text-xs">
              <span className="font-medium text-ink">{name}</span>
              <span className="tabular text-muted">{group.length}</span>
            </h3>
          )}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] gap-1 lg:grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]">
            {group.map((activity) => {
              const d = outline(activity);
              const label = `${titleForActivity(activity)} · ${activity.start_date_local.slice(0, 10)} · ${formatDistance(activity.distance)} ${DIST_UNIT}`;
              return (
                <li key={activity.activity_id}>
                  <Link
                    to={{
                      pathname: activityPath(activity.activity_id),
                      search,
                    }}
                    onClick={openOnMap}
                    title={label}
                    aria-label={label}
                    className="block aspect-square rounded-[8px] transition-colors hover:bg-ink/6 focus-visible:bg-ink/6"
                  >
                    {d && (
                      <svg
                        viewBox={`0 0 ${SIZE} ${SIZE}`}
                        className="h-full w-full"
                        aria-hidden="true"
                      >
                        <path
                          d={d}
                          fill="none"
                          stroke={colorFromType(activity.type)}
                          strokeWidth={1.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
};

export default memo(LongRoutes);
